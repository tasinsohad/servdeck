begin;
create extension if not exists pgtap with schema extensions;
select plan(32);

-- Fixtures (run as postgres, which bypasses RLS). Keys are dummies: no test ever holds a real provider key.
insert into auth.users (id, email) values
  ('d5300000-0000-0000-0000-0000000000a1', 'p5fix-olive@example.com'),
  ('d5300000-0000-0000-0000-0000000000b1', 'p5fix-mona@example.com'),
  ('d5300000-0000-0000-0000-0000000000b2', 'p5fix-bina@example.com');
insert into public.platform_admins (user_id, role) values ('d5300000-0000-0000-0000-0000000000a1', 'owner');
insert into public.restaurants (id, name, slug) values
  ('d5d5d5d5-0000-0000-0000-000000000001', 'P5 Fix Alpha', 'p5fix-alpha-test'),
  ('d5d5d5d5-0000-0000-0000-000000000002', 'P5 Fix Beta', 'p5fix-beta-test');
update public.ai_settings set enabled = true where id;
update public.restaurants set ai_import_enabled = true, ai_imports_per_month = 5
where id in ('d5d5d5d5-0000-0000-0000-000000000001', 'd5d5d5d5-0000-0000-0000-000000000002');
insert into public.staff (restaurant_id, user_id, name, role, phone, is_owner) values
  ('d5d5d5d5-0000-0000-0000-000000000001', 'd5300000-0000-0000-0000-0000000000b1', 'Fix Mona', 'manager', null, true),
  ('d5d5d5d5-0000-0000-0000-000000000002', 'd5300000-0000-0000-0000-0000000000b2', 'Fix Bina', 'manager', null, true);

-- Privileges
select ok(
  has_function_privilege('service_role', 'public.menu_import_stale_objects(uuid)', 'execute')
    and not has_function_privilege('authenticated', 'public.menu_import_stale_objects(uuid)', 'execute')
    and not has_function_privilege('anon', 'public.menu_import_stale_objects(uuid)', 'execute'),
  'only the server lists stale import photos');
select ok(
  has_function_privilege('service_role', 'public.ai_import_ready()', 'execute')
    and not has_function_privilege('authenticated', 'public.ai_import_ready()', 'execute')
    and not has_function_privilege('anon', 'public.ai_import_ready()', 'execute'),
  'only the server asks whether AI import is ready');
select ok(
  not has_function_privilege('service_role', 'public.ai_key_host(text, text)', 'execute')
    and not has_function_privilege('service_role', 'public.ai_key_mismatch(public.ai_settings)', 'execute')
    and not has_function_privilege('authenticated', 'public.ai_key_mismatch(public.ai_settings)', 'execute'),
  'the key-binding helpers are internal');

-- 1. Old photos nothing needs no longer count toward the 30-photo cap
insert into storage.objects (bucket_id, name, metadata, created_at)
select 'menu-imports',
  format('d5d5d5d5-0000-0000-0000-000000000001/imports/d5400000-0000-4000-8000-%s.jpg', lpad(i::text, 12, '0')),
  '{"size": 1000}', now() - interval '2 hours'
from generate_series(1, 30) i;
set local role authenticated;
set local request.jwt.claims to '{"sub":"d5300000-0000-0000-0000-0000000000b1","role":"authenticated"}';
select ok(public.can_upload_menu_import('d5d5d5d5-0000-0000-0000-000000000001/imports/d5500000-0000-4000-8000-000000000001.jpg'),
  '30 leftover photos over an hour old do not block a new upload');
reset role;

-- Photos of a ready import still count, however old
insert into public.menu_imports (restaurant_id, created_by_name, image_paths, status, result) values
  ('d5d5d5d5-0000-0000-0000-000000000001', 'Fix Mona',
   (select array_agg(format('d5d5d5d5-0000-0000-0000-000000000001/imports/d5400000-0000-4000-8000-%s.jpg', lpad(i::text, 12, '0')))
    from generate_series(1, 5) i), 'ready', '{"categories": [], "notes": []}');
insert into public.menu_imports (restaurant_id, created_by_name, image_paths, status, result) values
  ('d5d5d5d5-0000-0000-0000-000000000001', 'Fix Mona',
   (select array_agg(format('d5d5d5d5-0000-0000-0000-000000000001/imports/d5400000-0000-4000-8000-%s.jpg', lpad(i::text, 12, '0')))
    from generate_series(6, 10) i), 'ready', '{"categories": [], "notes": []}');
insert into public.menu_imports (restaurant_id, created_by_name, image_paths, status, error) values
  ('d5d5d5d5-0000-0000-0000-000000000001', 'Fix Mona',
   array['d5d5d5d5-0000-0000-0000-000000000001/imports/d5400000-0000-4000-8000-000000000011.jpg'], 'failed', 'timed_out');
-- and photos uploaded in the last hour (an import being put together)
insert into storage.objects (bucket_id, name, metadata)
select 'menu-imports',
  format('d5d5d5d5-0000-0000-0000-000000000001/imports/d5600000-0000-4000-8000-%s.jpg', lpad(i::text, 12, '0')),
  '{"size": 1000}'
from generate_series(1, 19) i;
set local role authenticated;
set local request.jwt.claims to '{"sub":"d5300000-0000-0000-0000-0000000000b1","role":"authenticated"}';
select ok(public.can_upload_menu_import('d5d5d5d5-0000-0000-0000-000000000001/imports/d5500000-0000-4000-8000-000000000001.jpg'),
  '10 photos of ready imports + 19 recent uploads leave room for one more');
reset role;
insert into storage.objects (bucket_id, name, metadata) values
  ('menu-imports', 'd5d5d5d5-0000-0000-0000-000000000001/imports/d5600000-0000-4000-8000-000000000020.jpg', '{"size": 1000}');
set local role authenticated;
set local request.jwt.claims to '{"sub":"d5300000-0000-0000-0000-0000000000b1","role":"authenticated"}';
select ok(not public.can_upload_menu_import('d5d5d5d5-0000-0000-0000-000000000001/imports/d5500000-0000-4000-8000-000000000001.jpg'),
  'the 30-photo cap still holds for photos an import needs or that were just uploaded');
select ok(public.can_upload_menu_import('d5d5d5d5-0000-0000-0000-000000000002/imports/d5500000-0000-4000-8000-000000000001.jpg') is not true,
  'and a manager still cannot upload into another restaurant''s folder');
reset role;

-- 2. The stale list: old photos no pending, processing or ready import needs
set local role service_role;
set local request.jwt.claims to '{"role":"service_role"}';
select is(cardinality(public.menu_import_stale_objects('d5d5d5d5-0000-0000-0000-000000000001')), 20,
  'the 20 old photos no live import needs are stale');
select ok(
  not (public.menu_import_stale_objects('d5d5d5d5-0000-0000-0000-000000000001')
       && (select array_agg(format('d5d5d5d5-0000-0000-0000-000000000001/imports/d5400000-0000-4000-8000-%s.jpg', lpad(i::text, 12, '0')))
           from generate_series(1, 10) i)),
  'photos of a ready import are never stale');
select ok(
  'd5d5d5d5-0000-0000-0000-000000000001/imports/d5400000-0000-4000-8000-000000000011.jpg'
    = any (public.menu_import_stale_objects('d5d5d5d5-0000-0000-0000-000000000001')),
  'a timed-out import''s photos are stale');
select ok(
  not exists (select 1 from unnest(public.menu_import_stale_objects('d5d5d5d5-0000-0000-0000-000000000001')) p
              where p like '%/d5600000-%'),
  'photos uploaded in the last hour are never stale');
select is(public.menu_import_stale_objects('d5d5d5d5-0000-0000-0000-000000000002'), '{}'::text[],
  'another restaurant has nothing stale');
reset role;
update public.menu_imports set status = 'processing', started_at = now(), result = null
where restaurant_id = 'd5d5d5d5-0000-0000-0000-000000000001'
  and image_paths[1] = 'd5d5d5d5-0000-0000-0000-000000000001/imports/d5400000-0000-4000-8000-000000000001.jpg';
set local role service_role;
select is(cardinality(public.menu_import_stale_objects('d5d5d5d5-0000-0000-0000-000000000001')), 20,
  'nor are the photos of an import being read');
reset role;
update public.menu_imports set status = 'discarded'
where restaurant_id = 'd5d5d5d5-0000-0000-0000-000000000001' and status in ('ready', 'processing');
set local role service_role;
select is(cardinality(public.menu_import_stale_objects('d5d5d5d5-0000-0000-0000-000000000001')), 30,
  'once discarded, their old photos are stale too');
reset role;

set local storage.allow_delete_query = 'true';
delete from storage.objects where bucket_id = 'menu-imports' and name like 'd5d5d5d5-%';

-- 3. The key belongs to the provider and host it was saved for
set local role service_role;
set local request.jwt.claims to '{"role":"service_role"}';
select lives_ok($$ select public.admin_set_ai_settings('d5300000-0000-0000-0000-0000000000a1', true, 'anthropic',
  null, null, 'Using Anthropic') $$, 'an owner picks Anthropic');
select lives_ok($$ select public.admin_set_ai_key('d5300000-0000-0000-0000-0000000000a1',
  'dummy-key-for-tests-5555-anth', 'Saving the Anthropic key') $$, 'and saves its key');
select is(public.ai_runtime_config() - 'key' - 'model' - 'baseUrl',
  '{"enabled": true, "provider": "anthropic", "keyProvider": "anthropic", "keyMismatch": false}'::jsonb,
  'the key is bound to Anthropic');
select is(public.ai_runtime_config() ->> 'key', 'dummy-key-for-tests-5555-anth', 'and is used for Anthropic');
select is(public.ai_import_ready(),
  '{"enabled": true, "provider": "anthropic", "model": null, "baseUrl": null, "keyReady": true}'::jsonb,
  'ai_import_ready says a usable key is saved');
select lives_ok($$ select public.admin_set_ai_settings('d5300000-0000-0000-0000-0000000000a1', true, 'openai',
  'vision-model', null, 'Switching to OpenAI') $$, 'the owner switches to OpenAI without a new key');
select ok(
  public.ai_runtime_config() ->> 'key' is null
    and (public.ai_runtime_config() ->> 'keyMismatch')::boolean
    and public.ai_runtime_config() ->> 'keyProvider' = 'anthropic',
  'then the Anthropic key is never handed out for OpenAI');
select ok(
  not (public.ai_import_ready() ->> 'keyReady')::boolean
    and not (public.ai_import_ready() ? 'key')
    and public.ai_import_ready()::text not like '%dummy-key-for-tests%',
  'ai_import_ready says no usable key, and never carries the key');
select is((public.admin_get_settings() -> 'ai') - 'updatedAt',
  '{"enabled": true, "provider": "openai", "model": "vision-model", "baseUrl": null, "keySaved": true, "keyLast4": "anth", "keyProvider": "anthropic", "keyMismatch": true}'::jsonb,
  'the settings page learns the saved key is for Anthropic');
select lives_ok($$ select public.admin_set_ai_settings('d5300000-0000-0000-0000-0000000000a1', true, 'anthropic',
  null, 'https://llm-proxy.example.com/v1', 'Anthropic through another host') $$, 'Anthropic on another host');
select ok(public.ai_runtime_config() ->> 'key' is null and (public.ai_runtime_config() ->> 'keyMismatch')::boolean,
  'a key is never sent to another host either');
select lives_ok($$ select public.admin_set_ai_settings('d5300000-0000-0000-0000-0000000000a1', true, 'anthropic',
  null, 'https://API.anthropic.com', 'Anthropic with its own URL spelled out') $$, 'Anthropic with its default URL typed in');
select is(public.ai_runtime_config() ->> 'key', 'dummy-key-for-tests-5555-anth',
  'the same host spelled out is still the host the key was saved for');
select lives_ok($$ select public.admin_set_ai_settings('d5300000-0000-0000-0000-0000000000a1', true, 'openai',
  'vision-model', null, 'OpenAI again') $$, 'back to OpenAI');
select lives_ok($$ select public.admin_set_ai_key('d5300000-0000-0000-0000-0000000000a1',
  'dummy-key-for-tests-6666-open', 'Saving the OpenAI key') $$, 'and a key for it');
select ok(
  public.ai_runtime_config() ->> 'key' = 'dummy-key-for-tests-6666-open'
    and public.admin_get_settings() -> 'ai' ->> 'keyProvider' = 'openai'
    and not (public.admin_get_settings() -> 'ai' ->> 'keyMismatch')::boolean,
  'a new key is bound to the provider saved now');
select lives_ok($$ select public.admin_clear_ai_key('d5300000-0000-0000-0000-0000000000a1', 'Removing the key') $$,
  'the key is removed');
reset role;
select ok(
  (select key_provider is null and key_host is null and key_secret_id is null from public.ai_settings where id),
  'and its binding with it');

select * from finish();
rollback;
