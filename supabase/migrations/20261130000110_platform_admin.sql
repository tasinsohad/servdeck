-- Servdeck Plan 6: platform admin roles, restaurant plans/limits/switches, platform settings, internal notes and
-- the insert-only admin audit log. Admin screens reach all of it through security-definer RPCs that only the
-- service role may call; the app calls them from server-only modules after requireAdmin().

-- 1. Platform admins: a role, and when they last finished a login with their authenticator code.
create type public.platform_admin_role as enum ('owner', 'support');
alter table public.platform_admins
  add column role public.platform_admin_role not null default 'support',
  add column created_at timestamptz not null default now(),
  add column last_login_at timestamptz;

-- 2. Restaurants: why the status changed (admin-only), the plan, its limits and the admin's switches.
create type public.restaurant_plan as enum ('free', 'pro', 'custom');
alter table public.restaurants
  add column status_reason text check (status_reason is null or char_length(status_reason) between 1 and 500),
  add column status_changed_at timestamptz,
  add column plan public.restaurant_plan not null default 'free',
  add column max_tables int not null default 30 check (max_tables between 1 and 1000),
  add column max_staff int not null default 15 check (max_staff between 1 and 500),
  add column max_dishes int not null default 200 check (max_dishes between 1 and 5000),
  add column storage_mb int not null default 100 check (storage_mb between 1 and 100000),
  add column ai_imports_per_month int not null default 5 check (ai_imports_per_month between 0 and 1000),
  add column ai_import_enabled boolean not null default true,
  -- An admin paused ordering: it stays paused and the manager cannot resume it (trigger in 000130).
  add column ordering_locked boolean not null default false,
  add constraint restaurants_locked_is_paused check (not ordering_locked or ordering_paused);

-- Staff read their restaurant's plan and limits, never the admin's reason. (anon keeps its table privilege:
-- it has no policy on restaurants, and an existing test reads through it.)
revoke select on public.restaurants from authenticated;
grant select (id, name, slug, logo_path, currency, default_wait_minutes, confirm_first_order, ordering_paused, status,
  created_at, plan, max_tables, max_staff, max_dishes, storage_mb, ai_imports_per_month, ai_import_enabled,
  ordering_locked) on public.restaurants to authenticated;

-- 3. Platform settings: one row.
create table public.platform_settings (
  id boolean primary key default true check (id),
  signups_open boolean not null default true,
  banner_enabled boolean not null default false,
  banner_text_en text not null default '' check (char_length(banner_text_en) <= 280),
  default_max_tables int not null default 30 check (default_max_tables between 1 and 1000),
  default_max_staff int not null default 15 check (default_max_staff between 1 and 500),
  default_max_dishes int not null default 200 check (default_max_dishes between 1 and 5000),
  default_storage_mb int not null default 100 check (default_storage_mb between 1 and 100000),
  default_ai_imports_per_month int not null default 5 check (default_ai_imports_per_month between 0 and 1000),
  updated_at timestamptz not null default now(),
  constraint platform_settings_banner_text check (not banner_enabled or char_length(btrim(banner_text_en)) > 0)
);
insert into public.platform_settings (id) values (true);
alter table public.platform_settings enable row level security;
revoke all on public.platform_settings from public, anon, authenticated, service_role;

-- New restaurants start on the Free plan with the platform's default limits.
create function public.apply_default_limits() returns trigger
language plpgsql security definer set search_path = '' as $$
declare
  v public.platform_settings;
begin
  select * into v from public.platform_settings where id;
  if found then
    new.plan := 'free';
    new.max_tables := v.default_max_tables;
    new.max_staff := v.default_max_staff;
    new.max_dishes := v.default_max_dishes;
    new.storage_mb := v.default_storage_mb;
    new.ai_imports_per_month := v.default_ai_imports_per_month;
  end if;
  return new;
end
$$;
revoke execute on function public.apply_default_limits() from public, anon, authenticated, service_role;
create trigger restaurants_default_limits before insert on public.restaurants
  for each row execute function public.apply_default_limits();

-- Sign-up page and staff layout: whether sign-ups are open, and the banner text (null when off).
create function public.get_public_settings() returns jsonb
language sql stable security definer set search_path = '' as $$
  select jsonb_build_object(
    'signupsOpen', s.signups_open,
    'banner', case when s.banner_enabled then s.banner_text_en end
  )
  from public.platform_settings s
  where s.id
$$;
revoke execute on function public.get_public_settings() from public;
grant execute on function public.get_public_settings() to anon, authenticated, service_role;

-- 4. Internal notes on a restaurant (support history). Never shown to the restaurant.
create table public.admin_notes (
  id uuid primary key default gen_random_uuid(),
  restaurant_id uuid not null references public.restaurants(id) on delete cascade,
  admin_user_id uuid, -- no foreign key: a note outlives its author's admin account
  admin_email text not null,
  body text not null check (char_length(body) between 1 and 2000),
  created_at timestamptz not null default now()
);
create index admin_notes_restaurant_idx on public.admin_notes (restaurant_id, created_at desc);
alter table public.admin_notes enable row level security;
revoke all on public.admin_notes from public, anon, authenticated, service_role;

-- 5. The audit log: every admin action and failed admin login. No foreign keys, so entries outlive deleted
--    restaurants and admins; names and emails are snapshots.
create table public.admin_audit_log (
  id bigint generated always as identity primary key,
  created_at timestamptz not null default now(),
  admin_user_id uuid,        -- null for a failed login with an email that is not an admin
  admin_email text,          -- snapshot (or the email typed at a failed login)
  admin_role public.platform_admin_role,
  action text not null check (action ~ '^[a-z_]{3,40}$'),
  restaurant_id uuid,
  restaurant_name text,      -- snapshot
  target_user_id uuid,
  target_label text check (char_length(target_label) <= 200),
  reason text check (char_length(reason) <= 500),
  before jsonb,
  after jsonb,
  ip inet
);
create index admin_audit_log_created_idx on public.admin_audit_log (created_at desc, id desc);
create index admin_audit_log_restaurant_idx on public.admin_audit_log (restaurant_id, created_at desc);
create index admin_audit_log_admin_idx on public.admin_audit_log (admin_user_id, created_at desc);
create index admin_audit_log_action_idx on public.admin_audit_log (action, created_at desc);
alter table public.admin_audit_log enable row level security;
revoke all on public.admin_audit_log from public, anon, authenticated, service_role;

-- Insert-only: nobody edits, deletes or truncates entries. Triggers fire for the table owner too; only an owner
-- who disables them could get around this, and nothing in Servdeck does.
create function public.refuse_audit_change() returns trigger
language plpgsql set search_path = '' as $$
begin
  raise exception 'admin_audit_log is insert-only' using errcode = '42501';
end
$$;
revoke execute on function public.refuse_audit_change() from public, anon, authenticated, service_role;
create trigger admin_audit_log_insert_only before update or delete on public.admin_audit_log
  for each row execute function public.refuse_audit_change();
create trigger admin_audit_log_no_truncate before truncate on public.admin_audit_log
  for each statement execute function public.refuse_audit_change();

-- 6. Internal helpers for the admin RPCs.

-- The acting admin (raises not_admin / owner_only).
create function public.admin_actor(p_admin_id uuid, p_owner_only boolean)
returns public.platform_admins
language plpgsql stable security definer set search_path = '' as $$
declare
  v_admin public.platform_admins;
begin
  select * into v_admin from public.platform_admins where user_id = p_admin_id;
  if not found then
    raise exception 'not_admin' using errcode = '42501';
  end if;
  if p_owner_only and v_admin.role <> 'owner' then
    raise exception 'owner_only' using errcode = '42501';
  end if;
  return v_admin;
end
$$;

-- A reason of 3–500 characters, trimmed.
create function public.admin_check_reason(p_reason text) returns text
language plpgsql immutable set search_path = '' as $$
begin
  if p_reason is null or char_length(btrim(p_reason)) not between 3 and 500 then
    raise exception 'invalid_reason' using errcode = '22023';
  end if;
  return btrim(p_reason);
end
$$;

-- Actions recorded through admin_record() (the Auth-API ones) and who may do them.
create function public.admin_action_role(p_action text) returns text
language sql immutable set search_path = '' as $$
  select case p_action
    when 'owner_password_reset_sent' then 'any'
    when 'logout_everywhere' then 'any'
    when 'owner_email_changed' then 'owner'
    when 'staff_login_released' then 'owner'
    when 'storage_swept' then 'owner'
  end
$$;

create function public.write_admin_audit(
  p_admin public.platform_admins, p_action text, p_restaurant_id uuid, p_target_user_id uuid, p_target_label text,
  p_reason text, p_before jsonb, p_after jsonb, p_ip inet
) returns void
language sql security definer set search_path = '' as $$
  insert into public.admin_audit_log (admin_user_id, admin_email, admin_role, action, restaurant_id, restaurant_name,
    target_user_id, target_label, reason, before, after, ip)
  values ((p_admin).user_id, (select u.email from auth.users u where u.id = (p_admin).user_id), (p_admin).role,
    p_action, p_restaurant_id, (select r.name from public.restaurants r where r.id = p_restaurant_id),
    p_target_user_id, left(p_target_label, 200), p_reason, p_before, p_after, p_ip)
$$;

revoke execute on function
  public.admin_actor(uuid, boolean),
  public.admin_check_reason(text),
  public.admin_action_role(text),
  public.write_admin_audit(public.platform_admins, text, uuid, uuid, text, text, jsonb, jsonb, inet)
from public, anon, authenticated, service_role;

-- 7. Audit writers the server calls around Supabase Auth API calls.

-- After an Auth-API action succeeded (password email, email change, released login, storage sweep, global sign-out).
create function public.admin_record(
  p_admin_id uuid, p_action text, p_restaurant_id uuid default null, p_target_user_id uuid default null,
  p_target_label text default null, p_reason text default null, p_before jsonb default null,
  p_after jsonb default null, p_ip inet default null
) returns void
language plpgsql security definer set search_path = '' as $$
declare
  v_role text := public.admin_action_role(p_action);
  v_admin public.platform_admins;
  v_reason text;
begin
  if v_role is null then
    raise exception 'invalid_action' using errcode = '22023';
  end if;
  v_admin := public.admin_actor(p_admin_id, v_role = 'owner');
  v_reason := case when p_action = 'logout_everywhere' then null else public.admin_check_reason(p_reason) end;
  perform public.write_admin_audit(v_admin, p_action, p_restaurant_id, p_target_user_id, p_target_label, v_reason,
    p_before, p_after, p_ip);
end
$$;

-- After the authenticator code was accepted.
create function public.admin_record_login(p_admin_id uuid, p_ip inet default null) returns void
language plpgsql security definer set search_path = '' as $$
declare
  v_admin public.platform_admins;
begin
  v_admin := public.admin_actor(p_admin_id, false);
  update public.platform_admins set last_login_at = now() where user_id = p_admin_id;
  perform public.write_admin_audit(v_admin, 'login', null, null, null, null, null, null, p_ip);
end
$$;

-- A failed admin login: wrong password, not an admin, or a wrong authenticator code. At most 20 per address per
-- 10 minutes are kept, so a flood cannot bury real entries. Returns whether it was logged.
create function public.admin_record_failed_login(p_email text, p_stage text, p_ip inet default null) returns boolean
language plpgsql security definer set search_path = '' as $$
declare
  v_email text := lower(left(btrim(coalesce(p_email, '')), 200));
  v_admin public.platform_admins;
begin
  if p_stage is null or p_stage not in ('password', 'not_admin', 'totp') then
    raise exception 'invalid_stage' using errcode = '22023';
  end if;
  if p_ip is not null and (
    select count(*) from public.admin_audit_log l
    where l.action = 'login_failed' and l.ip = p_ip and l.created_at > now() - interval '10 minutes'
  ) >= 20 then
    return false;
  end if;
  select a.* into v_admin
  from public.platform_admins a join auth.users u on u.id = a.user_id
  where lower(u.email) = v_email;
  insert into public.admin_audit_log (admin_user_id, admin_email, admin_role, action, after, ip)
  values (v_admin.user_id, nullif(v_email, ''), v_admin.role, 'login_failed', jsonb_build_object('stage', p_stage), p_ip);
  return true;
end
$$;

revoke execute on function
  public.admin_record(uuid, text, uuid, uuid, text, text, jsonb, jsonb, inet),
  public.admin_record_login(uuid, inet),
  public.admin_record_failed_login(text, text, inet)
from public, anon, authenticated;
grant execute on function
  public.admin_record(uuid, text, uuid, uuid, text, text, jsonb, jsonb, inet),
  public.admin_record_login(uuid, inet),
  public.admin_record_failed_login(text, text, inet)
to service_role;
