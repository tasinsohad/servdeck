begin;
create extension if not exists pgtap with schema extensions;
select plan(21);

-- Fixtures (run as postgres, which bypasses RLS)
insert into auth.users (id, email) values
  ('70000000-0000-0000-0000-0000000000a1', 'ordextra-mia@example.com'),
  ('70000000-0000-0000-0000-0000000000a2', 'ordextra-kit@example.com'),
  ('70000000-0000-0000-0000-0000000000a3', 'ordextra-kip@example.com'),
  ('70000000-0000-0000-0000-0000000000a4', 'ordextra-wes@example.com'),
  ('70000000-0000-0000-0000-0000000000b1', 'ordextra-bea@example.com');

insert into public.restaurants (id, name, slug) values
  ('7a7a7a7a-0000-0000-0000-000000000001', 'Extra Alpha', 'ordextra-alpha-test'),
  ('7b7b7b7b-0000-0000-0000-000000000002', 'Extra Beta', 'ordextra-beta-test');

insert into public.staff (id, restaurant_id, user_id, name, role, phone, is_owner, active) values
  ('7c000000-0000-0000-0000-0000000000a1', '7a7a7a7a-0000-0000-0000-000000000001', '70000000-0000-0000-0000-0000000000a1', 'Extra Mia', 'manager', null, true, true),
  ('7c000000-0000-0000-0000-0000000000a2', '7a7a7a7a-0000-0000-0000-000000000001', '70000000-0000-0000-0000-0000000000a2', 'Extra Kit', 'kitchen', '+8801799970002', false, true),
  ('7c000000-0000-0000-0000-0000000000a3', '7a7a7a7a-0000-0000-0000-000000000001', '70000000-0000-0000-0000-0000000000a3', 'Extra Kip', 'kitchen', '+8801799970003', false, false),
  ('7c000000-0000-0000-0000-0000000000a4', '7a7a7a7a-0000-0000-0000-000000000001', '70000000-0000-0000-0000-0000000000a4', 'Extra Wes', 'waiter', '+8801799970004', false, true),
  ('7c000000-0000-0000-0000-0000000000b1', '7b7b7b7b-0000-0000-0000-000000000002', '70000000-0000-0000-0000-0000000000b1', 'Extra Bea', 'kitchen', '+8801799970011', false, true);

insert into public.tables (id, restaurant_id, label, qr_code) values
  ('7d000000-0000-0000-0000-000000000001', '7a7a7a7a-0000-0000-0000-000000000001', 'A1', 'aaaaaaaaaaaaaaaaaaaaaaaaaaaa8001'),
  ('7d000000-0000-0000-0000-000000000002', '7a7a7a7a-0000-0000-0000-000000000001', 'A2', 'aaaaaaaaaaaaaaaaaaaaaaaaaaaa8002'),
  ('7d000000-0000-0000-0000-000000000003', '7a7a7a7a-0000-0000-0000-000000000001', 'A3', 'aaaaaaaaaaaaaaaaaaaaaaaaaaaa8003');

insert into public.menu_categories (id, restaurant_id, name_en) values
  ('7f000000-0000-0000-0000-000000000001', '7a7a7a7a-0000-0000-0000-000000000001', 'Drinks');
insert into public.menu_items (id, restaurant_id, category_id, name_en, price) values
  ('7e000000-0000-0000-0000-000000000001', '7a7a7a7a-0000-0000-0000-000000000001', '7f000000-0000-0000-0000-000000000001', 'Mango Lassi', 12000);

-- Order size (service role, as placeOrder calls it)
set local request.jwt.claims to '{"role":"service_role"}';
set local role service_role;
select throws_ok(
  $$ select public.place_order('aaaaaaaaaaaaaaaaaaaaaaaaaaaa8001', '7a000000-0000-0000-0000-000000000009',
     (select jsonb_agg(jsonb_build_object('itemId', '7e000000-0000-0000-0000-000000000001', 'nameEn', 'Mango Lassi',
        'nameBn', '', 'unitPrice', 12000, 'qty', 1, 'note', '', 'options', '[]'::jsonb))
      from generate_series(1, 51))) $$,
  '22023', 'invalid_lines',
  'an order of 51 lines is refused');
select is(
  public.place_order('aaaaaaaaaaaaaaaaaaaaaaaaaaaa8001', '7a000000-0000-0000-0000-000000000001',
    (select jsonb_agg(jsonb_build_object('itemId', '7e000000-0000-0000-0000-000000000001', 'nameEn', 'Mango Lassi',
       'nameBn', '', 'unitPrice', 12000, 'qty', 1, 'note', '', 'options', '[]'::jsonb))
     from generate_series(1, 50))) ->> 'status',
  'placed', 'an order of 50 lines is placed');
reset role;
select is(
  (select count(*)::int from public.order_items i join public.orders o on o.id = i.order_id
   where o.request_id = '7a000000-0000-0000-0000-000000000001'),
  50, 'with all 50 lines');
update public.orders set placed_at = now() - interval '1 minute' where request_id = '7a000000-0000-0000-0000-000000000001';
set local role service_role;
do $$
begin
  perform public.place_order('aaaaaaaaaaaaaaaaaaaaaaaaaaaa8001', '7a000000-0000-0000-0000-000000000002',
    '[{"itemId":"7e000000-0000-0000-0000-000000000001","nameEn":"Mango Lassi","nameBn":"","unitPrice":12000,"qty":1,"note":"","options":[]}]');
end
$$;
reset role;
do $$
begin
  perform set_config('test.round1', (select id::text from public.orders where request_id = '7a000000-0000-0000-0000-000000000001'), true);
  perform set_config('test.round2', (select id::text from public.orders where request_id = '7a000000-0000-0000-0000-000000000002'), true);
end
$$;

-- Kit, kitchen at Alpha
set local role authenticated;
set local request.jwt.claims to '{"sub":"70000000-0000-0000-0000-0000000000a2","role":"authenticated"}';
select throws_ok(
  $$ select public.accept_order(current_setting('test.round1')::uuid, 0) $$,
  '22023', 'invalid_eta',
  'an ETA of 0 minutes is refused');
select throws_ok(
  $$ select public.reject_order(current_setting('test.round2')::uuid, repeat('x', 141)) $$,
  '22023', 'invalid_reason',
  'a reason over 140 characters is refused');
select lives_ok(
  $$ select public.reject_order(current_setting('test.round2')::uuid, repeat('x', 140)) $$,
  'a reason of exactly 140 characters is kept');

-- Bea, kitchen at Beta, and Kip, a deactivated cook at Alpha
set local request.jwt.claims to '{"sub":"70000000-0000-0000-0000-0000000000b1","role":"authenticated"}';
select throws_ok(
  $$ select public.reject_order(current_setting('test.round1')::uuid, 'Not ours') $$,
  '42501', 'not_allowed',
  'another restaurant''s kitchen cannot reject this order');
set local request.jwt.claims to '{"sub":"70000000-0000-0000-0000-0000000000a2","role":"authenticated"}';
select lives_ok(
  $$ select public.accept_order(current_setting('test.round1')::uuid, 10) $$,
  'the kitchen accepts it');
set local request.jwt.claims to '{"sub":"70000000-0000-0000-0000-0000000000b1","role":"authenticated"}';
select throws_ok(
  $$ select public.mark_order_ready(current_setting('test.round1')::uuid) $$,
  '42501', 'not_allowed',
  'another restaurant''s kitchen cannot mark it ready');
set local request.jwt.claims to '{"sub":"70000000-0000-0000-0000-0000000000a3","role":"authenticated"}';
select throws_ok(
  $$ select public.mark_order_ready(current_setting('test.round1')::uuid) $$,
  '42501', 'not_allowed',
  'a deactivated cook cannot mark orders ready');
select throws_ok(
  $$ select public.reject_order(current_setting('test.round1')::uuid, 'Closing') $$,
  '42501', 'not_allowed',
  'nor reject them');
set local request.jwt.claims to '{"sub":"70000000-0000-0000-0000-0000000000a2","role":"authenticated"}';
select lives_ok(
  $$ select public.mark_order_ready(current_setting('test.round1')::uuid) $$,
  'the kitchen marks it ready');
set local request.jwt.claims to '{"sub":"70000000-0000-0000-0000-0000000000b1","role":"authenticated"}';
select throws_ok(
  $$ select public.mark_order_served(current_setting('test.round1')::uuid) $$,
  '42501', 'not_allowed',
  'another restaurant cannot serve it');
set local request.jwt.claims to '{"sub":"70000000-0000-0000-0000-0000000000a3","role":"authenticated"}';
select throws_ok(
  $$ select public.mark_order_served(current_setting('test.round1')::uuid) $$,
  '42501', 'not_allowed',
  'nor can a deactivated cook');
set local request.jwt.claims to '{"sub":"70000000-0000-0000-0000-0000000000a4","role":"authenticated"}';
select lives_ok(
  $$ select public.mark_order_served(current_setting('test.round1')::uuid) $$,
  'a waiter serves it');
reset role; -- close_session is internal since 20261203000120: run it as the owner, with the caller's claims
select lives_ok(
  $$ select public.close_session((select session_id from public.orders where id = current_setting('test.round1')::uuid)) $$,
  'and marks the table paid');
set local role authenticated;
reset role;

-- A closed tab is gone for the customer
set local request.jwt.claims to '{"role":"anon"}';
set local role anon;
select is(
  public.get_tab_by_qr('aaaaaaaaaaaaaaaaaaaaaaaaaaaa8001') -> 'tab',
  'null'::jsonb, 'a closed tab is no longer shown to customers');
reset role;

-- Inactive table, suspended restaurant
update public.tables set active = false where id = '7d000000-0000-0000-0000-000000000003';
set local request.jwt.claims to '{"role":"service_role"}';
set local role service_role;
select throws_ok(
  $$ select public.place_order('aaaaaaaaaaaaaaaaaaaaaaaaaaaa8003', '7a000000-0000-0000-0000-000000000003',
     '[{"itemId":"7e000000-0000-0000-0000-000000000001","nameEn":"Mango Lassi","nameBn":"","unitPrice":12000,"qty":1,"note":"","options":[]}]') $$,
  'P0001', 'table_inactive',
  'a disabled table takes no orders');
reset role;
set local request.jwt.claims to '{"role":"anon"}';
set local role anon;
select ok(public.get_tab_by_qr('aaaaaaaaaaaaaaaaaaaaaaaaaaaa8003') is null, 'and shows no tab');
reset role;
update public.restaurants set status = 'suspended' where id = '7a7a7a7a-0000-0000-0000-000000000001';
set local request.jwt.claims to '{"role":"service_role"}';
set local role service_role;
select throws_ok(
  $$ select public.place_order('aaaaaaaaaaaaaaaaaaaaaaaaaaaa8002', '7a000000-0000-0000-0000-000000000004',
     '[{"itemId":"7e000000-0000-0000-0000-000000000001","nameEn":"Mango Lassi","nameBn":"","unitPrice":12000,"qty":1,"note":"","options":[]}]') $$,
  'P0001', 'table_inactive',
  'a suspended restaurant takes no orders');
reset role;
set local request.jwt.claims to '{"role":"anon"}';
set local role anon;
select ok(public.get_tab_by_qr('aaaaaaaaaaaaaaaaaaaaaaaaaaaa8002') is null, 'and shows no tab');
reset role;

select * from finish();
rollback;
