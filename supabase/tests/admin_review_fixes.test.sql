begin;
create extension if not exists pgtap with schema extensions;
select plan(34);

-- Fixtures (run as postgres, which bypasses RLS). Ids start a7; phones +88018670000xx.
insert into auth.users (id, email) values
  ('a7000000-0000-0000-0000-0000000000a1', 'p7fix-olive@example.com'),
  ('a7000000-0000-0000-0000-0000000000a2', 'p7fix-sami@example.com'),
  ('a7000000-0000-0000-0000-0000000000a3', 'p7fix-adam@example.com'),
  ('a7000000-0000-0000-0000-0000000000b1', 'p7fix-mona@example.com'),
  ('a7000000-0000-0000-0000-0000000000b2', 'p7fix-wasi@example.com'),
  ('a7000000-0000-0000-0000-0000000000b3', 'p7fix-kari@example.com'),
  ('a7000000-0000-0000-0000-0000000000c1', 'p7fix-bina@example.com');
insert into public.platform_admins (user_id, role) values
  ('a7000000-0000-0000-0000-0000000000a1', 'owner'),
  ('a7000000-0000-0000-0000-0000000000a2', 'support'),
  ('a7000000-0000-0000-0000-0000000000a3', 'support');
insert into public.restaurants (id, name, slug) values
  ('a7e7e7e7-0000-0000-0000-000000000001', 'P7 Fix Cafe', 'p7fix-cafe-test'),
  ('a7e7e7e7-0000-0000-0000-000000000002', 'P7 Fix Other', 'p7fix-other-test');
insert into public.staff (id, restaurant_id, user_id, name, role, phone, is_owner) values
  ('a7c00000-0000-0000-0000-0000000000b1', 'a7e7e7e7-0000-0000-0000-000000000001', 'a7000000-0000-0000-0000-0000000000b1', 'Fix Mona', 'manager', null, true),
  ('a7c00000-0000-0000-0000-0000000000b2', 'a7e7e7e7-0000-0000-0000-000000000001', 'a7000000-0000-0000-0000-0000000000b2', 'Fix Wasi', 'waiter', '+8801867000002', false),
  ('a7c00000-0000-0000-0000-0000000000b3', 'a7e7e7e7-0000-0000-0000-000000000001', 'a7000000-0000-0000-0000-0000000000b3', 'Fix Kari', 'manager', '+8801867000003', false),
  ('a7c00000-0000-0000-0000-0000000000c1', 'a7e7e7e7-0000-0000-0000-000000000002', 'a7000000-0000-0000-0000-0000000000c1', 'Fix Bina', 'manager', null, true);
insert into auth.sessions (id, user_id) values
  ('a7500000-0000-0000-0000-0000000000b1', 'a7000000-0000-0000-0000-0000000000b1'),
  ('a7500000-0000-0000-0000-0000000000b2', 'a7000000-0000-0000-0000-0000000000b2'),
  ('a7500000-0000-0000-0000-0000000000b3', 'a7000000-0000-0000-0000-0000000000b3'),
  ('a7500000-0000-0000-0000-0000000000b4', 'a7000000-0000-0000-0000-0000000000b3');

-- 1. Storage lock and upload rate limit
select is((select provolatile::text from pg_proc where oid = 'public.can_upload_menu_image(text)'::regprocedure), 'v',
  'the upload check is volatile (it takes a lock)');
select ok((select prosrc from pg_proc where oid = 'public.can_upload_menu_image(text)'::regprocedure)
  like '%pg_advisory_xact_lock(hashtextextended(''servdeck:storage:''%', 'and locks the restaurant''s storage');

set local role authenticated;
set local request.jwt.claims to '{"sub":"a7000000-0000-0000-0000-0000000000b1","role":"authenticated"}';
select ok(public.can_upload_menu_image('a7e7e7e7-0000-0000-0000-000000000001/items/a7100000-0000-4000-8000-000000000009.png'),
  'a manager passes the upload check');
select ok((select count(*) from pg_locks where locktype = 'advisory' and pid = pg_backend_pid()) >= 1,
  'which holds the advisory lock until the transaction ends');
select is((select count(*) from (select public.take_upload_slot('a7e7e7e7-0000-0000-0000-000000000001') ok
  from generate_series(1, 30)) x where ok), 30::bigint, 'a manager gets 30 upload slots');
select is(public.take_upload_slot('a7e7e7e7-0000-0000-0000-000000000001'), false, 'the 31st in 10 minutes is refused');
select throws_ok($$ select public.take_upload_slot('a7e7e7e7-0000-0000-0000-000000000002') $$, '42501', 'not_allowed',
  'a manager cannot use another restaurant''s slots');
select throws_ok($$ select * from public.upload_log $$, '42501', 'permission denied for table upload_log',
  'the log itself is not readable by managers');
set local request.jwt.claims to '{"sub":"a7000000-0000-0000-0000-0000000000b2","role":"authenticated"}';
select throws_ok($$ select public.take_upload_slot('a7e7e7e7-0000-0000-0000-000000000001') $$, '42501', 'not_allowed',
  'waiters get no upload slots');
reset role;
update public.upload_log set created_at = now() - interval '11 minutes';
set local role authenticated;
set local request.jwt.claims to '{"sub":"a7000000-0000-0000-0000-0000000000b1","role":"authenticated"}';
select is(public.take_upload_slot('a7e7e7e7-0000-0000-0000-000000000001'), true, 'slots come back after 10 minutes');
reset role;

-- 2. admin_session_alive
set local role service_role;
set local request.jwt.claims to '{"role":"service_role"}';
select is(public.admin_session_alive('a7500000-0000-0000-0000-0000000000b1'), true, 'an existing session is alive');
select is(public.admin_session_alive('a7500000-0000-0000-0000-0000000000ff'), false, 'a deleted or unknown session is not');
reset role;
select ok(not has_function_privilege('authenticated', 'public.admin_session_alive(uuid)', 'execute')
  and not has_function_privilege('anon', 'public.admin_session_alive(uuid)', 'execute')
  and has_function_privilege('service_role', 'public.admin_session_alive(uuid)', 'execute'),
  'only the service role asks whether a session is alive');

-- 3. Credential resets end sessions
set local role service_role;
set local request.jwt.claims to '{"role":"service_role"}';
select lives_ok($$ select public.admin_flag_staff_password_reset('a7000000-0000-0000-0000-0000000000a2',
  'a7c00000-0000-0000-0000-0000000000b2', 'Lost phone', null) $$, 'support flags a staff password reset');
reset role;
select is((select count(*) from auth.sessions where user_id = 'a7000000-0000-0000-0000-0000000000b2'), 0::bigint,
  'which deletes the staff member''s sessions');
select is((select count(*) from auth.sessions where user_id = 'a7000000-0000-0000-0000-0000000000b1'), 1::bigint,
  'and nobody else''s');
set local role service_role;
set local request.jwt.claims to '{"role":"service_role"}';
select is(public.admin_revoke_user_sessions('a7000000-0000-0000-0000-0000000000a2',
  'a7000000-0000-0000-0000-0000000000b3', 'Owner email changed', null), 2, 'an admin revokes a login''s sessions');
select throws_ok($$ select public.admin_revoke_user_sessions('a7000000-0000-0000-0000-0000000000b1',
  'a7000000-0000-0000-0000-0000000000b3', 'Owner email changed', null) $$, '42501', 'not_admin', 'only admins');
select throws_ok($$ select public.admin_revoke_user_sessions('a7000000-0000-0000-0000-0000000000a2',
  'a7000000-0000-0000-0000-0000000000a1', 'Owner email changed', null) $$, 'P0002', 'staff_not_found',
  'and only for restaurant logins (never another admin)');
reset role;
select ok(exists (select 1 from public.admin_audit_log where action = 'user_sessions_revoked'
  and target_user_id = 'a7000000-0000-0000-0000-0000000000b3' and (after->>'sessions')::int = 2), 'and it is audited');

-- manager reset of a team member
insert into auth.sessions (id, user_id) values
  ('a7500000-0000-0000-0000-0000000000b5', 'a7000000-0000-0000-0000-0000000000b2');
set local role authenticated;
set local request.jwt.claims to '{"sub":"a7000000-0000-0000-0000-0000000000b1","role":"authenticated"}';
select is(public.revoke_staff_sessions('a7c00000-0000-0000-0000-0000000000b2'), 1, 'a manager ends a team member''s sessions');
select throws_ok($$ select public.revoke_staff_sessions('a7c00000-0000-0000-0000-0000000000c1') $$, '42501', 'not_allowed',
  'not another restaurant''s');
select throws_ok($$ select public.revoke_staff_sessions('a7c00000-0000-0000-0000-0000000000b1') $$, '42501', 'not_allowed',
  'not their own');
set local request.jwt.claims to '{"sub":"a7000000-0000-0000-0000-0000000000b3","role":"authenticated"}';
select throws_ok($$ select public.revoke_staff_sessions('a7c00000-0000-0000-0000-0000000000b1') $$, '42501', 'not_allowed',
  'and never the owner''s');
set local request.jwt.claims to '{"sub":"a7000000-0000-0000-0000-0000000000b2","role":"authenticated"}';
select throws_ok($$ select public.revoke_staff_sessions('a7c00000-0000-0000-0000-0000000000b3') $$, '42501', 'not_allowed',
  'waiters cannot');
reset role;

-- 4. An admin is never staff
set local role authenticated;
set local request.jwt.claims to '{"sub":"a7000000-0000-0000-0000-0000000000a1","role":"authenticated"}';
select throws_ok($$ select public.create_restaurant_with_manager('Admin Cafe', 'p7fix-admin-cafe', 'Admin') $$,
  'P0001', 'admin_cannot_be_staff', 'an admin cannot sign up a restaurant');
reset role;
select throws_ok($$ insert into public.staff (restaurant_id, user_id, name, role)
  values ('a7e7e7e7-0000-0000-0000-000000000001', 'a7000000-0000-0000-0000-0000000000a1', 'Admin', 'waiter') $$,
  'P0001', 'admin_cannot_be_staff', 'nor be added as staff');
-- delete: a closed restaurant whose staff include an admin (made admin after the fact)
update public.restaurants set status = 'closed' where id = 'a7e7e7e7-0000-0000-0000-000000000002';
insert into public.platform_admins (user_id, role) values ('a7000000-0000-0000-0000-0000000000c1', 'support');
set local role service_role;
set local request.jwt.claims to '{"role":"service_role"}';
select throws_ok($$ select public.admin_begin_restaurant_delete('a7000000-0000-0000-0000-0000000000a1',
  'a7e7e7e7-0000-0000-0000-000000000002', 'P7 Fix Other', 'Cleanup', null) $$, 'P0001', 'restaurant_has_admin',
  'deleting a restaurant refuses while an admin is among its staff');
reset role;
delete from public.platform_admins where user_id = 'a7000000-0000-0000-0000-0000000000c1';
set local role service_role;
set local request.jwt.claims to '{"role":"service_role"}';
select lives_ok($$ select public.admin_begin_restaurant_delete('a7000000-0000-0000-0000-0000000000a1',
  'a7e7e7e7-0000-0000-0000-000000000002', 'P7 Fix Other', 'Cleanup', null) $$, 'and goes ahead once none is');
reset role;

-- 5. Anon column grant
select ok(not has_column_privilege('anon', 'public.restaurants', 'status_reason', 'select')
  and not has_column_privilege('anon', 'public.restaurants', 'status_changed_at', 'select'),
  'anon cannot select the admin-only restaurant columns');
select ok(has_column_privilege('anon', 'public.restaurants', 'id', 'select')
  and has_column_privilege('anon', 'public.restaurants', 'name', 'select'), 'but still the ordinary ones');
set local role anon;
set local request.jwt.claims to '{"role":"anon"}';
select throws_ok($$ select status_reason from public.restaurants $$, '42501', 'permission denied for table restaurants',
  'a query for the status reason is refused outright');
select is_empty($$ select id, name from public.restaurants $$, 'and the ordinary columns return no rows (RLS)');
reset role;

-- 6. Privileges
select ok(not has_function_privilege('anon', 'public.take_upload_slot(uuid)', 'execute')
  and has_function_privilege('authenticated', 'public.take_upload_slot(uuid)', 'execute')
  and not has_function_privilege('authenticated', 'public.admin_revoke_user_sessions(uuid, uuid, text, inet)', 'execute')
  and has_function_privilege('service_role', 'public.admin_revoke_user_sessions(uuid, uuid, text, inet)', 'execute')
  and not has_function_privilege('anon', 'public.revoke_staff_sessions(uuid)', 'execute'),
  'the new functions are callable only by who needs them');

select * from finish();
rollback;
