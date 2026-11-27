begin;
create extension if not exists pgtap with schema extensions;
select plan(37);

-- Fixtures (run as postgres, which bypasses RLS)
insert into auth.users (id, email) values
  ('60000000-0000-0000-0000-0000000000a1', 'pushrpc-maya@example.com'),
  ('60000000-0000-0000-0000-0000000000a2', 'pushrpc-moni@example.com'),
  ('60000000-0000-0000-0000-0000000000a3', 'pushrpc-mo@example.com'),
  ('60000000-0000-0000-0000-0000000000a4', 'pushrpc-wes@example.com'),
  ('60000000-0000-0000-0000-0000000000a5', 'pushrpc-wen@example.com'),
  ('60000000-0000-0000-0000-0000000000a6', 'pushrpc-wil@example.com'),
  ('60000000-0000-0000-0000-0000000000a7', 'pushrpc-kit@example.com'),
  ('60000000-0000-0000-0000-0000000000b1', 'pushrpc-ben@example.com');

insert into public.restaurants (id, name, slug) values
  ('6a6a6a6a-0000-0000-0000-000000000001', 'Push Alpha', 'pushrpc-alpha-test'),
  ('6b6b6b6b-0000-0000-0000-000000000002', 'Push Beta', 'pushrpc-beta-test');

insert into public.staff (id, restaurant_id, user_id, name, role, phone, is_owner, active, on_shift) values
  ('6c000000-0000-0000-0000-0000000000a1', '6a6a6a6a-0000-0000-0000-000000000001', '60000000-0000-0000-0000-0000000000a1', 'Push Maya', 'manager', null, true, true, false),
  ('6c000000-0000-0000-0000-0000000000a2', '6a6a6a6a-0000-0000-0000-000000000001', '60000000-0000-0000-0000-0000000000a2', 'Push Moni', 'manager', '+8801799960002', false, true, false),
  ('6c000000-0000-0000-0000-0000000000a3', '6a6a6a6a-0000-0000-0000-000000000001', '60000000-0000-0000-0000-0000000000a3', 'Push Mo', 'manager', '+8801799960003', false, false, false),
  ('6c000000-0000-0000-0000-0000000000a4', '6a6a6a6a-0000-0000-0000-000000000001', '60000000-0000-0000-0000-0000000000a4', 'Push Wes', 'waiter', '+8801799960004', false, true, true),
  ('6c000000-0000-0000-0000-0000000000a5', '6a6a6a6a-0000-0000-0000-000000000001', '60000000-0000-0000-0000-0000000000a5', 'Push Wen', 'waiter', '+8801799960005', false, true, false),
  ('6c000000-0000-0000-0000-0000000000a6', '6a6a6a6a-0000-0000-0000-000000000001', '60000000-0000-0000-0000-0000000000a6', 'Push Wil', 'waiter', '+8801799960006', false, false, true),
  ('6c000000-0000-0000-0000-0000000000a7', '6a6a6a6a-0000-0000-0000-000000000001', '60000000-0000-0000-0000-0000000000a7', 'Push Kit', 'kitchen', '+8801799960007', false, true, true),
  ('6c000000-0000-0000-0000-0000000000b1', '6b6b6b6b-0000-0000-0000-000000000002', '60000000-0000-0000-0000-0000000000b1', 'Push Ben', 'manager', null, true, true, false);

insert into public.tables (id, restaurant_id, label, qr_code) values
  ('6d000000-0000-0000-0000-000000000001', '6a6a6a6a-0000-0000-0000-000000000001', 'A1', 'aaaaaaaaaaaaaaaaaaaaaaaaaaaa7001'),
  ('6d000000-0000-0000-0000-000000000002', '6a6a6a6a-0000-0000-0000-000000000001', 'A2', 'aaaaaaaaaaaaaaaaaaaaaaaaaaaa7002'),
  ('6d000000-0000-0000-0000-000000000003', '6a6a6a6a-0000-0000-0000-000000000001', 'A3', 'aaaaaaaaaaaaaaaaaaaaaaaaaaaa7003'),
  ('6d000000-0000-0000-0000-000000000004', '6a6a6a6a-0000-0000-0000-000000000001', 'A4', 'aaaaaaaaaaaaaaaaaaaaaaaaaaaa7004');

-- Who may call what
select ok(
  has_function_privilege('authenticated', 'public.save_push_subscription(text, text, text)', 'execute')
    and has_function_privilege('authenticated', 'public.delete_push_subscription(text)', 'execute')
    and not has_function_privilege('anon', 'public.save_push_subscription(text, text, text)', 'execute')
    and not has_function_privilege('anon', 'public.delete_push_subscription(text)', 'execute'),
  'staff save and delete their own subscriptions');
select ok(
  has_function_privilege('service_role', 'public.push_recipients(uuid, text)', 'execute')
    and has_function_privilege('service_role', 'public.order_push_context(uuid)', 'execute')
    and not has_function_privilege('authenticated', 'public.push_recipients(uuid, text)', 'execute')
    and not has_function_privilege('authenticated', 'public.order_push_context(uuid)', 'execute')
    and not has_function_privilege('anon', 'public.push_recipients(uuid, text)', 'execute')
    and not has_function_privilege('anon', 'public.order_push_context(uuid)', 'execute'),
  'only the server reads push endpoints and order context');
select ok(
  has_function_privilege('authenticated', 'public.get_today_overview(uuid)', 'execute')
    and not has_function_privilege('anon', 'public.get_today_overview(uuid)', 'execute'),
  'the overview is for signed-in staff');

-- Saving subscriptions
set local role authenticated;
set local request.jwt.claims to '{"sub":"60000000-0000-0000-0000-0000000000a4","role":"authenticated"}';
select lives_ok(
  $$ select public.save_push_subscription('https://push.example.com/pushrpc-wes', 'p-wes', 'a-wes') $$,
  'a waiter saves this phone''s subscription');
reset role;
select is(
  (select staff_id || ':' || restaurant_id from public.push_subscriptions where endpoint = 'https://push.example.com/pushrpc-wes'),
  '6c000000-0000-0000-0000-0000000000a4:6a6a6a6a-0000-0000-0000-000000000001', 'it belongs to him and his restaurant');
set local role authenticated;
select throws_ok(
  $$ select public.save_push_subscription('http://push.example.com/plain', 'p', 'a') $$,
  '22023', 'invalid_subscription',
  'a subscription needs an https endpoint');
select throws_ok(
  $$ select public.save_push_subscription('https://push.example.com/pushrpc-nokeys', '', 'a') $$,
  '22023', 'invalid_subscription',
  'and its keys');
set local request.jwt.claims to '{"sub":"60000000-0000-0000-0000-0000000000a5","role":"authenticated"}';
select lives_ok(
  $$ select public.save_push_subscription('https://push.example.com/pushrpc-wen', 'p-wen', 'a-wen') $$,
  'another waiter saves his');
select lives_ok(
  $$ select public.save_push_subscription('https://push.example.com/pushrpc-shared', 'p-1', 'a-1') $$,
  'and one on a shared phone');
set local request.jwt.claims to '{"sub":"60000000-0000-0000-0000-0000000000a1","role":"authenticated"}';
select lives_ok(
  $$ select public.save_push_subscription('https://push.example.com/pushrpc-shared', 'p-2', 'a-2') $$,
  'signing in on the shared phone and enabling push moves its subscription');
reset role;
select is(
  (select staff_id || ':' || p256dh from public.push_subscriptions where endpoint = 'https://push.example.com/pushrpc-shared'),
  '6c000000-0000-0000-0000-0000000000a1:p-2', 'to the person now using it, with the new keys');
set local role authenticated;
set local request.jwt.claims to '{"sub":"60000000-0000-0000-0000-0000000000a4","role":"authenticated"}';
select lives_ok(
  $$ select public.delete_push_subscription('https://push.example.com/pushrpc-wen') $$,
  'deleting someone else''s subscription is not an error');
reset role;
select is(
  (select count(*)::int from public.push_subscriptions where endpoint = 'https://push.example.com/pushrpc-wen'),
  1, 'but deletes nothing');
set local role authenticated;
set local request.jwt.claims to '{"sub":"60000000-0000-0000-0000-0000000000a1","role":"authenticated"}';
select lives_ok(
  $$ select public.delete_push_subscription('https://push.example.com/pushrpc-shared') $$,
  'staff turn push off for their own phone');
reset role;
select is(
  (select count(*)::int from public.push_subscriptions where endpoint = 'https://push.example.com/pushrpc-shared'),
  0, 'and the subscription is gone');
set local role authenticated;
set local request.jwt.claims to '{"sub":"60000000-0000-0000-0000-0000000000a6","role":"authenticated"}';
select throws_ok(
  $$ select public.save_push_subscription('https://push.example.com/pushrpc-wil', 'p', 'a') $$,
  '42501', 'not_allowed',
  'a deactivated account cannot subscribe');
reset role;
set local request.jwt.claims to '{"role":"anon"}';
set local role anon;
select throws_ok(
  $$ select public.save_push_subscription('https://push.example.com/pushrpc-anon', 'p', 'a') $$,
  '42501', null,
  'anon cannot subscribe');
reset role;

insert into public.push_subscriptions (restaurant_id, staff_id, endpoint, p256dh, auth) values
  ('6a6a6a6a-0000-0000-0000-000000000001', '6c000000-0000-0000-0000-0000000000a1', 'https://push.example.com/pushrpc-maya', 'p-maya', 'a-maya'),
  ('6a6a6a6a-0000-0000-0000-000000000001', '6c000000-0000-0000-0000-0000000000a2', 'https://push.example.com/pushrpc-moni', 'p-moni', 'a-moni'),
  ('6a6a6a6a-0000-0000-0000-000000000001', '6c000000-0000-0000-0000-0000000000a3', 'https://push.example.com/pushrpc-mo', 'p-mo', 'a-mo'),
  ('6a6a6a6a-0000-0000-0000-000000000001', '6c000000-0000-0000-0000-0000000000a6', 'https://push.example.com/pushrpc-wil', 'p-wil', 'a-wil'),
  ('6a6a6a6a-0000-0000-0000-000000000001', '6c000000-0000-0000-0000-0000000000a7', 'https://push.example.com/pushrpc-kit', 'p-kit', 'a-kit'),
  ('6b6b6b6b-0000-0000-0000-000000000002', '6c000000-0000-0000-0000-0000000000b1', 'https://push.example.com/pushrpc-ben', 'p-ben', 'a-ben');

-- Who gets a push (service role, as src/lib/push/notify.ts asks)
set local request.jwt.claims to '{"role":"service_role"}';
set local role service_role;
select is(
  (select string_agg(e ->> 'endpoint', ',' order by e ->> 'endpoint')
   from jsonb_array_elements(public.push_recipients('6a6a6a6a-0000-0000-0000-000000000001', 'floor')) e),
  'https://push.example.com/pushrpc-wes', 'help calls go to the active waiters on shift');
select is(
  (select string_agg(e ->> 'endpoint', ',' order by e ->> 'endpoint')
   from jsonb_array_elements(public.push_recipients('6a6a6a6a-0000-0000-0000-000000000001', 'waiters')) e),
  'https://push.example.com/pushrpc-wes', 'and so do ready orders');
select is(
  public.push_recipients('6a6a6a6a-0000-0000-0000-000000000001', 'floor') #>> '{0,p256dh}'
    || ':' || (public.push_recipients('6a6a6a6a-0000-0000-0000-000000000001', 'floor') #>> '{0,auth}'),
  'p-wes:a-wes', 'with the keys the server encrypts for');
reset role;
update public.staff set on_shift = false where id = '6c000000-0000-0000-0000-0000000000a4';
set local role service_role;
select is(
  (select string_agg(e ->> 'endpoint', ',' order by e ->> 'endpoint')
   from jsonb_array_elements(public.push_recipients('6a6a6a6a-0000-0000-0000-000000000001', 'floor')) e),
  'https://push.example.com/pushrpc-maya,https://push.example.com/pushrpc-moni',
  'with no waiter on shift, help calls go to the active managers');
select is(
  public.push_recipients('6a6a6a6a-0000-0000-0000-000000000001', 'waiters'),
  '[]'::jsonb, 'ready orders go to waiters on shift only');
select is(
  (select string_agg(e ->> 'endpoint', ',')
   from jsonb_array_elements(public.push_recipients('6b6b6b6b-0000-0000-0000-000000000002', 'floor')) e),
  'https://push.example.com/pushrpc-ben', 'each restaurant hears only about its own calls');
reset role;
update public.restaurants set status = 'suspended' where id = '6a6a6a6a-0000-0000-0000-000000000001';
set local role service_role;
select is(
  public.push_recipients('6a6a6a6a-0000-0000-0000-000000000001', 'floor'),
  '[]'::jsonb, 'a suspended restaurant gets no pushes');
reset role;
update public.restaurants set status = 'active' where id = '6a6a6a6a-0000-0000-0000-000000000001';
set local role service_role;
select throws_ok(
  $$ select public.push_recipients('6a6a6a6a-0000-0000-0000-000000000001', 'everyone') $$,
  '22023', 'invalid_audience',
  'only the two audiences exist');
reset role;

-- Today: A1 open with a ready order and two calls; A2 paid today; A3 paid yesterday (Dhaka); A4 closed unpaid today
do $$
begin
  perform set_config('test.day', (date_trunc('day', now() at time zone 'Asia/Dhaka') at time zone 'Asia/Dhaka')::text, true);
end
$$;
insert into public.table_sessions (id, restaurant_id, table_id, status, opened_at, closed_at, paid) values
  ('6e000000-0000-0000-0000-000000000001', '6a6a6a6a-0000-0000-0000-000000000001', '6d000000-0000-0000-0000-000000000001', 'open', now(), null, false),
  ('6e000000-0000-0000-0000-000000000002', '6a6a6a6a-0000-0000-0000-000000000001', '6d000000-0000-0000-0000-000000000002', 'closed', now(), now(), true),
  ('6e000000-0000-0000-0000-000000000003', '6a6a6a6a-0000-0000-0000-000000000001', '6d000000-0000-0000-0000-000000000003', 'closed',
   current_setting('test.day')::timestamptz - interval '3 hours', current_setting('test.day')::timestamptz - interval '1 minute', true),
  ('6e000000-0000-0000-0000-000000000004', '6a6a6a6a-0000-0000-0000-000000000001', '6d000000-0000-0000-0000-000000000004', 'closed', now(), now(), false);
insert into public.orders (id, restaurant_id, session_id, round_no, request_id, status, total, placed_at,
                           accepted_at, eta_minutes, ready_at, served_at, rejected_at, reject_reason) values
  ('6e100000-0000-0000-0000-000000000001', '6a6a6a6a-0000-0000-0000-000000000001', '6e000000-0000-0000-0000-000000000001', 1,
   '6e900000-0000-0000-0000-000000000001', 'ready', 25000, now(), now(), 10, now(), null, null, null),
  ('6e100000-0000-0000-0000-000000000002', '6a6a6a6a-0000-0000-0000-000000000001', '6e000000-0000-0000-0000-000000000002', 1,
   '6e900000-0000-0000-0000-000000000002', 'served', 12000, now(), now(), 10, now(), now(), null, null),
  ('6e100000-0000-0000-0000-000000000003', '6a6a6a6a-0000-0000-0000-000000000001', '6e000000-0000-0000-0000-000000000002', 2,
   '6e900000-0000-0000-0000-000000000003', 'rejected', 5000, now(), null, null, null, null, now(), 'Out of stock'),
  ('6e100000-0000-0000-0000-000000000004', '6a6a6a6a-0000-0000-0000-000000000001', '6e000000-0000-0000-0000-000000000003', 1,
   '6e900000-0000-0000-0000-000000000004', 'served', 30000, current_setting('test.day')::timestamptz - interval '2 hours',
   current_setting('test.day')::timestamptz - interval '2 hours', 10, current_setting('test.day')::timestamptz - interval '2 hours',
   current_setting('test.day')::timestamptz - interval '2 hours', null, null),
  ('6e100000-0000-0000-0000-000000000005', '6a6a6a6a-0000-0000-0000-000000000001', '6e000000-0000-0000-0000-000000000004', 1,
   '6e900000-0000-0000-0000-000000000005', 'rejected', 8000, now(), null, null, null, null, now(), 'Prank');
insert into public.help_calls (restaurant_id, session_id, table_id, type, status, created_at, claimed_by, claimed_at,
                               escalated_at, escalation_count) values
  ('6a6a6a6a-0000-0000-0000-000000000001', '6e000000-0000-0000-0000-000000000001', '6d000000-0000-0000-0000-000000000001',
   'waiter', 'open', now() - interval '3 minutes', null, null, now(), 1),
  ('6a6a6a6a-0000-0000-0000-000000000001', '6e000000-0000-0000-0000-000000000001', '6d000000-0000-0000-0000-000000000001',
   'bill', 'claimed', now() - interval '1 minute', '6c000000-0000-0000-0000-0000000000a4', now(), null, 0);
update public.staff set on_shift = true where id = '6c000000-0000-0000-0000-0000000000a4';

-- What the server needs to push "order ready"
set local role service_role;
select is(
  (select c ->> 'tableLabel' || ':' || (c ->> 'roundNo') || ':' || (c ->> 'status')
   from (select public.order_push_context('6e100000-0000-0000-0000-000000000001') as c) x),
  'A1:1:ready', 'an order''s table, round and status');
select ok(
  public.order_push_context('00000000-0000-0000-0000-000000000000') is null,
  'nothing for an unknown order');
reset role;
set local role authenticated;
set local request.jwt.claims to '{"sub":"60000000-0000-0000-0000-0000000000a4","role":"authenticated"}';
select throws_ok(
  $$ select public.push_recipients('6a6a6a6a-0000-0000-0000-000000000001', 'floor') $$,
  '42501', null,
  'staff cannot read the team''s endpoints through the server function');

-- Maya, manager at Alpha
set local request.jwt.claims to '{"sub":"60000000-0000-0000-0000-0000000000a1","role":"authenticated"}';
do $$
begin
  perform set_config('test.ov', public.get_today_overview('6a6a6a6a-0000-0000-0000-000000000001')::text, true);
end
$$;
select is(current_setting('test.ov')::jsonb ->> 'ordersToday', '2', 'orders today leave out rejected ones and yesterday''s');
select is(current_setting('test.ov')::jsonb ->> 'revenueToday', '12000', 'revenue is the paid tabs closed today, without rejected rounds');
select is(
  (current_setting('test.ov')::jsonb ->> 'paidTabsToday') || ':' || (current_setting('test.ov')::jsonb ->> 'unpaidTabsToday')
    || ':' || (current_setting('test.ov')::jsonb ->> 'openTabs'),
  '1:1:1', 'one paid table, one closed without payment, one still open');
select is(jsonb_array_length(current_setting('test.ov')::jsonb -> 'calls'), 2, 'open and claimed calls are listed');
select is(
  (select count(*)::int from jsonb_array_elements(current_setting('test.ov')::jsonb -> 'calls') c
   where (c ->> 'escalationCount')::int > 0),
  1, 'with the escalated one flagged');
select is(
  (select string_agg((s ->> 'name') || ':' || (s ->> 'onShift') || ':' || (s ->> 'pushDevices'), ',' order by s ->> 'name')
   from jsonb_array_elements(current_setting('test.ov')::jsonb -> 'staff') s),
  'Push Maya:false:1,Push Moni:false:1,Push Wen:false:1,Push Wes:true:1',
  'active waiters and managers with their shift and push devices');
select ok(
  (current_setting('test.ov')::jsonb ->> 'dayStart')::timestamptz
    = date_trunc('day', now() at time zone 'Asia/Dhaka') at time zone 'Asia/Dhaka',
  'today starts at midnight in Bangladesh');

-- Ben, manager at Beta
set local request.jwt.claims to '{"sub":"60000000-0000-0000-0000-0000000000b1","role":"authenticated"}';
select is(
  (select (o ->> 'revenueToday') || ':' || jsonb_array_length(o -> 'staff') || ':' || jsonb_array_length(o -> 'calls')
   from (select public.get_today_overview('6a6a6a6a-0000-0000-0000-000000000001') as o) x),
  '0:0:0', 'another restaurant''s manager sees none of it');
reset role;
set local request.jwt.claims to '{"role":"anon"}';
set local role anon;
select throws_ok(
  $$ select public.get_today_overview('6a6a6a6a-0000-0000-0000-000000000001') $$,
  '42501', null,
  'anon cannot read the overview');
reset role;

select * from finish();
rollback;
