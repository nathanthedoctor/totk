-- The host can cancel a game that is under way. It is deleted, so it is in nobody's history.
-- Returns its message instead of raising it, for the reason given for public.set_square.
create function public.cancel_game(p_game uuid) returns text
language plpgsql security definer set search_path = '' as $$
declare
  p_player uuid := private.me();
  g public.games := private.member_game(p_player, p_game);
begin
  if g.host_id <> p_player then return 'Only the host can cancel the game.'; end if;
  -- member_game locked the game, so a win confirmed first always counts.
  if g.status not in ('playing', 'paused') then return private.not_playing(g); end if;
  delete from public.games where id = p_game;
  return null;
end $$;
revoke all on function public.cancel_game(uuid) from public, anon;
grant execute on function public.cancel_game(uuid) to authenticated;
