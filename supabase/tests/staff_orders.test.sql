begin;
create extension if not exists pgtap with schema extensions;
select plan(33);

-- Runs a statement and returns 'sqlstate:message:detail' (or 'ok'), so one assertion can check an error's detail.
create function pg_temp.err_of(p_sql text) returns text
language plpgsql as $$
declare
  v_state text;
  v_message text;
  v_detail text;
begin
  execute p_sql;
  return 'ok';
exception when others then
  get stacked diagnostics v_state = returned_sqlstate, v_message = message_text, v_detail = pg_exception_detail;
  return v_state || ':' || v_message || ':' || coalesce(v_detail, '');
end
$$;

-- Fixtures (run as postgres, which bypasses RLS)
insert into auth.users (id, email) values
  ('f3000000-0000-0000-0000-0000000000a1', 'l3so-mira@example.com'),
  ('f3000000-0000-0000-0000-0000000000a2', 'l3so-wasim@example.com'),
  ('f3000000-0000-0000-0000-0000000000a3', 'l3so-kabir@example.com'),
  ('f3000000-0000-0000-0000-0000000000b1', 'l3so-bari@example.com');
insert into public.restaurants (id, name, slug) values
  ('f3f3f3f3-0000-0000-0000-000000000001', 'L3 Orders Alpha', 'l3so-alpha-test'),
  ('f3f3f3f3-0000-0000-0000-000000000002', 'L3 Orders Beta', 'l3so-beta-test');
update public.restaurants set max_tables = 30, max_staff = 15, max_dishes = 50
where id in ('f3f3f3f3-0000-0000-0000-000000000001', 'f3f3f3f3-0000-0000-0000-000000000002');
insert into public.staff (id, restaurant_id, user_id, name, role, phone, is_owner) values
  ('f3100000-0000-0000-0000-0000000000a1', 'f3f3f3f3-0000-0000-0000-000000000001', 'f3000000-0000-0000-0000-0000000000a1', 'Orders Mira', 'manager', null, true),
  ('f3100000-0000-0000-0000-0000000000a2', 'f3f3f3f3-0000-0000-0000-000000000001', 'f3000000-0000-0000-0000-0000000000a2', 'Orders Wasim', 'waiter', '+8801977130002', false),
  ('f3100000-0000-0000-0000-0000000000a3', 'f3f3f3f3-0000-0000-0000-000000000001', 'f3000000-0000-0000-0000-0000000000a3', 'Orders Kabir', 'kitchen', '+8801977130003', false),
  ('f3100000-0000-0000-0000-0000000000b1', 'f3f3f3f3-0000-0000-0000-000000000002', 'f3000000-0000-0000-0000-0000000000b1', 'Orders Bari', 'manager', null, true);
insert into public.tables (id, restaurant_id, label, qr_code, active) values
  ('f3400000-0000-0000-0000-000000000001', 'f3f3f3f3-0000-0000-0000-000000000001', 'A1', 'f3f3f3f3f3f3f3f3f3f3f3f3f3f30001', true),
  ('f3400000-0000-0000-0000-000000000002', 'f3f3f3f3-0000-0000-0000-000000000001', 'A2', 'f3f3f3f3f3f3f3f3f3f3f3f3f3f30002', false),
  ('f3400000-0000-0000-0000-000000000003', 'f3f3f3f3-0000-0000-0000-000000000002', 'B1', 'f3f3f3f3f3f3f3f3f3f3f3f3f3f30003', true);
insert into public.menu_categories (id, restaurant_id, name_en) values
  ('f3700000-0000-0000-0000-000000000001', 'f3f3f3f3-0000-0000-0000-000000000001', 'Mains'),
  ('f3700000-0000-0000-0000-000000000002', 'f3f3f3f3-0000-0000-0000-000000000002', 'Mains');
-- I1 Kacchi ৳ 350, I2 Lassi sold out, I3 Burger ৳ 200 with Size (1 of Regular/Large +৳ 50) and Extras (0–2 of
-- Cheese +৳ 30, Egg +৳ 20, Bacon +৳ 40); I4 is Beta's.
insert into public.menu_items (id, restaurant_id, category_id, name_en, name_bn, price, available) values
  ('f3710000-0000-0000-0000-000000000001', 'f3f3f3f3-0000-0000-0000-000000000001', 'f3700000-0000-0000-0000-000000000001', 'Kacchi', 'কাচ্চি', 35000, true),
  ('f3710000-0000-0000-0000-000000000002', 'f3f3f3f3-0000-0000-0000-000000000001', 'f3700000-0000-0000-0000-000000000001', 'Lassi', '', 12000, false),
  ('f3710000-0000-0000-0000-000000000003', 'f3f3f3f3-0000-0000-0000-000000000001', 'f3700000-0000-0000-0000-000000000001', 'Burger', 'বার্গার', 20000, true),
  ('f3710000-0000-0000-0000-000000000004', 'f3f3f3f3-0000-0000-0000-000000000002', 'f3700000-0000-0000-0000-000000000002', 'Beta Tea', '', 3000, true);
insert into public.option_groups (id, restaurant_id, item_id, name_en, min_select, max_select, sort) values
  ('f3720000-0000-0000-0000-000000000001', 'f3f3f3f3-0000-0000-0000-000000000001', 'f3710000-0000-0000-0000-000000000003', 'Size', 1, 1, 0),
  ('f3720000-0000-0000-0000-000000000002', 'f3f3f3f3-0000-0000-0000-000000000001', 'f3710000-0000-0000-0000-000000000003', 'Extras', 0, 2, 1);
insert into public.options (id, restaurant_id, group_id, name_en, price_delta, sort) values
  ('f3730000-0000-0000-0000-000000000001', 'f3f3f3f3-0000-0000-0000-000000000001', 'f3720000-0000-0000-0000-000000000001', 'Regular', 0, 0),
  ('f3730000-0000-0000-0000-000000000002', 'f3f3f3f3-0000-0000-0000-000000000001', 'f3720000-0000-0000-0000-000000000001', 'Large', 5000, 1),
  ('f3730000-0000-0000-0000-000000000003', 'f3f3f3f3-0000-0000-0000-000000000001', 'f3720000-0000-0000-0000-000000000002', 'Cheese', 3000, 0),
  ('f3730000-0000-0000-0000-000000000004', 'f3f3f3f3-0000-0000-0000-000000000001', 'f3720000-0000-0000-0000-000000000002', 'Egg', 2000, 1),
  ('f3730000-0000-0000-0000-000000000005', 'f3f3f3f3-0000-0000-0000-000000000001', 'f3720000-0000-0000-0000-000000000002', 'Bacon', 4000, 2);

-- 1. Who may call what
select ok(
  has_function_privilege('authenticated', 'public.place_staff_order(uuid, uuid, jsonb, uuid, uuid, text, text, text)', 'execute')
    and not has_function_privilege('anon', 'public.place_staff_order(uuid, uuid, jsonb, uuid, uuid, text, text, text)', 'execute')
    and not has_function_privilege('authenticated', 'public.priced_order_lines(uuid, jsonb)', 'execute')
    and not has_function_privilege('authenticated', 'public.insert_order_lines(uuid, uuid, jsonb)', 'execute')
    and not has_function_privilege('authenticated', 'public.menu_categories_json(uuid)', 'execute')
    and not has_function_privilege('authenticated', 'public.place_takeaway_order(text, uuid, uuid, text, text, jsonb)', 'execute')
    and not has_function_privilege('anon', 'public.place_takeaway_order(text, uuid, uuid, text, text, jsonb)', 'execute')
    and has_function_privilege('service_role', 'public.place_takeaway_order(text, uuid, uuid, text, text, jsonb)', 'execute'),
  'staff place orders with their own session; pricing helpers are internal; counter orders go through the server');

-- 2. Kitchen staff cannot take orders
set local role authenticated;
set local request.jwt.claims to '{"sub":"f3000000-0000-0000-0000-0000000000a3","role":"authenticated"}';
select throws_ok(
  $$select public.place_staff_order('f3f3f3f3-0000-0000-0000-000000000001', 'f3900000-0000-0000-0000-000000000001',
    '[{"itemId":"f3710000-0000-0000-0000-000000000001","optionIds":[],"qty":1,"note":""}]',
    p_table_id => 'f3400000-0000-0000-0000-000000000001')$$,
  '42501', 'not_allowed', 'kitchen staff cannot take orders');

-- 3. A waiter takes an order for an empty table. A price sent by the caller is ignored.
set local request.jwt.claims to '{"sub":"f3000000-0000-0000-0000-0000000000a2","role":"authenticated"}';
select lives_ok(
  $$select public.place_staff_order('f3f3f3f3-0000-0000-0000-000000000001', 'f3900000-0000-0000-0000-000000000002',
    '[{"itemId":"f3710000-0000-0000-0000-000000000003","optionIds":["f3730000-0000-0000-0000-000000000003","f3730000-0000-0000-0000-000000000002"],"qty":2,"note":"  no onion  ","unitPrice":1}]',
    p_table_id => 'f3400000-0000-0000-0000-000000000001')$$,
  'a waiter takes an order for a table with no open tab');
reset role;
select is(
  (select total from public.orders where request_id = 'f3900000-0000-0000-0000-000000000002'),
  56000::bigint, 'prices come from the menu: (৳ 200 + ৳ 50 + ৳ 30) × 2');
select is(
  (select i.unit_price_snapshot || ':' || (select string_agg(x ->> 'nameEn', ',' order by ord)
     from jsonb_array_elements(i.options_snapshot) with ordinality e(x, ord)) || ':' || i.note || ':' || i.name_snapshot_bn
   from public.order_items i join public.orders o on o.id = i.order_id
   where o.request_id = 'f3900000-0000-0000-0000-000000000002'),
  '28000:Large,Cheese:no onion:বার্গার', 'names, options (menu order) and the trimmed note are snapshots from the menu');
select is(
  (select status::text || ':' || placed_by from public.orders where request_id = 'f3900000-0000-0000-0000-000000000002'),
  'placed:f3100000-0000-0000-0000-0000000000a2', 'a staff order goes straight to the kitchen and records who placed it');
select ok(
  (select s.kind = 'table' and s.table_id = 'f3400000-0000-0000-0000-000000000001' and s.confirmed_at is not null
   from public.table_sessions s join public.orders o on o.session_id = s.id
   where o.request_id = 'f3900000-0000-0000-0000-000000000002'),
  'it opened the table''s tab, already confirmed');

-- 4. Idempotency
set local role authenticated;
select is(
  public.place_staff_order('f3f3f3f3-0000-0000-0000-000000000001', 'f3900000-0000-0000-0000-000000000002',
    '[{"itemId":"f3710000-0000-0000-0000-000000000001","optionIds":[],"qty":1,"note":""}]',
    p_table_id => 'f3400000-0000-0000-0000-000000000001') ->> 'duplicate',
  'true', 'a repeated tap returns the order already placed');
set local request.jwt.claims to '{"sub":"f3000000-0000-0000-0000-0000000000a1","role":"authenticated"}';
select throws_ok(
  $$select public.place_staff_order('f3f3f3f3-0000-0000-0000-000000000001', 'f3900000-0000-0000-0000-000000000002',
    '[{"itemId":"f3710000-0000-0000-0000-000000000001","optionIds":[],"qty":1,"note":""}]',
    p_table_id => 'f3400000-0000-0000-0000-000000000001')$$,
  'P0001', 'request_conflict', 'another staff member cannot reuse a request id');
reset role;
select is((select count(*) from public.orders where request_id = 'f3900000-0000-0000-0000-000000000002'), 1::bigint,
  'one order for one request id');

-- 5. A guest who scans the table later joins the same tab (and goes straight to the kitchen: staff confirmed it)
update public.restaurants set confirm_first_order = true where id = 'f3f3f3f3-0000-0000-0000-000000000001';
update public.orders set placed_at = now() - interval '1 minute' where request_id = 'f3900000-0000-0000-0000-000000000002';
select public.place_order('f3f3f3f3f3f3f3f3f3f3f3f3f3f30001', 'f3900000-0000-0000-0000-000000000005',
  '[{"itemId":"f3710000-0000-0000-0000-000000000001","nameEn":"Kacchi","nameBn":"কাচ্চি","unitPrice":35000,"qty":1,"note":"","options":[]}]');
select ok(
  (select g.session_id = s.session_id and g.status = 'placed'
   from public.orders g, public.orders s
   where g.request_id = 'f3900000-0000-0000-0000-000000000005' and s.request_id = 'f3900000-0000-0000-0000-000000000002'),
  'the guest''s order joins the waiter''s tab: one tab, one bill');
update public.restaurants set confirm_first_order = false where id = 'f3f3f3f3-0000-0000-0000-000000000001';

-- 6. Refusals, as the guest menu refuses (details checked as postgres with the waiter's claims)
set local request.jwt.claims to '{"sub":"f3000000-0000-0000-0000-0000000000a2","role":"authenticated"}';
set local role authenticated;
select throws_ok(
  $$select public.place_staff_order('f3f3f3f3-0000-0000-0000-000000000001', 'f3900000-0000-0000-0000-000000000006',
    '[{"itemId":"f3710000-0000-0000-0000-000000000002","optionIds":[],"qty":1,"note":""}]',
    p_table_id => 'f3400000-0000-0000-0000-000000000001')$$,
  'P0001', 'item_unavailable', 'a sold-out dish is refused');
reset role;
select is(pg_temp.err_of($$select public.place_staff_order('f3f3f3f3-0000-0000-0000-000000000001', 'f3900000-0000-0000-0000-000000000006',
    '[{"itemId":"f3710000-0000-0000-0000-000000000002","optionIds":[],"qty":1,"note":""}]',
    p_table_id => 'f3400000-0000-0000-0000-000000000001')$$),
  'P0001:item_unavailable:f3710000-0000-0000-0000-000000000002', 'the refusal names the sold-out dish');
select is(pg_temp.err_of($$select public.place_staff_order('f3f3f3f3-0000-0000-0000-000000000001', 'f3900000-0000-0000-0000-000000000007',
    '[{"itemId":"f3710000-0000-0000-0000-000000000003","optionIds":[],"qty":1,"note":""}]',
    p_table_id => 'f3400000-0000-0000-0000-000000000001')$$),
  'P0001:item_options_changed:f3710000-0000-0000-0000-000000000003', 'a required size missing is refused');
select is(pg_temp.err_of($$select public.place_staff_order('f3f3f3f3-0000-0000-0000-000000000001', 'f3900000-0000-0000-0000-000000000008',
    '[{"itemId":"f3710000-0000-0000-0000-000000000001","optionIds":["f3730000-0000-0000-0000-000000000001"],"qty":1,"note":""}]',
    p_table_id => 'f3400000-0000-0000-0000-000000000001')$$),
  'P0001:item_options_changed:f3710000-0000-0000-0000-000000000001', 'another dish''s option is refused');
select is(pg_temp.err_of($$select public.place_staff_order('f3f3f3f3-0000-0000-0000-000000000001', 'f3900000-0000-0000-0000-000000000009',
    '[{"itemId":"f3710000-0000-0000-0000-000000000003","optionIds":["f3730000-0000-0000-0000-000000000001","f3730000-0000-0000-0000-000000000003","f3730000-0000-0000-0000-000000000004","f3730000-0000-0000-0000-000000000005"],"qty":1,"note":""}]',
    p_table_id => 'f3400000-0000-0000-0000-000000000001')$$),
  'P0001:item_options_changed:f3710000-0000-0000-0000-000000000003', 'more extras than the group allows are refused');
select is(left(pg_temp.err_of($$select public.place_staff_order('f3f3f3f3-0000-0000-0000-000000000001', 'f3900000-0000-0000-0000-000000000010',
    '[{"itemId":"f3710000-0000-0000-0000-000000000001","optionIds":[],"qty":21,"note":""}]',
    p_table_id => 'f3400000-0000-0000-0000-000000000001')$$), 19),
  '22023:invalid_lines', 'more than 20 of a line is refused');
select is(left(pg_temp.err_of($$select public.place_staff_order('f3f3f3f3-0000-0000-0000-000000000001', 'f3900000-0000-0000-0000-000000000011',
    '[]', p_table_id => 'f3400000-0000-0000-0000-000000000001')$$), 19),
  '22023:invalid_lines', 'an empty order is refused');
update public.restaurants set ordering_paused = true where id = 'f3f3f3f3-0000-0000-0000-000000000001';
select is(pg_temp.err_of($$select public.place_staff_order('f3f3f3f3-0000-0000-0000-000000000001', 'f3900000-0000-0000-0000-000000000012',
    '[{"itemId":"f3710000-0000-0000-0000-000000000001","optionIds":[],"qty":1,"note":""}]',
    p_table_id => 'f3400000-0000-0000-0000-000000000001')$$),
  'P0001:ordering_paused:', 'paused ordering refuses staff orders too');
update public.restaurants set ordering_paused = false where id = 'f3f3f3f3-0000-0000-0000-000000000001';
select is(pg_temp.err_of($$select public.place_staff_order('f3f3f3f3-0000-0000-0000-000000000001', 'f3900000-0000-0000-0000-000000000013',
    '[{"itemId":"f3710000-0000-0000-0000-000000000001","optionIds":[],"qty":1,"note":""}]',
    p_table_id => 'f3400000-0000-0000-0000-000000000002')$$),
  'P0001:table_inactive:', 'a disabled table takes no orders');
select is(pg_temp.err_of($$select public.place_staff_order('f3f3f3f3-0000-0000-0000-000000000001', 'f3900000-0000-0000-0000-000000000014',
    '[{"itemId":"f3710000-0000-0000-0000-000000000001","optionIds":[],"qty":1,"note":""}]',
    p_table_id => 'f3400000-0000-0000-0000-000000000003')$$),
  'P0001:table_inactive:', 'another restaurant''s table is refused');
set local request.jwt.claims to '{"sub":"f3000000-0000-0000-0000-0000000000b1","role":"authenticated"}';
select is(pg_temp.err_of($$select public.place_staff_order('f3f3f3f3-0000-0000-0000-000000000001', 'f3900000-0000-0000-0000-000000000015',
    '[{"itemId":"f3710000-0000-0000-0000-000000000001","optionIds":[],"qty":1,"note":""}]',
    p_table_id => 'f3400000-0000-0000-0000-000000000001')$$),
  '42501:not_allowed:', 'another restaurant''s manager is refused');
set local request.jwt.claims to '{"sub":"f3000000-0000-0000-0000-0000000000a2","role":"authenticated"}';
select is(pg_temp.err_of($$select public.place_staff_order('f3f3f3f3-0000-0000-0000-000000000001', 'f3900000-0000-0000-0000-000000000016',
    '[{"itemId":"f3710000-0000-0000-0000-000000000001","optionIds":[],"qty":1,"note":""}]',
    p_table_id => 'f3400000-0000-0000-0000-000000000001', p_customer_name => 'Rahim')$$),
  '22023:invalid_target:', 'exactly one target');
select is(pg_temp.err_of($$select public.place_staff_order('f3f3f3f3-0000-0000-0000-000000000001', 'f3900000-0000-0000-0000-000000000017',
    '[{"itemId":"f3710000-0000-0000-0000-000000000001","optionIds":[],"qty":1,"note":""}]',
    p_customer_name => repeat('x', 61))$$),
  'P0001:invalid_customer:', 'a customer name over 60 characters is refused');

-- 7. Takeaway by staff: a parcel numbered for today, with the customer and a pickup time (Dhaka clock)
set local role authenticated;
select lives_ok(
  $$select public.place_staff_order('f3f3f3f3-0000-0000-0000-000000000001', 'f3900000-0000-0000-0000-000000000020',
    '[{"itemId":"f3710000-0000-0000-0000-000000000001","optionIds":[],"qty":1,"note":""}]',
    p_customer_name => ' Rahim ', p_customer_phone => '01712 345678', p_pickup_time => '18:30')$$,
  'a waiter opens a takeaway with its first order');
reset role;
select is(
  (select s.kind || ':' || s.parcel_no || ':' || s.customer_name || ':' || s.customer_phone || ':'
          || to_char(s.pickup_at at time zone 'Asia/Dhaka', 'HH24:MI') || ':' || (s.table_id is null)
   from public.table_sessions s join public.orders o on o.session_id = s.id
   where o.request_id = 'f3900000-0000-0000-0000-000000000020'),
  'takeaway:1:Rahim:01712 345678:18:30:true', 'parcel #1 has no table, the customer and the pickup time');
set local role authenticated;
select lives_ok(
  $$select public.place_staff_order('f3f3f3f3-0000-0000-0000-000000000001', 'f3900000-0000-0000-0000-000000000021',
    '[{"itemId":"f3710000-0000-0000-0000-000000000001","optionIds":[],"qty":1,"note":""}]',
    p_customer_name => 'Karim')$$,
  'a second takeaway');
reset role;
select is((select parcel_no from public.table_sessions where customer_name = 'Karim'
           and restaurant_id = 'f3f3f3f3-0000-0000-0000-000000000001'), 2, 'the next parcel is #2');

-- 8. The staff menu and the open tabs
set local role authenticated;
select is(
  (select jsonb_array_length(m -> 'categories') || ':' || (m -> 'table')::text || ':' || (m -> 'restaurant' ->> 'orderingPaused')
   from (select public.get_staff_menu('f3f3f3f3-0000-0000-0000-000000000001') m) x),
  '1:null:false', 'waiters read the whole menu, with no table');
set local request.jwt.claims to '{"sub":"f3000000-0000-0000-0000-0000000000a3","role":"authenticated"}';
select throws_ok($$select public.get_staff_menu('f3f3f3f3-0000-0000-0000-000000000001')$$, '42501', 'not_allowed',
  'kitchen staff do not take orders, so they get no picker menu');
set local request.jwt.claims to '{"sub":"f3000000-0000-0000-0000-0000000000a2","role":"authenticated"}';
select is(
  (select (t ->> 'kind') || ':' || (t ->> 'tableLabel') || ':' || (t -> 'parcel' ->> 'customerName') || ':'
          || (t -> 'parcel' ->> 'fromCounter') || ':' || (t -> 'orders' -> 0 ->> 'placedByName')
   from jsonb_array_elements(public.get_open_tabs('f3f3f3f3-0000-0000-0000-000000000001')) t
   where t ->> 'kind' = 'takeaway' and (t -> 'parcel' ->> 'no')::int = 1),
  'takeaway:P1:Rahim:false:Orders Wasim', 'open tabs carry the parcel and who placed each round');

-- 9. Another round on an open tab (the parcel)
select lives_ok(
  $$select public.place_staff_order('f3f3f3f3-0000-0000-0000-000000000001', 'f3900000-0000-0000-0000-000000000022',
    '[{"itemId":"f3710000-0000-0000-0000-000000000001","optionIds":[],"qty":1,"note":""}]',
    p_session_id => (select o.session_id from public.orders o where o.request_id = 'f3900000-0000-0000-0000-000000000020'))$$,
  'Take order adds a round to an open parcel');
reset role;
select is((select round_no from public.orders where request_id = 'f3900000-0000-0000-0000-000000000022'), 2,
  'it is round 2 of the parcel');

select * from finish();
rollback;
