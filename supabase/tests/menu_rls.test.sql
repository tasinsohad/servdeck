begin;
create extension if not exists pgtap with schema extensions;
select plan(45);

-- Fixtures (run as postgres, which bypasses RLS)
insert into auth.users (id, email) values
  ('10000000-0000-0000-0000-0000000000a1', 'menu-ann@example.com'),
  ('10000000-0000-0000-0000-0000000000a2', 'menu-will@example.com'),
  ('10000000-0000-0000-0000-0000000000b1', 'menu-bob@example.com');

insert into public.restaurants (id, name, slug) values
  ('a1a1a1a1-0000-0000-0000-000000000001', 'Menu Alpha', 'menu-alpha-test'),
  ('b1b1b1b1-0000-0000-0000-000000000002', 'Menu Beta', 'menu-beta-test');

insert into public.staff (restaurant_id, user_id, name, role, phone, is_owner) values
  ('a1a1a1a1-0000-0000-0000-000000000001', '10000000-0000-0000-0000-0000000000a1', 'Menu Ann', 'manager', null, true),
  ('a1a1a1a1-0000-0000-0000-000000000001', '10000000-0000-0000-0000-0000000000a2', 'Menu Will', 'waiter', '+8801799900002', false),
  ('b1b1b1b1-0000-0000-0000-000000000002', '10000000-0000-0000-0000-0000000000b1', 'Menu Bob', 'manager', null, true);

insert into public.tables (restaurant_id, label, qr_code, active) values
  ('a1a1a1a1-0000-0000-0000-000000000001', 'A1', 'aaaaaaaaaaaaaaaaaaaaaaaaaaaa1001', true),
  ('a1a1a1a1-0000-0000-0000-000000000001', 'A2', 'aaaaaaaaaaaaaaaaaaaaaaaaaaaa1002', false),
  ('b1b1b1b1-0000-0000-0000-000000000002', 'B1', 'bbbbbbbbbbbbbbbbbbbbbbbbbbbb1001', true);

insert into public.menu_categories (id, restaurant_id, name_en, name_bn, sort) values
  ('c0000000-0000-0000-0000-000000000001', 'a1a1a1a1-0000-0000-0000-000000000001', 'Mains', 'প্রধান খাবার', 0),
  ('c0000000-0000-0000-0000-000000000002', 'a1a1a1a1-0000-0000-0000-000000000001', 'Drinks', '', 1),
  ('c0000000-0000-0000-0000-000000000003', 'b1b1b1b1-0000-0000-0000-000000000002', 'Beta Mains', '', 0);

insert into public.menu_items (id, restaurant_id, category_id, name_en, price, available, sort) values
  ('d0000000-0000-0000-0000-000000000001', 'a1a1a1a1-0000-0000-0000-000000000001', 'c0000000-0000-0000-0000-000000000001', 'Biryani', 25000, true, 0),
  ('d0000000-0000-0000-0000-000000000002', 'a1a1a1a1-0000-0000-0000-000000000001', 'c0000000-0000-0000-0000-000000000001', 'Fish Curry', 18000, false, 1),
  ('d0000000-0000-0000-0000-000000000003', 'b1b1b1b1-0000-0000-0000-000000000002', 'c0000000-0000-0000-0000-000000000003', 'Beta Burger', 30000, true, 0);

insert into public.option_groups (id, restaurant_id, item_id, name_en, min_select, max_select) values
  ('e0000000-0000-0000-0000-000000000001', 'a1a1a1a1-0000-0000-0000-000000000001', 'd0000000-0000-0000-0000-000000000001', 'Size', 1, 1);

insert into public.options (id, restaurant_id, group_id, name_en, price_delta, sort) values
  ('f0000000-0000-0000-0000-000000000001', 'a1a1a1a1-0000-0000-0000-000000000001', 'e0000000-0000-0000-0000-000000000001', 'Regular', 0, 0),
  ('f0000000-0000-0000-0000-000000000002', 'a1a1a1a1-0000-0000-0000-000000000001', 'e0000000-0000-0000-0000-000000000001', 'Large', 5000, 1);

-- Ann, manager of Alpha
set local role authenticated;
set local request.jwt.claims to '{"sub":"10000000-0000-0000-0000-0000000000a1","role":"authenticated"}';
select lives_ok(
  $$ insert into public.menu_categories (restaurant_id, name_en, sort)
     values ('a1a1a1a1-0000-0000-0000-000000000001', 'Desserts', 5) $$,
  'a manager can add a category');
select throws_ok(
  $$ insert into public.menu_categories (restaurant_id, name_en)
     values ('b1b1b1b1-0000-0000-0000-000000000002', 'Sneaky') $$,
  '42501', null,
  'a manager cannot add a category to another restaurant');
select is((select count(*)::int from public.menu_items), 2, 'a manager sees only their own dishes');
select throws_ok(
  $$ insert into public.menu_items (restaurant_id, category_id, name_en, price)
     values ('a1a1a1a1-0000-0000-0000-000000000001', 'c0000000-0000-0000-0000-000000000003', 'Sneaky', 100) $$,
  '23503', null,
  'a dish cannot use another restaurant''s category');
select throws_ok(
  $$ update public.menu_items set restaurant_id = 'b1b1b1b1-0000-0000-0000-000000000002'
     where id = 'd0000000-0000-0000-0000-000000000001' $$,
  '42501', null,
  'a dish cannot be moved to another restaurant');
select lives_ok(
  $$ update public.menu_items
     set price = 26000,
         photo_path = 'a1a1a1a1-0000-0000-0000-000000000001/items/0b9c1f2e-1111-4222-8333-444455556666.png'
     where id = 'd0000000-0000-0000-0000-000000000001' $$,
  'a manager can edit a dish and set a photo in their folder');
select throws_ok(
  $$ update public.menu_items set photo_path = 'a1a1a1a1-0000-0000-0000-000000000001/items/biryani.png'
     where id = 'd0000000-0000-0000-0000-000000000001' $$,
  '23514', null,
  'a dish photo is named <uuid>.<jpg|png|webp>');
select throws_ok(
  $$ update public.restaurants
     set logo_path = 'a1a1a1a1-0000-0000-0000-000000000001/logo/0b9c1f2e-1111-4222-8333-444455556666.gif'
     where id = 'a1a1a1a1-0000-0000-0000-000000000001' $$,
  '23514', null,
  'a logo is named <uuid>.<jpg|png|webp>');
select throws_ok(
  $$ update public.menu_items set photo_path = 'b1b1b1b1-0000-0000-0000-000000000002/items/x.png'
     where id = 'd0000000-0000-0000-0000-000000000001' $$,
  '23514', null,
  'a dish photo must live in the restaurant''s own folder');
select throws_ok(
  $$ update public.restaurants set logo_path = 'b1b1b1b1-0000-0000-0000-000000000002/logo/x.png'
     where id = 'a1a1a1a1-0000-0000-0000-000000000001' $$,
  '23514', null,
  'a logo must live in the restaurant''s own folder');
select throws_ok(
  $$ insert into public.option_groups (restaurant_id, item_id, name_en, min_select, max_select)
     values ('a1a1a1a1-0000-0000-0000-000000000001', 'd0000000-0000-0000-0000-000000000001', 'Bad', 2, 1) $$,
  '23514', null,
  'an option group cannot require more choices than it allows');
select throws_ok(
  $$ insert into public.options (restaurant_id, group_id, name_en, price_delta)
     values ('a1a1a1a1-0000-0000-0000-000000000001', 'e0000000-0000-0000-0000-000000000001', 'Discount', -100) $$,
  '23514', null,
  'option prices cannot be negative');
select throws_ok(
  $$ delete from public.menu_categories where id = 'c0000000-0000-0000-0000-000000000001' $$,
  '23503', null,
  'a category with dishes cannot be deleted');
select ok(
  public.manages_storage_folder('a1a1a1a1-0000-0000-0000-000000000001/items/00000000-0000-4000-8000-000000000001.png'),
  'a manager may write images in their restaurant folder');
select ok(
  not public.manages_storage_folder('b1b1b1b1-0000-0000-0000-000000000002/items/00000000-0000-4000-8000-000000000001.png'),
  'a manager may not write images in another restaurant folder');
select ok(
  not public.manages_storage_folder('not-a-folder.png'),
  'objects outside a restaurant folder are refused');

-- Will, waiter at Alpha
set local request.jwt.claims to '{"sub":"10000000-0000-0000-0000-0000000000a2","role":"authenticated"}';
select is((select count(*)::int from public.menu_categories), 3, 'a waiter can read their restaurant''s categories');
select throws_ok(
  $$ insert into public.menu_categories (restaurant_id, name_en)
     values ('a1a1a1a1-0000-0000-0000-000000000001', 'Waiter Picks') $$,
  '42501', null,
  'a waiter cannot add categories');
select lives_ok(
  $$ update public.menu_items set available = true where id = 'd0000000-0000-0000-0000-000000000002' $$,
  'a waiter availability update runs but matches no rows');
select ok(
  not public.manages_storage_folder('a1a1a1a1-0000-0000-0000-000000000001/items/00000000-0000-4000-8000-000000000001.png'),
  'a waiter may not write menu images');

-- Bob, manager of Beta
set local request.jwt.claims to '{"sub":"10000000-0000-0000-0000-0000000000b1","role":"authenticated"}';
select lives_ok(
  $$ delete from public.menu_items where id = 'd0000000-0000-0000-0000-000000000002' $$,
  'a cross-restaurant delete runs but matches no rows');
reset role;
select is(
  (select available from public.menu_items where id = 'd0000000-0000-0000-0000-000000000002'),
  false, 'Fish Curry still exists and is still unavailable');

-- Anonymous customer
set local request.jwt.claims to '{"role":"anon"}';
set local role anon;
select throws_ok(
  $$ select id from public.menu_items $$,
  '42501', null,
  'anon cannot read menu tables directly');
select is(
  public.get_menu_by_qr('aaaaaaaaaaaaaaaaaaaaaaaaaaaa1001') #>> '{restaurant,name}',
  'Menu Alpha', 'anon gets the menu for an active table');
select is(
  public.get_menu_by_qr('aaaaaaaaaaaaaaaaaaaaaaaaaaaa1001') #>> '{table,label}',
  'A1', 'the menu names the table');
select is(
  jsonb_array_length(public.get_menu_by_qr('aaaaaaaaaaaaaaaaaaaaaaaaaaaa1001') -> 'categories'),
  3, 'only this restaurant''s categories are included');
select is(
  public.get_menu_by_qr('aaaaaaaaaaaaaaaaaaaaaaaaaaaa1001') #>> '{categories,0,nameBn}',
  'প্রধান খাবার', 'Bangla names are included');
select is(
  public.get_menu_by_qr('aaaaaaaaaaaaaaaaaaaaaaaaaaaa1001') #>> '{categories,0,items,1,available}',
  'false', 'unavailable dishes are included and flagged');
select is(
  public.get_menu_by_qr('aaaaaaaaaaaaaaaaaaaaaaaaaaaa1001') #>> '{categories,0,items,0,price}',
  '26000', 'prices are in poisha');
select is(
  public.get_menu_by_qr('aaaaaaaaaaaaaaaaaaaaaaaaaaaa1001') #>> '{categories,0,items,0,photoPath}',
  'a1a1a1a1-0000-0000-0000-000000000001/items/0b9c1f2e-1111-4222-8333-444455556666.png', 'photo paths are included');
select is(
  public.get_menu_by_qr('aaaaaaaaaaaaaaaaaaaaaaaaaaaa1001') #>> '{categories,0,items,0,groups,0,minSelect}',
  '1', 'option groups carry their rules');
select is(
  public.get_menu_by_qr('aaaaaaaaaaaaaaaaaaaaaaaaaaaa1001') #>> '{categories,0,items,0,groups,0,options,1,priceDelta}',
  '5000', 'options carry their price deltas, in order');
select ok(
  public.get_menu_by_qr('aaaaaaaaaaaaaaaaaaaaaaaaaaaa1002') is null,
  'an inactive table gets no menu');
select ok(
  public.get_menu_by_qr('ffffffffffffffffffffffffffffffff') is null,
  'an unknown code gets no menu');
reset role;
update public.restaurants set status = 'suspended' where id = 'b1b1b1b1-0000-0000-0000-000000000002';
set local role anon;
select ok(
  public.get_menu_by_qr('bbbbbbbbbbbbbbbbbbbbbbbbbbbb1001') is null,
  'a suspended restaurant serves no menu');
reset role;
select ok(
  not has_function_privilege('anon', 'public.manages_storage_folder(text)', 'execute'),
  'anon cannot call the storage helper');

-- Storage bucket and policies
select is((select public from storage.buckets where id = 'menu-images'), true, 'menu-images is a public bucket');
select is(
  (select file_size_limit from storage.buckets where id = 'menu-images'),
  4194304::bigint, 'menu images are limited to 4 MB');
select is(
  (select allowed_mime_types from storage.buckets where id = 'menu-images'),
  array['image/jpeg', 'image/png', 'image/webp'], 'only JPEG, PNG and WebP are accepted');
select is(
  (select count(*)::int from pg_policies
   where schemaname = 'storage' and tablename = 'objects' and policyname like 'menu images: managers %'),
  3, 'managers have upload, read and delete policies on their folder');

-- Deleting
set local role authenticated;
set local request.jwt.claims to '{"sub":"10000000-0000-0000-0000-0000000000a1","role":"authenticated"}';
select lives_ok(
  $$ delete from public.menu_items where id = 'd0000000-0000-0000-0000-000000000001' $$,
  'a manager can delete a dish');
select lives_ok(
  $$ delete from public.menu_categories where id = 'c0000000-0000-0000-0000-000000000002' $$,
  'a manager can delete an empty category');
reset role;
select is(
  (select count(*)::int from public.option_groups where item_id = 'd0000000-0000-0000-0000-000000000001'),
  0, 'deleting a dish deletes its option groups');
select is(
  (select count(*)::int from public.options where group_id = 'e0000000-0000-0000-0000-000000000001'),
  0, 'and their options');
select is(
  (select count(*)::int from public.menu_categories where id = 'c0000000-0000-0000-0000-000000000002'),
  0, 'the empty category is gone');

select * from finish();
rollback;
