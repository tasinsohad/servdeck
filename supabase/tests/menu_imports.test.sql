begin;
create extension if not exists pgtap with schema extensions;
select plan(50);

-- Fixtures (run as postgres, which bypasses RLS)
insert into auth.users (id, email) values
  ('c5000000-0000-0000-0000-0000000000a1', 'p5imp-mona@example.com'),
  ('c5000000-0000-0000-0000-0000000000a2', 'p5imp-wasi@example.com'),
  ('c5000000-0000-0000-0000-0000000000b1', 'p5imp-bina@example.com'),
  ('c5000000-0000-0000-0000-0000000000c1', 'p5imp-olive@example.com');
insert into public.platform_admins (user_id, role) values ('c5000000-0000-0000-0000-0000000000c1', 'owner');
insert into public.restaurants (id, name, slug) values
  ('c5c5c5c5-0000-0000-0000-000000000001', 'P5 Import Alpha', 'p5imp-alpha-test'),
  ('c5c5c5c5-0000-0000-0000-000000000002', 'P5 Import Beta', 'p5imp-beta-test'),
  ('c5c5c5c5-0000-0000-0000-000000000003', 'P5 Import Gamma', 'p5imp-gamma-test');
-- Servdeck's platform AI switch (Addendum A) is off by default; these tests are about the restaurant rules.
update public.ai_settings set enabled = true where id;
-- New restaurants copy the platform defaults (Plan 6); pin what these tests rely on.
update public.restaurants set ai_import_enabled = true, ai_imports_per_month = 3, storage_mb = 100
where id in ('c5c5c5c5-0000-0000-0000-000000000001', 'c5c5c5c5-0000-0000-0000-000000000002');
insert into public.staff (id, restaurant_id, user_id, name, role, phone, is_owner) values
  ('c5100000-0000-0000-0000-0000000000a1', 'c5c5c5c5-0000-0000-0000-000000000001', 'c5000000-0000-0000-0000-0000000000a1', 'Import Mona', 'manager', null, true),
  ('c5100000-0000-0000-0000-0000000000a2', 'c5c5c5c5-0000-0000-0000-000000000001', 'c5000000-0000-0000-0000-0000000000a2', 'Import Wasi', 'waiter', '+8801866500002', false),
  ('c5100000-0000-0000-0000-0000000000b1', 'c5c5c5c5-0000-0000-0000-000000000002', 'c5000000-0000-0000-0000-0000000000b1', 'Import Bina', 'manager', null, true);

-- Shape and privileges
select ok((select relrowsecurity from pg_class where oid = 'public.menu_imports'::regclass),
  'menu_imports has row level security');
select ok(
  has_table_privilege('authenticated', 'public.menu_imports', 'select')
    and not has_table_privilege('authenticated', 'public.menu_imports', 'insert')
    and not has_table_privilege('authenticated', 'public.menu_imports', 'update')
    and not has_table_privilege('authenticated', 'public.menu_imports', 'delete')
    and not has_table_privilege('anon', 'public.menu_imports', 'select')
    and not has_table_privilege('service_role', 'public.menu_imports', 'update'),
  'managers read imports; every change goes through an RPC');
select ok(
  has_function_privilege('authenticated', 'public.create_menu_import(uuid, text[])', 'execute')
    and has_function_privilege('authenticated', 'public.get_menu_import_quota(uuid)', 'execute')
    and has_function_privilege('authenticated', 'public.discard_menu_import(uuid)', 'execute')
    and not has_function_privilege('anon', 'public.create_menu_import(uuid, text[])', 'execute')
    and not has_function_privilege('anon', 'public.get_menu_import_quota(uuid)', 'execute')
    and not has_function_privilege('anon', 'public.discard_menu_import(uuid)', 'execute'),
  'the manager RPCs are for signed-in users only');
select ok(
  has_function_privilege('service_role', 'public.claim_menu_import(uuid)', 'execute')
    and has_function_privilege('service_role', 'public.finish_menu_import(uuid, jsonb, text, jsonb)', 'execute')
    and not has_function_privilege('authenticated', 'public.claim_menu_import(uuid)', 'execute')
    and not has_function_privilege('authenticated', 'public.finish_menu_import(uuid, jsonb, text, jsonb)', 'execute')
    and not has_function_privilege('anon', 'public.claim_menu_import(uuid)', 'execute'),
  'only the server claims and finishes an import');
select ok(
  not has_function_privilege('authenticated', 'public.ai_imports_this_month(uuid)', 'execute')
    and not has_function_privilege('service_role', 'public.ai_imports_this_month(uuid)', 'execute')
    and not has_function_privilege('authenticated', 'public.menu_import_paths_ok(uuid, text[])', 'execute')
    and not has_function_privilege('service_role', 'public.menu_import_paths_ok(uuid, text[])', 'execute')
    and not has_function_privilege('authenticated', 'public.ai_import_allowed(uuid)', 'execute')
    and not has_function_privilege('service_role', 'public.ai_import_allowed(uuid)', 'execute'),
  'the counting, path and switch helpers are internal');
select has_index('public', 'menu_imports', 'menu_imports_one_active_idx',
  'at most one running import per restaurant, by index');
select is(
  (select confdeltype::text from pg_constraint
   where conrelid = 'public.menu_imports'::regclass and contype = 'f'
     and confrelid = 'public.restaurants'::regclass),
  'c', 'imports go when their restaurant is deleted');

-- The private bucket
select is(
  (select public::text || ':' || file_size_limit || ':' || array_to_string(allowed_mime_types, ',')
   from storage.buckets where id = 'menu-imports'),
  'false:4194304:image/jpeg,image/png,image/webp',
  'import photos live in a private bucket of 4 MB JPEG/PNG/WebP files');
select ok(
  has_function_privilege('authenticated', 'public.can_upload_menu_import(text)', 'execute')
    and not has_function_privilege('anon', 'public.can_upload_menu_import(text)', 'execute'),
  'the upload rule is checked for signed-in users only');

-- Mona, manager of Alpha
set local role authenticated;
set local request.jwt.claims to '{"sub":"c5000000-0000-0000-0000-0000000000a1","role":"authenticated"}';
select ok(public.can_upload_menu_import('c5c5c5c5-0000-0000-0000-000000000001/imports/c5200000-0000-4000-8000-000000000009.jpg'),
  'a manager may upload menu photos into the imports/ folder of menu-imports');
select ok(not public.can_upload_menu_import('c5c5c5c5-0000-0000-0000-000000000001/imports/menu-photo.jpg'),
  'only with a name the app generates');
select ok(not public.can_upload_menu_import('c5c5c5c5-0000-0000-0000-000000000001/items/c5200000-0000-4000-8000-000000000009.jpg'),
  'and only into imports/');
select ok(not public.can_upload_menu_import('c5c5c5c5-0000-0000-0000-000000000002/imports/c5200000-0000-4000-8000-000000000009.jpg'),
  'never into another restaurant''s folder');
select ok(not public.can_upload_menu_image('c5c5c5c5-0000-0000-0000-000000000001/imports/c5200000-0000-4000-8000-000000000009.jpg'),
  'menu-images still refuses an imports/ folder');
select lives_ok(
  $$ insert into storage.objects (bucket_id, name, metadata) values ('menu-imports',
       'c5c5c5c5-0000-0000-0000-000000000001/imports/c5200000-0000-4000-8000-000000000031.jpg', '{"size": 1000}') $$,
  'the storage policy lets a manager upload an import photo');
select throws_ok(
  $$ insert into storage.objects (bucket_id, name, metadata) values ('menu-imports',
       'c5c5c5c5-0000-0000-0000-000000000002/imports/c5200000-0000-4000-8000-000000000032.jpg', '{"size": 1000}') $$,
  '42501', null, 'the storage policy refuses another restaurant''s folder');
select is(
  (select count(*)::int from storage.objects where bucket_id = 'menu-imports' and name like 'c5c5c5c5-%'),
  1, 'a manager sees the import photos of their own restaurant');
select is(public.get_menu_import_quota('c5c5c5c5-0000-0000-0000-000000000001'),
  '{"enabled": true, "limit": 3, "used": 0, "activeId": null}'::jsonb,
  'the quota shows the switch, the monthly limit and what is used');
select throws_ok(
  $$ select public.create_menu_import('c5c5c5c5-0000-0000-0000-000000000001',
       array['c5c5c5c5-0000-0000-0000-000000000002/imports/c5200000-0000-4000-8000-000000000001.jpg']) $$,
  'P0001', 'invalid_import', 'photos must be in the restaurant''s own imports/ folder');
select throws_ok(
  $$ select public.create_menu_import('c5c5c5c5-0000-0000-0000-000000000001', array[
       'c5c5c5c5-0000-0000-0000-000000000001/imports/c5200000-0000-4000-8000-000000000001.jpg',
       'c5c5c5c5-0000-0000-0000-000000000001/imports/c5200000-0000-4000-8000-000000000002.jpg',
       'c5c5c5c5-0000-0000-0000-000000000001/imports/c5200000-0000-4000-8000-000000000003.jpg',
       'c5c5c5c5-0000-0000-0000-000000000001/imports/c5200000-0000-4000-8000-000000000004.jpg',
       'c5c5c5c5-0000-0000-0000-000000000001/imports/c5200000-0000-4000-8000-000000000005.jpg',
       'c5c5c5c5-0000-0000-0000-000000000001/imports/c5200000-0000-4000-8000-000000000006.jpg']) $$,
  'P0001', 'invalid_import', 'at most five photos');
select throws_ok(
  $$ select public.create_menu_import('c5c5c5c5-0000-0000-0000-000000000001',
       array['c5c5c5c5-0000-0000-0000-000000000001/imports/c5200000-0000-4000-8000-000000000001.gif']) $$,
  'P0001', 'invalid_import', 'only JPEG, PNG or WebP names');
select ok(public.create_menu_import('c5c5c5c5-0000-0000-0000-000000000001', array[
    'c5c5c5c5-0000-0000-0000-000000000001/imports/c5200000-0000-4000-8000-000000000001.jpg',
    'c5c5c5c5-0000-0000-0000-000000000001/imports/c5200000-0000-4000-8000-000000000002.png']) is not null,
  'a manager starts an import with two photos');
select is(
  (select status::text || ':' || created_by_name || ':' || cardinality(image_paths)
   from public.menu_imports where restaurant_id = 'c5c5c5c5-0000-0000-0000-000000000001'),
  'pending:Import Mona:2', 'the import waits for the reader and records who started it');
select throws_ok(
  $$ select public.create_menu_import('c5c5c5c5-0000-0000-0000-000000000001',
       array['c5c5c5c5-0000-0000-0000-000000000001/imports/c5200000-0000-4000-8000-000000000003.jpg']) $$,
  'P0001', 'import_in_progress', 'one import at a time');
select is(
  (public.get_menu_import_quota('c5c5c5c5-0000-0000-0000-000000000001') ->> 'activeId')::uuid,
  (select id from public.menu_imports where restaurant_id = 'c5c5c5c5-0000-0000-0000-000000000001'),
  'the quota points at the running import');

-- Wasi (waiter of Alpha) and Bina (manager of Beta)
set local request.jwt.claims to '{"sub":"c5000000-0000-0000-0000-0000000000a2","role":"authenticated"}';
select throws_ok(
  $$ select public.create_menu_import('c5c5c5c5-0000-0000-0000-000000000001',
       array['c5c5c5c5-0000-0000-0000-000000000001/imports/c5200000-0000-4000-8000-000000000004.jpg']) $$,
  '42501', 'not_allowed', 'waiters cannot import a menu');
select is((select count(*)::int from public.menu_imports), 0, 'or read imports');
select ok(not public.can_upload_menu_import('c5c5c5c5-0000-0000-0000-000000000001/imports/c5200000-0000-4000-8000-000000000009.jpg'),
  'or upload import photos');
set local request.jwt.claims to '{"sub":"c5000000-0000-0000-0000-0000000000b1","role":"authenticated"}';
select is((select count(*)::int from public.menu_imports), 0,
  'another restaurant''s manager reads none of Alpha''s imports');
select is(
  (select count(*)::int from storage.objects where bucket_id = 'menu-imports' and name like 'c5c5c5c5-0000-0000-0000-000000000001/%'),
  0, 'nor its import photos');
select throws_ok($$ select public.get_menu_import_quota('c5c5c5c5-0000-0000-0000-000000000001') $$,
  '42501', 'not_allowed', 'nor its quota');
reset role;

-- The server reads the photos and stores the draft
select set_config('test.import_id',
  (select id::text from public.menu_imports where restaurant_id = 'c5c5c5c5-0000-0000-0000-000000000001'), true);
set local role service_role;
set local request.jwt.claims to '{"role":"service_role"}';
select is(
  public.claim_menu_import(current_setting('test.import_id')::uuid) #>> '{imagePaths,1}',
  'c5c5c5c5-0000-0000-0000-000000000001/imports/c5200000-0000-4000-8000-000000000002.png',
  'the server claims the import and gets its photos in order');
select is(public.claim_menu_import(current_setting('test.import_id')::uuid), null::jsonb,
  'an import is claimed once');
select throws_ok($$ select public.finish_menu_import(current_setting('test.import_id')::uuid) $$,
  'P0001', 'invalid_import', 'finishing needs a result or an error');
select ok(public.finish_menu_import(current_setting('test.import_id')::uuid,
    p_result => '{"version": 1, "categories": [], "notes": []}'::jsonb,
    p_usage => '{"provider": "anthropic", "model": "claude-opus-5-5", "inputTokens": 5200, "outputTokens": 1800, "cacheReadTokens": 0, "cacheWriteTokens": 900}'::jsonb),
  'the server stores the draft with its provider and token usage');
select is(public.finish_menu_import(current_setting('test.import_id')::uuid, p_error => 'busy'), false,
  'a finished import is not finished again');
reset role;
select is(
  (select status::text || ':' || input_tokens || ':' || provider || ':' || model from public.menu_imports
   where id = current_setting('test.import_id')::uuid),
  'ready:5200:anthropic:claude-opus-5-5', 'the draft is ready');

-- What counts toward the monthly limit: a failure that never reached the reader is free.
insert into public.menu_imports (restaurant_id, created_by_name, image_paths, status, error) values
  ('c5c5c5c5-0000-0000-0000-000000000001', 'Import Mona',
   array['c5c5c5c5-0000-0000-0000-000000000001/imports/c5200000-0000-4000-8000-000000000011.jpg'], 'failed', 'busy');
insert into public.menu_imports (restaurant_id, created_by_name, image_paths, status, error, input_tokens) values
  ('c5c5c5c5-0000-0000-0000-000000000001', 'Import Mona',
   array['c5c5c5c5-0000-0000-0000-000000000001/imports/c5200000-0000-4000-8000-000000000012.jpg'], 'failed', 'refused', 4000);
set local role authenticated;
set local request.jwt.claims to '{"sub":"c5000000-0000-0000-0000-0000000000a1","role":"authenticated"}';
select is(public.get_menu_import_quota('c5c5c5c5-0000-0000-0000-000000000001') ->> 'used', '2',
  'the ready import and a refused one count; a busy one does not');
reset role;
update public.restaurants set ai_imports_per_month = 2 where id = 'c5c5c5c5-0000-0000-0000-000000000001';
set local role authenticated;
select throws_ok(
  $$ select public.create_menu_import('c5c5c5c5-0000-0000-0000-000000000001',
       array['c5c5c5c5-0000-0000-0000-000000000001/imports/c5200000-0000-4000-8000-000000000013.jpg']) $$,
  'P0001', 'limit_ai_imports', 'the monthly limit stops a new import');
reset role;
update public.restaurants set ai_imports_per_month = 3, ai_import_enabled = false
where id = 'c5c5c5c5-0000-0000-0000-000000000001';
set local role authenticated;
select throws_ok(
  $$ select public.create_menu_import('c5c5c5c5-0000-0000-0000-000000000001',
       array['c5c5c5c5-0000-0000-0000-000000000001/imports/c5200000-0000-4000-8000-000000000013.jpg']) $$,
  'P0001', 'ai_import_disabled', 'Servdeck can switch AI import off for a restaurant');
select ok(
  not public.can_upload_menu_import('c5c5c5c5-0000-0000-0000-000000000001/imports/c5200000-0000-4000-8000-000000000009.jpg')
    and public.can_upload_menu_image('c5c5c5c5-0000-0000-0000-000000000001/items/c5200000-0000-4000-8000-000000000009.jpg')
    and (public.get_menu_import_quota('c5c5c5c5-0000-0000-0000-000000000001') ->> 'enabled') = 'false',
  'then its managers cannot upload menu photos and the quota says off, while dish photos still work');
reset role;
update public.restaurants set ai_import_enabled = true where id = 'c5c5c5c5-0000-0000-0000-000000000001';

-- A run that died never blocks the next import for long
insert into public.menu_imports (restaurant_id, created_by_name, image_paths, created_at) values
  ('c5c5c5c5-0000-0000-0000-000000000001', 'Import Mona',
   array['c5c5c5c5-0000-0000-0000-000000000001/imports/c5200000-0000-4000-8000-000000000021.jpg'],
   now() - interval '11 minutes');
set local role authenticated;
select ok(public.create_menu_import('c5c5c5c5-0000-0000-0000-000000000001',
    array['c5c5c5c5-0000-0000-0000-000000000001/imports/c5200000-0000-4000-8000-000000000022.jpg']) is not null,
  'an import stuck for 10 minutes does not block the next one');
reset role;
select is(
  (select status::text || ':' || error from public.menu_imports
   where image_paths = array['c5c5c5c5-0000-0000-0000-000000000001/imports/c5200000-0000-4000-8000-000000000021.jpg']),
  'failed:timed_out', 'the stuck one is marked as timed out');

-- Discarding a draft
set local role authenticated;
select is(cardinality(public.discard_menu_import(current_setting('test.import_id')::uuid)), 2,
  'a manager discards a ready import and gets its photos back to remove');
select throws_ok($$ select public.discard_menu_import(current_setting('test.import_id')::uuid) $$,
  'P0001', 'import_wrong_status', 'a discarded import stays discarded');
reset role;

-- Plan 6's orphan sweep is for menu-images only: it never lists import photos.
insert into storage.objects (bucket_id, name, metadata, created_at) values
  ('menu-imports', 'c5c5c5c5-0000-0000-0000-000000000001/imports/c5200000-0000-4000-8000-000000000041.jpg', '{"size": 1000}', '2000-01-01');
set local role service_role;
set local request.jwt.claims to '{"role":"service_role"}';
select ok(
  not (public.admin_orphan_objects('c5000000-0000-0000-0000-0000000000c1')
       ? 'c5c5c5c5-0000-0000-0000-000000000001/imports/c5200000-0000-4000-8000-000000000041.jpg'),
  'the orphan sweep never touches menu-imports');
reset role;

-- Delete permanently lists the import photos and waits until they are gone
update public.restaurants set status = 'closed' where id = 'c5c5c5c5-0000-0000-0000-000000000003';
insert into public.menu_imports (restaurant_id, created_by_name, image_paths, status, error) values
  ('c5c5c5c5-0000-0000-0000-000000000003', 'Gone Manager',
   array['c5c5c5c5-0000-0000-0000-000000000003/imports/c5200000-0000-4000-8000-000000000051.jpg'], 'failed', 'busy');
insert into storage.objects (bucket_id, name, metadata) values
  ('menu-imports', 'c5c5c5c5-0000-0000-0000-000000000003/imports/c5200000-0000-4000-8000-000000000051.jpg', '{"size": 1000}');
set local role service_role;
select is(
  public.admin_begin_restaurant_delete('c5000000-0000-0000-0000-0000000000c1',
    'c5c5c5c5-0000-0000-0000-000000000003', 'P5 Import Gamma', 'Owner asked to delete') -> 'importObjects',
  '["c5c5c5c5-0000-0000-0000-000000000003/imports/c5200000-0000-4000-8000-000000000051.jpg"]'::jsonb,
  'starting a delete lists the restaurant''s import photos');
select throws_ok($$ select public.admin_finish_restaurant_delete('c5000000-0000-0000-0000-0000000000c1',
  'c5c5c5c5-0000-0000-0000-000000000003', 'Owner asked to delete') $$,
  'P0001', 'restaurant_has_files', 'finishing is refused while import photos remain');
reset role;
set local storage.allow_delete_query = 'true';
delete from storage.objects where bucket_id = 'menu-imports' and name like 'c5c5c5c5-0000-0000-0000-000000000003/%';
set local role service_role;
select lives_ok($$ select public.admin_finish_restaurant_delete('c5000000-0000-0000-0000-0000000000c1',
  'c5c5c5c5-0000-0000-0000-000000000003', 'Owner asked to delete') $$,
  'once they are removed the restaurant is deleted');
reset role;
select is((select count(*)::int from public.menu_imports where restaurant_id = 'c5c5c5c5-0000-0000-0000-000000000003'),
  0, 'and its imports go with it');

select * from finish();
rollback;
