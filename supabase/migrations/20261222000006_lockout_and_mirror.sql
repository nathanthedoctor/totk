-- Two optional modes.
-- Lockout: once someone does a challenge, nobody else in the game can.
-- Mirror: everyone gets the same board. Without it each player gets their own.

-- Games made before this shared one board and had no lockout.
alter table public.games
  add column lockout boolean not null default false,
  add column mirror boolean not null default true;

-- Board 0 is everyone's in a mirror game. Otherwise a board's number is its player's mark,
-- which is unique in a game and cannot change after the start.
alter table public.game_tiles add column board smallint not null default 0;
alter table public.game_tiles drop constraint game_tiles_pkey;
alter table public.game_tiles add primary key (game_id, board, position);

drop function public.create_game(text, text, boolean);
create function public.create_game(
  p_deck text, p_mode text, p_free_centre boolean,
  p_lockout boolean default false, p_mirror boolean default true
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
    insert into public.games (code, host_id, deck, mode, free_centre, lockout, mirror)
    values (c, p_player, p_deck, p_mode, p_free_centre, p_lockout, p_mirror)
    on conflict (code) do nothing returning id into g;
    exit when g is not null;
  end loop;
  insert into public.game_players (game_id, player_id, mark) values (g, p_player, 0);
  return c;
end $$;
revoke all on function public.create_game(text, text, boolean, boolean, boolean) from public, anon;
grant execute on function public.create_game(text, text, boolean, boolean, boolean) to authenticated;

-- Draws one board of 25 texts, with null for a free centre.
create function private.draw_board(p_deck text, p_free_centre boolean) returns text[]
language plpgsql set search_path = '' as $$
declare
  need int := case when p_free_centre then 24 else 25 end;
  picks text[];
begin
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
              and (p_deck = 'mixed' or o.deck = p_deck) limit 1),
          'text:' || lower(c.text)) as topic
        from public.challenges c
        where c.active and (p_deck = 'mixed' or c.deck = p_deck)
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
  if p_free_centre then picks := picks[1:12] || array[null::text] || picks[13:24]; end if;
  return picks;
end $$;

create or replace function public.start_game(p_game uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare
  p_player uuid := private.me();
  g public.games := private.waiting_game(p_game);
  b smallint;
  picks text[];
begin
  if g.host_id <> p_player then raise exception 'Only the host can start the game.'; end if;
  for b in
    select 0 where g.mirror
    union all
    select mark from public.game_players where game_id = p_game and not g.mirror
  loop
    picks := private.draw_board(g.deck, g.free_centre);
    insert into public.game_tiles (game_id, board, position, text)
      select p_game, b, i - 1, picks[i] from generate_series(1, 25) i;
  end loop;
  update public.games set status = 'playing', started_at = now(), running_since = now()
    where id = p_game;
end $$;

-- What each player has done, and what they could still do. Challenges are matched by
-- text, because the same one can sit in different places on different boards.
create function private.standings(g public.games)
returns table (player_id uuid, done int[], possible int[], last_at timestamptz)
language sql stable set search_path = '' as $$
  with squares as (
    select p.player_id, t.position::int as position, lower(t.text) as text, m.created_at
    from public.game_players p
    join public.game_tiles t
      on t.game_id = p.game_id and t.board = case when g.mirror then 0 else p.mark end
    left join public.marks m
      on m.game_id = p.game_id and m.player_id = p.player_id and m.position = t.position
    where p.game_id = g.id
  )
  select s.player_id,
    coalesce(array_agg(s.position) filter (where s.text is null or s.created_at is not null), '{}'),
    coalesce(array_agg(s.position) filter (where s.text is null or s.created_at is not null
      or not g.lockout or not exists (
        select 1 from squares o
        where o.text = s.text and o.created_at is not null and o.player_id <> s.player_id
      )), '{}'),
    max(s.created_at)
  from squares s group by s.player_id;
$$;

create function private.reaches_goal(p_mode text, done int[]) returns boolean
language plpgsql immutable set search_path = '' as $$
declare lines int;
begin
  if p_mode = 'full' then return cardinality(done) = 25; end if;
  select count(*) into lines from (
    select array_agg(r * 5 + c) as line from generate_series(0, 4) r, generate_series(0, 4) c group by r
    union all
    select array_agg(r * 5 + c) from generate_series(0, 4) r, generate_series(0, 4) c group by c
    union all select array[0, 6, 12, 18, 24]
    union all select array[4, 8, 12, 16, 20]
  ) all_lines where line <@ done;
  return lines >= case p_mode when 'line' then 1 else 3 end;
end $$;

-- src/progress.ts must agree with this.
create or replace function private.goal_met(g public.games, p_player uuid) returns boolean
language plpgsql set search_path = '' as $$
declare mine record;
begin
  select * into mine from private.standings(g) s where s.player_id = p_player;
  if private.reaches_goal(g.mode, mine.done) then return true; end if;
  if not g.lockout then return false; end if;
  -- Lockout can put the goal out of everyone's reach. Then the most squares wins, as soon
  -- as nobody can overtake. A tie goes to whoever got there first.
  if exists (select 1 from private.standings(g) s where private.reaches_goal(g.mode, s.possible)) then
    return false;
  end if;
  return not exists (
    select 1 from private.standings(g) s
    where s.player_id <> p_player and (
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

revoke all on function private.draw_board(text, boolean) from public, anon, authenticated;
revoke all on function private.standings(public.games) from public, anon, authenticated;
revoke all on function private.reaches_goal(text, int[]) from public, anon, authenticated;
