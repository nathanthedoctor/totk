-- Chat between the players of one game. It is deleted when the game ends or is removed.

create table public.messages (
  id bigint generated always as identity primary key,
  game_id uuid not null references public.games (id) on delete cascade,
  -- No foreign key to players: a second path between games and players would make
  -- the API's joins between them ambiguous.
  player_id uuid not null,
  text text not null check (char_length(text) between 1 and 300),
  created_at timestamptz not null default now()
);
create index messages_game on public.messages (game_id, id);

-- Unlike the rest of a game, only its players can read this. Players' account ids are
-- hidden from the API, so the check has to run with the owner's rights.
create function private.in_game(p_game uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from public.game_players g join public.players p on p.id = g.player_id
    where g.game_id = p_game and p.user_id = auth.uid()
  );
$$;
revoke all on function private.in_game(uuid) from public, anon;
grant execute on function private.in_game(uuid) to authenticated;

alter table public.messages enable row level security;
create policy "players of the game can read" on public.messages
  for select to authenticated using (private.in_game(game_id));
revoke all on public.messages from anon, authenticated;
grant select on public.messages to authenticated;
alter publication supabase_realtime add table public.messages;

create function public.send_message(p_game uuid, p_text text) returns text
language plpgsql security definer set search_path = '' as $$
declare
  p_player uuid := private.me();
  g public.games := private.member_game(p_player, p_game);
  t text := btrim(regexp_replace(coalesce(p_text, ''), '\s+', ' ', 'g'));
begin
  if g.status = 'finished' then return 'The game is over, so its chat is closed.'; end if;
  if t = '' then return 'Type a message first.'; end if;
  if char_length(t) > 300 then return 'Messages can have 300 characters at most.'; end if;
  -- member_game locked the game, so parallel sends cannot slip past this.
  if (select count(*) from public.messages
      where game_id = p_game and player_id = p_player and created_at > now() - interval '10 seconds') >= 8 then
    return 'Slow down a little.';
  end if;
  insert into public.messages (game_id, player_id, text) values (p_game, p_player, t);
  return null;
end $$;
revoke all on function public.send_message(uuid, text) from public, anon;
grant execute on function public.send_message(uuid, text) to authenticated;

create function private.clear_chat() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  delete from public.messages where game_id = new.id;
  return null;
end $$;
revoke all on function private.clear_chat() from public, anon, authenticated;
create trigger clear_chat after update of status on public.games
  for each row when (new.status = 'finished' and old.status <> 'finished')
  execute function private.clear_chat();
