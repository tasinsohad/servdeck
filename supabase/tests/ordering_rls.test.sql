begin;
create extension if not exists pgtap with schema extensions;
select plan(27);

-- Fixtures (run as postgres, which bypasses RLS)
insert into auth.users (id, email) values
  ('30000000-0000-0000-0000-0000000000a1', 'ordrls-kim@example.com'),
  ('30000000-0000-0000-0000-0000000000b1', 'ordrls-bob@example.com');

insert into public.restaurants (id, name, slug) values
  ('3a3a3a3a-0000-0000-0000-000000000001', 'Rls Alpha', 'ordrls-alpha-test'),
  ('3b3b3b3b-0000-0000-0000-000000000002', 'Rls Beta', 'ordrls-beta-test');

insert into public.staff (restaurant_id, user_id, name, role, phone, is_owner) values
  ('3a3a3a3a-0000-0000-0000-000000000001', '30000000-0000-0000-0000-0000000000a1', 'Rls Kim', 'kitchen', '+8801799930001', false),
  ('3b3b3b3b-0000-0000-0000-000000000002', '30000000-0000-0000-0000-0000000000b1', 'Rls Bob', 'manager', null, true);

insert into public.tables (id, restaurant_id, label, qr_code) values
  ('3d000000-0000-0000-0000-000000000001', '3a3a3a3a-0000-0000-0000-000000000001', 'A1', 'aaaaaaaaaaaaaaaaaaaaaaaaaaaa4001'),
  ('3d000000-0000-0000-0000-000000000002', '3b3b3b3b-0000-0000-0000-000000000002', 'B1', 'bbbbbbbbbbbbbbbbbbbbbbbbbbbb4001');

insert into public.menu_categories (id, restaurant_id, name_en) values
  ('3f000000-0000-0000-0000-000000000001', '3a3a3a3a-0000-0000-0000-000000000001', 'Mains');
insert into public.menu_items (id, restaurant_id, category_id, name_en, price) values
  ('3e000000-0000-0000-0000-000000000001', '3a3a3a3a-0000-0000-0000-000000000001', '3f000000-0000-0000-0000-000000000001', 'Biryani', 25000);

insert into public.table_sessions (id, restaurant_id, table_id) values
  ('3c000000-0000-0000-0000-000000000001', '3a3a3a3a-0000-0000-0000-000000000001', '3d000000-0000-0000-0000-000000000001');
insert into public.orders (id, restaurant_id, session_id, round_no, request_id, status, total) values
  ('3c100000-0000-0000-0000-000000000001', '3a3a3a3a-0000-0000-0000-000000000001', '3c000000-0000-0000-0000-000000000001',
   1, '9c000000-0000-0000-0000-000000000001', 'placed', 60000);
insert into public.order_items (restaurant_id, order_id, item_id, name_snapshot_en, unit_price_snapshot, qty) values
  ('3a3a3a3a-0000-0000-0000-000000000001', '3c100000-0000-0000-0000-000000000001', '3e000000-0000-0000-0000-000000000001', 'Biryani', 30000, 2);

-- Privileges: orders arrive through place_order() and change through staff RPCs only
select ok(
  not has_table_privilege('anon', 'public.table_sessions', 'select')
    and not has_table_privilege('anon', 'public.orders', 'select')
    and not has_table_privilege('anon', 'public.order_items', 'select'),
  'anon has no access to tabs, orders or order lines');
select ok(
  not has_table_privilege('authenticated', 'public.table_sessions', 'insert, update, delete')
    and not has_table_privilege('authenticated', 'public.orders', 'insert, update, delete')
    and not has_table_privilege('authenticated', 'public.order_items', 'insert, update, delete'),
  'signed-in users cannot write tabs, orders or order lines directly');
select ok(
  has_table_privilege('authenticated', 'public.table_sessions', 'select')
    and has_table_privilege('authenticated', 'public.orders', 'select')
    and has_table_privilege('authenticated', 'public.order_items', 'select'),
  'staff read them through RLS');

-- Realtime
select ok(
  exists (select 1 from pg_publication_tables
          where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = 'orders'),
  'orders are published to Realtime');
select ok(
  exists (select 1 from pg_publication_tables
          where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = 'table_sessions'),
  'tabs are published to Realtime');

-- Plan 2 carry-over: RLS on option rows filters by restaurant_id
select ok(
  exists (select 1 from pg_indexes where schemaname = 'public' and indexname = 'option_groups_restaurant_idx')
    and exists (select 1 from pg_indexes where schemaname = 'public' and indexname = 'options_restaurant_idx'),
  'option groups and options are indexed by restaurant');

-- Constraints
select throws_ok(
  $$ insert into public.table_sessions (restaurant_id, table_id)
     values ('3a3a3a3a-0000-0000-0000-000000000001', '3d000000-0000-0000-0000-000000000001') $$,
  '23505', null,
  'a table has at most one open tab');
select throws_ok(
  $$ insert into public.table_sessions (restaurant_id, table_id, status)
     values ('3a3a3a3a-0000-0000-0000-000000000001', '3d000000-0000-0000-0000-000000000001', 'closed') $$,
  '23514', null,
  'a closed tab records when it closed');
select throws_ok(
  $$ insert into public.table_sessions (restaurant_id, table_id)
     values ('3a3a3a3a-0000-0000-0000-000000000001', '3d000000-0000-0000-0000-000000000002') $$,
  '23503', null,
  'a tab belongs to a table of the same restaurant');
select throws_ok(
  $$ update public.orders set reject_reason = 'No' where id = '3c100000-0000-0000-0000-000000000001' $$,
  '23514', null,
  'only rejected orders carry a reject reason');
select throws_ok(
  $$ insert into public.order_items (restaurant_id, order_id, name_snapshot_en, unit_price_snapshot, qty)
     values ('3a3a3a3a-0000-0000-0000-000000000001', '3c100000-0000-0000-0000-000000000001', 'Too many', 100, 21) $$,
  '23514', null,
  'a line has at most 20 of a dish');
select throws_ok(
  $$ insert into public.order_items (restaurant_id, order_id, name_snapshot_en, unit_price_snapshot, qty, note)
     values ('3a3a3a3a-0000-0000-0000-000000000001', '3c100000-0000-0000-0000-000000000001', 'Biryani', 100, 1, repeat('é', 141)) $$,
  '23514', null,
  'notes are limited to 140 characters');
select lives_ok(
  $$ insert into public.order_items (restaurant_id, order_id, item_id, name_snapshot_en, unit_price_snapshot, qty, note)
     values ('3a3a3a3a-0000-0000-0000-000000000001', '3c100000-0000-0000-0000-000000000001',
             '3e000000-0000-0000-0000-000000000001', 'Biryani', 100, 1, repeat('😀', 140)) $$,
  'note length is counted in code points, like cleanNote()');
select lives_ok(
  $$ insert into public.order_items (restaurant_id, order_id, item_id, name_snapshot_en, unit_price_snapshot, qty)
     values ('3a3a3a3a-0000-0000-0000-000000000001', '3c100000-0000-0000-0000-000000000001',
             '3e000000-0000-0000-0000-000000000001', 'Biryani', 150000000, 20) $$,
  'line amounts beyond int4 are stored');
select is(
  (select line_total from public.order_items where unit_price_snapshot = 150000000),
  3000000000::bigint, 'line totals are bigint poisha');
select is(
  (select line_total from public.order_items where unit_price_snapshot = 30000),
  60000::bigint, 'the line total is unit price × quantity');

-- Kim, kitchen at Alpha
set local role authenticated;
set local request.jwt.claims to '{"sub":"30000000-0000-0000-0000-0000000000a1","role":"authenticated"}';
select is((select count(*)::int from public.orders), 1, 'kitchen staff read their restaurant''s orders');
select is((select count(*)::int from public.order_items), 3, 'and their order lines');
select is((select count(*)::int from public.table_sessions), 1, 'and their tabs');
select throws_ok(
  $$ insert into public.orders (restaurant_id, session_id, round_no, request_id, status)
     values ('3a3a3a3a-0000-0000-0000-000000000001', '3c000000-0000-0000-0000-000000000001', 2,
             '9c000000-0000-0000-0000-000000000002', 'placed') $$,
  '42501', null,
  'staff cannot insert orders directly');
select throws_ok(
  $$ update public.table_sessions set paid = true $$,
  '42501', null,
  'staff cannot mark a tab paid directly');
select throws_ok(
  $$ delete from public.order_items $$,
  '42501', null,
  'staff cannot delete order lines');

-- Bob, manager of Beta
set local request.jwt.claims to '{"sub":"30000000-0000-0000-0000-0000000000b1","role":"authenticated"}';
select is((select count(*)::int from public.orders), 0, 'another restaurant sees none of these orders');
select is((select count(*)::int from public.table_sessions), 0, 'nor these tabs');

-- Anonymous customer
set local request.jwt.claims to '{"role":"anon"}';
set local role anon;
select throws_ok(
  $$ select id from public.table_sessions $$,
  '42501', null,
  'anon cannot read tabs directly');
reset role;

-- Deleting a dish keeps its order lines (roadmap: on delete set null, never NO ACTION)
select lives_ok(
  $$ delete from public.menu_items where id = '3e000000-0000-0000-0000-000000000001' $$,
  'a dish that was ordered can still be deleted');
select is(
  (select count(*)::int from public.order_items where item_id is null and name_snapshot_en = 'Biryani'),
  3, 'its order lines keep their snapshot');

select * from finish();
rollback;
