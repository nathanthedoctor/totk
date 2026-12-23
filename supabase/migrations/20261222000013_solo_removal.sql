-- Only finished solo games can be removed. Chat stays open for an hour after a game.

---------- Removing games ----------

drop function public.remove_game(uuid, boolean);
create function public.remove_game(p_game uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare g public.games := private.member_game(private.me(), p_game);
begin
  if g.status <> 'finished' then raise exception 'Only finished games can be removed.'; end if;
  if (select count(*) from public.game_players where game_id = p_game) > 1 then
    raise exception 'Games with other players cannot be removed.';
  end if;
  delete from public.games where id = p_game;
end $$;
revoke all on function public.remove_game(uuid) from public, anon;
grant execute on function public.remove_game(uuid) to authenticated;
alter table public.game_players drop column wants_removed;

-- As before, without noting when each player was last here. Only shared removal used that.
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
  return g;
end $$;
drop table private.player_seen;

---------- Giving up alone ----------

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
    raise exception 'You have 20 unfinished games. Finish or give up some first.';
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

-- Takes a player out of the race. The last one left wins, and otherwise the rest play on.
-- Giving up alone ends the game with no winner.
create or replace function private.drop_out(p_game uuid, p_player uuid) returns void
language plpgsql set search_path = '' as $$
declare remaining uuid[];
begin
  update public.game_players set gave_up = true where game_id = p_game and player_id = p_player;
  select coalesce(array_agg(player_id), '{}') into remaining
    from public.game_players where game_id = p_game and not gave_up;
  if cardinality(remaining) <= 1 then perform private.finish(p_game, remaining[1]); end if;
end $$;

create or replace function public.give_up(p_game uuid) returns text
language plpgsql security definer set search_path = '' as $$
declare
  p_player uuid := private.me();
  g public.games := private.member_game(p_player, p_game);
begin
  if g.status not in ('playing', 'paused') then return private.not_playing(g); end if;
  if private.is_out(p_game, p_player) then return 'You already gave up.'; end if;
  perform private.drop_out(p_game, p_player);
  return null;
end $$;

---------- Chat for an hour after the game ----------

drop trigger clear_chat on public.games;
drop function private.clear_chat();

create or replace function public.send_message(p_game uuid, p_text text) returns text
language plpgsql security definer set search_path = '' as $$
declare
  p_player uuid := private.me();
  g public.games := private.member_game(p_player, p_game);
  t text := btrim(regexp_replace(coalesce(p_text, ''), '\s+', ' ', 'g'));
begin
  if g.finished_at < now() - interval '1 hour' then return 'This chat has closed.'; end if;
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

-- Unreadable after exactly an hour, even before the job below has deleted it.
create or replace function private.in_game(p_game uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from public.game_players g
    join public.players p on p.id = g.player_id
    join public.games x on x.id = g.game_id
    where g.game_id = p_game and p.user_id = auth.uid()
      and (x.finished_at is null or x.finished_at > now() - interval '1 hour')
  );
$$;

create extension if not exists pg_cron;

create function private.delete_old_chat() returns void
language sql set search_path = '' as $$
  delete from public.messages m using public.games g
    where g.id = m.game_id and g.finished_at < now() - interval '1 hour';
  -- The scheduler keeps a log of every run.
  delete from cron.job_run_details where end_time < now() - interval '7 days';
$$;
revoke all on function private.delete_old_chat() from public, anon, authenticated;

select cron.schedule('delete-old-chat', '*/10 * * * *', 'select private.delete_old_chat()');
