-- Part 8: the restaurant list shows the subscription (state, end date; filters; sort by end date) and counts revenue
-- from bills; the overview's money comes from bills and gains a subscriptions section; the restaurant detail's
-- "Paid today" comes from bills. p_subscription is added LAST so existing positional calls keep working.

drop function public.admin_list_restaurants(text, text, text, text, text, int, int);
create function public.admin_list_restaurants(
  p_search text default null, p_phone text default null, p_status text default null, p_plan text default null,
  p_sort text default 'signup', p_page int default 1, p_page_size int default 25, p_subscription text default null
) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare
  v_sort text := coalesce(p_sort, 'signup');
  v_page int := greatest(coalesce(p_page, 1), 1);
  v_size int := least(greatest(coalesce(p_page_size, 25), 1), 5000);
  v_pattern text;
  v_today date := public.dhaka_today();
begin
  if v_sort not in ('signup', 'activity', 'orders', 'name', 'ends') then
    raise exception 'invalid_sort' using errcode = '22023';
  end if;
  if p_status is not null and p_status not in ('active', 'suspended', 'closed') then
    raise exception 'invalid_status' using errcode = '22023';
  end if;
  if p_plan is not null and p_plan not in ('trial', 'starter', 'standard', 'pro', 'custom', 'free') then
    raise exception 'invalid_plan' using errcode = '22023';
  end if;
  if p_subscription is not null and p_subscription not in ('trial', 'ending', 'grace', 'paused', 'paid') then
    raise exception 'invalid_subscription_filter' using errcode = '22023';
  end if;
  if nullif(btrim(coalesce(p_search, '')), '') is not null then
    -- % and _ typed in the search are literal characters, not wildcards.
    v_pattern := '%' || replace(replace(replace(btrim(p_search), '\', '\\'), '%', '\%'), '_', '\_') || '%';
  end if;

  return (
    with base as (
      select r.id, r.name, r.slug, r.status, r.plan, r.created_at, r.subscription_ends_on, r.subscription_kind,
        public.subscription_phase(r.subscription_ends_on, v_today) as phase,
        o.name as owner_name, u.email as owner_email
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
    matched as (
      select b.* from base b
      where p_subscription is null
         or (p_subscription = 'trial' and b.subscription_kind = 'trial' and b.phase in ('active', 'ending_soon'))
         or (p_subscription = 'paid' and b.subscription_kind = 'paid' and b.phase in ('active', 'ending_soon'))
         or (p_subscription = 'ending' and b.phase = 'ending_soon')
         or (p_subscription = 'grace' and b.phase = 'grace')
         or (p_subscription = 'paused' and b.phase = 'paused')
    ),
    keyed as (
      select m.*,
        case when v_sort = 'name' then lower(m.name) end as k_name,
        case when v_sort = 'signup' then m.created_at end as k_signup,
        case when v_sort = 'activity' then greatest(m.created_at,
          (select max(x.placed_at) from public.orders x where x.restaurant_id = m.id)) end as k_activity,
        case when v_sort = 'orders' then (
          select count(*) from public.orders x
          where x.restaurant_id = m.id and x.placed_at >= now() - interval '7 days' and x.status <> 'rejected') end as k_orders,
        case when v_sort = 'ends' then m.subscription_ends_on end as k_ends
      from matched m
    ),
    ranked as (
      select k.*, row_number() over (
        order by k.k_name, k.k_signup desc, k.k_activity desc nulls last, k.k_orders desc, k.k_ends asc nulls last,
          k.created_at desc, k.id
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
          'kind', p.subscription_kind, 'endsOn', p.subscription_ends_on, 'phase', p.phase,
          'tables', (select count(*) from public.tables t where t.restaurant_id = p.id and t.active),
          'staff', (select count(*) from public.staff s where s.restaurant_id = p.id and s.active),
          'orders7d', (select count(*) from public.orders x
                       where x.restaurant_id = p.id and x.placed_at >= now() - interval '7 days' and x.status <> 'rejected'),
          'revenue30d', (select coalesce(sum(x.total), 0) from public.bills x
                         where x.restaurant_id = p.id and x.paid_at >= now() - interval '30 days'),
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
revoke execute on function public.admin_list_restaurants(text, text, text, text, text, int, int, text) from public, anon, authenticated;
grant execute on function public.admin_list_restaurants(text, text, text, text, text, int, int, text) to service_role;

-- Overview: same base (20261130000140, wrapped by 20261201000220), with money from bills and the subscriptions
-- section. MRR = monthly prices of paid periods covering today at restaurants that are not closed.
create or replace function public.admin_overview() returns jsonb
language sql stable security definer set search_path = '' as $$
  with t as (select public.dhaka_today() as today),
  bounds as (
    select t.today::timestamp at time zone 'Asia/Dhaka' as day_start,
      (t.today - 29)::timestamp at time zone 'Asia/Dhaka' as month_start,
      date_trunc('month', t.today::timestamp)::date as m0
    from t
  ),
  bl as (select x.total, x.paid_at from public.bills x cross join bounds where x.paid_at >= bounds.month_start),
  subs as (
    select r.id, r.name, r.status, r.subscription_kind as kind, r.subscription_ends_on as ends_on,
      public.subscription_phase(r.subscription_ends_on, t.today) as phase
    from public.restaurants r cross join t
    where r.status = 'active'
  )
  select x.o || jsonb_build_object(
    'today', (x.o->'today') || jsonb_build_object(
      'gmv', (select coalesce(sum(bl.total), 0) from bl where bl.paid_at >= bounds.day_start),
      'bills', (select count(*) from bl where bl.paid_at >= bounds.day_start)),
    'last30Days', (x.o->'last30Days') || jsonb_build_object(
      'gmv', (select coalesce(sum(bl.total), 0) from bl),
      'bills', (select count(*) from bl)),
    'aiImportsThisMonth', public.ai_imports_this_month(null),
    'subscriptions', jsonb_build_object(
      'byPhase', (select jsonb_build_object(
        'active', count(*) filter (where s.phase = 'active'),
        'endingSoon', count(*) filter (where s.phase = 'ending_soon'),
        'grace', count(*) filter (where s.phase = 'grace'),
        'paused', count(*) filter (where s.phase = 'paused'),
        'none', count(*) filter (where s.phase = 'none'),
        'trial', count(*) filter (where s.kind = 'trial' and s.phase in ('active', 'ending_soon'))) from subs s),
      'mrr', (select coalesce(sum(p.monthly_price), 0) from public.subscription_periods p
              join public.restaurants r on r.id = p.restaurant_id cross join t
              where r.status <> 'closed' and p.kind = 'paid' and p.starts_on <= t.today and p.ends_on >= t.today),
      'collectedThisMonth', (select coalesce(sum(p.amount), 0) from public.subscription_payments p where p.paid_on >= bounds.m0),
      'collectedLastMonth', (select coalesce(sum(p.amount), 0) from public.subscription_payments p
                             where p.paid_on >= (bounds.m0 - interval '1 month')::date and p.paid_on < bounds.m0),
      'trialsEndingThisWeek', coalesce((
        select jsonb_agg(jsonb_build_object('restaurantId', s.id, 'name', s.name, 'endsOn', s.ends_on) order by s.ends_on, s.name)
        from subs s cross join t
        where s.kind = 'trial' and s.ends_on between t.today and t.today + 6), '[]'::jsonb),
      'needsRenewal', coalesce((
        select jsonb_agg(jsonb_build_object('restaurantId', s.id, 'name', s.name, 'phase', s.phase, 'endsOn', s.ends_on)
          order by s.ends_on, s.name)
        from (select * from subs where phase in ('grace', 'paused') order by ends_on limit 25) s), '[]'::jsonb)))
  from (select public.admin_overview_base() as o) x
  cross join bounds
$$;

-- Restaurant detail: "Paid today" from bills, and the subscription summary for the header.
create or replace function public.admin_restaurant_detail(p_restaurant_id uuid) returns jsonb
language sql stable security definer set search_path = '' as $$
  select x.d || jsonb_build_object(
    'aiImportsThisMonth', public.ai_imports_this_month(p_restaurant_id),
    'today', (x.d->'today') || jsonb_build_object('revenue',
      (public.sales_summary(p_restaurant_id, public.dhaka_today(), public.dhaka_today())->'revenue')),
    'subscription', (
      select jsonb_build_object('kind', r.subscription_kind, 'endsOn', r.subscription_ends_on,
        'phase', public.subscription_phase(r.subscription_ends_on, public.dhaka_today()),
        'qrBrandingRemovable', r.qr_branding_removable)
      from public.restaurants r where r.id = p_restaurant_id))
  from (select public.admin_restaurant_detail_base(p_restaurant_id) as d) x
  where x.d is not null
$$;
