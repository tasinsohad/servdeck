-- Servdeck Plan 4: Web Push subscriptions, who gets which push, and the manager's "today" overview.

-- Any active staff member: store this browser's push subscription for themselves. A known endpoint moves to
-- the caller (another account signed in on a shared phone and enabled push).
create function public.save_push_subscription(p_endpoint text, p_p256dh text, p_auth text)
returns void
language plpgsql security definer set search_path = '' as $$
declare
  v_restaurant_id uuid;
  v_staff_id uuid;
begin
  if p_endpoint is null or p_endpoint !~ '^https://' or char_length(p_endpoint) > 1000
     or coalesce(char_length(p_p256dh), 0) not between 1 and 200
     or coalesce(char_length(p_auth), 0) not between 1 and 100 then
    raise exception 'invalid_subscription' using errcode = '22023';
  end if;
  select s.restaurant_id into v_restaurant_id from public.staff s where s.user_id = auth.uid();
  if v_restaurant_id is null then
    raise exception 'not_allowed' using errcode = '42501';
  end if;
  v_staff_id := public.acting_staff_id(v_restaurant_id, array['manager', 'kitchen', 'waiter']::public.staff_role[]);
  insert into public.push_subscriptions (restaurant_id, staff_id, endpoint, p256dh, auth)
  values (v_restaurant_id, v_staff_id, p_endpoint, p_p256dh, p_auth)
  on conflict (endpoint) do update
    set restaurant_id = excluded.restaurant_id,
        staff_id = excluded.staff_id,
        p256dh = excluded.p256dh,
        auth = excluded.auth,
        created_at = now(),
        last_success_at = null;
end
$$;

-- Any active staff member: forget this browser's subscription (their own row only).
create function public.delete_push_subscription(p_endpoint text)
returns void
language plpgsql security definer set search_path = '' as $$
declare
  v_restaurant_id uuid;
  v_staff_id uuid;
begin
  select s.restaurant_id into v_restaurant_id from public.staff s where s.user_id = auth.uid();
  if v_restaurant_id is null then
    raise exception 'not_allowed' using errcode = '42501';
  end if;
  v_staff_id := public.acting_staff_id(v_restaurant_id, array['manager', 'kitchen', 'waiter']::public.staff_role[]);
  delete from public.push_subscriptions where endpoint = p_endpoint and staff_id = v_staff_id;
end
$$;

revoke execute on function
  public.save_push_subscription(text, text, text),
  public.delete_push_subscription(text)
from public, anon;
grant execute on function
  public.save_push_subscription(text, text, text),
  public.delete_push_subscription(text)
to authenticated;

-- Server only: the subscriptions a push goes to.
--   floor   — help calls and escalations: active waiters on shift, or every active manager if none is on shift.
--   waiters — order ready, new table to confirm: active waiters on shift.
-- Kitchen staff, inactive accounts and suspended restaurants never get pushes.
create function public.push_recipients(p_restaurant_id uuid, p_audience text)
returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare
  v_result jsonb;
begin
  if p_audience is null or p_audience not in ('floor', 'waiters') then
    raise exception 'invalid_audience' using errcode = '22023';
  end if;
  with waiters as (
    select s.id from public.staff s
    where s.restaurant_id = p_restaurant_id and s.active and s.role = 'waiter' and s.on_shift
  ), chosen as (
    select w.id from waiters w
    union all
    select s.id from public.staff s
    where p_audience = 'floor' and not exists (select 1 from waiters)
      and s.restaurant_id = p_restaurant_id and s.active and s.role = 'manager'
  )
  select coalesce(jsonb_agg(jsonb_build_object(
    'id', p.id, 'endpoint', p.endpoint, 'p256dh', p.p256dh, 'auth', p.auth
  ) order by p.created_at, p.id), '[]'::jsonb)
  into v_result
  from public.push_subscriptions p
  join chosen c on c.id = p.staff_id
  where p.restaurant_id = p_restaurant_id
    and exists (select 1 from public.restaurants r where r.id = p_restaurant_id and r.status = 'active');
  return v_result;
end
$$;

-- Server only: what an "order ready" / "new table" push says.
create function public.order_push_context(p_order_id uuid)
returns jsonb
language sql stable security definer set search_path = '' as $$
  select jsonb_build_object(
    'orderId', o.id, 'restaurantId', o.restaurant_id, 'roundNo', o.round_no, 'status', o.status, 'tableLabel', t.label
  )
  from public.orders o
  join public.table_sessions s on s.id = o.session_id
  join public.tables t on t.id = s.table_id
  where o.id = p_order_id
$$;

revoke execute on function
  public.push_recipients(uuid, text),
  public.order_push_context(uuid)
from public, anon, authenticated;
grant execute on function
  public.push_recipients(uuid, text),
  public.order_push_context(uuid)
to service_role;

-- Manager overview for "today" (since midnight Asia/Dhaka). Security invoker: RLS decides what is counted.
--   ordersToday   non-rejected orders placed today
--   revenueToday  non-rejected order totals of tabs closed as paid today (poisha)
create function public.get_today_overview(p_restaurant_id uuid)
returns jsonb
language sql stable security invoker set search_path = '' as $$
  with today as (
    select date_trunc('day', now() at time zone 'Asia/Dhaka') at time zone 'Asia/Dhaka' as day_start
  )
  select jsonb_build_object(
    'dayStart', today.day_start,
    'ordersToday', (
      select count(*) from public.orders o
      where o.restaurant_id = p_restaurant_id and o.placed_at >= today.day_start and o.status <> 'rejected'
    ),
    'revenueToday', (
      select coalesce(sum(o.total), 0)
      from public.table_sessions s
      join public.orders o on o.session_id = s.id
      where s.restaurant_id = p_restaurant_id and s.status = 'closed' and s.paid
        and s.closed_at >= today.day_start and o.status <> 'rejected'
    ),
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
