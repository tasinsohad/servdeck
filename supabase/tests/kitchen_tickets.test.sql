begin;
create extension if not exists pgtap with schema extensions;
select plan(14);

insert into auth.users (id, email) values
  ('f5000000-0000-0000-0000-0000000000a1', 'l3kt-mira@example.com'),
  ('f5000000-0000-0000-0000-0000000000a2', 'l3kt-wasim@example.com'),
  ('f5000000-0000-0000-0000-0000000000a3', 'l3kt-kabir@example.com');
insert into public.restaurants (id, name, slug) values
  ('f5f5f5f5-0000-0000-0000-000000000001', 'L3 Tickets Alpha', 'l3kt-alpha-test'),
  ('f5f5f5f5-0000-0000-0000-000000000002', 'L3 Tickets Beta', 'l3kt-beta-test');
update public.restaurants set max_tables = 30, max_staff = 15
where id in ('f5f5f5f5-0000-0000-0000-000000000001', 'f5f5f5f5-0000-0000-0000-000000000002');
insert into public.staff (id, restaurant_id, user_id, name, role, phone, is_owner) values
  ('f5100000-0000-0000-0000-0000000000a1', 'f5f5f5f5-0000-0000-0000-000000000001', 'f5000000-0000-0000-0000-0000000000a1', 'Ticket Mira', 'manager', null, true),
  ('f5100000-0000-0000-0000-0000000000a2', 'f5f5f5f5-0000-0000-0000-000000000001', 'f5000000-0000-0000-0000-0000000000a2', 'Ticket Wasim', 'waiter', '+8801977150002', false),
  ('f5100000-0000-0000-0000-0000000000a3', 'f5f5f5f5-0000-0000-0000-000000000001', 'f5000000-0000-0000-0000-0000000000a3', 'Ticket Kabir', 'kitchen', '+8801977150003', false);
insert into public.tables (id, restaurant_id, label, qr_code) values
  ('f5400000-0000-0000-0000-000000000001', 'f5f5f5f5-0000-0000-0000-000000000001', 'K1', 'f5f5f5f5f5f5f5f5f5f5f5f5f5f50001'),
  ('f5400000-0000-0000-0000-000000000002', 'f5f5f5f5-0000-0000-0000-000000000002', 'K2', 'f5f5f5f5f5f5f5f5f5f5f5f5f5f50002');
insert into public.table_sessions (id, restaurant_id, table_id) values
  ('f5500000-0000-0000-0000-000000000001', 'f5f5f5f5-0000-0000-0000-000000000001', 'f5400000-0000-0000-0000-000000000001'),
  ('f5500000-0000-0000-0000-000000000002', 'f5f5f5f5-0000-0000-0000-000000000002', 'f5400000-0000-0000-0000-000000000002');
-- O1 new, O2 preparing, O3 new but 40 minutes old, O4 ready, O5 Beta's, O6 new (for the manager)
insert into public.orders (id, restaurant_id, session_id, round_no, request_id, status, total, placed_at, accepted_at, eta_minutes) values
  ('f5600000-0000-0000-0000-000000000001', 'f5f5f5f5-0000-0000-0000-000000000001', 'f5500000-0000-0000-0000-000000000001', 1, 'f5900000-0000-0000-0000-000000000001', 'placed', 1000, now(), null, null),
  ('f5600000-0000-0000-0000-000000000002', 'f5f5f5f5-0000-0000-0000-000000000001', 'f5500000-0000-0000-0000-000000000001', 2, 'f5900000-0000-0000-0000-000000000002', 'accepted', 1000, now(), now(), 10),
  ('f5600000-0000-0000-0000-000000000003', 'f5f5f5f5-0000-0000-0000-000000000001', 'f5500000-0000-0000-0000-000000000001', 3, 'f5900000-0000-0000-0000-000000000003', 'placed', 1000, now() - interval '40 minutes', null, null),
  ('f5600000-0000-0000-0000-000000000004', 'f5f5f5f5-0000-0000-0000-000000000001', 'f5500000-0000-0000-0000-000000000001', 4, 'f5900000-0000-0000-0000-000000000004', 'ready', 1000, now(), now(), 10),
  ('f5600000-0000-0000-0000-000000000005', 'f5f5f5f5-0000-0000-0000-000000000002', 'f5500000-0000-0000-0000-000000000002', 1, 'f5900000-0000-0000-0000-000000000005', 'placed', 1000, now(), null, null),
  ('f5600000-0000-0000-0000-000000000006', 'f5f5f5f5-0000-0000-0000-000000000001', 'f5500000-0000-0000-0000-000000000001', 5, 'f5900000-0000-0000-0000-000000000006', 'placed', 1000, now(), null, null);

select ok(
  has_function_privilege('authenticated', 'public.claim_kitchen_ticket(uuid, text)', 'execute')
    and not has_function_privilege('anon', 'public.claim_kitchen_ticket(uuid, text)', 'execute'),
  'staff claim tickets; anon cannot');

set local role authenticated;
set local request.jwt.claims to '{"sub":"f5000000-0000-0000-0000-0000000000a2","role":"authenticated"}';
select throws_ok($$select public.claim_kitchen_ticket('f5600000-0000-0000-0000-000000000001', 'station-a')$$,
  '42501', 'not_allowed', 'waiters do not run printer stations');

set local request.jwt.claims to '{"sub":"f5000000-0000-0000-0000-0000000000a3","role":"authenticated"}';
select is(public.claim_kitchen_ticket('f5600000-0000-0000-0000-000000000001', 'station-a'), true, 'the first station prints the order');
select is(public.claim_kitchen_ticket('f5600000-0000-0000-0000-000000000001', 'station-b'), false, 'a second station does not');
select is(public.claim_kitchen_ticket('f5600000-0000-0000-0000-000000000001', 'station-a'), false,
  'the same station asking again does not print it twice');
reset role;
select is((select ticket_printed_by || ':' || (ticket_printed_at is not null) from public.orders
           where id = 'f5600000-0000-0000-0000-000000000001'), 'station-a:true', 'the claim records the station and the time');
set local role authenticated;
select is(public.claim_kitchen_ticket('f5600000-0000-0000-0000-000000000002', 'station-b'), true,
  'an order already being prepared that no station printed is printed (catching up)');
select is(public.claim_kitchen_ticket('f5600000-0000-0000-0000-000000000003', 'station-b'), false,
  'orders older than 30 minutes are not printed when a station catches up');
select is(public.claim_kitchen_ticket('f5600000-0000-0000-0000-000000000004', 'station-b'), false,
  'a ready order is past the kitchen: no ticket');
select throws_ok($$select public.claim_kitchen_ticket('f5600000-0000-0000-0000-000000000005', 'station-a')$$,
  '42501', 'not_allowed', 'another restaurant''s order is refused');
select throws_ok($$select public.claim_kitchen_ticket('f5600000-0000-0000-0000-000000000006', '')$$,
  '22023', 'invalid_device', 'a station needs a device id');
select throws_ok($$select public.claim_kitchen_ticket('f5600000-0000-0000-0000-0000000000ff', 'station-a')$$,
  'P0002', 'order_not_found', 'an unknown order');
select ok(
  (select (t -> 'orders' -> 0 ->> 'ticketPrintedAt') is not null and (t -> 'orders' -> 2 ->> 'ticketPrintedAt') is null
   from jsonb_array_elements(public.get_open_tabs('f5f5f5f5-0000-0000-0000-000000000001')) t),
  'open tabs tell the board which orders were printed');
set local request.jwt.claims to '{"sub":"f5000000-0000-0000-0000-0000000000a1","role":"authenticated"}';
select is(public.claim_kitchen_ticket('f5600000-0000-0000-0000-000000000006', 'station-m'), true, 'managers can run a station');
reset role;

select * from finish();
rollback;
