begin;
create extension if not exists pgtap with schema extensions;
select plan(14);

-- Fixtures (run as postgres, which bypasses RLS). Prefix 0n… ids are unique to this file.
insert into auth.users (id, email) values
  ('0a000000-0000-0000-0000-0000000000a1', 'ordno-mia@example.com');

insert into public.restaurants (id, name, slug) values
  ('0a7a7a7a-0000-0000-0000-000000000001', 'OrdNo Alpha', 'ordno-alpha-test'),
  ('0b7b7b7b-0000-0000-0000-000000000002', 'OrdNo Beta', 'ordno-beta-test');

insert into public.staff (id, restaurant_id, user_id, name, role, phone, is_owner, active) values
  ('0c000000-0000-0000-0000-0000000000a1', '0a7a7a7a-0000-0000-0000-000000000001', '0a000000-0000-0000-0000-0000000000a1', 'OrdNo Mia', 'manager', null, true, true);

insert into public.tables (id, restaurant_id, label, qr_code) values
  ('0d000000-0000-0000-0000-000000000001', '0a7a7a7a-0000-0000-0000-000000000001', 'A1', 'aaaaaaaaaaaaaaaaaaaaaaaaaaaa9001'),
  ('0d000000-0000-0000-0000-000000000002', '0a7a7a7a-0000-0000-0000-000000000001', 'A2', 'aaaaaaaaaaaaaaaaaaaaaaaaaaaa9002'),
  ('0d000000-0000-0000-0000-000000000003', '0b7b7b7b-0000-0000-0000-000000000002', 'B1', 'aaaaaaaaaaaaaaaaaaaaaaaaaaaa9003');

insert into public.menu_categories (id, restaurant_id, name_en) values
  ('0f000000-0000-0000-0000-000000000001', '0a7a7a7a-0000-0000-0000-000000000001', 'Drinks'),
  ('0f000000-0000-0000-0000-000000000002', '0b7b7b7b-0000-0000-0000-000000000002', 'Drinks');
insert into public.menu_items (id, restaurant_id, category_id, name_en, price) values
  ('0e000000-0000-0000-0000-000000000001', '0a7a7a7a-0000-0000-0000-000000000001', '0f000000-0000-0000-0000-000000000001', 'Mango Lassi', 12000),
  ('0e000000-0000-0000-0000-000000000002', '0b7b7b7b-0000-0000-0000-000000000002', '0f000000-0000-0000-0000-000000000002', 'Mango Lassi', 12000);

-- Place orders as the service role, as placeOrder does.
set local request.jwt.claims to '{"role":"service_role"}';
set local role service_role;
select is(
  (public.place_order('aaaaaaaaaaaaaaaaaaaaaaaaaaaa9001', '0a000000-0000-0000-0000-000000000001',
    '[{"itemId":"0e000000-0000-0000-0000-000000000001","nameEn":"Mango Lassi","nameBn":"","unitPrice":12000,"qty":1,"note":"","options":[]}]') ->> 'orderNo')::int,
  1, 'the first order of a restaurant is number 1');
select is(
  (public.place_order('aaaaaaaaaaaaaaaaaaaaaaaaaaaa9002', '0a000000-0000-0000-0000-000000000002',
    '[{"itemId":"0e000000-0000-0000-0000-000000000001","nameEn":"Mango Lassi","nameBn":"","unitPrice":12000,"qty":1,"note":"","options":[]}]') ->> 'orderNo')::int,
  2, 'the next order, at another table, is number 2');
select is(
  (public.place_order('aaaaaaaaaaaaaaaaaaaaaaaaaaaa9003', '0b000000-0000-0000-0000-000000000001',
    '[{"itemId":"0e000000-0000-0000-0000-000000000002","nameEn":"Mango Lassi","nameBn":"","unitPrice":12000,"qty":1,"note":"","options":[]}]') ->> 'orderNo')::int,
  1, 'another restaurant starts again at 1');

-- A retry of the first request returns that order and its number, and takes no new number.
select is(
  (public.place_order('aaaaaaaaaaaaaaaaaaaaaaaaaaaa9001', '0a000000-0000-0000-0000-000000000001',
    '[{"itemId":"0e000000-0000-0000-0000-000000000001","nameEn":"Mango Lassi","nameBn":"","unitPrice":12000,"qty":1,"note":"","options":[]}]') ->> 'orderNo')::int,
  1, 'a duplicate request_id returns the same number');
select is(
  (public.place_order('aaaaaaaaaaaaaaaaaaaaaaaaaaaa9001', '0a000000-0000-0000-0000-000000000001',
    '[{"itemId":"0e000000-0000-0000-0000-000000000001","nameEn":"Mango Lassi","nameBn":"","unitPrice":12000,"qty":1,"note":"","options":[]}]') ->> 'duplicate')::boolean,
  true, 'and says it is a duplicate');
reset role;
select is(
  (select last_no::int from public.order_counters where restaurant_id = '0a7a7a7a-0000-0000-0000-000000000001'),
  2, 'the retry did not advance the counter');
select is(
  (select last_no::int from public.order_counters where restaurant_id = '0b7b7b7b-0000-0000-0000-000000000002'),
  1, 'each restaurant has its own counter');
select is(
  (select count(distinct order_no)::int from public.orders where restaurant_id = '0a7a7a7a-0000-0000-0000-000000000001'),
  2, 'two orders, two numbers');

select ok(
  exists (select 1 from pg_constraint where conname = 'orders_restaurant_order_no_key'
          and conrelid = 'public.orders'::regclass and contype = 'u'),
  'order numbers are unique within a restaurant');
select col_not_null('public', 'orders', 'order_no', 'every order has a number');

select ok(
  not has_table_privilege('anon', 'public.order_counters', 'select')
    and not has_table_privilege('authenticated', 'public.order_counters', 'select')
    and not has_table_privilege('authenticated', 'public.order_counters', 'insert')
    and not has_table_privilege('authenticated', 'public.order_counters', 'update'),
  'anon and authenticated cannot touch order_counters');

-- The JSON the screens read carries the number.
select is(
  (public.get_tab_by_qr('aaaaaaaaaaaaaaaaaaaaaaaaaaaa9001') -> 'tab' -> 'orders' -> 0 ->> 'orderNo')::int,
  1, 'get_tab_by_qr includes orderNo');
set local role authenticated;
set local request.jwt.claims to '{"sub":"0a000000-0000-0000-0000-0000000000a1","role":"authenticated"}';
select is(
  (select (o ->> 'orderNo')::int
   from jsonb_array_elements(public.get_open_tabs('0a7a7a7a-0000-0000-0000-000000000001')) t,
        jsonb_array_elements(t -> 'orders') o
   order by (o ->> 'orderNo')::int limit 1),
  1, 'get_open_tabs includes orderNo');
reset role;
select is(
  (public.order_push_context((select id from public.orders where order_no = 2 and restaurant_id = '0a7a7a7a-0000-0000-0000-000000000001')) ->> 'orderNo')::int,
  2, 'the push context carries the number');

select * from finish();
rollback;
