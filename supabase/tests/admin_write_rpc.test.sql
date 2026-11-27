begin;
create extension if not exists pgtap with schema extensions;
select plan(64);

-- Fixtures (run as postgres, which bypasses RLS)
insert into auth.users (id, email) values
  ('e6000000-0000-0000-0000-0000000000a1', 'p6write-olive@example.com'),
  ('e6000000-0000-0000-0000-0000000000a2', 'p6write-sami@example.com'),
  ('e6000000-0000-0000-0000-0000000000b1', 'p6write-mona@example.com'),
  ('e6000000-0000-0000-0000-0000000000b2', 'p6write-wasi@example.com'),
  ('e6000000-0000-0000-0000-0000000000b3', 'p6write-ivan@example.com'),
  ('e6000000-0000-0000-0000-0000000000b4', 'p6write-kona@example.com'),
  ('e6000000-0000-0000-0000-0000000000c1', 'p6write-ola@example.com');
insert into public.platform_admins (user_id, role) values
  ('e6000000-0000-0000-0000-0000000000a1', 'owner'),
  ('e6000000-0000-0000-0000-0000000000a2', 'support');
insert into public.restaurants (id, name, slug) values
  ('e6e6e6e6-0000-0000-0000-000000000001', 'P6 Write Cafe', 'p6write-cafe-test'),
  ('e6e6e6e6-0000-0000-0000-000000000002', 'P6 Write Other', 'p6write-other-test');
insert into public.staff (id, restaurant_id, user_id, name, role, phone, is_owner, active) values
  ('e6c00000-0000-0000-0000-0000000000b1', 'e6e6e6e6-0000-0000-0000-000000000001', 'e6000000-0000-0000-0000-0000000000b1', 'Write Mona', 'manager', null, true, true),
  ('e6c00000-0000-0000-0000-0000000000b2', 'e6e6e6e6-0000-0000-0000-000000000001', 'e6000000-0000-0000-0000-0000000000b2', 'Write Wasi', 'waiter', '+8801866900002', false, true),
  ('e6c00000-0000-0000-0000-0000000000b3', 'e6e6e6e6-0000-0000-0000-000000000001', 'e6000000-0000-0000-0000-0000000000b3', 'Write Ivan', 'waiter', '+8801866900003', false, false),
  ('e6c00000-0000-0000-0000-0000000000b4', 'e6e6e6e6-0000-0000-0000-000000000001', 'e6000000-0000-0000-0000-0000000000b4', 'Write Kona', 'waiter', '+8801866900004', false, true),
  ('e6c00000-0000-0000-0000-0000000000c1', 'e6e6e6e6-0000-0000-0000-000000000002', 'e6000000-0000-0000-0000-0000000000c1', 'Write Ola', 'manager', null, true, true);
insert into auth.sessions (id, user_id) values
  ('e6500000-0000-0000-0000-0000000000b1', 'e6000000-0000-0000-0000-0000000000b1'),
  ('e6500000-0000-0000-0000-0000000000b2', 'e6000000-0000-0000-0000-0000000000b2'),
  ('e6500000-0000-0000-0000-0000000000c1', 'e6000000-0000-0000-0000-0000000000c1');
insert into public.tables (id, restaurant_id, label) values
  ('e6700000-0000-0000-0000-000000000001', 'e6e6e6e6-0000-0000-0000-000000000001', 'T1');
insert into public.table_sessions (id, restaurant_id, table_id) values
  ('e6800000-0000-0000-0000-000000000001', 'e6e6e6e6-0000-0000-0000-000000000001', 'e6700000-0000-0000-0000-000000000001');
insert into public.help_calls (id, restaurant_id, session_id, table_id, type, status, claimed_by, claimed_at) values
  ('e6900000-0000-0000-0000-000000000001', 'e6e6e6e6-0000-0000-0000-000000000001', 'e6800000-0000-0000-0000-000000000001',
   'e6700000-0000-0000-0000-000000000001', 'waiter', 'claimed', 'e6c00000-0000-0000-0000-0000000000b2', now()),
  ('e6900000-0000-0000-0000-000000000002', 'e6e6e6e6-0000-0000-0000-000000000001', 'e6800000-0000-0000-0000-000000000001',
   'e6700000-0000-0000-0000-000000000001', 'bill', 'claimed', 'e6c00000-0000-0000-0000-0000000000b3', now());
insert into public.push_subscriptions (restaurant_id, staff_id, endpoint, p256dh, auth) values
  ('e6e6e6e6-0000-0000-0000-000000000001', 'e6c00000-0000-0000-0000-0000000000b4', 'https://push.example.com/p6write-1', 'k', 'a'),
  ('e6e6e6e6-0000-0000-0000-000000000002', 'e6c00000-0000-0000-0000-0000000000c1', 'https://push.example.com/p6write-2', 'k', 'a');
update public.staff set on_shift = true where id in ('e6c00000-0000-0000-0000-0000000000b4', 'e6c00000-0000-0000-0000-0000000000c1');
update public.platform_settings set signups_open = true, banner_enabled = false, banner_text_en = '';

set local role service_role;
set local request.jwt.claims to '{"role":"service_role"}';

-- A support admin is refused every owner action, in the database itself
select throws_ok($$ select public.admin_set_restaurant_status('e6000000-0000-0000-0000-0000000000a2',
  'e6e6e6e6-0000-0000-0000-000000000001', 'suspended', 'Support trying') $$,
  '42501', 'owner_only', 'support cannot suspend');
select throws_ok($$ select public.admin_update_restaurant_profile('e6000000-0000-0000-0000-0000000000a2',
  'e6e6e6e6-0000-0000-0000-000000000001', 'New Name', 'new-name-p6', 'Mona', 'Support trying') $$,
  '42501', 'owner_only', 'support cannot edit the profile');
select throws_ok($$ select public.admin_set_restaurant_limits('e6000000-0000-0000-0000-0000000000a2',
  'e6e6e6e6-0000-0000-0000-000000000001', 'pro', 50, 20, 300, 500, 10, 'Support trying') $$,
  '42501', 'owner_only', 'support cannot change limits');
select throws_ok($$ select public.admin_set_restaurant_features('e6000000-0000-0000-0000-0000000000a2',
  'e6e6e6e6-0000-0000-0000-000000000001', false, true, 'Support trying') $$,
  '42501', 'owner_only', 'support cannot change feature switches');
select throws_ok($$ select public.admin_set_staff_active('e6000000-0000-0000-0000-0000000000a2',
  'e6c00000-0000-0000-0000-0000000000b2', false, 'Support trying') $$,
  '42501', 'owner_only', 'support cannot deactivate staff');
select throws_ok($$ select public.admin_sign_out_restaurant('e6000000-0000-0000-0000-0000000000a2',
  'e6e6e6e6-0000-0000-0000-000000000001', 'Support trying') $$,
  '42501', 'owner_only', 'support cannot sign a restaurant out');
select throws_ok($$ select public.admin_begin_restaurant_delete('e6000000-0000-0000-0000-0000000000a2',
  'e6e6e6e6-0000-0000-0000-000000000001', 'P6 Write Cafe', 'Support trying') $$,
  '42501', 'owner_only', 'support cannot delete restaurants');
select throws_ok($$ select public.admin_finish_restaurant_delete('e6000000-0000-0000-0000-0000000000a2',
  'e6e6e6e6-0000-0000-0000-000000000001', 'Support trying') $$,
  '42501', 'owner_only', 'support cannot finish a delete');
select throws_ok($$ select public.admin_update_settings('e6000000-0000-0000-0000-0000000000a2',
  false, false, '', 30, 15, 200, 100, 5, 'Support trying') $$,
  '42501', 'owner_only', 'support cannot change platform settings');
select throws_ok($$ select public.admin_staff_target('e6000000-0000-0000-0000-0000000000a2',
  'e6c00000-0000-0000-0000-0000000000b3', 'release') $$,
  '42501', 'owner_only', 'support cannot release a number');

-- What support may do
select lives_ok($$ select public.admin_add_note('e6000000-0000-0000-0000-0000000000a2',
  'e6e6e6e6-0000-0000-0000-000000000001', 'Owner called about printing QR cards') $$,
  'support adds internal notes');
select lives_ok($$ select public.admin_flag_staff_password_reset('e6000000-0000-0000-0000-0000000000a2',
  'e6c00000-0000-0000-0000-0000000000b2', 'Waiter forgot password') $$,
  'support resets a staff password');
reset role;
select ok(
  (select must_change_password from public.staff where id = 'e6c00000-0000-0000-0000-0000000000b2')
    and exists (select 1 from public.admin_audit_log
                where action = 'staff_password_reset' and admin_role = 'support' and target_label = 'Write Wasi'),
  'the reset forces a new password at next login and is logged with the support role');
set local role service_role;

-- Profile
select throws_ok($$ select public.admin_update_restaurant_profile('e6000000-0000-0000-0000-0000000000a1',
  'e6e6e6e6-0000-0000-0000-000000000001', 'P6 Write Cafe', 'Bad Slug', 'Write Mona', 'Fix the address') $$,
  '22023', 'invalid_slug', 'web addresses are lowercase words joined by hyphens');
select throws_ok($$ select public.admin_update_restaurant_profile('e6000000-0000-0000-0000-0000000000a1',
  'e6e6e6e6-0000-0000-0000-000000000001', 'P6 Write Cafe', 'p6write-other-test', 'Write Mona', 'Fix the address') $$,
  '23505', 'slug_taken', 'two restaurants cannot share a web address');
select lives_ok($$ select public.admin_update_restaurant_profile('e6000000-0000-0000-0000-0000000000a1',
  'e6e6e6e6-0000-0000-0000-000000000001', 'P6 Write Cafe Two', 'p6write-two-test', 'Mona Begum', 'Owner renamed the cafe') $$,
  'an owner admin edits the profile');
reset role;
select is(
  (select r.name || '|' || r.slug || '|' || s.name from public.restaurants r
   join public.staff s on s.restaurant_id = r.id and s.is_owner
   where r.id = 'e6e6e6e6-0000-0000-0000-000000000001')
  || '|' || (select before->>'name' from public.admin_audit_log
             where action = 'restaurant_profile_updated' and restaurant_id = 'e6e6e6e6-0000-0000-0000-000000000001'),
  'P6 Write Cafe Two|p6write-two-test|Mona Begum|P6 Write Cafe', 'the profile changes and the old values are logged');
set local role service_role;

-- Plan and limits
select throws_ok($$ select public.admin_set_restaurant_limits('e6000000-0000-0000-0000-0000000000a1',
  'e6e6e6e6-0000-0000-0000-000000000001', 'pro', 0, 20, 300, 500, 10, 'Upgrade to Pro') $$,
  '22023', 'invalid_limits', 'a limit of zero tables is refused');
select lives_ok($$ select public.admin_set_restaurant_limits('e6000000-0000-0000-0000-0000000000a1',
  'e6e6e6e6-0000-0000-0000-000000000001', 'pro', 50, 20, 300, 500, 10, 'Upgrade to Pro') $$,
  'an owner admin sets the plan and limits');
reset role;
select is(
  (select plan || ':' || max_tables || ':' || max_staff || ':' || max_dishes || ':' || storage_mb || ':' || ai_imports_per_month
   from public.restaurants where id = 'e6e6e6e6-0000-0000-0000-000000000001'),
  'pro:50:20:300:500:10', 'the plan and limits are stored');
set local role service_role;

-- Feature switches
select lives_ok($$ select public.admin_set_restaurant_features('e6000000-0000-0000-0000-0000000000a1',
  'e6e6e6e6-0000-0000-0000-000000000001', false, true, 'Spam orders reported') $$,
  'an owner admin locks ordering and turns AI import off');
reset role;
select is(
  (select ordering_locked || ':' || ordering_paused || ':' || ai_import_enabled
   from public.restaurants where id = 'e6e6e6e6-0000-0000-0000-000000000001'),
  'true:true:false', 'locking ordering also pauses it');
set local role service_role;
select lives_ok($$ select public.admin_set_restaurant_features('e6000000-0000-0000-0000-0000000000a1',
  'e6e6e6e6-0000-0000-0000-000000000001', true, false, 'Resolved with the owner') $$,
  'and unlocks it again');
reset role;
select is(
  (select ordering_locked || ':' || ordering_paused || ':' || ai_import_enabled
   from public.restaurants where id = 'e6e6e6e6-0000-0000-0000-000000000001'),
  'false:false:true', 'unlocking ordering resumes it');
set local role service_role;

-- Staff
select throws_ok($$ select public.admin_set_staff_active('e6000000-0000-0000-0000-0000000000a1',
  'e6c00000-0000-0000-0000-0000000000b1', false, 'Owner unreachable') $$,
  'P0001', 'staff_is_owner', 'the owner cannot be deactivated');
select lives_ok($$ select public.admin_set_staff_active('e6000000-0000-0000-0000-0000000000a1',
  'e6c00000-0000-0000-0000-0000000000b2', false, 'Left the restaurant, owner unreachable') $$,
  'an owner admin deactivates a waiter');
reset role;
select is(
  (select status::text || ':' || coalesce(claimed_by::text, 'none') || ':' || (claimed_at is null)::text
   from public.help_calls where id = 'e6900000-0000-0000-0000-000000000001'),
  'open:none:true', 'deactivating a member reopens the calls they had claimed');
set local role service_role;
select throws_ok($$ select public.admin_set_staff_active('e6000000-0000-0000-0000-0000000000a1',
  'e6c00000-0000-0000-0000-0000000000b2', false, 'Again') $$,
  'P0001', 'staff_unchanged', 'deactivating twice says so');
select throws_ok($$ select public.admin_staff_target('e6000000-0000-0000-0000-0000000000a1',
  'e6c00000-0000-0000-0000-0000000000b1', 'release') $$,
  'P0001', 'staff_is_owner', 'the owner login is never released');
select throws_ok($$ select public.admin_staff_target('e6000000-0000-0000-0000-0000000000a1',
  'e6c00000-0000-0000-0000-0000000000b4', 'release') $$,
  'P0001', 'staff_still_active', 'only a deactivated account''s number can be released');
select is(
  public.admin_staff_target('e6000000-0000-0000-0000-0000000000a1', 'e6c00000-0000-0000-0000-0000000000b3', 'release')->>'userId',
  'e6000000-0000-0000-0000-0000000000b3', 'a deactivated account gives the login to delete');
reset role;
select is(
  (select status::text || ':' || coalesce(claimed_by::text, 'none') from public.help_calls
   where id = 'e6900000-0000-0000-0000-000000000002'),
  'open:none', 'releasing a number reopens the calls still claimed by that member');
set local role service_role;

-- Reactivating a staff member counts against max_staff
reset role;
update public.restaurants set max_staff = 2 where id = 'e6e6e6e6-0000-0000-0000-000000000001';
set local role service_role;
select throws_ok($$ select public.admin_set_staff_active('e6000000-0000-0000-0000-0000000000a1',
  'e6c00000-0000-0000-0000-0000000000b2', true, 'Back at work') $$,
  'P0001', 'limit_staff', 'reactivating past max_staff is refused');
reset role;
update public.restaurants set max_staff = 20 where id = 'e6e6e6e6-0000-0000-0000-000000000001';
set local role service_role;
select lives_ok($$ select public.admin_set_staff_active('e6000000-0000-0000-0000-0000000000a1',
  'e6c00000-0000-0000-0000-0000000000b2', true, 'Back at work') $$,
  'an owner admin reactivates a waiter');
reset role;
select is(
  (select active::text from public.staff where id = 'e6c00000-0000-0000-0000-0000000000b2')
  || '|' || (select count(*)::int from public.admin_audit_log
             where action = 'staff_reactivated' and target_label = 'Write Wasi'),
  'true|1', 'the waiter is active again and the reactivation is logged');
set local role service_role;
select is(public.admin_set_staff_active('e6000000-0000-0000-0000-0000000000a1',
  'e6c00000-0000-0000-0000-0000000000b2', false, 'Left again'),
  'e6e6e6e6-0000-0000-0000-000000000001'::uuid, 'the staff change returns the restaurant it belongs to');

-- Sign everyone out (the password reset above already ended Wasi's session, so give them a new one)
reset role;
insert into auth.sessions (id, user_id) values
  ('e6500000-0000-0000-0000-0000000000b2', 'e6000000-0000-0000-0000-0000000000b2')
  on conflict (id) do nothing;
set local role service_role;
select is(public.admin_sign_out_restaurant('e6000000-0000-0000-0000-0000000000a1',
  'e6e6e6e6-0000-0000-0000-000000000001', 'Suspected shared password'), 2,
  'signing a restaurant out removes its users'' sessions');
reset role;
select is(
  (select string_agg(user_id::text, ',') from auth.sessions
   where id in ('e6500000-0000-0000-0000-0000000000b1', 'e6500000-0000-0000-0000-0000000000b2',
                'e6500000-0000-0000-0000-0000000000c1')),
  'e6000000-0000-0000-0000-0000000000c1', 'and only theirs');
select is(
  (select count(*)::int from public.push_subscriptions where restaurant_id = 'e6e6e6e6-0000-0000-0000-000000000001')
  || '|' || (select count(*)::int from public.push_subscriptions where restaurant_id = 'e6e6e6e6-0000-0000-0000-000000000002'),
  '0|1', 'it also removes that restaurant''s push devices and no one else''s');
select is(
  (select count(*)::int from public.staff where restaurant_id = 'e6e6e6e6-0000-0000-0000-000000000001' and on_shift)
  || '|' || (select count(*)::int from public.staff where restaurant_id = 'e6e6e6e6-0000-0000-0000-000000000002' and on_shift),
  '0|1', 'and takes its staff off shift');
set local role service_role;

-- Notes
select throws_ok($$ select public.admin_add_note('e6000000-0000-0000-0000-0000000000a1',
  'e6e6e6e6-0000-0000-0000-000000000001', repeat('x', 2001)) $$,
  '22023', 'invalid_note', 'notes are at most 2000 characters');

-- Status
select throws_ok($$ select public.admin_set_restaurant_status('e6000000-0000-0000-0000-0000000000a1',
  'e6e6e6e6-0000-0000-0000-000000000001', 'suspended', 'no') $$,
  '22023', 'invalid_reason', 'suspending needs a reason');
select lives_ok($$ select public.admin_set_restaurant_status('e6000000-0000-0000-0000-0000000000a1',
  'e6e6e6e6-0000-0000-0000-000000000001', 'suspended', 'Payment overdue') $$,
  'an owner admin suspends a restaurant');
reset role;
select is(
  (select r.status || '|' || r.status_reason || '|' || (r.status_changed_at is not null)::text || '|'
          || (l.before->>'status') || '>' || (l.after->>'status')
   from public.restaurants r
   join public.admin_audit_log l on l.restaurant_id = r.id and l.action = 'restaurant_suspended'
   where r.id = 'e6e6e6e6-0000-0000-0000-000000000001'),
  'suspended|Payment overdue|true|active>suspended', 'the status, the reason and the change are recorded');
set local role service_role;
select throws_ok($$ select public.admin_set_restaurant_status('e6000000-0000-0000-0000-0000000000a1',
  'e6e6e6e6-0000-0000-0000-000000000001', 'suspended', 'Again') $$,
  'P0001', 'status_unchanged', 'suspending twice says so');
select lives_ok($$ select public.admin_set_restaurant_status('e6000000-0000-0000-0000-0000000000a1',
  'e6e6e6e6-0000-0000-0000-000000000001', 'active', 'Paid today') $$,
  'and reactivates it');
reset role;
select is(
  (select status::text || ':' || coalesce(status_reason, 'none') from public.restaurants
   where id = 'e6e6e6e6-0000-0000-0000-000000000001'),
  'active:none', 'reactivating clears the reason');
set local role service_role;

-- Delete permanently: only a closed restaurant, only with its exact name
select throws_ok($$ select public.admin_begin_restaurant_delete('e6000000-0000-0000-0000-0000000000a1',
  'e6e6e6e6-0000-0000-0000-000000000001', 'P6 Write Cafe Two', 'Owner asked to delete') $$,
  'P0001', 'restaurant_not_closed', 'an open restaurant cannot be deleted');
select throws_ok($$ select public.admin_finish_restaurant_delete('e6000000-0000-0000-0000-0000000000a1',
  'e6e6e6e6-0000-0000-0000-000000000001', 'Owner asked to delete') $$,
  'P0001', 'restaurant_not_closed', 'finishing a delete needs a closed restaurant');
select lives_ok($$ select public.admin_set_restaurant_status('e6000000-0000-0000-0000-0000000000a1',
  'e6e6e6e6-0000-0000-0000-000000000001', 'closed', 'Owner is closing the business') $$,
  'an owner admin closes the account');
select throws_ok($$ select public.admin_set_restaurant_status('e6000000-0000-0000-0000-0000000000a1',
  'e6e6e6e6-0000-0000-0000-000000000001', 'suspended', 'Wrong way round') $$,
  '22023', 'invalid_status', 'a closed account is reopened, not suspended');
select throws_ok($$ select public.admin_begin_restaurant_delete('e6000000-0000-0000-0000-0000000000a1',
  'e6e6e6e6-0000-0000-0000-000000000001', 'P6 Write Cafe', 'Owner asked to delete') $$,
  'P0001', 'confirm_name_mismatch', 'the typed name must match exactly');
select is(
  jsonb_array_length(public.admin_begin_restaurant_delete('e6000000-0000-0000-0000-0000000000a1',
    'e6e6e6e6-0000-0000-0000-000000000001', 'P6 Write Cafe Two', 'Owner asked to delete')->'userIds'),
  4, 'starting the delete returns every staff login to remove');
select throws_ok($$ select public.admin_finish_restaurant_delete('e6000000-0000-0000-0000-0000000000a1',
  'e6e6e6e6-0000-0000-0000-000000000001', 'Owner asked to delete') $$,
  'P0001', 'restaurant_has_logins', 'finishing is refused while staff logins remain');
reset role;
delete from public.staff where restaurant_id = 'e6e6e6e6-0000-0000-0000-000000000001';
insert into storage.objects (bucket_id, name) values
  ('menu-images', 'e6e6e6e6-0000-0000-0000-000000000001/p6write-leftover.png');
set local role service_role;
select throws_ok($$ select public.admin_finish_restaurant_delete('e6000000-0000-0000-0000-0000000000a1',
  'e6e6e6e6-0000-0000-0000-000000000001', 'Owner asked to delete') $$,
  'P0001', 'restaurant_has_files', 'finishing is refused while storage files remain');
reset role;
set local storage.allow_delete_query = 'true';
delete from storage.objects where bucket_id = 'menu-images' and name like 'e6e6e6e6-0000-0000-0000-000000000001/%';
set local role service_role;
select lives_ok($$ select public.admin_finish_restaurant_delete('e6000000-0000-0000-0000-0000000000a1',
  'e6e6e6e6-0000-0000-0000-000000000001', 'Owner asked to delete') $$,
  'finishing the delete removes the restaurant');
reset role;
select is(
  (select count(*)::int from public.restaurants where id = 'e6e6e6e6-0000-0000-0000-000000000001')
  || '|' || (select restaurant_name from public.admin_audit_log
             where action = 'restaurant_deleted' and restaurant_id = 'e6e6e6e6-0000-0000-0000-000000000001'),
  '0|P6 Write Cafe Two', 'the restaurant is gone and its audit entry keeps the name');
select is(
  (select count(*)::int from public.admin_audit_log
   where restaurant_id = 'e6e6e6e6-0000-0000-0000-000000000001' and action = 'restaurant_delete_started'),
  1, 'the start of the delete is logged too');
set local role service_role;

-- Platform settings
select throws_ok($$ select public.admin_update_settings('e6000000-0000-0000-0000-0000000000a1',
  true, true, '   ', 30, 15, 200, 100, 5, 'Announce maintenance') $$,
  '22023', 'invalid_banner', 'an enabled banner needs text');
select throws_ok($$ select public.admin_update_settings('e6000000-0000-0000-0000-0000000000a1',
  true, false, '', 30, 15, 200, 100, 1001, 'Change defaults') $$,
  '22023', 'invalid_limits', 'default limits stay in range');
select lives_ok($$ select public.admin_update_settings('e6000000-0000-0000-0000-0000000000a1',
  false, true, 'Maintenance tonight at 11 pm', 25, 10, 150, 80, 3, 'Spam sign-ups this morning') $$,
  'an owner admin changes platform settings');
reset role;
select is(
  public.get_public_settings() || jsonb_build_object('maxTables', public.admin_get_settings()->'defaults'->'maxTables'),
  '{"signupsOpen": false, "banner": "Maintenance tonight at 11 pm", "maxTables": 25}'::jsonb,
  'sign-ups close, the banner shows and new defaults apply');
select is(
  (select (before->>'signupsOpen') || '>' || (after->>'signupsOpen') from public.admin_audit_log
   where action = 'settings_updated' and admin_user_id = 'e6000000-0000-0000-0000-0000000000a1'),
  'true>false', 'the settings change is logged with before and after');

select ok(
  not has_function_privilege('authenticated', 'public.admin_set_restaurant_status(uuid, uuid, text, text, inet)', 'execute')
    and not has_function_privilege('authenticated', 'public.admin_begin_restaurant_delete(uuid, uuid, text, text, inet)', 'execute')
    and not has_function_privilege('anon', 'public.admin_update_settings(uuid, boolean, boolean, text, int, int, int, int, int, text, inet)', 'execute')
    and has_function_privilege('service_role', 'public.admin_finish_restaurant_delete(uuid, uuid, text, inet)', 'execute'),
  'only the server can run admin actions');

select * from finish();
rollback;
