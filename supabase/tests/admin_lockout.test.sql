begin;
create extension if not exists pgtap with schema extensions;
select plan(13);

insert into auth.users (id, email) values
  ('a7000000-0000-0000-0000-0000000000a1', 'p6lock-olive@example.com');
insert into public.platform_admins (user_id, role) values ('a7000000-0000-0000-0000-0000000000a1', 'owner');

set local role service_role;
set local request.jwt.claims to '{"role":"service_role"}';

select is(public.admin_login_blocked('p6lock-olive@example.com', '198.51.100.20'), false, 'no failures: not blocked');

select public.admin_record_failed_login('P6Lock-Olive@Example.com', 'password', '198.51.100.21') from generate_series(1, 4);
select is(public.admin_login_blocked('p6lock-olive@example.com', '198.51.100.20'), false, '4 failures: not blocked');
select public.admin_record_failed_login('p6lock-olive@example.com', 'totp', '198.51.100.22');
select is(public.admin_login_blocked('P6LOCK-olive@example.com', '198.51.100.20'), true, '5 failures for the email (any case): blocked');
select is(public.admin_login_blocked('p6lock-other@example.com', '198.51.100.20'), false, 'another email is not blocked');

-- an email that does not exist is counted too, and answers the same way
select public.admin_record_failed_login('ghost@example.com', 'password', '198.51.100.23') from generate_series(1, 5);
select is(public.admin_login_blocked('ghost@example.com', null), true, 'an unknown email is blocked the same way');

-- by the admin's id, whatever email was typed
reset role;
delete from public.admin_login_attempts where user_id = 'a7000000-0000-0000-0000-0000000000a1';
insert into public.admin_login_attempts (user_id, email) values
  ('a7000000-0000-0000-0000-0000000000a1', 'x1@example.com'), ('a7000000-0000-0000-0000-0000000000a1', 'x2@example.com'),
  ('a7000000-0000-0000-0000-0000000000a1', 'x3@example.com'), ('a7000000-0000-0000-0000-0000000000a1', 'x4@example.com'),
  ('a7000000-0000-0000-0000-0000000000a1', 'x5@example.com');
set local role service_role;
select is(public.admin_login_blocked('p6lock-olive@example.com', null), true, 'failures under the admin id count with other emails');

-- the 15-minute window
reset role;
update public.admin_login_attempts set created_at = now() - interval '16 minutes'
  where user_id = 'a7000000-0000-0000-0000-0000000000a1';
set local role service_role;
select is(public.admin_login_blocked('p6lock-olive@example.com', null), false, 'old failures no longer count');

-- the per-address rule
reset role;
insert into public.admin_login_attempts (email, ip)
select 'spray' || g || '@example.com', '198.51.100.30' from generate_series(1, 19) g;
set local role service_role;
select is(public.admin_login_blocked('fresh@example.com', '198.51.100.30'), false, '19 failures from one address: not blocked');
select public.admin_record_failed_login('spray20@example.com', 'password', '198.51.100.30');
select is(public.admin_login_blocked('fresh@example.com', '198.51.100.30'), true, '20 failures from one address: blocked for any email');
select is(public.admin_login_blocked('fresh@example.com', 'not an ip'), false, 'a malformed address counts as none');

-- the lockout counts every failure, while the audit log keeps its cap
reset role;
insert into public.admin_audit_log (action, admin_email, ip)
select 'login_failed', 'flood@example.com', '198.51.100.40' from generate_series(1, 20);
set local role service_role;
select is(public.admin_record_failed_login('flood@example.com', 'password', '198.51.100.40'), false, 'the audit log stays capped');
reset role;
select is((select count(*)::int from public.admin_login_attempts where ip = '198.51.100.40'), 1, 'but the attempt is still counted');

select ok(
  has_function_privilege('service_role', 'public.admin_login_blocked(text, text)', 'execute')
    and not has_function_privilege('anon', 'public.admin_login_blocked(text, text)', 'execute')
    and not has_function_privilege('authenticated', 'public.admin_login_blocked(text, text)', 'execute')
    and has_function_privilege('service_role', 'public.admin_record_cli(text, uuid, text, jsonb)', 'execute')
    and not has_function_privilege('authenticated', 'public.admin_record_cli(text, uuid, text, jsonb)', 'execute')
    and not has_table_privilege('service_role', 'public.admin_login_attempts', 'select'),
  'only the server may ask or record; the attempts table is closed');

select * from finish();
rollback;
