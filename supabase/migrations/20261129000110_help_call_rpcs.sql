-- Servdeck Plan 4: help calls and tabs without orders.
-- Lock order everywhere: table → tab → order / help call.

-- Internal: the open tab of a table, opened if there is none. The caller must already hold the table row
-- lock (SELECT … FOR UPDATE of the tables row). FOR UPDATE waits for a close_session() in progress and then
-- skips the tab it closed. A new tab is not confirmed: confirmed_at stays null until an order confirms it.
create function public.join_or_open_tab(p_table_id uuid, p_restaurant_id uuid)
returns uuid
language plpgsql security definer set search_path = '' as $$
declare
  v_session_id uuid;
begin
  select s.id into v_session_id
  from public.table_sessions s
  where s.table_id = p_table_id and s.status = 'open'
  for update;
  if v_session_id is null then
    insert into public.table_sessions (restaurant_id, table_id)
    values (p_restaurant_id, p_table_id)
    returning id into v_session_id;
  end if;
  return v_session_id;
end
$$;
revoke execute on function public.join_or_open_tab(uuid, uuid) from public, anon, authenticated, service_role;

-- Same as 20261128000200, with the tab logic moved into join_or_open_tab().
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
    return jsonb_build_object('orderId', v_existing_id, 'status', v_existing_status, 'duplicate', true);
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

-- Waiter / manager: pending_confirm → placed. Locks the tab before the order (table → tab → order), so two
-- staff confirming different rounds of one tab queue on the tab instead of deadlocking on each other's orders.
create or replace function public.confirm_order(p_order_id uuid)
returns void
language plpgsql security definer set search_path = '' as $$
declare
  v_restaurant_id uuid;
  v_session_id uuid;
  v_status public.order_status;
begin
  select o.session_id into v_session_id from public.orders o where o.id = p_order_id;
  if v_session_id is null then
    raise exception 'order_not_found' using errcode = 'P0002';
  end if;
  perform 1 from public.table_sessions s where s.id = v_session_id for update;
  select o.restaurant_id, o.status into v_restaurant_id, v_status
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

-- Waiter / manager: mark the tab paid and close it. A tab with nothing to pay (no orders, or every order
-- rejected) is closed with close_session_unpaid() instead, so it never counts as a ৳ 0 sale.
create or replace function public.close_session(p_session_id uuid)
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
  if not exists (select 1 from public.orders o where o.session_id = p_session_id and o.status <> 'rejected') then
    raise exception 'tab_nothing_to_pay' using errcode = 'P0001';
  end if;
  update public.table_sessions
  set status = 'closed', paid = true, closed_at = now(), closed_by = v_staff_id
  where id = p_session_id;
  update public.help_calls set status = 'cancelled', done_at = now()
  where session_id = p_session_id and status in ('open', 'claimed');
end
$$;
revoke execute on function public.close_session(uuid) from public, anon;
grant execute on function public.close_session(uuid) to authenticated;

-- Waiter / manager: close a tab that has nothing to pay (no orders, or every order rejected).
create function public.close_session_unpaid(p_session_id uuid)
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
  if exists (select 1 from public.orders o where o.session_id = p_session_id and o.status <> 'rejected') then
    raise exception 'tab_has_payable_orders' using errcode = 'P0001';
  end if;
  update public.table_sessions
  set status = 'closed', paid = false, closed_at = now(), closed_by = v_staff_id
  where id = p_session_id;
  update public.help_calls set status = 'cancelled', done_at = now()
  where session_id = p_session_id and status in ('open', 'claimed');
end
$$;
revoke execute on function public.close_session_unpaid(uuid) from public, anon;
grant execute on function public.close_session_unpaid(uuid) to authenticated;

-- A customer's help call at the table behind p_code. Only the server calls this (service role), from callHelp.
-- Works while ordering is paused; not for a disabled table or a suspended restaurant.
create function public.call_help(p_code text, p_type text)
returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_type public.help_call_type;
  v_table_id uuid;
  v_restaurant_id uuid;
  v_label text;
  v_session_id uuid;
  v_call public.help_calls%rowtype;
  v_duplicate boolean := false;
  v_recent int;
  v_last timestamptz;
begin
  if p_type is null or p_type not in ('waiter', 'bill', 'water') then
    raise exception 'invalid_type' using errcode = '22023';
  end if;
  v_type := p_type::public.help_call_type;

  -- Lock the table, as place_order does.
  select t.id, t.restaurant_id, t.label into v_table_id, v_restaurant_id, v_label
  from public.tables t
  join public.restaurants r on r.id = t.restaurant_id
  where t.qr_code = p_code and t.active and r.status = 'active'
  for update of t;
  if v_table_id is null then
    raise exception 'table_inactive' using errcode = 'P0001';
  end if;

  v_session_id := public.join_or_open_tab(v_table_id, v_restaurant_id);

  -- A repeated tap while the same kind of call is still open or claimed returns that call.
  select c.* into v_call from public.help_calls c
  where c.session_id = v_session_id and c.type = v_type and c.status in ('open', 'claimed');
  if found then
    v_duplicate := true;
  else
    -- Cooldown per tab: 20 seconds between calls, 6 calls per 10 minutes.
    select count(*), max(c.created_at) into v_recent, v_last
    from public.help_calls c
    where c.session_id = v_session_id and c.created_at > now() - interval '10 minutes';
    if v_last is not null and v_last > now() - interval '20 seconds' then
      raise exception 'help_too_soon' using errcode = 'P0001';
    end if;
    if v_recent >= 6 then
      raise exception 'help_rate_limited' using errcode = 'P0001';
    end if;
    insert into public.help_calls (restaurant_id, session_id, table_id, type)
    values (v_restaurant_id, v_session_id, v_table_id, v_type)
    returning * into v_call;
  end if;

  return jsonb_build_object(
    'call', jsonb_build_object(
      'id', v_call.id, 'type', v_call.type, 'status', v_call.status, 'createdAt', v_call.created_at,
      'claimedAt', v_call.claimed_at, 'doneAt', v_call.done_at
    ),
    'duplicate', v_duplicate,
    'restaurantId', v_restaurant_id,
    'tableLabel', v_label
  );
end
$$;
revoke execute on function public.call_help(text, text) from public, anon, authenticated;
grant execute on function public.call_help(text, text) to service_role;

-- Waiter / manager: "I'm on it". The first to tap wins.
create function public.claim_help_call(p_call_id uuid)
returns void
language plpgsql security definer set search_path = '' as $$
declare
  v_restaurant_id uuid;
  v_status public.help_call_status;
  v_staff_id uuid;
begin
  select c.restaurant_id, c.status into v_restaurant_id, v_status
  from public.help_calls c where c.id = p_call_id for update;
  if v_restaurant_id is null then
    raise exception 'call_not_found' using errcode = 'P0002';
  end if;
  v_staff_id := public.acting_staff_id(v_restaurant_id, array['waiter', 'manager']::public.staff_role[]);
  if v_status <> 'open' then
    raise exception 'call_not_open' using errcode = 'P0001';
  end if;
  update public.help_calls set status = 'claimed', claimed_by = v_staff_id, claimed_at = now() where id = p_call_id;
end
$$;

-- "Done": the waiter who claimed the call, or a manager (who may also finish a call nobody claimed).
create function public.complete_help_call(p_call_id uuid)
returns void
language plpgsql security definer set search_path = '' as $$
declare
  v_restaurant_id uuid;
  v_status public.help_call_status;
  v_claimed_by uuid;
  v_staff_id uuid;
  v_is_manager boolean;
begin
  select c.restaurant_id, c.status, c.claimed_by into v_restaurant_id, v_status, v_claimed_by
  from public.help_calls c where c.id = p_call_id for update;
  if v_restaurant_id is null then
    raise exception 'call_not_found' using errcode = 'P0002';
  end if;
  v_staff_id := public.acting_staff_id(v_restaurant_id, array['waiter', 'manager']::public.staff_role[]);
  select s.role = 'manager' into v_is_manager from public.staff s where s.id = v_staff_id;
  if v_status = 'claimed' then
    if v_claimed_by is distinct from v_staff_id and not v_is_manager then
      raise exception 'call_not_yours' using errcode = 'P0001';
    end if;
  elsif v_status = 'open' then
    if not v_is_manager then
      raise exception 'call_not_claimed' using errcode = 'P0001';
    end if;
  else
    raise exception 'call_finished' using errcode = 'P0001';
  end if;
  update public.help_calls set status = 'done', done_at = now() where id = p_call_id;
end
$$;

-- Any active staff member: their own on-shift switch (managers can still change anyone's from the table).
create function public.set_my_on_shift(p_on_shift boolean)
returns void
language plpgsql security definer set search_path = '' as $$
declare
  v_restaurant_id uuid;
  v_staff_id uuid;
begin
  if p_on_shift is null then
    raise exception 'invalid_on_shift' using errcode = '22023';
  end if;
  select s.restaurant_id into v_restaurant_id from public.staff s where s.user_id = auth.uid();
  if v_restaurant_id is null then
    raise exception 'not_allowed' using errcode = '42501';
  end if;
  v_staff_id := public.acting_staff_id(v_restaurant_id, array['manager', 'kitchen', 'waiter']::public.staff_role[]);
  update public.staff set on_shift = p_on_shift where id = v_staff_id;
end
$$;

revoke execute on function
  public.claim_help_call(uuid),
  public.complete_help_call(uuid),
  public.set_my_on_shift(boolean)
from public, anon;
grant execute on function
  public.claim_help_call(uuid),
  public.complete_help_call(uuid),
  public.set_my_on_shift(boolean)
to authenticated;

-- A customer's view of the table behind p_code: its open tab (or null) with orders and help calls, and the
-- server clock. Null for an unknown or disabled code or a suspended restaurant. Calls: open and claimed ones,
-- plus calls done in the last 2 minutes (so the page can clear its "on the way" note).
create or replace function public.get_tab_by_qr(p_code text)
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
        ), '[]'::jsonb),
        'calls', coalesce((
          select jsonb_agg(jsonb_build_object(
            'id', c.id, 'type', c.type, 'status', c.status, 'createdAt', c.created_at,
            'claimedAt', c.claimed_at, 'doneAt', c.done_at
          ) order by c.created_at, c.id)
          from public.help_calls c
          where c.session_id = s.id
            and (c.status in ('open', 'claimed') or (c.status = 'done' and c.done_at > now() - interval '2 minutes'))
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

-- Staff: a restaurant's open and claimed calls, oldest first. Security invoker, so RLS decides.
create function public.get_active_help_calls(p_restaurant_id uuid)
returns jsonb
language sql stable security invoker set search_path = '' as $$
  select coalesce(jsonb_agg(jsonb_build_object(
    'id', c.id,
    'tableLabel', t.label,
    'type', c.type,
    'status', c.status,
    'createdAt', c.created_at,
    'claimedAt', c.claimed_at,
    'claimedBy', c.claimed_by,
    'claimedByName', st.name,
    'escalatedAt', c.escalated_at,
    'escalationCount', c.escalation_count
  ) order by c.created_at, c.id), '[]'::jsonb)
  from public.help_calls c
  join public.tables t on t.id = c.table_id
  left join public.staff st on st.id = c.claimed_by
  where c.restaurant_id = p_restaurant_id and c.status in ('open', 'claimed')
$$;
revoke execute on function public.get_active_help_calls(uuid) from public, anon;
grant execute on function public.get_active_help_calls(uuid) to authenticated;
