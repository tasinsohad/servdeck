-- Servdeck Plan 6: what the admin screens read — one RPC per screen, aggregated in SQL, service role only.
-- Hosted Supabase: the postgres role that owns these definer functions can read auth.users, auth.mfa_factors and
-- storage.objects.

create extension if not exists pg_trgm with schema extensions;

-- Indexes for list filters and sorts and for the platform-wide windows (the per-restaurant ones exist since Plan 4).
create index restaurants_name_trgm_idx on public.restaurants using gin (name extensions.gin_trgm_ops);
create index restaurants_created_idx on public.restaurants (created_at desc);
create index restaurants_status_created_idx on public.restaurants (status, created_at desc);
create index orders_placed_idx on public.orders (placed_at);
create index table_sessions_closed_at_idx on public.table_sessions (closed_at) where status = 'closed';
create index help_calls_created_idx on public.help_calls (created_at);

-- Internal: usage against the limits — active tables, active staff, all dishes, bytes in the restaurant's folder of
-- menu-images. One restaurant, or every restaurant when p_restaurant_id is null (grouped, not per row).
create function public.restaurant_usage(p_restaurant_id uuid)
returns table (restaurant_id uuid, tables bigint, staff bigint, dishes bigint, storage_bytes bigint)
language sql stable security definer set search_path = '' as $$
  select r.id, coalesce(t.n, 0), coalesce(s.n, 0), coalesce(d.n, 0), coalesce(o.bytes, 0)
  from public.restaurants r
  left join (
    select x.restaurant_id, count(*) as n from public.tables x
    where x.active and (p_restaurant_id is null or x.restaurant_id = p_restaurant_id)
    group by x.restaurant_id
  ) t on t.restaurant_id = r.id
  left join (
    select x.restaurant_id, count(*) as n from public.staff x
    where x.active and (p_restaurant_id is null or x.restaurant_id = p_restaurant_id)
    group by x.restaurant_id
  ) s on s.restaurant_id = r.id
  left join (
    select x.restaurant_id, count(*) as n from public.menu_items x
    where p_restaurant_id is null or x.restaurant_id = p_restaurant_id
    group by x.restaurant_id
  ) d on d.restaurant_id = r.id
  left join (
    select split_part(x.name, '/', 1) as folder, sum(coalesce((x.metadata->>'size')::bigint, 0))::bigint as bytes
    from storage.objects x
    where x.bucket_id = 'menu-images' and (p_restaurant_id is null or x.name like p_restaurant_id::text || '/%')
    group by split_part(x.name, '/', 1)
  ) o on o.folder = r.id::text
  where p_restaurant_id is null or r.id = p_restaurant_id
$$;

-- Internal: active restaurants that need an admin. rank: 0 escalated calls waiting, 1 at 80 % of a limit,
-- 2 no dishes a day after sign-up, 3 no tables a day after sign-up.
create function public.admin_attention()
returns table (restaurant_id uuid, name text, reason text, limit_kind text, used bigint, max bigint, rank int,
  created_at timestamptz)
language sql stable security definer set search_path = '' as $$
  with u as (select * from public.restaurant_usage(null))
  select r.id, r.name, 'unanswered_calls'::text, null::text, count(*)::bigint, null::bigint, 0, r.created_at
  from public.restaurants r
  join public.help_calls c on c.restaurant_id = r.id
  where r.status = 'active' and c.status = 'open' and c.escalation_count > 0
  group by r.id, r.name, r.created_at
  union all
  select r.id, r.name, 'near_limit', l.kind, l.used, l.max, 1, r.created_at
  from public.restaurants r
  join u on u.restaurant_id = r.id
  cross join lateral (values
    ('tables', u.tables, r.max_tables::bigint),
    ('staff', u.staff, r.max_staff::bigint),
    ('dishes', u.dishes, r.max_dishes::bigint),
    ('storage', u.storage_bytes, r.storage_mb::bigint * 1048576)
  ) as l (kind, used, max)
  where r.status = 'active' and l.used * 10 >= l.max * 8
  union all
  select r.id, r.name, 'no_menu', null, null, null, 2, r.created_at
  from public.restaurants r
  join u on u.restaurant_id = r.id
  where r.status = 'active' and u.dishes = 0 and r.created_at < now() - interval '1 day'
  union all
  select r.id, r.name, 'no_tables', null, null, null, 3, r.created_at
  from public.restaurants r
  join u on u.restaurant_id = r.id
  where r.status = 'active' and u.tables = 0 and r.created_at < now() - interval '1 day'
$$;

revoke execute on function public.restaurant_usage(uuid), public.admin_attention()
from public, anon, authenticated, service_role;

-- Overview. "Today" and the 30-day window start at midnight Asia/Dhaka (as the manager overview does).
-- gmv = non-rejected order totals of tabs closed as paid; paidOrders = how many orders that is (for the average).
create function public.admin_overview()
returns jsonb
language sql stable security definer set search_path = '' as $$
  with bounds as (
    select
      date_trunc('day', now() at time zone 'Asia/Dhaka') at time zone 'Asia/Dhaka' as today,
      (date_trunc('day', now() at time zone 'Asia/Dhaka') - interval '29 days') at time zone 'Asia/Dhaka' as month_start
  ),
  placed as (
    select o.restaurant_id, o.placed_at
    from public.orders o cross join bounds b
    where o.placed_at >= b.month_start and o.status <> 'rejected'
  ),
  paid as (
    select s.closed_at, o.total
    from public.table_sessions s
    join public.orders o on o.session_id = s.id
    cross join bounds b
    where s.status = 'closed' and s.paid and s.closed_at >= b.month_start and o.status <> 'rejected'
  ),
  calls as (
    select c.created_at from public.help_calls c cross join bounds b where c.created_at >= b.month_start
  )
  select jsonb_build_object(
    'restaurants', (
      select jsonb_build_object(
        'total', count(*),
        'active7d', (
          select count(*) from public.restaurants x
          where x.status = 'active'
            and x.id in (select p.restaurant_id from placed p where p.placed_at >= now() - interval '7 days')),
        'newThisWeek', count(*) filter (where r.created_at >= now() - interval '7 days'),
        'suspended', count(*) filter (where r.status = 'suspended'),
        'closed', count(*) filter (where r.status = 'closed'))
      from public.restaurants r
    ),
    'today', jsonb_build_object(
      'orders', (select count(*) from placed p where p.placed_at >= b.today),
      'gmv', (select coalesce(sum(p.total), 0) from paid p where p.closed_at >= b.today),
      'paidOrders', (select count(*) from paid p where p.closed_at >= b.today),
      'helpCalls', (select count(*) from calls c where c.created_at >= b.today)),
    'last30Days', jsonb_build_object(
      'orders', (select count(*) from placed),
      'gmv', (select coalesce(sum(p.total), 0) from paid p),
      'paidOrders', (select count(*) from paid),
      'helpCalls', (select count(*) from calls)),
    'aiImportsThisMonth', null::int,
    'signups', (
      select jsonb_agg(jsonb_build_object('day', d.day, 'count', coalesce(s.n, 0)) order by d.day)
      from (select (now() at time zone 'Asia/Dhaka')::date - g as day from generate_series(0, 29) g) d
      left join (
        select (r.created_at at time zone 'Asia/Dhaka')::date as day, count(*) as n
        from public.restaurants r
        where r.created_at >= b.month_start
        group by 1
      ) s on s.day = d.day
    ),
    'attention', coalesce((
      select jsonb_agg(jsonb_build_object(
        'restaurantId', a.restaurant_id, 'name', a.name, 'reason', a.reason, 'limit', a.limit_kind,
        'used', a.used, 'max', a.max) order by a.rank, a.created_at desc, a.restaurant_id)
      from (
        select * from public.admin_attention() x order by x.rank, x.created_at desc, x.restaurant_id limit 25
      ) a
    ), '[]'::jsonb)
  )
  from bounds b
$$;

-- Restaurant list: search (name or owner email, or a staff mobile number in p_phone), filter, sort, one page.
-- The sort key is computed for every match (orders and activity need it); the columns only for the page shown.
create function public.admin_list_restaurants(
  p_search text default null, p_phone text default null, p_status text default null, p_plan text default null,
  p_sort text default 'signup', p_page int default 1, p_page_size int default 25
) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare
  v_sort text := coalesce(p_sort, 'signup');
  v_page int := greatest(coalesce(p_page, 1), 1);
  v_size int := least(greatest(coalesce(p_page_size, 25), 1), 5000);
  v_pattern text;
begin
  if v_sort not in ('signup', 'activity', 'orders', 'name') then
    raise exception 'invalid_sort' using errcode = '22023';
  end if;
  if p_status is not null and p_status not in ('active', 'suspended', 'closed') then
    raise exception 'invalid_status' using errcode = '22023';
  end if;
  if p_plan is not null and p_plan not in ('free', 'pro', 'custom') then
    raise exception 'invalid_plan' using errcode = '22023';
  end if;
  if nullif(btrim(coalesce(p_search, '')), '') is not null then
    -- % and _ typed in the search are literal characters, not wildcards.
    v_pattern := '%' || replace(replace(replace(btrim(p_search), '\', '\\'), '%', '\%'), '_', '\_') || '%';
  end if;

  return (
    with matched as (
      select r.id, r.name, r.slug, r.status, r.plan, r.created_at, o.name as owner_name, u.email as owner_email
      from public.restaurants r
      left join public.staff o on o.restaurant_id = r.id and o.is_owner
      left join auth.users u on u.id = o.user_id
      where (p_status is null or r.status::text = p_status)
        and (p_plan is null or r.plan::text = p_plan)
        and (v_pattern is null
             or r.name ilike v_pattern
             or u.email ilike v_pattern
             or (p_phone is not null
                 and exists (select 1 from public.staff p where p.restaurant_id = r.id and p.phone = p_phone)))
    ),
    keyed as (
      select m.*,
        case when v_sort = 'name' then lower(m.name) end as k_name,
        case when v_sort = 'signup' then m.created_at end as k_signup,
        case when v_sort = 'activity' then greatest(m.created_at,
          (select max(x.placed_at) from public.orders x where x.restaurant_id = m.id)) end as k_activity,
        case when v_sort = 'orders' then (
          select count(*) from public.orders x
          where x.restaurant_id = m.id and x.placed_at >= now() - interval '7 days' and x.status <> 'rejected') end as k_orders
      from matched m
    ),
    ranked as (
      select k.*, row_number() over (
        order by k.k_name, k.k_signup desc, k.k_activity desc nulls last, k.k_orders desc, k.created_at desc, k.id
      ) as ord
      from keyed k
    )
    select jsonb_build_object(
      'total', (select count(*) from matched),
      'page', v_page,
      'pageSize', v_size,
      'rows', coalesce((
        select jsonb_agg(jsonb_build_object(
          'id', p.id, 'name', p.name, 'slug', p.slug, 'status', p.status, 'plan', p.plan, 'createdAt', p.created_at,
          'ownerName', p.owner_name, 'ownerEmail', p.owner_email,
          'tables', (select count(*) from public.tables t where t.restaurant_id = p.id and t.active),
          'staff', (select count(*) from public.staff s where s.restaurant_id = p.id and s.active),
          'orders7d', (select count(*) from public.orders x
                       where x.restaurant_id = p.id and x.placed_at >= now() - interval '7 days' and x.status <> 'rejected'),
          'revenue30d', (select coalesce(sum(x.total), 0) from public.table_sessions s
                         join public.orders x on x.session_id = s.id
                         where s.restaurant_id = p.id and s.status = 'closed' and s.paid
                           and s.closed_at >= now() - interval '30 days' and x.status <> 'rejected'),
          'lastActivityAt', greatest(p.created_at,
                              (select max(x.placed_at) from public.orders x where x.restaurant_id = p.id))
        ) order by p.ord)
        from ranked p
        where p.ord > (v_page - 1) * v_size and p.ord <= v_page * v_size
      ), '[]'::jsonb)
    )
  );
end
$$;

-- Audit log: filters, newest first, one page. Used by the audit screen, its CSV export and the restaurant detail.
create function public.admin_audit_entries(
  p_admin_user_id uuid default null, p_action text default null, p_restaurant_id uuid default null,
  p_from timestamptz default null, p_to timestamptz default null, p_page int default 1, p_page_size int default 50
) returns jsonb
language sql stable security definer set search_path = '' as $$
  with filtered as (
    select l.* from public.admin_audit_log l
    where (p_admin_user_id is null or l.admin_user_id = p_admin_user_id)
      and (p_action is null or l.action = p_action)
      and (p_restaurant_id is null or l.restaurant_id = p_restaurant_id)
      and (p_from is null or l.created_at >= p_from)
      and (p_to is null or l.created_at < p_to)
  ),
  bounds as (
    select greatest(coalesce(p_page, 1), 1) as page, least(greatest(coalesce(p_page_size, 50), 1), 5000) as size
  )
  select jsonb_build_object(
    'total', (select count(*) from filtered),
    'page', b.page,
    'pageSize', b.size,
    'rows', coalesce((
      select jsonb_agg(jsonb_build_object(
        'id', x.id, 'createdAt', x.created_at, 'adminUserId', x.admin_user_id, 'adminEmail', x.admin_email,
        'adminRole', x.admin_role, 'action', x.action, 'restaurantId', x.restaurant_id,
        'restaurantName', x.restaurant_name, 'targetUserId', x.target_user_id, 'targetLabel', x.target_label,
        'reason', x.reason, 'before', x.before, 'after', x.after, 'ip', host(x.ip)
      ) order by x.created_at desc, x.id desc)
      from (
        select f.* from filtered f order by f.created_at desc, f.id desc limit b.size offset (b.page - 1) * b.size
      ) x
    ), '[]'::jsonb)
  )
  from bounds b
$$;

-- Restaurant detail: everything the detail page shows, in one call. Phones are returned whole; the page masks them.
create function public.admin_restaurant_detail(p_restaurant_id uuid)
returns jsonb
language sql stable security definer set search_path = '' as $$
  with day as (
    select date_trunc('day', now() at time zone 'Asia/Dhaka') at time zone 'Asia/Dhaka' as start
  )
  select jsonb_build_object(
    'id', r.id, 'name', r.name, 'slug', r.slug, 'logoPath', r.logo_path, 'createdAt', r.created_at,
    'status', r.status, 'statusReason', r.status_reason, 'statusChangedAt', r.status_changed_at, 'plan', r.plan,
    'settings', jsonb_build_object(
      'defaultWaitMinutes', r.default_wait_minutes, 'confirmFirstOrder', r.confirm_first_order,
      'orderingPaused', r.ordering_paused, 'orderingLocked', r.ordering_locked, 'aiImportEnabled', r.ai_import_enabled),
    'limits', jsonb_build_object(
      'maxTables', r.max_tables, 'maxStaff', r.max_staff, 'maxDishes', r.max_dishes,
      'storageMb', r.storage_mb, 'aiImportsPerMonth', r.ai_imports_per_month),
    'usage', (
      select jsonb_build_object('tables', u.tables, 'staff', u.staff, 'dishes', u.dishes, 'storageBytes', u.storage_bytes)
      from public.restaurant_usage(r.id) u),
    'owner', (
      select jsonb_build_object('staffId', s.id, 'userId', s.user_id, 'name', s.name, 'email', au.email,
        'lastSignInAt', au.last_sign_in_at)
      from public.staff s join auth.users au on au.id = s.user_id
      where s.restaurant_id = r.id and s.is_owner),
    'staff', coalesce((
      select jsonb_agg(jsonb_build_object(
        'id', s.id, 'userId', s.user_id, 'name', s.name, 'role', s.role, 'phone', s.phone, 'active', s.active,
        'isOwner', s.is_owner, 'mustChangePassword', s.must_change_password, 'lastSignInAt', au.last_sign_in_at,
        'pushDevices', (select count(*) from public.push_subscriptions p where p.staff_id = s.id)
      ) order by s.is_owner desc, s.active desc, s.name, s.id)
      from public.staff s join auth.users au on au.id = s.user_id
      where s.restaurant_id = r.id), '[]'::jsonb),
    'tables', jsonb_build_object(
      'total', (select count(*) from public.tables t where t.restaurant_id = r.id),
      'active', (select count(*) from public.tables t where t.restaurant_id = r.id and t.active)),
    'menu', jsonb_build_object(
      'categories', (select count(*) from public.menu_categories c where c.restaurant_id = r.id),
      'dishes', (select count(*) from public.menu_items i where i.restaurant_id = r.id),
      'unavailable', (select count(*) from public.menu_items i where i.restaurant_id = r.id and not i.available),
      'byCategory', coalesce((
        select jsonb_agg(jsonb_build_object(
          'name', c.name_en,
          'dishes', (select count(*) from public.menu_items i where i.category_id = c.id)
        ) order by c.sort, c.created_at, c.id)
        from public.menu_categories c where c.restaurant_id = r.id), '[]'::jsonb)),
    'today', jsonb_build_object(
      'orders', (select count(*) from public.orders o
                 where o.restaurant_id = r.id and o.placed_at >= d.start and o.status <> 'rejected'),
      'revenue', (select coalesce(sum(o.total), 0) from public.table_sessions s
                  join public.orders o on o.session_id = s.id
                  where s.restaurant_id = r.id and s.status = 'closed' and s.paid and s.closed_at >= d.start
                    and o.status <> 'rejected'),
      'openTabs', (select count(*) from public.table_sessions s where s.restaurant_id = r.id and s.status = 'open'),
      'openCalls', (select count(*) from public.help_calls c
                    where c.restaurant_id = r.id and c.status in ('open', 'claimed'))),
    'recentOrders', coalesce((
      select jsonb_agg(jsonb_build_object(
        'id', x.id, 'roundNo', x.round_no, 'status', x.status, 'total', x.total, 'placedAt', x.placed_at,
        'tableLabel', x.label) order by x.placed_at desc, x.id)
      from (
        select o.id, o.round_no, o.status, o.total, o.placed_at, t.label
        from public.orders o
        join public.table_sessions s on s.id = o.session_id
        join public.tables t on t.id = s.table_id
        where o.restaurant_id = r.id
        order by o.placed_at desc, o.id
        limit 10
      ) x), '[]'::jsonb),
    'notes', coalesce((
      select jsonb_agg(jsonb_build_object(
        'id', n.id, 'adminEmail', n.admin_email, 'body', n.body, 'createdAt', n.created_at) order by n.created_at desc, n.id)
      from (
        select * from public.admin_notes n where n.restaurant_id = r.id order by n.created_at desc limit 50
      ) n), '[]'::jsonb),
    'audit', public.admin_audit_entries(null, null, r.id, null, null, 1, 20)->'rows'
  )
  from public.restaurants r
  cross join day d
  where r.id = p_restaurant_id
$$;

-- Settings screen: the admins, with whether they finished authenticator setup.
create function public.admin_list_admins()
returns jsonb
language sql stable security definer set search_path = '' as $$
  select coalesce(jsonb_agg(jsonb_build_object(
    'userId', a.user_id, 'email', u.email, 'role', a.role, 'createdAt', a.created_at, 'lastLoginAt', a.last_login_at,
    'totpVerified', exists (
      select 1 from auth.mfa_factors f
      where f.user_id = a.user_id and f.factor_type = 'totp' and f.status = 'verified')
  ) order by a.role, u.email), '[]'::jsonb)
  from public.platform_admins a
  join auth.users u on u.id = a.user_id
$$;

create function public.admin_get_settings()
returns jsonb
language sql stable security definer set search_path = '' as $$
  select jsonb_build_object(
    'signupsOpen', s.signups_open,
    'bannerEnabled', s.banner_enabled,
    'bannerTextEn', s.banner_text_en,
    'defaults', jsonb_build_object(
      'maxTables', s.default_max_tables, 'maxStaff', s.default_max_staff, 'maxDishes', s.default_max_dishes,
      'storageMb', s.default_storage_mb, 'aiImportsPerMonth', s.default_ai_imports_per_month),
    'updatedAt', s.updated_at)
  from public.platform_settings s
  where s.id
$$;

revoke execute on function
  public.admin_overview(),
  public.admin_list_restaurants(text, text, text, text, text, int, int),
  public.admin_audit_entries(uuid, text, uuid, timestamptz, timestamptz, int, int),
  public.admin_restaurant_detail(uuid),
  public.admin_list_admins(),
  public.admin_get_settings()
from public, anon, authenticated;
grant execute on function
  public.admin_overview(),
  public.admin_list_restaurants(text, text, text, text, text, int, int),
  public.admin_audit_entries(uuid, text, uuid, timestamptz, timestamptz, int, int),
  public.admin_restaurant_detail(uuid),
  public.admin_list_admins(),
  public.admin_get_settings()
to service_role;
