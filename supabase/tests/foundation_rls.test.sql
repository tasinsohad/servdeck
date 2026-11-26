begin;
create extension if not exists pgtap with schema extensions;
select plan(56);

-- Fixtures (run as postgres, which bypasses RLS)
insert into auth.users (id, email) values
  ('00000000-0000-0000-0000-0000000000a1', 'ann@example.com'),
  ('00000000-0000-0000-0000-0000000000b1', 'bob@example.com'),
  ('00000000-0000-0000-0000-0000000000a2', 'will@example.com'),
  ('00000000-0000-0000-0000-0000000000a3', 'mia@example.com'),
  ('00000000-0000-0000-0000-0000000000c1', 'nina@example.com'),
  ('00000000-0000-0000-0000-0000000000c2', 'ivy@example.com');

insert into public.restaurants (id, name, slug) values
  ('aaaaaaaa-0000-0000-0000-000000000001', 'Alpha', 'alpha'),
  ('bbbbbbbb-0000-0000-0000-000000000002', 'Beta', 'beta');

insert into public.staff (restaurant_id, user_id, name, role, phone, must_change_password, is_owner) values
  ('aaaaaaaa-0000-0000-0000-000000000001', '00000000-0000-0000-0000-0000000000a1', 'Ann', 'manager', null, false, true),
  ('bbbbbbbb-0000-0000-0000-000000000002', '00000000-0000-0000-0000-0000000000b1', 'Bob', 'manager', null, false, true),
  ('aaaaaaaa-0000-0000-0000-000000000001', '00000000-0000-0000-0000-0000000000a2', 'Will', 'waiter', '+8801700000002', true, false),
  ('aaaaaaaa-0000-0000-0000-000000000001', '00000000-0000-0000-0000-0000000000a3', 'Mia', 'manager', '+8801700000003', false, false);

insert into public.tables (restaurant_id, label, qr_code, active) values
  ('aaaaaaaa-0000-0000-0000-000000000001', 'A1', 'aaaaaaaaaaaaaaaaaaaaaaaaaaaa0001', true),
  ('aaaaaaaa-0000-0000-0000-000000000001', 'A2', 'aaaaaaaaaaaaaaaaaaaaaaaaaaaa0002', false),
  ('bbbbbbbb-0000-0000-0000-000000000002', 'B1', 'bbbbbbbbbbbbbbbbbbbbbbbbbbbb0001', true);

-- Nina (no restaurant yet) signs up
set local role authenticated;
set local request.jwt.claims to '{"sub":"00000000-0000-0000-0000-0000000000c1","role":"authenticated"}';
select lives_ok(
  $$ select public.create_restaurant_with_manager('Gamma', 'gamma', 'Nina') $$,
  'a new user can create a restaurant');
select throws_ok(
  $$ select public.create_restaurant_with_manager('Gamma 2', 'gamma-2', 'Nina') $$,
  'P0001', 'user already belongs to a restaurant',
  'a user cannot create a second restaurant');

-- Ann, manager of Alpha
set local request.jwt.claims to '{"sub":"00000000-0000-0000-0000-0000000000a1","role":"authenticated"}';
select is((select count(*)::int from public.restaurants), 1, 'manager sees only their restaurant');
select lives_ok(
  $$ insert into public.tables (restaurant_id, label) values ('aaaaaaaa-0000-0000-0000-000000000001', 'T1') $$,
  'manager can add a table to their restaurant');
select throws_ok(
  $$ insert into public.tables (restaurant_id, label) values ('bbbbbbbb-0000-0000-0000-000000000002', 'X') $$,
  '42501', null,
  'manager cannot add a table to another restaurant');
select is(
  (select count(*)::int from public.tables where restaurant_id = 'bbbbbbbb-0000-0000-0000-000000000002'),
  0, 'manager cannot see another restaurant''s tables');

-- Will, waiter at Alpha
set local request.jwt.claims to '{"sub":"00000000-0000-0000-0000-0000000000a2","role":"authenticated"}';
select is((select count(*)::int from public.tables), 3, 'waiter can read their restaurant''s tables');
select throws_ok(
  $$ insert into public.tables (restaurant_id, label) values ('aaaaaaaa-0000-0000-0000-000000000001', 'W1') $$,
  '42501', null,
  'waiter cannot add tables');
select lives_ok(
  $$ update public.restaurants set name = 'Hacked' where id = 'aaaaaaaa-0000-0000-0000-000000000001' $$,
  'waiter update runs but matches no rows');
reset role;
select is(
  (select name from public.restaurants where id = 'aaaaaaaa-0000-0000-0000-000000000001'),
  'Alpha', 'waiter could not rename the restaurant');

-- Will cannot promote himself
set local role authenticated;
set local request.jwt.claims to '{"sub":"00000000-0000-0000-0000-0000000000a2","role":"authenticated"}';
select lives_ok(
  $$ update public.staff set role = 'manager' where user_id = auth.uid() $$,
  'waiter self-promotion runs but matches no rows');
reset role;
select is(
  (select role::text from public.staff where user_id = '00000000-0000-0000-0000-0000000000a2'),
  'waiter', 'waiter is still a waiter');

-- Ann again: settings yes, status no
set local role authenticated;
set local request.jwt.claims to '{"sub":"00000000-0000-0000-0000-0000000000a1","role":"authenticated"}';
select throws_ok(
  $$ update public.restaurants set status = 'active' where id = 'aaaaaaaa-0000-0000-0000-000000000001' $$,
  '42501', null,
  'manager cannot change restaurant status');
select lives_ok(
  $$ update public.restaurants set default_wait_minutes = 30 where id = 'aaaaaaaa-0000-0000-0000-000000000001' $$,
  'manager can change the default wait time');
reset role;
select is(
  (select default_wait_minutes from public.restaurants where id = 'aaaaaaaa-0000-0000-0000-000000000001'),
  30, 'wait time was saved');

-- Ann cannot modify another restaurant's rows
set local role authenticated;
set local request.jwt.claims to '{"sub":"00000000-0000-0000-0000-0000000000a1","role":"authenticated"}';
select lives_ok(
  $$ update public.restaurants set name = 'Pwned' where id = 'bbbbbbbb-0000-0000-0000-000000000002' $$,
  'cross-restaurant restaurant update runs but matches no rows');
select lives_ok(
  $$ update public.tables set label = 'Pwned' where restaurant_id = 'bbbbbbbb-0000-0000-0000-000000000002' $$,
  'cross-restaurant table update runs but matches no rows');
select lives_ok(
  $$ update public.staff set name = 'Pwned' where restaurant_id = 'bbbbbbbb-0000-0000-0000-000000000002' $$,
  'cross-restaurant staff update runs but matches no rows');
reset role;
select is((select name from public.restaurants where id = 'bbbbbbbb-0000-0000-0000-000000000002'),
  'Beta', 'other restaurant name unchanged');
select is((select label from public.tables where qr_code = 'bbbbbbbbbbbbbbbbbbbbbbbbbbbb0001'),
  'B1', 'other restaurant table label unchanged');
select is((select name from public.staff where user_id = '00000000-0000-0000-0000-0000000000b1'),
  'Bob', 'other restaurant staff name unchanged');

-- Anonymous customer
set local request.jwt.claims to '{"role":"anon"}';
set local role anon;
select is_empty($$ select id from public.restaurants $$, 'anon cannot read restaurants directly');
select is(
  (select table_label from public.get_table_by_qr('aaaaaaaaaaaaaaaaaaaaaaaaaaaa0001')),
  'A1', 'anon can look up an active table by QR code');
select is_empty(
  $$ select * from public.get_table_by_qr('aaaaaaaaaaaaaaaaaaaaaaaaaaaa0002') $$,
  'inactive table QR code returns nothing');

-- Staff accounts are never created from the browser
set local role authenticated;
set local request.jwt.claims to '{"sub":"00000000-0000-0000-0000-0000000000a1","role":"authenticated"}';
select throws_ok(
  $$ insert into public.staff (restaurant_id, user_id, name, role)
     values ('aaaaaaaa-0000-0000-0000-000000000001', '00000000-0000-0000-0000-0000000000c2', 'Ivy', 'manager') $$,
  '42501', null,
  'a manager cannot insert staff rows directly');

-- First-login password flag
set local request.jwt.claims to '{"sub":"00000000-0000-0000-0000-0000000000a2","role":"authenticated"}';
select throws_ok(
  $$ update public.staff set must_change_password = false where user_id = auth.uid() $$,
  '42501', null,
  'staff cannot write the flag column directly');
select lives_ok($$ select public.clear_must_change_password() $$, 'staff can clear their own flag');
reset role;
select is(
  (select must_change_password from public.staff where user_id = '00000000-0000-0000-0000-0000000000a2'),
  false, 'flag cleared');

-- Owner protection
set local role authenticated;
set local request.jwt.claims to '{"sub":"00000000-0000-0000-0000-0000000000a3","role":"authenticated"}';
select throws_ok(
  $$ update public.staff set active = false where name = 'Ann' $$,
  'P0001', 'the restaurant owner cannot be deactivated or demoted',
  'another manager cannot deactivate the owner');
select throws_ok(
  $$ update public.staff set role = 'waiter' where name = 'Ann' $$,
  'P0001', 'the restaurant owner cannot be deactivated or demoted',
  'another manager cannot demote the owner');
select lives_ok(
  $$ update public.staff set active = false where name = 'Will' $$,
  'a manager can deactivate a non-owner');
reset role;
select is((select active from public.staff where name = 'Will'), false, 'Will was deactivated');
update public.staff set active = true where name = 'Will';
set local role authenticated;
set local request.jwt.claims to '{"sub":"00000000-0000-0000-0000-0000000000a1","role":"authenticated"}';
select throws_ok(
  $$ update public.staff set active = false where user_id = auth.uid() $$,
  'P0001', 'the restaurant owner cannot be deactivated or demoted',
  'the owner cannot deactivate themself');
select throws_ok(
  $$ update public.staff set is_owner = true where name = 'Will' $$,
  '42501', null,
  'is_owner cannot be written by app users');
reset role;
select is((select is_owner from public.staff where user_id = '00000000-0000-0000-0000-0000000000c1'),
  true, 'create_restaurant_with_manager makes the creator the owner');

set local role authenticated;
set local request.jwt.claims to '{"sub":"00000000-0000-0000-0000-0000000000a1","role":"authenticated"}';
select throws_ok(
  $$ select user_id from public.platform_admins $$,
  '42501', null,
  'staff cannot read platform admins');

-- Plan 2 hardening: tables may only change label, active flag and QR code
set local role authenticated;
set local request.jwt.claims to '{"sub":"00000000-0000-0000-0000-0000000000a1","role":"authenticated"}';
select throws_ok(
  $$ update public.tables set restaurant_id = 'bbbbbbbb-0000-0000-0000-000000000002'
     where qr_code = 'aaaaaaaaaaaaaaaaaaaaaaaaaaaa0001' $$,
  '42501', null,
  'a manager cannot move a table to another restaurant');
select throws_ok(
  $$ update public.tables set created_at = now() where qr_code = 'aaaaaaaaaaaaaaaaaaaaaaaaaaaa0001' $$,
  '42501', null,
  'a manager cannot rewrite other table columns');
select lives_ok(
  $$ update public.tables set label = 'A2b', active = true, qr_code = 'cccccccccccccccccccccccccccc0002'
     where qr_code = 'aaaaaaaaaaaaaaaaaaaaaaaaaaaa0002' $$,
  'a manager can still change a table''s label, active flag and QR code');
reset role;
select is(
  (select label from public.tables where qr_code = 'cccccccccccccccccccccccccccc0002'),
  'A2b', 'the label and QR code change was saved');
select throws_ok(
  $$ update public.tables set qr_code = 'not-a-hex-code' where qr_code = 'aaaaaaaaaaaaaaaaaaaaaaaaaaaa0001' $$,
  '23514', null,
  'QR codes must be 32 lowercase hex characters');
select throws_ok(
  $$ update public.tables set qr_code = 'AAAAAAAAAAAAAAAAAAAAAAAAAAAA0001' where qr_code = 'aaaaaaaaaaaaaaaaaaaaaaaaaaaa0001' $$,
  '23514', null,
  'uppercase hex QR codes violate the format check');
select ok(not has_column_privilege('authenticated', 'public.tables', 'restaurant_id', 'UPDATE'),
  'managers cannot update tables.restaurant_id');
select ok(not has_column_privilege('authenticated', 'public.tables', 'id', 'UPDATE'),
  'managers cannot update tables.id');

-- Membership helpers are for RLS on signed-in users only
select ok(
  not has_function_privilege('anon', 'public.is_staff_of(uuid)', 'execute'),
  'anon cannot execute is_staff_of');
select ok(
  not has_function_privilege('anon', 'public.is_manager_of(uuid)', 'execute'),
  'anon cannot execute is_manager_of');
select ok(
  has_function_privilege('authenticated', 'public.is_staff_of(uuid)', 'execute')
    and has_function_privilege('authenticated', 'public.is_manager_of(uuid)', 'execute'),
  'signed-in users can still execute the membership helpers');

-- The service role (no JWT sub) may deactivate the owner. reset role does NOT clear
-- request.jwt.claims, so service-role claims are set explicitly.
set local request.jwt.claims to '{"role":"service_role"}';
set local role service_role;
select lives_ok(
  $$ update public.staff set active = false where user_id = '00000000-0000-0000-0000-0000000000a1' $$,
  'the service role can deactivate the owner');
reset role;
select is(
  (select active from public.staff where user_id = '00000000-0000-0000-0000-0000000000a1'),
  false, 'the owner was deactivated by the service role');
update public.staff set active = true where user_id = '00000000-0000-0000-0000-0000000000a1';
-- Still service-role claims (no sub), so the owner trigger lets this through to the unique index.
select throws_ok(
  $$ update public.staff set is_owner = true where user_id = '00000000-0000-0000-0000-0000000000a3' $$,
  '23505', null,
  'a restaurant cannot have a second owner');

-- Reserved staff login emails (as postgres). The check is a deferred constraint trigger because
-- GoTrue inserts the user first and writes app_metadata afterwards, so each case models that order.
-- GoTrue order: insert without the flag, then set the flag, then commit-time check
insert into auth.users (id, email) values ('00000000-0000-0000-0000-0000000000d2', '8801712345679@staff.example.com');
update auth.users set raw_app_meta_data = coalesce(raw_app_meta_data, '{}'::jsonb) || '{"servdeck_staff":true}'
  where id = '00000000-0000-0000-0000-0000000000d2';
select lives_ok(
  $$ set constraints all immediate $$,
  'a staff-shaped email is allowed once the staff flag is written afterwards');
set constraints all deferred;

insert into auth.users (id, email) values ('00000000-0000-0000-0000-0000000000d1', '8801712345678@staff.example.com');
select throws_ok(
  $$ set constraints all immediate $$,
  'P0001', 'this login is reserved for staff accounts',
  'a staff-shaped email without the staff flag is rejected');
delete from auth.users where id = '00000000-0000-0000-0000-0000000000d1';

-- The bad change runs inside throws_ok so it is rolled back with the failed check
-- (keep_staff_logins would refuse to change the email back afterwards).
select throws_ok(
  $$ update auth.users set email = '8801712345670@staff.example.com'
       where id = '00000000-0000-0000-0000-0000000000b1';
     set constraints all immediate $$,
  'P0001', 'this login is reserved for staff accounts',
  'an ordinary user cannot change their email to a staff-shaped one');

-- Staff numbers never change in place
select throws_ok(
  $$ update auth.users set email = 'someone-else@example.com' where id = '00000000-0000-0000-0000-0000000000d2' $$,
  'P0001', 'staff login emails cannot be changed',
  'a staff login email cannot be changed in place');
select lives_ok(
  $$ update auth.users set email = 'bob.new@example.com' where id = '00000000-0000-0000-0000-0000000000b1' $$,
  'an ordinary email can still be changed');

insert into auth.users (id, email) values ('00000000-0000-0000-0000-0000000000d3', 'owner-x@example.com');
select lives_ok(
  $$ set constraints all immediate $$,
  'an ordinary email can still be registered');

select * from finish();
rollback;
