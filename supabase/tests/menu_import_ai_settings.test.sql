begin;
create extension if not exists pgtap with schema extensions;
select plan(35);

-- Fixtures (run as postgres, which bypasses RLS). Keys are dummies: no test ever holds a real provider key.
insert into auth.users (id, email) values
  ('ad500000-0000-0000-0000-0000000000a1', 'p5ai-olive@example.com'),
  ('ad500000-0000-0000-0000-0000000000a2', 'p5ai-sami@example.com'),
  ('ad500000-0000-0000-0000-0000000000b1', 'p5ai-mona@example.com');
insert into public.platform_admins (user_id, role) values
  ('ad500000-0000-0000-0000-0000000000a1', 'owner'),
  ('ad500000-0000-0000-0000-0000000000a2', 'support');
insert into public.restaurants (id, name, slug) values
  ('ad5ad5ad-0000-0000-0000-000000000001', 'P5 AI Alpha', 'p5ai-alpha-test');
update public.restaurants set ai_import_enabled = true, ai_imports_per_month = 3
where id = 'ad5ad5ad-0000-0000-0000-000000000001';
insert into public.staff (restaurant_id, user_id, name, role, phone, is_owner) values
  ('ad5ad5ad-0000-0000-0000-000000000001', 'ad500000-0000-0000-0000-0000000000b1', 'AI Mona', 'manager', null, true);

-- Shape and privileges
select ok(
  (select relrowsecurity from pg_class where oid = 'public.ai_settings'::regclass)
    and not has_table_privilege('anon', 'public.ai_settings', 'select')
    and not has_table_privilege('authenticated', 'public.ai_settings', 'select')
    and not has_table_privilege('authenticated', 'public.ai_settings', 'update')
    and not has_table_privilege('service_role', 'public.ai_settings', 'select'),
  'browsers can never read the AI settings table');
select is(
  (select column_default from information_schema.columns
   where table_schema = 'public' and table_name = 'ai_settings' and column_name = 'enabled'),
  'false', 'the platform AI switch is off until an owner turns it on');
select ok(
  has_function_privilege('service_role', 'public.admin_set_ai_settings(uuid, boolean, text, text, text, text, inet)', 'execute')
    and has_function_privilege('service_role', 'public.admin_set_ai_key(uuid, text, text, inet)', 'execute')
    and has_function_privilege('service_role', 'public.admin_clear_ai_key(uuid, text, inet)', 'execute')
    and has_function_privilege('service_role', 'public.ai_runtime_config()', 'execute'),
  'the server saves and reads the AI settings');
select ok(
  not has_function_privilege('authenticated', 'public.admin_set_ai_settings(uuid, boolean, text, text, text, text, inet)', 'execute')
    and not has_function_privilege('anon', 'public.admin_set_ai_settings(uuid, boolean, text, text, text, text, inet)', 'execute')
    and not has_function_privilege('authenticated', 'public.admin_set_ai_key(uuid, text, text, inet)', 'execute')
    and not has_function_privilege('anon', 'public.admin_set_ai_key(uuid, text, text, inet)', 'execute')
    and not has_function_privilege('authenticated', 'public.admin_clear_ai_key(uuid, text, inet)', 'execute')
    and not has_function_privilege('anon', 'public.admin_clear_ai_key(uuid, text, inet)', 'execute')
    and not has_function_privilege('authenticated', 'public.ai_runtime_config()', 'execute')
    and not has_function_privilege('anon', 'public.ai_runtime_config()', 'execute'),
  'anon and signed-in users reach none of them');
select ok(
  not has_function_privilege('service_role', 'public.ai_settings_audit()', 'execute')
    and not has_function_privilege('authenticated', 'public.ai_settings_audit()', 'execute'),
  'the audit snapshot helper is internal');

set local role service_role;
set local request.jwt.claims to '{"role":"service_role"}';

-- Support admins are refused
select throws_ok($$ select public.admin_set_ai_settings('ad500000-0000-0000-0000-0000000000a2', true, 'anthropic',
  null, null, 'Turning AI on') $$, '42501', 'owner_only', 'a support admin cannot change the AI settings');
select throws_ok($$ select public.admin_set_ai_key('ad500000-0000-0000-0000-0000000000a2',
  'dummy-key-for-tests-0000', 'Saving a key') $$, '42501', 'owner_only', 'or save a key');
select throws_ok($$ select public.admin_clear_ai_key('ad500000-0000-0000-0000-0000000000a2', 'Removing the key') $$,
  '42501', 'owner_only', 'or remove one');
select throws_ok($$ select public.admin_set_ai_settings('ad500000-0000-0000-0000-0000000000b1', true, 'anthropic',
  null, null, 'Turning AI on') $$, '42501', 'not_admin', 'a restaurant manager is not an admin');

-- Validation
select throws_ok($$ select public.admin_set_ai_settings('ad500000-0000-0000-0000-0000000000a1', true, 'custom',
  'some-model', '', 'Custom provider') $$, '22023', 'invalid_ai_settings', 'a custom provider needs a base URL');
select throws_ok($$ select public.admin_set_ai_settings('ad500000-0000-0000-0000-0000000000a1', true, 'openai',
  'some-model', 'http://api.example.com/v1', 'Plain http') $$, '22023', 'invalid_ai_settings', 'base URLs are https only');
select throws_ok($$ select public.admin_set_ai_settings('ad500000-0000-0000-0000-0000000000a1', true, 'acme',
  null, null, 'Unknown provider') $$, '22023', 'invalid_ai_settings', 'only the listed providers');
select throws_ok($$ select public.admin_set_ai_settings('ad500000-0000-0000-0000-0000000000a1', true, 'anthropic',
  null, null, 'x') $$, '22023', 'invalid_reason', 'every change needs a reason');
select throws_ok($$ select public.admin_set_ai_key('ad500000-0000-0000-0000-0000000000a1', 'short', 'Saving a key') $$,
  '22023', 'invalid_ai_key', 'a key is at least 10 characters');
select throws_ok($$ select public.admin_set_ai_key('ad500000-0000-0000-0000-0000000000a1',
  'dummy key with spaces', 'Saving a key') $$, '22023', 'invalid_ai_key', 'and has no spaces');

-- An owner saves the provider and a key
select lives_ok($$ select public.admin_set_ai_settings('ad500000-0000-0000-0000-0000000000a1', true, 'custom',
  ' my-vision-model ', 'https://llm.example.com/v1', 'Trying a custom provider') $$,
  'an owner turns AI import on with a custom provider');
select lives_ok($$ select public.admin_set_ai_key('ad500000-0000-0000-0000-0000000000a1',
  'dummy-key-for-tests-0000-abcd', 'Saving the provider key') $$, 'and saves its key');
select is(public.ai_runtime_config(),
  '{"enabled": true, "provider": "custom", "model": "my-vision-model", "baseUrl": "https://llm.example.com/v1", "keyProvider": "custom", "keyMismatch": false, "key": "dummy-key-for-tests-0000-abcd"}'::jsonb,
  'the server reads the settings and the key back from Vault');
select is((public.admin_get_settings() -> 'ai') - 'updatedAt',
  '{"enabled": true, "provider": "custom", "model": "my-vision-model", "baseUrl": "https://llm.example.com/v1", "keySaved": true, "keyLast4": "abcd", "keyProvider": "custom", "keyMismatch": false}'::jsonb,
  'the settings page sees only that a key is saved and its last 4 characters');
reset role;
select set_config('test.secret_id', (select key_secret_id::text from public.ai_settings where id), true);
select ok(
  (select count(*) = 1 from vault.secrets where name = 'servdeck_ai_key' and id::text = current_setting('test.secret_id'))
    and (select to_jsonb(a)::text not like '%dummy-key-for-tests%' from public.ai_settings a where a.id)
    and (select s.secret not like '%dummy-key-for-tests%' from vault.secrets s where s.name = 'servdeck_ai_key'),
  'the key is stored encrypted in Vault, never in a normal column');
select ok(
  public.admin_get_settings()::text not like '%dummy-key-for-tests%'
    and public.admin_get_settings()::text not like '%' || current_setting('test.secret_id') || '%'
    and public.get_public_settings()::text not like '%dummy-key-for-tests%'
    and not (public.get_public_settings() ? 'ai'),
  'neither the admin settings read nor the public settings carry the key or its secret id');
set local role service_role;
select lives_ok($$ select public.admin_set_ai_key('ad500000-0000-0000-0000-0000000000a1',
  'dummy-key-for-tests-1111-wxyz', 'Replacing the provider key') $$, 'an owner replaces the key');
select is(public.ai_runtime_config() ->> 'key', 'dummy-key-for-tests-1111-wxyz', 'the new key is the one used');
reset role;
select is((select count(*)::int from vault.secrets where name = 'servdeck_ai_key'), 1,
  'replacing a key updates the same Vault secret');
set local role service_role;
select lives_ok($$ select public.admin_clear_ai_key('ad500000-0000-0000-0000-0000000000a1', 'Removing the provider key') $$,
  'an owner removes the key');
select ok(
  public.ai_runtime_config() ->> 'key' is null
    and (public.admin_get_settings() -> 'ai' ->> 'keySaved') = 'false'
    and public.admin_get_settings() -> 'ai' ->> 'keyLast4' is null,
  'then no key is saved');
reset role;
select is((select count(*)::int from vault.secrets where name = 'servdeck_ai_key'), 0,
  'and its Vault secret is deleted');

-- The audit log: one row per change, only the safe summary
select is(
  (select string_agg(action, ',' order by id) from public.admin_audit_log
   where admin_user_id = 'ad500000-0000-0000-0000-0000000000a1'),
  'ai_settings_updated,ai_key_saved,ai_key_saved,ai_key_removed', 'each change writes one audit row');
select ok(
  (select bool_and(
       (coalesce(before::text, '') || after::text) not like '%dummy-key-for-tests%'
       and (coalesce(before::text, '') || after::text) not like '%' || current_setting('test.secret_id') || '%'
       and (select array_agg(k order by k) from jsonb_object_keys(after) k)
           = array['baseUrlSet', 'enabled', 'keyLast4', 'keySet', 'model', 'provider'])
   from public.admin_audit_log where admin_user_id = 'ad500000-0000-0000-0000-0000000000a1'),
  'audit rows hold only {enabled, provider, model, baseUrlSet, keySet, keyLast4} — never the key or its secret id');
select is(
  (select after ->> 'keyLast4' from public.admin_audit_log
   where admin_user_id = 'ad500000-0000-0000-0000-0000000000a1' and action = 'ai_key_saved' order by id limit 1),
  'abcd', 'and the last 4 characters of a saved key');

-- The platform switch: off blocks every restaurant, on top of their own switch and monthly limit
set local role service_role;
select lives_ok($$ select public.admin_set_ai_settings('ad500000-0000-0000-0000-0000000000a1', false, 'anthropic',
  null, null, 'Pausing AI import') $$, 'an owner turns AI import off for everyone');
reset role;
set local role authenticated;
set local request.jwt.claims to '{"sub":"ad500000-0000-0000-0000-0000000000b1","role":"authenticated"}';
select throws_ok(
  $$ select public.create_menu_import('ad5ad5ad-0000-0000-0000-000000000001',
       array['ad5ad5ad-0000-0000-0000-000000000001/imports/ad520000-0000-4000-8000-000000000001.jpg']) $$,
  'P0001', 'ai_import_disabled', 'then no restaurant can start an import');
select ok(
  (public.get_menu_import_quota('ad5ad5ad-0000-0000-0000-000000000001') ->> 'enabled') = 'false'
    and not public.can_upload_menu_import('ad5ad5ad-0000-0000-0000-000000000001/imports/ad520000-0000-4000-8000-000000000001.jpg'),
  'the quota says off and import photos cannot be uploaded');
reset role;
set local role service_role;
set local request.jwt.claims to '{"role":"service_role"}';
select lives_ok($$ select public.admin_set_ai_settings('ad500000-0000-0000-0000-0000000000a1', true, 'anthropic',
  null, null, 'AI import back on') $$, 'turned on again');
reset role;
set local role authenticated;
set local request.jwt.claims to '{"sub":"ad500000-0000-0000-0000-0000000000b1","role":"authenticated"}';
select ok(public.create_menu_import('ad5ad5ad-0000-0000-0000-000000000001',
    array['ad5ad5ad-0000-0000-0000-000000000001/imports/ad520000-0000-4000-8000-000000000001.jpg']) is not null,
  'a restaurant with its own switch on can import again');
reset role;

select * from finish();
rollback;
