-- Everyone gets their own penalty challenge and their own penalty to give, even in mirror
-- games. Until it is given, only the giver can see either. There is no way out any more:
-- the punished player just says when they have done it.

create table public.penalty_cards (
  game_id uuid not null references public.games (id) on delete cascade,
  -- Who can give it. No foreign keys to players, for the reason given for public.marks.
  player_id uuid not null,
  challenge text not null, -- copies, so later edits never change a live game
  penalty text not null,
  given_to uuid,
  given_at_ms bigint, -- on the game's clock
  done boolean not null default false,
  primary key (game_id, player_id)
);

-- Players' account ids are hidden from the API, so the check has to run with the owner's rights.
create function private.is_me(p_player uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.players where id = p_player and user_id = auth.uid());
$$;
revoke all on function private.is_me(uuid) from public, anon;
grant execute on function private.is_me(uuid) to authenticated;

alter table public.penalty_cards enable row level security;
create policy "secret until given" on public.penalty_cards
  for select to authenticated using (given_to is not null or private.is_me(player_id));
revoke all on public.penalty_cards from anon, authenticated;
grant select on public.penalty_cards to authenticated;
alter publication supabase_realtime add table public.penalty_cards;

-- Penalties from earlier games. Those games are over, so nothing is left to do.
insert into public.penalty_cards (game_id, player_id, challenge, penalty, given_to, given_at_ms, done)
  select id, penalty_by, penalty_challenge, penalty, penalty_to, penalty_at_ms, true
  from public.games where penalty is not null;

drop function public.skip_penalty(uuid, text);
alter table public.games
  drop column penalty_challenge, drop column penalty, drop column penalty_by,
  drop column penalty_to, drop column penalty_at_ms, drop column penalty_out;

create or replace function public.start_game(p_game uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare
  p_player uuid := private.me();
  g public.games := private.waiting_game(p_game);
  b smallint;
  picks text[];
  giver uuid;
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
  -- Alone there is nobody to punish.
  if g.penalties and (select count(*) from public.game_players where game_id = p_game) > 1 then
    for giver in select player_id from public.game_players where game_id = p_game loop
      insert into public.penalty_cards (game_id, player_id, challenge, penalty) values (
        p_game, giver,
        -- Best is a topic that is on no other card and on nobody's board. Many different
        -- boards can use up a deck, so this falls back one step at a time.
        (select d.text from private.deck_topics(g.deck) d
          order by
            exists (select 1 from public.penalty_cards c
              where c.game_id = p_game and lower(c.challenge) = lower(d.text)),
            exists (select 1 from public.penalty_cards c
              join private.deck_topics(g.deck) used on lower(used.text) = lower(c.challenge)
              where c.game_id = p_game and used.topic = d.topic),
            exists (select 1 from public.game_tiles t
              where t.game_id = p_game and lower(t.text) = lower(d.text)),
            exists (select 1 from public.game_tiles t
              join private.deck_topics(g.deck) used on lower(used.text) = lower(t.text)
              where t.game_id = p_game and used.topic = d.topic),
            random()
          limit 1),
        -- Repeats only if there are fewer penalties than players.
        (select p.text from public.penalties p where p.active
          order by
            exists (select 1 from public.penalty_cards c where c.game_id = p_game and c.penalty = p.text),
            random()
          limit 1)
      );
    end loop;
  end if;
  update public.games set status = 'playing', started_at = now(), running_since = now()
    where id = p_game;
end $$;

create or replace function public.give_penalty(p_game uuid, p_to uuid) returns text
language plpgsql security definer set search_path = '' as $$
declare
  p_player uuid := private.me();
  g public.games := private.member_game(p_player, p_game);
  card public.penalty_cards;
begin
  if g.status <> 'playing' then return private.not_playing(g); end if;
  select * into card from public.penalty_cards where game_id = p_game and player_id = p_player;
  if not found then return 'This game has no penalties.'; end if;
  if private.is_out(p_game, p_player) then return 'You gave up this game.'; end if;
  if card.given_to is not null then return 'You already gave your penalty.'; end if;
  if p_to is null or p_to = p_player or private.is_out(p_game, p_to) then return 'Pick an opponent.'; end if;
  update public.penalty_cards set given_to = p_to,
    given_at_ms = g.elapsed_ms + (extract(epoch from now() - g.running_since) * 1000)::bigint
    where game_id = p_game and player_id = p_player;
  return null;
end $$;

-- The punished player says they have done the penalty that p_from gave them. Works while
-- paused too, because some penalties have to be finished before playing on.
create function public.finish_penalty(p_game uuid, p_from uuid) returns text
language plpgsql security definer set search_path = '' as $$
declare
  p_player uuid := private.me();
  g public.games := private.member_game(p_player, p_game);
begin
  if g.status not in ('playing', 'paused') then return private.not_playing(g); end if;
  update public.penalty_cards set done = true
    where game_id = p_game and player_id = p_from and given_to = p_player;
  if not found then return 'You have no such penalty.'; end if;
  return null;
end $$;
revoke all on function public.finish_penalty(uuid, uuid) from public, anon;
grant execute on function public.finish_penalty(uuid, uuid) to authenticated;
