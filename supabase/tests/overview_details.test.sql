begin;
create extension if not exists pgtap with schema extensions;
select plan(12);

insert into auth.users (id, email) values
  ('a1000000-0000-0000-0000-0000000000a1', 'ovd-maya@example.com'),
  ('a1000000-0000-0000-0000-0000000000b1', 'ovd-ben@example.com');
insert into public.restaurants (id, name, slug) values
  ('a2000000-0000-0000-0000-000000000001', 'Ovd Alpha', 'ovd-alpha-test'),
  ('a2000000-0000-0000-0000-000000000002', 'Ovd Beta', 'ovd-beta-test');
insert into public.staff (id, restaurant_id, user_id, name, role, phone, is_owner, active, on_shift) values
  ('a3000000-0000-0000-0000-0000000000a1', 'a2000000-0000-0000-0000-000000000001', 'a1000000-0000-0000-0000-0000000000a1', 'Ovd Maya', 'manager', null, true, true, false),
  ('a3000000-0000-0000-0000-0000000000b1', 'a2000000-0000-0000-0000-000000000002', 'a1000000-0000-0000-0000-0000000000b1', 'Ovd Ben', 'manager', null, true, true, false);
insert into public.tables (id, restaurant_id, label, qr_code) values
  ('a4000000-0000-0000-0000-000000000001', 'a2000000-0000-0000-0000-000000000001', 'A1', 'aaaaaaaaaaaaaaaaaaaaaaaaaaaa8001'),
  ('a4000000-0000-0000-0000-000000000002', 'a2000000-0000-0000-0000-000000000001', 'A2', 'aaaaaaaaaaaaaaaaaaaaaaaaaaaa8002'),
  ('a4000000-0000-0000-0000-000000000003', 'a2000000-0000-0000-0000-000000000002', 'B1', 'aaaaaaaaaaaaaaaaaaaaaaaaaaaa8003');

select set_config('test.day',
  (date_trunc('day', now() at time zone 'Asia/Dhaka') at time zone 'Asia/Dhaka')::text, true);

-- A1: paid tab today (two rounds, 4 dishes, one rejected round). A2: closed unpaid today. B1: another restaurant's tab.
insert into public.table_sessions (id, restaurant_id, table_id, status, opened_at, closed_at, paid) values
  ('a5000000-0000-0000-0000-000000000001', 'a2000000-0000-0000-0000-000000000001', 'a4000000-0000-0000-0000-000000000001', 'closed', now(), now(), true),
  ('a5000000-0000-0000-0000-000000000002', 'a2000000-0000-0000-0000-000000000001', 'a4000000-0000-0000-0000-000000000002', 'closed', now(), now() - interval '1 second', false),
  ('a5000000-0000-0000-0000-000000000003', 'a2000000-0000-0000-0000-000000000002', 'a4000000-0000-0000-0000-000000000003', 'closed', now(), now(), true);
insert into public.orders (id, restaurant_id, session_id, round_no, request_id, status, total, placed_at,
                           accepted_at, eta_minutes, ready_at, served_at, rejected_at, reject_reason) values
  ('a6000000-0000-0000-0000-000000000001', 'a2000000-0000-0000-0000-000000000001', 'a5000000-0000-0000-0000-000000000001', 1,
   'a9000000-0000-0000-0000-000000000001', 'served', 30000, now(), now(), 10, now(), now(), null, null),
  ('a6000000-0000-0000-0000-000000000002', 'a2000000-0000-0000-0000-000000000001', 'a5000000-0000-0000-0000-000000000001', 2,
   'a9000000-0000-0000-0000-000000000002', 'served', 10000, now(), now(), 10, now(), now(), null, null),
  ('a6000000-0000-0000-0000-000000000003', 'a2000000-0000-0000-0000-000000000001', 'a5000000-0000-0000-0000-000000000001', 3,
   'a9000000-0000-0000-0000-000000000003', 'rejected', 99900, now(), null, null, null, null, now(), 'Out of stock'),
  ('a6000000-0000-0000-0000-000000000004', 'a2000000-0000-0000-0000-000000000001', 'a5000000-0000-0000-0000-000000000002', 1,
   'a9000000-0000-0000-0000-000000000004', 'served', 8000, now(), now(), 10, now(), now(), null, null),
  ('a6000000-0000-0000-0000-000000000005', 'a2000000-0000-0000-0000-000000000001', 'a5000000-0000-0000-0000-000000000002', 2,
   'a9000000-0000-0000-0000-000000000005', 'served', 2000,
   current_setting('test.day')::timestamptz - interval '2 hours', now(), 10, now(), now(), null, null),
  ('a6000000-0000-0000-0000-000000000006', 'a2000000-0000-0000-0000-000000000002', 'a5000000-0000-0000-0000-000000000003', 1,
   'a9000000-0000-0000-0000-000000000006', 'served', 77700, now(), now(), 10, now(), now(), null, null);
insert into public.order_items (restaurant_id, order_id, name_snapshot_en, unit_price_snapshot, qty) values
  ('a2000000-0000-0000-0000-000000000001', 'a6000000-0000-0000-0000-000000000001', 'Kacchi', 12000, 2),
  ('a2000000-0000-0000-0000-000000000001', 'a6000000-0000-0000-0000-000000000001', 'Borhani', 3000, 2),
  ('a2000000-0000-0000-0000-000000000001', 'a6000000-0000-0000-0000-000000000002', 'Borhani', 3000, 1),
  ('a2000000-0000-0000-0000-000000000001', 'a6000000-0000-0000-0000-000000000002', 'Lassi', 4000, 1),
  ('a2000000-0000-0000-0000-000000000001', 'a6000000-0000-0000-0000-000000000002', 'Rice', 2000, 1),
  ('a2000000-0000-0000-0000-000000000001', 'a6000000-0000-0000-0000-000000000002', 'Salad', 1000, 1),
  ('a2000000-0000-0000-0000-000000000001', 'a6000000-0000-0000-0000-000000000003', 'Ghost', 1000, 9),
  ('a2000000-0000-0000-0000-000000000001', 'a6000000-0000-0000-0000-000000000004', 'Tea', 8000, 1),
  ('a2000000-0000-0000-0000-000000000002', 'a6000000-0000-0000-0000-000000000006', 'Beta Secret', 77700, 1);

set local role authenticated;
set local request.jwt.claims to '{"sub":"a1000000-0000-0000-0000-0000000000a1","role":"authenticated"}';
do $$
begin
  perform set_config('test.ov', public.get_today_overview('a2000000-0000-0000-0000-000000000001')::text, true);
end
$$;
select is(current_setting('test.ov')::jsonb ->> 'ordersToday', '3', 'orders today leave out rejected and yesterday');
select is(current_setting('test.ov')::jsonb ->> 'ordersYesterday', '1', 'yesterday''s orders are counted in Dhaka time');
select is(current_setting('test.ov')::jsonb ->> 'avgTicketToday', '40000', 'average ticket is paid revenue over paid tabs');
select is(jsonb_array_length(current_setting('test.ov')::jsonb -> 'closedTabs'), 2, 'two tabs closed today');
select is(current_setting('test.ov')::jsonb -> 'closedTabs' -> 0 ->> 'tableLabel', 'A1', 'newest closed first');
select is((current_setting('test.ov')::jsonb -> 'closedTabs' -> 0 ->> 'total')::int, 40000, 'a tab''s total leaves out rejected rounds');
select is(current_setting('test.ov')::jsonb -> 'closedTabs' -> 0 ->> 'rounds', '2', 'rounds leave out rejected');
select is(
  current_setting('test.ov')::jsonb -> 'closedTabs' -> 0 ->> 'items',
  'Borhani (3), Kacchi (2), Lassi (1), +2 more',
  'items: top three by quantity, then the rest counted');
select is(current_setting('test.ov')::jsonb -> 'closedTabs' -> 1 ->> 'paid', 'false', 'an unpaid tab is marked so');
select is(current_setting('test.ov')::jsonb -> 'closedTabs' -> 1 ->> 'items', 'Tea (1)', 'a short tab lists its dishes');
select is(
  (select count(*)::int from jsonb_array_elements(current_setting('test.ov')::jsonb -> 'closedTabs') t
   where t::text like '%Beta%' or t::text like '%B1%'),
  0, 'another restaurant''s tabs never appear');
set local request.jwt.claims to '{"sub":"a1000000-0000-0000-0000-0000000000b1","role":"authenticated"}';
select is(
  jsonb_array_length(public.get_today_overview('a2000000-0000-0000-0000-000000000001') -> 'closedTabs'),
  0, 'another restaurant''s manager sees none of this one''s tabs');
reset role;

select * from finish();
rollback;
