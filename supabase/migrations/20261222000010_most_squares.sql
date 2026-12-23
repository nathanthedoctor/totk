-- A fourth way to win: most squares. It needs lockout, because otherwise everyone could
-- always catch up and it would be the same as a full board.
alter table public.games drop constraint games_mode_check;
alter table public.games add constraint games_mode_check
  check (mode in ('line', 'three_lines', 'full', 'most'));
alter table public.games add constraint games_most_needs_lockout check (mode <> 'most' or lockout);

create or replace function private.reaches_goal(p_mode text, done int[]) returns boolean
language plpgsql immutable set search_path = '' as $$
declare lines int;
begin
  if p_mode in ('full', 'most') then return cardinality(done) = 25; end if;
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
  if private.forfeiter(g) = p_player then return false; end if;
  select * into mine from private.standings(g) s where s.player_id = p_player;
  if private.reaches_goal(g.mode, mine.done) then return true; end if;
  if not g.lockout then return false; end if;
  if g.mode = 'most' then
    -- Alone there is nobody to lead, so only a full board counts.
    if not exists (
      select 1 from public.game_players p
      where p.game_id = g.id and p.player_id <> p_player and p.player_id is distinct from private.forfeiter(g)
    ) then return false; end if;
  -- Lockout can put the goal out of everyone's reach. Then most squares wins too.
  elsif exists (select 1 from private.standings(g) s
    where s.player_id is distinct from private.forfeiter(g) and private.reaches_goal(g.mode, s.possible)) then
    return false;
  end if;
  -- Most squares wins as soon as nobody can overtake. A tie goes to whoever got there first.
  return not exists (
    select 1 from private.standings(g) s
    where s.player_id <> p_player and s.player_id is distinct from private.forfeiter(g) and (
      cardinality(s.possible) > cardinality(mine.done)
      or (cardinality(s.done) = cardinality(mine.done)
        and (s.last_at, s.player_id) < (mine.last_at, p_player))
    )
  );
end $$;
