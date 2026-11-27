-- Servdeck Plan 6: a suspended or closed restaurant is frozen for its staff (roadmap carry-forward), the sign-ups
-- switch is enforced in the database, and releasing a number (deleting a staff login) has the index it needs.

-- 1. Members: active staff of a restaurant whatever its status. Used only to read their own restaurant row, so
--    the "suspended" page can say what happened.
create function public.is_member_of(r uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from public.staff s where s.restaurant_id = r and s.user_id = auth.uid() and s.active
  )
$$;
revoke execute on function public.is_member_of(uuid) from public, anon;
grant execute on function public.is_member_of(uuid) to authenticated, service_role;

drop policy "staff read own restaurant" on public.restaurants;
create policy "staff read own restaurant" on public.restaurants
  for select to authenticated using (public.is_member_of(id));

-- 2. Acting staff are active staff of an ACTIVE restaurant. Every staff policy and staff RPC goes through these,
--    so suspending or closing a restaurant stops its staff reading, writing, uploading and acting at once.
--    (create or replace keeps the existing grants.)
create or replace function public.is_staff_of(r uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from public.staff s join public.restaurants x on x.id = s.restaurant_id
    where s.restaurant_id = r and s.user_id = auth.uid() and s.active and x.status = 'active'
  )
$$;

create or replace function public.is_manager_of(r uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from public.staff s join public.restaurants x on x.id = s.restaurant_id
    where s.restaurant_id = r and s.user_id = auth.uid() and s.active and s.role = 'manager' and x.status = 'active'
  )
$$;

create or replace function public.acting_staff_id(p_restaurant_id uuid, p_roles public.staff_role[])
returns uuid
language plpgsql stable security definer set search_path = '' as $$
declare
  v_staff_id uuid;
  v_status public.restaurant_status;
begin
  select s.id, x.status into v_staff_id, v_status
  from public.staff s join public.restaurants x on x.id = s.restaurant_id
  where s.restaurant_id = p_restaurant_id and s.user_id = auth.uid() and s.active and s.role = any (p_roles);
  if v_staff_id is null then
    raise exception 'not_allowed' using errcode = '42501';
  end if;
  if v_status <> 'active' then
    raise exception 'restaurant_inactive' using errcode = '42501';
  end if;
  return v_staff_id;
end
$$;

create or replace function public.manages_storage_folder(p_name text) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from public.staff s join public.restaurants x on x.id = s.restaurant_id
    where s.user_id = auth.uid() and s.active and s.role = 'manager' and x.status = 'active'
      and s.restaurant_id::text = (storage.foldername(p_name))[1]
  )
$$;

-- 3. Sign-ups switch: no new restaurants while an admin has closed sign-ups.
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

-- 4. Releasing a number deletes the staff login; staff rows cascade and table_sessions.closed_by is set to null,
--    which scans closed_by (roadmap carry-forward). help_calls.claimed_by is indexed since Plan 4.
create index table_sessions_closed_by_idx on public.table_sessions (closed_by);
