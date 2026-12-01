-- Table visit safety lock (post-bill / idle timeout + QR re-scan unlock) and repeat-guest tracking.

-- 1. Restaurant setting: idle auto-lock minutes after all food is served (default 60 min; null = off).
alter table public.restaurants
  add column auto_lock_idle_minutes int default 60
  check (auto_lock_idle_minutes is null or auto_lock_idle_minutes between 15 and 480);

grant select (auto_lock_idle_minutes), update (auto_lock_idle_minutes)
  on public.restaurants to authenticated;

-- 2. Track activity and idle self-order lock on table_sessions.
alter table public.table_sessions
  add column last_activity_at timestamptz not null default now(),
  add column ordering_locked_at timestamptz;

update public.table_sessions s
set last_activity_at = greatest(
  s.opened_at,
  coalesce((
    select max(coalesce(o.served_at, o.rejected_at, o.placed_at))
    from public.orders o
    where o.session_id = s.id
  ), s.opened_at)
);

-- 3. Customer browser device links per table visit + fresh QR-scan unlocks.
create table public.table_session_devices (
  session_id uuid not null,
  restaurant_id uuid not null references public.restaurants(id) on delete cascade,
  device_id uuid not null,
  joined_at timestamptz not null default now(),
  primary key (session_id, device_id),
  foreign key (session_id, restaurant_id) references public.table_sessions (id, restaurant_id) on delete cascade
);
create index table_session_devices_rest_dev_idx
  on public.table_session_devices (restaurant_id, device_id, joined_at desc);

create table public.device_qr_unlocks (
  device_id uuid not null,
  table_id uuid not null references public.tables(id) on delete cascade,
  restaurant_id uuid not null references public.restaurants(id) on delete cascade,
  unlocked_at timestamptz not null default now(),
  primary key (device_id, table_id)
);
create index device_qr_unlocks_rest_idx
  on public.device_qr_unlocks (restaurant_id, unlocked_at desc);

alter table public.table_session_devices enable row level security;
alter table public.device_qr_unlocks enable row level security;
revoke all on public.table_session_devices, public.device_qr_unlocks from anon, authenticated;

-- 4. Shared activity & lock evaluation helpers.
create function public.session_effective_activity_at(p_session public.table_sessions)
returns timestamptz
language sql stable security definer set search_path = '' as $$
  select greatest(
    p_session.opened_at,
    p_session.last_activity_at,
    coalesce((
      select max(greatest(o.placed_at, coalesce(o.ready_at, o.placed_at), coalesce(o.served_at, o.placed_at), coalesce(o.rejected_at, o.placed_at)))
      from public.orders o
      where o.session_id = p_session.id
    ), p_session.opened_at),
    coalesce((
      select max(greatest(c.created_at, coalesce(c.claimed_at, c.created_at), coalesce(c.done_at, c.created_at)))
      from public.help_calls c
      where c.session_id = p_session.id
    ), p_session.opened_at)
  )
$$;

create function public.session_has_pending_work(p_session_id uuid)
returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from public.orders o
    where o.session_id = p_session_id
      and o.status in ('pending_confirm', 'placed', 'accepted', 'ready')
  ) or exists (
    select 1 from public.help_calls c
    where c.session_id = p_session_id
      and c.status in ('open', 'claimed')
  )
$$;

create function public.session_is_idle_locked(p_session public.table_sessions, p_idle_minutes int)
returns boolean
language sql stable security definer set search_path = '' as $$
  select p_session.status = 'open'
    and p_session.kind = 'table'
    and (
      p_session.ordering_locked_at is not null
      or (
        p_idle_minutes is not null
        and not public.session_has_pending_work(p_session.id)
        and public.session_effective_activity_at(p_session) <= now() - make_interval(mins => p_idle_minutes)
      )
    )
$$;

create function public.record_tab_device(p_session_id uuid, p_restaurant_id uuid, p_device_id uuid)
returns void
language plpgsql security definer set search_path = '' as $$
begin
  if p_device_id is null then
    return;
  end if;
  insert into public.table_session_devices (session_id, restaurant_id, device_id)
  values (p_session_id, p_restaurant_id, p_device_id)
  on conflict (session_id, device_id) do nothing;
end
$$;

-- Returns null when unlocked for this browser device on p_table_id, or { reason, closedAt?, lockedAt? }.
create function public.device_visit_lock_reason(p_table_id uuid, p_device_id uuid, p_idle_minutes int)
returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare
  v_open public.table_sessions%rowtype;
  v_last_closed public.table_sessions%rowtype;
  v_unlocked_at timestamptz;
begin
  if p_device_id is null then
    return null;
  end if;

  select u.unlocked_at into v_unlocked_at
  from public.device_qr_unlocks u
  where u.device_id = p_device_id and u.table_id = p_table_id;

  -- If this device joined the currently open tab on this table, check idle lock on that tab.
  select s.* into v_open
  from public.table_sessions s
  join public.table_session_devices d on d.session_id = s.id
  where s.table_id = p_table_id
    and s.status = 'open'
    and d.device_id = p_device_id
  limit 1;

  if found then
    if public.session_is_idle_locked(v_open, p_idle_minutes) then
      return jsonb_build_object(
        'reason', 'idle',
        'lockedAt', coalesce(
          v_open.ordering_locked_at,
          public.session_effective_activity_at(v_open) + make_interval(mins => p_idle_minutes)
        )
      );
    end if;
    return null;
  end if;

  -- Otherwise, check this device's latest closed visit on this table.
  select s.* into v_last_closed
  from public.table_session_devices d
  join public.table_sessions s on s.id = d.session_id
  where s.table_id = p_table_id
    and s.status = 'closed'
    and d.device_id = p_device_id
  order by s.closed_at desc nulls last, d.joined_at desc
  limit 1;

  if not found then
    return null;
  end if;

  -- Unlocked via internal QR scan after the last closed visit (valid for 15 min until a new order opens/joins a tab).
  if v_unlocked_at is not null
     and v_unlocked_at > v_last_closed.closed_at
     and v_unlocked_at > now() - interval '15 minutes' then
    return null;
  end if;

  return jsonb_build_object(
    'reason', case when v_last_closed.paid then 'settled' else 'closed' end,
    'closedAt', v_last_closed.closed_at
  );
end
$$;

revoke execute on function
  public.session_effective_activity_at(public.table_sessions),
  public.session_has_pending_work(uuid),
  public.session_is_idle_locked(public.table_sessions, int),
  public.record_tab_device(uuid, uuid, uuid),
  public.device_visit_lock_reason(uuid, uuid, int)
from public, anon, authenticated;

-- 5. Attaches a browser device to an already-open, unlocked tab on p_code (e.g., dining companions).
create function public.attach_device_to_tab(p_code text, p_device_id uuid)
returns void
language plpgsql security definer set search_path = '' as $$
declare
  v_table_id uuid;
  v_restaurant_id uuid;
  v_idle_minutes int;
  v_open public.table_sessions%rowtype;
begin
  if p_device_id is null then
    return;
  end if;

  select t.id, t.restaurant_id, r.auto_lock_idle_minutes
    into v_table_id, v_restaurant_id, v_idle_minutes
  from public.tables t
  join public.restaurants r on r.id = t.restaurant_id
  where t.qr_code = p_code and t.active and r.status = 'active';
  if v_table_id is null then
    return;
  end if;

  if public.device_visit_lock_reason(v_table_id, p_device_id, v_idle_minutes) is not null then
    return;
  end if;

  select s.* into v_open
  from public.table_sessions s
  where s.table_id = v_table_id and s.status = 'open';
  if not found then
    return;
  end if;

  if public.session_is_idle_locked(v_open, v_idle_minutes) then
    return;
  end if;

  perform public.record_tab_device(v_open.id, v_restaurant_id, p_device_id);
end
$$;
revoke execute on function public.attach_device_to_tab(text, uuid) from public, anon, authenticated;
grant execute on function public.attach_device_to_tab(text, uuid) to service_role;

-- 6. Internal QR-scanner unlock (customer scans the table QR code with the site's built-in scanner).
create function public.unlock_table_with_qr(p_code text, p_device_id uuid)
returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_table_id uuid;
  v_restaurant_id uuid;
  v_label text;
  v_qr text;
  v_idle_minutes int;
  v_open public.table_sessions%rowtype;
begin
  if p_device_id is null then
    raise exception 'invalid_device' using errcode = '22023';
  end if;

  select t.id, t.restaurant_id, t.label, t.qr_code, r.auto_lock_idle_minutes
    into v_table_id, v_restaurant_id, v_label, v_qr, v_idle_minutes
  from public.tables t
  join public.restaurants r on r.id = t.restaurant_id
  where t.qr_code = p_code and t.active and r.status = 'active'
  for update of t;
  if v_table_id is null then
    raise exception 'table_inactive' using errcode = 'P0001';
  end if;

  insert into public.device_qr_unlocks (device_id, table_id, restaurant_id, unlocked_at)
  values (p_device_id, v_table_id, v_restaurant_id, now())
  on conflict (device_id, table_id) do update
  set unlocked_at = now(), restaurant_id = excluded.restaurant_id;

  select s.* into v_open
  from public.table_sessions s
  where s.table_id = v_table_id and s.status = 'open'
  for update;

  if found and public.session_is_idle_locked(v_open, v_idle_minutes) then
    update public.table_sessions
    set ordering_locked_at = null,
        last_activity_at = now()
    where id = v_open.id;
    perform public.record_tab_device(v_open.id, v_restaurant_id, p_device_id);
  end if;

  return jsonb_build_object(
    'code', v_qr,
    'tableLabel', v_label,
    'restaurantId', v_restaurant_id
  );
end
$$;
revoke execute on function public.unlock_table_with_qr(text, uuid) from public, anon, authenticated;
grant execute on function public.unlock_table_with_qr(text, uuid) to service_role;

-- 7. Staff action: manually unlock ordering on an idle-locked open table.
create function public.unlock_session_ordering(p_session_id uuid)
returns void
language plpgsql security definer set search_path = '' as $$
declare
  v_restaurant_id uuid;
  v_status public.session_status;
begin
  select s.restaurant_id, s.status into v_restaurant_id, v_status
  from public.table_sessions s
  where s.id = p_session_id
  for update;
  if v_restaurant_id is null then
    raise exception 'tab_not_found' using errcode = 'P0002';
  end if;
  perform public.acting_staff_id(v_restaurant_id, array['waiter', 'manager']::public.staff_role[]);
  if v_status <> 'open' then
    raise exception 'tab_not_open' using errcode = 'P0001';
  end if;
  update public.table_sessions
  set ordering_locked_at = null,
      last_activity_at = now()
  where id = p_session_id;
end
$$;
revoke execute on function public.unlock_session_ordering(uuid) from public, anon;
grant execute on function public.unlock_session_ordering(uuid) to authenticated;

-- 8. place_order(): check device lock, bump session activity, attach device.
drop function if exists public.place_order(text, uuid, jsonb);

create function public.place_order(
  p_code text,
  p_request_id uuid,
  p_lines jsonb,
  p_device_id uuid default null
)
returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_table_id uuid;
  v_restaurant_id uuid;
  v_paused boolean;
  v_confirm_first boolean;
  v_idle_minutes int;
  v_lock jsonb;
  v_existing_id uuid;
  v_existing_status public.order_status;
  v_existing_table_id uuid;
  v_session_id uuid;
  v_sess public.table_sessions%rowtype;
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

  select t.id, t.restaurant_id, r.ordering_paused, r.confirm_first_order, r.auto_lock_idle_minutes
    into v_table_id, v_restaurant_id, v_paused, v_confirm_first, v_idle_minutes
  from public.tables t
  join public.restaurants r on r.id = t.restaurant_id
  where t.qr_code = p_code and t.active and r.status = 'active'
  for update of t;
  if v_table_id is null then
    raise exception 'table_inactive' using errcode = 'P0001';
  end if;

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

  v_lock := public.device_visit_lock_reason(v_table_id, p_device_id, v_idle_minutes);
  if v_lock is not null then
    raise exception 'visit_locked' using errcode = 'P0001', detail = v_lock ->> 'reason';
  end if;

  if p_lines is null or jsonb_typeof(p_lines) <> 'array' or jsonb_array_length(p_lines) not between 1 and 50 then
    raise exception 'invalid_lines' using errcode = '22023';
  end if;

  if v_paused then
    raise exception 'ordering_paused' using errcode = 'P0001';
  end if;

  v_session_id := public.join_or_open_tab(v_table_id, v_restaurant_id);
  select s.* into v_sess from public.table_sessions s where s.id = v_session_id for update;
  if public.session_is_idle_locked(v_sess, v_idle_minutes) then
    update public.table_sessions
    set ordering_locked_at = coalesce(ordering_locked_at, now())
    where id = v_session_id;
    raise exception 'visit_locked' using errcode = 'P0001', detail = 'idle';
  end if;

  v_confirmed_at := v_sess.confirmed_at;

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
    update public.table_sessions set last_activity_at = now() where id = v_session_id;
  else
    v_status := 'placed';
    update public.table_sessions
    set confirmed_at = coalesce(confirmed_at, now()),
        last_activity_at = now()
    where id = v_session_id;
  end if;

  perform public.record_tab_device(v_session_id, v_restaurant_id, p_device_id);

  insert into public.order_counters (restaurant_id, last_no) values (v_restaurant_id, 1)
  on conflict (restaurant_id) do update set last_no = public.order_counters.last_no + 1
  returning last_no into v_order_no;

  insert into public.orders (restaurant_id, session_id, round_no, request_id, status, order_no)
  values (v_restaurant_id, v_session_id, v_round, p_request_id, v_status, v_order_no)
  returning id into v_order_id;

  for v_line in select value from jsonb_array_elements(p_lines) loop
    v_item_id := (v_line ->> 'itemId')::uuid;
    perform 1 from public.menu_items i
    where i.id = v_item_id and i.restaurant_id = v_restaurant_id and i.available
    for share;
    if not found then
      raise exception 'item_unavailable' using errcode = 'P0001', detail = v_item_id::text;
    end if;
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
revoke execute on function public.place_order(text, uuid, jsonb, uuid) from public, anon, authenticated;
grant execute on function public.place_order(text, uuid, jsonb, uuid) to service_role;

-- 9. call_help(): check device lock, bump session activity, attach device.
drop function if exists public.call_help(text, text);

create function public.call_help(p_code text, p_type text, p_device_id uuid default null)
returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_type public.help_call_type;
  v_table_id uuid;
  v_restaurant_id uuid;
  v_label text;
  v_idle_minutes int;
  v_lock jsonb;
  v_session_id uuid;
  v_sess public.table_sessions%rowtype;
  v_call public.help_calls%rowtype;
  v_duplicate boolean := false;
  v_recent int;
  v_last timestamptz;
begin
  if p_type is null or p_type not in ('waiter', 'bill', 'water') then
    raise exception 'invalid_type' using errcode = '22023';
  end if;
  v_type := p_type::public.help_call_type;

  select t.id, t.restaurant_id, t.label, r.auto_lock_idle_minutes
    into v_table_id, v_restaurant_id, v_label, v_idle_minutes
  from public.tables t
  join public.restaurants r on r.id = t.restaurant_id
  where t.qr_code = p_code and t.active and r.status = 'active'
  for update of t;
  if v_table_id is null then
    raise exception 'table_inactive' using errcode = 'P0001';
  end if;

  v_lock := public.device_visit_lock_reason(v_table_id, p_device_id, v_idle_minutes);
  if v_lock is not null then
    raise exception 'visit_locked' using errcode = 'P0001', detail = v_lock ->> 'reason';
  end if;

  v_session_id := public.join_or_open_tab(v_table_id, v_restaurant_id);
  select s.* into v_sess from public.table_sessions s where s.id = v_session_id for update;
  if public.session_is_idle_locked(v_sess, v_idle_minutes) then
    update public.table_sessions
    set ordering_locked_at = coalesce(ordering_locked_at, now())
    where id = v_session_id;
    raise exception 'visit_locked' using errcode = 'P0001', detail = 'idle';
  end if;

  update public.table_sessions set last_activity_at = now() where id = v_session_id;
  perform public.record_tab_device(v_session_id, v_restaurant_id, p_device_id);

  select c.* into v_call from public.help_calls c
  where c.session_id = v_session_id and c.type = v_type and c.status = 'open';
  if found then
    v_duplicate := true;
  else
    select count(*), max(c.created_at) into v_recent, v_last
    from public.help_calls c
    where c.session_id = v_session_id and c.created_at > now() - interval '10 minutes';
    if v_last is not null and v_last > now() - interval '20 seconds' then
      raise exception 'help_too_soon' using errcode = 'P0001';
    end if;
    if v_recent >= 6 then
      raise exception 'help_rate_limited' using errcode = 'P0001';
    end if;

    update public.help_calls
    set status = 'done', done_at = now()
    where session_id = v_session_id and type = v_type and status = 'claimed';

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
revoke execute on function public.call_help(text, text, uuid) from public, anon, authenticated;
grant execute on function public.call_help(text, text, uuid) to service_role;

-- 10. get_tab_by_qr(): returns lock state for the device and hides another party's tab when closed/settled.
drop function if exists public.get_tab_by_qr(text);

create function public.get_tab_by_qr(p_code text, p_device_id uuid default null)
returns jsonb
language sql stable security definer set search_path = '' as $$
  select jsonb_build_object(
    'now', now(),
    'lock', v.lock_info,
    'tab', case
      when v.lock_info is not null and (v.lock_info ->> 'reason') in ('settled', 'closed') then null
      else (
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
        where s.table_id = v.table_id and s.status = 'open'
      )
    end
  )
  from (
    select t.id as table_id,
      public.device_visit_lock_reason(t.id, p_device_id, r.auto_lock_idle_minutes) as lock_info
    from public.tables t
    join public.restaurants r on r.id = t.restaurant_id
    where t.qr_code = p_code and t.active and r.status = 'active'
  ) v
$$;
revoke execute on function public.get_tab_by_qr(text, uuid) from public;
grant execute on function public.get_tab_by_qr(text, uuid) to anon, authenticated;

-- 11. Bump last_activity_at when staff confirm, serve, or add to a table tab.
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
  update public.orders set status = 'placed' where session_id = v_session_id and status = 'pending_confirm';
  update public.table_sessions
  set confirmed_at = coalesce(confirmed_at, now()),
      last_activity_at = now()
  where id = v_session_id;
end
$$;

create or replace function public.mark_order_served(p_order_id uuid)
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
  perform public.acting_staff_id(v_restaurant_id, array['kitchen', 'waiter', 'manager']::public.staff_role[]);
  if v_status <> 'ready' then
    raise exception 'wrong_status' using errcode = 'P0001';
  end if;
  update public.orders set status = 'served', served_at = now() where id = p_order_id;
  update public.table_sessions set last_activity_at = now() where id = v_session_id;
end
$$;

create or replace function public.place_staff_order(
  p_restaurant_id uuid,
  p_request_id uuid,
  p_lines jsonb,
  p_table_id uuid default null,
  p_session_id uuid default null,
  p_customer_name text default null,
  p_customer_phone text default null,
  p_pickup_time text default null
) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_staff_id uuid;
  v_existing record;
  v_paused boolean;
  v_session_id uuid;
  v_status public.session_status;
  v_bill_no bigint;
  v_name text := btrim(coalesce(p_customer_name, ''));
  v_phone text := nullif(btrim(coalesce(p_customer_phone, '')), '');
  v_pickup timestamptz;
  v_priced jsonb;
  v_round int;
  v_order_id uuid;
  v_order_no bigint;
begin
  if p_restaurant_id is null or p_request_id is null then
    raise exception 'invalid_lines' using errcode = '22023';
  end if;
  v_staff_id := public.acting_staff_id(p_restaurant_id, array['waiter', 'manager']::public.staff_role[]);

  select o.id, o.order_no, o.status, o.session_id, o.restaurant_id, o.placed_by into v_existing
  from public.orders o where o.request_id = p_request_id;
  if found then
    if v_existing.restaurant_id <> p_restaurant_id or v_existing.placed_by is distinct from v_staff_id then
      raise exception 'request_conflict' using errcode = 'P0001';
    end if;
    return jsonb_build_object('orderId', v_existing.id, 'orderNo', v_existing.order_no, 'status', v_existing.status,
      'sessionId', v_existing.session_id, 'duplicate', true);
  end if;

  if (p_table_id is not null)::int + (p_session_id is not null)::int + (v_name <> '')::int <> 1 then
    raise exception 'invalid_target' using errcode = '22023';
  end if;
  select r.ordering_paused into v_paused from public.restaurants r where r.id = p_restaurant_id;
  if v_paused then
    raise exception 'ordering_paused' using errcode = 'P0001';
  end if;

  if p_table_id is not null then
    perform 1 from public.tables t
    where t.id = p_table_id and t.restaurant_id = p_restaurant_id and t.active
    for update;
    if not found then
      raise exception 'table_inactive' using errcode = 'P0001';
    end if;
    v_session_id := public.join_or_open_tab(p_table_id, p_restaurant_id);
  elsif p_session_id is not null then
    select s.status into v_status from public.table_sessions s
    where s.id = p_session_id and s.restaurant_id = p_restaurant_id
    for update;
    if not found then
      raise exception 'tab_not_found' using errcode = 'P0002';
    end if;
    if v_status <> 'open' then
      raise exception 'tab_not_open' using errcode = 'P0001';
    end if;
    select b.bill_no into v_bill_no from public.bills b where b.session_id = p_session_id;
    if v_bill_no is not null then
      raise exception 'already_paid' using errcode = 'P0001', detail = v_bill_no::text;
    end if;
    v_session_id := p_session_id;
  else
    if char_length(v_name) > 60
       or (v_phone is not null and v_phone !~ '^[0-9+ -]{6,20}$')
       or (p_pickup_time is not null and p_pickup_time !~ '^([01][0-9]|2[0-3]):[0-5][0-9]$') then
      raise exception 'invalid_customer' using errcode = 'P0001';
    end if;
    v_pickup := case when p_pickup_time is null then null
      else ((now() at time zone 'Asia/Dhaka')::date + p_pickup_time::time) at time zone 'Asia/Dhaka' end;
    insert into public.table_sessions (restaurant_id, kind, parcel_no, parcel_day, customer_name, customer_phone, pickup_at)
    values (p_restaurant_id, 'takeaway', public.next_parcel_no(p_restaurant_id), (now() at time zone 'Asia/Dhaka')::date,
            v_name, v_phone, v_pickup)
    returning id into v_session_id;
  end if;

  v_priced := public.priced_order_lines(p_restaurant_id, p_lines);
  select coalesce(max(o.round_no), 0) + 1 into v_round from public.orders o where o.session_id = v_session_id;
  update public.table_sessions
  set confirmed_at = coalesce(confirmed_at, now()),
      last_activity_at = now()
  where id = v_session_id;
  insert into public.orders (restaurant_id, session_id, round_no, request_id, status, placed_by)
  values (p_restaurant_id, v_session_id, v_round, p_request_id, 'placed', v_staff_id)
  returning id, order_no into v_order_id, v_order_no;
  perform public.insert_order_lines(p_restaurant_id, v_order_id, v_priced);

  return jsonb_build_object('orderId', v_order_id, 'orderNo', v_order_no, 'status', 'placed',
    'sessionId', v_session_id, 'duplicate', false);
end
$$;

-- 12. Cron job: lock idle open tables every minute so forgotten bills never keep accepting customer orders.
create function public.lock_idle_table_sessions()
returns int
language plpgsql security definer set search_path = '' as $$
declare
  v_count int := 0;
begin
  update public.table_sessions s
  set ordering_locked_at = now()
  from public.restaurants r
  where r.id = s.restaurant_id
    and s.status = 'open'
    and s.kind = 'table'
    and s.ordering_locked_at is null
    and r.auto_lock_idle_minutes is not null
    and not public.session_has_pending_work(s.id)
    and public.session_effective_activity_at(s) <= now() - make_interval(mins => r.auto_lock_idle_minutes);
  get diagnostics v_count = row_count;
  return v_count;
end
$$;
revoke execute on function public.lock_idle_table_sessions() from public, anon, authenticated, service_role;

select cron.schedule('servdeck-lock-idle-tabs', '* * * * *', 'select public.lock_idle_table_sessions()');

-- 13. Staff Live Tables: expose idle lock status and returning-guest visit count per open tab.
create or replace function public.get_open_tabs(p_restaurant_id uuid)
returns jsonb
language sql stable security invoker set search_path = '' as $$
  select coalesce(jsonb_agg(jsonb_build_object(
    'id', s.id,
    'kind', s.kind,
    'tableLabel', coalesce(t.label, 'P' || s.parcel_no),
    'openedAt', s.opened_at,
    'orderingLocked', public.session_is_idle_locked(s, r.auto_lock_idle_minutes),
    'lockedAt', case
      when public.session_is_idle_locked(s, r.auto_lock_idle_minutes)
        then coalesce(s.ordering_locked_at, public.session_effective_activity_at(s) + make_interval(mins => r.auto_lock_idle_minutes))
      else null
    end,
    'maxGuestVisits', coalesce((
      select max((
        select count(distinct d2.session_id)::int
        from public.table_session_devices d2
        join public.table_sessions s2 on s2.id = d2.session_id
        where d2.restaurant_id = p_restaurant_id
          and d2.device_id = d.device_id
          and (
            d2.session_id = s.id
            or exists (select 1 from public.orders o2 where o2.session_id = s2.id and o2.status <> 'rejected')
          )
      ))
      from public.table_session_devices d
      where d.session_id = s.id
    ), 0),
    'parcel', case when s.kind = 'takeaway' then jsonb_build_object(
      'no', s.parcel_no,
      'customerName', s.customer_name,
      'customerPhone', s.customer_phone,
      'pickupAt', s.pickup_at,
      'handedOverAt', s.handed_over_at,
      'fromCounter', s.guest_token is not null,
      'billNo', (select b.bill_no from public.bills b where b.session_id = s.id)
    ) end,
    'orders', coalesce((
      select jsonb_agg(public.order_json(o.id) || jsonb_build_object(
        'placedByName', st.name, 'ticketPrintedAt', o.ticket_printed_at
      ) order by o.round_no)
      from public.orders o
      left join public.staff st on st.id = o.placed_by
      where o.session_id = s.id
    ), '[]'::jsonb)
  ) order by s.opened_at, s.id), '[]'::jsonb)
  from public.table_sessions s
  join public.restaurants r on r.id = s.restaurant_id
  left join public.tables t on t.id = s.table_id
  where s.restaurant_id = p_restaurant_id and s.status = 'open'
$$;

-- 14. Manager Overview: add repeat-customer insights without exposing personal identifiers.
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
  ), realized_visits as (
    select d.device_id, s.id as session_id, s.opened_at
    from public.table_session_devices d
    join public.table_sessions s on s.id = d.session_id
    where d.restaurant_id = p_restaurant_id
      and exists (select 1 from public.orders o where o.session_id = s.id and o.status <> 'rejected')
  ), guest_totals as (
    select rv.device_id,
      count(*) as total_visits,
      max(rv.opened_at) as last_visit_at
    from realized_visits rv
    group by rv.device_id
  ), guests_today as (
    select distinct rv.device_id
    from realized_visits rv, today
    where rv.opened_at >= today.day_start
  ), insights as (
    select
      (select count(*) from guests_today)::int as guests_today,
      (
        select count(*) from guests_today gt
        join guest_totals t on t.device_id = gt.device_id
        where t.total_visits >= 2
      )::int as returning_today,
      (select count(*) from guest_totals where last_visit_at >= now() - interval '30 days')::int as unique_30d,
      (select count(*) from guest_totals where last_visit_at >= now() - interval '30 days' and total_visits >= 2)::int as repeat_30d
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
    'customerInsights', jsonb_build_object(
      'guestsToday', i.guests_today,
      'returningToday', i.returning_today,
      'uniqueGuests30d', i.unique_30d,
      'repeatGuests30d', i.repeat_30d,
      'repeatRatePct', case when i.unique_30d = 0 then 0 else round(i.repeat_30d::numeric * 100 / i.unique_30d)::int end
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
        'items', c.items,
        'kind', c.kind,
        'parcelNo', c.parcel_no,
        'customerName', c.customer_name
      ) order by c.closed_at desc, c.id)
      from (
        select s.id, coalesce(t.label, 'P' || s.parcel_no) as label, s.kind, s.parcel_no, s.customer_name, s.opened_at, s.closed_at, s.paid,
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
        left join public.tables t on t.id = s.table_id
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
  from today, insights i
$$;
