-- Penalties mode: one extra challenge per game that is on nobody's board. The first player
-- to do it fills no square, but gives an opponent a random real-world penalty.

create table public.penalties (
  id bigint generated always as identity primary key,
  text text not null unique,
  active boolean not null default true
);
alter table public.penalties enable row level security;
create policy "anyone can read" on public.penalties for select using (true);
revoke all on public.penalties from anon, authenticated;
grant select on public.penalties to anon, authenticated;

insert into public.penalties (text) values
  ('Wash every dish in the sink. No playing until you finish.'),
  ('Build a card house three stories high. No playing until you finish.'),
  ('Play blindfolded for 10 minutes.'),
  ('Play with your controller upside down for 10 minutes.'),
  ('Mute the TV and play upbeat polka for the rest of the game.'),
  ('Play in winter gloves for 30 minutes.'),
  ('Stand up for the rest of the game.'),
  ('Narrate everything you do for the rest of the game.'),
  ('Call your opponent "Your Majesty" for the rest of the game. Do 20 pushups each time you forget.'),
  ('Give your opponent $5.'),
  ('Drink a beer. If you don''t have one, go buy one, then drink it.'),
  ('Record yourself singing the Zelda theme and send it to a person of your choice.'),
  ('Drop 5 weapons off a sky island, then teleport somewhere else.'),
  ('Play with Link in his underwear for 1 hour.'),
  ('No fast travel for 20 minutes.'),
  ('Do 10 pushups for each challenge your opponent has completed. No playing until you finish.');

-- penalty itself stays null until someone earns it, because anyone can read this table.
-- The player columns are not foreign keys, for the reason given for public.marks.
alter table public.games
  add column penalties boolean not null default false,
  add column penalty_challenge text,
  add column penalty text,
  add column penalty_by uuid,
  add column penalty_to uuid,
  add column penalty_at_ms bigint; -- on the game's clock

drop function public.create_game(text, text, boolean, boolean, boolean);
create function public.create_game(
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
revoke all on function public.create_game(text, text, boolean, boolean, boolean, boolean) from public, anon;
grant execute on function public.create_game(text, text, boolean, boolean, boolean, boolean) to authenticated;

-- A deck's active challenges with their topics. A topic is a variation group, or the
-- challenge itself. In a mixed game a standalone challenge joins the group its twin has in
-- the other deck.
create function private.deck_topics(p_deck text) returns table (deck text, text text, topic text)
language sql stable set search_path = '' as $$
  select c.deck, c.text, coalesce(
    c.variation_group,
    (select o.variation_group from public.challenges o
      where lower(o.text) = lower(c.text) and o.variation_group is not null
        and (p_deck = 'mixed' or o.deck = p_deck) limit 1),
    'text:' || lower(c.text))
  from public.challenges c
  where c.active and (p_deck = 'mixed' or c.deck = p_deck);
$$;

create or replace function private.draw_board(p_deck text, p_free_centre boolean) returns text[]
language plpgsql set search_path = '' as $$
declare
  need int := case when p_free_centre then 24 else 25 end;
  picks text[];
begin
  -- Challenges on the same topic never share a board.
  select array_agg(drawn.text order by random()) into picks from (
    select one_each.text from (
      select distinct on (d.topic) d.deck, d.text
      from private.deck_topics(p_deck) d
      order by d.topic, random()
    ) one_each
    -- Alternates between decks, so a mixed board is half and half.
    order by row_number() over (partition by one_each.deck order by random()), random()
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
  extra text;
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
    -- A topic on nobody's board if there is one: many different boards can use up a deck.
    -- Failing that, at least a challenge that is on nobody's board.
    select d.text into extra from private.deck_topics(g.deck) d
      order by
        exists (select 1 from public.game_tiles t
          where t.game_id = p_game and lower(t.text) = lower(d.text)),
        exists (select 1 from public.game_tiles t
          join private.deck_topics(g.deck) used on lower(used.text) = lower(t.text)
          where t.game_id = p_game and used.topic = d.topic),
        random()
      limit 1;
  end if;
  update public.games set status = 'playing', started_at = now(), running_since = now(),
    penalty_challenge = extra where id = p_game;
end $$;

create function public.give_penalty(p_game uuid, p_to uuid) returns text
language plpgsql security definer set search_path = '' as $$
declare
  p_player uuid := private.me();
  g public.games := private.member_game(p_player, p_game);
begin
  if g.status <> 'playing' then return private.not_playing(g); end if;
  if g.penalty_challenge is null then return 'This game has no penalties.'; end if;
  -- member_game locked the game, so only the first player gets past this.
  if g.penalty is not null then return 'Someone already did the penalty challenge.'; end if;
  if p_to = p_player or not exists (
    select 1 from public.game_players where game_id = p_game and player_id = p_to
  ) then return 'Pick an opponent.'; end if;
  update public.games set
    penalty = (select text from public.penalties where active order by random() limit 1),
    penalty_by = p_player, penalty_to = p_to,
    penalty_at_ms = elapsed_ms + (extract(epoch from now() - running_since) * 1000)::bigint
    where id = p_game;
  return null;
end $$;

revoke all on function private.deck_topics(text) from public, anon, authenticated;
revoke all on function public.give_penalty(uuid, uuid) from public, anon;
grant execute on function public.give_penalty(uuid, uuid) to authenticated;
