-- Servdeck Plan 6 hardening: lock out repeated failed admin logins, and let the admin:add script write audit entries.

-- 1. A reliable count of failed attempts. The audit log caps failed logins at 20 per address per 10 minutes so a
--    flood cannot bury real entries; the lockout needs every failure, so they are counted here (pruned after a day).
create table public.admin_login_attempts (
  id bigint generated always as identity primary key,
  created_at timestamptz not null default now(),
  user_id uuid,   -- the admin the email belongs to, when it belongs to one
  email text,     -- lower-cased, as typed
  ip inet
);
create index admin_login_attempts_email_idx on public.admin_login_attempts (email, created_at desc);
create index admin_login_attempts_user_idx on public.admin_login_attempts (user_id, created_at desc);
create index admin_login_attempts_ip_idx on public.admin_login_attempts (ip, created_at desc);
alter table public.admin_login_attempts enable row level security;
revoke all on public.admin_login_attempts from public, anon, authenticated, service_role;

-- 2. Failed logins: always counted for the lockout, logged to the audit log with the same cap as before.
create or replace function public.admin_record_failed_login(p_email text, p_stage text, p_ip inet default null) returns boolean
language plpgsql security definer set search_path = '' as $$
declare
  v_email text := lower(left(btrim(coalesce(p_email, '')), 200));
  v_admin public.platform_admins;
begin
  if p_stage is null or p_stage not in ('password', 'not_admin', 'totp') then
    raise exception 'invalid_stage' using errcode = '22023';
  end if;
  select a.* into v_admin
  from public.platform_admins a join auth.users u on u.id = a.user_id
  where lower(u.email) = v_email;
  delete from public.admin_login_attempts where created_at < now() - interval '1 day';
  insert into public.admin_login_attempts (user_id, email, ip)
  values (v_admin.user_id, nullif(v_email, ''), p_ip);
  if p_ip is not null and (
    select count(*) from public.admin_audit_log l
    where l.action = 'login_failed' and l.ip = p_ip and l.created_at > now() - interval '10 minutes'
  ) >= 20 then
    return false;
  end if;
  insert into public.admin_audit_log (admin_user_id, admin_email, admin_role, action, after, ip)
  values (v_admin.user_id, nullif(v_email, ''), v_admin.role, 'login_failed', jsonb_build_object('stage', p_stage), p_ip);
  return true;
end
$$;

-- 3. Whether admin sign-in is locked: 5 failures in 15 minutes for the email (or the admin it belongs to), or 20
--    for the address. The answer is the same whether or not the email exists. A bad p_ip text counts as no address.
create function public.admin_login_blocked(p_email text, p_ip text default null) returns boolean
language plpgsql stable security definer set search_path = '' as $$
declare
  v_email text := lower(left(btrim(coalesce(p_email, '')), 200));
  v_ip inet;
  v_user uuid;
begin
  begin
    v_ip := nullif(btrim(coalesce(p_ip, '')), '')::inet;
  exception when others then
    v_ip := null;
  end;
  select a.user_id into v_user
  from public.platform_admins a join auth.users u on u.id = a.user_id
  where lower(u.email) = v_email;
  return (
    select count(*) from public.admin_login_attempts t
    where t.created_at > now() - interval '15 minutes'
      and ((v_email <> '' and t.email = v_email) or (v_user is not null and t.user_id = v_user))
  ) >= 5 or (
    v_ip is not null and (
      select count(*) from public.admin_login_attempts t
      where t.created_at > now() - interval '15 minutes' and t.ip = v_ip
    ) >= 20
  );
end
$$;

-- 4. Audit entries for `npm run admin:add` (no acting admin exists there; the script runs with the service role).
create function public.admin_record_cli(p_action text, p_target_user_id uuid, p_target_label text, p_after jsonb default null)
returns void
language plpgsql security definer set search_path = '' as $$
begin
  if p_action is null or p_action not in ('admin_added', 'admin_removed') then
    raise exception 'invalid_action' using errcode = '22023';
  end if;
  insert into public.admin_audit_log (action, target_user_id, target_label, after)
  values (p_action, p_target_user_id, left(p_target_label, 200), p_after);
end
$$;

revoke execute on function
  public.admin_login_blocked(text, text),
  public.admin_record_cli(text, uuid, text, jsonb)
from public, anon, authenticated;
grant execute on function
  public.admin_login_blocked(text, text),
  public.admin_record_cli(text, uuid, text, jsonb)
to service_role;
