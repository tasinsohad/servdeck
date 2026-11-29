-- Launch part 1 fix: 20261130000110_platform_admin.sql replaced table-wide SELECT on public.restaurants with a
-- column list for `authenticated`, so the new restaurants.staff_lang column (20261202000100) was unreadable
-- (42501 permission denied). Staff read it to pick their screens' language. (public.staff keeps table-wide
-- SELECT, so staff.lang needs nothing.) anon gets nothing: customers never read it and have no rows via RLS.
grant select (staff_lang) on public.restaurants to authenticated;
