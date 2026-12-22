-- Real accounts (email and password, or a passkey) and the mixed deck.
-- Every game function now takes the player from the signed-in session instead of
-- trusting an id sent by the browser.

alter table public.games drop constraint games_deck_check;
alter table public.games add constraint games_deck_check check (deck in ('standard', 'combat', 'mixed'));

alter table public.players add column user_id uuid unique references auth.users (id) on delete set null;
-- Everyone can see usernames, but not which account they belong to.
revoke select on public.players from anon, authenticated;
grant select (id, username, created_at) on public.players to anon, authenticated;

drop function public.sign_in(text);
drop function public.create_game(uuid, text, text, boolean);
drop function public.join_game(uuid, uuid);
drop function public.leave_game(uuid, uuid);
drop function public.choose_mark(uuid, uuid, int);
drop function public.start_game(uuid, uuid);
drop function public.heartbeat(uuid, uuid);
drop function public.set_square(uuid, uuid, int, boolean);
drop function public.set_paused(uuid, uuid, boolean);
drop function public.confirm_win(uuid, uuid);
drop function public.delete_game(uuid, uuid);

create function private.me() returns uuid
language plpgsql stable set search_path = '' as $$
declare p uuid;
begin
  select id into p from public.players where user_id = auth.uid();
  if p is null then raise exception 'Sign in to play.'; end if;
  return p;
end $$;

-- The signed-in player, or null if they have not picked a username yet.
create function public.my_player() returns jsonb
language sql stable security definer set search_path = '' as $$
  select jsonb_build_object('id', id, 'username', username)
    from public.players where user_id = auth.uid();
$$;

create function public.change_username(p_username text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  p_player uuid := private.me();
  n text := btrim(regexp_replace(coalesce(p_username, ''), '\s+', ' ', 'g'));
begin
  if char_length(n) not between 2 and 20 then
    raise exception 'Usernames need 2 to 20 characters.';
  end if;
  update public.players set username = n where id = p_player;
  return jsonb_build_object('id', p_player, 'username', n);
exception when unique_violation then
  raise exception 'That username is taken.';
end $$;

create function public.claim_username(p_username text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  n text := btrim(regexp_replace(coalesce(p_username, ''), '\s+', ' ', 'g'));
  p public.players;
begin
  if auth.uid() is null then raise exception 'Sign in first.'; end if;
  if exists (select 1 from public.players where user_id = auth.uid()) then
    return public.my_player();
  end if;
  if char_length(n) not between 2 and 20 then
    raise exception 'Usernames need 2 to 20 characters.';
  end if;
  insert into public.players (username, user_id) values (n, auth.uid())
    on conflict (lower(username)) do nothing returning * into p;
  if p.id is null then
    -- Names picked before accounts existed can be taken over once.
    update public.players set user_id = auth.uid()
      where lower(username) = lower(n) and user_id is null and created_at < '2026-12-24'
      returning * into p;
  end if;
  if p.id is null then raise exception 'That username is taken.'; end if;
  return jsonb_build_object('id', p.id, 'username', p.username);
end $$;

create function public.create_game(
  p_deck text, p_mode text, p_free_centre boolean
) returns text
language plpgsql security definer set search_path = '' as $$
declare
  p_player uuid := private.me();
  letters constant text := 'ABCDEFGHJKMNPQRSTUVWXYZ';
  c text;
  g uuid;
begin
  loop
    select string_agg(substr(letters, 1 + floor(random() * length(letters))::int, 1), '')
      into c from generate_series(1, 5);
    insert into public.games (code, host_id, deck, mode, free_centre)
    values (c, p_player, p_deck, p_mode, p_free_centre)
    on conflict (code) do nothing returning id into g;
    exit when g is not null;
  end loop;
  insert into public.game_players (game_id, player_id, mark) values (g, p_player, 0);
  return c;
end $$;

create function public.join_game(p_game uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare
  p_player uuid := private.me();
  m smallint;
begin
  if exists (select 1 from public.game_players where game_id = p_game and player_id = p_player) then
    return;
  end if;
  perform private.waiting_game(p_game);
  select min(s) into m from generate_series(0, 5) s
    where s not in (select mark from public.game_players where game_id = p_game);
  if m is null then raise exception 'That game is full.'; end if;
  insert into public.game_players (game_id, player_id, mark) values (p_game, p_player, m)
  on conflict (game_id, player_id) do nothing;
end $$;

create function public.leave_game(p_game uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare
  p_player uuid := private.me();
  g public.games := private.waiting_game(p_game);
begin
  if g.host_id = p_player then
    delete from public.games where id = p_game;
  else
    delete from public.game_players where game_id = p_game and player_id = p_player;
  end if;
end $$;

create function public.choose_mark(p_game uuid, p_mark int) returns void
language plpgsql security definer set search_path = '' as $$
declare p_player uuid := private.me();
begin
  perform private.waiting_game(p_game);
  update public.game_players set mark = p_mark where game_id = p_game and player_id = p_player;
exception when unique_violation then
  raise exception 'Someone just took that one.';
end $$;

create function public.start_game(p_game uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare
  p_player uuid := private.me();
  g public.games := private.waiting_game(p_game);
  need int := case when g.free_centre then 24 else 25 end;
  picks text[];
begin
  if g.host_id <> p_player then raise exception 'Only the host can start the game.'; end if;
  -- Challenges on the same topic never share a board. A topic is a variation group, or
  -- the challenge itself. In a mixed game a standalone challenge joins the group its
  -- twin has in the other deck.
  select array_agg(text order by random()) into picks from (
    select text from (
      select distinct on (topic) deck, text from (
        select c.deck, c.text, coalesce(
          c.variation_group,
          (select o.variation_group from public.challenges o
            where lower(o.text) = lower(c.text) and o.variation_group is not null
              and (g.deck = 'mixed' or o.deck = g.deck) limit 1),
          'text:' || lower(c.text)) as topic
        from public.challenges c
        where c.active and (g.deck = 'mixed' or c.deck = g.deck)
      ) pool
      order by topic, random()
    ) one_each
    -- Alternates between decks, so a mixed board is half and half.
    order by row_number() over (partition by deck order by random()), random()
    limit need
  ) drawn;
  if coalesce(array_length(picks, 1), 0) < need then
    raise exception 'This deck does not have enough challenges for a board.';
  end if;
  if g.free_centre then picks := picks[1:12] || array[null::text] || picks[13:24]; end if;
  insert into public.game_tiles (game_id, position, text)
    select p_game, i - 1, picks[i] from generate_series(1, 25) i;
  update public.games set status = 'playing', started_at = now(), running_since = now()
    where id = p_game;
end $$;

create function public.heartbeat(p_game uuid) returns bigint
language plpgsql security definer set search_path = '' as $$
declare p_player uuid := private.me();
begin
  perform private.member_game(p_player, p_game);
  return (extract(epoch from clock_timestamp()) * 1000)::bigint;
end $$;

create function public.set_square(p_game uuid, p_position int, p_done boolean) returns text
language plpgsql security definer set search_path = '' as $$
declare
  p_player uuid := private.me();
  g public.games := private.member_game(p_player, p_game);
begin
  if g.status <> 'playing' then return private.not_playing(g); end if;
  if not exists (
    select 1 from public.game_tiles where game_id = p_game and position = p_position and text is not null
  ) then return 'That square cannot be marked.'; end if;
  if p_done then
    insert into public.marks (game_id, player_id, position) values (p_game, p_player, p_position)
      on conflict do nothing;
  else
    delete from public.marks where game_id = p_game and player_id = p_player and position = p_position;
  end if;
  return null;
end $$;

create function public.set_paused(p_game uuid, p_paused boolean) returns text
language plpgsql security definer set search_path = '' as $$
declare
  p_player uuid := private.me();
  g public.games := private.member_game(p_player, p_game);
begin
  if g.status not in ('playing', 'paused') then return private.not_playing(g); end if;
  if p_paused and g.status = 'playing' then
    update public.games set status = 'paused', running_since = null,
      elapsed_ms = elapsed_ms + (extract(epoch from now() - running_since) * 1000)::bigint
      where id = p_game;
  elsif not p_paused and g.status = 'paused' then
    update public.games set status = 'playing', running_since = now() where id = p_game;
  end if;
  return null;
end $$;

create function public.confirm_win(p_game uuid) returns text
language plpgsql security definer set search_path = '' as $$
declare
  p_player uuid := private.me();
  g public.games := private.member_game(p_player, p_game);
begin
  if g.status <> 'playing' then return private.not_playing(g); end if;
  if not private.goal_met(g, p_player) then return 'You have not met the goal yet.'; end if;
  update public.games set status = 'finished', winner_id = p_player, finished_at = now(),
    running_since = null,
    elapsed_ms = elapsed_ms + (extract(epoch from now() - running_since) * 1000)::bigint
    where id = p_game;
  return null;
end $$;

create function public.delete_game(p_game uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare p_player uuid := private.me();
begin
  if not exists (select 1 from public.games where id = p_game and host_id = p_player) then
    raise exception 'Only the host can delete the game.';
  end if;
  delete from public.games where id = p_game;
end $$;

revoke all on function private.me() from public, anon, authenticated;
do $$
declare f text;
begin
  foreach f in array array[
    'my_player()',
    'claim_username(text)',
    'change_username(text)',
    'create_game(text, text, boolean)',
    'join_game(uuid)',
    'leave_game(uuid)',
    'choose_mark(uuid, int)',
    'start_game(uuid)',
    'heartbeat(uuid)',
    'set_square(uuid, int, boolean)',
    'set_paused(uuid, boolean)',
    'confirm_win(uuid)',
    'delete_game(uuid)'
  ] loop
    execute format('revoke all on function public.%s from public, anon', f);
    execute format('grant execute on function public.%s to authenticated', f);
  end loop;
end $$;
