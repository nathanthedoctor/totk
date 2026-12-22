-- Players, games and the waiting room. Tables are readable by everyone; writes go
-- only through the functions below. Errors meant for players are raised as P0001.

create table public.players (
  id uuid primary key default gen_random_uuid(),
  username text not null check (char_length(username) between 2 and 20),
  created_at timestamptz not null default now()
);
create unique index players_username on public.players (lower(username));

create table public.games (
  id uuid primary key default gen_random_uuid(),
  code text not null unique,
  host_id uuid not null references public.players (id),
  deck text not null check (deck in ('standard', 'combat')),
  mode text not null check (mode in ('line', 'three_lines', 'full')),
  free_centre boolean not null default false,
  status text not null default 'waiting' check (status in ('waiting', 'playing', 'paused', 'finished')),
  -- Clock: elapsed_ms holds finished stretches; running_since is set while it runs.
  elapsed_ms bigint not null default 0,
  running_since timestamptz,
  winner_id uuid references public.players (id),
  created_at timestamptz not null default now(),
  started_at timestamptz,
  finished_at timestamptz
);
create index games_status on public.games (status, created_at desc);

create table public.game_players (
  game_id uuid not null references public.games (id) on delete cascade,
  player_id uuid not null references public.players (id),
  mark smallint not null check (mark between 0 and 5), -- colour + symbol pair
  joined_at timestamptz not null default now(),
  primary key (game_id, player_id),
  unique (game_id, mark)
);

create table public.game_tiles (
  game_id uuid not null references public.games (id) on delete cascade,
  position smallint not null check (position between 0 and 24),
  text text, -- a copy, so later edits never change a live board; null = free centre
  primary key (game_id, position)
);

do $$
declare t text;
begin
  foreach t in array array['players', 'games', 'game_players', 'game_tiles'] loop
    execute format('alter table public.%I enable row level security', t);
    execute format('create policy "anyone can read" on public.%I for select using (true)', t);
    execute format('revoke all on public.%I from anon, authenticated', t);
    execute format('grant select on public.%I to anon, authenticated', t);
  end loop;
end $$;

alter publication supabase_realtime add table public.games, public.game_players;

-- Username only: typing an existing name signs in as that player.
create function public.sign_in(p_username text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  n text := btrim(regexp_replace(coalesce(p_username, ''), '\s+', ' ', 'g'));
  p public.players;
begin
  if char_length(n) not between 2 and 20 then
    raise exception 'Usernames need 2 to 20 characters.';
  end if;
  insert into public.players (username) values (n) on conflict (lower(username)) do nothing;
  select * into p from public.players where lower(username) = lower(n);
  return jsonb_build_object('id', p.id, 'username', p.username);
end $$;

-- Locks and returns a game that has not started yet.
create function private.waiting_game(p_game uuid) returns public.games
language plpgsql set search_path = '' as $$
declare g public.games;
begin
  select * into g from public.games where id = p_game for update;
  if not found then raise exception 'That game no longer exists.'; end if;
  if g.status <> 'waiting' then raise exception 'That game has already started.'; end if;
  return g;
end $$;

create function public.create_game(
  p_player uuid, p_deck text, p_mode text, p_free_centre boolean
) returns text
language plpgsql security definer set search_path = '' as $$
declare
  letters constant text := 'ABCDEFGHJKMNPQRSTUVWXYZ';
  c text;
  g uuid;
begin
  if not exists (select 1 from public.players where id = p_player) then
    raise exception 'Sign in again to start a game.';
  end if;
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

create function public.join_game(p_player uuid, p_game uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare m smallint;
begin
  if not exists (select 1 from public.players where id = p_player) then
    raise exception 'Sign in again to join.';
  end if;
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

-- A player leaves; if the host leaves, the game is cancelled.
create function public.leave_game(p_player uuid, p_game uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare g public.games := private.waiting_game(p_game);
begin
  if g.host_id = p_player then
    delete from public.games where id = p_game;
  else
    delete from public.game_players where game_id = p_game and player_id = p_player;
  end if;
end $$;

create function public.choose_mark(p_player uuid, p_game uuid, p_mark int) returns void
language plpgsql security definer set search_path = '' as $$
begin
  perform private.waiting_game(p_game);
  update public.game_players set mark = p_mark where game_id = p_game and player_id = p_player;
exception when unique_violation then
  raise exception 'Someone just took that one.';
end $$;

create function public.start_game(p_player uuid, p_game uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare
  g public.games := private.waiting_game(p_game);
  need int := case when g.free_centre then 24 else 25 end;
  picks text[];
begin
  if g.host_id <> p_player then raise exception 'Only the host can start the game.'; end if;
  -- One random candidate per variation group, plus every standalone challenge.
  select array_agg(text) into picks from (
    select text from (
      select distinct on (variation_group, case when variation_group is null then id end) text
      from public.challenges
      where deck = g.deck and active
      order by variation_group, case when variation_group is null then id end, random()
    ) candidates
    order by random() limit need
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

revoke all on function private.waiting_game(uuid) from public, anon, authenticated;
do $$
declare f text;
begin
  foreach f in array array[
    'sign_in(text)', 'create_game(uuid, text, text, boolean)', 'join_game(uuid, uuid)',
    'leave_game(uuid, uuid)', 'choose_mark(uuid, uuid, int)', 'start_game(uuid, uuid)'
  ] loop
    execute format('revoke all on function public.%s from public', f);
    execute format('grant execute on function public.%s to anon, authenticated', f);
  end loop;
end $$;
