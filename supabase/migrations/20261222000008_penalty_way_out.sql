-- Ways out of a penalty: pay the opponent who gave it $5, or forfeit the game.
-- The app only records the choice. Players settle the money themselves.

-- $5 is now the way out, not a penalty.
update public.penalties set active = false where text = 'Give your opponent $5.';

alter table public.games add column penalty_out text check (penalty_out in ('paid', 'forfeit'));

-- Whoever forfeited, or null. Their squares still count for lockout.
create function private.forfeiter(g public.games) returns uuid
language sql immutable set search_path = '' as $$
  select case when g.penalty_out = 'forfeit' then g.penalty_to end;
$$;
revoke all on function private.forfeiter(public.games) from public, anon, authenticated;

create function public.skip_penalty(p_game uuid, p_how text) returns text
language plpgsql security definer set search_path = '' as $$
declare
  p_player uuid := private.me();
  g public.games := private.member_game(p_player, p_game);
  remaining uuid[];
begin
  if g.status <> 'playing' then return private.not_playing(g); end if;
  if g.penalty_to is distinct from p_player then return 'You have no penalty.'; end if;
  if g.penalty_out is not null then return 'You already got out of it.'; end if;
  if p_how is null or p_how not in ('paid', 'forfeit') then return 'Pay or forfeit.'; end if;
  update public.games set penalty_out = p_how where id = p_game;
  if p_how = 'forfeit' then
    select array_agg(player_id) into remaining
      from public.game_players where game_id = p_game and player_id <> p_player;
    -- With one player left, they win. Otherwise the rest play on.
    if cardinality(remaining) = 1 then
      update public.games set status = 'finished', winner_id = remaining[1], finished_at = now(),
        running_since = null,
        elapsed_ms = elapsed_ms + (extract(epoch from now() - running_since) * 1000)::bigint
        where id = p_game;
    end if;
  end if;
  return null;
end $$;
revoke all on function public.skip_penalty(uuid, text) from public, anon;
grant execute on function public.skip_penalty(uuid, text) to authenticated;

-- As before, but someone who forfeited can neither win nor hold up the others.
-- src/progress.ts must agree with this.
create or replace function private.goal_met(g public.games, p_player uuid) returns boolean
language plpgsql set search_path = '' as $$
declare mine record;
begin
  if private.forfeiter(g) = p_player then return false; end if;
  select * into mine from private.standings(g) s where s.player_id = p_player;
  if private.reaches_goal(g.mode, mine.done) then return true; end if;
  if not g.lockout then return false; end if;
  -- Lockout can put the goal out of everyone's reach. Then the most squares wins, as soon
  -- as nobody can overtake. A tie goes to whoever got there first.
  if exists (select 1 from private.standings(g) s
    where s.player_id is distinct from private.forfeiter(g) and private.reaches_goal(g.mode, s.possible)) then
    return false;
  end if;
  return not exists (
    select 1 from private.standings(g) s
    where s.player_id <> p_player and s.player_id is distinct from private.forfeiter(g) and (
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
  if private.forfeiter(g) = p_player then return 'You forfeited this game.'; end if;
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
