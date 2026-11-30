begin;
create extension if not exists pgtap with schema extensions;
select plan(62);

create function pg_temp.err_of(p_sql text) returns text
language plpgsql as $$
declare
  v_state text;
  v_message text;
  v_detail text;
begin
  execute p_sql;
  return 'ok';
exception when others then
  get stacked diagnostics v_state = returned_sqlstate, v_message = message_text, v_detail = pg_exception_detail;
  return v_state || ':' || v_message || ':' || coalesce(v_detail, '');
end
$$;

-- Known presets and trial length for this run (the dev database is shared with e2e runs).
update public.platform_settings set trial_days = 14 where id;
update public.plan_presets set max_tables = 7, storage_mb = 50, qr_branding_removable = false where plan = 'trial';
update public.plan_presets
set monthly_price = 199900, max_tables = 30, max_staff = 15, max_dishes = 300, storage_mb = 250,
    ai_imports_per_month = 2, qr_branding_removable = false
where plan = 'standard';
update public.plan_presets set monthly_price = 349900, max_tables = 1000, qr_branding_removable = true where plan = 'pro';

create temp table ids (k text primary key, id uuid);
create temp table days (k text primary key, d date);
insert into days values ('today', public.dhaka_today());

-- Fixtures: A (Alpha) gets plans and payments; B (Beta) expires; C restarts a trial.
insert into auth.users (id, email) values
  ('f8000000-0000-0000-0000-0000000000a1', 'p8sub-olive@example.com'),
  ('f8000000-0000-0000-0000-0000000000a2', 'p8sub-sami@example.com'),
  ('f8000000-0000-0000-0000-0000000000b1', 'p8sub-mona@example.com'),
  ('f8000000-0000-0000-0000-0000000000b2', 'p8sub-wasi@example.com'),
  ('f8000000-0000-0000-0000-0000000000c1', 'p8sub-bari@example.com');
insert into public.platform_admins (user_id, role) values
  ('f8000000-0000-0000-0000-0000000000a1', 'owner'),
  ('f8000000-0000-0000-0000-0000000000a2', 'support');
insert into public.restaurants (id, name, slug) values
  ('f8f8f8f8-0000-0000-0000-000000000001', 'P8 Sub Alpha', 'p8sub-alpha-test'),
  ('f8f8f8f8-0000-0000-0000-000000000002', 'P8 Sub Beta', 'p8sub-beta-test'),
  ('f8f8f8f8-0000-0000-0000-000000000003', 'P8 Sub Gamma', 'p8sub-gamma-test');
update public.restaurants set takeaway_qr_code = 'f8f8f8f8f8f8f8f8f8f8f8f8f8f8c002'
where id = 'f8f8f8f8-0000-0000-0000-000000000002';
insert into public.staff (restaurant_id, user_id, name, role, phone, is_owner) values
  ('f8f8f8f8-0000-0000-0000-000000000001', 'f8000000-0000-0000-0000-0000000000b1', 'Sub Mona', 'manager', null, true),
  ('f8f8f8f8-0000-0000-0000-000000000001', 'f8000000-0000-0000-0000-0000000000b2', 'Sub Wasi', 'waiter', '+8801977180002', false),
  ('f8f8f8f8-0000-0000-0000-000000000002', 'f8000000-0000-0000-0000-0000000000c1', 'Sub Bari', 'manager', null, true);
insert into public.tables (id, restaurant_id, label, qr_code) values
  ('f8400000-0000-0000-0000-000000000002', 'f8f8f8f8-0000-0000-0000-000000000002', 'B1', 'f8f8f8f8f8f8f8f8f8f8f8f8f8f80002');
insert into public.menu_categories (id, restaurant_id, name_en) values
  ('f8500000-0000-0000-0000-000000000002', 'f8f8f8f8-0000-0000-0000-000000000002', 'Drinks');
insert into public.menu_items (id, restaurant_id, category_id, name_en, price) values
  ('f8600000-0000-0000-0000-000000000002', 'f8f8f8f8-0000-0000-0000-000000000002', 'f8500000-0000-0000-0000-000000000002', 'Mango Lassi', 12000);

-- 1. Sign-up, release backfill, phases and privileges
select is(
  (select plan::text || ':' || max_tables || ':' || storage_mb from public.restaurants where id = 'f8f8f8f8-0000-0000-0000-000000000001'),
  'trial:7:50', 'a new restaurant starts on Trial with the Trial preset');
select is(
  (select kind::text || ':' || starts_on || ':' || ends_on from public.subscription_periods
   where restaurant_id = 'f8f8f8f8-0000-0000-0000-000000000001'),
  'trial:' || (select d from days) || ':' || ((select d from days) + 13), 'sign-up starts a 14-day trial from today');
select is(
  (select subscription_kind::text || ':' || subscription_ends_on from public.restaurants where id = 'f8f8f8f8-0000-0000-0000-000000000001'),
  'trial:' || ((select d from days) + 13), 'the restaurant row carries the latest period');
select ok(
  not exists (select 1 from public.restaurants r
              where not exists (select 1 from public.subscription_periods p where p.restaurant_id = r.id)),
  'every restaurant has a period (release backfill and sign-up trials)');
select is(
  array[
    public.subscription_phase('2026-12-12', '2026-12-04'), public.subscription_phase('2026-12-12', '2026-12-05'),
    public.subscription_phase('2026-12-12', '2026-12-12'), public.subscription_phase('2026-12-12', '2026-12-13'),
    public.subscription_phase('2026-12-12', '2026-12-15'), public.subscription_phase('2026-12-12', '2026-12-16'),
    public.subscription_phase(null, '2026-12-16')],
  array['active', 'ending_soon', 'ending_soon', 'grace', 'grace', 'paused', 'none'],
  'phases: ending soon within 7 days, 3 days of grace, then paused (same as subscriptionPhase in TS)');
select ok(
  not has_table_privilege('anon', 'public.subscription_periods', 'select')
    and not has_table_privilege('authenticated', 'public.subscription_periods', 'select, insert, update, delete')
    and not has_table_privilege('service_role', 'public.subscription_periods', 'select, insert, update, delete')
    and not has_table_privilege('authenticated', 'public.subscription_payments', 'select, insert, update, delete')
    and not has_table_privilege('service_role', 'public.subscription_payments', 'select, insert, update, delete')
    and not has_table_privilege('authenticated', 'public.plan_presets', 'select, insert, update, delete')
    and not has_table_privilege('service_role', 'public.plan_presets', 'select, insert, update, delete'),
  'nobody reads or writes subscription tables directly');
select ok(
  has_column_privilege('authenticated', 'public.restaurants', 'subscription_ends_on', 'select')
    and has_column_privilege('authenticated', 'public.restaurants', 'subscription_kind', 'select')
    and has_column_privilege('authenticated', 'public.restaurants', 'qr_branding_removable', 'select')
    and not has_column_privilege('authenticated', 'public.restaurants', 'subscription_ends_on', 'update')
    and not has_column_privilege('authenticated', 'public.restaurants', 'qr_branding_removable', 'update'),
  'staff read the subscription columns and qr_branding_removable, and cannot change them');
select ok(
  has_function_privilege('service_role', 'public.admin_assign_plan(uuid, uuid, text, text, date, int, date, bigint, text, jsonb, inet)', 'execute')
    and not has_function_privilege('authenticated', 'public.admin_assign_plan(uuid, uuid, text, text, date, int, date, bigint, text, jsonb, inet)', 'execute')
    and not has_function_privilege('authenticated', 'public.admin_restaurant_subscription(uuid)', 'execute')
    and not has_function_privilege('authenticated', 'public.subscription_allows_orders(uuid)', 'execute')
    and has_function_privilege('authenticated', 'public.get_my_subscription(uuid)', 'execute')
    and not has_function_privilege('anon', 'public.get_my_subscription(uuid)', 'execute'),
  'admin RPCs are for the server only; managers have one read RPC');

-- 2. Owner-only writes; support admins read
select is(pg_temp.err_of($$ select public.admin_start_trial('f8000000-0000-0000-0000-0000000000a2', 'f8f8f8f8-0000-0000-0000-000000000003', 30) $$),
  '42501:owner_only:', 'support cannot start a trial');
select is(pg_temp.err_of($$ select public.admin_assign_plan('f8000000-0000-0000-0000-0000000000a2', 'f8f8f8f8-0000-0000-0000-000000000001',
  'standard', 'paid', public.dhaka_today(), 1, null, 199900) $$),
  '42501:owner_only:', 'support cannot assign a plan');
select is(pg_temp.err_of($$ select public.admin_extend_subscription('f8000000-0000-0000-0000-0000000000a2', 'f8f8f8f8-0000-0000-0000-000000000001',
  'Support trying', 15) $$),
  '42501:owner_only:', 'support cannot extend');
select is(pg_temp.err_of($$ select public.admin_end_subscription('f8000000-0000-0000-0000-0000000000a2', 'f8f8f8f8-0000-0000-0000-000000000001', 'Support trying') $$),
  '42501:owner_only:', 'support cannot end a period');
select is(pg_temp.err_of($$ select public.admin_set_plan_preset('f8000000-0000-0000-0000-0000000000a2', 'starter', 10, 5, 150, 100, 0, false, 'Support trying', 109900) $$),
  '42501:owner_only:', 'support cannot change presets');
select is(public.admin_restaurant_subscription('f8f8f8f8-0000-0000-0000-000000000001')->>'phase', 'active',
  'the subscription read works for any admin (the server checks requireAdmin)');

-- 3. Assign a plan (A): Standard, paid, from today, 1 month, with a bKash payment
select is(pg_temp.err_of($$ select public.admin_assign_plan('f8000000-0000-0000-0000-0000000000a1', 'f8f8f8f8-0000-0000-0000-000000000001',
  'trial', 'paid', public.dhaka_today(), 1, null, 199900) $$), '22023:invalid_plan:', 'Trial is not assigned as a plan');
select is(pg_temp.err_of($$ select public.admin_assign_plan('f8000000-0000-0000-0000-0000000000a1', 'f8f8f8f8-0000-0000-0000-000000000001',
  'standard', 'paid', public.dhaka_today(), 1, null, null) $$), '22023:invalid_price:', 'a paid period needs a monthly price');
select is(pg_temp.err_of($$ select public.admin_assign_plan('f8000000-0000-0000-0000-0000000000a1', 'f8f8f8f8-0000-0000-0000-000000000001',
  'standard', 'paid', public.dhaka_today() + 1, 1, null, 199900) $$), '22023:invalid_start:',
  'a plan starts today or the day after the current period ends');
select is(pg_temp.err_of($$ select public.admin_assign_plan('f8000000-0000-0000-0000-0000000000a1', 'f8f8f8f8-0000-0000-0000-000000000001',
  'standard', 'paid', public.dhaka_today(), 2, null, 199900) $$), '22023:invalid_length:', 'lengths are 1, 3, 6 or 12 months');
insert into ids select 'standard', public.admin_assign_plan('f8000000-0000-0000-0000-0000000000a1',
  'f8f8f8f8-0000-0000-0000-000000000001', 'standard', 'paid', public.dhaka_today(), 1, null, 199900, 'Paid at the counter',
  '{"amount": 199900, "method": "bkash", "reference": "TRX8A1"}'::jsonb);
select is((select count(*)::int from public.subscription_periods where restaurant_id = 'f8f8f8f8-0000-0000-0000-000000000001'), 1,
  'the trial that started today (no payments) is replaced');
select is(
  (select kind::text || ':' || plan || ':' || starts_on || ':' || ends_on || ':' || monthly_price from public.subscription_periods
   where id = (select id from ids where k = 'standard')),
  'paid:standard:' || (select d from days) || ':' || (((select d from days) + interval '1 month')::date - 1) || ':199900',
  'one month of Standard from today');
select is(
  (select plan::text || ':' || max_tables || ':' || max_dishes || ':' || qr_branding_removable from public.restaurants
   where id = 'f8f8f8f8-0000-0000-0000-000000000001'),
  'standard:30:300:false', 'assigning a plan applies its preset');
select is(
  (select amount || ':' || method || ':' || reference || ':' || paid_on from public.subscription_payments
   where period_id = (select id from ids where k = 'standard')),
  '199900:bkash:TRX8A1:' || (select d from days), 'the payment is recorded in the same step');
select is(
  (select after->>'plan' from public.admin_audit_log
   where action = 'subscription_plan_assigned' and restaurant_id = 'f8f8f8f8-0000-0000-0000-000000000001'),
  'standard', 'assigning is audited');

-- 4. Periods never overlap; the latest period decides
select throws_ok($$ insert into public.subscription_periods (restaurant_id, kind, plan, starts_on, ends_on)
  values ('f8f8f8f8-0000-0000-0000-000000000001', 'complimentary', 'pro', public.dhaka_today(), public.dhaka_today()) $$,
  '23P01', null, 'the database refuses overlapping periods');
insert into ids select 'pro', public.admin_assign_plan('f8000000-0000-0000-0000-0000000000a1',
  'f8f8f8f8-0000-0000-0000-000000000001', 'pro', 'complimentary',
  (select ends_on + 1 from public.subscription_periods where id = (select id from ids where k = 'standard')), 1, null, 999);
select is(
  (select r.subscription_kind::text || ':' || r.plan || ':' || r.qr_branding_removable || ':' || (p.monthly_price is null)
   from public.restaurants r join public.subscription_periods p on p.id = (select id from ids where k = 'pro')
   where r.id = 'f8f8f8f8-0000-0000-0000-000000000001'),
  'complimentary:pro:true:true', 'a booked next period: latest kind on the row, Pro preset applied, no price when complimentary');
select is(pg_temp.err_of($$ select public.admin_end_subscription('f8000000-0000-0000-0000-0000000000a1',
  'f8f8f8f8-0000-0000-0000-000000000001', 'Closing down') $$), 'P0001:later_period_exists:',
  'End now refuses while a later period is booked');
select is(pg_temp.err_of($$ select public.admin_start_trial('f8000000-0000-0000-0000-0000000000a1',
  'f8f8f8f8-0000-0000-0000-000000000001', 30) $$), 'P0001:period_overlap:', 'no trial over a paid period');

-- 5. Extend
select is(pg_temp.err_of($$ select public.admin_extend_subscription('f8000000-0000-0000-0000-0000000000a1',
  'f8f8f8f8-0000-0000-0000-000000000001', '', 15) $$), '22023:invalid_reason:', 'extending needs a reason');
select is(pg_temp.err_of($$ select public.admin_extend_subscription('f8000000-0000-0000-0000-0000000000a1',
  'f8f8f8f8-0000-0000-0000-000000000001', 'Both', 15, 1) $$), '22023:invalid_length:', 'days, months or a date: one of them');
create temp table pro_end as select ends_on as d from public.subscription_periods where id = (select id from ids where k = 'pro');
select is(
  public.admin_extend_subscription('f8000000-0000-0000-0000-0000000000a1', 'f8f8f8f8-0000-0000-0000-000000000001',
    'Goodwill after an outage', 15),
  (select d + 15 from pro_end), 'extending a running period adds to the end of the latest period');

-- 6. B expires: grace still orders, a pause refuses, an extension covers the gap from today
update public.subscription_periods set starts_on = public.dhaka_today() - 30, ends_on = public.dhaka_today() - 2
where restaurant_id = 'f8f8f8f8-0000-0000-0000-000000000002';
select is(public.subscription_allows_orders('f8f8f8f8-0000-0000-0000-000000000002'), true, 'grace still takes orders');
select is(
  public.place_order('f8f8f8f8f8f8f8f8f8f8f8f8f8f80002', 'f8700000-0000-0000-0000-000000000001',
    '[{"itemId":"f8600000-0000-0000-0000-000000000002","nameEn":"Mango Lassi","nameBn":"","unitPrice":12000,"qty":1,"note":"","options":[]}]')->>'duplicate',
  'false', 'place_order works in grace');
update public.subscription_periods set ends_on = public.dhaka_today() - 4
where restaurant_id = 'f8f8f8f8-0000-0000-0000-000000000002';
-- Move the grace order back an hour so place_order's 15-second rate limit doesn't answer first.
update public.orders set placed_at = now() - interval '1 hour' where request_id = 'f8700000-0000-0000-0000-000000000001';
select is(public.subscription_allows_orders('f8f8f8f8-0000-0000-0000-000000000002'), false, 'four days after the end ordering pauses');
select is(
  pg_temp.err_of($$ select public.place_order('f8f8f8f8f8f8f8f8f8f8f8f8f8f80002', 'f8700000-0000-0000-0000-000000000002',
    '[{"itemId":"f8600000-0000-0000-0000-000000000002","nameEn":"Mango Lassi","nameBn":"","unitPrice":12000,"qty":1,"note":"","options":[]}]') $$),
  'P0001:ordering_paused:subscription', 'place_order is refused while paused');
select is(
  public.place_order('f8f8f8f8f8f8f8f8f8f8f8f8f8f80002', 'f8700000-0000-0000-0000-000000000001', '[]'::jsonb)->>'duplicate',
  'true', 'a retry of an order placed before the pause still gets its order back');
select is(public.get_menu_by_qr('f8f8f8f8f8f8f8f8f8f8f8f8f8f80002')->'restaurant'->>'orderingPaused', 'true',
  'guests see ordering paused on the menu');
select ok(
  exists (select 1 from pg_trigger where tgname = 'orders_subscription_pause' and tgrelid = 'public.orders'::regclass)
    and exists (select 1 from pg_trigger where tgname = 'table_sessions_subscription_pause' and tgrelid = 'public.table_sessions'::regclass),
  'every order RPC (place_order, part 3''s place_staff_order and takeaway) goes through the pause triggers');
-- PART3_ORDER_RPCS: part 3 menu & order RPCs under subscription pause
select is(public.get_menu_by_counter_qr('f8f8f8f8f8f8f8f8f8f8f8f8f8f8c002')->'restaurant'->>'orderingPaused', 'true',
  'counter guests see ordering paused on the menu');
set local role authenticated;
set local request.jwt.claims to '{"sub":"f8000000-0000-0000-0000-0000000000c1","role":"authenticated"}';
select is(
  pg_temp.err_of($$ select public.place_staff_order('f8f8f8f8-0000-0000-0000-000000000002', 'f8700000-0000-0000-0000-000000000004',
    '[{"itemId":"f8600000-0000-0000-0000-000000000002","optionIds":[],"qty":1,"note":""}]',
    p_table_id => 'f8400000-0000-0000-0000-000000000002') $$),
  'P0001:ordering_paused:subscription', 'place_staff_order is refused while paused');
reset role;
select is(
  pg_temp.err_of($$ select public.place_takeaway_order('f8f8f8f8f8f8f8f8f8f8f8f8f8f8c002', 'f8700000-0000-0000-0000-000000000005',
    'f8d00000-0000-0000-0000-000000000001', 'Karim', '',
    '[{"itemId":"f8600000-0000-0000-0000-000000000002","optionIds":[],"qty":1,"note":""}]') $$),
  'P0001:ordering_paused:subscription', 'place_takeaway_order is refused while paused');
update public.restaurants set status = 'suspended' where id = 'f8f8f8f8-0000-0000-0000-000000000002';
select is(
  pg_temp.err_of($$ select public.place_order('f8f8f8f8f8f8f8f8f8f8f8f8f8f80002', 'f8700000-0000-0000-0000-000000000003', '[]'::jsonb) $$),
  'P0001:table_inactive:', 'a suspension still wins over the subscription');
update public.restaurants set status = 'active' where id = 'f8f8f8f8-0000-0000-0000-000000000002';
select is(
  public.admin_extend_subscription('f8000000-0000-0000-0000-0000000000a1', 'f8f8f8f8-0000-0000-0000-000000000002',
    'Paid late in cash', 15),
  public.dhaka_today() + 14, 'extending after the end covers the gap from today (15 days = today + 14)');
select is(public.subscription_allows_orders('f8f8f8f8-0000-0000-0000-000000000002'), true, 'the extension lifts the pause at once');
select lives_ok($$ select public.admin_end_subscription('f8000000-0000-0000-0000-0000000000a1',
  'f8f8f8f8-0000-0000-0000-000000000002', 'Owner asked to stop') $$, 'End now');
select is((select subscription_ends_on from public.restaurants where id = 'f8f8f8f8-0000-0000-0000-000000000002'),
  public.dhaka_today(), 'End now ends the period today');

-- 7. Payments
insert into ids select 'cash', public.admin_record_subscription_payment('f8000000-0000-0000-0000-0000000000a1',
  (select id from ids where k = 'standard'), 5000, 'cash', null, null, 'Top-up');
select is(pg_temp.err_of($$ select public.admin_record_subscription_payment('f8000000-0000-0000-0000-0000000000a1',
  (select id from ids where k = 'standard'), 5000, 'cheque', null, null, null) $$), '22023:invalid_payment:', 'unknown method refused');
select is(pg_temp.err_of($$ select public.admin_correct_subscription_payment('f8000000-0000-0000-0000-0000000000a1',
  (select id from ids where k = 'cash'), 6000, 'cash', '') $$), '22023:invalid_reason:', 'a correction needs a reason');
select lives_ok($$ select public.admin_correct_subscription_payment('f8000000-0000-0000-0000-0000000000a1',
  (select id from ids where k = 'cash'), 6000, 'bank_transfer', 'Typed the wrong amount', 'BRAC-778') $$, 'correct a payment');
select is(
  (select l.before->>'amount' || '>' || (l.after->>'amount') || ':' || (l.after->>'method') from public.admin_audit_log l
   where l.action = 'subscription_payment_corrected' and l.restaurant_id = 'f8f8f8f8-0000-0000-0000-000000000001'),
  '5000>6000:bank_transfer', 'the correction is audited with before and after');

-- 8. Trials: restart a running trial (C)
select lives_ok($$ select public.admin_start_trial('f8000000-0000-0000-0000-0000000000a1',
  'f8f8f8f8-0000-0000-0000-000000000003', 30, 'Needs more time to set up') $$, 'start a 30-day trial');
select is(
  (select count(*) || ':' || max(ends_on) from public.subscription_periods where restaurant_id = 'f8f8f8f8-0000-0000-0000-000000000003'),
  '1:' || (public.dhaka_today() + 29), 'the running sign-up trial restarts instead of a second period');

-- 9. Presets and subscription settings
select is(pg_temp.err_of($$ select public.admin_set_plan_preset('f8000000-0000-0000-0000-0000000000a1', 'standard', 30, 15, 300, 250, 2, false, 'No price') $$),
  '22023:invalid_price:', 'Standard needs a price');
select lives_ok($$ select public.admin_set_plan_preset('f8000000-0000-0000-0000-0000000000a1', 'starter', 12, 5, 150, 100, 0, false, 'New price list', 109900) $$,
  'an owner admin changes a preset');
select is(
  (select monthly_price || ':' || max_tables from public.plan_presets where plan = 'starter')
    || ':' || (select count(*) from public.admin_audit_log where action = 'plan_preset_updated' and target_label = 'starter'),
  '109900:12:1', 'the preset changes and the change is audited');
select is(pg_temp.err_of($$ select public.admin_set_subscription_settings('f8000000-0000-0000-0000-0000000000a1', 0, '', '', '', 'Shorter') $$),
  '22023:invalid_trial_days:', 'trial length is 1–90 days');
select lives_ok($$ select public.admin_set_subscription_settings('f8000000-0000-0000-0000-0000000000a1', 21,
  '+880 1711-000000', '+8801711000000', '01711000000', 'Three-week trials') $$, 'change the trial length and contacts');
insert into public.restaurants (id, name, slug) values ('f8f8f8f8-0000-0000-0000-000000000004', 'P8 Sub Delta', 'p8sub-delta-test');
select is((select subscription_ends_on from public.restaurants where id = 'f8f8f8f8-0000-0000-0000-000000000004'),
  public.dhaka_today() + 20, 'the next sign-up gets the new trial length');
select hasnt_column('public', 'platform_settings', 'default_max_tables', 'new-restaurant limits live in the Trial preset');

-- 10. Managers read only their own restaurant
set local role authenticated;
set local request.jwt.claims to '{"sub":"f8000000-0000-0000-0000-0000000000b1","role":"authenticated"}';
select is(
  (select (s->>'plan') || ':' || jsonb_array_length(s->'periods') || ':' || jsonb_array_length(s->'payments') || ':' || (s->'contact'->>'bkash')
   from (select public.get_my_subscription('f8f8f8f8-0000-0000-0000-000000000001') as s) x),
  'pro:2:2:01711000000', 'a manager reads their plan, periods, payments and how to renew');
select is(pg_temp.err_of($$ select public.get_my_subscription('f8f8f8f8-0000-0000-0000-000000000002') $$),
  '42501:not_allowed:', 'not another restaurant''s');
set local request.jwt.claims to '{"sub":"f8000000-0000-0000-0000-0000000000b2","role":"authenticated"}';
select is(pg_temp.err_of($$ select public.get_my_subscription('f8f8f8f8-0000-0000-0000-000000000001') $$),
  '42501:not_allowed:', 'waiters do not read it');
reset role;

-- 11. Every write is audited
select is(
  array(select distinct action from public.admin_audit_log
        where restaurant_id in ('f8f8f8f8-0000-0000-0000-000000000001', 'f8f8f8f8-0000-0000-0000-000000000002',
                                'f8f8f8f8-0000-0000-0000-000000000003') and action like 'subscription%' order by 1),
  array['subscription_ended', 'subscription_extended', 'subscription_payment_corrected', 'subscription_payment_recorded',
        'subscription_plan_assigned', 'subscription_trial_started'],
  'every subscription change writes the audit log');

select * from finish();
rollback;
