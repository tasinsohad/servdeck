-- Manager overview: once a tab is paid through a bill (VAT, service charge, discount), revenue today,
-- the average ticket and the closed tab's total use the bill's total; tabs closed before bills existed
-- (or without one) fall back to the sum of their non-rejected orders. Closed tabs also expose billNo.
-- Body copied from 20261201000110_overview_details.sql apart from those changes; same signature,
-- security invoker and grants (RLS on bills lets staff read their own restaurant's bills).
create or replace function public.get_today_overview(p_restaurant_id uuid)
returns jsonb
language sql stable security invoker set search_path = '' as $$
  with today as (
    select date_trunc('day', now() at time zone 'Asia/Dhaka') at time zone 'Asia/Dhaka' as day_start
  ), paid as (
    select count(*) as tabs, coalesce(sum(coalesce(b.total, o.total)), 0) as revenue
    from today, public.table_sessions s
    left join public.bills b on b.session_id = s.id
    left join lateral (
      select coalesce(sum(o2.total), 0) as total from public.orders o2 where o2.session_id = s.id and o2.status <> 'rejected'
    ) o on true
    where s.restaurant_id = p_restaurant_id and s.status = 'closed' and s.paid and s.closed_at >= today.day_start
  )
  select jsonb_build_object(
    'dayStart', today.day_start,
    'ordersToday', (
      select count(*) from public.orders o
      where o.restaurant_id = p_restaurant_id and o.placed_at >= today.day_start and o.status <> 'rejected'
    ),
    'ordersYesterday', (
      select count(*) from public.orders o
      where o.restaurant_id = p_restaurant_id
        and o.placed_at >= today.day_start - interval '1 day' and o.placed_at < today.day_start
        and o.status <> 'rejected'
    ),
    'revenueToday', (select paid.revenue from paid),
    'avgTicketToday', (select case when paid.tabs = 0 then 0 else round(paid.revenue::numeric / paid.tabs)::bigint end from paid),
    'paidTabsToday', (
      select count(*) from public.table_sessions s
      where s.restaurant_id = p_restaurant_id and s.status = 'closed' and s.paid and s.closed_at >= today.day_start
    ),
    'unpaidTabsToday', (
      select count(*) from public.table_sessions s
      where s.restaurant_id = p_restaurant_id and s.status = 'closed' and not s.paid and s.closed_at >= today.day_start
    ),
    'openTabs', (
      select count(*) from public.table_sessions s where s.restaurant_id = p_restaurant_id and s.status = 'open'
    ),
    'closedTabs', coalesce((
      select jsonb_agg(jsonb_build_object(
        'id', c.id,
        'tableLabel', c.label,
        'openedAt', c.opened_at,
        'closedAt', c.closed_at,
        'rounds', c.rounds,
        'orderNos', c.order_nos,
        'total', c.total,
        'billNo', c.bill_no,
        'paid', c.paid,
        'items', c.items
      ) order by c.closed_at desc, c.id)
      from (
        select s.id, t.label, s.opened_at, s.closed_at, s.paid,
          agg.rounds, agg.order_nos, coalesce(b.total, agg.total) as total, b.bill_no,
          (
            select coalesce(string_agg(x.name || ' (' || x.qty || ')', ', ' order by x.qty desc, x.name) filter (where x.rn <= 3), '')
              || case when count(*) > 3 then ', +' || (count(*) - 3) || ' more' else '' end
            from (
              select i.name_snapshot_en as name, sum(i.qty) as qty,
                row_number() over (order by sum(i.qty) desc, i.name_snapshot_en) as rn
              from public.orders o3
              join public.order_items i on i.order_id = o3.id
              where o3.session_id = s.id and o3.status <> 'rejected'
              group by i.name_snapshot_en
            ) x
          ) as items
        from public.table_sessions s
        join public.tables t on t.id = s.table_id
        left join public.bills b on b.session_id = s.id
        cross join lateral (
          select count(*) as rounds,
            coalesce(jsonb_agg(o4.order_no order by o4.round_no), '[]'::jsonb) as order_nos,
            coalesce(sum(o4.total), 0) as total
          from public.orders o4 where o4.session_id = s.id and o4.status <> 'rejected'
        ) agg
        where s.restaurant_id = p_restaurant_id and s.status = 'closed' and s.closed_at >= today.day_start
        order by s.closed_at desc, s.id
        limit 10
      ) c
    ), '[]'::jsonb),
    'calls', public.get_active_help_calls(p_restaurant_id),
    'staff', coalesce((
      select jsonb_agg(jsonb_build_object(
        'id', st.id,
        'name', st.name,
        'role', st.role,
        'onShift', st.on_shift,
        'pushDevices', (select count(p.staff_id) from public.push_subscriptions p where p.staff_id = st.id),
        'lastPushAt', (select max(p.last_success_at) from public.push_subscriptions p where p.staff_id = st.id)
      ) order by (st.role = 'manager'), st.name, st.id)
      from public.staff st
      where st.restaurant_id = p_restaurant_id and st.active and st.role in ('waiter', 'manager')
    ), '[]'::jsonb)
  )
  from today
$$;
revoke execute on function public.get_today_overview(uuid) from public, anon;
grant execute on function public.get_today_overview(uuid) to authenticated;
