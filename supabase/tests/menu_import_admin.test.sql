begin;
create extension if not exists pgtap with schema extensions;
select plan(7);

-- Fixtures (run as postgres, which bypasses RLS)
insert into auth.users (id, email) values ('e5000000-0000-0000-0000-0000000000a1', 'p5admin-mira@example.com');
insert into public.restaurants (id, name, slug) values
  ('e5e5e5e5-0000-0000-0000-000000000001', 'P5 Admin Alpha', 'p5admin-alpha-test');
insert into public.staff (restaurant_id, user_id, name, role, phone, is_owner) values
  ('e5e5e5e5-0000-0000-0000-000000000001', 'e5000000-0000-0000-0000-0000000000a1', 'Admin Mira', 'manager', null, true);
-- Two imports this month that reached the reader, a busy failure (free) and one from last month.
insert into public.menu_imports (restaurant_id, created_by_name, image_paths, status, result, error, input_tokens, created_at) values
  ('e5e5e5e5-0000-0000-0000-000000000001', 'Admin Mira',
   array['e5e5e5e5-0000-0000-0000-000000000001/imports/e5200000-0000-4000-8000-000000000001.jpg'],
   'applied', '{}', null, 5000, now()),
  ('e5e5e5e5-0000-0000-0000-000000000001', 'Admin Mira',
   array['e5e5e5e5-0000-0000-0000-000000000001/imports/e5200000-0000-4000-8000-000000000002.jpg'],
   'ready', '{}', null, 4000, now()),
  ('e5e5e5e5-0000-0000-0000-000000000001', 'Admin Mira',
   array['e5e5e5e5-0000-0000-0000-000000000001/imports/e5200000-0000-4000-8000-000000000003.jpg'],
   'failed', null, 'busy', null, now()),
  ('e5e5e5e5-0000-0000-0000-000000000001', 'Admin Mira',
   array['e5e5e5e5-0000-0000-0000-000000000001/imports/e5200000-0000-4000-8000-000000000004.jpg'],
   'applied', '{}', null, 5000,
   (date_trunc('month', now() at time zone 'Asia/Dhaka') at time zone 'Asia/Dhaka') - interval '1 day');

select ok(
  not has_function_privilege('service_role', 'public.admin_overview_base()', 'execute')
    and not has_function_privilege('service_role', 'public.admin_restaurant_detail_base(uuid)', 'execute')
    and not has_function_privilege('authenticated', 'public.admin_overview_base()', 'execute')
    and not has_function_privilege('authenticated', 'public.admin_restaurant_detail_base(uuid)', 'execute'),
  'Plan 6''s overview and detail bodies are internal now');
select ok(
  has_function_privilege('service_role', 'public.admin_overview()', 'execute')
    and has_function_privilege('service_role', 'public.admin_restaurant_detail(uuid)', 'execute')
    and not has_function_privilege('authenticated', 'public.admin_overview()', 'execute')
    and not has_function_privilege('authenticated', 'public.admin_restaurant_detail(uuid)', 'execute'),
  'only the server reads the admin screens, as before');

set local role service_role;
set local request.jwt.claims to '{"role":"service_role"}';
select is((public.admin_restaurant_detail('e5e5e5e5-0000-0000-0000-000000000001') ->> 'aiImportsThisMonth')::int, 2,
  'the restaurant detail counts this month''s imports that reached the reader');
select ok(
  (public.admin_restaurant_detail('e5e5e5e5-0000-0000-0000-000000000001') ->> 'name') = 'P5 Admin Alpha'
    and public.admin_restaurant_detail('e5e5e5e5-0000-0000-0000-000000000001') ? 'usage',
  'and keeps everything else it showed');
select is(public.admin_restaurant_detail('e5e5e5e5-0000-0000-0000-0000000000ff'), null::jsonb,
  'an unknown restaurant is still null');
select ok((public.admin_overview() ->> 'aiImportsThisMonth')::int >= 2,
  'the overview counts AI imports this month across Servdeck');
select is(jsonb_array_length(public.admin_overview() -> 'signups'), 30, 'and keeps its other figures');
reset role;

select * from finish();
rollback;
