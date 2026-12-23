-- Adding, editing and retiring penalties, with the same password as challenges.
alter table public.penalties add constraint penalties_text_check check (char_length(text) between 3 and 160);

-- p_id null adds a penalty; otherwise edits that one.
create function public.admin_save_penalty(p_password text, p_id bigint, p_text text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  err text := private.admin_error(p_password);
  t text := btrim(regexp_replace(coalesce(p_text, ''), '\s+', ' ', 'g'));
begin
  if err is not null then return jsonb_build_object('error', err); end if;
  if p_id is null then
    insert into public.penalties (text) values (t);
  else
    update public.penalties set text = t where id = p_id;
    if not found then return jsonb_build_object('error', 'That penalty no longer exists.'); end if;
  end if;
  return jsonb_build_object('error', null);
exception
  when unique_violation then return jsonb_build_object('error', 'That penalty is already on the list.');
  when check_violation then return jsonb_build_object('error', 'Penalties need 3 to 160 characters.');
end $$;

create function public.admin_set_penalty_active(p_password text, p_id bigint, p_active boolean) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare err text := private.admin_error(p_password);
begin
  if err is not null then return jsonb_build_object('error', err); end if;
  -- Games need something to draw. admin_error's lock keeps two edits from racing here.
  if not p_active and not exists (select 1 from public.penalties where active and id <> p_id) then
    return jsonb_build_object('error', 'Keep at least one penalty.');
  end if;
  update public.penalties set active = p_active where id = p_id;
  if not found then return jsonb_build_object('error', 'That penalty no longer exists.'); end if;
  return jsonb_build_object('error', null);
end $$;

revoke all on function public.admin_save_penalty(text, bigint, text) from public;
revoke all on function public.admin_set_penalty_active(text, bigint, boolean) from public;
grant execute on function public.admin_save_penalty(text, bigint, text) to anon, authenticated;
grant execute on function public.admin_set_penalty_active(text, bigint, boolean) to anon, authenticated;
