begin;
create extension if not exists pgtap with schema extensions;
select plan(83);

-- Fixtures (run as postgres, which bypasses RLS)
insert into auth.users (id, email) values
  ('20000000-0000-0000-0000-0000000000a1', 'ordrpc-ann@example.com'),
  ('20000000-0000-0000-0000-0000000000a2', 'ordrpc-kim@example.com'),
  ('20000000-0000-0000-0000-0000000000a3', 'ordrpc-will@example.com'),
  ('20000000-0000-0000-0000-0000000000b1', 'ordrpc-bob@example.com');

insert into public.restaurants (id, name, slug, default_wait_minutes) values
  ('2a2a2a2a-0000-0000-0000-000000000001', 'Order Alpha', 'ordrpc-alpha-test', 20),
  ('2b2b2b2b-0000-0000-0000-000000000002', 'Order Beta', 'ordrpc-beta-test', 20);

insert into public.staff (id, restaurant_id, user_id, name, role, phone, is_owner) values
  ('2c000000-0000-0000-0000-0000000000a1', '2a2a2a2a-0000-0000-0000-000000000001', '20000000-0000-0000-0000-0000000000a1', 'Ord Ann', 'manager', null, true),
  ('2c000000-0000-0000-0000-0000000000a2', '2a2a2a2a-0000-0000-0000-000000000001', '20000000-0000-0000-0000-0000000000a2', 'Ord Kim', 'kitchen', '+8801799920002', false),
  ('2c000000-0000-0000-0000-0000000000a3', '2a2a2a2a-0000-0000-0000-000000000001', '20000000-0000-0000-0000-0000000000a3', 'Ord Will', 'waiter', '+8801799920003', false),
  ('2c000000-0000-0000-0000-0000000000b1', '2b2b2b2b-0000-0000-0000-000000000002', '20000000-0000-0000-0000-0000000000b1', 'Ord Bob', 'manager', null, true);

insert into public.tables (id, restaurant_id, label, qr_code) values
  ('2d000000-0000-0000-0000-000000000001', '2a2a2a2a-0000-0000-0000-000000000001', 'A1', 'aaaaaaaaaaaaaaaaaaaaaaaaaaaa3001'),
  ('2d000000-0000-0000-0000-000000000002', '2a2a2a2a-0000-0000-0000-000000000001', 'A2', 'aaaaaaaaaaaaaaaaaaaaaaaaaaaa3002'),
  ('2d000000-0000-0000-0000-000000000003', '2b2b2b2b-0000-0000-0000-000000000002', 'B1', 'bbbbbbbbbbbbbbbbbbbbbbbbbbbb3001');

insert into public.menu_categories (id, restaurant_id, name_en) values
  ('2f000000-0000-0000-0000-000000000001', '2a2a2a2a-0000-0000-0000-000000000001', 'Mains'),
  ('2f000000-0000-0000-0000-000000000002', '2b2b2b2b-0000-0000-0000-000000000002', 'Beta Mains');

insert into public.menu_items (id, restaurant_id, category_id, name_en, name_bn, price, available) values
  ('2e000000-0000-0000-0000-000000000001', '2a2a2a2a-0000-0000-0000-000000000001', '2f000000-0000-0000-0000-000000000001', 'Biryani', 'বিরিয়ানি', 25000, true),
  ('2e000000-0000-0000-0000-000000000002', '2a2a2a2a-0000-0000-0000-000000000001', '2f000000-0000-0000-0000-000000000001', 'Mango Lassi', '', 12000, true),
  ('2e000000-0000-0000-0000-000000000003', '2a2a2a2a-0000-0000-0000-000000000001', '2f000000-0000-0000-0000-000000000001', 'Fish Curry', '', 18000, false),
  ('2e000000-0000-0000-0000-000000000004', '2b2b2b2b-0000-0000-0000-000000000002', '2f000000-0000-0000-0000-000000000002', 'Beta Burger', '', 30000, true);

insert into public.option_groups (id, restaurant_id, item_id, name_en, min_select, max_select) values
  ('2e100000-0000-0000-0000-000000000001', '2a2a2a2a-0000-0000-0000-000000000001', '2e000000-0000-0000-0000-000000000001', 'Size', 1, 1);
insert into public.options (id, restaurant_id, group_id, name_en, name_bn, price_delta) values
  ('2e200000-0000-0000-0000-000000000001', '2a2a2a2a-0000-0000-0000-000000000001', '2e100000-0000-0000-0000-000000000001', 'Regular', '', 0),
  ('2e200000-0000-0000-0000-000000000002', '2a2a2a2a-0000-0000-0000-000000000001', '2e100000-0000-0000-0000-000000000001', 'Large', 'বড়', 5000);

-- Order lines below are what placeOrder() sends: prices already computed by the app.
-- Biryani (Large) × 2 = '[{"itemId":"2e000000-…-0001", … "unitPrice":30000,"qty":2, …}]'
-- Mango Lassi × 1     = '[{"itemId":"2e000000-…-0002", … "unitPrice":12000,"qty":1, …}]'

-- Who may call what
select ok(
  not has_function_privilege('anon', 'public.place_order(text, uuid, jsonb)', 'execute')
    and not has_function_privilege('authenticated', 'public.place_order(text, uuid, jsonb)', 'execute')
    and has_function_privilege('service_role', 'public.place_order(text, uuid, jsonb)', 'execute'),
  'only the service role can place orders');
select ok(
  has_function_privilege('anon', 'public.get_tab_by_qr(text)', 'execute'),
  'customers can read their tab');
select ok(
  not has_function_privilege('anon', 'public.accept_order(uuid, integer)', 'execute')
    and not has_function_privilege('anon', 'public.reject_order(uuid, text)', 'execute')
    and not has_function_privilege('anon', 'public.mark_order_ready(uuid)', 'execute')
    and not has_function_privilege('anon', 'public.mark_order_served(uuid)', 'execute')
    and not has_function_privilege('anon', 'public.confirm_order(uuid)', 'execute')
    and not has_function_privilege('anon', 'public.close_session(uuid)', 'execute')
    and not has_function_privilege('anon', 'public.set_dish_available(uuid, boolean)', 'execute')
    and not has_function_privilege('anon', 'public.get_open_tabs(uuid)', 'execute')
    and not has_function_privilege('anon', 'public.order_json(uuid)', 'execute'),
  'anon cannot call any staff RPC');
select ok(
  not has_function_privilege('anon', 'public.acting_staff_id(uuid, public.staff_role[])', 'execute')
    and not has_function_privilege('authenticated', 'public.acting_staff_id(uuid, public.staff_role[])', 'execute'),
  'the role check helper is internal');

-- The server places orders (service role)
set local request.jwt.claims to '{"role":"service_role"}';
set local role service_role;
select is(
  public.place_order('aaaaaaaaaaaaaaaaaaaaaaaaaaaa3001', '9a000000-0000-0000-0000-000000000001',
    '[{"itemId":"2e000000-0000-0000-0000-000000000001","nameEn":"Biryani","nameBn":"বিরিয়ানি","unitPrice":30000,"qty":2,"note":"no onions","options":[{"id":"2e200000-0000-0000-0000-000000000002","nameEn":"Large","nameBn":"বড়","priceDelta":5000}]}]'
  ) ->> 'status',
  'placed', 'the first order of a new tab is placed');
reset role;
select is(
  (select round_no || ':' || total from public.orders where request_id = '9a000000-0000-0000-0000-000000000001'),
  '1:60000', 'it is round 1 and costs what the app priced: (250 + 50) × 2');
select is(
  (select count(*)::int from public.table_sessions where table_id = '2d000000-0000-0000-0000-000000000001' and status = 'open'),
  1, 'placing the first order opened a tab');
select is(
  (select i.name_snapshot_bn || '|' || i.note || '|' || (i.options_snapshot -> 0 ->> 'nameEn') || '|' || i.line_total
   from public.order_items i join public.orders o on o.id = i.order_id
   where o.request_id = '9a000000-0000-0000-0000-000000000001'),
  'বিরিয়ানি|no onions|Large|60000', 'order lines snapshot names, note, options and totals');

set local role service_role;
select is(
  public.place_order('aaaaaaaaaaaaaaaaaaaaaaaaaaaa3001', '9a000000-0000-0000-0000-000000000001',
    '[{"itemId":"2e000000-0000-0000-0000-000000000001","nameEn":"Biryani","nameBn":"বিরিয়ানি","unitPrice":30000,"qty":2,"note":"no onions","options":[{"id":"2e200000-0000-0000-0000-000000000002","nameEn":"Large","nameBn":"বড়","priceDelta":5000}]}]'
  ) ->> 'orderId',
  (select id::text from public.orders where request_id = '9a000000-0000-0000-0000-000000000001'),
  'a retry with the same request id returns the same order');
select is(
  (select count(*)::int from public.orders o join public.table_sessions s on s.id = o.session_id
   where s.table_id = '2d000000-0000-0000-0000-000000000001'),
  1, 'and places nothing new');
select throws_ok(
  $$ select public.place_order('aaaaaaaaaaaaaaaaaaaaaaaaaaaa3001', '9a000000-0000-0000-0000-000000000002',
     '[{"itemId":"2e000000-0000-0000-0000-000000000002","nameEn":"Mango Lassi","nameBn":"","unitPrice":12000,"qty":1,"note":"","options":[]}]') $$,
  'P0001', 'too_soon',
  'a tab cannot order again within 15 seconds');
reset role;
update public.orders set placed_at = now() - interval '1 minute'
  where request_id = '9a000000-0000-0000-0000-000000000001';
set local role service_role;
select is(
  public.place_order('aaaaaaaaaaaaaaaaaaaaaaaaaaaa3001', '9a000000-0000-0000-0000-000000000002',
    '[{"itemId":"2e000000-0000-0000-0000-000000000002","nameEn":"Mango Lassi","nameBn":"","unitPrice":12000,"qty":1,"note":"","options":[]}]'
  ) ->> 'status',
  'placed', 'a later order of the same tab is placed');
reset role;
select is(
  (select round_no from public.orders where request_id = '9a000000-0000-0000-0000-000000000002'),
  2, 'and becomes round 2');

-- Rate limit: at most 5 orders per tab in 10 minutes. Three more recent rounds fill the window.
update public.orders set placed_at = now() - interval '2 minutes'
  where request_id = '9a000000-0000-0000-0000-000000000002';
insert into public.orders (restaurant_id, session_id, round_no, request_id, status, placed_at)
select '2a2a2a2a-0000-0000-0000-000000000001', s.id, n,
       ('9b000000-0000-0000-0000-00000000000' || n)::uuid, 'placed', now() - interval '2 minutes'
from public.table_sessions s, generate_series(3, 5) as n
where s.table_id = '2d000000-0000-0000-0000-000000000001' and s.status = 'open';
set local role service_role;
select throws_ok(
  $$ select public.place_order('aaaaaaaaaaaaaaaaaaaaaaaaaaaa3001', '9a000000-0000-0000-0000-000000000003',
     '[{"itemId":"2e000000-0000-0000-0000-000000000002","nameEn":"Mango Lassi","nameBn":"","unitPrice":12000,"qty":1,"note":"","options":[]}]') $$,
  'P0001', 'rate_limited',
  'a tab cannot place more than 5 orders in 10 minutes');
reset role;
delete from public.orders where request_id::text like '9b000000-%';

-- Re-checks inside the transaction (table A2 has no tab yet)
set local role service_role;
select throws_ok(
  $$ select public.place_order('aaaaaaaaaaaaaaaaaaaaaaaaaaaa3002', '9a000000-0000-0000-0000-000000000004',
     '[{"itemId":"2e000000-0000-0000-0000-000000000003","nameEn":"Fish Curry","nameBn":"","unitPrice":18000,"qty":1,"note":"","options":[]}]') $$,
  'P0001', 'item_unavailable',
  'a dish marked unavailable is refused');
select throws_ok(
  $$ select public.place_order('aaaaaaaaaaaaaaaaaaaaaaaaaaaa3002', '9a000000-0000-0000-0000-000000000004',
     '[{"itemId":"2e000000-0000-0000-0000-000000000004","nameEn":"Beta Burger","nameBn":"","unitPrice":1,"qty":1,"note":"","options":[]}]') $$,
  'P0001', 'item_unavailable',
  'another restaurant''s dish is refused');
select throws_ok(
  $$ select public.place_order('aaaaaaaaaaaaaaaaaaaaaaaaaaaa3002', '9a000000-0000-0000-0000-000000000004',
     '[{"itemId":"2e000000-0000-0000-0000-000000000002","nameEn":"Mango Lassi","nameBn":"","unitPrice":17000,"qty":1,"note":"","options":[{"id":"2e200000-0000-0000-0000-000000000002","nameEn":"Large","nameBn":"","priceDelta":5000}]}]') $$,
  'P0001', 'item_unavailable',
  'an option of another dish is refused');
reset role;
select is(
  (select count(*)::int from public.table_sessions where table_id = '2d000000-0000-0000-0000-000000000002'),
  0, 'a refused order opens no tab');

update public.restaurants set ordering_paused = true where id = '2a2a2a2a-0000-0000-0000-000000000001';
set local role service_role;
select throws_ok(
  $$ select public.place_order('aaaaaaaaaaaaaaaaaaaaaaaaaaaa3002', '9a000000-0000-0000-0000-000000000005',
     '[{"itemId":"2e000000-0000-0000-0000-000000000002","nameEn":"Mango Lassi","nameBn":"","unitPrice":12000,"qty":1,"note":"","options":[]}]') $$,
  'P0001', 'ordering_paused',
  'a paused restaurant takes no orders');
select is(
  public.place_order('aaaaaaaaaaaaaaaaaaaaaaaaaaaa3001', '9a000000-0000-0000-0000-000000000001',
    '[{"itemId":"2e000000-0000-0000-0000-000000000001","nameEn":"Biryani","nameBn":"বিরিয়ানি","unitPrice":30000,"qty":2,"note":"no onions","options":[{"id":"2e200000-0000-0000-0000-000000000002","nameEn":"Large","nameBn":"বড়","priceDelta":5000}]}]'
  ) ->> 'duplicate',
  'true', 'but a retry of an order that went through still gets it');
select is(
  public.place_order('aaaaaaaaaaaaaaaaaaaaaaaaaaaa3001', '9a000000-0000-0000-0000-000000000001', '[]'::jsonb) ->> 'duplicate',
  'true', 'even when the retry''s lines no longer make an order');
select is(
  (public.place_order('aaaaaaaaaaaaaaaaaaaaaaaaaaaa3001', '9a000000-0000-0000-0000-000000000001', '[]'::jsonb) ->> 'orderId')::uuid,
  (select id from public.orders where request_id = '9a000000-0000-0000-0000-000000000001'),
  'and it is the same order');
reset role;
update public.restaurants set ordering_paused = false where id = '2a2a2a2a-0000-0000-0000-000000000001';
set local role service_role;
select throws_ok(
  $$ select public.place_order('ffffffffffffffffffffffffffffffff', '9a000000-0000-0000-0000-000000000006',
     '[{"itemId":"2e000000-0000-0000-0000-000000000002","nameEn":"Mango Lassi","nameBn":"","unitPrice":12000,"qty":1,"note":"","options":[]}]') $$,
  'P0001', 'table_inactive',
  'an unknown code takes no orders');
select throws_ok(
  $$ select public.place_order('aaaaaaaaaaaaaaaaaaaaaaaaaaaa3002', '9a000000-0000-0000-0000-000000000001',
     '[{"itemId":"2e000000-0000-0000-0000-000000000002","nameEn":"Mango Lassi","nameBn":"","unitPrice":12000,"qty":1,"note":"","options":[]}]') $$,
  'P0001', 'request_conflict',
  'a request id already used at another table is refused');
select throws_ok(
  $$ select public.place_order('aaaaaaaaaaaaaaaaaaaaaaaaaaaa3002', '9a000000-0000-0000-0000-000000000007', '[]') $$,
  '22023', 'invalid_lines',
  'an empty order is refused');
reset role;

update public.restaurants set confirm_first_order = true where id = '2a2a2a2a-0000-0000-0000-000000000001';
set local role service_role;
select is(
  public.place_order('aaaaaaaaaaaaaaaaaaaaaaaaaaaa3002', '9a000000-0000-0000-0000-000000000008',
    '[{"itemId":"2e000000-0000-0000-0000-000000000002","nameEn":"Mango Lassi","nameBn":"","unitPrice":12000,"qty":1,"note":"","options":[]}]'
  ) ->> 'status',
  'pending_confirm', 'with confirm-first-order on, a new tab''s order waits for a waiter');
reset role;

-- Anonymous customer
set local request.jwt.claims to '{"role":"anon"}';
set local role anon;
select throws_ok(
  $$ select public.place_order('aaaaaaaaaaaaaaaaaaaaaaaaaaaa3002', '9a000000-0000-0000-0000-000000000009',
     '[{"itemId":"2e000000-0000-0000-0000-000000000002","nameEn":"Mango Lassi","nameBn":"","unitPrice":1,"qty":1,"note":"","options":[]}]') $$,
  '42501', null,
  'anon cannot place orders directly');
select throws_ok(
  $$ select id from public.orders $$,
  '42501', null,
  'anon cannot read orders');
select is(
  jsonb_array_length(public.get_tab_by_qr('aaaaaaaaaaaaaaaaaaaaaaaaaaaa3001') #> '{tab,orders}'),
  2, 'the tab lists this table''s rounds');
select is(
  public.get_tab_by_qr('aaaaaaaaaaaaaaaaaaaaaaaaaaaa3001') #>> '{tab,orders,0,items,0,options,0,nameEn}',
  'Large', 'with their line snapshots');
select is(
  public.get_tab_by_qr('aaaaaaaaaaaaaaaaaaaaaaaaaaaa3001') #>> '{tab,orders,0,total}',
  '60000', 'and amounts in poisha');
select ok(
  public.get_tab_by_qr('aaaaaaaaaaaaaaaaaaaaaaaaaaaa3001') ->> 'now' is not null,
  'the server''s clock is included for countdowns');
select is(
  public.get_tab_by_qr('aaaaaaaaaaaaaaaaaaaaaaaaaaaa3002') #>> '{tab,orders,0,status}',
  'pending_confirm', 'each table sees only its own tab');
select is(
  public.get_tab_by_qr('bbbbbbbbbbbbbbbbbbbbbbbbbbbb3001') -> 'tab',
  'null'::jsonb, 'a table without an open tab has no tab');
select ok(
  public.get_tab_by_qr('ffffffffffffffffffffffffffffffff') is null,
  'an unknown code gets nothing');
reset role;

-- Kim, kitchen at Alpha
set local role authenticated;
set local request.jwt.claims to '{"sub":"20000000-0000-0000-0000-0000000000a2","role":"authenticated"}';
select is((select count(*)::int from public.orders), 3, 'kitchen staff read their restaurant''s orders');
select throws_ok(
  $$ update public.orders set status = 'served' $$,
  '42501', null,
  'orders cannot be updated directly');
select throws_ok(
  $$ select public.accept_order((select id from public.orders where request_id = '9a000000-0000-0000-0000-000000000002'), 181) $$,
  '22023', 'invalid_eta',
  'the ETA must be 1–180 minutes');
select lives_ok(
  $$ select public.accept_order((select id from public.orders where request_id = '9a000000-0000-0000-0000-000000000001'), 15) $$,
  'the kitchen accepts an order with an ETA');
select lives_ok(
  $$ select public.accept_order((select id from public.orders where request_id = '9a000000-0000-0000-0000-000000000002')) $$,
  'or with the restaurant''s default ETA');
select is(
  (select string_agg(status::text || ':' || eta_minutes, ',' order by round_no) from public.orders
   where request_id in ('9a000000-0000-0000-0000-000000000001', '9a000000-0000-0000-0000-000000000002')),
  'accepted:15,accepted:20', 'accepted orders carry their ETA');
select throws_ok(
  $$ select public.accept_order((select id from public.orders where request_id = '9a000000-0000-0000-0000-000000000001'), 15) $$,
  'P0001', 'wrong_status',
  'an order is accepted only once');
select throws_ok(
  $$ select public.accept_order((select id from public.orders where request_id = '9a000000-0000-0000-0000-000000000008'), 15) $$,
  'P0001', 'wrong_status',
  'the kitchen cannot accept an order that waits for a waiter');
select throws_ok(
  $$ select public.confirm_order((select id from public.orders where request_id = '9a000000-0000-0000-0000-000000000008')) $$,
  '42501', 'not_allowed',
  'the kitchen cannot confirm new tables');
select throws_ok(
  $$ select public.reject_order((select id from public.orders where request_id = '9a000000-0000-0000-0000-000000000002'), 'Late') $$,
  'P0001', 'wrong_status',
  'an accepted order can no longer be rejected');
select lives_ok(
  $$ select public.mark_order_ready((select id from public.orders where request_id = '9a000000-0000-0000-0000-000000000001')) $$,
  'the kitchen marks an order ready');
select throws_ok(
  $$ select public.mark_order_ready((select id from public.orders where request_id = '9a000000-0000-0000-0000-000000000001')) $$,
  'P0001', 'wrong_status',
  'only accepted orders become ready');
reset role; -- close_session is internal since 20261203000120: run it as the owner, with the caller's claims
select throws_ok(
  $$ select public.close_session((select id from public.table_sessions where table_id = '2d000000-0000-0000-0000-000000000001' and status = 'open')) $$,
  '42501', 'not_allowed',
  'the kitchen cannot close tabs');
set local role authenticated;
select lives_ok(
  $$ select public.set_dish_available('2e000000-0000-0000-0000-000000000003', true) $$,
  'the kitchen marks a dish back in stock');
reset role;
select is(
  (select available from public.menu_items where id = '2e000000-0000-0000-0000-000000000003'),
  true, 'the dish is available again');

-- A second order of the same waiting tab
insert into public.orders (restaurant_id, session_id, round_no, request_id, status)
select o.restaurant_id, o.session_id, 2, '9c000000-0000-0000-0000-000000000001', 'pending_confirm'
from public.orders o where o.request_id = '9a000000-0000-0000-0000-000000000008';

-- Will, waiter at Alpha
set local role authenticated;
set local request.jwt.claims to '{"sub":"20000000-0000-0000-0000-0000000000a3","role":"authenticated"}';
select lives_ok(
  $$ select public.confirm_order((select id from public.orders where request_id = '9a000000-0000-0000-0000-000000000008')) $$,
  'a waiter confirms a new table''s first order');
reset role;
select is(
  (select o.status::text || ':' || (s.confirmed_at is not null)
   from public.orders o join public.table_sessions s on s.id = o.session_id
   where o.request_id = '9a000000-0000-0000-0000-000000000008'),
  'placed:true', 'the order goes to the kitchen and the tab is trusted from now on');
select is(
  (select status::text from public.orders where request_id = '9c000000-0000-0000-0000-000000000001'),
  'placed', 'and the tab''s other waiting order is released with it');
select is(
  (select count(*)::int from public.orders where session_id = (select session_id from public.orders where request_id = '9c000000-0000-0000-0000-000000000001') and status = 'pending_confirm'),
  0, 'so nothing is left waiting on that tab');
update public.orders set status = 'rejected', rejected_at = now(), reject_reason = 'test' where request_id = '9c000000-0000-0000-0000-000000000001';
set local role authenticated;
select throws_ok(
  $$ select public.accept_order((select id from public.orders where request_id = '9a000000-0000-0000-0000-000000000008'), 20) $$,
  '42501', 'not_allowed',
  'waiters do not accept orders');
select throws_ok(
  $$ select public.reject_order((select id from public.orders where request_id = '9a000000-0000-0000-0000-000000000008'), 'No') $$,
  '42501', 'not_allowed',
  'waiters do not reject orders the kitchen owns');
select throws_ok(
  $$ select public.set_dish_available('2e000000-0000-0000-0000-000000000003', false) $$,
  '42501', 'not_allowed',
  'waiters do not change availability');
reset role; -- close_session is internal since 20261203000120: run it as the owner, with the caller's claims
select throws_ok(
  $$ select public.close_session((select id from public.table_sessions where table_id = '2d000000-0000-0000-0000-000000000001' and status = 'open')) $$,
  'P0001', 'tab_has_active_orders',
  'a tab with unfinished orders stays open');
set local role authenticated;
select lives_ok(
  $$ select public.mark_order_served((select id from public.orders where request_id = '9a000000-0000-0000-0000-000000000001')) $$,
  'a waiter serves a ready order');
select throws_ok(
  $$ select public.mark_order_served((select id from public.orders where request_id = '9a000000-0000-0000-0000-000000000002')) $$,
  'P0001', 'wrong_status',
  'only ready orders are served');

-- Kim again
set local request.jwt.claims to '{"sub":"20000000-0000-0000-0000-0000000000a2","role":"authenticated"}';
select throws_ok(
  $$ select public.reject_order((select id from public.orders where request_id = '9a000000-0000-0000-0000-000000000008'), '   ') $$,
  '22023', 'invalid_reason',
  'a rejection needs a reason');
select lives_ok(
  $$ select public.reject_order((select id from public.orders where request_id = '9a000000-0000-0000-0000-000000000008'), '  Out of mangoes  ') $$,
  'the kitchen rejects a placed order with a reason');
select lives_ok(
  $$ select public.mark_order_ready((select id from public.orders where request_id = '9a000000-0000-0000-0000-000000000002')) $$,
  'the kitchen finishes round 2');
reset role;
select is(
  (select status::text || ':' || reject_reason from public.orders where request_id = '9a000000-0000-0000-0000-000000000008'),
  'rejected:Out of mangoes', 'the reason is trimmed and kept');

-- Will closes the tabs
set local role authenticated;
set local request.jwt.claims to '{"sub":"20000000-0000-0000-0000-0000000000a3","role":"authenticated"}';
select lives_ok(
  $$ select public.mark_order_served((select id from public.orders where request_id = '9a000000-0000-0000-0000-000000000002')) $$,
  'round 2 is served');
reset role; -- close_session is internal since 20261203000120: run it as the owner, with the caller's claims
select lives_ok(
  $$ select public.close_session((select id from public.table_sessions where table_id = '2d000000-0000-0000-0000-000000000001' and status = 'open')) $$,
  'a waiter marks the tab paid and closes it');
set local role authenticated;
reset role;
select is(
  (select status::text || ':' || paid || ':' || (closed_at is not null) || ':' || closed_by
   from public.table_sessions where table_id = '2d000000-0000-0000-0000-000000000001'),
  'closed:true:true:2c000000-0000-0000-0000-0000000000a3', 'closing records paid, when and by whom');
set local role authenticated;
reset role; -- close_session is internal since 20261203000120: run it as the owner, with the caller's claims
select throws_ok(
  $$ select public.close_session((select id from public.table_sessions where table_id = '2d000000-0000-0000-0000-000000000001')) $$,
  'P0001', 'tab_not_open',
  'a closed tab cannot be closed again');
set local role authenticated;
select lives_ok(
  $$ select public.close_session_unpaid((select id from public.table_sessions where table_id = '2d000000-0000-0000-0000-000000000002' and status = 'open')) $$,
  'a tab whose only order was rejected is closed without payment');
reset role;

-- The next scan starts a new tab
set local request.jwt.claims to '{"role":"service_role"}';
set local role service_role;
select is(
  public.place_order('aaaaaaaaaaaaaaaaaaaaaaaaaaaa3001', '9a000000-0000-0000-0000-000000000010',
    '[{"itemId":"2e000000-0000-0000-0000-000000000002","nameEn":"Mango Lassi","nameBn":"","unitPrice":12000,"qty":1,"note":"","options":[]}]'
  ) ->> 'status',
  'pending_confirm', 'the next order at that table opens a new tab, which needs confirming again');
reset role;
select is(
  (select count(*)::int from public.table_sessions where table_id = '2d000000-0000-0000-0000-000000000001'),
  2, 'the table now has its closed tab and a new open one');
select is(
  (select round_no from public.orders where request_id = '9a000000-0000-0000-0000-000000000010'),
  1, 'and the new tab starts again at round 1');

-- Other restaurants cannot touch any of it (ids are passed in, not looked up through RLS)
do $$
begin
  perform set_config('test.tab', (select id::text from public.table_sessions
    where table_id = '2d000000-0000-0000-0000-000000000001' and status = 'open'), true);
  perform set_config('test.order', (select id::text from public.orders
    where request_id = '9a000000-0000-0000-0000-000000000010'), true);
end
$$;
set local role authenticated;
set local request.jwt.claims to '{"sub":"20000000-0000-0000-0000-0000000000b1","role":"authenticated"}';
select is((select count(*)::int from public.orders), 0, 'another restaurant''s manager sees none of these orders');
select is(public.get_open_tabs('2a2a2a2a-0000-0000-0000-000000000001'), '[]'::jsonb, 'nor their open tabs');
select throws_ok(
  $$ select public.accept_order(current_setting('test.order')::uuid, 20) $$,
  '42501', 'not_allowed',
  'nor accept their orders');
select throws_ok(
  $$ select public.confirm_order(current_setting('test.order')::uuid) $$,
  '42501', 'not_allowed',
  'nor confirm them');
reset role; -- close_session is internal since 20261203000120: run it as the owner, with the caller's claims
select throws_ok(
  $$ select public.close_session(current_setting('test.tab')::uuid) $$,
  '42501', 'not_allowed',
  'nor close their tabs');
set local role authenticated;
select throws_ok(
  $$ select public.set_dish_available('2e000000-0000-0000-0000-000000000002', false) $$,
  '42501', 'not_allowed',
  'nor change their menu availability');

-- Ann, manager of Alpha
set local request.jwt.claims to '{"sub":"20000000-0000-0000-0000-0000000000a1","role":"authenticated"}';
select is(jsonb_array_length(public.get_open_tabs('2a2a2a2a-0000-0000-0000-000000000001')), 1, 'a manager sees the open tabs');
select is(
  public.get_open_tabs('2a2a2a2a-0000-0000-0000-000000000001') #>> '{0,tableLabel}',
  'A1', 'labelled by table');
select lives_ok(
  $$ select public.confirm_order(current_setting('test.order')::uuid) $$,
  'managers can confirm');
select lives_ok(
  $$ select public.accept_order(current_setting('test.order')::uuid, 10) $$,
  'and accept');
select throws_ok(
  $$ select public.accept_order('00000000-0000-0000-0000-000000000000', 10) $$,
  'P0002', 'order_not_found',
  'an unknown order is reported as such');
reset role;

select * from finish();
rollback;
