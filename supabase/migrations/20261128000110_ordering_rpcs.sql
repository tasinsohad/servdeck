-- Servdeck Plan 3: the only ways to write orders.
--   place_order()          server only (service role): the app priced the lines from the menu it just read.
--   staff RPCs             security definer, check role + restaurant + allowed transition.
--   get_tab_by_qr()        anon: one table's open tab.
--   get_open_tabs()        staff, security invoker: RLS decides what they see.

-- Internal: the caller's staff id at this restaurant, if their role is one of p_roles.
create function public.acting_staff_id(p_restaurant_id uuid, p_roles public.staff_role[])
returns uuid
language plpgsql stable security definer set search_path = '' as $$
declare
  v_staff_id uuid;
begin
  select s.id into v_staff_id
  from public.staff s
  where s.restaurant_id = p_restaurant_id and s.user_id = auth.uid() and s.active and s.role = any (p_roles);
  if v_staff_id is null then
    raise exception 'not_allowed' using errcode = '42501';
  end if;
  return v_staff_id;
end
$$;
revoke execute on function public.acting_staff_id(uuid, public.staff_role[]) from public, anon, authenticated;

-- Places one order for the table behind p_code. Only the server calls this (service role), with lines
-- it priced from the menu: unitPrice, names and option snapshots are trusted, everything else re-checked.
create function public.place_order(p_code text, p_request_id uuid, p_lines jsonb)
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
begin
  if p_request_id is null or p_lines is null or jsonb_typeof(p_lines) <> 'array'
     or jsonb_array_length(p_lines) not between 1 and 50 then
    raise exception 'invalid_lines' using errcode = '22023';
  end if;

  -- Lock the table: one table's orders are placed one at a time.
  select t.id, t.restaurant_id, r.ordering_paused, r.confirm_first_order
    into v_table_id, v_restaurant_id, v_paused, v_confirm_first
  from public.tables t
  join public.restaurants r on r.id = t.restaurant_id
  where t.qr_code = p_code and t.active and r.status = 'active'
  for update of t;
  if v_table_id is null then
    raise exception 'table_inactive' using errcode = 'P0001';
  end if;

  -- Idempotency first: a retry of an order that went through gets that order back.
  select o.id, o.status, s.table_id into v_existing_id, v_existing_status, v_existing_table_id
  from public.orders o
  join public.table_sessions s on s.id = o.session_id
  where o.request_id = p_request_id;
  if v_existing_id is not null then
    if v_existing_table_id <> v_table_id then
      raise exception 'request_conflict' using errcode = 'P0001';
    end if;
    return jsonb_build_object('orderId', v_existing_id, 'status', v_existing_status, 'duplicate', true);
  end if;

  if v_paused then
    raise exception 'ordering_paused' using errcode = 'P0001';
  end if;

  -- Join the table's open tab or open one. FOR UPDATE waits for a close_session() in progress and
  -- then skips the tab it closed.
  select s.id, s.confirmed_at into v_session_id, v_confirmed_at
  from public.table_sessions s
  where s.table_id = v_table_id and s.status = 'open'
  for update;
  if v_session_id is null then
    insert into public.table_sessions (restaurant_id, table_id)
    values (v_restaurant_id, v_table_id)
    returning id into v_session_id;
  end if;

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

  insert into public.orders (restaurant_id, session_id, round_no, request_id, status)
  values (v_restaurant_id, v_session_id, v_round, p_request_id, v_status)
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

  return jsonb_build_object('orderId', v_order_id, 'status', v_status, 'duplicate', false);
end
$$;
revoke execute on function public.place_order(text, uuid, jsonb) from public, anon, authenticated;
grant execute on function public.place_order(text, uuid, jsonb) to service_role;

-- One order as JSON. Security invoker: staff get it through RLS; get_tab_by_qr (definer) as owner.
create function public.order_json(p_order_id uuid)
returns jsonb
language sql stable security invoker set search_path = '' as $$
  select jsonb_build_object(
    'id', o.id,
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

-- A customer's view of the table behind p_code: its open tab (or null) and the server clock.
-- Null for an unknown or disabled code or a suspended restaurant. Whoever holds the code sees the tab.
create function public.get_tab_by_qr(p_code text)
returns jsonb
language sql stable security definer set search_path = '' as $$
  select jsonb_build_object(
    'now', now(),
    'tab', (
      select jsonb_build_object(
        'id', s.id,
        'openedAt', s.opened_at,
        'orders', coalesce((
          select jsonb_agg(public.order_json(o.id) order by o.round_no)
          from public.orders o where o.session_id = s.id
        ), '[]'::jsonb)
      )
      from public.table_sessions s
      where s.table_id = t.id and s.status = 'open'
    )
  )
  from public.tables t
  join public.restaurants r on r.id = t.restaurant_id
  where t.qr_code = p_code and t.active and r.status = 'active'
$$;
revoke execute on function public.get_tab_by_qr(text) from public;
grant execute on function public.get_tab_by_qr(text) to anon, authenticated;

-- Staff: every open tab of a restaurant with its orders. Security invoker, so RLS decides.
create function public.get_open_tabs(p_restaurant_id uuid)
returns jsonb
language sql stable security invoker set search_path = '' as $$
  select coalesce(jsonb_agg(jsonb_build_object(
    'id', s.id,
    'tableLabel', t.label,
    'openedAt', s.opened_at,
    'orders', coalesce((
      select jsonb_agg(public.order_json(o.id) order by o.round_no)
      from public.orders o where o.session_id = s.id
    ), '[]'::jsonb)
  ) order by s.opened_at, s.id), '[]'::jsonb)
  from public.table_sessions s
  join public.tables t on t.id = s.table_id
  where s.restaurant_id = p_restaurant_id and s.status = 'open'
$$;
revoke execute on function public.get_open_tabs(uuid) from public, anon;
grant execute on function public.get_open_tabs(uuid) to authenticated;

-- Kitchen / manager: placed → accepted, with an ETA (default: the restaurant's default wait).
create function public.accept_order(p_order_id uuid, p_eta_minutes int default null)
returns void
language plpgsql security definer set search_path = '' as $$
declare
  v_restaurant_id uuid;
  v_status public.order_status;
  v_eta int;
begin
  select o.restaurant_id, o.status into v_restaurant_id, v_status
  from public.orders o where o.id = p_order_id for update;
  if v_restaurant_id is null then
    raise exception 'order_not_found' using errcode = 'P0002';
  end if;
  perform public.acting_staff_id(v_restaurant_id, array['kitchen', 'manager']::public.staff_role[]);
  if v_status <> 'placed' then
    raise exception 'wrong_status' using errcode = 'P0001';
  end if;
  select coalesce(p_eta_minutes, r.default_wait_minutes) into v_eta
  from public.restaurants r where r.id = v_restaurant_id;
  if v_eta not between 1 and 180 then
    raise exception 'invalid_eta' using errcode = '22023';
  end if;
  update public.orders set status = 'accepted', accepted_at = now(), eta_minutes = v_eta where id = p_order_id;
end
$$;

-- Waiter / manager reject an order waiting for confirmation; kitchen / manager reject a placed one.
create function public.reject_order(p_order_id uuid, p_reason text)
returns void
language plpgsql security definer set search_path = '' as $$
declare
  v_restaurant_id uuid;
  v_status public.order_status;
  v_reason text := btrim(coalesce(p_reason, ''));
begin
  select o.restaurant_id, o.status into v_restaurant_id, v_status
  from public.orders o where o.id = p_order_id for update;
  if v_restaurant_id is null then
    raise exception 'order_not_found' using errcode = 'P0002';
  end if;
  if v_status = 'pending_confirm' then
    perform public.acting_staff_id(v_restaurant_id, array['waiter', 'manager']::public.staff_role[]);
  elsif v_status = 'placed' then
    perform public.acting_staff_id(v_restaurant_id, array['kitchen', 'manager']::public.staff_role[]);
  else
    perform public.acting_staff_id(v_restaurant_id, array['kitchen', 'waiter', 'manager']::public.staff_role[]);
    raise exception 'wrong_status' using errcode = 'P0001';
  end if;
  if char_length(v_reason) not between 1 and 140 then
    raise exception 'invalid_reason' using errcode = '22023';
  end if;
  update public.orders set status = 'rejected', rejected_at = now(), reject_reason = v_reason where id = p_order_id;
end
$$;

-- Kitchen / manager: accepted → ready.
create function public.mark_order_ready(p_order_id uuid)
returns void
language plpgsql security definer set search_path = '' as $$
declare
  v_restaurant_id uuid;
  v_status public.order_status;
begin
  select o.restaurant_id, o.status into v_restaurant_id, v_status
  from public.orders o where o.id = p_order_id for update;
  if v_restaurant_id is null then
    raise exception 'order_not_found' using errcode = 'P0002';
  end if;
  perform public.acting_staff_id(v_restaurant_id, array['kitchen', 'manager']::public.staff_role[]);
  if v_status <> 'accepted' then
    raise exception 'wrong_status' using errcode = 'P0001';
  end if;
  update public.orders set status = 'ready', ready_at = now() where id = p_order_id;
end
$$;

-- Kitchen / waiter / manager: ready → served.
create function public.mark_order_served(p_order_id uuid)
returns void
language plpgsql security definer set search_path = '' as $$
declare
  v_restaurant_id uuid;
  v_status public.order_status;
begin
  select o.restaurant_id, o.status into v_restaurant_id, v_status
  from public.orders o where o.id = p_order_id for update;
  if v_restaurant_id is null then
    raise exception 'order_not_found' using errcode = 'P0002';
  end if;
  perform public.acting_staff_id(v_restaurant_id, array['kitchen', 'waiter', 'manager']::public.staff_role[]);
  if v_status <> 'ready' then
    raise exception 'wrong_status' using errcode = 'P0001';
  end if;
  update public.orders set status = 'served', served_at = now() where id = p_order_id;
end
$$;

-- Waiter / manager: pending_confirm → placed; the tab is trusted from now on.
create function public.confirm_order(p_order_id uuid)
returns void
language plpgsql security definer set search_path = '' as $$
declare
  v_restaurant_id uuid;
  v_session_id uuid;
  v_status public.order_status;
begin
  select o.restaurant_id, o.session_id, o.status into v_restaurant_id, v_session_id, v_status
  from public.orders o where o.id = p_order_id for update;
  if v_restaurant_id is null then
    raise exception 'order_not_found' using errcode = 'P0002';
  end if;
  perform public.acting_staff_id(v_restaurant_id, array['waiter', 'manager']::public.staff_role[]);
  if v_status <> 'pending_confirm' then
    raise exception 'wrong_status' using errcode = 'P0001';
  end if;
  update public.orders set status = 'placed' where id = p_order_id;
  update public.table_sessions set confirmed_at = coalesce(confirmed_at, now()) where id = v_session_id;
end
$$;

-- Waiter / manager: mark the tab paid and close it. The next order at the table opens a new tab.
create function public.close_session(p_session_id uuid)
returns void
language plpgsql security definer set search_path = '' as $$
declare
  v_restaurant_id uuid;
  v_status public.session_status;
  v_staff_id uuid;
begin
  select s.restaurant_id, s.status into v_restaurant_id, v_status
  from public.table_sessions s where s.id = p_session_id for update;
  if v_restaurant_id is null then
    raise exception 'tab_not_found' using errcode = 'P0002';
  end if;
  v_staff_id := public.acting_staff_id(v_restaurant_id, array['waiter', 'manager']::public.staff_role[]);
  if v_status <> 'open' then
    raise exception 'tab_not_open' using errcode = 'P0001';
  end if;
  if exists (
    select 1 from public.orders o
    where o.session_id = p_session_id and o.status in ('pending_confirm', 'placed', 'accepted', 'ready')
  ) then
    raise exception 'tab_has_active_orders' using errcode = 'P0001';
  end if;
  update public.table_sessions
  set status = 'closed', paid = true, closed_at = now(), closed_by = v_staff_id
  where id = p_session_id;
end
$$;

-- Kitchen / manager: sold out today, or back in stock. (Managers can also use the menu page.)
create function public.set_dish_available(p_item_id uuid, p_available boolean)
returns void
language plpgsql security definer set search_path = '' as $$
declare
  v_restaurant_id uuid;
begin
  if p_available is null then
    raise exception 'invalid_availability' using errcode = '22023';
  end if;
  select i.restaurant_id into v_restaurant_id from public.menu_items i where i.id = p_item_id;
  if v_restaurant_id is null then
    raise exception 'item_not_found' using errcode = 'P0002';
  end if;
  perform public.acting_staff_id(v_restaurant_id, array['kitchen', 'manager']::public.staff_role[]);
  update public.menu_items set available = p_available where id = p_item_id;
end
$$;

revoke execute on function
  public.accept_order(uuid, int),
  public.reject_order(uuid, text),
  public.mark_order_ready(uuid),
  public.mark_order_served(uuid),
  public.confirm_order(uuid),
  public.close_session(uuid),
  public.set_dish_available(uuid, boolean)
from public, anon;
grant execute on function
  public.accept_order(uuid, int),
  public.reject_order(uuid, text),
  public.mark_order_ready(uuid),
  public.mark_order_served(uuid),
  public.confirm_order(uuid),
  public.close_session(uuid),
  public.set_dish_available(uuid, boolean)
to authenticated;
