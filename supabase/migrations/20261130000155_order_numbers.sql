-- Every order gets a number, unique within its restaurant and never reused: #1, #2, #3 ...
-- The counter row is taken inside place_order (a definer function), so only that function ever touches it.
create table public.order_counters (
  restaurant_id uuid primary key references public.restaurants(id) on delete cascade,
  last_no bigint not null default 0 check (last_no >= 0)
);
alter table public.order_counters enable row level security;
revoke all on public.order_counters from public, anon, authenticated, service_role;

alter table public.orders add column order_no bigint;

update public.orders o
set order_no = n.rn
from (
  select id, row_number() over (partition by restaurant_id order by placed_at, id) as rn from public.orders
) n
where n.id = o.id;

insert into public.order_counters (restaurant_id, last_no)
select restaurant_id, max(order_no) from public.orders group by restaurant_id;

alter table public.orders alter column order_no set not null;
alter table public.orders add constraint orders_order_no_positive check (order_no > 0);
alter table public.orders add constraint orders_restaurant_order_no_key unique (restaurant_id, order_no);

-- place_order: same as 20261129000110, plus the order number.
create or replace function public.place_order(p_code text, p_request_id uuid, p_lines jsonb)
returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_table_id uuid;
  v_restaurant_id uuid;
  v_paused boolean;
  v_confirm_first boolean;
  v_existing_id uuid;
  v_existing_status public.order_status;
  v_existing_table_id uuid;
  v_session_id uuid;
  v_confirmed_at timestamptz;
  v_recent int;
  v_last_placed timestamptz;
  v_round int;
  v_status public.order_status;
  v_order_id uuid;
  v_line jsonb;
  v_item_id uuid;
  v_sort int := 0;
  v_order_no bigint;
begin
  if p_request_id is null then
    raise exception 'invalid_lines' using errcode = '22023';
  end if;

  -- Lock the table: one table's orders and help calls are taken one at a time.
  select t.id, t.restaurant_id, r.ordering_paused, r.confirm_first_order
    into v_table_id, v_restaurant_id, v_paused, v_confirm_first
  from public.tables t
  join public.restaurants r on r.id = t.restaurant_id
  where t.qr_code = p_code and t.active and r.status = 'active'
  for update of t;
  if v_table_id is null then
    raise exception 'table_inactive' using errcode = 'P0001';
  end if;

  -- Idempotency first, before the lines are inspected or the pause is checked: a retry of an order that
  -- went through gets that order back whatever has changed since.
  select o.id, o.status, s.table_id into v_existing_id, v_existing_status, v_existing_table_id
  from public.orders o
  join public.table_sessions s on s.id = o.session_id
  where o.request_id = p_request_id;
  if v_existing_id is not null then
    if v_existing_table_id <> v_table_id then
      raise exception 'request_conflict' using errcode = 'P0001';
    end if;
    return jsonb_build_object('orderId', v_existing_id, 'orderNo', (select o.order_no from public.orders o where o.id = v_existing_id),
      'status', v_existing_status, 'duplicate', true);
  end if;

  -- Only a new order has to be well formed and wait for an unpaused restaurant.
  if p_lines is null or jsonb_typeof(p_lines) <> 'array' or jsonb_array_length(p_lines) not between 1 and 50 then
    raise exception 'invalid_lines' using errcode = '22023';
  end if;

  if v_paused then
    raise exception 'ordering_paused' using errcode = 'P0001';
  end if;

  v_session_id := public.join_or_open_tab(v_table_id, v_restaurant_id);
  select s.confirmed_at into v_confirmed_at from public.table_sessions s where s.id = v_session_id;

  -- Rate limits per tab: 15 seconds between orders, 5 orders per 10 minutes.
  select count(*), max(o.placed_at) into v_recent, v_last_placed
  from public.orders o
  where o.session_id = v_session_id and o.placed_at > now() - interval '10 minutes';
  if v_last_placed is not null and v_last_placed > now() - interval '15 seconds' then
    raise exception 'too_soon' using errcode = 'P0001';
  end if;
  if v_recent >= 5 then
    raise exception 'rate_limited' using errcode = 'P0001';
  end if;

  select coalesce(max(o.round_no), 0) + 1 into v_round from public.orders o where o.session_id = v_session_id;

  if v_confirm_first and v_confirmed_at is null then
    v_status := 'pending_confirm';
  else
    v_status := 'placed';
    update public.table_sessions set confirmed_at = coalesce(confirmed_at, now()) where id = v_session_id;
  end if;

  -- The restaurant's next order number. Lock order: table -> tab -> counter -> order. A retry returned above
  -- and never gets here, so it takes no number.
  insert into public.order_counters (restaurant_id, last_no) values (v_restaurant_id, 1)
  on conflict (restaurant_id) do update set last_no = public.order_counters.last_no + 1
  returning last_no into v_order_no;

  insert into public.orders (restaurant_id, session_id, round_no, request_id, status, order_no)
  values (v_restaurant_id, v_session_id, v_round, p_request_id, v_status, v_order_no)
  returning id into v_order_id;

  for v_line in select value from jsonb_array_elements(p_lines) loop
    v_item_id := (v_line ->> 'itemId')::uuid;
    -- The dish is this restaurant's and still available (sold out since the app read the menu?).
    perform 1 from public.menu_items i
    where i.id = v_item_id and i.restaurant_id = v_restaurant_id and i.available
    for share;
    if not found then
      raise exception 'item_unavailable' using errcode = 'P0001', detail = v_item_id::text;
    end if;
    -- Every chosen option belongs to this dish.
    if exists (
      select 1
      from jsonb_array_elements(coalesce(v_line -> 'options', '[]'::jsonb)) as chosen
      where not exists (
        select 1 from public.options o
        join public.option_groups g on g.id = o.group_id
        where o.id = (chosen ->> 'id')::uuid and g.item_id = v_item_id
      )
    ) then
      raise exception 'item_unavailable' using errcode = 'P0001', detail = v_item_id::text;
    end if;

    insert into public.order_items (
      restaurant_id, order_id, item_id, name_snapshot_en, name_snapshot_bn,
      unit_price_snapshot, qty, note, options_snapshot, sort
    ) values (
      v_restaurant_id, v_order_id, v_item_id, v_line ->> 'nameEn', coalesce(v_line ->> 'nameBn', ''),
      (v_line ->> 'unitPrice')::bigint, (v_line ->> 'qty')::int, coalesce(v_line ->> 'note', ''),
      coalesce(v_line -> 'options', '[]'::jsonb), v_sort
    );
    v_sort := v_sort + 1;
  end loop;

  update public.orders
  set total = (select coalesce(sum(i.line_total), 0) from public.order_items i where i.order_id = v_order_id)
  where id = v_order_id;

  return jsonb_build_object('orderId', v_order_id, 'orderNo', v_order_no, 'status', v_status, 'duplicate', false);
end
$$;
revoke execute on function public.place_order(text, uuid, jsonb) from public, anon, authenticated;
grant execute on function public.place_order(text, uuid, jsonb) to service_role;

-- order_json: plus orderNo (get_tab_by_qr, get_open_tabs and the kitchen read through it).
-- One order as JSON. Security invoker: staff get it through RLS; get_tab_by_qr (definer) as owner.
create or replace function public.order_json(p_order_id uuid)
returns jsonb
language sql stable security invoker set search_path = '' as $$
  select jsonb_build_object(
    'id', o.id,
    'orderNo', o.order_no,
    'roundNo', o.round_no,
    'status', o.status,
    'total', o.total,
    'placedAt', o.placed_at,
    'acceptedAt', o.accepted_at,
    'etaMinutes', o.eta_minutes,
    'readyAt', o.ready_at,
    'servedAt', o.served_at,
    'rejectReason', o.reject_reason,
    'items', coalesce((
      select jsonb_agg(jsonb_build_object(
        'nameEn', i.name_snapshot_en,
        'nameBn', i.name_snapshot_bn,
        'unitPrice', i.unit_price_snapshot,
        'qty', i.qty,
        'lineTotal', i.line_total,
        'note', i.note,
        'options', i.options_snapshot
      ) order by i.sort, i.id)
      from public.order_items i where i.order_id = o.id
    ), '[]'::jsonb)
  )
  from public.orders o
  where o.id = p_order_id
$$;
revoke execute on function public.order_json(uuid) from public, anon;
grant execute on function public.order_json(uuid) to authenticated;

-- Push context: plus orderNo.

-- Server only: what an "order ready" / "new table" push says.
create or replace function public.order_push_context(p_order_id uuid)
returns jsonb
language sql stable security definer set search_path = '' as $$
  select jsonb_build_object(
    'orderId', o.id, 'restaurantId', o.restaurant_id, 'orderNo', o.order_no, 'roundNo', o.round_no, 'status', o.status, 'tableLabel', t.label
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


-- Admin restaurant detail: recent orders carry their number.
create or replace function public.admin_restaurant_detail(p_restaurant_id uuid)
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
        'id', x.id, 'orderNo', x.order_no, 'roundNo', x.round_no, 'status', x.status, 'total', x.total, 'placedAt', x.placed_at,
        'tableLabel', x.label) order by x.placed_at desc, x.id)
      from (
        select o.id, o.order_no, o.round_no, o.status, o.total, o.placed_at, t.label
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
