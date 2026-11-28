-- Servdeck Plan 5: the admin overview and restaurant detail (Plan 6, 20261130000140_admin_read_rpcs.sql) now show
-- AI menu imports this month, counted like the monthly limit (ai_imports_this_month). Plan 6's functions are kept
-- as they are under a new name and wrapped, so their bodies are not copied here.

alter function public.admin_overview() rename to admin_overview_base;
revoke execute on function public.admin_overview_base() from public, anon, authenticated, service_role;

create function public.admin_overview() returns jsonb
language sql stable security definer set search_path = '' as $$
  select public.admin_overview_base() || jsonb_build_object('aiImportsThisMonth', public.ai_imports_this_month(null))
$$;
revoke execute on function public.admin_overview() from public, anon, authenticated;
grant execute on function public.admin_overview() to service_role;

alter function public.admin_restaurant_detail(uuid) rename to admin_restaurant_detail_base;
revoke execute on function public.admin_restaurant_detail_base(uuid) from public, anon, authenticated, service_role;

-- Null for an unknown restaurant, as before.
create function public.admin_restaurant_detail(p_restaurant_id uuid) returns jsonb
language sql stable security definer set search_path = '' as $$
  select x.d || jsonb_build_object('aiImportsThisMonth', public.ai_imports_this_month(p_restaurant_id))
  from (select public.admin_restaurant_detail_base(p_restaurant_id) as d) x
  where x.d is not null
$$;
revoke execute on function public.admin_restaurant_detail(uuid) from public, anon, authenticated;
grant execute on function public.admin_restaurant_detail(uuid) to service_role;
