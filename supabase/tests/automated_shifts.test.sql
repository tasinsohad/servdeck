begin;
create extension if not exists pgtap with schema extensions;
select plan(13);

insert into auth.users (id, email) values
  ('91000000-0000-0000-0000-0000000000a1', 'shift-manager@example.com'),
  ('91000000-0000-0000-0000-0000000000a2', 'shift-waiter1@example.com'),
  ('91000000-0000-0000-0000-0000000000a3', 'shift-waiter2@example.com');

insert into public.restaurants (id, name, slug) values
  ('91919191-0000-0000-0000-000000000001', 'Shift Cafe', 'shift-cafe-test');

insert into public.staff (id, restaurant_id, user_id, name, role, on_shift) values
  ('91c00000-0000-0000-0000-0000000000a1', '91919191-0000-0000-0000-000000000001', '91000000-0000-0000-0000-0000000000a1', 'Manager', 'manager', false),
  ('91c00000-0000-0000-0000-0000000000a2', '91919191-0000-0000-0000-000000000001', '91000000-0000-0000-0000-0000000000a2', 'Waiter One', 'waiter', false),
  ('91c00000-0000-0000-0000-0000000000a3', '91919191-0000-0000-0000-000000000001', '91000000-0000-0000-0000-0000000000a3', 'Waiter Two', 'waiter', false);

-- 1-3: Shift window helpers handle daytime and overnight Dhaka shifts
select is(
  public.is_in_shift_window('10:00'::time, '22:00'::time, '2026-12-01 12:00:00+06'::timestamptz),
  true, 'daytime shift includes midday'
);
select is(
  public.is_in_shift_window('10:00'::time, '22:00'::time, '2026-12-01 23:00:00+06'::timestamptz),
  false, 'daytime shift excludes night'
);
select is(
  public.is_in_shift_window('18:00'::time, '02:00'::time, '2026-12-02 01:00:00+06'::timestamptz),
  true, 'overnight shift spans past midnight'
);

-- 4-5: Waiter sets an active shift window (surrounding current Dhaka time) and auto-activates
do $$
declare
  v_local time := (now() at time zone 'Asia/Dhaka')::time;
  v_start time := (v_local - interval '1 hour')::time;
  v_end time := (v_local + interval '1 hour')::time;
begin
  perform set_config('test.s1', v_start::text, true);
  perform set_config('test.e1', v_end::text, true);
end
$$;

set local role authenticated;
set local request.jwt.claims to '{"sub":"91000000-0000-0000-0000-0000000000a2","role":"authenticated"}';
select lives_ok(
  $$ select public.set_my_shift_schedule(current_setting('test.s1')::time, current_setting('test.e1')::time) $$,
  'waiter sets their own shift schedule'
);
reset role;
select is(
  (select on_shift from public.staff where id = '91c00000-0000-0000-0000-0000000000a2'),
  true, 'waiter automatically goes on shift when within their scheduled window'
);

-- 6-8: Absent waiter turns shift off manually -> stays off across sync until override expires
set local role authenticated;
select lives_ok(
  $$ select public.set_my_on_shift(false) $$,
  'absent waiter manually turns off their shift'
);
reset role;
select is(
  (select on_shift || ':' || coalesce(shift_override, 'none')
   from public.staff where id = '91c00000-0000-0000-0000-0000000000a2'),
  'false:off', 'manual absent toggle persists override=off'
);
select is(
  (select public.effective_waiter_on_shift(s, r, now())
   from public.staff s join public.restaurants r on r.id = s.restaurant_id
   where s.id = '91c00000-0000-0000-0000-0000000000a2'),
  false, 'effective_waiter_on_shift respects absence during shift'
);

-- 9: Expiring the override makes sync_scheduled_shifts automatically turn the waiter back on
update public.staff set shift_override_until = now() - interval '1 minute'
  where id = '91c00000-0000-0000-0000-0000000000a2';
select public.sync_scheduled_shifts();
select is(
  (select on_shift || ':' || coalesce(shift_override, 'none')
   from public.staff where id = '91c00000-0000-0000-0000-0000000000a2'),
  'true:none', 'expired override clears and waiter auto-resumes on shift'
);

-- 10: Manager sets restaurant default shift hours and Waiter Two (who has no custom hours) auto-syncs
set local role authenticated;
set local request.jwt.claims to '{"sub":"91000000-0000-0000-0000-0000000000a1","role":"authenticated"}';
select lives_ok(
  $$ select public.set_restaurant_default_shift(current_setting('test.s1')::time, current_setting('test.e1')::time) $$,
  'manager sets default restaurant shift hours'
);
reset role;
select is(
  (select on_shift from public.staff where id = '91c00000-0000-0000-0000-0000000000a3'),
  true, 'waiter using restaurant default automatically activates'
);

-- 11-12: Cron job and authenticated column grants
select is(
  (select count(*)::int from cron.job where jobname = 'servdeck-sync-shifts' and schedule = '* * * * *'),
  1, 'sync-shifts cron job runs every minute'
);
select ok(
  has_column_privilege('authenticated', 'public.restaurants', 'default_shift_start', 'select')
    and has_column_privilege('authenticated', 'public.restaurants', 'default_shift_end', 'select'),
  'authenticated staff can read default restaurant shift hours'
);

select * from finish();
rollback;
