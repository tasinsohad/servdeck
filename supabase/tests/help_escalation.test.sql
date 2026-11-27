begin;
create extension if not exists pgtap with schema extensions;
select plan(19);

-- Fixtures (run as postgres, which bypasses RLS)
insert into auth.users (id, email) values
  ('80000000-0000-0000-0000-0000000000a1', 'escalate-ema@example.com'),
  ('80000000-0000-0000-0000-0000000000a2', 'escalate-wes@example.com');

insert into public.restaurants (id, name, slug, status) values
  ('8a8a8a8a-0000-0000-0000-000000000001', 'Esc Alpha', 'escalate-alpha-test', 'active'),
  ('8b8b8b8b-0000-0000-0000-000000000002', 'Esc Beta', 'escalate-beta-test', 'suspended');

insert into public.staff (id, restaurant_id, user_id, name, role, phone, is_owner, on_shift) values
  ('8c000000-0000-0000-0000-0000000000a1', '8a8a8a8a-0000-0000-0000-000000000001', '80000000-0000-0000-0000-0000000000a1', 'Esc Ema', 'manager', null, true, false),
  ('8c000000-0000-0000-0000-0000000000a2', '8a8a8a8a-0000-0000-0000-000000000001', '80000000-0000-0000-0000-0000000000a2', 'Esc Wes', 'waiter', '+8801799980002', false, true);

insert into public.tables (id, restaurant_id, label, qr_code) values
  ('8d000000-0000-0000-0000-000000000001', '8a8a8a8a-0000-0000-0000-000000000001', 'A1', 'aaaaaaaaaaaaaaaaaaaaaaaaaaaa9001'),
  ('8d000000-0000-0000-0000-000000000002', '8a8a8a8a-0000-0000-0000-000000000001', 'A2', 'aaaaaaaaaaaaaaaaaaaaaaaaaaaa9002'),
  ('8d000000-0000-0000-0000-000000000003', '8a8a8a8a-0000-0000-0000-000000000001', 'A3', 'aaaaaaaaaaaaaaaaaaaaaaaaaaaa9003'),
  ('8d000000-0000-0000-0000-000000000004', '8b8b8b8b-0000-0000-0000-000000000002', 'B1', 'bbbbbbbbbbbbbbbbbbbbbbbbbbbb9001');

insert into public.table_sessions (id, restaurant_id, table_id) values
  ('8e000000-0000-0000-0000-000000000001', '8a8a8a8a-0000-0000-0000-000000000001', '8d000000-0000-0000-0000-000000000001'),
  ('8e000000-0000-0000-0000-000000000002', '8a8a8a8a-0000-0000-0000-000000000001', '8d000000-0000-0000-0000-000000000002'),
  ('8e000000-0000-0000-0000-000000000003', '8a8a8a8a-0000-0000-0000-000000000001', '8d000000-0000-0000-0000-000000000003'),
  ('8e000000-0000-0000-0000-000000000004', '8b8b8b8b-0000-0000-0000-000000000002', '8d000000-0000-0000-0000-000000000004');

-- c1 open 3 min · c2 open 1 min · c3 claimed 5 min · c4 open 5 min (suspended restaurant) · c5 open 61 min
insert into public.help_calls (id, restaurant_id, session_id, table_id, type, status, created_at, claimed_by, claimed_at) values
  ('8f000000-0000-0000-0000-000000000001', '8a8a8a8a-0000-0000-0000-000000000001', '8e000000-0000-0000-0000-000000000001',
   '8d000000-0000-0000-0000-000000000001', 'waiter', 'open', now() - interval '3 minutes', null, null),
  ('8f000000-0000-0000-0000-000000000002', '8a8a8a8a-0000-0000-0000-000000000001', '8e000000-0000-0000-0000-000000000002',
   '8d000000-0000-0000-0000-000000000002', 'bill', 'open', now() - interval '1 minute', null, null),
  ('8f000000-0000-0000-0000-000000000003', '8a8a8a8a-0000-0000-0000-000000000001', '8e000000-0000-0000-0000-000000000002',
   '8d000000-0000-0000-0000-000000000002', 'water', 'claimed', now() - interval '5 minutes',
   '8c000000-0000-0000-0000-0000000000a2', now() - interval '4 minutes'),
  ('8f000000-0000-0000-0000-000000000004', '8b8b8b8b-0000-0000-0000-000000000002', '8e000000-0000-0000-0000-000000000004',
   '8d000000-0000-0000-0000-000000000004', 'waiter', 'open', now() - interval '5 minutes', null, null),
  ('8f000000-0000-0000-0000-000000000005', '8a8a8a8a-0000-0000-0000-000000000001', '8e000000-0000-0000-0000-000000000003',
   '8d000000-0000-0000-0000-000000000003', 'waiter', 'open', now() - interval '61 minutes', null, null);

-- The dev database is shared and may hold open calls from other runs (the cron job escalates them for real):
-- set them aside, inside this transaction only, so the counts below are about the fixtures.
update public.help_calls set status = 'cancelled', done_at = now()
  where status in ('open', 'claimed') and id not in (
    '8f000000-0000-0000-0000-000000000001', '8f000000-0000-0000-0000-000000000002', '8f000000-0000-0000-0000-000000000003',
    '8f000000-0000-0000-0000-000000000004', '8f000000-0000-0000-0000-000000000005');

insert into public.push_subscriptions (restaurant_id, staff_id, endpoint, p256dh, auth) values
  ('8a8a8a8a-0000-0000-0000-000000000001', '8c000000-0000-0000-0000-0000000000a2', 'https://push.example.com/escalate-wes', 'p-wes', 'a-wes');

-- Scheduling and privileges
select ok(
  exists (select 1 from cron.job
          where jobname = 'servdeck-escalate-help-calls' and schedule = '* * * * *'
            and command like '%public.run_help_call_escalation()%'),
  'pg_cron runs the escalation every minute');
select ok(
  not has_function_privilege('anon', 'public.escalate_help_calls()', 'execute')
    and not has_function_privilege('authenticated', 'public.escalate_help_calls()', 'execute')
    and not has_function_privilege('service_role', 'public.escalate_help_calls()', 'execute')
    and not has_function_privilege('authenticated', 'public.run_help_call_escalation()', 'execute')
    and not has_function_privilege('service_role', 'public.run_help_call_escalation()', 'execute')
    and has_function_privilege('service_role', 'public.take_escalations()', 'execute')
    and not has_function_privilege('authenticated', 'public.take_escalations()', 'execute')
    and not has_function_privilege('anon', 'public.take_escalations()', 'execute'),
  'escalation runs inside the database; only the server takes escalations to push');

-- Escalating
select is(public.escalate_help_calls(), 1, 'one call has waited 2 minutes');
select is(
  (select escalation_count || ':' || (escalated_at = now()) from public.help_calls where id = '8f000000-0000-0000-0000-000000000001'),
  '1:true', 'it is escalated now, for the first time');
select is(
  (select string_agg(escalation_count::text, ',' order by id) from public.help_calls
   where id in ('8f000000-0000-0000-0000-000000000002', '8f000000-0000-0000-0000-000000000003',
                '8f000000-0000-0000-0000-000000000004', '8f000000-0000-0000-0000-000000000005')),
  '0,0,0,0', 'newer, claimed, suspended-restaurant and hour-old calls are left alone');
select is(public.escalate_help_calls(), 0, 'running again right away escalates nothing');
update public.help_calls set escalated_at = now() - interval '2 minutes' where id = '8f000000-0000-0000-0000-000000000001';
select is(public.escalate_help_calls(), 1, 'an open call escalates again 2 minutes after its last escalation');
select is(
  (select escalation_count from public.help_calls where id = '8f000000-0000-0000-0000-000000000001'),
  2, 'and counts it');

-- Taking escalations to push (service role, as /api/push/escalations does)
set local request.jwt.claims to '{"role":"service_role"}';
set local role service_role;
do $$
begin
  perform set_config('test.taken', public.take_escalations()::text, true);
end
$$;
reset role;
select is(jsonb_array_length(current_setting('test.taken')::jsonb), 1, 'the route takes the escalated call');
select is(
  (current_setting('test.taken')::jsonb #>> '{0,tableLabel}') || ':' || (current_setting('test.taken')::jsonb #>> '{0,escalationCount}')
    || ':' || (current_setting('test.taken')::jsonb #>> '{0,type}'),
  'A1:2:waiter', 'with its table, how often it escalated and what was asked for');
select is(
  current_setting('test.taken')::jsonb #>> '{0,recipients,0,endpoint}',
  'https://push.example.com/escalate-wes', 'and the waiters on shift to push');
select ok(
  (select escalation_pushed_at = escalated_at from public.help_calls where id = '8f000000-0000-0000-0000-000000000001'),
  'that escalation is marked as pushed');
set local role service_role;
select is(public.take_escalations(), '[]'::jsonb, 'each escalation is pushed once');
reset role;

-- two more minutes pass (now() cannot move inside a transaction, so back-date what was pushed as well)
update public.help_calls set escalated_at = now() - interval '2 minutes', escalation_pushed_at = now() - interval '2 minutes'
  where id = '8f000000-0000-0000-0000-000000000001';
do $$
begin
  perform public.escalate_help_calls();
end
$$;
set local role service_role;
select is(jsonb_array_length(public.take_escalations()), 1, 'a later escalation of the same call is pushed again');
reset role;

update public.help_calls set created_at = now() - interval '3 minutes' where id = '8f000000-0000-0000-0000-000000000002';
do $$
begin
  perform public.escalate_help_calls();
end
$$;
update public.help_calls set status = 'claimed', claimed_by = '8c000000-0000-0000-0000-0000000000a2', claimed_at = now()
  where id = '8f000000-0000-0000-0000-000000000002';
set local role service_role;
select is(public.take_escalations(), '[]'::jsonb, 'a call someone took in the meantime is not pushed');
reset role;
select ok(
  pg_get_functiondef('public.take_escalations()'::regprocedure) ~* 'for update skip locked',
  'concurrent takers skip rows another one is taking');

update public.help_calls set escalated_at = now() - interval '2 minutes' where id = '8f000000-0000-0000-0000-000000000001';
select lives_ok(
  $$ select public.run_help_call_escalation() $$,
  'the cron job runs (it posts to the app only when Vault holds its URL and secret; this transaction rolls back)');

set local request.jwt.claims to '{"role":"anon"}';
set local role anon;
select throws_ok(
  $$ select public.take_escalations() $$,
  '42501', null,
  'anon cannot take escalations');
reset role;
set local role authenticated;
set local request.jwt.claims to '{"sub":"80000000-0000-0000-0000-0000000000a2","role":"authenticated"}';
select throws_ok(
  $$ select public.escalate_help_calls() $$,
  '42501', null,
  'staff cannot escalate calls themselves');
reset role;

select * from finish();
rollback;
