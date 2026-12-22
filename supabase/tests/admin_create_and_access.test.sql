begin;
create extension if not exists pgtap with schema extensions;
select plan(37);

insert into auth.users (id, email, last_sign_in_at) values
  ('e7000000-0000-0000-0000-0000000000a1', 'access-olive@example.com', null),
  ('e7000000-0000-0000-0000-0000000000a2', 'access-sami@example.com', null),
  ('e7000000-0000-0000-0000-0000000000b1', 'access-mona@example.com', '2026-12-01 10:00+00'),
  ('e7000000-0000-0000-0000-0000000000b2', 'access-wasi@example.com', null),
  ('e7000000-0000-0000-0000-0000000000c1', 'access-client@example.com', null),
  ('e7000000-0000-0000-0000-0000000000d1', 'access-other@example.com', null);
insert into public.platform_admins (user_id, role) values
  ('e7000000-0000-0000-0000-0000000000a1', 'owner'),
  ('e7000000-0000-0000-0000-0000000000a2', 'support');
insert into public.restaurants (id, name, slug) values
  ('e7e7e7e7-0000-0000-0000-000000000001', 'Access Cafe', 'access-cafe-test'),
  ('e7e7e7e7-0000-0000-0000-000000000002', 'Access Other', 'access-other-test');
insert into public.staff (id, restaurant_id, user_id, name, role, phone, is_owner) values
  ('e7c00000-0000-0000-0000-0000000000b1', 'e7e7e7e7-0000-0000-0000-000000000001', 'e7000000-0000-0000-0000-0000000000b1', 'Mona', 'manager', null, true),
  ('e7c00000-0000-0000-0000-0000000000b2', 'e7e7e7e7-0000-0000-0000-000000000001', 'e7000000-0000-0000-0000-0000000000b2', 'Wasi', 'waiter', '+8801866900072', false),
  ('e7c00000-0000-0000-0000-0000000000d1', 'e7e7e7e7-0000-0000-0000-000000000002', 'e7000000-0000-0000-0000-0000000000d1', 'Omar', 'manager', null, true);
insert into auth.sessions (id, user_id) values
  ('e7500000-0000-0000-0000-000000000001', 'e7000000-0000-0000-0000-0000000000b1'), -- the owner's own
  ('e7500000-0000-0000-0000-000000000002', 'e7000000-0000-0000-0000-0000000000b1'), -- opened by the admin
  ('e7500000-0000-0000-0000-000000000003', 'e7000000-0000-0000-0000-0000000000b2'), -- a waiter's
  ('e7500000-0000-0000-0000-000000000004', 'e7000000-0000-0000-0000-0000000000d1'); -- another owner, opened next
update public.platform_settings set signups_open = false;

-- Nobody but the server
select ok(not has_function_privilege('authenticated', 'public.admin_create_restaurant(uuid,uuid,text,text,text,inet)', 'execute'), 'staff cannot create restaurants as an admin');
select ok(not has_function_privilege('authenticated', 'public.admin_access_target(uuid,uuid)', 'execute'), 'staff cannot read an access target');
select ok(not has_function_privilege('authenticated', 'public.admin_start_access(uuid,uuid,uuid,timestamptz,inet)', 'execute'), 'staff cannot start access');
select ok(not has_function_privilege('authenticated', 'public.admin_end_access(uuid,uuid,inet)', 'execute'), 'staff cannot end access');
select ok(not has_function_privilege('anon', 'public.staff_session_state(uuid)', 'execute'), 'anon cannot probe sessions');
select ok(not has_table_privilege('authenticated', 'public.admin_access_sessions', 'select'), 'staff cannot see admin access');

set local role service_role;
set local request.jwt.claims to '{"role":"service_role"}';

-- Creating a client's restaurant
select throws_ok($$ select public.admin_create_restaurant('e7000000-0000-0000-0000-0000000000a2',
  'e7000000-0000-0000-0000-0000000000c1', 'Client Cafe', 'client-cafe-test', 'Client') $$, '42501', 'owner_only', 'support cannot create a restaurant');
select throws_ok($$ select public.admin_create_restaurant('e7000000-0000-0000-0000-0000000000b1',
  'e7000000-0000-0000-0000-0000000000c1', 'Client Cafe', 'client-cafe-test', 'Client') $$, '42501', 'not_admin', 'a restaurant owner cannot create one for others');
select throws_ok($$ select public.admin_create_restaurant('e7000000-0000-0000-0000-0000000000a1',
  'e7000000-0000-0000-0000-0000000000c1', '  ', 'client-cafe-test', 'Client') $$, '22023', 'invalid_name', 'a name is needed');
select throws_ok($$ select public.admin_create_restaurant('e7000000-0000-0000-0000-0000000000a1',
  'e7000000-0000-0000-0000-0000000000c1', 'Client Cafe', 'client-cafe-test', '') $$, '22023', 'invalid_owner_name', 'an owner name is needed');
select throws_ok($$ select public.admin_create_restaurant('e7000000-0000-0000-0000-0000000000a1',
  'e7000000-0000-0000-0000-0000000000b1', 'Client Cafe', 'client-cafe-test', 'Mona') $$, 'P0001', 'owner_login_unusable', 'a login that already has a restaurant is refused');
select throws_ok($$ select public.admin_create_restaurant('e7000000-0000-0000-0000-0000000000a1',
  'e7000000-0000-0000-0000-0000000000a2', 'Client Cafe', 'client-cafe-test', 'Sami') $$, 'P0001', 'admin_cannot_be_staff', 'an admin login is refused');
select lives_ok($$ select public.admin_create_restaurant('e7000000-0000-0000-0000-0000000000a1',
  'e7000000-0000-0000-0000-0000000000c1', ' Client Cafe ', 'client-cafe-test', 'Client') $$, 'an owner admin creates one, even with sign-ups closed');
reset role;
select results_eq($$ select r.name, s.name, s.role::text, s.is_owner, s.must_change_password from public.staff s
  join public.restaurants r on r.id = s.restaurant_id where r.slug = 'client-cafe-test' $$,
  $$ values ('Client Cafe'::text, 'Client'::text, 'manager'::text, true, true) $$, 'the owner must choose their own password');
select is((select count(*)::int from public.subscription_periods p join public.restaurants r on r.id = p.restaurant_id
  where r.slug = 'client-cafe-test' and p.kind = 'trial'), 1, 'its free trial starts');
select is((select target_label from public.admin_audit_log where action = 'restaurant_created'
  and admin_user_id = 'e7000000-0000-0000-0000-0000000000a1'), 'access-client@example.com', 'creation is in the audit log');

-- Opening an account
set local role service_role;
select throws_ok($$ select public.admin_access_target('e7000000-0000-0000-0000-0000000000a2', 'e7e7e7e7-0000-0000-0000-000000000001') $$,
  '42501', 'owner_only', 'support cannot open an account');
select is(public.admin_access_target('e7000000-0000-0000-0000-0000000000a1', 'e7e7e7e7-0000-0000-0000-000000000001')->>'email',
  'access-mona@example.com', 'the target is the owner');
select throws_ok($$ select public.admin_start_access('e7000000-0000-0000-0000-0000000000a2', 'e7e7e7e7-0000-0000-0000-000000000001',
  'e7500000-0000-0000-0000-000000000002') $$, '42501', 'owner_only', 'support cannot start access');
select throws_ok($$ select public.admin_start_access('e7000000-0000-0000-0000-0000000000a1', 'e7e7e7e7-0000-0000-0000-000000000001',
  'e7500000-0000-0000-0000-000000000003') $$, '42501', 'access_session_mismatch', 'only a session of the owner counts');
select throws_ok($$ select public.admin_start_access('e7000000-0000-0000-0000-0000000000a1', 'e7e7e7e7-0000-0000-0000-000000000001',
  'e7500000-0000-0000-0000-000000000004') $$, '42501', 'access_session_mismatch', 'and only of this restaurant''s owner');
select lives_ok($$ select public.admin_start_access('e7000000-0000-0000-0000-0000000000a1', 'e7e7e7e7-0000-0000-0000-000000000001',
  'e7500000-0000-0000-0000-000000000002', '2026-12-01 10:00+00') $$, 'an owner admin opens the account');
select is(public.staff_session_state('e7500000-0000-0000-0000-000000000002')->>'adminEmail', 'access-olive@example.com', 'the session is marked as the admin''s');
select is((public.staff_session_state('e7500000-0000-0000-0000-000000000002')->>'alive')::boolean, true, 'and is alive');
select is(public.staff_session_state('e7500000-0000-0000-0000-000000000001'),
  '{"alive": true, "adminEmail": null, "accessExpiresAt": null}'::jsonb, 'the owner''s own session is untouched');
select is((public.staff_session_state('e7500000-0000-0000-0000-0000000000ff')->>'alive')::boolean, false, 'an unknown session is dead');
reset role;
select ok((select not_after between now() + interval '239 minutes' and now() + interval '241 minutes' from auth.sessions
  where id = 'e7500000-0000-0000-0000-000000000002'), 'Supabase Auth ends it after 4 hours too');
select is((select last_sign_in_at from auth.users where id = 'e7000000-0000-0000-0000-0000000000b1'),
  '2026-12-01 10:00+00'::timestamptz, 'the owner''s last sign-in is kept');

-- Attribution: same login, different session
set local role authenticated;
set local request.jwt.claims to '{"role":"authenticated","sub":"e7000000-0000-0000-0000-0000000000b1","session_id":"e7500000-0000-0000-0000-000000000002"}';
update public.restaurants set default_wait_minutes = 21 where id = 'e7e7e7e7-0000-0000-0000-000000000001';
set local request.jwt.claims to '{"role":"authenticated","sub":"e7000000-0000-0000-0000-0000000000b1","session_id":"e7500000-0000-0000-0000-000000000001"}';
update public.restaurants set default_wait_minutes = 22 where id = 'e7e7e7e7-0000-0000-0000-000000000001';
reset role;
select results_eq($$ select actor, staff_name from public.activity_log
  where restaurant_id = 'e7e7e7e7-0000-0000-0000-000000000001' and action = 'settings.update' order by id $$,
  $$ values ('admin'::text, 'Servdeck admin · access-olive@example.com'::text), ('staff'::text, 'Mona'::text) $$,
  'the admin''s changes carry the admin''s name, the owner''s their own');

-- One account at a time; ending
set local role service_role;
set local request.jwt.claims to '{"role":"service_role"}';
select lives_ok($$ select public.admin_start_access('e7000000-0000-0000-0000-0000000000a1', 'e7e7e7e7-0000-0000-0000-000000000002',
  'e7500000-0000-0000-0000-000000000004') $$, 'opening another account');
select is((public.staff_session_state('e7500000-0000-0000-0000-000000000002')->>'alive')::boolean, false, 'ends the first one');
select is((public.staff_session_state('e7500000-0000-0000-0000-000000000001')->>'alive')::boolean, true, 'but not the owner''s own session');
reset role;
update public.platform_admins set role = 'support' where user_id = 'e7000000-0000-0000-0000-0000000000a1';
select is((public.staff_session_state('e7500000-0000-0000-0000-000000000004')->>'alive')::boolean, false, 'a demoted admin is out at once');
update public.platform_admins set role = 'owner' where user_id = 'e7000000-0000-0000-0000-0000000000a1';
update public.admin_access_sessions set expires_at = now() - interval '1 second' where session_id = 'e7500000-0000-0000-0000-000000000004';
select is((public.staff_session_state('e7500000-0000-0000-0000-000000000004')->>'alive')::boolean, false, 'expired access is dead');
set local role service_role;
select is(public.admin_end_access('e7500000-0000-0000-0000-000000000004'), 1, 'ending it');
reset role;
select results_eq($$ select action, count(*)::int from public.admin_audit_log
  where admin_user_id = 'e7000000-0000-0000-0000-0000000000a1' and action like 'account_access%' group by action order by action $$,
  $$ values ('account_access_ended'::text, 2), ('account_access_started'::text, 2) $$, 'every start and end is in the audit log');

update public.restaurants set status = 'suspended' where id = 'e7e7e7e7-0000-0000-0000-000000000001';
select throws_ok($$ select public.admin_access_target('e7000000-0000-0000-0000-0000000000a1', 'e7e7e7e7-0000-0000-0000-000000000001') $$,
  'P0001', 'access_restaurant_inactive', 'a suspended restaurant cannot be opened');

select * from finish();
rollback;
