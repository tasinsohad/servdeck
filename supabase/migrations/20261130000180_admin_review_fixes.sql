-- Plan 6 final-review fixes: storage quota race and upload rate limit, revoked admin sessions, credential resets
-- that end the old sessions, "an admin is never staff", and anon can no longer read admin-only restaurant columns.

-- 1. Storage quota race. Two uploads checked in parallel each saw room, so a restaurant could pass its quota by
-- many files. The check now takes a per-restaurant lock for the rest of the transaction (so it is volatile).
create or replace function public.can_upload_menu_image(p_name text) returns boolean
language plpgsql volatile security definer set search_path = '' as $$
declare
  v_restaurant_id uuid;
  v_quota bigint;
begin
  if p_name is null or p_name !~ ('^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/(items|logo)/'
      || '[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\.(jpg|png|webp)$') then
    return false;
  end if;
  if not public.manages_storage_folder(p_name) then
    return false;
  end if;
  v_restaurant_id := split_part(p_name, '/', 1)::uuid;
  perform pg_advisory_xact_lock(hashtextextended('servdeck:storage:' || v_restaurant_id::text, 0));
  select r.storage_mb::bigint * 1048576 into v_quota from public.restaurants r where r.id = v_restaurant_id;
  return public.storage_used_bytes(v_restaurant_id) < v_quota;
end
$$;
revoke execute on function public.can_upload_menu_image(text) from public, anon;
grant execute on function public.can_upload_menu_image(text) to authenticated;

-- Upload rate limit: at most 30 uploads per restaurant in 10 minutes. The log is service-role only; managers
-- reach it through take_upload_slot() (the server calls it just before each upload).
create table public.upload_log (
  id bigint generated always as identity primary key,
  restaurant_id uuid not null references public.restaurants (id) on delete cascade,
  created_at timestamptz not null default now()
);
create index upload_log_restaurant_created_idx on public.upload_log (restaurant_id, created_at desc);
alter table public.upload_log enable row level security;
revoke all on public.upload_log from anon, authenticated;

create function public.take_upload_slot(p_restaurant_id uuid) returns boolean
language plpgsql volatile security definer set search_path = '' as $$
begin
  perform public.acting_staff_id(p_restaurant_id, array['manager']::public.staff_role[]);
  perform pg_advisory_xact_lock(hashtextextended('servdeck:uploads:' || p_restaurant_id::text, 0));
  delete from public.upload_log where restaurant_id = p_restaurant_id and created_at < now() - interval '1 hour';
  if (select count(*) from public.upload_log
      where restaurant_id = p_restaurant_id and created_at > now() - interval '10 minutes') >= 30 then
    return false;
  end if;
  insert into public.upload_log (restaurant_id) values (p_restaurant_id);
  return true;
end
$$;
revoke execute on function public.take_upload_slot(uuid) from public, anon;
grant execute on function public.take_upload_slot(uuid) to authenticated;

-- 2. Revoked admin sessions: a stolen access token outlives "log out everywhere" until it expires. The server asks
-- whether the token's session still exists (one primary-key lookup).
create function public.admin_session_alive(p_session_id uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from auth.sessions s where s.id = p_session_id)
$$;
revoke execute on function public.admin_session_alive(uuid) from public, anon, authenticated;
grant execute on function public.admin_session_alive(uuid) to service_role;

-- 3. Credential resets end the old sessions (refresh tokens cascade).
create or replace function public.admin_flag_staff_password_reset(
  p_admin_id uuid, p_staff_id uuid, p_reason text, p_ip inet default null
) returns void
language plpgsql security definer set search_path = '' as $$
declare
  v_admin public.platform_admins;
  v_reason text;
  v_target jsonb;
begin
  v_admin := public.admin_actor(p_admin_id, false);
  v_reason := public.admin_check_reason(p_reason);
  v_target := public.admin_staff_target(p_admin_id, p_staff_id, 'password');
  update public.staff set must_change_password = true where id = p_staff_id;
  delete from auth.sessions where user_id = (v_target->>'userId')::uuid;
  perform public.write_admin_audit(v_admin, 'staff_password_reset', (v_target->>'restaurantId')::uuid,
    (v_target->>'userId')::uuid, v_target->>'name', v_reason, null, null, p_ip);
end
$$;

-- Any admin: end every session of a restaurant staff login (used after an owner's email change or reset email).
create function public.admin_revoke_user_sessions(
  p_admin_id uuid, p_user_id uuid, p_reason text, p_ip inet default null
) returns int
language plpgsql security definer set search_path = '' as $$
declare
  v_admin public.platform_admins;
  v_reason text;
  v_staff public.staff;
  v_count int;
begin
  v_admin := public.admin_actor(p_admin_id, false);
  v_reason := public.admin_check_reason(p_reason);
  select * into v_staff from public.staff where user_id = p_user_id;
  if not found then
    raise exception 'staff_not_found' using errcode = 'P0002';
  end if;
  delete from auth.sessions where user_id = p_user_id;
  get diagnostics v_count = row_count;
  perform public.write_admin_audit(v_admin, 'user_sessions_revoked', v_staff.restaurant_id, p_user_id, v_staff.name,
    v_reason, null, jsonb_build_object('sessions', v_count), p_ip);
  return v_count;
end
$$;
revoke execute on function public.admin_revoke_user_sessions(uuid, uuid, text, inet) from public, anon, authenticated;
grant execute on function public.admin_revoke_user_sessions(uuid, uuid, text, inet) to service_role;

-- A manager's own reset of a team member: that member's old sessions end too. Never the owner or the caller.
create function public.revoke_staff_sessions(p_staff_id uuid) returns int
language plpgsql volatile security definer set search_path = '' as $$
declare
  v_staff public.staff;
  v_count int;
begin
  select * into v_staff from public.staff where id = p_staff_id;
  if not found then
    raise exception 'not_allowed' using errcode = '42501';
  end if;
  perform public.acting_staff_id(v_staff.restaurant_id, array['manager']::public.staff_role[]);
  if v_staff.is_owner or v_staff.user_id = auth.uid() then
    raise exception 'not_allowed' using errcode = '42501';
  end if;
  delete from auth.sessions where user_id = v_staff.user_id;
  get diagnostics v_count = row_count;
  return v_count;
end
$$;
revoke execute on function public.revoke_staff_sessions(uuid) from public, anon;
grant execute on function public.revoke_staff_sessions(uuid) to authenticated;

-- Audit action list: the new revoke action is written inside the RPC, so admin_record needs no change.

-- 4. An admin is never restaurant staff.
create function public.refuse_admin_as_staff() returns trigger
language plpgsql set search_path = '' as $$
begin
  if exists (select 1 from public.platform_admins a where a.user_id = new.user_id) then
    raise exception 'admin_cannot_be_staff' using errcode = 'P0001';
  end if;
  return new;
end
$$;
revoke execute on function public.refuse_admin_as_staff() from public, anon, authenticated, service_role;
create trigger staff_refuse_admin before insert or update of user_id on public.staff
  for each row execute function public.refuse_admin_as_staff();

create or replace function public.create_restaurant_with_manager(
  p_restaurant_name text, p_slug text, p_manager_name text
) returns uuid
language plpgsql security definer set search_path = '' as $$
declare
  v_restaurant_id uuid;
begin
  if auth.uid() is null then
    raise exception 'not authenticated';
  end if;
  if exists (select 1 from public.platform_admins a where a.user_id = auth.uid()) then
    raise exception 'admin_cannot_be_staff' using errcode = 'P0001';
  end if;
  if not coalesce((select s.signups_open from public.platform_settings s where s.id), true) then
    raise exception 'signups_closed' using errcode = 'P0001';
  end if;
  if exists (select 1 from public.staff where user_id = auth.uid()) then
    raise exception 'user already belongs to a restaurant';
  end if;
  insert into public.restaurants (name, slug)
    values (p_restaurant_name, p_slug)
    returning id into v_restaurant_id;
  insert into public.staff (restaurant_id, user_id, name, role, is_owner)
    values (v_restaurant_id, auth.uid(), p_manager_name, 'manager', true);
  return v_restaurant_id;
end
$$;
revoke execute on function public.create_restaurant_with_manager(text, text, text) from public, anon;
grant execute on function public.create_restaurant_with_manager(text, text, text) to authenticated;

create or replace function public.admin_begin_restaurant_delete(
  p_admin_id uuid, p_restaurant_id uuid, p_confirm_name text, p_reason text, p_ip inet default null
) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_admin public.platform_admins;
  v_reason text;
  v_restaurant public.restaurants;
  v_users jsonb;
  v_objects jsonb;
begin
  v_admin := public.admin_actor(p_admin_id, true);
  v_reason := public.admin_check_reason(p_reason);
  select * into v_restaurant from public.restaurants where id = p_restaurant_id for update;
  if not found then
    raise exception 'restaurant_not_found' using errcode = 'P0002';
  end if;
  if v_restaurant.status <> 'closed' then
    raise exception 'restaurant_not_closed' using errcode = 'P0001';
  end if;
  if p_confirm_name is null or btrim(p_confirm_name) <> v_restaurant.name then
    raise exception 'confirm_name_mismatch' using errcode = 'P0001';
  end if;
  -- Deleting the staff logins would delete an admin's login too; an admin is never staff, so stop if one is.
  if exists (
    select 1 from public.staff s join public.platform_admins a on a.user_id = s.user_id
    where s.restaurant_id = p_restaurant_id
  ) then
    raise exception 'restaurant_has_admin' using errcode = 'P0001';
  end if;
  v_users := coalesce((
    select jsonb_agg(s.user_id order by s.created_at, s.id) from public.staff s where s.restaurant_id = p_restaurant_id
  ), '[]'::jsonb);
  v_objects := coalesce((
    select jsonb_agg(o.name order by o.name) from storage.objects o
    where o.bucket_id = 'menu-images' and o.name like p_restaurant_id::text || '/%'
  ), '[]'::jsonb);
  perform public.write_admin_audit(v_admin, 'restaurant_delete_started', p_restaurant_id, null, null, v_reason,
    jsonb_build_object('name', v_restaurant.name, 'slug', v_restaurant.slug,
      'staffLogins', jsonb_array_length(v_users), 'files', jsonb_array_length(v_objects)), null, p_ip);
  return jsonb_build_object('userIds', v_users, 'objects', v_objects);
end
$$;
revoke execute on function public.admin_begin_restaurant_delete(uuid, uuid, text, text, inet) from public, anon, authenticated;
grant execute on function public.admin_begin_restaurant_delete(uuid, uuid, text, text, inet) to service_role;

-- 5. Anon never needs the admin-only columns: replace its table-wide SELECT with a column grant (customers go
-- through RPCs; RLS already gives anon no rows).
revoke select on public.restaurants from anon;
do $do$
declare
  v_cols text;
begin
  select string_agg(quote_ident(column_name), ', ' order by ordinal_position) into v_cols
  from information_schema.columns
  where table_schema = 'public' and table_name = 'restaurants'
    and column_name not in ('status_reason', 'status_changed_at');
  execute format('grant select (%s) on public.restaurants to anon', v_cols);
end
$do$;
