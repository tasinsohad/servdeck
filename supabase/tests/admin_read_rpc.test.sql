begin;
create extension if not exists pgtap with schema extensions;
select plan(26);

-- Fixtures (run as postgres, which bypasses RLS)
update public.plan_presets set max_tables = 30 where plan = 'trial';
insert into auth.users (id, email, last_sign_in_at) values
  ('d6000000-0000-0000-0000-0000000000a1', 'p6read-admin@example.com', null),
  ('d6000000-0000-0000-0000-0000000000b1', 'p6read-ola@example.com', now() - interval '1 hour'),
  ('d6000000-0000-0000-0000-0000000000b2', 'p6read-wasi@example.com', null),
  ('d6000000-0000-0000-0000-0000000000c1', 'p6read-bina@example.com', null);
insert into public.platform_admins (user_id, role) values ('d6000000-0000-0000-0000-0000000000a1', 'owner');
insert into public.restaurants (id, name, slug) values
  ('d6d6d6d6-0000-0000-0000-000000000001', 'P6 Read Alpha', 'p6read-alpha-test'),
  ('d6d6d6d6-0000-0000-0000-000000000002', 'P6 Read Beta', 'p6read-beta-test');
update public.restaurants set created_at = now() - interval '2 days' where id = 'd6d6d6d6-0000-0000-0000-000000000001';
update public.restaurants set status = 'suspended', plan = 'pro', status_reason = 'Unpaid test'
where id = 'd6d6d6d6-0000-0000-0000-000000000002';
insert into public.staff (id, restaurant_id, user_id, name, role, phone, is_owner) values
  ('d6c00000-0000-0000-0000-0000000000b1', 'd6d6d6d6-0000-0000-0000-000000000001', 'd6000000-0000-0000-0000-0000000000b1', 'Read Ola', 'manager', null, true),
  ('d6c00000-0000-0000-0000-0000000000b2', 'd6d6d6d6-0000-0000-0000-000000000001', 'd6000000-0000-0000-0000-0000000000b2', 'Read Wasi', 'waiter', '+8801866800002', false),
  ('d6c00000-0000-0000-0000-0000000000c1', 'd6d6d6d6-0000-0000-0000-000000000002', 'd6000000-0000-0000-0000-0000000000c1', 'Read Bina', 'manager', null, true);
insert into public.tables (id, restaurant_id, label, qr_code) values
  ('d6d00000-0000-0000-0000-000000000001', 'd6d6d6d6-0000-0000-0000-000000000001', 'R1', 'd6d6d6d6d6d6d6d6d6d6d6d6d6d60001');
insert into public.table_sessions (id, restaurant_id, table_id, status, closed_at, paid, confirmed_at) values
  ('d6e00000-0000-0000-0000-000000000001', 'd6d6d6d6-0000-0000-0000-000000000001', 'd6d00000-0000-0000-0000-000000000001',
   'closed', now(), true, now());
insert into public.orders (restaurant_id, session_id, round_no, request_id, status, total, reject_reason) values
  ('d6d6d6d6-0000-0000-0000-000000000001', 'd6e00000-0000-0000-0000-000000000001', 1, 'd6f00000-0000-0000-0000-000000000001', 'served', 25000, null),
  ('d6d6d6d6-0000-0000-0000-000000000001', 'd6e00000-0000-0000-0000-000000000001', 2, 'd6f00000-0000-0000-0000-000000000002', 'rejected', 9000, 'Out of rice');
insert into public.bills (restaurant_id, session_id, request_id, bill_no, subtotal, total) values
  ('d6d6d6d6-0000-0000-0000-000000000001', 'd6e00000-0000-0000-0000-000000000001', 'd6f00000-0000-0000-0000-0000000000b1', 1, 25000, 25000);
insert into public.admin_notes (restaurant_id, admin_user_id, admin_email, body) values
  ('d6d6d6d6-0000-0000-0000-000000000001', 'd6000000-0000-0000-0000-0000000000a1', 'p6read-admin@example.com', 'Called about QR printing');
insert into public.admin_audit_log (admin_user_id, admin_email, admin_role, action, restaurant_id, restaurant_name, reason, created_at) values
  ('d6000000-0000-0000-0000-0000000000a1', 'p6read-admin@example.com', 'owner', 'restaurant_suspended',
   'd6d6d6d6-0000-0000-0000-000000000001', 'P6 Read Alpha', 'Test suspend', now() - interval '2 minutes'),
  ('d6000000-0000-0000-0000-0000000000a1', 'p6read-admin@example.com', 'owner', 'restaurant_reactivated',
   'd6d6d6d6-0000-0000-0000-000000000001', 'P6 Read Alpha', 'Test reactivate', now() - interval '1 minute');

-- Privileges
select ok(
  has_function_privilege('service_role', 'public.admin_overview()', 'execute')
    and has_function_privilege('service_role', 'public.admin_list_restaurants(text, text, text, text, text, int, int, text)', 'execute')
    and has_function_privilege('service_role', 'public.admin_restaurant_detail(uuid)', 'execute')
    and has_function_privilege('service_role', 'public.admin_audit_entries(uuid, text, uuid, timestamptz, timestamptz, int, int)', 'execute')
    and has_function_privilege('service_role', 'public.admin_list_admins()', 'execute')
    and has_function_privilege('service_role', 'public.admin_get_settings()', 'execute'),
  'the server reads every admin screen');
select ok(
  not has_function_privilege('authenticated', 'public.admin_overview()', 'execute')
    and not has_function_privilege('anon', 'public.admin_list_restaurants(text, text, text, text, text, int, int, text)', 'execute')
    and not has_function_privilege('authenticated', 'public.admin_restaurant_detail(uuid)', 'execute')
    and not has_function_privilege('authenticated', 'public.admin_audit_entries(uuid, text, uuid, timestamptz, timestamptz, int, int)', 'execute')
    and not has_function_privilege('authenticated', 'public.admin_list_admins()', 'execute')
    and not has_function_privilege('anon', 'public.admin_get_settings()', 'execute'),
  'browsers cannot read admin screens');
select ok(
  not has_function_privilege('service_role', 'public.restaurant_usage(uuid)', 'execute')
    and not has_function_privilege('service_role', 'public.admin_attention()', 'execute'),
  'the usage and attention helpers are internal');

-- Indexes
select has_index('public', 'orders', 'orders_placed_idx', 'platform-wide order windows use an index');
select has_index('public', 'restaurants', 'restaurants_name_trgm_idx', 'name search uses a trigram index');
select has_index('public', 'table_sessions', 'table_sessions_closed_at_idx', 'platform-wide takings use an index');
select has_index('public', 'help_calls', 'help_calls_created_idx', 'platform-wide help-call counts use an index');

-- Attention (internal; read as postgres)
select ok(
  exists (select 1 from public.admin_attention() a
          where a.restaurant_id = 'd6d6d6d6-0000-0000-0000-000000000001' and a.reason = 'no_menu'),
  'a restaurant with no dishes a day after sign-up needs attention');

set local role service_role;
set local request.jwt.claims to '{"role":"service_role"}';

-- Restaurant list
select is(
  (select (r->>'total') || '|' || (r->'rows'->0->>'name') || '|' || (r->'rows'->0->>'ownerEmail') || '|'
          || (r->'rows'->0->>'tables') || '|' || (r->'rows'->0->>'staff') || '|'
          || (r->'rows'->0->>'orders7d') || '|' || (r->'rows'->0->>'revenue30d')
   from (select public.admin_list_restaurants('P6 Read Alpha') as r) x),
  '1|P6 Read Alpha|p6read-ola@example.com|1|2|1|25000',
  'search by name returns the restaurant with its counts (rejected orders do not count)');
select is(public.admin_list_restaurants('p6read-ola')->'rows'->0->>'name', 'P6 Read Alpha', 'search by owner email');
select is(public.admin_list_restaurants('01866800002', '+8801866800002')->'rows'->0->>'name', 'P6 Read Alpha',
  'search by a staff mobile number');
select is(
  (select (r->'rows'->0->>'name') || ':' || (r->>'total')
   from (select public.admin_list_restaurants('P6 Read', null, 'suspended') as r) x),
  'P6 Read Beta:1', 'filter by status');
select is(public.admin_list_restaurants('P6 Read', null, null, 'pro')->>'total', '1', 'filter by plan');
select is(
  (select (r->>'total') || ':' || jsonb_array_length(r->'rows') || ':' || (r->'rows'->0->>'name')
   from (select public.admin_list_restaurants('P6 Read', null, null, null, 'name', 2, 1) as r) x),
  '2:1:P6 Read Beta', 'pages through the results in the chosen order');
select is(public.admin_list_restaurants('P6 Read%')->>'total', '0', '% and _ in a search are literal characters');
select throws_ok($$ select public.admin_list_restaurants(null, null, null, null, 'popularity') $$,
  '22023', 'invalid_sort', 'only the listed sorts exist');

-- Restaurant detail
select is(
  (select (d->'owner'->>'email') || '|' || jsonb_array_length(d->'staff') || '|' || (d->'staff'->1->>'phone') || '|'
          || (d->'limits'->>'maxTables') || '|' || (d->'usage'->>'tables') || '|' || (d->'usage'->>'dishes')
   from (select public.admin_restaurant_detail('d6d6d6d6-0000-0000-0000-000000000001') as d) x),
  'p6read-ola@example.com|2|+8801866800002|30|1|0', 'detail: owner, staff with numbers, limits and usage');
select is(
  (select jsonb_array_length(d->'recentOrders') || '|' || (d->'today'->>'revenue') || '|' || (d->'notes'->0->>'body')
          || '|' || jsonb_array_length(d->'audit') || '|' || (d->'audit'->0->>'action')
   from (select public.admin_restaurant_detail('d6d6d6d6-0000-0000-0000-000000000001') as d) x),
  '2|25000|Called about QR printing|2|restaurant_reactivated',
  'detail: recent orders, today''s revenue, notes and the newest audit entries first');
select is(public.admin_restaurant_detail('d6d6d6d6-0000-0000-0000-000000000002')->>'statusReason', 'Unpaid test',
  'admins see the status reason');
select ok(public.admin_restaurant_detail('d6d6d6d6-0000-0000-0000-0000000000ff') is null,
  'an unknown restaurant has no detail');

-- Overview
select ok(
  (select jsonb_array_length(o->'signups') = 30
          and (o->'restaurants'->>'total')::int >= 2
          and (o->'restaurants'->>'suspended')::int >= 1
          and (o->'today'->>'gmv')::bigint >= 25000
          and (o->'last30Days'->>'paidOrders')::int >= 1
          and jsonb_array_length(o->'attention') <= 25
   from (select public.admin_overview() as o) x),
  'the overview counts every restaurant, today''s takings, 30 days of sign-ups and at most 25 attention items');

-- Audit log
select is(
  (select (a->>'total') || ':' || (a->'rows'->0->>'action')
   from (select public.admin_audit_entries(null, null, 'd6d6d6d6-0000-0000-0000-000000000001') as a) x),
  '2:restaurant_reactivated', 'the audit log filters by restaurant, newest first');
select is(public.admin_audit_entries('d6000000-0000-0000-0000-0000000000a1', 'restaurant_suspended')->>'total', '1',
  'and by admin and action');
select is(
  public.admin_audit_entries(null, null, 'd6d6d6d6-0000-0000-0000-000000000001', now() + interval '1 day')->>'total', '0',
  'and by date');

-- Admins and settings
select ok(
  exists (select 1 from jsonb_array_elements(public.admin_list_admins()) a
          where a->>'email' = 'p6read-admin@example.com' and a->>'role' = 'owner' and a->>'totpVerified' = 'false'),
  'admins are listed with their role and authenticator status');
select ok(
  public.admin_get_settings() ? 'signupsOpen' and public.admin_get_settings()->'ai' ? 'enabled',
  'platform settings are readable by the server');
reset role;

select * from finish();
rollback;
