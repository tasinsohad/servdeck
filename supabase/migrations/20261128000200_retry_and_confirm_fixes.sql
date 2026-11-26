-- Plan 3 final review: a retried request gets its order back before any other check, and confirming a
-- tab releases every order waiting on it.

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
begin
  if p_request_id is null then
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
    return jsonb_build_object('orderId', v_existing_id, 'status', v_existing_status, 'duplicate', true);
  end if;

  -- Only a new order has to be well formed and wait for an unpaused restaurant.
  if p_lines is null or jsonb_typeof(p_lines) <> 'array' or jsonb_array_length(p_lines) not between 1 and 50 then
    raise exception 'invalid_lines' using errcode = '22023';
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

create or replace function public.confirm_order(p_order_id uuid)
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
  -- The tab is trusted now: every order of it that was waiting goes to the kitchen.
  update public.orders set status = 'placed' where session_id = v_session_id and status = 'pending_confirm';
  update public.table_sessions set confirmed_at = coalesce(confirmed_at, now()) where id = v_session_id;
end
$$;
revoke execute on function public.confirm_order(uuid) from public, anon;
grant execute on function public.confirm_order(uuid) to authenticated;
