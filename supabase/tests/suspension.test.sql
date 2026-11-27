begin;
create extension if not exists pgtap with schema extensions;
select plan(28);

-- Fixtures (run as postgres, which bypasses RLS)
insert into auth.users (id, email) values
  ('b6000000-0000-0000-0000-0000000000a1', 'p6freeze-mona@example.com'),
  ('b6000000-0000-0000-0000-0000000000a2', 'p6freeze-wasi@example.com'),
  ('b6000000-0000-0000-0000-0000000000a3', 'p6freeze-ivan@example.com'),
  ('b6000000-0000-0000-0000-0000000000c1', 'p6freeze-newbie@example.com');
insert into public.restaurants (id, name, slug) values
  ('b6b6b6b6-0000-0000-0000-000000000001', 'P6 Freeze Cafe', 'p6freeze-cafe-test');
insert into public.staff (id, restaurant_id, user_id, name, role, phone, is_owner, active) values
  ('b6c00000-0000-0000-0000-0000000000a1', 'b6b6b6b6-0000-0000-0000-000000000001', 'b6000000-0000-0000-0000-0000000000a1', 'Freeze Mona', 'manager', null, true, true),
  ('b6c00000-0000-0000-0000-0000000000a2', 'b6b6b6b6-0000-0000-0000-000000000001', 'b6000000-0000-0000-0000-0000000000a2', 'Freeze Wasi', 'waiter', '+8801866600002', false, true),
  ('b6c00000-0000-0000-0000-0000000000a3', 'b6b6b6b6-0000-0000-0000-000000000001', 'b6000000-0000-0000-0000-0000000000a3', 'Freeze Ivan', 'waiter', '+8801866600003', false, false);
insert into public.tables (id, restaurant_id, label, qr_code) values
  ('b6d00000-0000-0000-0000-000000000001', 'b6b6b6b6-0000-0000-0000-000000000001', 'F1', 'b6b6b6b6b6b6b6b6b6b6b6b6b6b60001');
insert into public.menu_categories (id, restaurant_id, name_en) values
  ('b6e00000-0000-0000-0000-000000000001', 'b6b6b6b6-0000-0000-0000-000000000001', 'Mains');
insert into public.menu_items (id, restaurant_id, category_id, name_en, price) values
  ('b6f00000-0000-0000-0000-000000000001', 'b6b6b6b6-0000-0000-0000-000000000001', 'b6e00000-0000-0000-0000-000000000001', 'Freeze Biryani', 25000);
update public.platform_settings set signups_open = true;
insert into public.table_sessions (id, restaurant_id, table_id, status, opened_at) values
  ('b6100000-0000-0000-0000-000000000001', 'b6b6b6b6-0000-0000-0000-000000000001', 'b6d00000-0000-0000-0000-000000000001', 'open', now());
insert into public.orders (id, restaurant_id, session_id, round_no, request_id, status, placed_at) values
  ('b6200000-0000-0000-0000-000000000001', 'b6b6b6b6-0000-0000-0000-000000000001', 'b6100000-0000-0000-0000-000000000001', 1,
   'b6900000-0000-0000-0000-000000000001', 'pending_confirm', now());
insert into public.help_calls (id, restaurant_id, session_id, table_id, type, status, claimed_by, claimed_at) values
  ('b6300000-0000-0000-0000-000000000001', 'b6b6b6b6-0000-0000-0000-000000000001', 'b6100000-0000-0000-0000-000000000001',
   'b6d00000-0000-0000-0000-000000000001', 'water', 'open', null, null),
  ('b6300000-0000-0000-0000-000000000002', 'b6b6b6b6-0000-0000-0000-000000000001', 'b6100000-0000-0000-0000-000000000001',
   'b6d00000-0000-0000-0000-000000000001', 'waiter', 'claimed', 'b6c00000-0000-0000-0000-0000000000a2', now());
insert into public.push_subscriptions (restaurant_id, staff_id, endpoint, p256dh, auth) values
  ('b6b6b6b6-0000-0000-0000-000000000001', 'b6c00000-0000-0000-0000-0000000000a2', 'https://push.example.com/p6freeze-wasi', 'p', 'a');

select has_index('public', 'table_sessions', 'table_sessions_closed_by_idx',
  'deleting a staff login finds the tabs they closed by index');

-- Wasi, waiter, while the restaurant is active
set local role authenticated;
set local request.jwt.claims to '{"sub":"b6000000-0000-0000-0000-0000000000a2","role":"authenticated"}';
select ok(public.is_staff_of('b6b6b6b6-0000-0000-0000-000000000001'), 'staff of an active restaurant are staff');
select lives_ok($$ select public.set_my_on_shift(true) $$, 'and can act');
reset role;

update public.restaurants set status = 'suspended' where id = 'b6b6b6b6-0000-0000-0000-000000000001';
set local role authenticated;
select ok(not public.is_staff_of('b6b6b6b6-0000-0000-0000-000000000001'), 'a suspended restaurant has no acting staff');
select throws_ok($$ select public.set_my_on_shift(false) $$,
  '42501', 'restaurant_inactive', 'staff RPCs refuse a suspended restaurant');
select is((select count(*)::int from public.tables), 0, 'its staff read none of its data');
select is((select status::text from public.restaurants where id = 'b6b6b6b6-0000-0000-0000-000000000001'),
  'suspended', 'but they still see their own restaurant''s status (for the suspended page)');

-- Every Plan 4 staff RPC refuses the suspended restaurant's staff, and nothing changes
select throws_ok($$ select public.claim_help_call('b6300000-0000-0000-0000-000000000001') $$,
  '42501', 'restaurant_inactive', 'claim_help_call refuses a suspended restaurant');
select throws_ok($$ select public.complete_help_call('b6300000-0000-0000-0000-000000000002') $$,
  '42501', 'restaurant_inactive', 'complete_help_call refuses a suspended restaurant');
select throws_ok($$ select public.save_push_subscription('https://push.example.com/p6freeze-new', 'p', 'a') $$,
  '42501', 'restaurant_inactive', 'save_push_subscription refuses a suspended restaurant');
select throws_ok($$ select public.delete_push_subscription('https://push.example.com/p6freeze-wasi') $$,
  '42501', 'restaurant_inactive', 'delete_push_subscription refuses a suspended restaurant');
select throws_ok($$ select public.close_session_unpaid('b6100000-0000-0000-0000-000000000001') $$,
  '42501', 'restaurant_inactive', 'close_session_unpaid refuses a suspended restaurant');
select throws_ok($$ select public.confirm_order('b6200000-0000-0000-0000-000000000001') $$,
  '42501', 'restaurant_inactive', 'confirm_order refuses a suspended restaurant');
select is(public.get_active_help_calls('b6b6b6b6-0000-0000-0000-000000000001'), '[]'::jsonb,
  'staff of a suspended restaurant see no help calls');
select ok(
  (public.get_today_overview('b6b6b6b6-0000-0000-0000-000000000001') -> 'calls') = '[]'::jsonb
    and (select array_agg(e ->> 'name') from jsonb_array_elements(
          public.get_today_overview('b6b6b6b6-0000-0000-0000-000000000001') -> 'staff') e) = array['Freeze Wasi']
    and (public.get_today_overview('b6b6b6b6-0000-0000-0000-000000000001') ->> 'ordersToday')::int = 0,
  'and an empty today overview (no calls, no orders, no colleagues: only their own login row stays readable)');
reset role;
select is(
  (select count(*)::int from public.help_calls where status in ('open', 'claimed') and restaurant_id = 'b6b6b6b6-0000-0000-0000-000000000001'),
  2, 'nothing the refused RPCs touched has changed');
select is((select status::text from public.orders where id = 'b6200000-0000-0000-0000-000000000001'), 'pending_confirm',
  'the order still waits');
set local role authenticated;
set local request.jwt.claims to '{"sub":"b6000000-0000-0000-0000-0000000000a2","role":"authenticated"}';

-- Mona, manager
set local request.jwt.claims to '{"sub":"b6000000-0000-0000-0000-0000000000a1","role":"authenticated"}';
select ok(not public.is_manager_of('b6b6b6b6-0000-0000-0000-000000000001'),
  'the manager of a suspended restaurant is not a manager');
select throws_ok(
  $$ insert into public.tables (restaurant_id, label) values ('b6b6b6b6-0000-0000-0000-000000000001', 'F2') $$,
  '42501', null, 'and cannot add tables');
select throws_ok($$ select public.set_dish_available('b6f00000-0000-0000-0000-000000000001', false) $$,
  '42501', 'restaurant_inactive', 'or mark dishes sold out');
select ok(not public.manages_storage_folder('b6b6b6b6-0000-0000-0000-000000000001/items/00000000-0000-0000-0000-000000000001.png'),
  'or upload images');
reset role;

update public.restaurants set status = 'closed' where id = 'b6b6b6b6-0000-0000-0000-000000000001';
set local role authenticated;
select ok(
  not public.is_staff_of('b6b6b6b6-0000-0000-0000-000000000001')
    and not public.is_manager_of('b6b6b6b6-0000-0000-0000-000000000001'),
  'a closed restaurant freezes its staff too');
select ok(public.is_member_of('b6b6b6b6-0000-0000-0000-000000000001'),
  'its active staff are still members, so they see the closed page');
set local request.jwt.claims to '{"sub":"b6000000-0000-0000-0000-0000000000a3","role":"authenticated"}';
select ok(not public.is_member_of('b6b6b6b6-0000-0000-0000-000000000001'), 'deactivated staff are not members');
reset role;

set local request.jwt.claims to '{"role":"anon"}';
set local role anon;
select ok(
  public.get_menu_by_qr('b6b6b6b6b6b6b6b6b6b6b6b6b6b60001') is null
    and (select restaurant_status::text from public.get_table_by_qr('b6b6b6b6b6b6b6b6b6b6b6b6b6b60001')) = 'closed',
  'customers of a closed restaurant get no menu and can be told why');
reset role;

update public.restaurants set status = 'active' where id = 'b6b6b6b6-0000-0000-0000-000000000001';
set local role authenticated;
set local request.jwt.claims to '{"sub":"b6000000-0000-0000-0000-0000000000a2","role":"authenticated"}';
select lives_ok($$ select public.set_my_on_shift(false) $$, 'reactivating restores staff actions');
reset role;

-- Sign-ups switch
update public.platform_settings set signups_open = false;
set local role authenticated;
set local request.jwt.claims to '{"sub":"b6000000-0000-0000-0000-0000000000c1","role":"authenticated"}';
select throws_ok($$ select public.create_restaurant_with_manager('Closed Door', 'closed-door-p6test', 'Nia') $$,
  'P0001', 'signups_closed', 'no new restaurants while sign-ups are closed');
reset role;
update public.platform_settings set signups_open = true;
set local role authenticated;
select lives_ok($$ select public.create_restaurant_with_manager('Open Door', 'open-door-p6test', 'Nia') $$,
  'sign-ups work again once reopened');
reset role;

select * from finish();
rollback;
