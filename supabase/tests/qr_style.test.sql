begin;
create extension if not exists pgtap with schema extensions;
select plan(16);

insert into auth.users (id, email) values
  ('e1000000-0000-0000-0000-0000000000a1', 'p10qr-mona@example.com'),
  ('e1000000-0000-0000-0000-0000000000a2', 'p10qr-kabir@example.com'),
  ('e1000000-0000-0000-0000-0000000000b1', 'p10qr-other@example.com');
insert into public.restaurants (id, name, slug) values
  ('e1e1e1e1-0000-0000-0000-000000000001', 'P10 QR Alpha', 'p10qr-alpha-test'),
  ('e1e1e1e1-0000-0000-0000-000000000002', 'P10 QR Beta', 'p10qr-beta-test');
insert into public.staff (id, restaurant_id, user_id, name, role, phone, is_owner, on_shift) values
  ('e1100000-0000-0000-0000-0000000000a1', 'e1e1e1e1-0000-0000-0000-000000000001', 'e1000000-0000-0000-0000-0000000000a1', 'QR Mona', 'manager', null, true, false),
  ('e1100000-0000-0000-0000-0000000000a2', 'e1e1e1e1-0000-0000-0000-000000000001', 'e1000000-0000-0000-0000-0000000000a2', 'QR Kabir', 'waiter', '+8801866710102', false, true),
  ('e1100000-0000-0000-0000-0000000000b1', 'e1e1e1e1-0000-0000-0000-000000000002', 'e1000000-0000-0000-0000-0000000000b1', 'QR Other', 'manager', null, true, false);
-- Starter, as part 8's preset sets it: the branding line may not be removed.
update public.restaurants set plan = 'starter', qr_branding_removable = false
  where id = 'e1e1e1e1-0000-0000-0000-000000000001';

select ok(has_column_privilege('authenticated', 'public.restaurants', 'qr_style', 'SELECT'),
  'staff may read restaurants.qr_style');
select ok(not has_column_privilege('authenticated', 'public.restaurants', 'qr_style', 'UPDATE'),
  'staff may not write qr_style directly');
select ok(not has_column_privilege('anon', 'public.restaurants', 'qr_style', 'SELECT'),
  'guests never read qr_style');

set local role authenticated;
set local request.jwt.claims to '{"sub": "e1000000-0000-0000-0000-0000000000a1", "role": "authenticated"}';
select lives_ok($$ select public.save_qr_style('e1e1e1e1-0000-0000-0000-000000000001',
  '{"v": 1, "dots": "rounded", "hidePoweredBy": false}'::jsonb) $$, 'a manager saves a design');
select is((select qr_style ->> 'dots' from public.restaurants where id = 'e1e1e1e1-0000-0000-0000-000000000001'),
  'rounded', 'the manager reads the saved design');
select throws_ok($$ select public.save_qr_style('e1e1e1e1-0000-0000-0000-000000000001',
  '{"v": 1, "hidePoweredBy": true}'::jsonb) $$, '42501', 'branding_locked',
  'on Starter, removing Powered by Servdeck is refused');
select throws_ok($$ select public.save_qr_style('e1e1e1e1-0000-0000-0000-000000000001', '[1, 2]'::jsonb) $$,
  '22023', 'invalid_style', 'a design must be an object');
select throws_ok($$ select public.save_qr_style('e1e1e1e1-0000-0000-0000-000000000001',
  jsonb_build_object('v', 1, 'lines', jsonb_build_array(repeat('x', 5000)))) $$, '23514', null,
  'a design over 4096 bytes is refused');
select throws_ok($$ update public.restaurants set qr_style = '{}'::jsonb
  where id = 'e1e1e1e1-0000-0000-0000-000000000001' $$, '42501', null, 'a direct update is refused');
select throws_ok($$ select public.save_qr_style('e1e1e1e1-0000-0000-0000-000000000002', '{"v": 1}'::jsonb) $$,
  '42501', 'not_allowed', 'a manager cannot save another restaurant''s design');

set local request.jwt.claims to '{"sub": "e1000000-0000-0000-0000-0000000000a2", "role": "authenticated"}';
select throws_ok($$ select public.save_qr_style('e1e1e1e1-0000-0000-0000-000000000001', '{"v": 1}'::jsonb) $$,
  '42501', 'not_allowed', 'a waiter cannot save the design');
select is((select qr_style ->> 'dots' from public.restaurants where id = 'e1e1e1e1-0000-0000-0000-000000000001'),
  'rounded', 'a waiter reads the design (cards print the same for everyone)');
reset role;

-- Standard (or an admin's per-restaurant switch): removal allowed.
update public.restaurants set plan = 'standard', qr_branding_removable = true
  where id = 'e1e1e1e1-0000-0000-0000-000000000001';
set local role authenticated;
set local request.jwt.claims to '{"sub": "e1000000-0000-0000-0000-0000000000a1", "role": "authenticated"}';
select lives_ok($$ select public.save_qr_style('e1e1e1e1-0000-0000-0000-000000000001',
  '{"v": 1, "hidePoweredBy": true}'::jsonb) $$, 'when allowed, the branding line can be removed');
select lives_ok($$ select public.save_qr_style('e1e1e1e1-0000-0000-0000-000000000001', null) $$,
  'reset to the Servdeck default');
select is((select qr_style from public.restaurants where id = 'e1e1e1e1-0000-0000-0000-000000000001'), null,
  'reset clears the design');
reset role;

update public.restaurants set status = 'suspended' where id = 'e1e1e1e1-0000-0000-0000-000000000001';
set local role authenticated;
set local request.jwt.claims to '{"sub": "e1000000-0000-0000-0000-0000000000a1", "role": "authenticated"}';
select throws_ok($$ select public.save_qr_style('e1e1e1e1-0000-0000-0000-000000000001', '{"v": 1}'::jsonb) $$,
  '42501', 'restaurant_inactive', 'a suspended restaurant cannot save');
reset role;

select * from finish();
rollback;
