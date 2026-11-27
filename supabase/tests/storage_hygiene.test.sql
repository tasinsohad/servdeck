begin;
create extension if not exists pgtap with schema extensions;
select plan(17);

-- Fixtures (run as postgres, which bypasses RLS)
insert into auth.users (id, email) values
  ('f6000000-0000-0000-0000-0000000000a1', 'p6store-mona@example.com'),
  ('f6000000-0000-0000-0000-0000000000a2', 'p6store-wasi@example.com'),
  ('f6000000-0000-0000-0000-0000000000b1', 'p6store-bina@example.com'),
  ('f6000000-0000-0000-0000-0000000000c1', 'p6store-olive@example.com'),
  ('f6000000-0000-0000-0000-0000000000c2', 'p6store-sami@example.com');
insert into public.platform_admins (user_id, role) values
  ('f6000000-0000-0000-0000-0000000000c1', 'owner'),
  ('f6000000-0000-0000-0000-0000000000c2', 'support');
insert into public.restaurants (id, name, slug) values
  ('f6f6f6f6-0000-0000-0000-000000000001', 'P6 Storage Alpha', 'p6store-alpha-test'),
  ('f6f6f6f6-0000-0000-0000-000000000002', 'P6 Storage Beta', 'p6store-beta-test');
insert into public.staff (restaurant_id, user_id, name, role, phone, is_owner) values
  ('f6f6f6f6-0000-0000-0000-000000000001', 'f6000000-0000-0000-0000-0000000000a1', 'Store Mona', 'manager', null, true),
  ('f6f6f6f6-0000-0000-0000-000000000001', 'f6000000-0000-0000-0000-0000000000a2', 'Store Wasi', 'waiter', '+8801866999002', false),
  ('f6f6f6f6-0000-0000-0000-000000000002', 'f6000000-0000-0000-0000-0000000000b1', 'Store Bina', 'manager', null, true);
insert into public.menu_categories (id, restaurant_id, name_en) values
  ('f6e00000-0000-0000-0000-000000000001', 'f6f6f6f6-0000-0000-0000-000000000001', 'Mains');
insert into public.menu_items (restaurant_id, category_id, name_en, price, photo_path) values
  ('f6f6f6f6-0000-0000-0000-000000000001', 'f6e00000-0000-0000-0000-000000000001', 'Store Biryani', 25000,
   'f6f6f6f6-0000-0000-0000-000000000001/items/f6100000-0000-4000-8000-000000000001.png');
update public.restaurants
set logo_path = 'f6f6f6f6-0000-0000-0000-000000000001/logo/f6100000-0000-4000-8000-000000000002.png', storage_mb = 10
where id = 'f6f6f6f6-0000-0000-0000-000000000001';

-- Objects: a dish photo, a logo, an old orphan and a brand-new unsaved upload (1.2 MB in all).
set local role service_role;
set local request.jwt.claims to '{"role":"service_role"}';
insert into storage.objects (bucket_id, name, metadata, created_at) values
  ('menu-images', 'f6f6f6f6-0000-0000-0000-000000000001/items/f6100000-0000-4000-8000-000000000001.png', '{"size": 600000}', '2000-01-01'),
  ('menu-images', 'f6f6f6f6-0000-0000-0000-000000000001/logo/f6100000-0000-4000-8000-000000000002.png', '{"size": 400000}', '2000-01-01'),
  ('menu-images', 'f6f6f6f6-0000-0000-0000-000000000001/items/f6100000-0000-4000-8000-000000000003.jpg', '{"size": 100000}', '2000-01-01'),
  ('menu-images', 'f6f6f6f6-0000-0000-0000-000000000001/items/f6100000-0000-4000-8000-000000000004.jpg', '{"size": 100000}', now());
reset role;

select is(public.storage_used_bytes('f6f6f6f6-0000-0000-0000-000000000001'), 1200000::bigint,
  'a restaurant''s storage is the sum of its folder');
select has_index('public', 'menu_items', 'menu_items_photo_path_idx', 'the sweep finds dish photos by index');
select has_index('public', 'restaurants', 'restaurants_logo_path_idx', 'the sweep finds logos by index');
select ok(
  (select count(*) from pg_policies
   where schemaname = 'storage' and tablename = 'objects' and policyname = 'menu images: managers upload'
     and with_check like '%can_upload_menu_image%') = 1,
  'uploads go through can_upload_menu_image');

-- Mona, manager of Alpha
set local role authenticated;
set local request.jwt.claims to '{"sub":"f6000000-0000-0000-0000-0000000000a1","role":"authenticated"}';
select ok(public.can_upload_menu_image('f6f6f6f6-0000-0000-0000-000000000001/items/f6100000-0000-4000-8000-000000000009.png'),
  'a manager uploads a dish photo with a generated name into their folder');
select ok(public.can_upload_menu_image('f6f6f6f6-0000-0000-0000-000000000001/logo/f6100000-0000-4000-8000-000000000009.webp'),
  'and a logo');
select ok(not public.can_upload_menu_image('f6f6f6f6-0000-0000-0000-000000000001/menus/f6100000-0000-4000-8000-000000000009.png'),
  'only the items/ and logo/ folders take uploads');
select ok(not public.can_upload_menu_image('f6f6f6f6-0000-0000-0000-000000000001/items/x.png'),
  'only names the app generates are accepted');
select ok(not public.can_upload_menu_image('f6f6f6f6-0000-0000-0000-000000000002/items/f6100000-0000-4000-8000-000000000009.png'),
  'not into another restaurant''s folder');
reset role;
update public.restaurants set storage_mb = 1 where id = 'f6f6f6f6-0000-0000-0000-000000000001';
set local role authenticated;
select ok(not public.can_upload_menu_image('f6f6f6f6-0000-0000-0000-000000000001/items/f6100000-0000-4000-8000-000000000009.png'),
  'not once the folder holds the quota');
select is(public.get_storage_usage('f6f6f6f6-0000-0000-0000-000000000001'), '{"usedBytes": 1200000, "quotaMb": 1}'::jsonb,
  'managers can see how full their photo storage is');
reset role;
update public.restaurants set storage_mb = 10, status = 'suspended' where id = 'f6f6f6f6-0000-0000-0000-000000000001';
set local role authenticated;
select ok(not public.can_upload_menu_image('f6f6f6f6-0000-0000-0000-000000000001/items/f6100000-0000-4000-8000-000000000009.png'),
  'nor while the restaurant is suspended');
reset role;
update public.restaurants set status = 'active' where id = 'f6f6f6f6-0000-0000-0000-000000000001';

-- Wasi, waiter
set local role authenticated;
set local request.jwt.claims to '{"sub":"f6000000-0000-0000-0000-0000000000a2","role":"authenticated"}';
select ok(not public.can_upload_menu_image('f6f6f6f6-0000-0000-0000-000000000001/items/f6100000-0000-4000-8000-000000000009.png'),
  'waiters never upload');
select throws_ok($$ select public.get_storage_usage('f6f6f6f6-0000-0000-0000-000000000001') $$,
  '42501', 'not_allowed', 'and do not see the storage use');
reset role;

-- Orphan sweep list
set local role service_role;
set local request.jwt.claims to '{"role":"service_role"}';
select ok(
  (select o ? 'f6f6f6f6-0000-0000-0000-000000000001/items/f6100000-0000-4000-8000-000000000003.jpg'
          and not o ? 'f6f6f6f6-0000-0000-0000-000000000001/items/f6100000-0000-4000-8000-000000000001.png'
          and not o ? 'f6f6f6f6-0000-0000-0000-000000000001/logo/f6100000-0000-4000-8000-000000000002.png'
          and not o ? 'f6f6f6f6-0000-0000-0000-000000000001/items/f6100000-0000-4000-8000-000000000004.jpg'
   from (select public.admin_orphan_objects('f6000000-0000-0000-0000-0000000000c1') as o) x),
  'the sweep lists old files no dish or logo uses, never used or brand-new ones');
select throws_ok($$ select public.admin_orphan_objects('f6000000-0000-0000-0000-0000000000c2') $$,
  '42501', 'owner_only', 'only owner admins sweep storage');
reset role;

select ok(
  not has_function_privilege('anon', 'public.can_upload_menu_image(text)', 'execute')
    and not has_function_privilege('authenticated', 'public.admin_orphan_objects(uuid, int)', 'execute')
    and has_function_privilege('service_role', 'public.admin_orphan_objects(uuid, int)', 'execute')
    and not has_function_privilege('service_role', 'public.storage_used_bytes(uuid)', 'execute'),
  'storage helpers are only callable by who needs them');

select * from finish();
rollback;
