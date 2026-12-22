-- Challenge library. Everyone can read it; writes go only through the
-- password-checked functions below.
create extension if not exists pgcrypto with schema extensions;

create table public.challenges (
  id bigint generated always as identity primary key,
  deck text not null check (deck in ('standard', 'combat')),
  text text not null check (char_length(btrim(text)) between 3 and 80),
  variation_group text check (variation_group is null or char_length(variation_group) between 1 and 40),
  active boolean not null default true,
  added_by text check (added_by is null or char_length(added_by) <= 30),
  created_at timestamptz not null default now()
);
create unique index challenges_deck_text on public.challenges (deck, lower(text));

alter table public.challenges enable row level security;
create policy "anyone can read challenges" on public.challenges for select using (true);
revoke all on public.challenges from anon, authenticated;
grant select on public.challenges to anon, authenticated;

-- Not reachable through the API. The hash is set by hand, never in a migration:
-- this repo is public.
create schema if not exists private;
revoke all on schema private from public, anon, authenticated;
create table private.admin_secret (
  only_row boolean primary key default true check (only_row),
  password_hash text not null
);
create table private.admin_failures (at timestamptz not null default now());

-- Returns null when the password is right, otherwise a message. It returns
-- instead of raising because an exception would roll back the failure record.
create function private.admin_error(p_password text) returns text
language plpgsql security definer set search_path = '' as $$
declare h text;
begin
  perform pg_advisory_xact_lock(60601);
  delete from private.admin_failures where at < now() - interval '10 minutes';
  if (select count(*) from private.admin_failures) >= 10 then
    return 'Too many wrong passwords. Try again in 10 minutes.';
  end if;
  select password_hash into h from private.admin_secret;
  if h is null then return 'No admin password has been set.'; end if;
  if p_password is null or extensions.crypt(p_password, h) <> h then
    insert into private.admin_failures default values;
    return 'Wrong password.';
  end if;
  return null;
end $$;

create function public.admin_check(p_password text) returns jsonb
language sql security definer set search_path = '' as $$
  select jsonb_build_object('error', private.admin_error(p_password));
$$;

-- p_id null adds a challenge; otherwise edits that one.
create function public.admin_save_challenge(
  p_password text, p_id bigint, p_deck text, p_text text,
  p_group text default null, p_added_by text default null
) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  err text := private.admin_error(p_password);
  t text := btrim(regexp_replace(coalesce(p_text, ''), '\s+', ' ', 'g'));
  g text := nullif(lower(btrim(coalesce(p_group, ''))), '');
begin
  if err is not null then return jsonb_build_object('error', err); end if;
  if p_id is null then
    insert into public.challenges (deck, text, variation_group, added_by)
    values (p_deck, t, g, nullif(btrim(coalesce(p_added_by, '')), ''));
  else
    update public.challenges set deck = p_deck, text = t, variation_group = g where id = p_id;
    if not found then return jsonb_build_object('error', 'That challenge no longer exists.'); end if;
  end if;
  return jsonb_build_object('error', null);
exception
  when unique_violation then
    return jsonb_build_object('error', 'That challenge is already in this deck.');
  when check_violation or not_null_violation then
    return jsonb_build_object('error', 'Challenges need 3 to 80 characters and group names at most 40.');
end $$;

create function public.admin_set_active(p_password text, p_id bigint, p_active boolean) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare err text := private.admin_error(p_password);
begin
  if err is not null then return jsonb_build_object('error', err); end if;
  update public.challenges set active = p_active where id = p_id;
  if not found then return jsonb_build_object('error', 'That challenge no longer exists.'); end if;
  return jsonb_build_object('error', null);
end $$;

revoke all on function private.admin_error(text) from public, anon, authenticated;
revoke all on function public.admin_check(text) from public;
revoke all on function public.admin_save_challenge(text, bigint, text, text, text, text) from public;
revoke all on function public.admin_set_active(text, bigint, boolean) from public;
grant execute on function public.admin_check(text) to anon, authenticated;
grant execute on function public.admin_save_challenge(text, bigint, text, text, text, text) to anon, authenticated;
grant execute on function public.admin_set_active(text, bigint, boolean) to anon, authenticated;
