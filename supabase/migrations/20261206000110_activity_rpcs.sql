-- Part 9: admin reads (Activity feed, Record history, Usage, People) and the Part 8 app_use_summary extension.

-- 1. Part 8 extension point: keep every existing key and add sign-ins, guest funnel, prints, errors, last activity.
create or replace function public.app_use_summary(p_restaurant_id uuid, p_from date, p_to date) returns jsonb
language sql stable security definer set search_path = '' as $$
  with bounds as (
    select p_from::timestamp at time zone 'Asia/Dhaka' as t0, (p_to + 1)::timestamp at time zone 'Asia/Dhaka' as t1
  ),
  calls as (
    select c.created_at, c.claimed_at
    from public.help_calls c cross join bounds
    where c.restaurant_id = p_restaurant_id and c.created_at >= bounds.t0 and c.created_at < bounds.t1
  ),
  ev as (
    select u.kind, u.name, u.visit_id, u.actor, u.props
    from public.usage_events u cross join bounds
    where u.restaurant_id = p_restaurant_id and u.at >= bounds.t0 and u.at < bounds.t1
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
        union
        select (a.at at time zone 'Asia/Dhaka')::date
        from public.activity_log a cross join bounds
        where a.restaurant_id = p_restaurant_id and a.actor = 'staff' and a.at >= bounds.t0 and a.at < bounds.t1
      ) d),
    'helpCalls', (select count(*) from calls),
    'avgReceiveSeconds', (
      select round(avg(extract(epoch from (c.claimed_at - c.created_at))))::int from calls c where c.claimed_at is not null),
    'aiImports', (
      select count(*) from public.menu_imports m cross join bounds
      where m.restaurant_id = p_restaurant_id and m.created_at >= bounds.t0 and m.created_at < bounds.t1
        and (m.status <> 'failed' or m.input_tokens is not null)),
    'activeStaff', (select count(*) from public.staff s where s.restaurant_id = p_restaurant_id and s.active),
    'lastOrderAt', (select max(o.placed_at) from public.orders o where o.restaurant_id = p_restaurant_id),
    'staffSignIns', (
      select count(*) from public.activity_log a cross join bounds
      where a.restaurant_id = p_restaurant_id and a.action = 'auth.login' and a.at >= bounds.t0 and a.at < bounds.t1),
    'guestVisits', (select count(distinct visit_id) from ev where actor = 'guest'),
    'guestOrders', (
      select count(*) from public.orders o cross join bounds
      where o.restaurant_id = p_restaurant_id and o.placed_by is null and o.placed_at >= bounds.t0 and o.placed_at < bounds.t1),
    'prints', (select count(*) from ev where kind = 'print'),
    'printFailures', (select count(*) from ev where kind = 'print' and props->>'ok' = 'false'),
    'errors', (select count(*) from ev where kind = 'error'),
    'lastActivityAt', greatest(
      (select max(o.placed_at) from public.orders o where o.restaurant_id = p_restaurant_id),
      (select max(a.at) from public.activity_log a where a.restaurant_id = p_restaurant_id))
  )
$$;

-- 2. Admin activity feed (global when p_restaurant_id is null, or scoped to one restaurant) --------------------
create function public.admin_activity_feed(
  p_restaurant_id uuid default null,
  p_staff_id uuid default null,
  p_action text default null,
  p_from timestamptz default null,
  p_to timestamptz default null,
  p_search text default null,
  p_page int default 1,
  p_page_size int default 50
) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare
  v_page int := greatest(coalesce(p_page, 1), 1);
  v_size int := least(greatest(coalesce(p_page_size, 50), 1), 200);
  v_pattern text;
begin
  if nullif(btrim(coalesce(p_search, '')), '') is not null then
    v_pattern := '%' || replace(replace(replace(btrim(p_search), '\', '\\'), '%', '\%'), '_', '\_') || '%';
  end if;

  return (
    with matched as (
      select a.*, r.name as restaurant_name
      from public.activity_log a
      left join public.restaurants r on r.id = a.restaurant_id
      where (p_restaurant_id is null or a.restaurant_id = p_restaurant_id)
        and (p_staff_id is null or a.staff_id = p_staff_id)
        and (p_action is null or a.action = p_action or a.action like p_action || '.%')
        and (p_from is null or a.at >= p_from)
        and (p_to is null or a.at < p_to)
        and (v_pattern is null
             or coalesce(a.staff_name, '') ilike v_pattern
             or coalesce(a.target_label, '') ilike v_pattern
             or coalesce(r.name, '') ilike v_pattern
             or a.action ilike v_pattern)
    ),
    paged as (
      select m.*, row_number() over (order by m.at desc, m.id desc) as ord
      from matched m
    )
    select jsonb_build_object(
      'total', (select count(*) from matched),
      'page', v_page,
      'pageSize', v_size,
      'rows', coalesce((
        select jsonb_agg(jsonb_build_object(
          'id', p.id, 'at', p.at, 'restaurantId', p.restaurant_id, 'restaurantName', p.restaurant_name,
          'actor', p.actor, 'staffId', p.staff_id, 'staffName', p.staff_name, 'staffRole', p.staff_role,
          'action', p.action, 'targetType', p.target_type, 'targetId', p.target_id, 'targetLabel', p.target_label,
          'details', p.details, 'device', p.device
        ) order by p.ord)
        from paged p
        where p.ord > (v_page - 1) * v_size and p.ord <= v_page * v_size
      ), '[]'::jsonb)
    )
  );
end
$$;

-- 3. Record history: full chronological trail for an order, bill, dish, staff member, or session --------------
create function public.admin_record_history(
  p_restaurant_id uuid, p_target_type text, p_target_id uuid
) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare
  v_session_id uuid;
  v_label text;
begin
  if p_target_type = 'order' then
    select o.session_id, 'Order #' || o.order_no || ' · ' || coalesce(public.activity_tab_label(o.session_id), 'Tab')
    into v_session_id, v_label
    from public.orders o where o.id = p_target_id and o.restaurant_id = p_restaurant_id;
  elsif p_target_type = 'bill' then
    select b.session_id, 'Bill #' || b.bill_no || ' · ' || coalesce(public.activity_tab_label(b.session_id), 'Tab')
    into v_session_id, v_label
    from public.bills b where b.id = p_target_id and b.restaurant_id = p_restaurant_id;
  elsif p_target_type = 'dish' then
    select m.name_en into v_label from public.menu_items m where m.id = p_target_id and m.restaurant_id = p_restaurant_id;
  elsif p_target_type = 'staff' then
    select s.name || ' (' || s.role || ')' into v_label from public.staff s where s.id = p_target_id and s.restaurant_id = p_restaurant_id;
  end if;

  if v_label is null then
    select a.target_label into v_label
    from public.activity_log a
    where a.restaurant_id = p_restaurant_id and a.target_id = p_target_id
    order by a.at desc limit 1;
  end if;

  return jsonb_build_object(
    'targetType', p_target_type,
    'targetId', p_target_id,
    'targetLabel', v_label,
    'entries', coalesce((
      select jsonb_agg(jsonb_build_object(
        'id', a.id, 'at', a.at, 'actor', a.actor, 'staffId', a.staff_id, 'staffName', a.staff_name,
        'staffRole', a.staff_role, 'action', a.action, 'targetType', a.target_type, 'targetId', a.target_id,
        'targetLabel', a.target_label, 'details', a.details, 'device', a.device
      ) order by a.at asc, a.id asc)
      from public.activity_log a
      where a.restaurant_id = p_restaurant_id
        and (
          a.target_id = p_target_id
          or (v_session_id is not null and (
                a.target_id = v_session_id
                or a.details->>'sessionId' = v_session_id::text
              ))
        )
    ), '[]'::jsonb)
  );
end
$$;

-- 4. Usage summary for one restaurant -------------------------------------------------------------------------
create function public.admin_restaurant_usage(
  p_restaurant_id uuid, p_from date, p_to date
) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare
  v_t0 timestamptz;
  v_t1 timestamptz;
begin
  if p_from is null or p_to is null or p_to < p_from or p_to - p_from > 365 then
    raise exception 'invalid_range' using errcode = '22023';
  end if;
  if not exists (select 1 from public.restaurants r where r.id = p_restaurant_id) then
    return null;
  end if;
  v_t0 := p_from::timestamp at time zone 'Asia/Dhaka';
  v_t1 := (p_to + 1)::timestamp at time zone 'Asia/Dhaka';

  return (
    with ev as (
      select * from public.usage_events u
      where u.restaurant_id = p_restaurant_id and u.at >= v_t0 and u.at < v_t1
    )
    select jsonb_build_object(
      'restaurantId', r.id,
      'name', r.name,
      'from', p_from,
      'to', p_to,
      'topScreens', coalesce((
        select jsonb_agg(jsonb_build_object('name', x.name, 'path', x.path, 'visits', x.cnt) order by x.cnt desc, x.name)
        from (select name, min(path) as path, count(*)::int as cnt from ev where kind = 'page_view' group by name order by cnt desc limit 20) x
      ), '[]'::jsonb),
      'topTaps', coalesce((
        select jsonb_agg(jsonb_build_object('name', x.name, 'taps', x.cnt) order by x.cnt desc, x.name)
        from (select name, count(*)::int as cnt from ev where kind = 'tap' group by name order by cnt desc limit 20) x
      ), '[]'::jsonb),
      'funnel', jsonb_build_object(
        'scans', (select count(distinct visit_id) from ev where actor = 'guest'),
        'menuViews', (select count(distinct visit_id) from ev where actor = 'guest' and kind = 'page_view'),
        'cartAdds', (select count(distinct visit_id) from ev where actor = 'guest' and kind = 'tap' and name in ('guest.add_to_cart', 'Add to cart')),
        'orders', (select count(*) from public.orders o where o.restaurant_id = p_restaurant_id and o.placed_by is null and o.placed_at >= v_t0 and o.placed_at < v_t1)
      ),
      'prints', jsonb_build_object(
        'total', (select count(*) from ev where kind = 'print'),
        'failed', (select count(*) from ev where kind = 'print' and props->>'ok' = 'false'),
        'bluetooth', (select count(*) from ev where kind = 'print' and props->>'mode' = 'bluetooth'),
        'browser', (select count(*) from ev where kind = 'print' and coalesce(props->>'mode', 'browser') = 'browser')
      ),
      'errors', (select count(*) from ev where kind = 'error'),
      'slowScreens', (select count(*) from ev where kind = 'slow'),
      'daily', coalesce((
        select jsonb_agg(jsonb_build_object(
          'day', d.day,
          'pageViews', coalesce(x.pv, 0),
          'taps', coalesce(x.taps, 0),
          'prints', coalesce(x.prints, 0),
          'errors', coalesce(x.errors, 0)
        ) order by d.day)
        from (select p_from + g as day from generate_series(0, p_to - p_from) g) d
        left join (
          select (at at time zone 'Asia/Dhaka')::date as day,
            count(*) filter (where kind = 'page_view')::int as pv,
            count(*) filter (where kind = 'tap')::int as taps,
            count(*) filter (where kind = 'print')::int as prints,
            count(*) filter (where kind = 'error')::int as errors
          from ev group by 1
        ) x on x.day = d.day
      ), '[]'::jsonb)
    )
    from public.restaurants r where r.id = p_restaurant_id
  );
end
$$;

-- 5. People overview and individual person detail ------------------------------------------------------------
create function public.admin_restaurant_people(p_restaurant_id uuid) returns jsonb
language sql stable security definer set search_path = '' as $$
  select case
    when not exists (select 1 from public.restaurants r where r.id = p_restaurant_id) then null
    else coalesce((
      select jsonb_agg(jsonb_build_object(
        'staffId', s.id,
        'name', s.name,
        'role', s.role,
        'active', s.active,
        'isOwner', s.is_owner,
        'actions', (select count(*)::int from public.activity_log a where a.restaurant_id = p_restaurant_id and a.staff_id = s.id),
        'pageViews', (select count(*)::int from public.usage_events u where u.restaurant_id = p_restaurant_id and u.staff_id = s.id and u.kind = 'page_view'),
        'signIns', (select count(*)::int from public.activity_log a where a.restaurant_id = p_restaurant_id and a.staff_id = s.id and a.action = 'auth.login'),
        'firstSeenAt', least(
          (select min(a.at) from public.activity_log a where a.restaurant_id = p_restaurant_id and a.staff_id = s.id),
          (select min(u.at) from public.usage_events u where u.restaurant_id = p_restaurant_id and u.staff_id = s.id)
        ),
        'lastSeenAt', greatest(
          (select max(a.at) from public.activity_log a where a.restaurant_id = p_restaurant_id and a.staff_id = s.id),
          (select max(u.at) from public.usage_events u where u.restaurant_id = p_restaurant_id and u.staff_id = s.id)
        ),
        'devices', coalesce((
          select jsonb_agg(distinct d.device order by d.device)
          from (
            select a.device from public.activity_log a where a.restaurant_id = p_restaurant_id and a.staff_id = s.id and a.device is not null
            union
            select u.device from public.usage_events u where u.restaurant_id = p_restaurant_id and u.staff_id = s.id and u.device is not null
          ) d
        ), '[]'::jsonb)
      ) order by s.active desc, lower(s.name))
      from public.staff s where s.restaurant_id = p_restaurant_id
    ), '[]'::jsonb)
  end
$$;

create function public.admin_person_activity(p_restaurant_id uuid, p_staff_id uuid) returns jsonb
language sql stable security definer set search_path = '' as $$
  select jsonb_build_object(
    'staffId', s.id,
    'restaurantId', r.id,
    'restaurantName', r.name,
    'name', s.name,
    'role', s.role,
    'active', s.active,
    'firstSeenAt', least(
      (select min(a.at) from public.activity_log a where a.restaurant_id = p_restaurant_id and a.staff_id = s.id),
      (select min(u.at) from public.usage_events u where u.restaurant_id = p_restaurant_id and u.staff_id = s.id)
    ),
    'lastSeenAt', greatest(
      (select max(a.at) from public.activity_log a where a.restaurant_id = p_restaurant_id and a.staff_id = s.id),
      (select max(u.at) from public.usage_events u where u.restaurant_id = p_restaurant_id and u.staff_id = s.id)
    ),
    'daysActive', (
      select count(*) from (
        select (a.at at time zone 'Asia/Dhaka')::date from public.activity_log a where a.restaurant_id = p_restaurant_id and a.staff_id = s.id
        union
        select (u.at at time zone 'Asia/Dhaka')::date from public.usage_events u where u.restaurant_id = p_restaurant_id and u.staff_id = s.id
      ) d
    ),
    'signIns', (select count(*)::int from public.activity_log a where a.restaurant_id = p_restaurant_id and a.staff_id = s.id and a.action = 'auth.login'),
    'actions', (select count(*)::int from public.activity_log a where a.restaurant_id = p_restaurant_id and a.staff_id = s.id),
    'devices', coalesce((
      select jsonb_agg(distinct d.device order by d.device)
      from (
        select a.device from public.activity_log a where a.restaurant_id = p_restaurant_id and a.staff_id = s.id and a.device is not null
        union
        select u.device from public.usage_events u where u.restaurant_id = p_restaurant_id and u.staff_id = s.id and u.device is not null
      ) d
    ), '[]'::jsonb),
    'topScreens', coalesce((
      select jsonb_agg(jsonb_build_object('name', x.name, 'path', x.path, 'visits', x.cnt) order by x.cnt desc, x.name)
      from (select name, min(path) as path, count(*)::int as cnt from public.usage_events u where u.restaurant_id = p_restaurant_id and u.staff_id = s.id and u.kind = 'page_view' group by name order by cnt desc limit 10) x
    ), '[]'::jsonb),
    'topTaps', coalesce((
      select jsonb_agg(jsonb_build_object('name', x.name, 'taps', x.cnt) order by x.cnt desc, x.name)
      from (select name, count(*)::int as cnt from public.usage_events u where u.restaurant_id = p_restaurant_id and u.staff_id = s.id and u.kind = 'tap' group by name order by cnt desc limit 10) x
    ), '[]'::jsonb),
    'recentActions', coalesce((
      select jsonb_agg(jsonb_build_object(
        'id', a.id, 'at', a.at, 'restaurantId', a.restaurant_id, 'restaurantName', r.name,
        'actor', a.actor, 'staffId', a.staff_id, 'staffName', a.staff_name, 'staffRole', a.staff_role,
        'action', a.action, 'targetType', a.target_type, 'targetId', a.target_id, 'targetLabel', a.target_label,
        'details', a.details, 'device', a.device
      ) order by a.at desc, a.id desc)
      from (select * from public.activity_log a where a.restaurant_id = p_restaurant_id and a.staff_id = s.id order by a.at desc, a.id desc limit 50) a
    ), '[]'::jsonb)
  )
  from public.staff s
  join public.restaurants r on r.id = s.restaurant_id
  where s.id = p_staff_id and s.restaurant_id = p_restaurant_id
$$;

revoke execute on function
  public.admin_activity_feed(uuid, uuid, text, timestamptz, timestamptz, text, int, int),
  public.admin_record_history(uuid, text, uuid),
  public.admin_restaurant_usage(uuid, date, date),
  public.admin_restaurant_people(uuid),
  public.admin_person_activity(uuid, uuid)
from public, anon, authenticated;
grant execute on function
  public.admin_activity_feed(uuid, uuid, text, timestamptz, timestamptz, text, int, int),
  public.admin_record_history(uuid, text, uuid),
  public.admin_restaurant_usage(uuid, date, date),
  public.admin_restaurant_people(uuid),
  public.admin_person_activity(uuid, uuid)
to service_role;
