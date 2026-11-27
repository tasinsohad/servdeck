begin;
create extension if not exists pgtap with schema extensions;
select plan(9);

-- Fixtures (run as postgres, which bypasses RLS)
insert into auth.users (id, email) values
  ('90000000-0000-0000-0000-0000000000a1', 'revfix-mia@example.com'),
  ('90000000-0000-0000-0000-0000000000a2', 'revfix-walt@example.com'),
  ('90000000-0000-0000-0000-0000000000a3', 'revfix-wendy@example.com');

insert into public.restaurants (id, name, slug, status) values
  ('9a9a9a9a-0000-0000-0000-000000000001', 'Revfix Alpha', 'revfix-alpha-test', 'active');

insert into public.staff (id, restaurant_id, user_id, name, role, phone, is_owner, on_shift) values
  ('9c000000-0000-0000-0000-0000000000a1', '9a9a9a9a-0000-0000-0000-000000000001', '90000000-0000-0000-0000-0000000000a1', 'Revfix Mia', 'manager', null, true, false),
  ('9c000000-0000-0000-0000-0000000000a2', '9a9a9a9a-0000-0000-0000-000000000001', '90000000-0000-0000-0000-0000000000a2', 'Revfix Walt', 'waiter', '+8801799990002', false, true),
  ('9c000000-0000-0000-0000-0000000000a3', '9a9a9a9a-0000-0000-0000-000000000001', '90000000-0000-0000-0000-0000000000a3', 'Revfix Wendy', 'waiter', '+8801799990003', false, true);

-- Only the manager has a subscription so far
insert into public.push_subscriptions (restaurant_id, staff_id, endpoint, p256dh, auth) values
  ('9a9a9a9a-0000-0000-0000-000000000001', '9c000000-0000-0000-0000-0000000000a1', 'https://push.example.com/revfix-mia', 'p-mia', 'a-mia');

-- Scheduling and privileges
select ok(
  exists (select 1 from cron.job
          where jobname = 'servdeck-reset-shifts' and schedule = '0 23 * * *'
            and command like '%public.reset_shifts()%'),
  'pg_cron resets shifts daily at 23:00 UTC (05:00 in Dhaka)');
select ok(
  not has_function_privilege('anon', 'public.reset_shifts()', 'execute')
    and not has_function_privilege('authenticated', 'public.reset_shifts()', 'execute')
    and not has_function_privilege('service_role', 'public.reset_shifts()', 'execute'),
  'only the database itself can reset shifts');
select ok(
  has_function_privilege('service_role', 'public.push_recipients(uuid, text)', 'execute')
    and not has_function_privilege('authenticated', 'public.push_recipients(uuid, text)', 'execute')
    and not has_function_privilege('anon', 'public.push_recipients(uuid, text)', 'execute'),
  'push_recipients keeps its grants');

-- Recipients
set local role service_role;
select is(
  (select string_agg(e ->> 'endpoint', ',' order by e ->> 'endpoint')
   from jsonb_array_elements(public.push_recipients('9a9a9a9a-0000-0000-0000-000000000001', 'floor')) e),
  'https://push.example.com/revfix-mia',
  'on-shift waiters with no subscription do not stop help calls reaching the managers');
select is(
  public.push_recipients('9a9a9a9a-0000-0000-0000-000000000001', 'waiters'),
  '[]'::jsonb, 'ready orders still go to subscribed waiters only');
reset role;
insert into public.push_subscriptions (restaurant_id, staff_id, endpoint, p256dh, auth) values
  ('9a9a9a9a-0000-0000-0000-000000000001', '9c000000-0000-0000-0000-0000000000a2', 'https://push.example.com/revfix-walt', 'p-walt', 'a-walt');
set local role service_role;
select is(
  (select string_agg(e ->> 'endpoint', ',' order by e ->> 'endpoint')
   from jsonb_array_elements(public.push_recipients('9a9a9a9a-0000-0000-0000-000000000001', 'floor')) e),
  'https://push.example.com/revfix-walt',
  'once an on-shift waiter has a subscription, help calls go to the waiters only');
select is(
  (select string_agg(e ->> 'endpoint', ',')
   from jsonb_array_elements(public.push_recipients('9a9a9a9a-0000-0000-0000-000000000001', 'waiters')) e),
  'https://push.example.com/revfix-walt', 'and so do ready orders');
reset role;

-- Shift reset
select cmp_ok(public.reset_shifts(), '>=', 2, 'the reset reports at least the two fixture waiters');
select is(
  (select count(*)::int from public.staff where restaurant_id = '9a9a9a9a-0000-0000-0000-000000000001' and on_shift),
  0, 'and nobody is on shift afterwards');

select * from finish();
rollback;
