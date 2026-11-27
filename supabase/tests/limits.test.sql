begin;
create extension if not exists pgtap with schema extensions;
select plan(15);

-- Fixtures (run as postgres, which bypasses RLS)
insert into auth.users (id, email) values
  ('c6000000-0000-0000-0000-0000000000a1', 'p6limit-mona@example.com'),
  ('c6000000-0000-0000-0000-0000000000a2', 'p6limit-wasi@example.com'),
  ('c6000000-0000-0000-0000-0000000000a3', 'p6limit-ivan@example.com');
insert into public.restaurants (id, name, slug) values
  ('c6c6c6c6-0000-0000-0000-000000000001', 'P6 Limit Cafe', 'p6limit-cafe-test');
update public.restaurants set max_tables = 2, max_staff = 2, max_dishes = 1
where id = 'c6c6c6c6-0000-0000-0000-000000000001';
insert into public.staff (restaurant_id, user_id, name, role, phone, is_owner) values
  ('c6c6c6c6-0000-0000-0000-000000000001', 'c6000000-0000-0000-0000-0000000000a1', 'Limit Mona', 'manager', null, true);
insert into public.tables (restaurant_id, label, qr_code) values
  ('c6c6c6c6-0000-0000-0000-000000000001', 'L1', 'c6c6c6c6c6c6c6c6c6c6c6c6c6c60001');
insert into public.menu_categories (id, restaurant_id, name_en) values
  ('c6e00000-0000-0000-0000-000000000001', 'c6c6c6c6-0000-0000-0000-000000000001', 'Mains');

-- The message and detail of an error, for checking what the app turns into a sentence.
create function pg_temp.error_of(p_sql text) returns text language plpgsql as $$
declare
  v_message text;
  v_detail text;
begin
  execute p_sql;
  return 'no error';
exception when others then
  get stacked diagnostics v_message = message_text, v_detail = pg_exception_detail;
  return v_message || ':' || coalesce(v_detail, '');
end
$$;

-- Mona, manager: tables and dishes go through RLS writes
set local role authenticated;
set local request.jwt.claims to '{"sub":"c6000000-0000-0000-0000-0000000000a1","role":"authenticated"}';
select lives_ok(
  $$ insert into public.tables (restaurant_id, label) values ('c6c6c6c6-0000-0000-0000-000000000001', 'L2') $$,
  'a manager adds tables up to the plan limit');
select throws_ok(
  $$ insert into public.tables (restaurant_id, label) values ('c6c6c6c6-0000-0000-0000-000000000001', 'L3') $$,
  'P0001', 'limit_tables', 'one more active table than the plan allows is refused');
select lives_ok(
  $$ update public.tables set active = false
     where restaurant_id = 'c6c6c6c6-0000-0000-0000-000000000001' and label = 'L2' $$,
  'turning a table off frees a place');
select throws_ok(
  $$ insert into public.tables (restaurant_id, label) values
       ('c6c6c6c6-0000-0000-0000-000000000001', 'L3'), ('c6c6c6c6-0000-0000-0000-000000000001', 'L4') $$,
  'P0001', 'limit_tables', 'a batch that would pass the limit is refused as a whole');
select lives_ok(
  $$ insert into public.tables (restaurant_id, label) values ('c6c6c6c6-0000-0000-0000-000000000001', 'L3') $$,
  'the freed place can be used');
select throws_ok(
  $$ update public.tables set active = true
     where restaurant_id = 'c6c6c6c6-0000-0000-0000-000000000001' and label = 'L2' $$,
  'P0001', 'limit_tables', 'switching a table back on counts too');
select lives_ok(
  $$ insert into public.menu_items (restaurant_id, category_id, name_en, price)
     values ('c6c6c6c6-0000-0000-0000-000000000001', 'c6e00000-0000-0000-0000-000000000001', 'Limit Dal', 9000) $$,
  'a manager adds dishes up to the limit');
select throws_ok(
  $$ insert into public.menu_items (restaurant_id, category_id, name_en, price)
     values ('c6c6c6c6-0000-0000-0000-000000000001', 'c6e00000-0000-0000-0000-000000000001', 'Limit Rice', 5000) $$,
  'P0001', 'limit_dishes', 'dishes beyond the limit are refused');
select throws_ok(
  $$ update public.restaurants set max_tables = 100 where id = 'c6c6c6c6-0000-0000-0000-000000000001' $$,
  '42501', null, 'managers cannot raise their own limits');
reset role;

-- Staff accounts are inserted by the server with the secret key (createStaffAccount)
set local role service_role;
set local request.jwt.claims to '{"role":"service_role"}';
select lives_ok(
  $$ insert into public.staff (restaurant_id, user_id, name, role, phone)
     values ('c6c6c6c6-0000-0000-0000-000000000001', 'c6000000-0000-0000-0000-0000000000a2', 'Limit Wasi', 'waiter', '+8801866700002') $$,
  'staff accounts up to the limit are created');
select throws_ok(
  $$ insert into public.staff (restaurant_id, user_id, name, role, phone)
     values ('c6c6c6c6-0000-0000-0000-000000000001', 'c6000000-0000-0000-0000-0000000000a3', 'Limit Ivan', 'waiter', '+8801866700003') $$,
  'P0001', 'limit_staff', 'even the server cannot create staff beyond the limit');
reset role;
select is(
  pg_temp.error_of($$ insert into public.staff (restaurant_id, user_id, name, role, phone)
     values ('c6c6c6c6-0000-0000-0000-000000000001', 'c6000000-0000-0000-0000-0000000000a3', 'Limit Ivan', 'waiter', '+8801866700003') $$),
  'limit_staff:2', 'the error carries the limit for the manager''s message');

-- Ordering lock
update public.restaurants set ordering_paused = true, ordering_locked = true
where id = 'c6c6c6c6-0000-0000-0000-000000000001';
set local role authenticated;
set local request.jwt.claims to '{"sub":"c6000000-0000-0000-0000-0000000000a1","role":"authenticated"}';
select throws_ok(
  $$ update public.restaurants set ordering_paused = false where id = 'c6c6c6c6-0000-0000-0000-000000000001' $$,
  'P0001', 'ordering_locked', 'a manager cannot resume ordering that Servdeck paused');
select lives_ok(
  $$ update public.restaurants set name = 'P6 Limit Cafe Two', ordering_paused = true
     where id = 'c6c6c6c6-0000-0000-0000-000000000001' $$,
  'the rest of Settings still saves');
reset role;
-- reset role does not clear the claims: act as the database owner with no signed-in user
set local request.jwt.claims to '{}';
select throws_ok(
  $$ update public.restaurants set ordering_locked = true, ordering_paused = false
     where id = 'c6c6c6c6-0000-0000-0000-000000000001' $$,
  '23514', null, 'a locked restaurant is always paused');

select * from finish();
rollback;
