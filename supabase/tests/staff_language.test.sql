begin;
create extension if not exists pgtap with schema extensions;
select plan(12);

insert into auth.users (id, email) values
  ('d7000000-0000-0000-0000-0000000000a1', 'p1lang-mona@example.com'),
  ('d7000000-0000-0000-0000-0000000000a2', 'p1lang-kabir@example.com'),
  ('d7000000-0000-0000-0000-0000000000b1', 'p1lang-other@example.com');
insert into public.restaurants (id, name, slug) values
  ('d7d7d7d7-0000-0000-0000-000000000001', 'P1 Lang Alpha', 'p1lang-alpha-test'),
  ('d7d7d7d7-0000-0000-0000-000000000002', 'P1 Lang Beta', 'p1lang-beta-test');
insert into public.staff (id, restaurant_id, user_id, name, role, phone, is_owner, on_shift) values
  ('d7100000-0000-0000-0000-0000000000a1', 'd7d7d7d7-0000-0000-0000-000000000001', 'd7000000-0000-0000-0000-0000000000a1', 'Lang Mona', 'manager', null, true, false),
  ('d7100000-0000-0000-0000-0000000000a2', 'd7d7d7d7-0000-0000-0000-000000000001', 'd7000000-0000-0000-0000-0000000000a2', 'Lang Kabir', 'waiter', '+8801866710002', false, true),
  ('d7100000-0000-0000-0000-0000000000b1', 'd7d7d7d7-0000-0000-0000-000000000002', 'd7000000-0000-0000-0000-0000000000b1', 'Lang Other', 'manager', null, true, false);
insert into public.push_subscriptions (staff_id, restaurant_id, endpoint, p256dh, auth) values
  ('d7100000-0000-0000-0000-0000000000a2', 'd7d7d7d7-0000-0000-0000-000000000001', 'https://push.example.com/kabir', 'k', 'a');

select is((select staff_lang from public.restaurants where id = 'd7d7d7d7-0000-0000-0000-000000000001'), 'en',
  'restaurants default to English staff screens');
select is((select lang from public.staff where id = 'd7100000-0000-0000-0000-0000000000a2'), null,
  'a staff member starts with no personal language');
select throws_ok($$ update public.restaurants set staff_lang = 'fr' where id = 'd7d7d7d7-0000-0000-0000-000000000001' $$,
  '23514', null, 'only en and bn are allowed');

set local role authenticated;
set local request.jwt.claims to '{"sub": "d7000000-0000-0000-0000-0000000000a2", "role": "authenticated"}';
select lives_ok($$ select public.set_my_language('bn') $$, 'a waiter sets their own language');
select throws_ok($$ select public.set_my_language('fr') $$, '22023', 'invalid_language', 'unknown languages are refused');
select throws_ok($$ update public.staff set lang = 'en' where id = 'd7100000-0000-0000-0000-0000000000a2' $$,
  '42501', null, 'staff cannot write lang directly');
reset role;
select is((select lang from public.staff where id = 'd7100000-0000-0000-0000-0000000000a2'), 'bn',
  'set_my_language changed only the caller''s row');

select is((public.push_recipients('d7d7d7d7-0000-0000-0000-000000000001', 'floor') -> 0 ->> 'lang'), 'bn',
  'push recipients carry the recipient''s language');
update public.staff set lang = null where id = 'd7100000-0000-0000-0000-0000000000a2';
update public.restaurants set staff_lang = 'bn' where id = 'd7d7d7d7-0000-0000-0000-000000000001';
select is((public.push_recipients('d7d7d7d7-0000-0000-0000-000000000001', 'floor') -> 0 ->> 'lang'), 'bn',
  'with no personal language, the restaurant default applies');

update public.restaurants set status = 'suspended' where id = 'd7d7d7d7-0000-0000-0000-000000000001';
set local role authenticated;
set local request.jwt.claims to '{"sub": "d7000000-0000-0000-0000-0000000000a2", "role": "authenticated"}';
select throws_ok($$ select public.set_my_language('en') $$, '42501', 'restaurant_inactive', 'suspended restaurants are refused');
reset role;

select ok(has_column_privilege('authenticated', 'public.restaurants', 'staff_lang', 'SELECT'),
  'signed-in staff may read restaurants.staff_lang');
set local role authenticated;
set local request.jwt.claims to '{"sub": "d7000000-0000-0000-0000-0000000000a1", "role": "authenticated"}';
select is((select staff_lang from public.restaurants where id = 'd7d7d7d7-0000-0000-0000-000000000001'), 'bn',
  'a manager reads their restaurant''s staff_lang as authenticated');
reset role;

select * from finish();
rollback;
