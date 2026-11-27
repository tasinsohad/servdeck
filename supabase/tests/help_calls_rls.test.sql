begin;
create extension if not exists pgtap with schema extensions;
select plan(29);

-- Fixtures (run as postgres, which bypasses RLS)
insert into auth.users (id, email) values
  ('40000000-0000-0000-0000-0000000000a1', 'helprls-hana@example.com'),
  ('40000000-0000-0000-0000-0000000000a2', 'helprls-wahid@example.com'),
  ('40000000-0000-0000-0000-0000000000a3', 'helprls-kona@example.com'),
  ('40000000-0000-0000-0000-0000000000b1', 'helprls-bilal@example.com');

insert into public.restaurants (id, name, slug) values
  ('4a4a4a4a-0000-0000-0000-000000000001', 'Help Rls Alpha', 'helprls-alpha-test'),
  ('4b4b4b4b-0000-0000-0000-000000000002', 'Help Rls Beta', 'helprls-beta-test');

insert into public.staff (id, restaurant_id, user_id, name, role, phone, is_owner) values
  ('4c000000-0000-0000-0000-0000000000a1', '4a4a4a4a-0000-0000-0000-000000000001', '40000000-0000-0000-0000-0000000000a1', 'Rls Hana', 'manager', null, true),
  ('4c000000-0000-0000-0000-0000000000a2', '4a4a4a4a-0000-0000-0000-000000000001', '40000000-0000-0000-0000-0000000000a2', 'Rls Wahid', 'waiter', '+8801799940002', false),
  ('4c000000-0000-0000-0000-0000000000a3', '4a4a4a4a-0000-0000-0000-000000000001', '40000000-0000-0000-0000-0000000000a3', 'Rls Kona', 'kitchen', '+8801799940003', false),
  ('4c000000-0000-0000-0000-0000000000b1', '4b4b4b4b-0000-0000-0000-000000000002', '40000000-0000-0000-0000-0000000000b1', 'Rls Bilal', 'waiter', '+8801799940011', false);

insert into public.tables (id, restaurant_id, label, qr_code) values
  ('4d000000-0000-0000-0000-000000000001', '4a4a4a4a-0000-0000-0000-000000000001', 'A1', 'aaaaaaaaaaaaaaaaaaaaaaaaaaaa5001');

insert into public.table_sessions (id, restaurant_id, table_id) values
  ('4e000000-0000-0000-0000-000000000001', '4a4a4a4a-0000-0000-0000-000000000001', '4d000000-0000-0000-0000-000000000001');

insert into public.help_calls (id, restaurant_id, session_id, table_id, type) values
  ('4f000000-0000-0000-0000-000000000001', '4a4a4a4a-0000-0000-0000-000000000001',
   '4e000000-0000-0000-0000-000000000001', '4d000000-0000-0000-0000-000000000001', 'waiter');

insert into public.push_subscriptions (restaurant_id, staff_id, endpoint, p256dh, auth) values
  ('4a4a4a4a-0000-0000-0000-000000000001', '4c000000-0000-0000-0000-0000000000a2', 'https://push.example.com/helprls-wahid', 'p-wahid', 'a-wahid'),
  ('4a4a4a4a-0000-0000-0000-000000000001', '4c000000-0000-0000-0000-0000000000a3', 'https://push.example.com/helprls-kona', 'p-kona', 'a-kona');

-- Privileges: calls change through RPCs only; subscriptions are written through RPCs and read by the server
select ok(
  not has_table_privilege('anon', 'public.help_calls', 'select')
    and not has_table_privilege('anon', 'public.push_subscriptions', 'select'),
  'anon has no access to help calls or push subscriptions');
select ok(
  not has_table_privilege('authenticated', 'public.help_calls', 'insert, update, delete')
    and not has_table_privilege('authenticated', 'public.push_subscriptions', 'insert, update, delete'),
  'signed-in users cannot write help calls or push subscriptions directly');
select ok(
  has_table_privilege('authenticated', 'public.help_calls', 'select'),
  'staff read help calls through RLS');
select ok(
  has_column_privilege('authenticated', 'public.push_subscriptions', 'staff_id', 'select')
    and has_column_privilege('authenticated', 'public.push_subscriptions', 'last_success_at', 'select')
    and not has_column_privilege('authenticated', 'public.push_subscriptions', 'endpoint', 'select')
    and not has_column_privilege('authenticated', 'public.push_subscriptions', 'p256dh', 'select')
    and not has_column_privilege('authenticated', 'public.push_subscriptions', 'auth', 'select'),
  'browsers may see who has push, never the endpoint or keys');

-- Realtime
select ok(
  exists (select 1 from pg_publication_tables
          where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = 'help_calls'),
  'help calls are published to Realtime');
select ok(
  exists (select 1 from pg_publication_tables
          where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = 'menu_items'),
  'dishes are published to Realtime for the kitchen');
select ok(
  not exists (select 1 from pg_publication_tables
              where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = 'push_subscriptions'),
  'push subscriptions are not published');

-- Indexes the queries need
select ok(
  exists (select 1 from pg_indexes where schemaname = 'public' and indexname = 'help_calls_one_active_per_type')
    and exists (select 1 from pg_indexes where schemaname = 'public' and indexname = 'help_calls_session_idx')
    and exists (select 1 from pg_indexes where schemaname = 'public' and indexname = 'help_calls_active_idx')
    and exists (select 1 from pg_indexes where schemaname = 'public' and indexname = 'help_calls_open_idx'),
  'help calls are indexed for cooldowns, staff lists and escalation');
select ok(
  exists (select 1 from pg_indexes where schemaname = 'public' and indexname = 'table_sessions_closed_idx')
    and exists (select 1 from pg_indexes where schemaname = 'public' and indexname = 'orders_restaurant_placed_idx'),
  'tabs and orders are indexed for today''s overview');

-- Constraints
select throws_ok(
  $$ insert into public.help_calls (restaurant_id, session_id, table_id, type)
     values ('4a4a4a4a-0000-0000-0000-000000000001', '4e000000-0000-0000-0000-000000000001',
             '4d000000-0000-0000-0000-000000000001', 'waiter') $$,
  '23505', null,
  'a tab has at most one open call of each type');
select lives_ok(
  $$ insert into public.help_calls (id, restaurant_id, session_id, table_id, type)
     values ('4f000000-0000-0000-0000-000000000002', '4a4a4a4a-0000-0000-0000-000000000001',
             '4e000000-0000-0000-0000-000000000001', '4d000000-0000-0000-0000-000000000001', 'water') $$,
  'but can call for water while a waiter call is open');
select throws_ok(
  $$ insert into public.help_calls (restaurant_id, session_id, table_id, type)
     values ('4a4a4a4a-0000-0000-0000-000000000001', '4e000000-0000-0000-0000-000000000001',
             '4d000000-0000-0000-0000-000000000001', 'coffee') $$,
  '22P02', null,
  'only waiter, bill and water calls exist');
select throws_ok(
  $$ insert into public.help_calls (restaurant_id, session_id, table_id, type, status)
     values ('4a4a4a4a-0000-0000-0000-000000000001', '4e000000-0000-0000-0000-000000000001',
             '4d000000-0000-0000-0000-000000000001', 'bill', 'claimed') $$,
  '23514', null,
  'a claimed call records when it was claimed');
select throws_ok(
  $$ insert into public.help_calls (restaurant_id, session_id, table_id, type, status)
     values ('4a4a4a4a-0000-0000-0000-000000000001', '4e000000-0000-0000-0000-000000000001',
             '4d000000-0000-0000-0000-000000000001', 'bill', 'done') $$,
  '23514', null,
  'a finished call records when it finished');
select throws_ok(
  $$ insert into public.help_calls (restaurant_id, session_id, table_id, type, escalation_count)
     values ('4a4a4a4a-0000-0000-0000-000000000001', '4e000000-0000-0000-0000-000000000001',
             '4d000000-0000-0000-0000-000000000001', 'bill', 1) $$,
  '23514', null,
  'an escalated call records when it escalated');
select throws_ok(
  $$ insert into public.help_calls (restaurant_id, session_id, table_id, type)
     values ('4b4b4b4b-0000-0000-0000-000000000002', '4e000000-0000-0000-0000-000000000001',
             '4d000000-0000-0000-0000-000000000001', 'bill') $$,
  '23503', null,
  'a call belongs to a tab and table of its own restaurant');
select throws_ok(
  $$ update public.table_sessions set paid = true where id = '4e000000-0000-0000-0000-000000000001' $$,
  '23514', null,
  'an open tab cannot be paid');
select throws_ok(
  $$ insert into public.push_subscriptions (restaurant_id, staff_id, endpoint, p256dh, auth)
     values ('4a4a4a4a-0000-0000-0000-000000000001', '4c000000-0000-0000-0000-0000000000a1',
             'http://push.example.com/plain', 'p', 'a') $$,
  '23514', null,
  'push endpoints are https');
select throws_ok(
  $$ insert into public.push_subscriptions (restaurant_id, staff_id, endpoint, p256dh, auth)
     values ('4a4a4a4a-0000-0000-0000-000000000001', '4c000000-0000-0000-0000-0000000000a1',
             'https://push.example.com/helprls-wahid', 'p', 'a') $$,
  '23505', null,
  'an endpoint is stored once');
select throws_ok(
  $$ insert into public.push_subscriptions (restaurant_id, staff_id, endpoint, p256dh, auth)
     values ('4a4a4a4a-0000-0000-0000-000000000001', '4c000000-0000-0000-0000-0000000000b1',
             'https://push.example.com/helprls-bilal', 'p', 'a') $$,
  '23503', null,
  'a subscription belongs to staff of its own restaurant');

-- Wahid, waiter at Alpha
set local role authenticated;
set local request.jwt.claims to '{"sub":"40000000-0000-0000-0000-0000000000a2","role":"authenticated"}';
select is((select count(*)::int from public.help_calls), 2, 'a waiter reads his restaurant''s help calls');
select throws_ok(
  $$ update public.help_calls set status = 'cancelled', done_at = now() $$,
  '42501', null,
  'help calls cannot be updated directly');
select is((select count(staff_id)::int from public.push_subscriptions), 1, 'staff see only their own subscriptions');
select throws_ok(
  $$ select endpoint from public.push_subscriptions $$,
  '42501', null,
  'and never the endpoint');
select throws_ok(
  $$ insert into public.push_subscriptions (restaurant_id, staff_id, endpoint, p256dh, auth)
     values ('4a4a4a4a-0000-0000-0000-000000000001', '4c000000-0000-0000-0000-0000000000a2',
             'https://push.example.com/helprls-direct', 'p', 'a') $$,
  '42501', null,
  'subscriptions are saved through the RPC only');

-- Hana, manager at Alpha
set local request.jwt.claims to '{"sub":"40000000-0000-0000-0000-0000000000a1","role":"authenticated"}';
select is((select count(staff_id)::int from public.push_subscriptions), 2, 'a manager sees who on the team has push');

-- Bilal, waiter at Beta
set local request.jwt.claims to '{"sub":"40000000-0000-0000-0000-0000000000b1","role":"authenticated"}';
select is((select count(*)::int from public.help_calls), 0, 'another restaurant sees none of these calls');
select is((select count(staff_id)::int from public.push_subscriptions), 0, 'nor their subscriptions');
reset role;

select lives_ok(
  $$ update public.table_sessions set status = 'closed', closed_at = now(), paid = false
     where id = '4e000000-0000-0000-0000-000000000001' $$,
  'a closed tab may be unpaid (closed without payment)');

select * from finish();
rollback;
