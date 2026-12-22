-- Owner admins create restaurant accounts for clients, and open a client's account to manage it.
--
-- Opening an account: the server signs in as the restaurant's owner in a session of its own (kept in a separate
-- cookie, so the admin stays signed in to the admin panel) and records that session here. The database then treats it
-- as the owner, so every staff policy and RPC works unchanged, while the activity log names the admin and the server
-- refuses the session once it has ended, expired or lost its admin.

-- 1. Which auth sessions are an admin inside a client's account.
create table public.admin_access_sessions (
  session_id uuid primary key, -- auth.sessions.id; no foreign key: the row outlives the session
  admin_user_id uuid not null,
  admin_email text not null, -- snapshot, shown in the activity log
  restaurant_id uuid not null references public.restaurants(id) on delete cascade,
  started_at timestamptz not null default now(),
  expires_at timestamptz not null,
  ended_at timestamptz
);
create index admin_access_sessions_restaurant_idx on public.admin_access_sessions (restaurant_id, started_at desc);
create index admin_access_sessions_open_idx on public.admin_access_sessions (admin_user_id) where ended_at is null;
alter table public.admin_access_sessions enable row level security;
revoke all on public.admin_access_sessions from public, anon, authenticated, service_role;

-- 2. Create a client's restaurant for a login the server just made. Works while public sign-ups are closed.
create function public.admin_create_restaurant(
  p_admin_id uuid, p_owner_user_id uuid, p_restaurant_name text, p_slug text, p_owner_name text,
  p_ip inet default null
) returns uuid
language plpgsql security definer set search_path = '' as $$
declare
  v_admin public.platform_admins;
  v_name text := btrim(coalesce(p_restaurant_name, ''));
  v_owner_name text := btrim(coalesce(p_owner_name, ''));
  v_email text;
  v_restaurant_id uuid;
begin
  v_admin := public.admin_actor(p_admin_id, true);
  if char_length(v_name) not between 1 and 120 then
    raise exception 'invalid_name' using errcode = '22023';
  end if;
  if char_length(v_owner_name) not between 1 and 80 then
    raise exception 'invalid_owner_name' using errcode = '22023';
  end if;
  select u.email into v_email from auth.users u where u.id = p_owner_user_id;
  if not found or exists (select 1 from public.staff s where s.user_id = p_owner_user_id) then
    raise exception 'owner_login_unusable' using errcode = 'P0001';
  end if;
  insert into public.restaurants (name, slug) values (v_name, p_slug) returning id into v_restaurant_id;
  -- The temporary password must be replaced at the owner's first login.
  insert into public.staff (restaurant_id, user_id, name, role, is_owner, must_change_password)
    values (v_restaurant_id, p_owner_user_id, v_owner_name, 'manager', true, true);
  perform public.write_admin_audit(v_admin, 'restaurant_created', v_restaurant_id, p_owner_user_id, v_email, null,
    null, jsonb_build_object('name', v_name, 'ownerName', v_owner_name), p_ip);
  return v_restaurant_id;
end
$$;

-- 3. Whose login to open for this restaurant (owner admins only, active restaurants only).
create function public.admin_access_target(p_admin_id uuid, p_restaurant_id uuid) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare
  v_status public.restaurant_status;
  v_target jsonb;
begin
  perform public.admin_actor(p_admin_id, true);
  select r.status into v_status from public.restaurants r where r.id = p_restaurant_id;
  if not found then
    raise exception 'restaurant_not_found' using errcode = 'P0002';
  end if;
  if v_status <> 'active' then
    raise exception 'access_restaurant_inactive' using errcode = 'P0001';
  end if;
  select jsonb_build_object('email', u.email, 'lastSignInAt', u.last_sign_in_at) into v_target
  from public.staff s join auth.users u on u.id = s.user_id
  where s.restaurant_id = p_restaurant_id and s.is_owner and s.active;
  if v_target is null or v_target->>'email' is null then
    raise exception 'access_no_owner' using errcode = 'P0002';
  end if;
  return v_target;
end
$$;

-- 4. End access sessions: one session, or all of an admin's. The auth session goes with it.
create function public.admin_end_access(
  p_session_id uuid default null, p_admin_id uuid default null, p_ip inet default null
) returns int
language plpgsql security definer set search_path = '' as $$
declare
  v_row public.admin_access_sessions;
  v_admin public.platform_admins;
  v_count int := 0;
begin
  for v_row in
    update public.admin_access_sessions a set ended_at = now()
    where a.ended_at is null and (a.session_id = p_session_id or a.admin_user_id = p_admin_id)
    returning a.*
  loop
    delete from auth.sessions s where s.id = v_row.session_id;
    select * into v_admin from public.platform_admins pa where pa.user_id = v_row.admin_user_id;
    if found then -- an admin removed meanwhile has no role left to log; the start is in the log
      perform public.write_admin_audit(v_admin, 'account_access_ended', v_row.restaurant_id, null, null, null, null,
        null, p_ip);
    end if;
    v_count := v_count + 1;
  end loop;
  return v_count;
end
$$;

-- 5. Record a session the server just opened as the owner. It ends after 4 hours, also for Supabase Auth itself
--    (not_after stops token refreshes). An admin is inside one account at a time.
create function public.admin_start_access(
  p_admin_id uuid, p_restaurant_id uuid, p_session_id uuid, p_owner_last_sign_in_at timestamptz default null,
  p_ip inet default null
) returns timestamptz
language plpgsql security definer set search_path = '' as $$
declare
  v_admin public.platform_admins;
  v_target jsonb;
  v_owner_id uuid;
  v_expires timestamptz := now() + interval '4 hours';
begin
  v_admin := public.admin_actor(p_admin_id, true);
  v_target := public.admin_access_target(p_admin_id, p_restaurant_id);
  select s.user_id into v_owner_id
  from public.staff s join auth.sessions a on a.user_id = s.user_id
  where s.restaurant_id = p_restaurant_id and s.is_owner and a.id = p_session_id;
  if not found then
    raise exception 'access_session_mismatch' using errcode = '42501';
  end if;
  perform public.admin_end_access(null, p_admin_id, p_ip);
  insert into public.admin_access_sessions (session_id, admin_user_id, admin_email, restaurant_id, expires_at)
  values (p_session_id, p_admin_id, coalesce((select u.email from auth.users u where u.id = p_admin_id), 'admin'),
    p_restaurant_id, v_expires);
  update auth.sessions set not_after = v_expires where id = p_session_id;
  -- "Owner last sign-in" keeps meaning the owner.
  update auth.users set last_sign_in_at = p_owner_last_sign_in_at where id = v_owner_id;
  perform public.write_admin_audit(v_admin, 'account_access_started', p_restaurant_id, v_owner_id,
    v_target->>'email', null, null, null, p_ip);
  return v_expires;
end
$$;

-- 6. What the staff app asks about its session on every request: still alive, and is it an admin's?
create function public.staff_session_state(p_session_id uuid) returns jsonb
language sql stable security definer set search_path = '' as $$
  select jsonb_build_object(
    'alive', exists (select 1 from auth.sessions s where s.id = p_session_id)
      and (a.session_id is null or (a.ended_at is null and a.expires_at > now() and exists (
        select 1 from public.platform_admins pa where pa.user_id = a.admin_user_id and pa.role = 'owner'))),
    'adminEmail', a.admin_email,
    'accessExpiresAt', a.expires_at
  )
  from (select 1) one left join public.admin_access_sessions a on a.session_id = p_session_id
$$;

revoke execute on function
  public.admin_create_restaurant(uuid, uuid, text, text, text, inet),
  public.admin_access_target(uuid, uuid),
  public.admin_end_access(uuid, uuid, inet),
  public.admin_start_access(uuid, uuid, uuid, timestamptz, inet),
  public.staff_session_state(uuid)
from public, anon, authenticated;
grant execute on function
  public.admin_create_restaurant(uuid, uuid, text, text, text, inet),
  public.admin_access_target(uuid, uuid),
  public.admin_end_access(uuid, uuid, inet),
  public.admin_start_access(uuid, uuid, uuid, timestamptz, inet),
  public.staff_session_state(uuid)
to service_role;

-- 7. The activity log names the admin, not the owner, for anything done inside an access session.
create or replace function public.activity_resolve_actor(
  p_restaurant_id uuid, p_fallback_staff_id uuid default null, p_default_actor text default 'system'
) returns table (actor text, staff_id uuid, staff_name text, staff_role text)
language plpgsql stable security definer set search_path = '' as $$
declare
  v_uid uuid := auth.uid();
  v_staff public.staff;
  v_admin public.platform_admins;
  v_admin_email text;
begin
  if v_uid is not null and p_restaurant_id is not null then
    select a.admin_email into v_admin_email from public.admin_access_sessions a
    where a.session_id = nullif(auth.jwt()->>'session_id', '')::uuid;
    if found then
      return query select 'admin'::text, null::uuid, 'Servdeck admin · ' || v_admin_email, null::text;
      return;
    end if;
    select * into v_staff from public.staff s where s.user_id = v_uid and s.restaurant_id = p_restaurant_id limit 1;
    if found then
      return query select 'staff'::text, v_staff.id, v_staff.name, v_staff.role::text;
      return;
    end if;
    select * into v_admin from public.platform_admins pa where pa.user_id = v_uid limit 1;
    if found then
      return query select 'admin'::text, null::uuid, null::text, v_admin.role::text;
      return;
    end if;
  end if;

  if p_fallback_staff_id is not null then
    select * into v_staff from public.staff s where s.id = p_fallback_staff_id limit 1;
    if found then
      return query select 'staff'::text, v_staff.id, v_staff.name, v_staff.role::text;
      return;
    end if;
  end if;

  return query select p_default_actor, null::uuid, null::text, null::text;
end
$$;
