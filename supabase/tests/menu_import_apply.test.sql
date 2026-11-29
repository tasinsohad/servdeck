begin;
create extension if not exists pgtap with schema extensions;
select plan(23);

-- Fixtures (run as postgres, which bypasses RLS)
insert into auth.users (id, email) values
  ('d5000000-0000-0000-0000-0000000000a1', 'p5apply-dina@example.com'),
  ('d5000000-0000-0000-0000-0000000000a2', 'p5apply-wali@example.com'),
  ('d5000000-0000-0000-0000-0000000000b1', 'p5apply-bela@example.com');
insert into public.restaurants (id, name, slug) values
  ('d5d5d5d5-0000-0000-0000-000000000001', 'P5 Apply Alpha', 'p5apply-alpha-test'),
  ('d5d5d5d5-0000-0000-0000-000000000002', 'P5 Apply Beta', 'p5apply-beta-test');
update public.restaurants set max_dishes = 10, ai_import_enabled = true
where id in ('d5d5d5d5-0000-0000-0000-000000000001', 'd5d5d5d5-0000-0000-0000-000000000002');
insert into public.staff (id, restaurant_id, user_id, name, role, phone, is_owner) values
  ('d5100000-0000-0000-0000-0000000000a1', 'd5d5d5d5-0000-0000-0000-000000000001', 'd5000000-0000-0000-0000-0000000000a1', 'Apply Dina', 'manager', null, true),
  ('d5100000-0000-0000-0000-0000000000a2', 'd5d5d5d5-0000-0000-0000-000000000001', 'd5000000-0000-0000-0000-0000000000a2', 'Apply Wali', 'waiter', '+8801866510002', false),
  ('d5100000-0000-0000-0000-0000000000b1', 'd5d5d5d5-0000-0000-0000-000000000002', 'd5000000-0000-0000-0000-0000000000b1', 'Apply Bela', 'manager', null, true);
insert into public.menu_categories (id, restaurant_id, name_en, sort) values
  ('d5300000-0000-0000-0000-000000000001', 'd5d5d5d5-0000-0000-0000-000000000001', 'Drinks', 0),
  ('d5300000-0000-0000-0000-000000000002', 'd5d5d5d5-0000-0000-0000-000000000002', 'Beta Drinks', 0);
insert into public.menu_items (restaurant_id, category_id, name_en, price, sort) values
  ('d5d5d5d5-0000-0000-0000-000000000001', 'd5300000-0000-0000-0000-000000000001', 'Tea', 2000, 0);
insert into public.menu_imports (id, restaurant_id, created_by, created_by_name, image_paths, status, result, error) values
  ('d5400000-0000-0000-0000-000000000001', 'd5d5d5d5-0000-0000-0000-000000000001', 'd5100000-0000-0000-0000-0000000000a1',
   'Apply Dina', array['d5d5d5d5-0000-0000-0000-000000000001/imports/d5200000-0000-4000-8000-000000000001.jpg'],
   'ready', '{"version": 1, "categories": [], "notes": []}', null),
  ('d5400000-0000-0000-0000-000000000002', 'd5d5d5d5-0000-0000-0000-000000000001', 'd5100000-0000-0000-0000-0000000000a1',
   'Apply Dina', array['d5d5d5d5-0000-0000-0000-000000000001/imports/d5200000-0000-4000-8000-000000000002.jpg'],
   'failed', null, 'busy');

-- The reviewed payload: a new category with two dishes (one with sizes) and one dish merged into Drinks.
select set_config('test.payload', $json${"categories": [
  {"existingId": null, "nameEn": "Biryani", "nameBn": "বিরিয়ানি", "dishes": [
    {"nameEn": "Kacchi Biryani", "nameBn": "কাচ্চি বিরিয়ানি", "descriptionEn": "Mutton and rice", "descriptionBn": "",
     "price": 35000, "groups": [
       {"nameEn": "Size", "nameBn": "সাইজ", "minSelect": 1, "maxSelect": 1, "options": [
         {"nameEn": "Half", "nameBn": "হাফ", "priceDelta": 0},
         {"nameEn": "Full", "nameBn": "ফুল", "priceDelta": 30000}]}]},
    {"nameEn": "Morog Polao", "nameBn": "মোরগ পোলাও", "descriptionEn": "", "descriptionBn": "", "price": 22000,
     "groups": []}]},
  {"existingId": "d5300000-0000-0000-0000-000000000001", "nameEn": "", "nameBn": "", "dishes": [
    {"nameEn": "Borhani", "nameBn": "বোরহানি", "descriptionEn": "", "descriptionBn": "", "price": 6000,
     "groups": []}]}
]}$json$, true);

select ok(
  has_function_privilege('authenticated', 'public.apply_menu_import(uuid, jsonb)', 'execute')
    and not has_function_privilege('anon', 'public.apply_menu_import(uuid, jsonb)', 'execute')
    and not has_function_privilege('authenticated', 'public.menu_import_payload_ok(jsonb)', 'execute')
    and not has_function_privilege('authenticated', 'public.menu_import_text_ok(jsonb, int, int)', 'execute')
    and not has_function_privilege('authenticated', 'public.menu_import_money_ok(jsonb)', 'execute')
    and not has_function_privilege('service_role', 'public.menu_import_payload_ok(jsonb)', 'execute'),
  'managers apply imports; the payload checks are internal');

-- Wali (waiter) and Bela (manager of Beta)
set local role authenticated;
set local request.jwt.claims to '{"sub":"d5000000-0000-0000-0000-0000000000a2","role":"authenticated"}';
select throws_ok(
  $$ select public.apply_menu_import('d5400000-0000-0000-0000-000000000001', current_setting('test.payload')::jsonb) $$,
  '42501', 'not_allowed', 'waiters cannot add an import to the menu');
set local request.jwt.claims to '{"sub":"d5000000-0000-0000-0000-0000000000b1","role":"authenticated"}';
select throws_ok(
  $$ select public.apply_menu_import('d5400000-0000-0000-0000-000000000001', current_setting('test.payload')::jsonb) $$,
  '42501', 'not_allowed', 'nor can another restaurant''s manager');

-- Dina, manager of Alpha: every rule of the menu forms, again
set local request.jwt.claims to '{"sub":"d5000000-0000-0000-0000-0000000000a1","role":"authenticated"}';
select throws_ok(
  $$ select public.apply_menu_import('d5400000-0000-0000-0000-0000000000ff', current_setting('test.payload')::jsonb) $$,
  'P0001', 'import_not_found', 'an unknown import');
select throws_ok(
  $$ select public.apply_menu_import('d5400000-0000-0000-0000-000000000002', current_setting('test.payload')::jsonb) $$,
  'P0001', 'import_wrong_status', 'only a ready import can be added');
select throws_ok(
  $$ select public.apply_menu_import('d5400000-0000-0000-0000-000000000001', '{"categories": []}') $$,
  'P0001', 'invalid_import', 'an empty payload');
select throws_ok(
  $$ select public.apply_menu_import('d5400000-0000-0000-0000-000000000001',
       jsonb_set(current_setting('test.payload')::jsonb, '{categories,0,dishes,1,price}', '22000.5')) $$,
  'P0001', 'invalid_import', 'prices are whole poisha');
select throws_ok(
  $$ select public.apply_menu_import('d5400000-0000-0000-0000-000000000001',
       jsonb_set(current_setting('test.payload')::jsonb, '{categories,0,dishes,1,nameEn}', to_jsonb(repeat('x', 81)))) $$,
  'P0001', 'invalid_import', 'dish names are at most 80 characters');
select throws_ok(
  $$ select public.apply_menu_import('d5400000-0000-0000-0000-000000000001',
       jsonb_set(current_setting('test.payload')::jsonb, '{categories,0,dishes,1,nameEn}', '" Morog Polao"')) $$,
  'P0001', 'invalid_import', 'text arrives trimmed');
select throws_ok(
  $$ select public.apply_menu_import('d5400000-0000-0000-0000-000000000001',
       jsonb_set(current_setting('test.payload')::jsonb, '{categories,0,dishes,0,groups,0,minSelect}', '3')) $$,
  'P0001', 'invalid_import', 'a group cannot require more options than it has');
select throws_ok(
  $$ select public.apply_menu_import('d5400000-0000-0000-0000-000000000001',
       jsonb_set(current_setting('test.payload')::jsonb, '{categories,0,dishes,0,groups,0,maxSelect}', '0')) $$,
  'P0001', 'invalid_import', 'a group allows at least one choice');
select throws_ok(
  $$ select public.apply_menu_import('d5400000-0000-0000-0000-000000000001',
       jsonb_set(current_setting('test.payload')::jsonb, '{categories,1,existingId}', '"d5300000-0000-0000-0000-000000000002"')) $$,
  'P0001', 'invalid_import', 'dishes only go into the restaurant''s own categories');
reset role;
update public.restaurants set max_dishes = 3 where id = 'd5d5d5d5-0000-0000-0000-000000000001';
set local role authenticated;
select throws_ok(
  $$ select public.apply_menu_import('d5400000-0000-0000-0000-000000000001', current_setting('test.payload')::jsonb) $$,
  'P0001', 'limit_dishes', 'the plan''s dish limit counts the whole import (1 + 3 > 3)');
reset role;
update public.restaurants set max_dishes = 10 where id = 'd5d5d5d5-0000-0000-0000-000000000001';
select is((select count(*)::int from public.menu_items where restaurant_id = 'd5d5d5d5-0000-0000-0000-000000000001'), 1,
  'a refused import adds nothing');

-- The real thing
set local role authenticated;
select is(
  (select (r ->> 'categories') || ':' || (r ->> 'dishes') || ':' || (r -> 'imagePaths' ->> 0)
   from (select public.apply_menu_import('d5400000-0000-0000-0000-000000000001',
                                         current_setting('test.payload')::jsonb) as r) x
   cross join lateral (select set_config('test.applied', x.r::text, true)) kept),
  '1:3:d5d5d5d5-0000-0000-0000-000000000001/imports/d5200000-0000-4000-8000-000000000001.jpg',
  'a manager adds the reviewed import in one call');
reset role;
select is(
  (select string_agg(i.name_en, ',' order by d.ord)
   from jsonb_array_elements_text(current_setting('test.applied')::jsonb -> 'dishIds') with ordinality as d(id, ord)
   join public.menu_items i on i.id = d.id::uuid),
  'Kacchi Biryani,Morog Polao,Borhani', 'it returns the new dishes'' ids in the payload''s order (for their photos)');
select is(
  (select string_agg(name_en || '@' || sort, ',' order by sort) from public.menu_categories
   where restaurant_id = 'd5d5d5d5-0000-0000-0000-000000000001'),
  'Drinks@0,Biryani@1', 'a new category goes after the existing ones');
select is(
  (select string_agg(name_en || '@' || sort, ',' order by sort) from public.menu_items
   where category_id = 'd5300000-0000-0000-0000-000000000001'),
  'Tea@0,Borhani@1', 'merged dishes go after the category''s own');
select is(
  (select g.name_en || ':' || g.min_select || '-' || g.max_select || ':'
            || string_agg(o.name_en || '+' || o.price_delta, ',' order by o.sort)
   from public.option_groups g
   join public.options o on o.group_id = g.id
   join public.menu_items i on i.id = g.item_id
   where i.restaurant_id = 'd5d5d5d5-0000-0000-0000-000000000001' and i.name_en = 'Kacchi Biryani'
   group by g.id, g.name_en, g.min_select, g.max_select),
  'Size:1-1:Half+0,Full+30000', 'option groups and options arrive in order with their extra prices');
select is(
  (select count(*)::int from public.menu_items
   where restaurant_id = 'd5d5d5d5-0000-0000-0000-000000000001' and name_en <> 'Tea'
     and available and photo_path is null),
  3, 'imported dishes are available, without photos');
select is(
  (select status::text || ':' || dishes_added || ':'
            || (applied_by = 'd5100000-0000-0000-0000-0000000000a1')::text || ':' || (applied_at is not null)::text
   from public.menu_imports where id = 'd5400000-0000-0000-0000-000000000001'),
  'applied:3:true:true', 'the import records who added it and how many dishes');
set local role authenticated;
select throws_ok(
  $$ select public.apply_menu_import('d5400000-0000-0000-0000-000000000001', current_setting('test.payload')::jsonb) $$,
  'P0001', 'import_already_applied', 'adding the same import twice is refused');
reset role;
select is((select count(*)::int from public.menu_items where restaurant_id = 'd5d5d5d5-0000-0000-0000-000000000001'), 4,
  'so nothing is added twice');

select * from finish();
rollback;
