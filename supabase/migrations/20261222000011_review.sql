-- Fixes from a full review: two people for every list change and for removing a shared
-- game, giving up in any game, confirming a win while paused, and limits against abuse.

create index game_players_player on public.game_players (player_id);

---------- Players ----------

-- Names from before accounts existed can no longer be taken over, and invisible or
-- direction-changing characters cannot be used to imitate someone.
create function private.clean_username(p_username text) returns text
language plpgsql immutable set search_path = '' as $$
declare n text := btrim(regexp_replace(coalesce(p_username, ''), '\s+', ' ', 'g'));
begin
  if char_length(n) not between 2 and 20 then
    raise exception 'Usernames need 2 to 20 characters.';
  end if;
  if n ~ '[\u0001-\u001F\u007F-\u009F\u00AD\u200B-\u200F\u2028-\u202E\u2060-\u2069\uFEFF]' then
    raise exception 'That username has characters nobody can see. Type it again.';
  end if;
  return n;
end $$;

create or replace function public.change_username(p_username text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  p_player uuid := private.me();
  n text := private.clean_username(p_username);
begin
  update public.players set username = n where id = p_player;
  return jsonb_build_object('id', p_player, 'username', n);
exception when unique_violation then
  raise exception 'That username is taken.';
end $$;

create or replace function public.claim_username(p_username text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  n text;
  p public.players;
begin
  if auth.uid() is null then raise exception 'Sign in first.'; end if;
  if exists (select 1 from public.players where user_id = auth.uid()) then
    return public.my_player();
  end if;
  n := private.clean_username(p_username);
  insert into public.players (username, user_id) values (n, auth.uid())
    on conflict (lower(username)) do nothing returning * into p;
  if p.id is null then raise exception 'That username is taken.'; end if;
  return jsonb_build_object('id', p.id, 'username', p.username);
end $$;

---------- Games ----------

create or replace function public.create_game(
  p_deck text, p_mode text, p_free_centre boolean,
  p_lockout boolean default false, p_mirror boolean default true, p_penalties boolean default false
) returns text
language plpgsql security definer set search_path = '' as $$
declare
  p_player uuid := private.me();
  letters constant text := 'ABCDEFGHJKMNPQRSTUVWXYZ';
  c text;
  g uuid;
begin
  -- Stops one account from flooding the lobby.
  if (select count(*) from public.games where host_id = p_player and status <> 'finished') >= 20 then
    raise exception 'You have 20 unfinished games. Finish or remove some first.';
  end if;
  loop
    select string_agg(substr(letters, 1 + floor(random() * length(letters))::int, 1), '')
      into c from generate_series(1, 5);
    insert into public.games (code, host_id, deck, mode, free_centre, lockout, mirror, penalties)
    values (c, p_player, p_deck, p_mode, p_free_centre, p_lockout, p_mirror, p_penalties)
    on conflict (code) do nothing returning id into g;
    exit when g is not null;
  end loop;
  insert into public.game_players (game_id, player_id, mark) values (g, p_player, 0);
  return c;
end $$;

-- Any player can give up, not just to get out of a penalty.
alter table public.game_players
  add column gave_up boolean not null default false,
  add column wants_removed boolean not null default false;
update public.game_players p set gave_up = true from public.games g
  where g.id = p.game_id and g.penalty_out = 'forfeit' and g.penalty_to = p.player_id;

create table private.player_seen (
  game_id uuid not null references public.games (id) on delete cascade,
  player_id uuid not null,
  at timestamptz not null,
  primary key (game_id, player_id)
);

-- As before, and also notes when this player was last here.
create or replace function private.member_game(p_player uuid, p_game uuid) returns public.games
language plpgsql set search_path = '' as $$
declare
  g public.games;
  seen timestamptz;
begin
  select * into g from public.games where id = p_game for update;
  if not found then raise exception 'That game no longer exists.'; end if;
  if not exists (select 1 from public.game_players where game_id = p_game and player_id = p_player) then
    raise exception 'You are not in this game.';
  end if;
  if g.status = 'playing' then
    select greatest(at, g.running_since) into seen from private.game_seen where game_id = p_game;
    seen := coalesce(seen, g.running_since);
    if seen < now() - interval '2 hours' then
      update public.games set status = 'paused', running_since = null,
        elapsed_ms = elapsed_ms + (extract(epoch from seen - running_since) * 1000)::bigint
        where id = p_game returning * into g;
    end if;
  end if;
  insert into private.game_seen (game_id, at) values (p_game, now())
    on conflict (game_id) do update set at = excluded.at;
  insert into private.player_seen (game_id, player_id, at) values (p_game, p_player, now())
    on conflict (game_id, player_id) do update set at = excluded.at;
  return g;
end $$;

create function private.finish(p_game uuid, p_winner uuid) returns void
language sql set search_path = '' as $$
  update public.games set status = 'finished', winner_id = p_winner, finished_at = now(),
    -- running_since is null when the game was paused.
    elapsed_ms = elapsed_ms + coalesce((extract(epoch from now() - running_since) * 1000)::bigint, 0),
    running_since = null
    where id = p_game;
$$;

-- Takes a player out of the race. The last one left wins. Otherwise the rest play on.
-- The squares of whoever left still count for lockout.
create function private.drop_out(p_game uuid, p_player uuid) returns void
language plpgsql set search_path = '' as $$
declare remaining uuid[];
begin
  update public.game_players set gave_up = true where game_id = p_game and player_id = p_player;
  select array_agg(player_id) into remaining
    from public.game_players where game_id = p_game and not gave_up;
  if cardinality(remaining) = 1 then perform private.finish(p_game, remaining[1]); end if;
end $$;

create function private.is_out(p_game uuid, p_player uuid) returns boolean
language sql stable set search_path = '' as $$
  select coalesce((select gave_up from public.game_players
    where game_id = p_game and player_id = p_player), true);
$$;

create function public.give_up(p_game uuid) returns text
language plpgsql security definer set search_path = '' as $$
declare
  p_player uuid := private.me();
  g public.games := private.member_game(p_player, p_game);
begin
  if g.status not in ('playing', 'paused') then return private.not_playing(g); end if;
  if private.is_out(p_game, p_player) then return 'You already gave up.'; end if;
  if (select count(*) from public.game_players where game_id = p_game) = 1 then
    return 'You are on your own here. Remove the game instead.';
  end if;
  perform private.drop_out(p_game, p_player);
  return null;
end $$;

create or replace function public.skip_penalty(p_game uuid, p_how text) returns text
language plpgsql security definer set search_path = '' as $$
declare
  p_player uuid := private.me();
  g public.games := private.member_game(p_player, p_game);
begin
  if g.status <> 'playing' then return private.not_playing(g); end if;
  if g.penalty_to is distinct from p_player then return 'You have no penalty.'; end if;
  if g.penalty_out is not null then return 'You already got out of it.'; end if;
  if private.is_out(p_game, p_player) then return 'You already gave up.'; end if;
  if p_how is null or p_how not in ('paid', 'forfeit') then return 'Pay or forfeit.'; end if;
  update public.games set penalty_out = p_how where id = p_game;
  if p_how = 'forfeit' then perform private.drop_out(p_game, p_player); end if;
  return null;
end $$;

create or replace function public.give_penalty(p_game uuid, p_to uuid) returns text
language plpgsql security definer set search_path = '' as $$
declare
  p_player uuid := private.me();
  g public.games := private.member_game(p_player, p_game);
begin
  if g.status <> 'playing' then return private.not_playing(g); end if;
  if g.penalty_challenge is null then return 'This game has no penalties.'; end if;
  if private.is_out(p_game, p_player) then return 'You gave up this game.'; end if;
  -- member_game locked the game, so only the first player gets past this.
  if g.penalty is not null then return 'Someone already did the penalty challenge.'; end if;
  if p_to is null or p_to = p_player or private.is_out(p_game, p_to) then return 'Pick an opponent.'; end if;
  update public.games set
    penalty = (select text from public.penalties where active order by random() limit 1),
    penalty_by = p_player, penalty_to = p_to,
    penalty_at_ms = elapsed_ms + (extract(epoch from now() - running_since) * 1000)::bigint
    where id = p_game;
  return null;
end $$;

-- src/progress.ts must agree with this.
create or replace function private.goal_met(g public.games, p_player uuid) returns boolean
language plpgsql set search_path = '' as $$
declare
  mine record;
  rivals uuid[];
begin
  if private.is_out(g.id, p_player) then return false; end if;
  select * into mine from private.standings(g) s where s.player_id = p_player;
  if private.reaches_goal(g.mode, mine.done) then return true; end if;
  if not g.lockout then return false; end if;
  -- Someone who gave up can neither win nor hold up the others.
  select coalesce(array_agg(player_id), '{}') into rivals from public.game_players
    where game_id = g.id and player_id <> p_player and not gave_up;
  if g.mode = 'most' then
    -- Alone there is nobody to lead, so only a full board counts.
    if cardinality(rivals) = 0 then return false; end if;
  -- Lockout can put the goal out of everyone's reach. Then most squares wins too.
  elsif private.reaches_goal(g.mode, mine.possible) or exists (
    select 1 from private.standings(g) s
    where s.player_id = any (rivals) and private.reaches_goal(g.mode, s.possible)
  ) then
    return false;
  end if;
  -- Most squares wins as soon as nobody can overtake. A tie goes to whoever got there first.
  return not exists (
    select 1 from private.standings(g) s
    where s.player_id = any (rivals) and (
      cardinality(s.possible) > cardinality(mine.done)
      or (cardinality(s.done) = cardinality(mine.done)
        and (s.last_at, s.player_id) < (mine.last_at, p_player))
    )
  );
end $$;

create or replace function public.set_square(p_game uuid, p_position int, p_done boolean) returns text
language plpgsql security definer set search_path = '' as $$
declare
  p_player uuid := private.me();
  g public.games := private.member_game(p_player, p_game);
  challenge text;
  holder text;
begin
  if g.status <> 'playing' then return private.not_playing(g); end if;
  if private.is_out(p_game, p_player) then return 'You gave up this game.'; end if;
  select t.text into challenge
    from public.game_tiles t join public.game_players p on p.game_id = t.game_id
    where t.game_id = p_game and p.player_id = p_player and t.position = p_position
      and t.board = case when g.mirror then 0 else p.mark end;
  if challenge is null then return 'That square cannot be marked.'; end if;
  if p_done then
    -- member_game locked the game, so two players cannot both get past this.
    if g.lockout then
      select n.username into holder
        from public.marks m
        join public.game_players p on p.game_id = m.game_id and p.player_id = m.player_id
        join public.players n on n.id = m.player_id
        join public.game_tiles t on t.game_id = m.game_id and t.position = m.position
          and t.board = case when g.mirror then 0 else p.mark end
        where m.game_id = p_game and m.player_id <> p_player and lower(t.text) = lower(challenge)
        limit 1;
      if holder is not null then return holder || ' already did that one.'; end if;
    end if;
    insert into public.marks (game_id, player_id, position) values (p_game, p_player, p_position)
      on conflict do nothing;
  else
    delete from public.marks where game_id = p_game and player_id = p_player and position = p_position;
  end if;
  return null;
end $$;

-- Works while paused too: otherwise pausing could rob someone of a win they had earned.
create or replace function public.confirm_win(p_game uuid) returns text
language plpgsql security definer set search_path = '' as $$
declare
  p_player uuid := private.me();
  g public.games := private.member_game(p_player, p_game);
begin
  if g.status not in ('playing', 'paused') then return private.not_playing(g); end if;
  if not private.goal_met(g, p_player) then return 'You have not met the goal yet.'; end if;
  perform private.finish(p_game, p_player);
  return null;
end $$;

-- Removes a game for good once everyone who played agrees. Nobody has to wait, in an
-- unfinished game, for a player who has not opened it in 7 days. p_agree false says no
-- for everyone. Returns 'removed', 'asked' or 'kept'.
drop function public.delete_game(uuid);
create function public.remove_game(p_game uuid, p_agree boolean) returns text
language plpgsql security definer set search_path = '' as $$
declare
  p_player uuid := private.me();
  g public.games := private.member_game(p_player, p_game);
begin
  if g.status = 'waiting' then raise exception 'That game has not started. Leave it instead.'; end if;
  if p_agree is not true then
    update public.game_players set wants_removed = false where game_id = p_game and wants_removed;
    return 'kept';
  end if;
  update public.game_players set wants_removed = true where game_id = p_game and player_id = p_player;
  if exists (
    select 1 from public.game_players p
    left join private.player_seen s on s.game_id = p.game_id and s.player_id = p.player_id
    where p.game_id = p_game and not p.wants_removed
      and (g.status = 'finished' or coalesce(s.at, g.started_at) > now() - interval '7 days')
  ) then return 'asked'; end if;
  delete from public.games where id = p_game;
  return 'removed';
end $$;

-- Clears the signed-in player's finished games that nobody else played in.
create function public.remove_solo_games() returns int
language plpgsql security definer set search_path = '' as $$
declare
  p_player uuid := private.me();
  n int;
begin
  delete from public.games g where g.status = 'finished'
    and exists (select 1 from public.game_players p where p.game_id = g.id and p.player_id = p_player)
    and not exists (select 1 from public.game_players p where p.game_id = g.id and p.player_id <> p_player);
  get diagnostics n = row_count;
  return n;
end $$;

drop function private.forfeiter(public.games);

---------- Changes to the lists ----------

-- Players who have entered the password before. A stranger guessing wrong on purpose
-- must not be able to lock them out.
create table private.editors (player_id uuid primary key references public.players (id) on delete cascade);
alter table private.admin_failures add column player_id uuid;

create or replace function private.admin_error(p_password text) returns text
language plpgsql security definer set search_path = '' as $$
declare
  h text;
  p uuid;
  known boolean;
begin
  select id into p from public.players where user_id = auth.uid();
  if p is null then return 'Sign in first.'; end if;
  perform pg_advisory_xact_lock(60601);
  delete from private.admin_failures where at < now() - interval '10 minutes';
  known := exists (select 1 from private.editors where player_id = p);
  if (select count(*) from private.admin_failures where not known or player_id = p) >= 10 then
    return 'Too many wrong passwords. Try again in 10 minutes.';
  end if;
  select password_hash into h from private.admin_secret;
  if h is null then return 'No admin password has been set.'; end if;
  if p_password is null or extensions.crypt(p_password, h) <> h then
    insert into private.admin_failures (player_id) values (p);
    return 'Wrong password.';
  end if;
  insert into private.editors values (p) on conflict do nothing;
  return null;
end $$;

drop function public.admin_save_challenge(text, bigint, text, text, text, text);
drop function public.admin_set_active(text, bigint, boolean);
drop function public.admin_save_penalty(text, bigint, text);
drop function public.admin_set_penalty_active(text, bigint, boolean);

-- Changes waiting for a second person. Rows go away once someone decides.
create table public.list_changes (
  id bigint generated always as identity primary key,
  action text not null check (action in ('add', 'edit', 'retire', 'restore')),
  list text not null check (list in ('standard', 'combat', 'penalties')),
  target_id bigint, -- in challenges or penalties; null when adding
  old_text text,
  new_text text,
  old_group text,
  new_group text,
  proposed_by uuid not null references public.players (id),
  created_at timestamptz not null default now(),
  check ((action = 'add') = (target_id is null))
);
create unique index list_changes_target on public.list_changes ((list = 'penalties'), target_id);
alter table public.list_changes enable row level security;
create policy "anyone can read" on public.list_changes for select using (true);
revoke all on public.list_changes from anon, authenticated;
grant select on public.list_changes to anon, authenticated;
alter publication supabase_realtime add table public.list_changes;

create function public.propose_change(
  p_password text, p_action text, p_list text, p_id bigint default null,
  p_text text default null, p_group text default null
) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  err text := private.admin_error(p_password);
  penalty boolean := p_list = 'penalties';
  longest int := case when p_list = 'penalties' then 160 else 80 end;
  t text := btrim(regexp_replace(coalesce(p_text, ''), '\s+', ' ', 'g'));
  g text := case when p_list <> 'penalties' then nullif(lower(btrim(coalesce(p_group, ''))), '') end;
  was_text text;
  was_group text;
  was_active boolean;
begin
  if err is not null then return jsonb_build_object('error', err); end if;
  if p_action <> 'add' then
    if penalty then
      select text, active into was_text, was_active from public.penalties where id = p_id;
    else
      select text, variation_group, active into was_text, was_group, was_active
        from public.challenges where id = p_id and deck = p_list;
    end if;
    if was_text is null then return jsonb_build_object('error', 'That one no longer exists.'); end if;
    if (p_action = 'retire' and not was_active) or (p_action = 'restore' and was_active) then
      return jsonb_build_object('error', 'Someone already did that.');
    end if;
  end if;
  if p_action in ('add', 'edit') then
    if char_length(t) not between 3 and longest then
      return jsonb_build_object('error', format('Use 3 to %s characters.', longest));
    end if;
    if char_length(g) > 40 then return jsonb_build_object('error', 'Group names can have 40 characters at most.'); end if;
    if p_action = 'edit' and t = was_text and g is not distinct from was_group then
      return jsonb_build_object('error', 'Nothing changed.');
    end if;
    if exists (select 1 from public.challenges c
        where c.deck = p_list and lower(c.text) = lower(t) and c.id is distinct from p_id)
      or (penalty and exists (select 1 from public.penalties c
        where lower(c.text) = lower(t) and c.id is distinct from p_id))
      or exists (select 1 from public.list_changes c
        where c.list = p_list and lower(c.new_text) = lower(t) and c.target_id is distinct from p_id)
      or (p_action = 'add' and exists (select 1 from public.list_changes c
        where c.list = p_list and lower(c.new_text) = lower(t))) then
      return jsonb_build_object('error', 'That one is already on the list or waiting for approval.');
    end if;
  else
    t := null;
    g := null;
  end if;
  if (select count(*) from public.list_changes) >= 100 then
    return jsonb_build_object('error', 'Too many changes are waiting. Decide on some first.');
  end if;
  insert into public.list_changes (action, list, target_id, old_text, new_text, old_group, new_group, proposed_by)
    values (p_action, p_list, case when p_action <> 'add' then p_id end, was_text, t, was_group, g, private.me());
  return jsonb_build_object('error', null);
exception
  when unique_violation then return jsonb_build_object('error', 'A change to that one is already waiting.');
  when check_violation or not_null_violation then return jsonb_build_object('error', 'That change does not make sense.');
end $$;

-- Someone other than the proposer approves. Either can turn it down.
create function public.decide_change(p_password text, p_id bigint, p_approve boolean) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  err text := private.admin_error(p_password);
  c public.list_changes;
  now_text text;
  now_group text;
begin
  if err is not null then return jsonb_build_object('error', err); end if;
  -- admin_error's lock keeps two decisions from racing.
  select * into c from public.list_changes where id = p_id;
  if not found then return jsonb_build_object('error', 'Someone already decided on that one.'); end if;
  if p_approve is not true then
    delete from public.list_changes where id = p_id;
    return jsonb_build_object('error', null);
  end if;
  if c.proposed_by = private.me() then
    return jsonb_build_object('error', 'Someone else has to approve your change.');
  end if;

  if c.action = 'add' and c.list = 'penalties' then
    insert into public.penalties (text) values (c.new_text);
  elsif c.action = 'add' then
    insert into public.challenges (deck, text, variation_group) values (c.list, c.new_text, c.new_group);
  elsif c.list = 'penalties' then
    update public.penalties set
      text = case when c.action = 'edit' then c.new_text else text end,
      active = case c.action when 'retire' then false when 'restore' then true else active end
      where id = c.target_id;
  else
    update public.challenges set
      text = case when c.action = 'edit' then c.new_text else text end,
      variation_group = case when c.action = 'edit' then c.new_group else variation_group end,
      active = case c.action when 'retire' then false when 'restore' then true else active end
      where id = c.target_id;
  end if;

  -- A game needs 25 topics for a board, one for the penalty challenge, and a penalty.
  if c.action in ('edit', 'retire') and (
    not exists (select 1 from public.penalties where active)
    or (c.list <> 'penalties' and (select count(distinct topic) from private.deck_topics(c.list)) < 26)
  ) then raise exception using errcode = 'TK001'; end if;

  delete from public.list_changes where id = p_id;
  return jsonb_build_object('error', null);
exception
  when sqlstate 'TK001' then
    return jsonb_build_object('error', 'That would leave too few to make a game. Add more first.');
  when unique_violation then
    return jsonb_build_object('error', 'That one is already on the list. Turn this change down.');
end $$;

---------- Wording: sentence case, with names from the game capitalised ----------

update public.challenges c set text = v.new_text from (values
  ('Bake a Bread', 'Bake bread'),
  ('Cook with golden apple', 'Cook with a golden apple'),
  ('Cook a Monster Meal', 'Cook a monster meal'),
  ('Get weapon with 50 or more power', 'Get a weapon with 50 or more power'),
  ('Get weapon with 70 or more power', 'Get a weapon with 70 or more power'),
  ('Find a sages will', 'Find a Sage''s Will'),
  ('Get arrested in Gerudo town', 'Get arrested in Gerudo Town'),
  ('Defeat a flux construct', 'Defeat a Flux Construct'),
  ('Defeat flux construct without climbing it', 'Defeat a Flux Construct without climbing it'),
  ('Defeat Kohga 2 Times', 'Defeat Kohga 2 times'),
  ('Take a photo of a defeated lynel', 'Take a photo of a defeated Lynel'),
  ('Send a korok to space', 'Send a Korok to space'),
  ('Complete 4 Shrines', 'Complete 4 shrines'),
  ('Complete 8 Shrines', 'Complete 8 shrines'),
  ('Complete 12 Shrines', 'Complete 12 shrines'),
  ('Break five weapons', 'Break 5 weapons'),
  ('Defeat a hinox', 'Defeat a Hinox'),
  ('Defeat 3 hinoxes', 'Defeat 3 Hinoxes'),
  ('Defeat hinox in 2 minutes (no retries)', 'Defeat a Hinox in 2 minutes (no retries)'),
  ('Defeat 2 hinoxes in 5 minutes (no retries)', 'Defeat 2 Hinoxes in 5 minutes (no retries)'),
  ('Defeat 2 different taluses', 'Defeat 2 different Taluses'),
  ('Defeat lynel with no shield + fairy', 'Defeat a Lynel with no shield + fairy'),
  ('Defeat white lynel', 'Defeat a white Lynel'),
  ('Defeat Lynel using only 2h swords, carrying 1 at a time', 'Defeat a Lynel using only 2h swords, carrying 1 at a time'),
  ('Defeat 10 gibdos', 'Defeat 10 Gibdos'),
  ('Defeat 20 gibdos', 'Defeat 20 Gibdos'),
  ('Defeat enemy using only wind', 'Defeat an enemy using only wind'),
  ('Kill enemy while shield surfing', 'Defeat an enemy while shield surfing'),
  ('Kill enemy by knocking off ledge', 'Defeat an enemy by knocking it off a ledge'),
  ('Kill enemy with fish infused weapon', 'Defeat an enemy with a fish-fused weapon'),
  ('Kill enemy with sneakstrike', 'Defeat an enemy with a sneakstrike'),
  ('Kill enemy while buffed by attack boost food', 'Defeat an enemy while buffed by attack boost food'),
  ('Kill enemy with spike ball', 'Defeat an enemy with a spike ball'),
  ('Kill an enemy with 4 elements', 'Defeat an enemy with 4 elements'),
  ('Kill 5 enemies in 1 minute (no retries)', 'Defeat 5 enemies in 1 minute (no retries)'),
  ('Kill 5 lizalfoses', 'Defeat 5 Lizalfos'),
  ('Kill wizzrobe with parry', 'Defeat a Wizzrobe with a parry'),
  ('Kill molduga with weapon infused from its parts', 'Defeat a Molduga with a weapon fused from its parts'),
  ('Kill Stalnox', 'Defeat a Stalnox'),
  ('Kill a monkey man (horriblin)', 'Defeat a monkey man (Horriblin)'),
  ('Take photo of, then kill, 10 different enemies', 'Take a photo of, then defeat, 10 different enemies'),
  ('Get enemy struck by lightning', 'Get an enemy struck by lightning'),
  ('Parry bow attack (no death retries)', 'Parry a bow attack (no death retries)'),
  ('Clear enemy camp with no weapon, bow, shield', 'Clear an enemy camp with no weapon, bow or shield'),
  ('Clear enemy camp with bloodmoon halfway in (no retries)', 'Clear an enemy camp with a Blood Moon halfway in (no retries)'),
  ('Clear Hyrule Field camp only on horseback (no retries)', 'Clear a Hyrule Field camp only on horseback (no retries)'),
  ('Without killing, steal enemy camp treasure', 'Steal an enemy camp''s treasure without killing'),
  ('Perform a flurry rush 5x in a row', 'Perform 5 flurry rushes in a row'),
  ('Kill Lurelin boss and 1 underling off boat to behelit song', 'Defeat the Lurelin boss and 1 underling off the boat to the Behelit song'),
  ('Kill Lurelin boss only. Escape.', 'Defeat only the Lurelin boss, then escape')
) v (old_text, new_text) where c.text = v.old_text;

---------- Who may call what ----------

do $$
declare f text;
begin
  foreach f in array array[
    'clean_username(text)', 'finish(uuid, uuid)', 'drop_out(uuid, uuid)', 'is_out(uuid, uuid)'
  ] loop
    execute format('revoke all on function private.%s from public, anon, authenticated', f);
  end loop;
  foreach f in array array[
    'give_up(uuid)', 'remove_game(uuid, boolean)', 'remove_solo_games()', 'admin_check(text)',
    'propose_change(text, text, text, bigint, text, text)', 'decide_change(text, bigint, boolean)'
  ] loop
    execute format('revoke all on function public.%s from public, anon', f);
    execute format('grant execute on function public.%s to authenticated', f);
  end loop;
end $$;
