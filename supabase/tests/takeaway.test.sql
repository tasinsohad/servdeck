begin;
create extension if not exists pgtap with schema extensions;
select plan(44);

-- Fixtures: R1 active with counter code ...c001, R2 suspended with ...c002.
insert into auth.users (id, email) values
  ('f4000000-0000-0000-0000-0000000000a1', 'l3ta-mira@example.com'),
  ('f4000000-0000-0000-0000-0000000000a2', 'l3ta-wasim@example.com'),
  ('f4000000-0000-0000-0000-0000000000a3', 'l3ta-kabir@example.com');
insert into public.restaurants (id, name, slug) values
  ('f4f4f4f4-0000-0000-0000-000000000001', 'L3 Takeaway Alpha', 'l3ta-alpha-test'),
  ('f4f4f4f4-0000-0000-0000-000000000002', 'L3 Takeaway Beta', 'l3ta-beta-test');
update public.restaurants set max_tables = 30, max_staff = 15, max_dishes = 50,
  takeaway_qr_code = case id when 'f4f4f4f4-0000-0000-0000-000000000001' then 'f4f4f4f4f4f4f4f4f4f4f4f4f4f4c001'
                             else 'f4f4f4f4f4f4f4f4f4f4f4f4f4f4c002' end
where id in ('f4f4f4f4-0000-0000-0000-000000000001', 'f4f4f4f4-0000-0000-0000-000000000002');
insert into public.staff (id, restaurant_id, user_id, name, role, phone, is_owner) values
  ('f4100000-0000-0000-0000-0000000000a1', 'f4f4f4f4-0000-0000-0000-000000000001', 'f4000000-0000-0000-0000-0000000000a1', 'Take Mira', 'manager', null, true),
  ('f4100000-0000-0000-0000-0000000000a2', 'f4f4f4f4-0000-0000-0000-000000000001', 'f4000000-0000-0000-0000-0000000000a2', 'Take Wasim', 'waiter', '+8801977140002', false),
  ('f4100000-0000-0000-0000-0000000000a3', 'f4f4f4f4-0000-0000-0000-000000000001', 'f4000000-0000-0000-0000-0000000000a3', 'Take Kabir', 'kitchen', '+8801977140003', false);
insert into public.menu_categories (id, restaurant_id, name_en) values
  ('f4700000-0000-0000-0000-000000000001', 'f4f4f4f4-0000-0000-0000-000000000001', 'Mains'),
  ('f4700000-0000-0000-0000-000000000002', 'f4f4f4f4-0000-0000-0000-000000000002', 'Mains');
insert into public.menu_items (id, restaurant_id, category_id, name_en, name_bn, price, available) values
  ('f4710000-0000-0000-0000-000000000001', 'f4f4f4f4-0000-0000-0000-000000000001', 'f4700000-0000-0000-0000-000000000001', 'Kacchi', 'কাচ্চি', 35000, true),
  ('f4710000-0000-0000-0000-000000000002', 'f4f4f4f4-0000-0000-0000-000000000001', 'f4700000-0000-0000-0000-000000000001', 'Lassi', '', 12000, false),
  ('f4710000-0000-0000-0000-000000000003', 'f4f4f4f4-0000-0000-0000-000000000002', 'f4700000-0000-0000-0000-000000000002', 'Beta Tea', '', 3000, true);
update public.restaurants set status = 'suspended' where id = 'f4f4f4f4-0000-0000-0000-000000000002';

-- 1. Who may call what, and who sees the counter code
select ok(
  has_function_privilege('anon', 'public.get_parcel_by_token(uuid)', 'execute')
    and has_function_privilege('anon', 'public.get_menu_by_counter_qr(text)', 'execute')
    and has_function_privilege('anon', 'public.get_counter_by_qr(text)', 'execute')
    and has_function_privilege('authenticated', 'public.hand_over_parcel(uuid)', 'execute')
    and not has_function_privilege('anon', 'public.hand_over_parcel(uuid)', 'execute')
    and has_function_privilege('authenticated', 'public.close_parcel_unpaid(uuid, text)', 'execute')
    and not has_function_privilege('authenticated', 'public.close_stale_parcels()', 'execute')
    and not has_function_privilege('authenticated', 'public.next_parcel_no(uuid, timestamptz)', 'execute'),
  'guests read parcels and the counter menu; staff hand over; the automatic close is internal');
select ok(
  has_column_privilege('authenticated', 'public.restaurants', 'takeaway_qr_code', 'select')
    and has_column_privilege('authenticated', 'public.restaurants', 'takeaway_qr_code', 'update')
    and not has_column_privilege('anon', 'public.restaurants', 'takeaway_qr_code', 'select'),
  'staff read (and managers change) the counter code; anon never reads it');

-- 2. Parcel numbers restart each Asia/Dhaka day (17:59 UTC = 23:59 in Dhaka; 18:01 UTC = 00:01 the next day)
select is(public.next_parcel_no('f4f4f4f4-0000-0000-0000-000000000001', '2030-01-01 17:59:00+00'), 1, 'first parcel of the day');
select is(public.next_parcel_no('f4f4f4f4-0000-0000-0000-000000000001', '2030-01-01 17:59:30+00'), 2, 'second parcel, same Dhaka day');
select is(public.next_parcel_no('f4f4f4f4-0000-0000-0000-000000000001', '2030-01-01 18:01:00+00'), 1, 'after midnight in Dhaka it restarts at 1');

-- 3. The counter menu
select is(
  (select (m -> 'table')::text || ':' || (m -> 'restaurant' ->> 'name') || ':' || jsonb_array_length(m -> 'categories')
   from (select public.get_menu_by_counter_qr('f4f4f4f4f4f4f4f4f4f4f4f4f4f4c001') m) x),
  'null:L3 Takeaway Alpha:1', 'the counter code opens the guest menu with no table');
select is(public.get_menu_by_counter_qr('f4f4f4f4f4f4f4f4f4f4f4f4f4f4c002'), null::jsonb,
  'a suspended restaurant''s counter shows no menu');
select is((select restaurant_status::text from public.get_counter_by_qr('f4f4f4f4f4f4f4f4f4f4f4f4f4f4c002')), 'suspended',
  'the counter lookup tells a suspended restaurant apart (same notice as tables)');

-- 4. A counter-QR order: each scan opens a new parcel for that guest
select ok(
  public.place_takeaway_order('f4f4f4f4f4f4f4f4f4f4f4f4f4f4c001', 'f4900000-0000-0000-0000-000000000001',
    'f4d00000-0000-0000-0000-000000000001', ' Karim ', '',
    '[{"itemId":"f4710000-0000-0000-0000-000000000001","optionIds":[],"qty":1,"note":""}]') ->> 'token' is not null,
  'a counter order returns the parcel''s token');
select is(
  (select s.kind || ':' || s.parcel_no || ':' || s.customer_name || ':' || coalesce(s.customer_phone, '-') || ':' || o.status
          || ':' || o.total || ':' || (o.placed_by is null)
   from public.orders o join public.table_sessions s on s.id = o.session_id
   where o.request_id = 'f4900000-0000-0000-0000-000000000001'),
  'takeaway:1:Karim:-:placed:35000:true', 'parcel #1 for Karim, priced from the menu, placed by a guest');
select is(
  (select (r ->> 'duplicate') || ':' || (r ->> 'parcelNo')
   from (select public.place_takeaway_order('f4f4f4f4f4f4f4f4f4f4f4f4f4f4c001', 'f4900000-0000-0000-0000-000000000001',
     'f4d00000-0000-0000-0000-000000000001', 'Karim', '',
     '[{"itemId":"f4710000-0000-0000-0000-000000000001","optionIds":[],"qty":1,"note":""}]') r) x),
  'true:1', 'a retry returns the same parcel');
select throws_ok(
  $$select public.place_takeaway_order('f4f4f4f4f4f4f4f4f4f4f4f4f4f4c001', 'f4900000-0000-0000-0000-000000000001',
    'f4d00000-0000-0000-0000-000000000009', 'Karim', '',
    '[{"itemId":"f4710000-0000-0000-0000-000000000001","optionIds":[],"qty":1,"note":""}]')$$,
  'P0001', 'request_conflict', 'another browser cannot claim the request id');
select throws_ok(
  $$select public.place_takeaway_order('f4f4f4f4f4f4f4f4f4f4f4f4f4f4c001', 'f4900000-0000-0000-0000-000000000002',
    'f4d00000-0000-0000-0000-000000000001', 'Karim', '',
    '[{"itemId":"f4710000-0000-0000-0000-000000000001","optionIds":[],"qty":1,"note":""}]')$$,
  'P0001', 'too_soon', 'one browser opens a new parcel at most every 30 seconds');
update public.table_sessions set opened_at = now() - interval '1 minute' where guest_device = 'f4d00000-0000-0000-0000-000000000001';
select lives_ok(
  $$select public.place_takeaway_order('f4f4f4f4f4f4f4f4f4f4f4f4f4f4c001', 'f4900000-0000-0000-0000-000000000002',
    'f4d00000-0000-0000-0000-000000000001', 'Karim', '01812345678',
    '[{"itemId":"f4710000-0000-0000-0000-000000000001","optionIds":[],"qty":1,"note":""}]')$$,
  'a later scan from the same browser');
select is((select count(distinct id) from public.table_sessions where guest_device = 'f4d00000-0000-0000-0000-000000000001'),
  2::bigint, 'each scan starts a new parcel: never shared');
update public.table_sessions set opened_at = now() - interval '1 minute' where guest_device = 'f4d00000-0000-0000-0000-000000000001';
select lives_ok(
  $$select public.place_takeaway_order('f4f4f4f4f4f4f4f4f4f4f4f4f4f4c001', 'f4900000-0000-0000-0000-000000000003',
    'f4d00000-0000-0000-0000-000000000001', 'Karim', '',
    '[{"itemId":"f4710000-0000-0000-0000-000000000001","optionIds":[],"qty":1,"note":""}]')$$,
  'a third open parcel for that browser');
update public.table_sessions set opened_at = now() - interval '1 minute' where guest_device = 'f4d00000-0000-0000-0000-000000000001';
select throws_ok(
  $$select public.place_takeaway_order('f4f4f4f4f4f4f4f4f4f4f4f4f4f4c001', 'f4900000-0000-0000-0000-000000000004',
    'f4d00000-0000-0000-0000-000000000001', 'Karim', '',
    '[{"itemId":"f4710000-0000-0000-0000-000000000001","optionIds":[],"qty":1,"note":""}]')$$,
  'P0001', 'rate_limited', 'at most 3 open parcels per browser');
select throws_ok(
  $$select public.place_takeaway_order('f4f4f4f4f4f4f4f4f4f4f4f4f4f4c001', 'f4900000-0000-0000-0000-000000000005',
    'f4d00000-0000-0000-0000-000000000002', '   ', '',
    '[{"itemId":"f4710000-0000-0000-0000-000000000001","optionIds":[],"qty":1,"note":""}]')$$,
  'P0001', 'invalid_customer', 'a counter parcel needs a name');
update public.restaurants set ordering_paused = true where id = 'f4f4f4f4-0000-0000-0000-000000000001';
select throws_ok(
  $$select public.place_takeaway_order('f4f4f4f4f4f4f4f4f4f4f4f4f4f4c001', 'f4900000-0000-0000-0000-000000000006',
    'f4d00000-0000-0000-0000-000000000002', 'Lina', '',
    '[{"itemId":"f4710000-0000-0000-0000-000000000001","optionIds":[],"qty":1,"note":""}]')$$,
  'P0001', 'ordering_paused', 'paused ordering refuses the counter too');
update public.restaurants set ordering_paused = false where id = 'f4f4f4f4-0000-0000-0000-000000000001';
select throws_ok(
  $$select public.place_takeaway_order('f4f4f4f4f4f4f4f4f4f4f4f4f4f4c001', 'f4900000-0000-0000-0000-000000000007',
    'f4d00000-0000-0000-0000-000000000002', 'Lina', '',
    '[{"itemId":"f4710000-0000-0000-0000-000000000002","optionIds":[],"qty":1,"note":""}]')$$,
  'P0001', 'item_unavailable', 'a sold-out dish is refused at the counter');
select throws_ok(
  $$select public.place_takeaway_order('f4f4f4f4f4f4f4f4f4f4f4f4f4f4c002', 'f4900000-0000-0000-0000-000000000008',
    'f4d00000-0000-0000-0000-000000000002', 'Lina', '',
    '[{"itemId":"f4710000-0000-0000-0000-000000000003","optionIds":[],"qty":1,"note":""}]')$$,
  'P0001', 'table_inactive', 'a suspended restaurant''s counter takes no orders');
update public.restaurants set confirm_first_order = true where id = 'f4f4f4f4-0000-0000-0000-000000000001';
select lives_ok(
  $$select public.place_takeaway_order('f4f4f4f4f4f4f4f4f4f4f4f4f4f4c001', 'f4900000-0000-0000-0000-000000000009',
    'f4d00000-0000-0000-0000-000000000003', 'Nila', '',
    '[{"itemId":"f4710000-0000-0000-0000-000000000001","optionIds":[],"qty":1,"note":""}]')$$,
  'a counter order while "Confirm first order" is on');
select is((select status::text from public.orders where request_id = 'f4900000-0000-0000-0000-000000000009'),
  'pending_confirm', 'counter orders follow Confirm first order like table orders');
update public.restaurants set confirm_first_order = false where id = 'f4f4f4f4-0000-0000-0000-000000000001';

-- 5. The guest's status page (the token is read as postgres first: anon cannot read table_sessions)
select set_config('l3.token', (select s.guest_token::text from public.table_sessions s join public.orders o on o.session_id = s.id
                               where o.request_id = 'f4900000-0000-0000-0000-000000000001'), true);
set local role anon;
set local request.jwt.claims to '{"role":"anon"}';
select is(
  (select (p -> 'parcel' ->> 'no') || ':' || (p -> 'parcel' ->> 'customerName') || ':' || jsonb_array_length(p -> 'parcel' -> 'orders')
   from (select public.get_parcel_by_token(current_setting('l3.token')::uuid) p) x),
  '1:Karim:1', 'the token shows the guest their parcel');
select is(public.get_parcel_by_token('f4e00000-0000-0000-0000-000000000000'), null::jsonb, 'an unknown token shows nothing');
reset role;

-- 6. Pay before ready; hand over closes a paid parcel. P1 = request ...001's parcel, P2 = ...002's, P3 = ...003's.
set local role authenticated;
set local request.jwt.claims to '{"sub":"f4000000-0000-0000-0000-0000000000a2","role":"authenticated"}';
select throws_ok(
  $$select public.hand_over_parcel((select session_id from public.orders where request_id = 'f4900000-0000-0000-0000-000000000001'))$$,
  'P0001', 'parcel_not_ready', 'a parcel still in the kitchen cannot be handed over');
select lives_ok(
  $$select public.pay_bill((select session_id from public.orders where request_id = 'f4900000-0000-0000-0000-000000000001'),
    'f4b00000-0000-0000-0000-000000000001', '[{"method":"cash","amount":35000}]')$$,
  'a parcel can be paid before it is ready');
reset role;
select is(
  (select s.status::text || ':' || exists (select 1 from public.bills b where b.session_id = s.id)
   from public.table_sessions s join public.orders o on o.session_id = s.id
   where o.request_id = 'f4900000-0000-0000-0000-000000000001'),
  'open:true', 'paid but not handed over: the parcel stays open');
set local role authenticated;
select throws_ok(
  $$select public.place_staff_order('f4f4f4f4-0000-0000-0000-000000000001', 'f4900000-0000-0000-0000-000000000010',
    '[{"itemId":"f4710000-0000-0000-0000-000000000001","optionIds":[],"qty":1,"note":""}]',
    p_session_id => (select session_id from public.orders where request_id = 'f4900000-0000-0000-0000-000000000001'))$$,
  'P0001', 'already_paid', 'a paid parcel takes no more orders');
set local request.jwt.claims to '{"sub":"f4000000-0000-0000-0000-0000000000a3","role":"authenticated"}';
select throws_ok(
  $$select public.reject_order((select id from public.orders where request_id = 'f4900000-0000-0000-0000-000000000001'), 'Out of rice')$$,
  'P0001', 'parcel_paid', 'a paid parcel''s round cannot be rejected');
reset role;
update public.orders set status = 'ready', accepted_at = now(), eta_minutes = 10, ready_at = now()
where request_id in ('f4900000-0000-0000-0000-000000000001', 'f4900000-0000-0000-0000-000000000002');
set local role authenticated;
set local request.jwt.claims to '{"sub":"f4000000-0000-0000-0000-0000000000a2","role":"authenticated"}';
select is(
  public.hand_over_parcel((select session_id from public.orders where request_id = 'f4900000-0000-0000-0000-000000000001')) ->> 'closed',
  'true', 'handing over a paid parcel closes it');
reset role;
select is(
  (select s.status::text || ':' || s.paid || ':' || o.status || ':' || (s.handed_over_at is not null)
   from public.table_sessions s join public.orders o on o.session_id = s.id
   where o.request_id = 'f4900000-0000-0000-0000-000000000001'),
  'closed:true:served:true', 'closed, paid, its rounds served');

-- 7. Hand over first, then pay: P2 closes on payment
set local role authenticated;
select is(
  public.hand_over_parcel((select session_id from public.orders where request_id = 'f4900000-0000-0000-0000-000000000002')) ->> 'closed',
  'false', 'handed over but not paid: still open');
select lives_ok(
  $$select public.pay_bill((select session_id from public.orders where request_id = 'f4900000-0000-0000-0000-000000000002'),
    'f4b00000-0000-0000-0000-000000000002', '[{"method":"cash","amount":35000}]')$$,
  'paying the handed-over parcel');
reset role;
select is(
  (select s.status::text || ':' || s.paid from public.table_sessions s join public.orders o on o.session_id = s.id
   where o.request_id = 'f4900000-0000-0000-0000-000000000002'),
  'closed:true', 'paid and handed over: closed');

-- 8. No-show: managers only, with a reason; rounds in the kitchen are cancelled
set local role authenticated;
select throws_ok(
  $$select public.close_parcel_unpaid((select session_id from public.orders where request_id = 'f4900000-0000-0000-0000-000000000003'), 'Never came')$$,
  '42501', 'not_allowed', 'a waiter cannot close a parcel with something to pay');
set local request.jwt.claims to '{"sub":"f4000000-0000-0000-0000-0000000000a1","role":"authenticated"}';
select lives_ok(
  $$select public.close_parcel_unpaid((select session_id from public.orders where request_id = 'f4900000-0000-0000-0000-000000000003'), 'Never came')$$,
  'a manager closes a no-show');
reset role;
select is(
  (select s.status::text || ':' || s.paid || ':' || s.unpaid_reason || ':' || o.status
   from public.table_sessions s join public.orders o on o.session_id = s.id
   where o.request_id = 'f4900000-0000-0000-0000-000000000003'),
  'closed:false:Never came:rejected', 'closed unpaid with the reason; its round left the kitchen');

-- 9. Not collected within 12 hours: closed as unpaid automatically (paid parcels never)
insert into public.table_sessions (id, restaurant_id, kind, parcel_no, parcel_day, customer_name, opened_at) values
  ('f4500000-0000-0000-0000-000000000001', 'f4f4f4f4-0000-0000-0000-000000000001', 'takeaway', 901, '2030-01-01', 'Old', now() - interval '13 hours'),
  ('f4500000-0000-0000-0000-000000000002', 'f4f4f4f4-0000-0000-0000-000000000001', 'takeaway', 902, '2030-01-01', 'Recent', now() - interval '11 hours');
insert into public.orders (id, restaurant_id, session_id, round_no, request_id, status, total) values
  ('f4600000-0000-0000-0000-000000000001', 'f4f4f4f4-0000-0000-0000-000000000001', 'f4500000-0000-0000-0000-000000000001', 1,
   'f4900000-0000-0000-0000-000000000099', 'ready', 35000);
select ok(public.close_stale_parcels() >= 1, 'the sweep closes stale parcels');
select is(
  (select s.status::text || ':' || s.paid || ':' || s.unpaid_reason || ':' || o.status || ':' || o.reject_reason
   from public.table_sessions s join public.orders o on o.session_id = s.id where s.id = 'f4500000-0000-0000-0000-000000000001'),
  'closed:false:Not collected within 12 hours:rejected:Not collected within 12 hours',
  'a parcel opened 13 hours ago is closed unpaid');
select is((select status::text from public.table_sessions where id = 'f4500000-0000-0000-0000-000000000002'), 'open',
  'an 11-hour-old parcel stays open');
select ok(exists (select 1 from cron.job where jobname = 'servdeck-close-stale-parcels'), 'the sweep runs on a schedule');

-- 10. Staff screens see counter parcels; receipts name the parcel
set local role authenticated;
set local request.jwt.claims to '{"sub":"f4000000-0000-0000-0000-0000000000a2","role":"authenticated"}';
select is(
  (select (t -> 'parcel' ->> 'fromCounter') || ':' || coalesce(t -> 'orders' -> 0 ->> 'placedByName', 'guest')
   from jsonb_array_elements(public.get_open_tabs('f4f4f4f4-0000-0000-0000-000000000001')) t
   where t -> 'parcel' ->> 'customerName' = 'Nila'),
  'true:guest', 'a counter parcel is marked as such and its round has no staff name');
select is(
  (select (b ->> 'tableLabel') || ':' || (b ->> 'kind') || ':' || (b -> 'parcel' ->> 'customerName')
   from (select public.get_bill_for_print((select session_id from public.orders
         where request_id = 'f4900000-0000-0000-0000-000000000002')) b) x),
  'P2:takeaway:Karim', 'a parcel''s receipt names the parcel and the customer');
reset role;

select * from finish();
rollback;
