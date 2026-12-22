-- Marking squares, the shared clock, and confirming a win.
-- Functions that may pause a forgotten game RETURN their message instead of raising
-- it, because an exception would roll that pause back.

-- Deliberately references only game_players: a second foreign key would make this look
-- like a join table to the API and make existing nested queries ambiguous.
create table public.marks (
  game_id uuid not null,
  player_id uuid not null,
  position smallint not null check (position between 0 and 24),
  created_at timestamptz not null default now(),
  primary key (game_id, player_id, position),
  foreign key (game_id, player_id) references public.game_players (game_id, player_id) on delete cascade
);
alter table public.marks enable row level security;
create policy "anyone can read" on public.marks for select using (true);
revoke all on public.marks from anon, authenticated;
grant select on public.marks to anon, authenticated;
alter publication supabase_realtime add table public.marks;

-- When anyone last had the board open. Kept off public.games so that a heartbeat
-- does not make every open page reload.
create table private.game_seen (
  game_id uuid primary key references public.games (id) on delete cascade,
  at timestamptz not null
);

-- Locks a game for one of its players. If nobody had the board open for 2 hours the
-- clock was forgotten, so pause it as of when it was last open.
create function private.member_game(p_player uuid, p_game uuid) returns public.games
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
  return g;
end $$;

create function private.not_playing(g public.games) returns text
language sql set search_path = '' as $$
  select case g.status
    when 'playing' then null
    when 'paused' then 'The game is paused. Resume it first.'
    when 'finished' then 'This game is over.'
    else 'The game has not started yet.' end;
$$;

-- Called while a board is open. Returns the server's time in ms, for the clock.
create function public.heartbeat(p_player uuid, p_game uuid) returns bigint
language plpgsql security definer set search_path = '' as $$
begin
  perform private.member_game(p_player, p_game);
  return (extract(epoch from clock_timestamp()) * 1000)::bigint;
end $$;

create function public.set_square(p_player uuid, p_game uuid, p_position int, p_done boolean) returns text
language plpgsql security definer set search_path = '' as $$
declare g public.games := private.member_game(p_player, p_game);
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

create function public.set_paused(p_player uuid, p_game uuid, p_paused boolean) returns text
language plpgsql security definer set search_path = '' as $$
declare g public.games := private.member_game(p_player, p_game);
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

create function private.goal_met(g public.games, p_player uuid) returns boolean
language plpgsql set search_path = '' as $$
declare
  done int[];
  lines int;
begin
  select coalesce(array_agg(position::int), '{}') into done
    from public.marks where game_id = g.id and player_id = p_player;
  if g.free_centre then done := done || 12; end if;
  if g.mode = 'full' then return cardinality(done) = 25; end if;
  select count(*) into lines from (
    select array_agg(r * 5 + c) as line from generate_series(0, 4) r, generate_series(0, 4) c group by r
    union all
    select array_agg(r * 5 + c) from generate_series(0, 4) r, generate_series(0, 4) c group by c
    union all select array[0, 6, 12, 18, 24]
    union all select array[4, 8, 12, 16, 20]
  ) all_lines where line <@ done;
  return lines >= case g.mode when 'line' then 1 else 3 end;
end $$;

create function public.confirm_win(p_player uuid, p_game uuid) returns text
language plpgsql security definer set search_path = '' as $$
declare g public.games := private.member_game(p_player, p_game);
begin
  if g.status <> 'playing' then return private.not_playing(g); end if;
  if not private.goal_met(g, p_player) then return 'You have not met the goal yet.'; end if;
  update public.games set status = 'finished', winner_id = p_player, finished_at = now(),
    running_since = null,
    elapsed_ms = elapsed_ms + (extract(epoch from now() - running_since) * 1000)::bigint
    where id = p_game;
  return null;
end $$;

create function public.delete_game(p_player uuid, p_game uuid) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if not exists (select 1 from public.games where id = p_game and host_id = p_player) then
    raise exception 'Only the host can delete the game.';
  end if;
  delete from public.games where id = p_game;
end $$;

do $$
declare f text;
begin
  foreach f in array array[
    'member_game(uuid, uuid)', 'not_playing(public.games)', 'goal_met(public.games, uuid)'
  ] loop
    execute format('revoke all on function private.%s from public, anon, authenticated', f);
  end loop;
  foreach f in array array[
    'heartbeat(uuid, uuid)', 'set_square(uuid, uuid, int, boolean)', 'set_paused(uuid, uuid, boolean)',
    'confirm_win(uuid, uuid)', 'delete_game(uuid, uuid)'
  ] loop
    execute format('revoke all on function public.%s from public', f);
    execute format('grant execute on function public.%s to anon, authenticated', f);
  end loop;
end $$;
