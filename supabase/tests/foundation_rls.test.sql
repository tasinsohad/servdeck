begin;
create extension if not exists pgtap with schema extensions;
select plan(40);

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
  ('aaaaaaaa-0000-0000-0000-000000000001', 'A1', 'alphacode1', true),
  ('aaaaaaaa-0000-0000-0000-000000000001', 'A2', 'alphacode2', false),
  ('bbbbbbbb-0000-0000-0000-000000000002', 'B1', 'betacode1', true);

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
select is((select label from public.tables where qr_code = 'betacode1'),
  'B1', 'other restaurant table label unchanged');
select is((select name from public.staff where user_id = '00000000-0000-0000-0000-0000000000b1'),
  'Bob', 'other restaurant staff name unchanged');

-- Anonymous customer
set local request.jwt.claims to '{"role":"anon"}';
set local role anon;
select is_empty($$ select id from public.restaurants $$, 'anon cannot read restaurants directly');
select is(
  (select table_label from public.get_table_by_qr('alphacode1')),
  'A1', 'anon can look up an active table by QR code');
select is_empty(
  $$ select * from public.get_table_by_qr('alphacode2') $$,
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

-- Reserved staff login emails (as postgres)
reset role;
select throws_ok(
  $$ insert into auth.users (id, email) values ('00000000-0000-0000-0000-0000000000d1', '8801712345678@staff.example.com') $$,
  'P0001', 'this login is reserved for staff accounts',
  'a staff-shaped email cannot be registered without staff app metadata');
select lives_ok(
  $$ insert into auth.users (id, email, raw_app_meta_data) values ('00000000-0000-0000-0000-0000000000d2', '8801712345679@staff.example.com', '{"servdeck_staff": true}') $$,
  'a staff-shaped email can be registered with staff app metadata');
select throws_ok(
  $$ update auth.users set email = '8801712345670@staff.example.com' where id = '00000000-0000-0000-0000-0000000000b1' $$,
  'P0001', 'this login is reserved for staff accounts',
  'an ordinary user cannot change their email to a staff-shaped one');
select lives_ok(
  $$ insert into auth.users (id, email) values ('00000000-0000-0000-0000-0000000000d3', 'owner-x@example.com') $$,
  'an ordinary email can still be registered');

select * from finish();
rollback;
