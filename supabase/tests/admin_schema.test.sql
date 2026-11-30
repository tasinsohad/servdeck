begin;
create extension if not exists pgtap with schema extensions;
select plan(30);

-- Fixtures (run as postgres, which owns the tables)
insert into auth.users (id, email) values
  ('a6000000-0000-0000-0000-0000000000a1', 'p6schema-olive@example.com'),
  ('a6000000-0000-0000-0000-0000000000a2', 'p6schema-sami@example.com'),
  ('a6000000-0000-0000-0000-0000000000a3', 'p6schema-manager@example.com');
insert into public.platform_admins (user_id, role) values
  ('a6000000-0000-0000-0000-0000000000a1', 'owner'),
  ('a6000000-0000-0000-0000-0000000000a2', 'support');

-- Known settings for this run (the dev database is shared with e2e runs).
update public.platform_settings set signups_open = true, banner_enabled = false, banner_text_en = '';
update public.plan_presets set max_tables = 7, storage_mb = 50 where plan = 'trial';

insert into public.restaurants (id, name, slug) values
  ('a6a6a6a6-0000-0000-0000-000000000001', 'P6 Schema Cafe', 'p6schema-cafe-test');
insert into public.staff (restaurant_id, user_id, name, role, phone, is_owner) values
  ('a6a6a6a6-0000-0000-0000-000000000001', 'a6000000-0000-0000-0000-0000000000a3', 'Schema Mona', 'manager', null, true);

-- Plans and limits
select is(
  (select plan::text || ':' || max_tables || ':' || storage_mb from public.restaurants
   where id = 'a6a6a6a6-0000-0000-0000-000000000001'),
  'trial:7:50', 'a new restaurant starts on Trial with the Trial preset limits');
select is(
  (select role::text from public.platform_admins where user_id = 'a6000000-0000-0000-0000-0000000000a1'),
  'owner', 'platform admins have a role');

-- Privileges: browsers and even the service role reach admin data only through RPCs
select ok(
  not has_table_privilege('anon', 'public.admin_audit_log', 'select')
    and not has_table_privilege('authenticated', 'public.admin_audit_log', 'select')
    and not has_table_privilege('service_role', 'public.admin_audit_log', 'select'),
  'nobody reads the audit log directly');
select ok(
  not has_table_privilege('anon', 'public.admin_audit_log', 'insert, update, delete, truncate')
    and not has_table_privilege('authenticated', 'public.admin_audit_log', 'insert, update, delete, truncate')
    and not has_table_privilege('service_role', 'public.admin_audit_log', 'insert, update, delete, truncate'),
  'nobody writes the audit log directly: entries come from admin RPCs');
select ok(
  not has_table_privilege('anon', 'public.admin_notes', 'select')
    and not has_table_privilege('authenticated', 'public.admin_notes', 'select, insert, update, delete')
    and not has_table_privilege('service_role', 'public.admin_notes', 'select, insert, update, delete'),
  'internal notes are reachable only through admin RPCs');
select ok(
  not has_table_privilege('anon', 'public.platform_settings', 'select')
    and not has_table_privilege('authenticated', 'public.platform_settings', 'select, insert, update, delete')
    and not has_table_privilege('service_role', 'public.platform_settings', 'select, insert, update, delete'),
  'platform settings change only through admin RPCs');
select ok(
  not has_column_privilege('authenticated', 'public.restaurants', 'status_reason', 'select')
    and not has_column_privilege('authenticated', 'public.restaurants', 'status_changed_at', 'select')
    and has_column_privilege('authenticated', 'public.restaurants', 'max_tables', 'select')
    and has_column_privilege('authenticated', 'public.restaurants', 'ordering_locked', 'select'),
  'staff see their plan and limits but never the admin''s status reason');
select ok(
  not has_column_privilege('authenticated', 'public.restaurants', 'max_tables', 'update')
    and not has_column_privilege('authenticated', 'public.restaurants', 'plan', 'update')
    and not has_column_privilege('authenticated', 'public.restaurants', 'ordering_locked', 'update'),
  'managers cannot change their own plan, limits or the ordering lock');

-- Public settings
set local role anon;
select is(public.get_public_settings(), '{"signupsOpen": true, "banner": null}'::jsonb,
  'anyone can read whether sign-ups are open and the banner');
reset role;
update public.platform_settings set banner_enabled = true, banner_text_en = 'Maintenance tonight';
set local role anon;
select is(public.get_public_settings()->>'banner', 'Maintenance tonight', 'an enabled banner is public');
reset role;
select throws_ok(
  $$ update public.platform_settings set banner_text_en = '  ' $$,
  '23514', null, 'an enabled banner needs text');
select throws_ok(
  $$ insert into public.platform_settings (id) values (true) $$,
  '23505', null, 'there is exactly one settings row');

-- Recording admin actions (the server calls these with the secret key)
set local role service_role;
set local request.jwt.claims to '{"role":"service_role"}';
select lives_ok(
  $$ select public.admin_record('a6000000-0000-0000-0000-0000000000a1', 'owner_email_changed',
       'a6a6a6a6-0000-0000-0000-000000000001', 'a6000000-0000-0000-0000-0000000000a3', 'Schema Mona',
       'Owner lost access to the old inbox', '{"email":"old@example.com"}', '{"email":"new@example.com"}',
       '203.0.113.9') $$,
  'an owner admin records an owner-only action');
select throws_ok(
  $$ select public.admin_record('a6000000-0000-0000-0000-0000000000a2', 'owner_email_changed',
       'a6a6a6a6-0000-0000-0000-000000000001', null, null, 'Trying anyway') $$,
  '42501', 'owner_only', 'a support admin cannot record an owner-only action');
select lives_ok(
  $$ select public.admin_record('a6000000-0000-0000-0000-0000000000a2', 'owner_password_reset_sent',
       'a6a6a6a6-0000-0000-0000-000000000001', 'a6000000-0000-0000-0000-0000000000a3',
       'p6schema-manager@example.com', 'Owner asked by phone') $$,
  'a support admin may send an owner password reset');
select throws_ok(
  $$ select public.admin_record('a6000000-0000-0000-0000-0000000000a3', 'owner_password_reset_sent',
       null, null, null, 'Not an admin') $$,
  '42501', 'not_admin', 'a user who is not a platform admin is refused');
select throws_ok(
  $$ select public.admin_record('a6000000-0000-0000-0000-0000000000a1', 'drop_everything', null, null, null, 'Because') $$,
  '22023', 'invalid_action', 'unknown actions are refused');
select throws_ok(
  $$ select public.admin_record('a6000000-0000-0000-0000-0000000000a1', 'owner_password_reset_sent',
       null, null, null, ' x ') $$,
  '22023', 'invalid_reason', 'every action needs a reason of at least 3 characters');
select lives_ok(
  $$ select public.admin_record_login('a6000000-0000-0000-0000-0000000000a1', '203.0.113.9') $$,
  'a successful admin login is recorded');
select is(public.admin_record_failed_login('Nobody@Example.com', 'password', '198.51.100.7'), true,
  'a failed login is recorded');
reset role;

select is(
  (select admin_email || '|' || admin_role::text || '|' || restaurant_name || '|' || reason || '|'
          || (before->>'email') || '|' || host(ip)
   from public.admin_audit_log
   where action = 'owner_email_changed' and restaurant_id = 'a6a6a6a6-0000-0000-0000-000000000001'),
  'p6schema-olive@example.com|owner|P6 Schema Cafe|Owner lost access to the old inbox|old@example.com|203.0.113.9',
  'entries keep who, which role, the restaurant name, the reason, before/after and the IP');
select ok(
  (select last_login_at is not null from public.platform_admins where user_id = 'a6000000-0000-0000-0000-0000000000a1')
    and exists (select 1 from public.admin_audit_log
                where action = 'login' and admin_user_id = 'a6000000-0000-0000-0000-0000000000a1'),
  'logins set last_login_at and are logged');
select is(
  (select coalesce(admin_user_id::text, 'none') || '|' || admin_email || '|' || (after->>'stage')
   from public.admin_audit_log where action = 'login_failed' and ip = '198.51.100.7'),
  'none|nobody@example.com|password', 'failed logins for unknown emails are logged without an admin id');

-- At most 20 failed logins per address per 10 minutes reach the log
insert into public.admin_audit_log (action, admin_email, ip)
select 'login_failed', 'flood@example.com', '198.51.100.99' from generate_series(1, 20);
set local role service_role;
select is(public.admin_record_failed_login('flood@example.com', 'password', '198.51.100.99'), false,
  'a flood of failed logins from one address stops being logged');
reset role;

-- Insert-only, even for the table owner
select throws_ok(
  $$ update public.admin_audit_log set reason = 'edited' where action = 'login' $$,
  '42501', 'admin_audit_log is insert-only', 'entries cannot be edited, even by the table owner');
select throws_ok(
  $$ delete from public.admin_audit_log where action = 'login' $$,
  '42501', 'admin_audit_log is insert-only', 'entries cannot be deleted, even by the table owner');
select throws_ok(
  $$ truncate public.admin_audit_log $$,
  '42501', 'admin_audit_log is insert-only', 'the log cannot be truncated');
delete from public.restaurants where id = 'a6a6a6a6-0000-0000-0000-000000000001';
select is(
  (select count(*)::int from public.admin_audit_log where restaurant_name = 'P6 Schema Cafe'), 2,
  'entries survive deleting the restaurant they are about');

select ok(
  has_function_privilege('service_role', 'public.admin_record(uuid, text, uuid, uuid, text, text, jsonb, jsonb, inet)', 'execute')
    and not has_function_privilege('authenticated', 'public.admin_record(uuid, text, uuid, uuid, text, text, jsonb, jsonb, inet)', 'execute')
    and not has_function_privilege('anon', 'public.admin_record_failed_login(text, text, inet)', 'execute')
    and not has_function_privilege('authenticated', 'public.admin_record_login(uuid, inet)', 'execute'),
  'only the server records admin actions');
select ok(
  not has_function_privilege('service_role', 'public.admin_actor(uuid, boolean)', 'execute')
    and not has_function_privilege('service_role', 'public.admin_check_reason(text)', 'execute')
    and not has_function_privilege('service_role',
      'public.write_admin_audit(public.platform_admins, text, uuid, uuid, text, text, jsonb, jsonb, inet)', 'execute'),
  'the internal audit helpers cannot be called from outside');

select * from finish();
rollback;
