-- Part 8: sales figures for one restaurant and a Dhaka date range (both days included), shared with part 6's
-- manager reports. Revenue is bill totals by paid_at; orders and items by placed_at (rejected left out). Internal:
-- part 8 reaches them through the admin wrappers below; part 6 will wrap them for managers.

create function public.sales_summary(p_restaurant_id uuid, p_from date, p_to date) returns jsonb
language sql stable security definer set search_path = '' as $$
  with bounds as (
    select p_from::timestamp at time zone 'Asia/Dhaka' as t0, (p_to + 1)::timestamp at time zone 'Asia/Dhaka' as t1
  ),
  b as (
    select x.id, x.total, x.discount_amount, x.service_amount, x.vat_amount, coalesce(s.kind::text, 'table') as tab_kind
    from public.bills x
    join public.table_sessions s on s.id = x.session_id
    cross join bounds
    where x.restaurant_id = p_restaurant_id and x.paid_at >= bounds.t0 and x.paid_at < bounds.t1
  ),
  o as (
    select o.id
    from public.orders o cross join bounds
    where o.restaurant_id = p_restaurant_id and o.placed_at >= bounds.t0 and o.placed_at < bounds.t1 and o.status <> 'rejected'
  )
  select jsonb_build_object(
    'revenue', coalesce((select sum(b.total) from b), 0),
    'bills', (select count(*) from b),
    'averageBill', (select case when count(*) = 0 then 0 else round(sum(b.total)::numeric / count(*))::bigint end from b),
    'orders', (select count(*) from o),
    'itemsSold', coalesce((select sum(i.qty) from public.order_items i join o on o.id = i.order_id), 0),
    'discounts', coalesce((select sum(b.discount_amount) from b), 0),
    'serviceCharge', coalesce((select sum(b.service_amount) from b), 0),
    'vat', coalesce((select sum(b.vat_amount) from b), 0),
    'unpaidClosed', (
      select count(*) from public.table_sessions s cross join bounds
      where s.restaurant_id = p_restaurant_id and s.status = 'closed' and not s.paid
        and s.closed_at >= bounds.t0 and s.closed_at < bounds.t1),
    'byKind', jsonb_build_object(
      'table', jsonb_build_object('revenue', coalesce((select sum(b.total) from b where b.tab_kind = 'table'), 0),
        'bills', (select count(*) from b where b.tab_kind = 'table')),
      'takeaway', jsonb_build_object('revenue', coalesce((select sum(b.total) from b where b.tab_kind = 'takeaway'), 0),
        'bills', (select count(*) from b where b.tab_kind = 'takeaway'))),
    'byMethod', coalesce((
      select jsonb_agg(jsonb_build_object('method', m.method, 'amount', m.amount, 'payments', m.n) order by m.amount desc, m.method)
      from (
        select p.method, sum(p.amount) as amount, count(*) as n
        from public.bill_payments p join b on b.id = p.bill_id
        group by p.method
      ) m), '[]'::jsonb)
  )
$$;

-- Every day of the range, with zeros on empty days.
create function public.sales_daily(p_restaurant_id uuid, p_from date, p_to date) returns jsonb
language sql stable security definer set search_path = '' as $$
  select coalesce(jsonb_agg(jsonb_build_object(
    'day', d.day, 'revenue', coalesce(b.revenue, 0), 'bills', coalesce(b.bills, 0), 'orders', coalesce(o.orders, 0))
    order by d.day), '[]'::jsonb)
  from (select p_from + g as day from generate_series(0, p_to - p_from) g) d
  left join (
    select (x.paid_at at time zone 'Asia/Dhaka')::date as day, sum(x.total) as revenue, count(*) as bills
    from public.bills x
    where x.restaurant_id = p_restaurant_id
      and x.paid_at >= p_from::timestamp at time zone 'Asia/Dhaka'
      and x.paid_at < (p_to + 1)::timestamp at time zone 'Asia/Dhaka'
    group by 1
  ) b on b.day = d.day
  left join (
    select (x.placed_at at time zone 'Asia/Dhaka')::date as day, count(*) as orders
    from public.orders x
    where x.restaurant_id = p_restaurant_id and x.status <> 'rejected'
      and x.placed_at >= p_from::timestamp at time zone 'Asia/Dhaka'
      and x.placed_at < (p_to + 1)::timestamp at time zone 'Asia/Dhaka'
    group by 1
  ) o on o.day = d.day
$$;

-- p_months calendar months ending with p_until's month ('YYYY-MM'), oldest first.
create function public.sales_monthly(p_restaurant_id uuid, p_until date, p_months int) returns jsonb
language sql stable security definer set search_path = '' as $$
  with s as (
    select date_trunc('month', p_until::timestamp)::date as m0, greatest(coalesce(p_months, 12), 1) as n
  ),
  months as (
    select (s.m0 - make_interval(months => g))::date as month from s, generate_series(0, s.n - 1) g
  ),
  bounds as (
    select (select min(month) from months)::timestamp at time zone 'Asia/Dhaka' as t0,
      (p_until + 1)::timestamp at time zone 'Asia/Dhaka' as t1
  )
  select coalesce(jsonb_agg(jsonb_build_object(
    'month', to_char(m.month, 'YYYY-MM'), 'revenue', coalesce(b.revenue, 0), 'bills', coalesce(b.bills, 0),
    'orders', coalesce(o.orders, 0)) order by m.month), '[]'::jsonb)
  from months m
  left join (
    select date_trunc('month', x.paid_at at time zone 'Asia/Dhaka')::date as month, sum(x.total) as revenue, count(*) as bills
    from public.bills x cross join bounds
    where x.restaurant_id = p_restaurant_id and x.paid_at >= bounds.t0 and x.paid_at < bounds.t1
    group by 1
  ) b on b.month = m.month
  left join (
    select date_trunc('month', x.placed_at at time zone 'Asia/Dhaka')::date as month, count(*) as orders
    from public.orders x cross join bounds
    where x.restaurant_id = p_restaurant_id and x.status <> 'rejected' and x.placed_at >= bounds.t0 and x.placed_at < bounds.t1
    group by 1
  ) o on o.month = m.month
$$;

-- "Use of the app" from the data that exists before part 9. PART 9 EXTENSION POINT: part 9 replaces this function
-- (same signature) and adds its keys (active staff per day, sign-ins, guest visits, prints, features used, last
-- activity); keep every key below.
create function public.app_use_summary(p_restaurant_id uuid, p_from date, p_to date) returns jsonb
language sql stable security definer set search_path = '' as $$
  with bounds as (
    select p_from::timestamp at time zone 'Asia/Dhaka' as t0, (p_to + 1)::timestamp at time zone 'Asia/Dhaka' as t1
  ),
  calls as (
    select c.created_at, c.claimed_at
    from public.help_calls c cross join bounds
    where c.restaurant_id = p_restaurant_id and c.created_at >= bounds.t0 and c.created_at < bounds.t1
  )
  select jsonb_build_object(
    'daysActive', (
      select count(*) from (
        select (o.placed_at at time zone 'Asia/Dhaka')::date
        from public.orders o cross join bounds
        where o.restaurant_id = p_restaurant_id and o.placed_at >= bounds.t0 and o.placed_at < bounds.t1
        union
        select (x.paid_at at time zone 'Asia/Dhaka')::date
        from public.bills x cross join bounds
        where x.restaurant_id = p_restaurant_id and x.paid_at >= bounds.t0 and x.paid_at < bounds.t1
      ) d),
    'helpCalls', (select count(*) from calls),
    'avgReceiveSeconds', (
      select round(avg(extract(epoch from (c.claimed_at - c.created_at))))::int from calls c where c.claimed_at is not null),
    'aiImports', (
      select count(*) from public.menu_imports m cross join bounds
      where m.restaurant_id = p_restaurant_id and m.created_at >= bounds.t0 and m.created_at < bounds.t1
        and (m.status <> 'failed' or m.input_tokens is not null)),
    'activeStaff', (select count(*) from public.staff s where s.restaurant_id = p_restaurant_id and s.active),
    'lastOrderAt', (select max(o.placed_at) from public.orders o where o.restaurant_id = p_restaurant_id)
  )
$$;

revoke execute on function
  public.sales_summary(uuid, date, date),
  public.sales_daily(uuid, date, date),
  public.sales_monthly(uuid, date, int),
  public.app_use_summary(uuid, date, date)
from public, anon, authenticated, service_role;

-- Admin: one restaurant's stats for a range of at most 366 days. Null for an unknown restaurant.
create function public.admin_restaurant_stats(p_restaurant_id uuid, p_from date, p_to date) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
begin
  if p_from is null or p_to is null or p_to < p_from or p_to - p_from > 365 then
    raise exception 'invalid_range' using errcode = '22023';
  end if;
  return (
    select jsonb_build_object(
      'restaurantId', r.id, 'name', r.name, 'from', p_from, 'to', p_to,
      'sales', public.sales_summary(r.id, p_from, p_to),
      'daily', public.sales_daily(r.id, p_from, p_to),
      'monthly', public.sales_monthly(r.id, p_to, 12),
      'use', public.app_use_summary(r.id, p_from, p_to))
    from public.restaurants r
    where r.id = p_restaurant_id);
end
$$;

-- Admin: every restaurant that is not closed, side by side. quiet = active and no order in the last 7 days.
create function public.admin_compare_restaurants(p_from date, p_to date) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare
  v_t0 timestamptz;
  v_t1 timestamptz;
  v_today date := public.dhaka_today();
begin
  if p_from is null or p_to is null or p_to < p_from or p_to - p_from > 365 then
    raise exception 'invalid_range' using errcode = '22023';
  end if;
  v_t0 := p_from::timestamp at time zone 'Asia/Dhaka';
  v_t1 := (p_to + 1)::timestamp at time zone 'Asia/Dhaka';
  return coalesce((
    select jsonb_agg(jsonb_build_object(
      'id', r.id, 'name', r.name, 'status', r.status, 'plan', r.plan, 'kind', r.subscription_kind,
      'endsOn', r.subscription_ends_on, 'phase', public.subscription_phase(r.subscription_ends_on, v_today),
      'revenue', coalesce(b.revenue, 0), 'bills', coalesce(b.bills, 0), 'orders', coalesce(o.orders, 0),
      'activeDays', coalesce(d.days, 0),
      'lastActivityAt', greatest(r.created_at, l.last_order),
      'quiet', r.status = 'active' and (l.last_order is null or l.last_order < now() - interval '7 days')
    ) order by lower(r.name), r.id)
    from public.restaurants r
    left join (
      select x.restaurant_id, sum(x.total) as revenue, count(*) as bills
      from public.bills x where x.paid_at >= v_t0 and x.paid_at < v_t1 group by 1
    ) b on b.restaurant_id = r.id
    left join (
      select x.restaurant_id, count(*) as orders
      from public.orders x where x.placed_at >= v_t0 and x.placed_at < v_t1 and x.status <> 'rejected' group by 1
    ) o on o.restaurant_id = r.id
    left join (
      select u.restaurant_id, count(distinct u.day) as days
      from (
        select x.restaurant_id, (x.placed_at at time zone 'Asia/Dhaka')::date as day
        from public.orders x where x.placed_at >= v_t0 and x.placed_at < v_t1
        union all
        select x.restaurant_id, (x.paid_at at time zone 'Asia/Dhaka')::date
        from public.bills x where x.paid_at >= v_t0 and x.paid_at < v_t1
      ) u
      group by 1
    ) d on d.restaurant_id = r.id
    left join (
      select x.restaurant_id, max(x.placed_at) as last_order from public.orders x group by 1
    ) l on l.restaurant_id = r.id
    where r.status <> 'closed'
  ), '[]'::jsonb);
end
$$;

revoke execute on function
  public.admin_restaurant_stats(uuid, date, date),
  public.admin_compare_restaurants(date, date)
from public, anon, authenticated;
grant execute on function
  public.admin_restaurant_stats(uuid, date, date),
  public.admin_compare_restaurants(date, date)
to service_role;
