begin;
create extension if not exists pgtap with schema extensions;
select plan(68);

-- Fixtures (run as postgres, which bypasses RLS)
insert into auth.users (id, email) values
  ('50000000-0000-0000-0000-0000000000a1', 'helprpc-mina@example.com'),
  ('50000000-0000-0000-0000-0000000000a2', 'helprpc-wali@example.com'),
  ('50000000-0000-0000-0000-0000000000a3', 'helprpc-wafi@example.com'),
  ('50000000-0000-0000-0000-0000000000a4', 'helprpc-wren@example.com'),
  ('50000000-0000-0000-0000-0000000000a5', 'helprpc-kai@example.com'),
  ('50000000-0000-0000-0000-0000000000b1', 'helprpc-bo@example.com');

insert into public.restaurants (id, name, slug) values
  ('5a5a5a5a-0000-0000-0000-000000000001', 'Help Alpha', 'helprpc-alpha-test'),
  ('5b5b5b5b-0000-0000-0000-000000000002', 'Help Beta', 'helprpc-beta-test');

insert into public.staff (id, restaurant_id, user_id, name, role, phone, is_owner, active) values
  ('5c000000-0000-0000-0000-0000000000a1', '5a5a5a5a-0000-0000-0000-000000000001', '50000000-0000-0000-0000-0000000000a1', 'Help Mina', 'manager', null, true, true),
  ('5c000000-0000-0000-0000-0000000000a2', '5a5a5a5a-0000-0000-0000-000000000001', '50000000-0000-0000-0000-0000000000a2', 'Help Wali', 'waiter', '+8801799950002', false, true),
  ('5c000000-0000-0000-0000-0000000000a3', '5a5a5a5a-0000-0000-0000-000000000001', '50000000-0000-0000-0000-0000000000a3', 'Help Wafi', 'waiter', '+8801799950003', false, true),
  ('5c000000-0000-0000-0000-0000000000a4', '5a5a5a5a-0000-0000-0000-000000000001', '50000000-0000-0000-0000-0000000000a4', 'Help Wren', 'waiter', '+8801799950004', false, false),
  ('5c000000-0000-0000-0000-0000000000a5', '5a5a5a5a-0000-0000-0000-000000000001', '50000000-0000-0000-0000-0000000000a5', 'Help Kai', 'kitchen', '+8801799950005', false, true),
  ('5c000000-0000-0000-0000-0000000000b1', '5b5b5b5b-0000-0000-0000-000000000002', '50000000-0000-0000-0000-0000000000b1', 'Help Bo', 'manager', null, true, true);

insert into public.tables (id, restaurant_id, label, qr_code, active) values
  ('5d000000-0000-0000-0000-000000000001', '5a5a5a5a-0000-0000-0000-000000000001', 'A1', 'aaaaaaaaaaaaaaaaaaaaaaaaaaaa6001', true),
  ('5d000000-0000-0000-0000-000000000002', '5a5a5a5a-0000-0000-0000-000000000001', 'A2', 'aaaaaaaaaaaaaaaaaaaaaaaaaaaa6002', true),
  ('5d000000-0000-0000-0000-000000000003', '5a5a5a5a-0000-0000-0000-000000000001', 'A3', 'aaaaaaaaaaaaaaaaaaaaaaaaaaaa6003', false),
  ('5d000000-0000-0000-0000-000000000004', '5a5a5a5a-0000-0000-0000-000000000001', 'A4', 'aaaaaaaaaaaaaaaaaaaaaaaaaaaa6004', true),
  ('5d000000-0000-0000-0000-000000000005', '5b5b5b5b-0000-0000-0000-000000000002', 'B1', 'bbbbbbbbbbbbbbbbbbbbbbbbbbbb6001', true);

insert into public.menu_categories (id, restaurant_id, name_en) values
  ('5f000000-0000-0000-0000-000000000001', '5a5a5a5a-0000-0000-0000-000000000001', 'Drinks');
insert into public.menu_items (id, restaurant_id, category_id, name_en, price) values
  ('5e000000-0000-0000-0000-000000000001', '5a5a5a5a-0000-0000-0000-000000000001', '5f000000-0000-0000-0000-000000000001', 'Mango Lassi', 12000);

-- Who may call what
select ok(
  not has_function_privilege('anon', 'public.call_help(text, text)', 'execute')
    and not has_function_privilege('authenticated', 'public.call_help(text, text)', 'execute')
    and has_function_privilege('service_role', 'public.call_help(text, text)', 'execute'),
  'only the server (service role) records help calls');
select ok(
  not has_function_privilege('anon', 'public.claim_help_call(uuid)', 'execute')
    and not has_function_privilege('anon', 'public.complete_help_call(uuid)', 'execute')
    and not has_function_privilege('anon', 'public.set_my_on_shift(boolean)', 'execute')
    and not has_function_privilege('anon', 'public.close_session_unpaid(uuid)', 'execute')
    and not has_function_privilege('anon', 'public.get_active_help_calls(uuid)', 'execute')
    and has_function_privilege('authenticated', 'public.claim_help_call(uuid)', 'execute')
    and has_function_privilege('authenticated', 'public.complete_help_call(uuid)', 'execute')
    and has_function_privilege('authenticated', 'public.set_my_on_shift(boolean)', 'execute')
    and has_function_privilege('authenticated', 'public.close_session_unpaid(uuid)', 'execute')
    and has_function_privilege('authenticated', 'public.get_active_help_calls(uuid)', 'execute'),
  'staff RPCs are for signed-in users only');
select ok(
  not has_function_privilege('anon', 'public.join_or_open_tab(uuid, uuid)', 'execute')
    and not has_function_privilege('authenticated', 'public.join_or_open_tab(uuid, uuid)', 'execute')
    and not has_function_privilege('service_role', 'public.join_or_open_tab(uuid, uuid)', 'execute'),
  'the join-or-open-tab helper is internal');
select ok(
  has_function_privilege('anon', 'public.get_tab_by_qr(text)', 'execute')
    and has_function_privilege('service_role', 'public.place_order(text, uuid, jsonb)', 'execute')
    and not has_function_privilege('authenticated', 'public.place_order(text, uuid, jsonb)', 'execute')
    and not has_function_privilege('anon', 'public.confirm_order(uuid)', 'execute')
    and not has_function_privilege('anon', 'public.close_session(uuid)', 'execute'),
  're-created functions keep their grants');

-- A help call opens a tab without an order (service role, as callHelp does)
set local request.jwt.claims to '{"role":"service_role"}';
set local role service_role;
select is(
  public.call_help('aaaaaaaaaaaaaaaaaaaaaaaaaaaa6001', 'waiter') #>> '{call,status}',
  'open', 'a customer calls a waiter');
reset role;
select is(
  (select count(*)::int from public.table_sessions
   where table_id = '5d000000-0000-0000-0000-000000000001' and status = 'open' and confirmed_at is null),
  1, 'the call opened an unconfirmed tab');
select is(
  (select count(*)::int from public.orders o join public.table_sessions s on s.id = o.session_id
   where s.table_id = '5d000000-0000-0000-0000-000000000001'),
  0, 'with no orders in it');
set local role service_role;
select is(
  public.call_help('aaaaaaaaaaaaaaaaaaaaaaaaaaaa6001', 'waiter') ->> 'duplicate',
  'true', 'calling the same way again is not a new call');
select is(
  (public.call_help('aaaaaaaaaaaaaaaaaaaaaaaaaaaa6001', 'waiter') #>> '{call,id}')::uuid,
  (select id from public.help_calls where table_id = '5d000000-0000-0000-0000-000000000001' and type = 'waiter'),
  'it returns the call that is already open');
select throws_ok(
  $$ select public.call_help('aaaaaaaaaaaaaaaaaaaaaaaaaaaa6001', 'water') $$,
  'P0001', 'help_too_soon',
  'another call within 20 seconds is refused');
reset role;
update public.help_calls set created_at = now() - interval '30 seconds'
  where table_id = '5d000000-0000-0000-0000-000000000001';
set local role service_role;
select is(
  public.call_help('aaaaaaaaaaaaaaaaaaaaaaaaaaaa6001', 'water') #>> '{call,type}',
  'water', 'after 20 seconds a different request goes through');
reset role;
select is(
  (select count(distinct session_id)::int from public.help_calls where table_id = '5d000000-0000-0000-0000-000000000001'),
  1, 'on the same tab');
set local role service_role;
select throws_ok(
  $$ select public.call_help('aaaaaaaaaaaaaaaaaaaaaaaaaaaa6001', 'coffee') $$,
  '22023', 'invalid_type',
  'only waiter, bill and water calls exist');
select throws_ok(
  $$ select public.call_help('aaaaaaaaaaaaaaaaaaaaaaaaaaaa6003', 'waiter') $$,
  'P0001', 'table_inactive',
  'a disabled table cannot call');
select throws_ok(
  $$ select public.call_help('ffffffffffffffffffffffffffffffff', 'waiter') $$,
  'P0001', 'table_inactive',
  'nor an unknown code');
reset role;
update public.restaurants set ordering_paused = true where id = '5a5a5a5a-0000-0000-0000-000000000001';
set local role service_role;
select is(
  public.call_help('aaaaaaaaaaaaaaaaaaaaaaaaaaaa6002', 'bill') #>> '{call,status}',
  'open', 'help calls still work while ordering is paused');
reset role;
update public.help_calls set created_at = now() - interval '1 minute'
  where table_id = '5d000000-0000-0000-0000-000000000002';
update public.restaurants set ordering_paused = false, status = 'suspended'
  where id = '5a5a5a5a-0000-0000-0000-000000000001';
set local role service_role;
select throws_ok(
  $$ select public.call_help('aaaaaaaaaaaaaaaaaaaaaaaaaaaa6004', 'waiter') $$,
  'P0001', 'table_inactive',
  'a suspended restaurant takes no calls');
reset role;
update public.restaurants set status = 'active' where id = '5a5a5a5a-0000-0000-0000-000000000001';

-- At most 6 calls per tab in 10 minutes: A1's two calls finish and four more finished calls fill the window.
update public.help_calls set status = 'done', done_at = now(), created_at = now() - interval '1 minute'
  where table_id = '5d000000-0000-0000-0000-000000000001';
insert into public.help_calls (restaurant_id, session_id, table_id, type, status, created_at, done_at)
select '5a5a5a5a-0000-0000-0000-000000000001', s.id, s.table_id, 'water', 'done', now() - interval '2 minutes', now()
from public.table_sessions s, generate_series(1, 4)
where s.table_id = '5d000000-0000-0000-0000-000000000001' and s.status = 'open';
set local role service_role;
select throws_ok(
  $$ select public.call_help('aaaaaaaaaaaaaaaaaaaaaaaaaaaa6001', 'bill') $$,
  'P0001', 'help_rate_limited',
  'a tab cannot call more than 6 times in 10 minutes');
reset role;
update public.help_calls set created_at = now() - interval '11 minutes', done_at = now() - interval '11 minutes'
  where table_id = '5d000000-0000-0000-0000-000000000001';
set local role service_role;
select is(
  public.call_help('aaaaaaaaaaaaaaaaaaaaaaaaaaaa6001', 'bill') #>> '{call,status}',
  'open', 'calls older than 10 minutes no longer count');

-- An order joins the tab the help call opened
select is(
  public.place_order('aaaaaaaaaaaaaaaaaaaaaaaaaaaa6001', '5a000000-0000-0000-0000-000000000001',
    '[{"itemId":"5e000000-0000-0000-0000-000000000001","nameEn":"Mango Lassi","nameBn":"","unitPrice":12000,"qty":1,"note":"","options":[]}]'
  ) ->> 'status',
  'placed', 'an order at a table with a help-call tab is placed');
reset role;
select is(
  (select o.session_id from public.orders o where o.request_id = '5a000000-0000-0000-0000-000000000001'),
  (select s.id from public.table_sessions s where s.table_id = '5d000000-0000-0000-0000-000000000001' and s.status = 'open'),
  'into the tab the help call opened');
select ok(
  (select confirmed_at is not null from public.table_sessions
   where table_id = '5d000000-0000-0000-0000-000000000001' and status = 'open'),
  'which the order confirmed (confirm-first-order is off)');
update public.restaurants set confirm_first_order = true where id = '5a5a5a5a-0000-0000-0000-000000000001';
set local role service_role;
select is(
  public.place_order('aaaaaaaaaaaaaaaaaaaaaaaaaaaa6002', '5a000000-0000-0000-0000-000000000002',
    '[{"itemId":"5e000000-0000-0000-0000-000000000001","nameEn":"Mango Lassi","nameBn":"","unitPrice":12000,"qty":1,"note":"","options":[]}]'
  ) ->> 'status',
  'pending_confirm', 'with confirm-first-order on, the first order of a help-call tab still waits for a waiter');
reset role;
update public.restaurants set confirm_first_order = false where id = '5a5a5a5a-0000-0000-0000-000000000001';

-- The customer sees the tab's calls
set local request.jwt.claims to '{"role":"anon"}';
set local role anon;
select is(
  jsonb_array_length(public.get_tab_by_qr('aaaaaaaaaaaaaaaaaaaaaaaaaaaa6001') #> '{tab,calls}'),
  1, 'the customer sees the open call, not old finished ones');
select is(
  public.get_tab_by_qr('aaaaaaaaaaaaaaaaaaaaaaaaaaaa6001') #>> '{tab,calls,0,type}',
  'bill', 'with its type');
select throws_ok(
  $$ select id from public.help_calls $$,
  '42501', null,
  'anon cannot read help calls');
reset role;

-- Ids for roles that cannot see the rows through RLS
do $$
begin
  perform set_config('test.a1_call', (select id::text from public.help_calls
    where table_id = '5d000000-0000-0000-0000-000000000001' and type = 'bill'), true);
  perform set_config('test.a2_call', (select id::text from public.help_calls
    where table_id = '5d000000-0000-0000-0000-000000000002' and type = 'bill'), true);
end
$$;

-- Kai, kitchen at Alpha
set local role authenticated;
set local request.jwt.claims to '{"sub":"50000000-0000-0000-0000-0000000000a5","role":"authenticated"}';
select throws_ok(
  $$ select public.claim_help_call(current_setting('test.a1_call')::uuid) $$,
  '42501', 'not_allowed',
  'the kitchen does not take help calls');

-- Wali, waiter at Alpha
set local request.jwt.claims to '{"sub":"50000000-0000-0000-0000-0000000000a2","role":"authenticated"}';
select is(
  jsonb_array_length(public.get_active_help_calls('5a5a5a5a-0000-0000-0000-000000000001')),
  2, 'a waiter sees the restaurant''s unfinished calls');
select is(
  public.get_active_help_calls('5a5a5a5a-0000-0000-0000-000000000001') #>> '{0,tableLabel}',
  'A2', 'oldest first, labelled by table');
select lives_ok(
  $$ select public.claim_help_call(current_setting('test.a1_call')::uuid) $$,
  'a waiter takes a call');
reset role;
select is(
  (select status::text || ':' || claimed_by || ':' || (claimed_at is not null)
   from public.help_calls where id = current_setting('test.a1_call')::uuid),
  'claimed:5c000000-0000-0000-0000-0000000000a2:true', 'it records who took it and when');
set local role authenticated;
select throws_ok(
  $$ select public.claim_help_call(current_setting('test.a1_call')::uuid) $$,
  'P0001', 'call_not_open',
  'the first waiter to tap wins');
reset role;
set local request.jwt.claims to '{"role":"anon"}';
set local role anon;
select is(
  public.get_tab_by_qr('aaaaaaaaaaaaaaaaaaaaaaaaaaaa6001') #>> '{tab,calls,0,status}',
  'claimed', 'the customer sees that someone is on the way');
reset role;

-- Wren (deactivated) and Bo (another restaurant)
set local role authenticated;
set local request.jwt.claims to '{"sub":"50000000-0000-0000-0000-0000000000a4","role":"authenticated"}';
select throws_ok(
  $$ select public.claim_help_call(current_setting('test.a2_call')::uuid) $$,
  '42501', 'not_allowed',
  'a deactivated waiter cannot take calls');
set local request.jwt.claims to '{"sub":"50000000-0000-0000-0000-0000000000b1","role":"authenticated"}';
select throws_ok(
  $$ select public.claim_help_call(current_setting('test.a2_call')::uuid) $$,
  '42501', 'not_allowed',
  'another restaurant cannot take this restaurant''s calls');
select throws_ok(
  $$ select public.complete_help_call(current_setting('test.a1_call')::uuid) $$,
  '42501', 'not_allowed',
  'nor finish them');
select is(
  public.get_active_help_calls('5a5a5a5a-0000-0000-0000-000000000001'),
  '[]'::jsonb, 'nor list them');

-- Wali finishes his call
set local request.jwt.claims to '{"sub":"50000000-0000-0000-0000-0000000000a2","role":"authenticated"}';
select throws_ok(
  $$ select public.complete_help_call(current_setting('test.a2_call')::uuid) $$,
  'P0001', 'call_not_claimed',
  'a waiter takes a call before finishing it');
select lives_ok(
  $$ select public.complete_help_call(current_setting('test.a1_call')::uuid) $$,
  'the waiter on the call finishes it');
reset role;
select is(
  (select status::text || ':' || (done_at is not null) from public.help_calls where id = current_setting('test.a1_call')::uuid),
  'done:true', 'it is done, with the time');
set local role authenticated;
select throws_ok(
  $$ select public.complete_help_call(current_setting('test.a1_call')::uuid) $$,
  'P0001', 'call_finished',
  'a finished call stays finished');
reset role;
set local request.jwt.claims to '{"role":"anon"}';
set local role anon;
select is(
  public.get_tab_by_qr('aaaaaaaaaaaaaaaaaaaaaaaaaaaa6001') #>> '{tab,calls,0,status}',
  'done', 'the customer still sees the finished call for two minutes');
reset role;
update public.help_calls set done_at = now() - interval '3 minutes' where id = current_setting('test.a1_call')::uuid;
set local role anon;
select is(
  jsonb_array_length(public.get_tab_by_qr('aaaaaaaaaaaaaaaaaaaaaaaaaaaa6001') #> '{tab,calls}'),
  0, 'and then no longer');
reset role;

-- A call someone else took
insert into public.help_calls (restaurant_id, session_id, table_id, type, status, claimed_by, claimed_at)
select '5a5a5a5a-0000-0000-0000-000000000001', s.id, s.table_id, 'water', 'claimed', '5c000000-0000-0000-0000-0000000000a2', now()
from public.table_sessions s where s.table_id = '5d000000-0000-0000-0000-000000000001' and s.status = 'open';
do $$
begin
  perform set_config('test.a1_water', (select id::text from public.help_calls
    where table_id = '5d000000-0000-0000-0000-000000000001' and type = 'water' and status = 'claimed'), true);
end
$$;
set local role authenticated;
set local request.jwt.claims to '{"sub":"50000000-0000-0000-0000-0000000000a3","role":"authenticated"}';
select throws_ok(
  $$ select public.complete_help_call(current_setting('test.a1_water')::uuid) $$,
  'P0001', 'call_not_yours',
  'another waiter cannot finish a call someone else took');
set local request.jwt.claims to '{"sub":"50000000-0000-0000-0000-0000000000a1","role":"authenticated"}';
select lives_ok(
  $$ select public.complete_help_call(current_setting('test.a1_water')::uuid) $$,
  'a manager can finish any call');
select lives_ok(
  $$ select public.complete_help_call(current_setting('test.a2_call')::uuid) $$,
  'including one nobody took yet');
reset role;
select is(
  (select status::text || ':' || coalesce(claimed_by::text, 'nobody') from public.help_calls
   where id = current_setting('test.a2_call')::uuid),
  'done:nobody', 'without claiming it');

-- On shift
set local role authenticated;
set local request.jwt.claims to '{"sub":"50000000-0000-0000-0000-0000000000a2","role":"authenticated"}';
select lives_ok(
  $$ select public.set_my_on_shift(true) $$,
  'a waiter goes on shift');
reset role;
select is(
  (select string_agg(name || ':' || on_shift, ',' order by name) from public.staff
   where restaurant_id = '5a5a5a5a-0000-0000-0000-000000000001' and role = 'waiter'),
  'Help Wafi:false,Help Wali:true,Help Wren:false', 'only their own row changes');
set local role authenticated;
select throws_ok(
  $$ select public.set_my_on_shift(null) $$,
  '22023', 'invalid_on_shift',
  'on or off, nothing else');
set local request.jwt.claims to '{"sub":"50000000-0000-0000-0000-0000000000a4","role":"authenticated"}';
select throws_ok(
  $$ select public.set_my_on_shift(true) $$,
  '42501', 'not_allowed',
  'a deactivated account cannot go on shift');
reset role;
set local request.jwt.claims to '{"role":"anon"}';
set local role anon;
select throws_ok(
  $$ select public.set_my_on_shift(true) $$,
  '42501', null,
  'anon cannot');
reset role;

-- Closing without payment (A2: one pending order, which is rejected)
insert into public.help_calls (restaurant_id, session_id, table_id, type)
select '5a5a5a5a-0000-0000-0000-000000000001', s.id, s.table_id, 'water'
from public.table_sessions s where s.table_id = '5d000000-0000-0000-0000-000000000002' and s.status = 'open';
set local role authenticated;
set local request.jwt.claims to '{"sub":"50000000-0000-0000-0000-0000000000a1","role":"authenticated"}';
select lives_ok(
  $$ select public.reject_order((select id from public.orders where request_id = '5a000000-0000-0000-0000-000000000002'), 'Prank order') $$,
  'the manager rejects the only order of table A2');
reset role; -- close_session is internal since 20261203000120: run it as the owner, with the caller's claims
select throws_ok(
  $$ select public.close_session((select id from public.table_sessions
     where table_id = '5d000000-0000-0000-0000-000000000002' and status = 'open')) $$,
  'P0001', 'tab_nothing_to_pay',
  'a tab with nothing to pay is not marked paid');
set local role authenticated;
set local request.jwt.claims to '{"sub":"50000000-0000-0000-0000-0000000000a2","role":"authenticated"}';
select lives_ok(
  $$ select public.close_session_unpaid((select id from public.table_sessions
     where table_id = '5d000000-0000-0000-0000-000000000002' and status = 'open')) $$,
  'a waiter closes it without payment');
reset role;
select is(
  (select status::text || ':' || paid || ':' || closed_by from public.table_sessions
   where table_id = '5d000000-0000-0000-0000-000000000002'),
  'closed:false:5c000000-0000-0000-0000-0000000000a2', 'closed, unpaid, by that waiter');
select is(
  (select string_agg(type::text || ':' || status::text, ',' order by type) from public.help_calls
   where table_id = '5d000000-0000-0000-0000-000000000002'),
  'bill:done,water:cancelled', 'its open call is cancelled');

-- An empty tab (A4) and the payable check (A1)
set local request.jwt.claims to '{"role":"service_role"}';
set local role service_role;
select is(
  public.call_help('aaaaaaaaaaaaaaaaaaaaaaaaaaaa6004', 'waiter') #>> '{call,status}',
  'open', 'a call at A4 opens an empty tab');
reset role;
set local role authenticated;
set local request.jwt.claims to '{"sub":"50000000-0000-0000-0000-0000000000a2","role":"authenticated"}';
select throws_ok(
  $$ select public.close_session_unpaid((select id from public.table_sessions
     where table_id = '5d000000-0000-0000-0000-000000000001' and status = 'open')) $$,
  'P0001', 'tab_has_payable_orders',
  'a tab with a placed order needs payment');
set local request.jwt.claims to '{"sub":"50000000-0000-0000-0000-0000000000a5","role":"authenticated"}';
select throws_ok(
  $$ select public.close_session_unpaid((select id from public.table_sessions
     where table_id = '5d000000-0000-0000-0000-000000000004' and status = 'open')) $$,
  '42501', 'not_allowed',
  'the kitchen does not close tabs');
set local request.jwt.claims to '{"sub":"50000000-0000-0000-0000-0000000000a2","role":"authenticated"}';
select lives_ok(
  $$ select public.close_session_unpaid((select id from public.table_sessions
     where table_id = '5d000000-0000-0000-0000-000000000004' and status = 'open')) $$,
  'an empty tab closes without payment');
reset role;
select is(
  (select status::text from public.help_calls where table_id = '5d000000-0000-0000-0000-000000000004'),
  'cancelled', 'and its call is cancelled');
set local role authenticated;
select throws_ok(
  $$ select public.claim_help_call((select id from public.help_calls where table_id = '5d000000-0000-0000-0000-000000000004')) $$,
  'P0001', 'call_not_open',
  'a cancelled call cannot be taken');
reset role;

-- A paid close cancels open calls too (A1: its order is served)
update public.orders
set status = 'served', accepted_at = now(), eta_minutes = 10, ready_at = now(), served_at = now()
where request_id = '5a000000-0000-0000-0000-000000000001';
insert into public.help_calls (restaurant_id, session_id, table_id, type)
select '5a5a5a5a-0000-0000-0000-000000000001', s.id, s.table_id, 'waiter'
from public.table_sessions s where s.table_id = '5d000000-0000-0000-0000-000000000001' and s.status = 'open';
reset role; -- close_session is internal since 20261203000120: run it as the owner, with the caller's claims
select lives_ok(
  $$ select public.close_session((select id from public.table_sessions
     where table_id = '5d000000-0000-0000-0000-000000000001' and status = 'open')) $$,
  'a paid close works as before');
reset role;
select is(
  (select s.paid || ':' || (select count(*) from public.help_calls c where c.session_id = s.id and c.status in ('open', 'claimed'))
   from public.table_sessions s where s.table_id = '5d000000-0000-0000-0000-000000000001'),
  'true:0', 'the tab is paid and none of its calls is left open');

-- A customer can call again even after a waiter picked up the prior call without selecting Done (A4 opens a fresh tab)
set local request.jwt.claims to '{"role":"service_role"}';
set local role service_role;
do $$
begin
  perform set_config(
    'test.a4_recheck',
    public.call_help('aaaaaaaaaaaaaaaaaaaaaaaaaaaa6004', 'waiter') #>> '{call,id}',
    true
  );
end
$$;
reset role;
set local role authenticated;
set local request.jwt.claims to '{"sub":"50000000-0000-0000-0000-0000000000a2","role":"authenticated"}';
select lives_ok(
  $$ select public.claim_help_call(current_setting('test.a4_recheck')::uuid) $$,
  'waiter picks up the first A4 call');
reset role;
update public.help_calls set created_at = now() - interval '30 seconds' where id = current_setting('test.a4_recheck')::uuid;
set local role service_role;
select is(
  public.call_help('aaaaaaaaaaaaaaaaaaaaaaaaaaaa6004', 'waiter') ->> 'duplicate',
  'false', 'calling again after a waiter claimed without Done opens a new call');
reset role;
select is(
  (select status::text from public.help_calls where id = current_setting('test.a4_recheck')::uuid),
  'done', 'the earlier claimed call is finished cleanly');

select * from finish();
rollback;
