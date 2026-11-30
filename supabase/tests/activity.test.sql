begin;
create extension if not exists pgtap with schema extensions;
select plan(18);

-- Fixtures
insert into auth.users (id, email) values
  ('b9000000-0000-0000-0000-0000000000a1', 'p9act-mona@example.com'),
  ('b9000000-0000-0000-0000-0000000000a2', 'p9act-wasi@example.com');
insert into public.restaurants (id, name, slug) values
  ('b9b9b9b9-0000-0000-0000-000000000001', 'P9 Activity Cafe', 'p9act-cafe-test');
insert into public.staff (id, restaurant_id, user_id, name, role, phone, is_owner) values
  ('b9100000-0000-0000-0000-0000000000a1', 'b9b9b9b9-0000-0000-0000-000000000001', 'b9000000-0000-0000-0000-0000000000a1', 'Act Mona', 'manager', null, true),
  ('b9100000-0000-0000-0000-0000000000a2', 'b9b9b9b9-0000-0000-0000-000000000001', 'b9000000-0000-0000-0000-0000000000a2', 'Act Wasi', 'waiter', '+8801977900002', false);

-- 1. Privileges
select ok(
  not has_table_privilege('anon', 'public.activity_log', 'select, insert, update, delete')
    and not has_table_privilege('authenticated', 'public.activity_log', 'select, insert, update, delete')
    and not has_table_privilege('service_role', 'public.activity_log', 'select, insert, update, delete')
    and not has_table_privilege('authenticated', 'public.usage_events', 'select, insert, update, delete')
    and not has_table_privilege('authenticated', 'public.usage_daily', 'select, insert, update, delete'),
  'nobody reads or writes activity/usage tables directly');
select ok(
  has_function_privilege('service_role', 'public.record_activity(uuid, text, uuid, text, text, text, text, uuid, text, jsonb, text)', 'execute')
    and not has_function_privilege('authenticated', 'public.record_activity(uuid, text, uuid, text, text, text, text, uuid, text, jsonb, text)', 'execute')
    and has_function_privilege('service_role', 'public.ingest_usage_events(uuid, text, text, jsonb, uuid, text, uuid, text)', 'execute')
    and not has_function_privilege('authenticated', 'public.ingest_usage_events(uuid, text, text, jsonb, uuid, text, uuid, text)', 'execute'),
  'only the server logs non-row actions and ingests usage batches');

-- 2. Manager menu/table/staff triggers record the signed-in staff actor
set local role authenticated;
set local request.jwt.claims to '{"sub":"b9000000-0000-0000-0000-0000000000a1","role":"authenticated"}';
reset role;

-- Simulate authenticated inserts via postgres while JWT claims identify the manager
set local request.jwt.claims to '{"sub":"b9000000-0000-0000-0000-0000000000a1","role":"authenticated"}';
insert into public.menu_categories (id, restaurant_id, name_en) values
  ('b9500000-0000-0000-0000-000000000001', 'b9b9b9b9-0000-0000-0000-000000000001', 'Mains');
insert into public.menu_items (id, restaurant_id, category_id, name_en, price) values
  ('b9600000-0000-0000-0000-000000000001', 'b9b9b9b9-0000-0000-0000-000000000001', 'b9500000-0000-0000-0000-000000000001', 'Biryani', 25000);
update public.menu_items set available = false, price = 28000 where id = 'b9600000-0000-0000-0000-000000000001';
insert into public.tables (id, restaurant_id, label, qr_code) values
  ('b9400000-0000-0000-0000-000000000001', 'b9b9b9b9-0000-0000-0000-000000000001', 'T1', 'b9b9b9b9b9b9b9b9b9b9b9b9b9b90001');
update public.tables set active = false where id = 'b9400000-0000-0000-0000-000000000001';
update public.staff set active = false where id = 'b9100000-0000-0000-0000-0000000000a2';
update public.restaurants set default_wait_minutes = 25 where id = 'b9b9b9b9-0000-0000-0000-000000000001';
set local request.jwt.claims to '{}';

select ok(
  exists (select 1 from public.activity_log where action = 'menu.dish.create' and staff_name = 'Act Mona' and target_label = 'Biryani')
    and exists (select 1 from public.activity_log where action = 'menu.dish.sold_out' and target_id = 'b9600000-0000-0000-0000-000000000001')
    and exists (select 1 from public.activity_log where action = 'menu.dish.update' and details->'after'->>'price' = '28000')
    and exists (select 1 from public.activity_log where action = 'table.disable' and target_label = 'Table T1')
    and exists (select 1 from public.activity_log where action = 'staff.deactivate' and details->'after'->>'active' = 'false')
    and exists (select 1 from public.activity_log where action = 'settings.update' and details->'after'->>'defaultWaitMinutes' = '25'),
  'menu, table, staff and settings changes record the staff member and before/after');

select ok(
  not exists (select 1 from public.activity_log where restaurant_id = 'b9b9b9b9-0000-0000-0000-000000000001' and details::text like '%01977900002%'),
  'staff phone numbers never appear in activity details');

-- 3. Guest order, kitchen transitions, discount, and payment
update public.tables set active = true where id = 'b9400000-0000-0000-0000-000000000001';
insert into public.table_sessions (id, restaurant_id, table_id) values
  ('b9700000-0000-0000-0000-000000000001', 'b9b9b9b9-0000-0000-0000-000000000001', 'b9400000-0000-0000-0000-000000000001');
insert into public.orders (id, restaurant_id, session_id, round_no, request_id, order_no, status, total) values
  ('b9800000-0000-0000-0000-000000000001', 'b9b9b9b9-0000-0000-0000-000000000001', 'b9700000-0000-0000-0000-000000000001', 1, 'b9810000-0000-0000-0000-000000000001', 42, 'placed', 28000);

select is(
  (select actor || ':' || target_label from public.activity_log
   where action = 'order.place' and target_id = 'b9800000-0000-0000-0000-000000000001'),
  'guest:Order #42 · Table T1', 'a guest order records actor = guest and Table label');

set local request.jwt.claims to '{"sub":"b9000000-0000-0000-0000-0000000000a2","role":"authenticated"}';
update public.orders set status = 'accepted', eta_minutes = 15, accepted_at = now() where id = 'b9800000-0000-0000-0000-000000000001';
update public.orders set status = 'ready', ready_at = now() where id = 'b9800000-0000-0000-0000-000000000001';
update public.orders set status = 'served', served_at = now() where id = 'b9800000-0000-0000-0000-000000000001';
update public.table_sessions set discount_kind = 'amount', discount_value = 3000, discount_reason = 'VIP', discount_by = 'b9100000-0000-0000-0000-0000000000a1'
where id = 'b9700000-0000-0000-0000-000000000001';
insert into public.bills (id, restaurant_id, session_id, request_id, bill_no, subtotal, discount_amount, total, closed_by) values
  ('b9900000-0000-0000-0000-000000000001', 'b9b9b9b9-0000-0000-0000-000000000001', 'b9700000-0000-0000-0000-000000000001', 'b9910000-0000-0000-0000-000000000001', 12, 28000, 3000, 25000, 'b9100000-0000-0000-0000-0000000000a2');
insert into public.bill_payments (bill_id, restaurant_id, method, amount, recorded_by) values
  ('b9900000-0000-0000-0000-000000000001', 'b9b9b9b9-0000-0000-0000-000000000001', 'cash', 25000, 'b9100000-0000-0000-0000-0000000000a2');
insert into public.help_calls (id, restaurant_id, session_id, table_id, type) values
  ('b9a00000-0000-0000-0000-000000000001', 'b9b9b9b9-0000-0000-0000-000000000001', 'b9700000-0000-0000-0000-000000000001', 'b9400000-0000-0000-0000-000000000001', 'waiter');
update public.help_calls set status = 'claimed', claimed_by = 'b9100000-0000-0000-0000-0000000000a2', claimed_at = now()
where id = 'b9a00000-0000-0000-0000-000000000001';
set local request.jwt.claims to '{}';

select ok(
  exists (select 1 from public.activity_log where action = 'order.accept' and staff_name = 'Act Wasi' and target_id = 'b9800000-0000-0000-0000-000000000001')
    and exists (select 1 from public.activity_log where action = 'order.ready' and target_id = 'b9800000-0000-0000-0000-000000000001')
    and exists (select 1 from public.activity_log where action = 'order.served' and staff_name = 'Act Wasi')
    and exists (select 1 from public.activity_log where action = 'bill.discount' and details->>'reason' = 'VIP')
    and exists (select 1 from public.activity_log where action = 'bill.pay' and (details->>'total')::int = 25000)
    and exists (select 1 from public.activity_log where action = 'bill.payment' and details->>'method' = 'cash')
    and exists (select 1 from public.activity_log where action = 'help_call.create' and actor = 'guest')
    and exists (select 1 from public.activity_log where action = 'help_call.receive' and staff_name = 'Act Wasi'),
  'order status steps, discounts, bills, payments and help calls all log cleanly');

-- 4. Rolled-back mutation writes nothing to activity_log
do $$
begin
  insert into public.tables (id, restaurant_id, label, qr_code) values
    ('b9400000-0000-0000-0000-000000000099', 'b9b9b9b9-0000-0000-0000-000000000001', 'RollbackT', 'b9b9b9b9b9b9b9b9b9b9b9b9b9b90099');
  raise exception 'force_rollback';
exception when others then
  null;
end
$$;
select is(
  (select count(*)::int from public.activity_log where target_label = 'Table RollbackT'),
  0, 'a rolled-back write leaves no activity row');

-- 5. Usage ingestion & rate limiting
set local role service_role;
set local request.jwt.claims to '{"role":"service_role"}';
select is(
  public.ingest_usage_events(
    'b9b9b9b9-0000-0000-0000-000000000001', 'staff', 'visit-p9-1',
    '[{"kind":"page_view","name":"Live","path":"/app/live"},{"kind":"tap","name":"live.take_payment","path":"/app/live"},{"kind":"bogus","name":"skip","path":"/"}]'::jsonb,
    'b9100000-0000-0000-0000-0000000000a2', 'waiter', null, 'Phone · Android (Chrome)'),
  2, 'valid events are ingested and unknown event kinds are skipped');

select lives_ok(
  $$ select public.record_activity('b9b9b9b9-0000-0000-0000-000000000001', 'staff', 'b9100000-0000-0000-0000-0000000000a2',
     'Act Wasi', 'waiter', 'auth.login', 'auth', 'b9100000-0000-0000-0000-0000000000a2', 'Act Wasi', '{}'::jsonb, 'Phone · Android') $$,
  'record_activity logs non-row server actions');
reset role;

-- Cap at 120 events per minute per visit
insert into public.usage_events (restaurant_id, visit_id, actor, kind, name, path)
select 'b9b9b9b9-0000-0000-0000-000000000001', 'visit-p9-flood', 'guest', 'tap', 'Spam', '/t/1'
from generate_series(1, 120);
set local role service_role;
select is(
  public.ingest_usage_events('b9b9b9b9-0000-0000-0000-000000000001', 'guest', 'visit-p9-flood',
    '[{"kind":"tap","name":"More","path":"/t/1"}]'::jsonb),
  0, 'visits exceeding 120 events in 1 minute are dropped');
reset role;

-- 6. Rollup and retention (usage 180d, activity 2y)
insert into public.usage_events (restaurant_id, at, visit_id, actor, kind, name, path) values
  ('b9b9b9b9-0000-0000-0000-000000000001', now() - interval '181 days', 'visit-old', 'guest', 'page_view', 'Menu', '/t/1'),
  ('b9b9b9b9-0000-0000-0000-000000000001', now() - interval '10 days', 'visit-recent', 'guest', 'page_view', 'Menu', '/t/1');
insert into public.activity_log (restaurant_id, at, actor, action, target_type, target_label) values
  ('b9b9b9b9-0000-0000-0000-000000000001', now() - interval '731 days', 'guest', 'order.place', 'order', 'Old Order'),
  ('b9b9b9b9-0000-0000-0000-000000000001', now() - interval '5 days', 'guest', 'order.place', 'order', 'Recent Order');

select ok((public.rollup_and_prune_activity()->>'rolledGroups')::int >= 1, 'nightly rollup runs');
-- Running twice should not double count usage_daily
select is((public.rollup_and_prune_activity()->>'rolledGroups')::int, 0, 'rollup is idempotent on already rolled-up rows');

select is(
  (select events from public.usage_daily
   where restaurant_id = 'b9b9b9b9-0000-0000-0000-000000000001'
     and day = ((now() - interval '10 days') at time zone 'Asia/Dhaka')::date
     and name = 'Menu' and actor_key = 'guest'),
  1, 'usage_daily keeps exact rolled-up counts');

select is(
  (select count(*)::int from public.usage_events where visit_id = 'visit-old')
    || ':' || (select count(*)::int from public.usage_events where visit_id = 'visit-recent'),
  '0:1', 'retention deletes usage events older than 180 days while keeping newer ones');

select is(
  (select count(*)::int from public.activity_log where target_label = 'Old Order')
    || ':' || (select count(*)::int from public.activity_log where target_label = 'Recent Order'),
  '0:1', 'retention deletes activity rows older than 2 years while keeping newer ones');

select ok(
  exists (select 1 from public.usage_daily
          where restaurant_id = 'b9b9b9b9-0000-0000-0000-000000000001'
            and day = ((now() - interval '181 days') at time zone 'Asia/Dhaka')::date
            and name = 'Menu'),
  'usage_daily survives usage_events retention permanently');

-- Cascade delete safety check: deleting a restaurant removes all child rows without trigger FK error
select lives_ok(
  $$ delete from public.restaurants where id = 'b9b9b9b9-0000-0000-0000-000000000001' $$,
  'deleting a restaurant cascades cleanly through activity triggers');

-- Assert remaining counts & sanity check
select ok(
  exists (select 1 from cron.job where jobname = 'servdeck-activity-rollup'),
  'the nightly rollup and retention cron job is scheduled');

select * from finish();
rollback;
