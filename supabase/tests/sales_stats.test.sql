begin;
create extension if not exists pgtap with schema extensions;
select plan(16);

create function pg_temp.err_of(p_sql text) returns text
language plpgsql as $$
declare
  v_state text;
  v_message text;
begin
  execute p_sql;
  return 'ok';
exception when others then
  get stacked diagnostics v_state = returned_sqlstate, v_message = message_text;
  return v_state || ':' || v_message;
end
$$;

-- One restaurant (S) with: today a bill of ৳ 1,039.50 (discount 100, service 90, VAT 49.50; cash 500 + bKash 539.50),
-- yesterday a bill of ৳ 200, 40 days ago a bill of ৳ 50; today 2 orders (3 items) and 1 rejected order (5 items);
-- today a tab closed without payment and a help call received after 90 seconds. Q has no orders at all.
create temp table t (k text primary key, ts timestamptz);
insert into t values
  ('today', (public.dhaka_today()::timestamp at time zone 'Asia/Dhaka') + interval '10 hours'),
  ('yesterday', ((public.dhaka_today() - 1)::timestamp at time zone 'Asia/Dhaka') + interval '20 hours'),
  ('old', ((public.dhaka_today() - 40)::timestamp at time zone 'Asia/Dhaka') + interval '12 hours');

insert into auth.users (id, email) values ('f9000000-0000-0000-0000-0000000000a1', 'p8sales-mona@example.com');
insert into public.restaurants (id, name, slug) values
  ('f9f9f9f9-0000-0000-0000-000000000001', 'P8 Sales Shop', 'p8sales-shop-test'),
  ('f9f9f9f9-0000-0000-0000-000000000002', 'P8 Sales Quiet', 'p8sales-quiet-test');
insert into public.staff (restaurant_id, user_id, name, role, phone, is_owner) values
  ('f9f9f9f9-0000-0000-0000-000000000001', 'f9000000-0000-0000-0000-0000000000a1', 'Sales Mona', 'manager', null, true);
insert into public.tables (id, restaurant_id, label, qr_code) values
  ('f9400000-0000-0000-0000-000000000001', 'f9f9f9f9-0000-0000-0000-000000000001', 'S1', 'f9f9f9f9f9f9f9f9f9f9f9f9f9f90001');
insert into public.menu_categories (id, restaurant_id, name_en) values
  ('f9500000-0000-0000-0000-000000000001', 'f9f9f9f9-0000-0000-0000-000000000001', 'Mains');
insert into public.menu_items (id, restaurant_id, category_id, name_en, price) values
  ('f9600000-0000-0000-0000-000000000001', 'f9f9f9f9-0000-0000-0000-000000000001', 'f9500000-0000-0000-0000-000000000001', 'Biryani', 25000);
insert into public.table_sessions (id, restaurant_id, table_id, status, opened_at, closed_at, paid) values
  ('f9700000-0000-0000-0000-000000000001', 'f9f9f9f9-0000-0000-0000-000000000001', 'f9400000-0000-0000-0000-000000000001', 'closed', (select ts from t where k = 'today'), (select ts from t where k = 'today'), true),
  ('f9700000-0000-0000-0000-000000000002', 'f9f9f9f9-0000-0000-0000-000000000001', 'f9400000-0000-0000-0000-000000000001', 'closed', (select ts from t where k = 'yesterday'), (select ts from t where k = 'yesterday'), true),
  ('f9700000-0000-0000-0000-000000000003', 'f9f9f9f9-0000-0000-0000-000000000001', 'f9400000-0000-0000-0000-000000000001', 'closed', (select ts from t where k = 'old'), (select ts from t where k = 'old'), true),
  ('f9700000-0000-0000-0000-000000000004', 'f9f9f9f9-0000-0000-0000-000000000001', 'f9400000-0000-0000-0000-000000000001', 'closed', (select ts from t where k = 'today'), (select ts from t where k = 'today'), false),
  ('f9700000-0000-0000-0000-000000000005', 'f9f9f9f9-0000-0000-0000-000000000001', 'f9400000-0000-0000-0000-000000000001', 'open', (select ts from t where k = 'today'), null, false);
insert into public.orders (id, restaurant_id, session_id, round_no, request_id, status, reject_reason, order_no, placed_at) values
  ('f9800000-0000-0000-0000-000000000001', 'f9f9f9f9-0000-0000-0000-000000000001', 'f9700000-0000-0000-0000-000000000001', 1, 'f9810000-0000-0000-0000-000000000001', 'served', null, 900001, (select ts from t where k = 'today')),
  ('f9800000-0000-0000-0000-000000000002', 'f9f9f9f9-0000-0000-0000-000000000001', 'f9700000-0000-0000-0000-000000000001', 2, 'f9810000-0000-0000-0000-000000000002', 'served', null, 900002, (select ts from t where k = 'today')),
  ('f9800000-0000-0000-0000-000000000003', 'f9f9f9f9-0000-0000-0000-000000000001', 'f9700000-0000-0000-0000-000000000001', 3, 'f9810000-0000-0000-0000-000000000003', 'rejected', 'Out of rice', 900003, (select ts from t where k = 'today'));
insert into public.order_items (restaurant_id, order_id, item_id, name_snapshot_en, unit_price_snapshot, qty) values
  ('f9f9f9f9-0000-0000-0000-000000000001', 'f9800000-0000-0000-0000-000000000001', 'f9600000-0000-0000-0000-000000000001', 'Biryani', 25000, 2),
  ('f9f9f9f9-0000-0000-0000-000000000001', 'f9800000-0000-0000-0000-000000000002', 'f9600000-0000-0000-0000-000000000001', 'Biryani', 25000, 1),
  ('f9f9f9f9-0000-0000-0000-000000000001', 'f9800000-0000-0000-0000-000000000003', 'f9600000-0000-0000-0000-000000000001', 'Biryani', 25000, 5);
insert into public.bills (id, restaurant_id, session_id, request_id, bill_no, subtotal, discount_amount, service_amount, vat_amount, total, paid_at) values
  ('f9900000-0000-0000-0000-000000000001', 'f9f9f9f9-0000-0000-0000-000000000001', 'f9700000-0000-0000-0000-000000000001', 'f9910000-0000-0000-0000-000000000001', 1, 100000, 10000, 9000, 4950, 103950, (select ts from t where k = 'today')),
  ('f9900000-0000-0000-0000-000000000002', 'f9f9f9f9-0000-0000-0000-000000000001', 'f9700000-0000-0000-0000-000000000002', 'f9910000-0000-0000-0000-000000000002', 2, 20000, 0, 0, 0, 20000, (select ts from t where k = 'yesterday')),
  ('f9900000-0000-0000-0000-000000000003', 'f9f9f9f9-0000-0000-0000-000000000001', 'f9700000-0000-0000-0000-000000000003', 'f9910000-0000-0000-0000-000000000003', 3, 5000, 0, 0, 0, 5000, (select ts from t where k = 'old'));
insert into public.bill_payments (bill_id, restaurant_id, method, amount, position) values
  ('f9900000-0000-0000-0000-000000000001', 'f9f9f9f9-0000-0000-0000-000000000001', 'cash', 50000, 0),
  ('f9900000-0000-0000-0000-000000000001', 'f9f9f9f9-0000-0000-0000-000000000001', 'bkash', 53950, 1),
  ('f9900000-0000-0000-0000-000000000002', 'f9f9f9f9-0000-0000-0000-000000000001', 'cash', 20000, 0);
insert into public.help_calls (restaurant_id, session_id, table_id, type, status, created_at, claimed_at) values
  ('f9f9f9f9-0000-0000-0000-000000000001', 'f9700000-0000-0000-0000-000000000005', 'f9400000-0000-0000-0000-000000000001', 'waiter', 'claimed',
   (select ts from t where k = 'today'), (select ts from t where k = 'today') + interval '90 seconds');

-- sales_summary: today
select is(
  (select concat_ws(':', s->>'revenue', s->>'bills', s->>'averageBill', s->>'orders', s->>'itemsSold', s->>'discounts',
     s->>'serviceCharge', s->>'vat', s->>'unpaidClosed')
   from (select public.sales_summary('f9f9f9f9-0000-0000-0000-000000000001', public.dhaka_today(), public.dhaka_today()) as s) x),
  '103950:1:103950:2:3:10000:9000:4950:1',
  'today: revenue, bills, average, orders and items (rejected left out), discount, service, VAT, closed without payment');
select is(
  public.sales_summary('f9f9f9f9-0000-0000-0000-000000000001', public.dhaka_today(), public.dhaka_today())->'byMethod',
  '[{"amount": 53950, "method": "bkash", "payments": 1}, {"amount": 50000, "method": "cash", "payments": 1}]'::jsonb,
  'split by payment method');
select is(
  public.sales_summary('f9f9f9f9-0000-0000-0000-000000000001', public.dhaka_today(), public.dhaka_today())->'byKind',
  '{"table": {"bills": 1, "revenue": 103950}, "takeaway": {"bills": 0, "revenue": 0}}'::jsonb,
  'split by table and takeaway');
select is(
  (select (s->>'revenue') || ':' || (s->>'bills') || ':' || (s->>'averageBill')
   from (select public.sales_summary('f9f9f9f9-0000-0000-0000-000000000001', public.dhaka_today() - 1, public.dhaka_today()) as s) x),
  '123950:2:61975', 'two days: the average rounds to the poisha');
select is(
  public.sales_summary('f9f9f9f9-0000-0000-0000-000000000002', public.dhaka_today() - 30, public.dhaka_today())->>'revenue',
  '0', 'a restaurant with nothing sold has zeros');

-- daily and monthly
select is(
  public.sales_daily('f9f9f9f9-0000-0000-0000-000000000001', public.dhaka_today() - 2, public.dhaka_today()),
  jsonb_build_array(
    jsonb_build_object('day', public.dhaka_today() - 2, 'revenue', 0, 'bills', 0, 'orders', 0),
    jsonb_build_object('day', public.dhaka_today() - 1, 'revenue', 20000, 'bills', 1, 'orders', 0),
    jsonb_build_object('day', public.dhaka_today(), 'revenue', 103950, 'bills', 1, 'orders', 2)),
  'every day of the range, empty days as zeros');
select is(
  (select jsonb_array_length(m) || ':' || (m->11->>'month') || ':' || (select sum((e->>'revenue')::bigint) from jsonb_array_elements(m) e)
   from (select public.sales_monthly('f9f9f9f9-0000-0000-0000-000000000001', public.dhaka_today(), 12) as m) x),
  '12:' || to_char(public.dhaka_today(), 'YYYY-MM') || ':128950', 'twelve months, the last one this month, every bill counted once');

-- use of the app
select is(
  (select concat_ws(':', u->>'daysActive', u->>'helpCalls', u->>'avgReceiveSeconds', u->>'aiImports', u->>'activeStaff')
   from (select public.app_use_summary('f9f9f9f9-0000-0000-0000-000000000001', public.dhaka_today() - 1, public.dhaka_today()) as u) x),
  '2:1:90:0:1', 'days with an order or a bill, help calls and the average time to receive them, AI imports, staff');

-- admin wrappers
select is(pg_temp.err_of($$ select public.admin_restaurant_stats('f9f9f9f9-0000-0000-0000-000000000001', public.dhaka_today() - 366, public.dhaka_today()) $$),
  '22023:invalid_range', 'at most 366 days');
select is(pg_temp.err_of($$ select public.admin_restaurant_stats('f9f9f9f9-0000-0000-0000-000000000001', public.dhaka_today(), public.dhaka_today() - 1) $$),
  '22023:invalid_range', 'the end is on or after the start');
select is(
  (select (s->'sales'->>'revenue') || ':' || jsonb_array_length(s->'daily') || ':' || jsonb_array_length(s->'monthly') || ':' || (s->'use'->>'helpCalls')
   from (select public.admin_restaurant_stats('f9f9f9f9-0000-0000-0000-000000000001', public.dhaka_today() - 365, public.dhaka_today()) as s) x),
  '128950:366:12:1', 'the stats RPC: sales, every day, 12 months and use, for a 366-day range');
select ok(public.admin_restaurant_stats('f9f9f9f9-0000-0000-0000-0000000000ff', public.dhaka_today(), public.dhaka_today()) is null,
  'an unknown restaurant has no stats');
select is(
  (select (r->>'revenue') || ':' || (r->>'orders') || ':' || (r->>'activeDays') || ':' || (r->>'quiet')
   from jsonb_array_elements(public.admin_compare_restaurants(public.dhaka_today() - 6, public.dhaka_today())) r
   where r->>'id' = 'f9f9f9f9-0000-0000-0000-000000000001')
  || '|' ||
  (select r->>'quiet' from jsonb_array_elements(public.admin_compare_restaurants(public.dhaka_today() - 6, public.dhaka_today())) r
   where r->>'id' = 'f9f9f9f9-0000-0000-0000-000000000002'),
  '123950:2:2:false|true', 'compare: one row per restaurant, quiet when no orders in 7 days');
select is(public.admin_restaurant_detail('f9f9f9f9-0000-0000-0000-000000000001')->'today'->>'revenue', '103950',
  'the restaurant detail''s paid today is the bill total');
select ok((public.admin_overview()->'today'->>'bills')::int >= 1 and (public.admin_overview()->'today'->>'gmv')::bigint >= 103950,
  'the overview''s paid today comes from bills');
select ok(
  not has_function_privilege('authenticated', 'public.sales_summary(uuid, date, date)', 'execute')
    and not has_function_privilege('service_role', 'public.sales_summary(uuid, date, date)', 'execute')
    and has_function_privilege('service_role', 'public.admin_restaurant_stats(uuid, date, date)', 'execute')
    and not has_function_privilege('authenticated', 'public.admin_compare_restaurants(date, date)', 'execute'),
  'sales functions are internal; their admin wrappers are for the server only');

select * from finish();
rollback;
