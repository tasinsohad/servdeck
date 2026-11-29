begin;
create extension if not exists pgtap with schema extensions;
select plan(8);

-- The manager's overview counts what was billed: VAT, service charge and discounts change revenue today,
-- the average ticket and each closed tab's total. A walk-out (closed unpaid) still counts nothing.

-- Fixtures (run as postgres, which bypasses RLS)
insert into auth.users (id, email) values
  ('ab100000-0000-0000-0000-0000000000a1', 'ovb-mira@example.com');
insert into public.restaurants (id, name, slug) values
  ('ab200000-0000-0000-0000-000000000001', 'Ovb Alpha', 'ovb-alpha-test');
update public.restaurants
set vat_enabled = true, vat_rate_bp = 500, vat_inclusive = false, service_enabled = false, service_rate_bp = 0
where id = 'ab200000-0000-0000-0000-000000000001';
insert into public.staff (id, restaurant_id, user_id, name, role, phone, is_owner, active, on_shift) values
  ('ab300000-0000-0000-0000-0000000000a1', 'ab200000-0000-0000-0000-000000000001',
   'ab100000-0000-0000-0000-0000000000a1', 'Ovb Mira', 'manager', null, true, true, false);
insert into public.tables (id, restaurant_id, label, qr_code) values
  ('ab400000-0000-0000-0000-000000000001', 'ab200000-0000-0000-0000-000000000001', 'P1', 'abababababababababababababab0001'),
  ('ab400000-0000-0000-0000-000000000002', 'ab200000-0000-0000-0000-000000000001', 'P2', 'abababababababababababababab0002');
-- P1: paid below through a bill. P2: a walk-out, closed below without payment.
insert into public.table_sessions (id, restaurant_id, table_id) values
  ('ab500000-0000-0000-0000-000000000001', 'ab200000-0000-0000-0000-000000000001', 'ab400000-0000-0000-0000-000000000001'),
  ('ab500000-0000-0000-0000-000000000002', 'ab200000-0000-0000-0000-000000000001', 'ab400000-0000-0000-0000-000000000002');
insert into public.orders (id, restaurant_id, session_id, round_no, request_id, status, total, placed_at,
                           accepted_at, eta_minutes, ready_at, served_at) values
  ('ab600000-0000-0000-0000-000000000001', 'ab200000-0000-0000-0000-000000000001', 'ab500000-0000-0000-0000-000000000001', 1,
   'ab900000-0000-0000-0000-000000000001', 'served', 30000, now(), now(), 10, now(), now()),
  ('ab600000-0000-0000-0000-000000000002', 'ab200000-0000-0000-0000-000000000001', 'ab500000-0000-0000-0000-000000000001', 2,
   'ab900000-0000-0000-0000-000000000002', 'served', 10000, now(), now(), 10, now(), now()),
  ('ab600000-0000-0000-0000-000000000003', 'ab200000-0000-0000-0000-000000000001', 'ab500000-0000-0000-0000-000000000002', 1,
   'ab900000-0000-0000-0000-000000000003', 'served', 8000, now(), now(), 10, now(), now());
insert into public.order_items (restaurant_id, order_id, name_snapshot_en, unit_price_snapshot, qty) values
  ('ab200000-0000-0000-0000-000000000001', 'ab600000-0000-0000-0000-000000000001', 'Kacchi', 15000, 2),
  ('ab200000-0000-0000-0000-000000000001', 'ab600000-0000-0000-0000-000000000002', 'Lassi', 5000, 2),
  ('ab200000-0000-0000-0000-000000000001', 'ab600000-0000-0000-0000-000000000003', 'Tea', 8000, 1);

set local role authenticated;
set local request.jwt.claims to '{"sub":"ab100000-0000-0000-0000-0000000000a1","role":"authenticated"}';

-- P1: 40000 of orders, 10 % off → 36000, 5 % VAT on top → 1800: the bill is 37800.
select is(
  (select p ->> 'total' from public.set_bill_discount('ab500000-0000-0000-0000-000000000001', 'percent', 1000, 'Regular guest') p),
  '37800', 'the bill preview is 40000 less 10 % plus 5 % VAT on top');
select is(
  (select p ->> 'total' from public.pay_bill('ab500000-0000-0000-0000-000000000001', 'ab800000-0000-0000-0000-000000000001',
     '[{"method": "cash", "amount": 37800}]') p),
  '37800', 'P1 is paid at the bill total');
select lives_ok(
  $$ select public.close_session_walkout('ab500000-0000-0000-0000-000000000002', 'Left without paying') $$,
  'P2 is closed as a walk-out');

do $$
begin
  perform set_config('test.ov', public.get_today_overview('ab200000-0000-0000-0000-000000000001')::text, true);
end
$$;
select is(current_setting('test.ov')::jsonb ->> 'revenueToday', '37800',
  'revenue today is the bill total (not the 40000 order sum), and the walk-out adds nothing');
select is(current_setting('test.ov')::jsonb ->> 'avgTicketToday', '37800', 'the average ticket uses the bill total');
select is(current_setting('test.ov')::jsonb ->> 'unpaidTabsToday', '1', 'the walk-out counts as closed without payment');
select is(
  (select t ->> 'total' || ':' || (t ->> 'billNo') from jsonb_array_elements(current_setting('test.ov')::jsonb -> 'closedTabs') t
   where t ->> 'tableLabel' = 'P1'),
  '37800:1', 'the paid tab shows the bill total and its bill number');
select is(
  (select t ->> 'total' || ':' || coalesce(t ->> 'billNo', 'none') from jsonb_array_elements(current_setting('test.ov')::jsonb -> 'closedTabs') t
   where t ->> 'tableLabel' = 'P2'),
  '8000:none', 'the walk-out shows its order sum and no bill number');

select * from finish();
rollback;
