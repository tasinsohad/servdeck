begin;
create extension if not exists pgtap with schema extensions;
select plan(22);

-- Fixtures (run as postgres, which bypasses RLS)
insert into auth.users (id, email) values
  ('a7000000-0000-0000-0000-0000000000a1', 'a7dish-mona@example.com'),
  ('a7000000-0000-0000-0000-0000000000a2', 'a7dish-wasi@example.com'),
  ('a7000000-0000-0000-0000-0000000000a3', 'a7dish-zara@example.com'),
  ('a7000000-0000-0000-0000-0000000000a4', 'a7dish-sami@example.com');
insert into public.restaurants (id, name, slug) values
  ('a7a7a7a7-0000-0000-0000-000000000001', 'A7 Dish Cafe', 'a7dish-cafe-test'),
  ('a7a7a7a7-0000-0000-0000-000000000002', 'A7 Other Cafe', 'a7dish-other-test'),
  ('a7a7a7a7-0000-0000-0000-000000000003', 'A7 Tiny Cafe', 'a7dish-tiny-test');
update public.restaurants set max_dishes = 1 where id = 'a7a7a7a7-0000-0000-0000-000000000003';
insert into public.staff (restaurant_id, user_id, name, role, phone, is_owner) values
  ('a7a7a7a7-0000-0000-0000-000000000001', 'a7000000-0000-0000-0000-0000000000a1', 'Dish Mona', 'manager', null, true),
  ('a7a7a7a7-0000-0000-0000-000000000001', 'a7000000-0000-0000-0000-0000000000a2', 'Dish Wasi', 'waiter', '+8801866700011', false),
  ('a7a7a7a7-0000-0000-0000-000000000002', 'a7000000-0000-0000-0000-0000000000a3', 'Dish Zara', 'manager', null, true),
  ('a7a7a7a7-0000-0000-0000-000000000003', 'a7000000-0000-0000-0000-0000000000a4', 'Dish Sami', 'manager', null, true);
insert into public.menu_categories (id, restaurant_id, name_en) values
  ('a7e00000-0000-0000-0000-000000000001', 'a7a7a7a7-0000-0000-0000-000000000001', 'Mains'),
  ('a7e00000-0000-0000-0000-000000000002', 'a7a7a7a7-0000-0000-0000-000000000002', 'Other mains'),
  ('a7e00000-0000-0000-0000-000000000003', 'a7a7a7a7-0000-0000-0000-000000000003', 'Tiny mains');
insert into public.menu_items (restaurant_id, category_id, name_en, price, sort) values
  ('a7a7a7a7-0000-0000-0000-000000000001', 'a7e00000-0000-0000-0000-000000000001', 'Existing', 1000, 4);

create function pg_temp.dish(p_name text, p_category uuid default 'a7e00000-0000-0000-0000-000000000001')
returns jsonb language sql as $$
  select jsonb_build_object('category_id', p_category, 'name_en', p_name, 'name_bn', '', 'description_en', 'Hot',
                            'description_bn', 'গরম', 'price', 25000)
$$;
create function pg_temp.groups(p_large_name text default 'Large', p_large_price int default 8000)
returns jsonb language sql as $$
  select jsonb_build_array(
    jsonb_build_object('name_en', 'Size', 'name_bn', '', 'min_select', 1, 'max_select', 1, 'options', jsonb_build_array(
      jsonb_build_object('name_en', 'Regular', 'name_bn', '', 'price_delta', 0),
      jsonb_build_object('name_en', p_large_name, 'name_bn', 'বড়', 'price_delta', p_large_price))),
    jsonb_build_object('name_en', 'Extras', 'name_bn', '', 'min_select', 0, 'max_select', 3, 'options', jsonb_build_array(
      jsonb_build_object('name_en', 'Extra egg', 'name_bn', '', 'price_delta', 2500)))
  )
$$;

-- Mona, manager
set local role authenticated;
set local request.jwt.claims to '{"sub":"a7000000-0000-0000-0000-0000000000a1","role":"authenticated"}';
create temp table made (id uuid);
grant all on made to authenticated;
select lives_ok(
  $$ insert into made select public.create_dish_with_options('a7a7a7a7-0000-0000-0000-000000000001', pg_temp.dish('Biryani'), pg_temp.groups()) $$,
  'a manager creates a dish with two groups');
select is((select count(*)::int from public.menu_items where id = (select id from made)), 1, 'the dish exists');
select is((select description_bn || '|' || price from public.menu_items where id = (select id from made)), 'গরম|25000',
  'with its Bangla description and price');
select is((select sort from public.menu_items where id = (select id from made)), 5, 'it goes last in its category');
select is((select count(*)::int from public.option_groups where item_id = (select id from made)), 2, 'both groups exist');
select is((select string_agg(name_en || ':' || sort, ',' order by sort) from public.option_groups where item_id = (select id from made)),
  'Size:0,Extras:1', 'groups keep their order');
select is((select count(*)::int from public.options o join public.option_groups g on g.id = o.group_id where g.item_id = (select id from made)),
  3, 'all three options exist');
select is((select string_agg(o.name_en || ':' || o.price_delta || ':' || o.sort, ',' order by g.sort, o.sort)
           from public.options o join public.option_groups g on g.id = o.group_id where g.item_id = (select id from made)),
  'Regular:0:0,Large:8000:1,Extra egg:2500:0', 'options keep their price and order');
select lives_ok(
  $$ select public.create_dish_with_options('a7a7a7a7-0000-0000-0000-000000000001', pg_temp.dish('Plain'), '[]'::jsonb) $$,
  'a dish with no groups works');

-- Atomic: one invalid option undoes the dish and the groups
select throws_ok(
  $$ select public.create_dish_with_options('a7a7a7a7-0000-0000-0000-000000000001', pg_temp.dish('Broken'), pg_temp.groups('', 8000)) $$,
  '22023', 'invalid_input', 'an empty option name is refused');
select throws_ok(
  $$ select public.create_dish_with_options('a7a7a7a7-0000-0000-0000-000000000001', pg_temp.dish('Broken'), pg_temp.groups('Large', -5)) $$,
  '22023', 'invalid_input', 'a negative extra price is refused');
select is((select count(*)::int from public.menu_items where name_en = 'Broken'), 0, 'nothing was left behind');
select throws_ok(
  $$ select public.create_dish_with_options('a7a7a7a7-0000-0000-0000-000000000001', pg_temp.dish('Broken'),
       '[{"name_en":"Size","name_bn":"","min_select":2,"max_select":2,"options":[{"name_en":"One","name_bn":"","price_delta":0}]}]'::jsonb) $$,
  '22023', 'invalid_input', 'a required group needs at least its minimum of options');
select throws_ok(
  $$ select public.create_dish_with_options('a7a7a7a7-0000-0000-0000-000000000001', pg_temp.dish('Broken'), '{"a":1}'::jsonb) $$,
  '22023', 'invalid_input', 'groups must be a list');
select throws_ok(
  $$ select public.create_dish_with_options('a7a7a7a7-0000-0000-0000-000000000001', pg_temp.dish('Broken', 'a7e00000-0000-0000-0000-000000000002'), '[]'::jsonb) $$,
  '23503', null, 'a category of another restaurant is refused');

-- Who may call it
select throws_ok(
  $$ select public.create_dish_with_options('a7a7a7a7-0000-0000-0000-000000000002', pg_temp.dish('Intruder', 'a7e00000-0000-0000-0000-000000000002'), '[]'::jsonb) $$,
  '42501', 'not_allowed', 'a manager of another restaurant is refused');
reset role;

set local role authenticated;
set local request.jwt.claims to '{"sub":"a7000000-0000-0000-0000-0000000000a2","role":"authenticated"}';
select throws_ok(
  $$ select public.create_dish_with_options('a7a7a7a7-0000-0000-0000-000000000001', pg_temp.dish('Waiter dish'), '[]'::jsonb) $$,
  '42501', 'not_allowed', 'a waiter is refused');
reset role;

set local role anon;
set local request.jwt.claims to '{"role":"anon"}';
select throws_ok(
  $$ select public.create_dish_with_options('a7a7a7a7-0000-0000-0000-000000000001', pg_temp.dish('Anon dish'), '[]'::jsonb) $$,
  '42501', null, 'anon cannot execute it');
reset role;
select ok(
  not has_function_privilege('anon', 'public.create_dish_with_options(uuid, jsonb, jsonb)', 'execute')
  and not has_function_privilege('service_role', 'public.create_dish_with_options(uuid, jsonb, jsonb)', 'execute')
  and has_function_privilege('authenticated', 'public.create_dish_with_options(uuid, jsonb, jsonb)', 'execute'),
  'only signed-in users hold EXECUTE');

-- Suspended restaurant
update public.restaurants set status = 'suspended' where id = 'a7a7a7a7-0000-0000-0000-000000000001';
set local role authenticated;
set local request.jwt.claims to '{"sub":"a7000000-0000-0000-0000-0000000000a1","role":"authenticated"}';
select throws_ok(
  $$ select public.create_dish_with_options('a7a7a7a7-0000-0000-0000-000000000001', pg_temp.dish('Frozen'), '[]'::jsonb) $$,
  '42501', 'restaurant_inactive', 'a suspended restaurant is refused');
reset role;

-- Plan limit (one dish allowed)
set local role authenticated;
set local request.jwt.claims to '{"sub":"a7000000-0000-0000-0000-0000000000a4","role":"authenticated"}';
select lives_ok(
  $$ select public.create_dish_with_options('a7a7a7a7-0000-0000-0000-000000000003', pg_temp.dish('First', 'a7e00000-0000-0000-0000-000000000003'), pg_temp.groups()) $$,
  'the dish limit allows the first dish');
select throws_ok(
  $$ select public.create_dish_with_options('a7a7a7a7-0000-0000-0000-000000000003', pg_temp.dish('Second', 'a7e00000-0000-0000-0000-000000000003'), pg_temp.groups()) $$,
  'P0001', 'limit_dishes', 'the dish limit still applies');
reset role;

select * from finish();
rollback;
