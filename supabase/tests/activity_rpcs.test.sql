begin;
create extension if not exists pgtap with schema extensions;
select plan(12);

-- Fixtures
insert into auth.users (id, email) values ('c9000000-0000-0000-0000-0000000000a1', 'p9rpc-wasi@example.com');
insert into public.restaurants (id, name, slug) values ('c9c9c9c9-0000-0000-0000-000000000001', 'P9 RPC Kitchen', 'p9rpc-kitchen-test');
insert into public.staff (id, restaurant_id, user_id, name, role, phone, is_owner) values
  ('c9100000-0000-0000-0000-0000000000a1', 'c9c9c9c9-0000-0000-0000-000000000001', 'c9000000-0000-0000-0000-0000000000a1', 'RPC Wasi', 'waiter', '+8801977910001', false);
insert into public.tables (id, restaurant_id, label, qr_code) values
  ('c9400000-0000-0000-0000-000000000001', 'c9c9c9c9-0000-0000-0000-000000000001', 'R1', 'c9c9c9c9c9c9c9c9c9c9c9c9c9c90001');
insert into public.table_sessions (id, restaurant_id, table_id) values
  ('c9700000-0000-0000-0000-000000000001', 'c9c9c9c9-0000-0000-0000-000000000001', 'c9400000-0000-0000-0000-000000000001');
insert into public.orders (id, restaurant_id, session_id, round_no, request_id, order_no, status, total) values
  ('c9800000-0000-0000-0000-000000000001', 'c9c9c9c9-0000-0000-0000-000000000001', 'c9700000-0000-0000-0000-000000000001', 1, 'c9810000-0000-0000-0000-000000000001', 7, 'placed', 18000);

set local request.jwt.claims to '{"sub":"c9000000-0000-0000-0000-0000000000a1","role":"authenticated"}';
update public.orders set status = 'accepted', eta_minutes = 15, accepted_at = now() where id = 'c9800000-0000-0000-0000-000000000001';
update public.orders set status = 'served', served_at = now() where id = 'c9800000-0000-0000-0000-000000000001';
insert into public.bills (id, restaurant_id, session_id, request_id, bill_no, subtotal, total, closed_by) values
  ('c9900000-0000-0000-0000-000000000001', 'c9c9c9c9-0000-0000-0000-000000000001', 'c9700000-0000-0000-0000-000000000001', 'c9910000-0000-0000-0000-000000000001', 41, 18000, 18000, 'c9100000-0000-0000-0000-0000000000a1');
set local request.jwt.claims to '{}';

insert into public.usage_events (restaurant_id, visit_id, actor, staff_id, staff_role, kind, name, path, props, device) values
  ('c9c9c9c9-0000-0000-0000-000000000001', 'v-staff-1', 'staff', 'c9100000-0000-0000-0000-0000000000a1', 'waiter', 'page_view', 'Live', '/app/live', '{}'::jsonb, 'Phone · Android'),
  ('c9c9c9c9-0000-0000-0000-000000000001', 'v-staff-1', 'staff', 'c9100000-0000-0000-0000-0000000000a1', 'waiter', 'tap', 'live.take_payment', '/app/live', '{}'::jsonb, 'Phone · Android'),
  ('c9c9c9c9-0000-0000-0000-000000000001', 'v-staff-1', 'staff', 'c9100000-0000-0000-0000-0000000000a1', 'waiter', 'tap', 'live.take_payment', '/app/live', '{}'::jsonb, 'Phone · Android'),
  ('c9c9c9c9-0000-0000-0000-000000000001', 'v-staff-1', 'staff', 'c9100000-0000-0000-0000-0000000000a1', 'waiter', 'print', 'bill', '/app/live', '{"ok":false,"mode":"bluetooth"}'::jsonb, 'Phone · Android'),
  ('c9c9c9c9-0000-0000-0000-000000000001', 'v-guest-1', 'guest', null, null, 'page_view', 'Menu', '/t/c9', '{}'::jsonb, 'Phone · iPhone'),
  ('c9c9c9c9-0000-0000-0000-000000000001', 'v-guest-1', 'guest', null, null, 'tap', 'guest.add_to_cart', '/t/c9', '{}'::jsonb, 'Phone · iPhone');

-- 1. Privileges
select ok(
  has_function_privilege('service_role', 'public.admin_activity_feed(uuid, uuid, text, timestamptz, timestamptz, text, int, int)', 'execute')
    and not has_function_privilege('authenticated', 'public.admin_activity_feed(uuid, uuid, text, timestamptz, timestamptz, text, int, int)', 'execute')
    and has_function_privilege('service_role', 'public.admin_record_history(uuid, text, uuid)', 'execute')
    and has_function_privilege('service_role', 'public.admin_restaurant_usage(uuid, date, date)', 'execute')
    and has_function_privilege('service_role', 'public.admin_restaurant_people(uuid)', 'execute')
    and has_function_privilege('service_role', 'public.admin_person_activity(uuid, uuid)', 'execute'),
  'only the server calls the admin activity/usage/people RPCs');

set local role service_role;
set local request.jwt.claims to '{"role":"service_role"}';

select lives_ok(
  $$ select public.record_activity('c9c9c9c9-0000-0000-0000-000000000001', 'staff', 'c9100000-0000-0000-0000-0000000000a1',
     'RPC Wasi', 'waiter', 'auth.login', 'auth', 'c9100000-0000-0000-0000-0000000000a1', 'RPC Wasi', '{}'::jsonb, 'Phone · Android') $$,
  'record_activity records login event');

-- 2. Activity feed filters
select is(
  (public.admin_activity_feed('c9c9c9c9-0000-0000-0000-000000000001', 'c9100000-0000-0000-0000-0000000000a1', 'order')->>'total')::int,
  2, 'activity feed filters by restaurant, staff and action prefix');

select is(
  (public.admin_activity_feed(null, null, null, null, null, 'Bill #41')->>'total')::int,
  1, 'global activity feed searches target label across restaurants');

-- 3. Record history (links order + its session's bill chronologically)
select is(
  array(
    select e->>'action'
    from jsonb_array_elements(public.admin_record_history('c9c9c9c9-0000-0000-0000-000000000001', 'order', 'c9800000-0000-0000-0000-000000000001')->'entries') e
  ),
  array['order.place', 'order.accept', 'order.served', 'bill.pay'],
  'record history connects an order to its session bill in chronological order');

-- 4. Restaurant usage & funnel & prints
select is(
  (select (u->'topScreens'->0->>'name') || ':' || (u->'topTaps'->0->>'name') || ':' || (u->'prints'->>'total')
          || ':' || (u->'prints'->>'failed') || ':' || (u->'funnel'->>'scans') || ':' || (u->'funnel'->>'orders')
   from (select public.admin_restaurant_usage('c9c9c9c9-0000-0000-0000-000000000001', (now() at time zone 'Asia/Dhaka')::date, (now() at time zone 'Asia/Dhaka')::date) as u) x),
  'Live:live.take_payment:1:1:1:1',
  'usage aggregates top screens, top taps, failed bluetooth prints, guest scans and orders');

select ok(
  public.admin_restaurant_usage('c9c9c9c9-0000-0000-0000-0000000000ff', (now() at time zone 'Asia/Dhaka')::date, (now() at time zone 'Asia/Dhaka')::date) is null,
  'unknown restaurant has no usage');

-- 5. People overview & detail
select is(
  (select (p->>'name') || ':' || (p->>'actions') || ':' || (p->>'pageViews') || ':' || (p->>'signIns')
   from jsonb_array_elements(public.admin_restaurant_people('c9c9c9c9-0000-0000-0000-000000000001')) p),
  'RPC Wasi:4:1:1',
  'people list aggregates each staff member''s actions, page views and sign-ins');

select is(
  (select (p->>'name') || ':' || (p->>'daysActive') || ':' || (p->'topTaps'->0->>'name') || ':' || (p->'devices'->>0)
   from (select public.admin_person_activity('c9c9c9c9-0000-0000-0000-000000000001', 'c9100000-0000-0000-0000-0000000000a1') as p) x),
  'RPC Wasi:1:live.take_payment:Phone · Android',
  'person detail returns active days, top taps and devices');

-- 6. Part 8 app_use_summary extension point keeps Part 8 keys and adds Part 9 keys
reset role;
select is(
  (select concat_ws(':', u->>'daysActive', u->>'staffSignIns', u->>'guestVisits', u->>'guestOrders', u->>'prints', u->>'printFailures')
   from (select public.app_use_summary('c9c9c9c9-0000-0000-0000-000000000001', public.dhaka_today(), public.dhaka_today()) as u) x),
  '1:1:1:1:1:1',
  'app_use_summary extends Part 8 with staff sign-ins, guest visits/orders and prints');

select ok(
  public.app_use_summary('c9c9c9c9-0000-0000-0000-000000000001', public.dhaka_today(), public.dhaka_today()) ? 'lastActivityAt',
  'app_use_summary includes lastActivityAt');

select ok(
  (public.app_use_summary('c9c9c9c9-0000-0000-0000-000000000001', public.dhaka_today(), public.dhaka_today())->>'activeStaff')::int = 1,
  'app_use_summary preserves Part 8 keys');

select * from finish();
rollback;
