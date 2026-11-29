begin;
create extension if not exists pgtap with schema extensions;
select plan(70);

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
  ('e2000000-0000-0000-0000-0000000000a1', 'l2bill-mira@example.com'),
  ('e2000000-0000-0000-0000-0000000000a2', 'l2bill-wasim@example.com'),
  ('e2000000-0000-0000-0000-0000000000a3', 'l2bill-kabir@example.com'),
  ('e2000000-0000-0000-0000-0000000000b1', 'l2bill-bari@example.com'),
  ('e2000000-0000-0000-0000-0000000000b2', 'l2bill-bushra@example.com'),
  ('e2000000-0000-0000-0000-0000000000c1', 'l2bill-olive@example.com');
insert into public.platform_admins (user_id, role) values ('e2000000-0000-0000-0000-0000000000c1', 'owner');
insert into public.restaurants (id, name, slug) values
  ('e2e2e2e2-0000-0000-0000-000000000001', 'L2 Bill Alpha', 'l2bill-alpha-test'),
  ('e2e2e2e2-0000-0000-0000-000000000002', 'L2 Bill Beta', 'l2bill-beta-test');
update public.restaurants set max_tables = 30, max_staff = 15, storage_mb = 100
where id in ('e2e2e2e2-0000-0000-0000-000000000001', 'e2e2e2e2-0000-0000-0000-000000000002');
insert into public.staff (id, restaurant_id, user_id, name, role, phone, is_owner) values
  ('e2100000-0000-0000-0000-0000000000a1', 'e2e2e2e2-0000-0000-0000-000000000001', 'e2000000-0000-0000-0000-0000000000a1', 'Bill Mira', 'manager', null, true),
  ('e2100000-0000-0000-0000-0000000000a2', 'e2e2e2e2-0000-0000-0000-000000000001', 'e2000000-0000-0000-0000-0000000000a2', 'Bill Wasim', 'waiter', '+8801977120002', false),
  ('e2100000-0000-0000-0000-0000000000a3', 'e2e2e2e2-0000-0000-0000-000000000001', 'e2000000-0000-0000-0000-0000000000a3', 'Bill Kabir', 'kitchen', '+8801977120003', false),
  ('e2100000-0000-0000-0000-0000000000b1', 'e2e2e2e2-0000-0000-0000-000000000002', 'e2000000-0000-0000-0000-0000000000b1', 'Bill Bari', 'manager', null, true),
  ('e2100000-0000-0000-0000-0000000000b2', 'e2e2e2e2-0000-0000-0000-000000000002', 'e2000000-0000-0000-0000-0000000000b2', 'Bill Bushra', 'waiter', '+8801977120005', false);
insert into public.tables (id, restaurant_id, label, qr_code) values
  ('e2400000-0000-0000-0000-000000000001', 'e2e2e2e2-0000-0000-0000-000000000001', 'A1', 'e2e2e2e2e2e2e2e2e2e2e2e2e2e20001'),
  ('e2400000-0000-0000-0000-000000000002', 'e2e2e2e2-0000-0000-0000-000000000001', 'A2', 'e2e2e2e2e2e2e2e2e2e2e2e2e2e20002'),
  ('e2400000-0000-0000-0000-000000000003', 'e2e2e2e2-0000-0000-0000-000000000001', 'A3', 'e2e2e2e2e2e2e2e2e2e2e2e2e2e20003'),
  ('e2400000-0000-0000-0000-000000000004', 'e2e2e2e2-0000-0000-0000-000000000001', 'A4', 'e2e2e2e2e2e2e2e2e2e2e2e2e2e20004'),
  ('e2400000-0000-0000-0000-000000000005', 'e2e2e2e2-0000-0000-0000-000000000001', 'A5', 'e2e2e2e2e2e2e2e2e2e2e2e2e2e20005'),
  ('e2400000-0000-0000-0000-000000000006', 'e2e2e2e2-0000-0000-0000-000000000001', 'A6', 'e2e2e2e2e2e2e2e2e2e2e2e2e2e20006'),
  ('e2400000-0000-0000-0000-000000000007', 'e2e2e2e2-0000-0000-0000-000000000001', 'A7', 'e2e2e2e2e2e2e2e2e2e2e2e2e2e20007'),
  ('e2400000-0000-0000-0000-000000000008', 'e2e2e2e2-0000-0000-0000-000000000002', 'B1', 'e2e2e2e2e2e2e2e2e2e2e2e2e2e20008'),
  ('e2400000-0000-0000-0000-000000000009', 'e2e2e2e2-0000-0000-0000-000000000001', 'A8', 'e2e2e2e2e2e2e2e2e2e2e2e2e2e20009'),
  ('e2400000-0000-0000-0000-000000000010', 'e2e2e2e2-0000-0000-0000-000000000001', 'A9', 'e2e2e2e2e2e2e2e2e2e2e2e2e2e20010'),
  ('e2400000-0000-0000-0000-000000000011', 'e2e2e2e2-0000-0000-0000-000000000001', 'A10', 'e2e2e2e2e2e2e2e2e2e2e2e2e2e20011'),
  ('e2400000-0000-0000-0000-000000000012', 'e2e2e2e2-0000-0000-0000-000000000002', 'B2', 'e2e2e2e2e2e2e2e2e2e2e2e2e2e20012');
-- Open tabs: S1..S4 the worked examples, S5 and S6 paid below, S7 Beta's. Table A7 has no tab.
insert into public.table_sessions (id, restaurant_id, table_id) values
  ('e2500000-0000-0000-0000-000000000001', 'e2e2e2e2-0000-0000-0000-000000000001', 'e2400000-0000-0000-0000-000000000001'),
  ('e2500000-0000-0000-0000-000000000002', 'e2e2e2e2-0000-0000-0000-000000000001', 'e2400000-0000-0000-0000-000000000002'),
  ('e2500000-0000-0000-0000-000000000003', 'e2e2e2e2-0000-0000-0000-000000000001', 'e2400000-0000-0000-0000-000000000003'),
  ('e2500000-0000-0000-0000-000000000004', 'e2e2e2e2-0000-0000-0000-000000000001', 'e2400000-0000-0000-0000-000000000004'),
  ('e2500000-0000-0000-0000-000000000005', 'e2e2e2e2-0000-0000-0000-000000000001', 'e2400000-0000-0000-0000-000000000005'),
  ('e2500000-0000-0000-0000-000000000006', 'e2e2e2e2-0000-0000-0000-000000000001', 'e2400000-0000-0000-0000-000000000006'),
  ('e2500000-0000-0000-0000-000000000007', 'e2e2e2e2-0000-0000-0000-000000000002', 'e2400000-0000-0000-0000-000000000008'),
  ('e2500000-0000-0000-0000-000000000008', 'e2e2e2e2-0000-0000-0000-000000000001', 'e2400000-0000-0000-0000-000000000009'),
  ('e2500000-0000-0000-0000-000000000010', 'e2e2e2e2-0000-0000-0000-000000000001', 'e2400000-0000-0000-0000-000000000010'),
  ('e2500000-0000-0000-0000-000000000011', 'e2e2e2e2-0000-0000-0000-000000000001', 'e2400000-0000-0000-0000-000000000011'),
  ('e2500000-0000-0000-0000-000000000009', 'e2e2e2e2-0000-0000-0000-000000000002', 'e2400000-0000-0000-0000-000000000012');
-- S8: a 100 % discount (৳ 0 bill). S10: paid bKash first, then cash. S11: one free order (৳ 0). S9: Beta, suspended later.
update public.table_sessions
set discount_kind = 'percent', discount_value = 10000, discount_reason = 'Owner''s guest',
    discount_by = 'e2100000-0000-0000-0000-0000000000a1'
where id = 'e2500000-0000-0000-0000-000000000008';
insert into public.orders (id, restaurant_id, session_id, round_no, request_id, status, total, rejected_at, reject_reason) values
  ('e2600000-0000-0000-0000-000000000011', 'e2e2e2e2-0000-0000-0000-000000000001', 'e2500000-0000-0000-0000-000000000001', 1,
   'e2900000-0000-0000-0000-000000000011', 'served', 60000, null, null),
  ('e2600000-0000-0000-0000-000000000012', 'e2e2e2e2-0000-0000-0000-000000000001', 'e2500000-0000-0000-0000-000000000001', 2,
   'e2900000-0000-0000-0000-000000000012', 'served', 40000, null, null),
  ('e2600000-0000-0000-0000-000000000013', 'e2e2e2e2-0000-0000-0000-000000000001', 'e2500000-0000-0000-0000-000000000001', 3,
   'e2900000-0000-0000-0000-000000000013', 'rejected', 99900, now(), 'Out of stock'),
  ('e2600000-0000-0000-0000-000000000021', 'e2e2e2e2-0000-0000-0000-000000000001', 'e2500000-0000-0000-0000-000000000002', 1,
   'e2900000-0000-0000-0000-000000000021', 'served', 115000, null, null),
  ('e2600000-0000-0000-0000-000000000031', 'e2e2e2e2-0000-0000-0000-000000000001', 'e2500000-0000-0000-0000-000000000003', 1,
   'e2900000-0000-0000-0000-000000000031', 'served', 333, null, null),
  ('e2600000-0000-0000-0000-000000000041', 'e2e2e2e2-0000-0000-0000-000000000001', 'e2500000-0000-0000-0000-000000000004', 1,
   'e2900000-0000-0000-0000-000000000041', 'served', 45000, null, null),
  ('e2600000-0000-0000-0000-000000000051', 'e2e2e2e2-0000-0000-0000-000000000001', 'e2500000-0000-0000-0000-000000000005', 1,
   'e2900000-0000-0000-0000-000000000051', 'served', 70000, null, null),
  ('e2600000-0000-0000-0000-000000000052', 'e2e2e2e2-0000-0000-0000-000000000001', 'e2500000-0000-0000-0000-000000000005', 2,
   'e2900000-0000-0000-0000-000000000052', 'ready', 30000, null, null),
  ('e2600000-0000-0000-0000-000000000061', 'e2e2e2e2-0000-0000-0000-000000000001', 'e2500000-0000-0000-0000-000000000006', 1,
   'e2900000-0000-0000-0000-000000000061', 'served', 20000, null, null),
  ('e2600000-0000-0000-0000-000000000071', 'e2e2e2e2-0000-0000-0000-000000000002', 'e2500000-0000-0000-0000-000000000007', 1,
   'e2900000-0000-0000-0000-000000000071', 'served', 5000, null, null),
  ('e2600000-0000-0000-0000-000000000081', 'e2e2e2e2-0000-0000-0000-000000000001', 'e2500000-0000-0000-0000-000000000008', 1,
   'e2900000-0000-0000-0000-000000000081', 'served', 30000, null, null),
  ('e2600000-0000-0000-0000-000000000091', 'e2e2e2e2-0000-0000-0000-000000000002', 'e2500000-0000-0000-0000-000000000009', 1,
   'e2900000-0000-0000-0000-000000000091', 'served', 5000, null, null),
  ('e2600000-0000-0000-0000-000000000101', 'e2e2e2e2-0000-0000-0000-000000000001', 'e2500000-0000-0000-0000-000000000010', 1,
   'e2900000-0000-0000-0000-000000000101', 'served', 10000, null, null),
  ('e2600000-0000-0000-0000-000000000111', 'e2e2e2e2-0000-0000-0000-000000000001', 'e2500000-0000-0000-0000-000000000011', 1,
   'e2900000-0000-0000-0000-000000000111', 'served', 0, null, null);
insert into public.order_items (restaurant_id, order_id, name_snapshot_en, name_snapshot_bn, unit_price_snapshot, qty,
                                options_snapshot, sort) values
  ('e2e2e2e2-0000-0000-0000-000000000001', 'e2600000-0000-0000-0000-000000000051', 'Kacchi', 'কাচ্চি', 35000, 2,
   '[{"id": "e2700000-0000-0000-0000-000000000001", "nameEn": "Full", "nameBn": "ফুল", "priceDelta": 0}]', 0),
  ('e2e2e2e2-0000-0000-0000-000000000001', 'e2600000-0000-0000-0000-000000000052', 'Borhani', 'বোরহানি', 15000, 2,
   '[]', 0);
insert into public.help_calls (restaurant_id, session_id, table_id, type) values
  ('e2e2e2e2-0000-0000-0000-000000000001', 'e2500000-0000-0000-0000-000000000005', 'e2400000-0000-0000-0000-000000000005', 'bill');

-- 1. Restaurant defaults and column grants
select is(
  (select vat_enabled::text || ':' || vat_rate_bp || ':' || vat_inclusive || ':' || service_enabled || ':' || service_rate_bp
            || ':' || bill_address || bill_phone || bill_bin || bill_footer
   from public.restaurants where id = 'e2e2e2e2-0000-0000-0000-000000000001'),
  'false:0:false:false:0:', 'a restaurant starts with VAT and service charge off, rates 0 and no bill details');
select ok(
  (select bool_and(has_column_privilege('authenticated', 'public.restaurants', c, 'select')
                   and has_column_privilege('authenticated', 'public.restaurants', c, 'update'))
   from unnest(array['vat_enabled', 'vat_rate_bp', 'vat_inclusive', 'service_enabled', 'service_rate_bp',
                     'bill_address', 'bill_phone', 'bill_bin', 'bill_footer']) c),
  'staff can read and managers can save every bill setting (column grants)');

-- 2. Payment methods with no rows: all seven, in order, only cash on
select is(
  (select string_agg((m ->> 'method') || '=' || (m ->> 'enabled'), ',' order by ord)
   from jsonb_array_elements(public.payment_methods_of('e2e2e2e2-0000-0000-0000-000000000001')) with ordinality x(m, ord)),
  'cash=true,card=false,bkash=false,nagad=false,rocket=false,upay=false,bangla_qr=false',
  'payment methods default to cash only, in the fixed order');
select ok(
  not has_function_privilege('authenticated', 'public.payment_methods_of(uuid)', 'execute')
    and not has_function_privilege('anon', 'public.payment_methods_of(uuid)', 'execute')
    and not has_function_privilege('authenticated', 'public.bill_figures(uuid)', 'execute')
    and not has_function_privilege('authenticated', 'public.round_div(bigint, bigint)', 'execute')
    and has_function_privilege('authenticated', 'public.pay_bill(uuid, uuid, jsonb)', 'execute')
    and not has_function_privilege('anon', 'public.pay_bill(uuid, uuid, jsonb)', 'execute')
    and not has_function_privilege('anon', 'public.get_bill_preview(uuid)', 'execute')
    and not has_function_privilege('anon', 'public.set_bill_discount(uuid, text, bigint, text)', 'execute')
    and not has_function_privilege('anon', 'public.save_payment_method(uuid, text, boolean, text, text, text)', 'execute')
    and not has_function_privilege('anon', 'public.get_bill_for_print(uuid)', 'execute'),
  'the formula helpers are internal; staff RPCs are not open to anon');

-- 3. save_payment_method
set local role authenticated;
set local request.jwt.claims to '{"sub":"e2000000-0000-0000-0000-0000000000a2","role":"authenticated"}';
select throws_ok(
  $$ select public.save_payment_method('e2e2e2e2-0000-0000-0000-000000000001', 'bkash', true, '01712345678', 'merchant', null) $$,
  '42501', 'not_allowed', 'waiters cannot change payment methods');
set local request.jwt.claims to '{"sub":"e2000000-0000-0000-0000-0000000000a1","role":"authenticated"}';
select throws_ok(
  $$ select public.save_payment_method('e2e2e2e2-0000-0000-0000-000000000001', 'cash', false, '', null, null) $$,
  'P0001', 'last_payment_method', 'the only method that is on cannot be turned off');
select throws_ok(
  $$ select public.save_payment_method('e2e2e2e2-0000-0000-0000-000000000001', 'bkash', true, '01712345678', 'merchant',
       'e2e2e2e2-0000-0000-0000-000000000002/payments/e2100000-0000-4000-8000-000000000001.png') $$,
  'P0001', 'invalid_payment_method', 'a QR image must be in the restaurant''s own payments/ folder');
select lives_ok(
  $$ select public.save_payment_method('e2e2e2e2-0000-0000-0000-000000000001', 'bkash', true, '01712345678', 'merchant',
       'e2e2e2e2-0000-0000-0000-000000000001/payments/e2100000-0000-4000-8000-000000000001.png') $$,
  'a manager turns on bKash with a merchant number and a QR image');
reset role;
select is(
  (select m from jsonb_array_elements(public.payment_methods_of('e2e2e2e2-0000-0000-0000-000000000001')) m
   where m ->> 'method' = 'bkash'),
  '{"method": "bkash", "enabled": true, "accountNumber": "01712345678", "accountType": "merchant",
    "qrPath": "e2e2e2e2-0000-0000-0000-000000000001/payments/e2100000-0000-4000-8000-000000000001.png"}'::jsonb,
  'bKash is saved on with its number, type and QR image');

-- 4. The formula: the same hand-worked examples as tests/unit/bill-compute.test.ts
-- B: 100000 (plus a rejected 99900 that never counts), 10 % discount, 10 % service, 5 % VAT on top
update public.restaurants
set vat_enabled = true, vat_rate_bp = 500, vat_inclusive = false, service_enabled = true, service_rate_bp = 1000
where id = 'e2e2e2e2-0000-0000-0000-000000000001';
update public.table_sessions
set discount_kind = 'percent', discount_value = 1000, discount_reason = 'Regular guest',
    discount_by = 'e2100000-0000-0000-0000-0000000000a1'
where id = 'e2500000-0000-0000-0000-000000000001';
set local role authenticated;
set local request.jwt.claims to '{"sub":"e2000000-0000-0000-0000-0000000000a2","role":"authenticated"}';
select is(
  (select concat_ws(',', p ->> 'subtotal', p ->> 'discount', p ->> 'service', p ->> 'vat', p ->> 'total')
   from public.get_bill_preview('e2500000-0000-0000-0000-000000000001') p),
  '100000,10000,9000,4950,103950', 'example B: 10 % off, 10 % service, 5 % VAT on top');
-- 8 (while the terms are B's): the guest's breakdown, as anon
set local role anon;
set local request.jwt.claims to '{"role":"anon"}';
select is(public.get_bill_by_qr('e2e2e2e2e2e2e2e2e2e2e2e2e2e20001'),
  '{"subtotal": 100000, "discount": 10000, "service": 9000, "vat": 4950, "total": 103950,
    "vatBp": 500, "vatInclusive": false, "serviceBp": 1000}'::jsonb,
  'a guest sees the open tab''s breakdown by the table''s QR code');
select is(public.get_bill_by_qr('e2e2e2e2e2e2e2e2e2e2e2e2e2e20007'), null::jsonb,
  'nothing for a table without an open tab');
reset role;
select ok(has_function_privilege('anon', 'public.get_bill_by_qr(text)', 'execute')
            and has_function_privilege('authenticated', 'public.get_bill_by_qr(text)', 'execute'),
  'anon and staff can read a bill by QR code');

-- C: 115000, 15 % VAT included, no service charge
update public.restaurants
set vat_enabled = true, vat_rate_bp = 1500, vat_inclusive = true, service_enabled = false, service_rate_bp = 0
where id = 'e2e2e2e2-0000-0000-0000-000000000001';
set local role authenticated;
set local request.jwt.claims to '{"sub":"e2000000-0000-0000-0000-0000000000a2","role":"authenticated"}';
select is(
  (select concat_ws(',', p ->> 'subtotal', p ->> 'discount', p ->> 'service', p ->> 'vat', p ->> 'total')
   from public.get_bill_preview('e2500000-0000-0000-0000-000000000002') p),
  '115000,0,0,15000,115000', 'example C: 15 % VAT included');
-- D: 333, 7.5 % VAT on top
reset role;
update public.restaurants set vat_rate_bp = 750, vat_inclusive = false where id = 'e2e2e2e2-0000-0000-0000-000000000001';
set local role authenticated;
select is(
  (select concat_ws(',', p ->> 'subtotal', p ->> 'discount', p ->> 'service', p ->> 'vat', p ->> 'total')
   from public.get_bill_preview('e2500000-0000-0000-0000-000000000003') p),
  '333,0,0,25,358', 'example D: 7.5 % on top of ৳ 3.33 rounds half up');
-- F: 45000, ৳ 50 off, 10 % service, 7.5 % VAT included
reset role;
update public.restaurants
set vat_rate_bp = 750, vat_inclusive = true, service_enabled = true, service_rate_bp = 1000
where id = 'e2e2e2e2-0000-0000-0000-000000000001';
update public.table_sessions
set discount_kind = 'amount', discount_value = 5000, discount_reason = 'Late food',
    discount_by = 'e2100000-0000-0000-0000-0000000000a1'
where id = 'e2500000-0000-0000-0000-000000000004';
set local role authenticated;
select is(
  (select concat_ws(',', p ->> 'subtotal', p ->> 'discount', p ->> 'service', p ->> 'vat', p ->> 'total')
   from public.get_bill_preview('e2500000-0000-0000-0000-000000000004') p),
  '45000,5000,4000,3070,44000', 'example F: ৳ 50 off, 10 % service, 7.5 % VAT included');
select is(
  (select (p -> 'terms')::text || '|' || (p -> 'discountTerms')::text || '|' || (p ->> 'payable')
            || '|' || jsonb_array_length(p -> 'methods')
   from public.get_bill_preview('e2500000-0000-0000-0000-000000000004') p),
  '{"vatBp": 750, "serviceBp": 1000, "vatInclusive": true}|{"kind": "amount", "value": 5000, "reason": "Late food"}|true|7',
  'the preview carries the terms, the discount, whether it can be paid and the payment methods');

-- 5. set_bill_discount (on S2, subtotal 115000)
select throws_ok(
  $$ select public.set_bill_discount('e2500000-0000-0000-0000-000000000002', 'percent', 1000, 'Regular guest') $$,
  '42501', 'not_allowed', 'waiters cannot give discounts');
set local request.jwt.claims to '{"sub":"e2000000-0000-0000-0000-0000000000a1","role":"authenticated"}';
select is(
  (select (p ->> 'discount') || '|' || (p -> 'discountTerms')::text
   from public.set_bill_discount('e2500000-0000-0000-0000-000000000002', 'percent', 1000, '  Regular guest ') p),
  '11500|{"kind": "percent", "value": 1000, "reason": "Regular guest"}',
  'a manager gives 10 % off and gets the new preview back');
select throws_ok(
  $$ select public.set_bill_discount('e2500000-0000-0000-0000-000000000002', 'amount', 115001, 'Too much') $$,
  'P0001', 'discount_too_large', 'a ৳ discount larger than the subtotal is refused');
select throws_ok(
  $$ select public.set_bill_discount('e2500000-0000-0000-0000-000000000002', 'amount', 1000, 'ok') $$,
  'P0001', 'invalid_discount', 'a discount needs a reason of at least 3 characters');
select is(
  (select (p ->> 'discount') || '|' || (p -> 'discountTerms')::text
   from public.set_bill_discount('e2500000-0000-0000-0000-000000000002', null, null, null) p),
  '0|null', 'no kind removes the discount');

-- 6. pay_bill. Terms: 5 % VAT on top, 10 % service. S5 = 70000 served + 30000 ready → 100000 + 10000 + 5500.
reset role;
update public.restaurants
set vat_enabled = true, vat_rate_bp = 500, vat_inclusive = false, service_enabled = true, service_rate_bp = 1000
where id = 'e2e2e2e2-0000-0000-0000-000000000001';
set local role authenticated;
set local request.jwt.claims to '{"sub":"e2000000-0000-0000-0000-0000000000a2","role":"authenticated"}';
select is((select p ->> 'payable' from public.get_bill_preview('e2500000-0000-0000-0000-000000000005') p), 'false',
  'a tab with an order still on its way cannot be paid yet');
select throws_ok(
  $$ select public.pay_bill('e2500000-0000-0000-0000-000000000005', 'e2800000-0000-0000-0000-000000000001',
       '[{"method": "cash", "amount": 115500}]') $$,
  'P0001', 'tab_has_active_orders', 'pay_bill refuses while an order is ready');
reset role;
update public.orders set status = 'served' where id = 'e2600000-0000-0000-0000-000000000052';
set local role authenticated;
select is(pg_temp.err_of($$ select public.pay_bill('e2500000-0000-0000-0000-000000000005',
       'e2800000-0000-0000-0000-000000000001', '[{"method": "cash", "amount": 115000}]') $$),
  'P0001:payments_dont_match:115500', 'payments short of the total are refused, with the total');
select is(pg_temp.err_of($$ select public.pay_bill('e2500000-0000-0000-0000-000000000005',
       'e2800000-0000-0000-0000-000000000001', '[{"method": "cash", "amount": 115600}]') $$),
  'P0001:payments_dont_match:115500', 'and so are payments above it');
select throws_ok(
  $$ select public.pay_bill('e2500000-0000-0000-0000-000000000005', 'e2800000-0000-0000-0000-000000000001',
       '[{"method": "nagad", "amount": 115500}]') $$,
  'P0001', 'payment_method_off', 'a method that is off is refused');
select throws_ok(
  $$ select public.pay_bill('e2500000-0000-0000-0000-000000000005', 'e2800000-0000-0000-0000-000000000001',
       '[{"method": "cash", "amount": 115500, "trxId": "TRX999"}]') $$,
  'P0001', 'invalid_payment', 'cash has no transaction ID');
select throws_ok(
  $$ select public.pay_bill('e2500000-0000-0000-0000-000000000005', 'e2800000-0000-0000-0000-000000000001',
       '[{"method": "cash", "amount": 50000, "received": 40000}, {"method": "bkash", "amount": 65500}]') $$,
  'P0001', 'invalid_payment', 'cash received is at least the amount');
do $$
begin
  perform set_config('test.paid', public.pay_bill('e2500000-0000-0000-0000-000000000005',
    'e2800000-0000-0000-0000-000000000001',
    '[{"method": "cash", "amount": 50000, "received": 60000}, {"method": "bkash", "amount": 65500, "trxId": "TRX123"}]')::text,
    true);
end
$$;
select is((select (x ->> 'billNo') || ':' || (x ->> 'total') from (select current_setting('test.paid')::jsonb as x) y),
  '1:115500', 'split ৳ 500 cash + the rest by bKash pays the tab as bill #1');
reset role;
select is(
  (select s.status::text || ':' || s.paid || ':' || (s.closed_by = 'e2100000-0000-0000-0000-0000000000a2')
          || ':' || (select string_agg(c.status::text, ',') from public.help_calls c where c.session_id = s.id)
   from public.table_sessions s where s.id = 'e2500000-0000-0000-0000-000000000005'),
  'closed:true:true:cancelled', 'the tab is closed and paid by the waiter, and its help calls are cancelled');
select is(
  (select string_agg(p.method || ':' || p.amount || ':' || coalesce(p.trx_id, '-') || ':' || coalesce(p.received::text, '-')
                     || ':' || coalesce(p.change::text, '-'), ',' order by p.method)
   from public.bill_payments p join public.bills b on b.id = p.bill_id
   where b.session_id = 'e2500000-0000-0000-0000-000000000005'),
  'cash:50000:-:60000:10000,bkash:65500:TRX123:-:-', 'the payments are stored with the cash change');
set local role authenticated;
select is(
  public.pay_bill('e2500000-0000-0000-0000-000000000005', 'e2800000-0000-0000-0000-000000000001',
    '[{"method": "cash", "amount": 115500}]'),
  current_setting('test.paid')::jsonb, 'the same request id again returns the same bill (a repeated tap)');
select is(pg_temp.err_of($$ select public.pay_bill('e2500000-0000-0000-0000-000000000005',
       'e2800000-0000-0000-0000-000000000002', '[{"method": "cash", "amount": 115500}]') $$),
  'P0001:already_paid:1', 'a second payment of the tab is refused with its bill number');
-- S6: 20000 → 20000 + 2000 + 1100
select is(pg_temp.err_of($$ select public.pay_bill('e2500000-0000-0000-0000-000000000006',
       'e2800000-0000-0000-0000-000000000003', '[{"method": "bkash", "amount": 23100, "trxId": "trx123"}]') $$),
  'P0001:trx_used:1', 'a bKash transaction ID is used once per restaurant, in any case');
select is(
  (select p ->> 'billNo' from public.pay_bill('e2500000-0000-0000-0000-000000000006',
     'e2800000-0000-0000-0000-000000000003', '[{"method": "bkash", "amount": 23100, "trxId": "TRX124"}]') p),
  '2', 'the next bill is #2');
set local request.jwt.claims to '{"sub":"e2000000-0000-0000-0000-0000000000b1","role":"authenticated"}';
select is(
  (select p ->> 'billNo' from public.pay_bill('e2500000-0000-0000-0000-000000000007',
     'e2800000-0000-0000-0000-000000000004', '[{"method": "cash", "amount": 5000}]') p),
  '1', 'another restaurant''s bills start at #1');
select throws_ok(
  $$ select public.get_bill_preview('e2500000-0000-0000-0000-000000000001') $$,
  '42501', 'not_allowed', 'nor can it see another restaurant''s tab');

-- 7. The stored bill keeps the rates and amounts used
reset role;
update public.restaurants set vat_rate_bp = 1500, service_enabled = false, service_rate_bp = 0
where id = 'e2e2e2e2-0000-0000-0000-000000000001';
select is(
  (select concat_ws(',', subtotal, discount_amount, service_rate_bp, service_amount, vat_rate_bp, vat_inclusive::text,
                    vat_amount, total, (closed_by = 'e2100000-0000-0000-0000-0000000000a2')::text)
   from public.bills where session_id = 'e2500000-0000-0000-0000-000000000005'),
  '100000,0,1000,10000,500,false,5500,115500,true', 'changing the VAT afterwards never changes a paid bill');

-- Printing: a paid bill for the kitchen's printer, and a pro-forma
set local role authenticated;
set local request.jwt.claims to '{"sub":"e2000000-0000-0000-0000-0000000000a3","role":"authenticated"}';
select is(
  (select concat_ws('|', p -> 'restaurant' ->> 'name', p ->> 'tableLabel', p ->> 'staffName', p -> 'paid' ->> 'billNo',
                    p -> 'figures' ->> 'total', p -> 'figures' -> 'terms' ->> 'vatBp',
                    ((p -> 'paid' -> 'payments') = '[{"method": "cash", "amount": 50000, "trxId": null, "received": 60000, "change": 10000},
                       {"method": "bkash", "amount": 65500, "trxId": "TRX123", "received": null, "change": null}]'::jsonb)::text,
                    (p -> 'lines')::text)
   from public.get_bill_for_print('e2500000-0000-0000-0000-000000000005') p),
  'L2 Bill Alpha|A5|Bill Wasim|1|115500|500|true|'
    || '[{"qty": 2, "nameBn": "কাচ্চি", "nameEn": "Kacchi", "options": [{"nameBn": "ফুল", "nameEn": "Full"}], "lineTotal": 70000}, '
    || '{"qty": 2, "nameBn": "বোরহানি", "nameEn": "Borhani", "options": [], "lineTotal": 30000}]',
  'a paid bill prints with its stored figures, payments and lines');
select is(
  (select coalesce(p ->> 'paid', 'unpaid') || '|' || (p -> 'figures' ->> 'total') || '|' || (p ->> 'staffName')
   from public.get_bill_for_print('e2500000-0000-0000-0000-000000000003') p),
  'unpaid|383|Bill Kabir', 'an open tab prints as not paid with today''s figures (333 + 15 % VAT)');
reset role;

-- Fix round 1 (20261203000110_bill_hardening.sql)
select ok(
  (select bool_and(not has_table_privilege('authenticated', t, 'truncate')
                   and not has_table_privilege('authenticated', t, 'trigger')
                   and not has_table_privilege('authenticated', t, 'references')
                   and not has_table_privilege('authenticated', t, 'insert, update, delete')
                   and has_table_privilege('authenticated', t, 'select'))
   from unnest(array['public.bills', 'public.bill_payments', 'public.restaurant_payment_methods']) t),
  'staff only read bills, payments and payment methods (no truncate, trigger, references or writes)');
select ok(
  (select bool_and(not has_table_privilege('anon', t,
                     'select, insert, update, delete, truncate, references, trigger'))
   from unnest(array['public.bills', 'public.bill_payments', 'public.restaurant_payment_methods']) t),
  'anon has no privilege on bills, payments or payment methods');
select ok(
  (select bool_and(not has_table_privilege(r, 'public.bill_counters',
                     'select, insert, update, delete, truncate, references, trigger'))
   from unnest(array['anon', 'authenticated', 'service_role']) r),
  'only pay_bill touches the bill counter');
select has_index('public', 'restaurant_payment_methods', 'restaurant_payment_methods_qr_path_idx',
  'the orphan sweep finds payment QR images by index');

-- S10 (10000 + 15 % VAT on top = 11500 with today's terms), as Wasim
set local role authenticated;
set local request.jwt.claims to '{"sub":"e2000000-0000-0000-0000-0000000000a2","role":"authenticated"}';
select throws_ok(
  $$ select public.pay_bill('e2500000-0000-0000-0000-000000000010', 'e2800000-0000-0000-0000-000000000010',
       (select jsonb_agg(jsonb_build_object('method', 'cash', 'amount', 1150)) from generate_series(1, 11))) $$,
  'P0001', 'invalid_payment', 'at most 10 payments');
select throws_ok(
  $$ select public.pay_bill('e2500000-0000-0000-0000-000000000010', 'e2800000-0000-0000-0000-000000000001',
       '[{"method": "cash", "amount": 11500}]') $$,
  'P0001', 'invalid_payment', 'a request id that already paid another tab is refused');
select throws_ok(
  $$ select public.pay_bill('e2500000-0000-0000-0000-000000000011', 'e2800000-0000-0000-0000-000000000011', '[]') $$,
  'P0001', 'tab_nothing_to_pay', 'orders worth ৳ 0 are nothing to pay');
set local request.jwt.claims to '{"sub":"e2000000-0000-0000-0000-0000000000a3","role":"authenticated"}';
select throws_ok(
  $$ select public.pay_bill('e2500000-0000-0000-0000-000000000010', 'e2800000-0000-0000-0000-000000000010',
       '[{"method": "cash", "amount": 11500}]') $$,
  '42501', 'not_allowed', 'the kitchen cannot take payments');
set local request.jwt.claims to '{"sub":"e2000000-0000-0000-0000-0000000000b2","role":"authenticated"}';
select throws_ok(
  $$ select public.pay_bill('e2500000-0000-0000-0000-000000000010', 'e2800000-0000-0000-0000-000000000010',
       '[{"method": "cash", "amount": 11500}]') $$,
  '42501', 'not_allowed', 'nor can another restaurant''s waiter');
set local request.jwt.claims to '{"sub":"e2000000-0000-0000-0000-0000000000a1","role":"authenticated"}';
select throws_ok(
  $$ select public.set_bill_discount('e2500000-0000-0000-0000-000000000005', 'percent', 1000, 'Too late') $$,
  'P0001', 'tab_not_open', 'a paid tab''s discount cannot change');
select is(
  (select (p ->> 'total') || ':' || (select count(*) from public.bill_payments bp where bp.bill_id = (p ->> 'billId')::uuid)
   from public.pay_bill('e2500000-0000-0000-0000-000000000008', 'e2800000-0000-0000-0000-000000000008', '[]') p),
  '0:0', 'a 100 % discount pays as a ৳ 0 bill with no payments');
set local request.jwt.claims to '{"sub":"e2000000-0000-0000-0000-0000000000a2","role":"authenticated"}';
select lives_ok(
  $$ select public.pay_bill('e2500000-0000-0000-0000-000000000010', 'e2800000-0000-0000-0000-000000000010',
       '[{"method": "bkash", "amount": 6500, "trxId": "TRX200"}, {"method": "cash", "amount": 5000}]') $$,
  'S10 is paid bKash first, then cash');
set local request.jwt.claims to '{"sub":"e2000000-0000-0000-0000-0000000000a3","role":"authenticated"}';
select is(
  (select string_agg(x ->> 'method', ',' order by ord)
   from jsonb_array_elements(public.get_bill_for_print('e2500000-0000-0000-0000-000000000010') -> 'paid' -> 'payments')
        with ordinality as e(x, ord)),
  'bkash,cash', 'the receipt lists payments in the order they were entered');
reset role;
update public.restaurants set status = 'suspended' where id = 'e2e2e2e2-0000-0000-0000-000000000002';
set local role authenticated;
set local request.jwt.claims to '{"sub":"e2000000-0000-0000-0000-0000000000b1","role":"authenticated"}';
select throws_ok(
  $$ select public.pay_bill('e2500000-0000-0000-0000-000000000009', 'e2800000-0000-0000-0000-000000000009',
       '[{"method": "cash", "amount": 5000}]') $$,
  '42501', 'restaurant_inactive', 'a suspended restaurant takes no payments');
set local role anon;
set local request.jwt.claims to '{"role":"anon"}';
select is(public.get_bill_by_qr('e2e2e2e2e2e2e2e2e2e2e2e2e2e20012'), null::jsonb,
  'a suspended restaurant''s guests see no bill');
reset role;
update public.restaurants set status = 'active' where id = 'e2e2e2e2-0000-0000-0000-000000000002';

-- 9. Storage: payments/ QR images
set local role authenticated;
set local request.jwt.claims to '{"sub":"e2000000-0000-0000-0000-0000000000a1","role":"authenticated"}';
select ok(public.can_upload_menu_image('e2e2e2e2-0000-0000-0000-000000000001/payments/e2100000-0000-4000-8000-000000000002.png'),
  'a manager uploads a payment QR image into payments/');
reset role;
set local role service_role;
set local request.jwt.claims to '{"role":"service_role"}';
insert into storage.objects (bucket_id, name, metadata, created_at) values
  ('menu-images', 'e2e2e2e2-0000-0000-0000-000000000001/payments/e2100000-0000-4000-8000-000000000001.png', '{"size": 1000}', '2000-01-01'),
  ('menu-images', 'e2e2e2e2-0000-0000-0000-000000000001/payments/e2100000-0000-4000-8000-000000000003.png', '{"size": 1000}', '2000-01-01');
select ok(
  (select not o ? 'e2e2e2e2-0000-0000-0000-000000000001/payments/e2100000-0000-4000-8000-000000000001.png'
          and o ? 'e2e2e2e2-0000-0000-0000-000000000001/payments/e2100000-0000-4000-8000-000000000003.png'
   from (select public.admin_orphan_objects('e2000000-0000-0000-0000-0000000000c1') as o) x),
  'the orphan sweep keeps a QR image a payment method uses');
reset role;

-- 10. Take payment (20261203000120): a paid tab closes only through pay_bill
select ok(
  not has_function_privilege('authenticated', 'public.close_session(uuid)', 'execute')
    and not has_function_privilege('anon', 'public.close_session(uuid)', 'execute')
    and has_function_privilege('authenticated', 'public.close_session_unpaid(uuid)', 'execute')
    and not has_function_privilege('anon', 'public.close_session_unpaid(uuid)', 'execute'),
  'staff cannot mark a tab paid without a bill; closing without payment stays');
set local role authenticated;
set local request.jwt.claims to '{"sub":"e2000000-0000-0000-0000-0000000000a2","role":"authenticated"}';
select throws_ok(
  $$ select public.close_session('e2500000-0000-0000-0000-000000000001') $$,
  '42501', 'permission denied for function close_session',
  'a waiter''s old "Mark paid & close" call is refused');
reset role;
select ok(
  pg_get_functiondef('public.save_payment_method(uuid, text, boolean, text, text, text)'::regprocedure) ~ 'for no key update'
    and pg_get_functiondef('public.save_payment_method(uuid, text, boolean, text, text, text)'::regprocedure) !~ 'for update',
  'saving a payment method locks the restaurant FOR NO KEY UPDATE, so orders are not blocked');

-- 11. Walk-outs (20261203000130): a manager closes a served tab unpaid, with a reason, and no bill
insert into public.tables (id, restaurant_id, label, qr_code) values
  ('e2400000-0000-0000-0000-000000000013', 'e2e2e2e2-0000-0000-0000-000000000001', 'A12', 'e2e2e2e2e2e2e2e2e2e2e2e2e2e20013');
insert into public.table_sessions (id, restaurant_id, table_id) values
  ('e2500000-0000-0000-0000-000000000013', 'e2e2e2e2-0000-0000-0000-000000000001', 'e2400000-0000-0000-0000-000000000013');
insert into public.orders (id, restaurant_id, session_id, round_no, request_id, status, total) values
  ('e2600000-0000-0000-0000-000000000131', 'e2e2e2e2-0000-0000-0000-000000000001', 'e2500000-0000-0000-0000-000000000013', 1,
   'e2900000-0000-0000-0000-000000000131', 'served', 25000),
  ('e2600000-0000-0000-0000-000000000132', 'e2e2e2e2-0000-0000-0000-000000000001', 'e2500000-0000-0000-0000-000000000013', 2,
   'e2900000-0000-0000-0000-000000000132', 'ready', 12000);
insert into public.help_calls (restaurant_id, session_id, table_id, type) values
  ('e2e2e2e2-0000-0000-0000-000000000001', 'e2500000-0000-0000-0000-000000000013', 'e2400000-0000-0000-0000-000000000013', 'bill');
select ok(
  has_function_privilege('authenticated', 'public.close_session_walkout(uuid, text)', 'execute')
    and not has_function_privilege('anon', 'public.close_session_walkout(uuid, text)', 'execute')
    and not has_function_privilege('service_role', 'public.close_session(uuid)', 'execute'),
  'staff may call the walk-out close; nothing calls the old paid close');
set local role authenticated;
set local request.jwt.claims to '{"sub":"e2000000-0000-0000-0000-0000000000a2","role":"authenticated"}';
select throws_ok(
  $$ select public.close_session_walkout('e2500000-0000-0000-0000-000000000013', 'Left without paying') $$,
  '42501', 'not_allowed', 'a waiter cannot close a walk-out');
set local request.jwt.claims to '{"sub":"e2000000-0000-0000-0000-0000000000a1","role":"authenticated"}';
select throws_ok(
  $$ select public.close_session_walkout('e2500000-0000-0000-0000-000000000013', 'Left without paying') $$,
  'P0001', 'tab_has_active_orders', 'not while an order is still on its way');
reset role;
update public.orders set status = 'served' where id = 'e2600000-0000-0000-0000-000000000132';
set local role authenticated;
select throws_ok(
  $$ select public.close_session_walkout('e2500000-0000-0000-0000-000000000013', '  no ') $$,
  'P0001', 'invalid_walkout_reason', 'a walk-out needs a reason of 3 to 140 characters');
select lives_ok(
  $$ select public.close_session_walkout('e2500000-0000-0000-0000-000000000013', '  Left without paying  ') $$,
  'a manager closes a served tab as a walk-out');
select throws_ok(
  $$ select public.close_session_walkout('e2500000-0000-0000-0000-000000000013', 'Left without paying') $$,
  'P0001', 'tab_not_open', 'a closed tab cannot be closed again');
reset role;
select is(
  (select status::text || ':' || paid || ':' || closed_by || ':' || unpaid_reason || ':' || (closed_at is not null)
   from public.table_sessions where id = 'e2500000-0000-0000-0000-000000000013'),
  'closed:false:e2100000-0000-0000-0000-0000000000a1:Left without paying:true',
  'closed, unpaid, by the manager, with the trimmed reason');
select is((select count(*)::int from public.bills where session_id = 'e2500000-0000-0000-0000-000000000013'), 0,
  'a walk-out makes no bill');
select is(
  (select string_agg(status::text, ',') from public.help_calls where session_id = 'e2500000-0000-0000-0000-000000000013'),
  'cancelled', 'its open help call is cancelled');

select * from finish();
rollback;
