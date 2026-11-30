-- Part 9: operational activity log (triggers + non-row RPC), usage events, daily rollup & retention.

-- 1. Tables ---------------------------------------------------------------------------------------------------
create table public.activity_log (
  id bigserial primary key,
  restaurant_id uuid references public.restaurants(id) on delete cascade,
  at timestamptz not null default now(),
  actor text not null check (actor in ('staff', 'guest', 'admin', 'system')),
  staff_id uuid,
  staff_name text,
  staff_role text,
  action text not null,
  target_type text not null,
  target_id uuid,
  target_label text,
  details jsonb not null default '{}'::jsonb,
  device text
);
create index activity_log_restaurant_at_idx on public.activity_log (restaurant_id, at desc, id desc);
create index activity_log_staff_at_idx on public.activity_log (staff_id, at desc) where staff_id is not null;
create index activity_log_target_idx on public.activity_log (target_type, target_id, at asc) where target_id is not null;
create index activity_log_at_idx on public.activity_log (at desc, id desc);

create table public.usage_events (
  id bigserial primary key,
  restaurant_id uuid references public.restaurants(id) on delete cascade,
  at timestamptz not null default now(),
  visit_id text not null check (char_length(visit_id) between 1 and 80),
  actor text not null check (actor in ('staff', 'guest')),
  staff_id uuid,
  staff_role text,
  guest_session_id uuid,
  kind text not null check (kind in ('page_view', 'tap', 'print', 'error', 'slow')),
  name text not null check (char_length(name) between 1 and 120),
  path text not null check (char_length(path) between 1 and 200),
  props jsonb not null default '{}'::jsonb,
  device text,
  rolled_up boolean not null default false
);
create index usage_events_restaurant_at_idx on public.usage_events (restaurant_id, at desc);
create index usage_events_staff_at_idx on public.usage_events (staff_id, at desc) where staff_id is not null;
create index usage_events_unrolled_idx on public.usage_events (id) where not rolled_up;
create index usage_events_at_idx on public.usage_events (at);

create table public.usage_daily (
  day date not null,
  restaurant_id uuid not null references public.restaurants(id) on delete cascade,
  actor_key text not null,
  staff_id uuid,
  kind text not null,
  name text not null,
  events int not null default 0 check (events >= 0),
  primary key (day, restaurant_id, actor_key, kind, name)
);
create index usage_daily_restaurant_day_idx on public.usage_daily (restaurant_id, day desc);

alter table public.activity_log enable row level security;
alter table public.usage_events enable row level security;
alter table public.usage_daily enable row level security;
revoke all on public.activity_log, public.usage_events, public.usage_daily from public, anon, authenticated, service_role;

-- 2. Internal helpers for triggers & RPCs ---------------------------------------------------------------------
create function public.activity_tab_label(p_session_id uuid) returns text
language sql stable security definer set search_path = '' as $$
  select case
    when s.kind = 'takeaway' then 'Parcel #' || coalesce(s.parcel_no::text, '?')
    when t.label is not null then 'Table ' || t.label
    else 'Tab'
  end
  from public.table_sessions s
  left join public.tables t on t.id = s.table_id
  where s.id = p_session_id
$$;

create function public.activity_resolve_actor(
  p_restaurant_id uuid, p_fallback_staff_id uuid default null, p_default_actor text default 'system'
) returns table (actor text, staff_id uuid, staff_name text, staff_role text)
language plpgsql stable security definer set search_path = '' as $$
declare
  v_uid uuid := auth.uid();
  v_staff public.staff;
  v_admin public.platform_admins;
begin
  if v_uid is not null and p_restaurant_id is not null then
    select * into v_staff from public.staff s where s.user_id = v_uid and s.restaurant_id = p_restaurant_id limit 1;
    if found then
      return query select 'staff'::text, v_staff.id, v_staff.name, v_staff.role::text;
      return;
    end if;
    select * into v_admin from public.platform_admins pa where pa.user_id = v_uid limit 1;
    if found then
      return query select 'admin'::text, null::uuid, null::text, v_admin.role::text;
      return;
    end if;
  end if;

  if p_fallback_staff_id is not null then
    select * into v_staff from public.staff s where s.id = p_fallback_staff_id limit 1;
    if found then
      return query select 'staff'::text, v_staff.id, v_staff.name, v_staff.role::text;
      return;
    end if;
  end if;

  return query select p_default_actor, null::uuid, null::text, null::text;
end
$$;

create function public.write_activity(
  p_restaurant_id uuid, p_actor text, p_staff_id uuid, p_staff_name text, p_staff_role text,
  p_action text, p_target_type text, p_target_id uuid, p_target_label text,
  p_details jsonb default '{}'::jsonb, p_device text default null
) returns void
language plpgsql security definer set search_path = '' as $$
begin
  -- During cascade delete of a restaurant row, child triggers fire while the restaurant may already be gone.
  if p_restaurant_id is not null and not exists (select 1 from public.restaurants r where r.id = p_restaurant_id) then
    return;
  end if;
  insert into public.activity_log (
    restaurant_id, actor, staff_id, staff_name, staff_role, action, target_type, target_id, target_label, details, device
  ) values (
    p_restaurant_id, p_actor, p_staff_id, p_staff_name, p_staff_role, p_action, p_target_type, p_target_id, p_target_label,
    coalesce(p_details, '{}'::jsonb), p_device
  );
end
$$;

revoke execute on function
  public.activity_tab_label(uuid),
  public.activity_resolve_actor(uuid, uuid, text),
  public.write_activity(uuid, text, uuid, text, text, text, text, uuid, text, jsonb, text)
from public, anon, authenticated, service_role;

-- 3. Table triggers -------------------------------------------------------------------------------------------
create function public.orders_activity_trigger() returns trigger
language plpgsql security definer set search_path = '' as $$
declare
  v_a record;
  v_tab text := public.activity_tab_label(new.session_id);
  v_label text := 'Order #' || new.order_no || ' · ' || coalesce(v_tab, 'Tab');
  v_action text;
  v_details jsonb;
begin
  if tg_op = 'INSERT' then
    select * into v_a from public.activity_resolve_actor(new.restaurant_id, new.placed_by, 'guest');
    perform public.write_activity(
      new.restaurant_id, v_a.actor, v_a.staff_id, v_a.staff_name, v_a.staff_role,
      'order.place', 'order', new.id, v_label,
      jsonb_build_object('sessionId', new.session_id, 'roundNo', new.round_no, 'status', new.status, 'total', new.total)
    );
    return null;
  end if;

  if old.status is distinct from new.status then
    select * into v_a from public.activity_resolve_actor(new.restaurant_id, null, 'system');
    v_action := case
      when old.status = 'pending_confirm' and new.status = 'placed' then 'order.confirm'
      when new.status = 'accepted' then 'order.accept'
      when new.status = 'ready' then 'order.ready'
      when new.status = 'served' then 'order.served'
      when new.status = 'rejected' then 'order.reject'
      else null
    end;
    if v_action is not null then
      v_details := jsonb_build_object(
        'sessionId', new.session_id,
        'before', jsonb_build_object('status', old.status),
        'after', jsonb_build_object('status', new.status)
      )
      || case when new.eta_minutes is not null and new.status = 'accepted'
              then jsonb_build_object('etaMinutes', new.eta_minutes) else '{}'::jsonb end
      || case when new.reject_reason is not null and new.status = 'rejected'
              then jsonb_build_object('reason', new.reject_reason) else '{}'::jsonb end;
      perform public.write_activity(
        new.restaurant_id, v_a.actor, v_a.staff_id, v_a.staff_name, v_a.staff_role,
        v_action, 'order', new.id, v_label, v_details
      );
    end if;
  end if;

  if old.ticket_printed_at is null and new.ticket_printed_at is not null then
    select * into v_a from public.activity_resolve_actor(new.restaurant_id, null, 'staff');
    perform public.write_activity(
      new.restaurant_id, v_a.actor, v_a.staff_id, v_a.staff_name, v_a.staff_role,
      'ticket.print', 'order', new.id, v_label,
      jsonb_build_object('sessionId', new.session_id, 'deviceId', new.ticket_printed_by)
    );
  end if;
  return null;
end
$$;
create trigger orders_activity_audit after insert or update on public.orders
  for each row execute function public.orders_activity_trigger();

create function public.bills_activity_trigger() returns trigger
language plpgsql security definer set search_path = '' as $$
declare
  v_a record;
  v_tab text := public.activity_tab_label(new.session_id);
begin
  select * into v_a from public.activity_resolve_actor(new.restaurant_id, new.closed_by, 'staff');
  perform public.write_activity(
    new.restaurant_id, v_a.actor, v_a.staff_id, v_a.staff_name, v_a.staff_role,
    'bill.pay', 'bill', new.id, 'Bill #' || new.bill_no || ' · ' || coalesce(v_tab, 'Tab'),
    jsonb_build_object(
      'sessionId', new.session_id,
      'total', new.total,
      'subtotal', new.subtotal,
      'discountAmount', new.discount_amount,
      'serviceAmount', new.service_amount,
      'vatAmount', new.vat_amount
    )
  );
  return null;
end
$$;
create trigger bills_activity_audit after insert on public.bills
  for each row execute function public.bills_activity_trigger();

create function public.bill_payments_activity_trigger() returns trigger
language plpgsql security definer set search_path = '' as $$
declare
  v_a record;
  v_bill_no int;
  v_session_id uuid;
  v_tab text;
begin
  select b.bill_no, b.session_id into v_bill_no, v_session_id from public.bills b where b.id = new.bill_id;
  v_tab := public.activity_tab_label(v_session_id);
  select * into v_a from public.activity_resolve_actor(new.restaurant_id, new.recorded_by, 'staff');
  perform public.write_activity(
    new.restaurant_id, v_a.actor, v_a.staff_id, v_a.staff_name, v_a.staff_role,
    'bill.payment', 'bill', new.bill_id, 'Bill #' || coalesce(v_bill_no::text, '?') || ' · ' || coalesce(v_tab, 'Tab'),
    jsonb_build_object('sessionId', v_session_id, 'method', new.method, 'amount', new.amount)
  );
  return null;
end
$$;
create trigger bill_payments_activity_audit after insert on public.bill_payments
  for each row execute function public.bill_payments_activity_trigger();

create function public.table_sessions_activity_trigger() returns trigger
language plpgsql security definer set search_path = '' as $$
declare
  v_a record;
  v_tab text := public.activity_tab_label(new.id);
begin
  if old.discount_kind is distinct from new.discount_kind or old.discount_value is distinct from new.discount_value then
    select * into v_a from public.activity_resolve_actor(new.restaurant_id, new.discount_by, 'staff');
    perform public.write_activity(
      new.restaurant_id, v_a.actor, v_a.staff_id, v_a.staff_name, v_a.staff_role,
      'bill.discount', 'session', new.id, v_tab,
      jsonb_build_object(
        'sessionId', new.id,
        'before', jsonb_build_object('kind', old.discount_kind, 'value', old.discount_value),
        'after', jsonb_build_object('kind', new.discount_kind, 'value', new.discount_value),
        'reason', new.discount_reason
      )
    );
  end if;

  if old.status = 'open' and new.status = 'closed' and not new.paid then
    select * into v_a from public.activity_resolve_actor(new.restaurant_id, new.closed_by, 'staff');
    perform public.write_activity(
      new.restaurant_id, v_a.actor, v_a.staff_id, v_a.staff_name, v_a.staff_role,
      'table.close_unpaid', 'session', new.id, v_tab,
      jsonb_build_object('sessionId', new.id, 'kind', new.kind, 'reason', new.unpaid_reason)
    );
  end if;

  if old.handed_over_at is null and new.handed_over_at is not null then
    select * into v_a from public.activity_resolve_actor(new.restaurant_id, null, 'staff');
    perform public.write_activity(
      new.restaurant_id, v_a.actor, v_a.staff_id, v_a.staff_name, v_a.staff_role,
      'parcel.hand_over', 'session', new.id, v_tab,
      jsonb_build_object('sessionId', new.id, 'parcelNo', new.parcel_no, 'paid', new.paid)
    );
  end if;
  return null;
end
$$;
create trigger table_sessions_activity_audit after update on public.table_sessions
  for each row execute function public.table_sessions_activity_trigger();

create function public.help_calls_activity_trigger() returns trigger
language plpgsql security definer set search_path = '' as $$
declare
  v_a record;
  v_label text;
begin
  select 'Table ' || t.label into v_label from public.tables t where t.id = new.table_id;
  v_label := coalesce(v_label, 'Table');

  if tg_op = 'INSERT' then
    perform public.write_activity(
      new.restaurant_id, 'guest', null, null, null,
      'help_call.create', 'help_call', new.id, v_label,
      jsonb_build_object('sessionId', new.session_id, 'type', new.type)
    );
    return null;
  end if;

  if old.claimed_at is null and new.claimed_at is not null then
    select * into v_a from public.activity_resolve_actor(new.restaurant_id, new.claimed_by, 'staff');
    perform public.write_activity(
      new.restaurant_id, v_a.actor, v_a.staff_id, v_a.staff_name, v_a.staff_role,
      'help_call.receive', 'help_call', new.id, v_label,
      jsonb_build_object('sessionId', new.session_id, 'type', new.type)
    );
  elsif old.status <> 'done' and new.status = 'done' then
    select * into v_a from public.activity_resolve_actor(new.restaurant_id, new.claimed_by, 'staff');
    perform public.write_activity(
      new.restaurant_id, v_a.actor, v_a.staff_id, v_a.staff_name, v_a.staff_role,
      'help_call.done', 'help_call', new.id, v_label,
      jsonb_build_object('sessionId', new.session_id, 'type', new.type)
    );
  end if;
  return null;
end
$$;
create trigger help_calls_activity_audit after insert or update on public.help_calls
  for each row execute function public.help_calls_activity_trigger();

create function public.menu_items_activity_trigger() returns trigger
language plpgsql security definer set search_path = '' as $$
declare
  v_restaurant_id uuid := coalesce(new.restaurant_id, old.restaurant_id);
  v_a record;
  v_before jsonb := '{}'::jsonb;
  v_after jsonb := '{}'::jsonb;
begin
  select * into v_a from public.activity_resolve_actor(v_restaurant_id, null, 'system');

  if tg_op = 'INSERT' then
    perform public.write_activity(
      v_restaurant_id, v_a.actor, v_a.staff_id, v_a.staff_name, v_a.staff_role,
      'menu.dish.create', 'dish', new.id, new.name_en,
      jsonb_build_object('price', new.price, 'available', new.available)
    );
    return null;
  end if;

  if tg_op = 'DELETE' then
    perform public.write_activity(
      v_restaurant_id, v_a.actor, v_a.staff_id, v_a.staff_name, v_a.staff_role,
      'menu.dish.delete', 'dish', old.id, old.name_en,
      jsonb_build_object('price', old.price)
    );
    return null;
  end if;

  if old.available is distinct from new.available then
    perform public.write_activity(
      v_restaurant_id, v_a.actor, v_a.staff_id, v_a.staff_name, v_a.staff_role,
      case when new.available then 'menu.dish.in_stock' else 'menu.dish.sold_out' end,
      'dish', new.id, new.name_en,
      jsonb_build_object('before', jsonb_build_object('available', old.available), 'after', jsonb_build_object('available', new.available))
    );
  end if;

  if old.name_en is distinct from new.name_en
     or old.price is distinct from new.price
     or old.category_id is distinct from new.category_id then
    if old.name_en is distinct from new.name_en then
      v_before := v_before || jsonb_build_object('name', old.name_en);
      v_after := v_after || jsonb_build_object('name', new.name_en);
    end if;
    if old.price is distinct from new.price then
      v_before := v_before || jsonb_build_object('price', old.price);
      v_after := v_after || jsonb_build_object('price', new.price);
    end if;
    if old.category_id is distinct from new.category_id then
      v_before := v_before || jsonb_build_object('categoryId', old.category_id);
      v_after := v_after || jsonb_build_object('categoryId', new.category_id);
    end if;
    perform public.write_activity(
      v_restaurant_id, v_a.actor, v_a.staff_id, v_a.staff_name, v_a.staff_role,
      'menu.dish.update', 'dish', new.id, new.name_en,
      jsonb_build_object('before', v_before, 'after', v_after)
    );
  end if;
  return null;
end
$$;
create trigger menu_items_activity_audit after insert or update or delete on public.menu_items
  for each row execute function public.menu_items_activity_trigger();

create function public.menu_categories_activity_trigger() returns trigger
language plpgsql security definer set search_path = '' as $$
declare
  v_restaurant_id uuid := coalesce(new.restaurant_id, old.restaurant_id);
  v_a record;
begin
  select * into v_a from public.activity_resolve_actor(v_restaurant_id, null, 'system');
  if tg_op = 'INSERT' then
    perform public.write_activity(v_restaurant_id, v_a.actor, v_a.staff_id, v_a.staff_name, v_a.staff_role,
      'menu.category.create', 'category', new.id, new.name_en);
  elsif tg_op = 'DELETE' then
    perform public.write_activity(v_restaurant_id, v_a.actor, v_a.staff_id, v_a.staff_name, v_a.staff_role,
      'menu.category.delete', 'category', old.id, old.name_en);
  elsif old.name_en is distinct from new.name_en then
    perform public.write_activity(v_restaurant_id, v_a.actor, v_a.staff_id, v_a.staff_name, v_a.staff_role,
      'menu.category.update', 'category', new.id, new.name_en,
      jsonb_build_object('before', jsonb_build_object('name', old.name_en), 'after', jsonb_build_object('name', new.name_en)));
  end if;
  return null;
end
$$;
create trigger menu_categories_activity_audit after insert or update or delete on public.menu_categories
  for each row execute function public.menu_categories_activity_trigger();

create function public.tables_activity_trigger() returns trigger
language plpgsql security definer set search_path = '' as $$
declare
  v_a record;
begin
  select * into v_a from public.activity_resolve_actor(new.restaurant_id, null, 'system');
  if tg_op = 'INSERT' then
    perform public.write_activity(new.restaurant_id, v_a.actor, v_a.staff_id, v_a.staff_name, v_a.staff_role,
      'table.create', 'table', new.id, 'Table ' || new.label);
    return null;
  end if;
  if old.label is distinct from new.label then
    perform public.write_activity(new.restaurant_id, v_a.actor, v_a.staff_id, v_a.staff_name, v_a.staff_role,
      'table.rename', 'table', new.id, 'Table ' || new.label,
      jsonb_build_object('before', jsonb_build_object('label', old.label), 'after', jsonb_build_object('label', new.label)));
  end if;
  if old.active is distinct from new.active then
    perform public.write_activity(new.restaurant_id, v_a.actor, v_a.staff_id, v_a.staff_name, v_a.staff_role,
      case when new.active then 'table.enable' else 'table.disable' end, 'table', new.id, 'Table ' || new.label);
  end if;
  if old.qr_code is distinct from new.qr_code then
    perform public.write_activity(new.restaurant_id, v_a.actor, v_a.staff_id, v_a.staff_name, v_a.staff_role,
      'table.new_qr', 'table', new.id, 'Table ' || new.label);
  end if;
  return null;
end
$$;
create trigger tables_activity_audit after insert or update on public.tables
  for each row execute function public.tables_activity_trigger();

create function public.staff_activity_trigger() returns trigger
language plpgsql security definer set search_path = '' as $$
declare
  v_a record;
  v_label text := new.name || ' (' || new.role || ')';
begin
  select * into v_a from public.activity_resolve_actor(new.restaurant_id, null, 'system');
  if tg_op = 'INSERT' then
    perform public.write_activity(new.restaurant_id, v_a.actor, v_a.staff_id, v_a.staff_name, v_a.staff_role,
      'staff.invite', 'staff', new.id, v_label,
      jsonb_build_object('role', new.role, 'isOwner', new.is_owner));
    return null;
  end if;
  if old.active is distinct from new.active then
    perform public.write_activity(new.restaurant_id, v_a.actor, v_a.staff_id, v_a.staff_name, v_a.staff_role,
      case when new.active then 'staff.reactivate' else 'staff.deactivate' end, 'staff', new.id, v_label,
      jsonb_build_object('before', jsonb_build_object('active', old.active), 'after', jsonb_build_object('active', new.active)));
  end if;
  if old.role is distinct from new.role then
    perform public.write_activity(new.restaurant_id, v_a.actor, v_a.staff_id, v_a.staff_name, v_a.staff_role,
      'staff.role_change', 'staff', new.id, v_label,
      jsonb_build_object('before', jsonb_build_object('role', old.role), 'after', jsonb_build_object('role', new.role)));
  end if;
  return null;
end
$$;
create trigger staff_activity_audit after insert or update on public.staff
  for each row execute function public.staff_activity_trigger();

create function public.restaurants_activity_trigger() returns trigger
language plpgsql security definer set search_path = '' as $$
declare
  v_a record;
  v_before jsonb := '{}'::jsonb;
  v_after jsonb := '{}'::jsonb;
begin
  if old.name is not distinct from new.name
     and old.default_wait_minutes is not distinct from new.default_wait_minutes
     and old.confirm_first_order is not distinct from new.confirm_first_order
     and old.ordering_paused is not distinct from new.ordering_paused
     and old.vat_enabled is not distinct from new.vat_enabled
     and old.vat_rate_bp is not distinct from new.vat_rate_bp
     and old.vat_inclusive is not distinct from new.vat_inclusive
     and old.service_enabled is not distinct from new.service_enabled
     and old.service_rate_bp is not distinct from new.service_rate_bp
     and old.takeaway_qr_code is not distinct from new.takeaway_qr_code
     and old.logo_path is not distinct from new.logo_path then
    return null;
  end if;

  if old.name is distinct from new.name then
    v_before := v_before || jsonb_build_object('name', old.name);
    v_after := v_after || jsonb_build_object('name', new.name);
  end if;
  if old.default_wait_minutes is distinct from new.default_wait_minutes then
    v_before := v_before || jsonb_build_object('defaultWaitMinutes', old.default_wait_minutes);
    v_after := v_after || jsonb_build_object('defaultWaitMinutes', new.default_wait_minutes);
  end if;
  if old.confirm_first_order is distinct from new.confirm_first_order then
    v_before := v_before || jsonb_build_object('confirmFirstOrder', old.confirm_first_order);
    v_after := v_after || jsonb_build_object('confirmFirstOrder', new.confirm_first_order);
  end if;
  if old.ordering_paused is distinct from new.ordering_paused then
    v_before := v_before || jsonb_build_object('orderingPaused', old.ordering_paused);
    v_after := v_after || jsonb_build_object('orderingPaused', new.ordering_paused);
  end if;
  if old.vat_enabled is distinct from new.vat_enabled or old.vat_rate_bp is distinct from new.vat_rate_bp then
    v_before := v_before || jsonb_build_object('vatEnabled', old.vat_enabled, 'vatRateBp', old.vat_rate_bp);
    v_after := v_after || jsonb_build_object('vatEnabled', new.vat_enabled, 'vatRateBp', new.vat_rate_bp);
  end if;
  if old.service_enabled is distinct from new.service_enabled or old.service_rate_bp is distinct from new.service_rate_bp then
    v_before := v_before || jsonb_build_object('serviceEnabled', old.service_enabled, 'serviceRateBp', old.service_rate_bp);
    v_after := v_after || jsonb_build_object('serviceEnabled', new.service_enabled, 'serviceRateBp', new.service_rate_bp);
  end if;
  if old.takeaway_qr_code is distinct from new.takeaway_qr_code then
    v_before := v_before || jsonb_build_object('takeawayQr', 'rotated');
    v_after := v_after || jsonb_build_object('takeawayQr', 'rotated');
  end if;
  if old.logo_path is distinct from new.logo_path then
    v_before := v_before || jsonb_build_object('logo', old.logo_path is not null);
    v_after := v_after || jsonb_build_object('logo', new.logo_path is not null);
  end if;

  select * into v_a from public.activity_resolve_actor(new.id, null, 'system');
  perform public.write_activity(new.id, v_a.actor, v_a.staff_id, v_a.staff_name, v_a.staff_role,
    'settings.update', 'settings', new.id, new.name,
    jsonb_build_object('before', v_before, 'after', v_after));
  return null;
end
$$;
create trigger restaurants_activity_audit after update on public.restaurants
  for each row execute function public.restaurants_activity_trigger();

revoke execute on function
  public.orders_activity_trigger(),
  public.bills_activity_trigger(),
  public.bill_payments_activity_trigger(),
  public.table_sessions_activity_trigger(),
  public.help_calls_activity_trigger(),
  public.menu_items_activity_trigger(),
  public.menu_categories_activity_trigger(),
  public.tables_activity_trigger(),
  public.staff_activity_trigger(),
  public.restaurants_activity_trigger()
from public, anon, authenticated, service_role;

-- 4. Server-logged non-row actions & usage batch ingestion -----------------------------------------------------
create function public.record_activity(
  p_restaurant_id uuid,
  p_actor text,
  p_staff_id uuid default null,
  p_staff_name text default null,
  p_staff_role text default null,
  p_action text default 'auth.login',
  p_target_type text default 'auth',
  p_target_id uuid default null,
  p_target_label text default null,
  p_details jsonb default '{}'::jsonb,
  p_device text default null
) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if p_actor is null or p_actor not in ('staff', 'guest', 'admin', 'system') then
    raise exception 'invalid_actor' using errcode = '22023';
  end if;
  perform public.write_activity(
    p_restaurant_id, p_actor, p_staff_id, p_staff_name, p_staff_role,
    p_action, p_target_type, p_target_id, p_target_label, p_details, p_device
  );
end
$$;
revoke execute on function public.record_activity(uuid, text, uuid, text, text, text, text, uuid, text, jsonb, text)
  from public, anon, authenticated;
grant execute on function public.record_activity(uuid, text, uuid, text, text, text, text, uuid, text, jsonb, text)
  to service_role;

create function public.ingest_usage_events(
  p_restaurant_id uuid,
  p_actor text,
  p_visit_id text,
  p_events jsonb,
  p_staff_id uuid default null,
  p_staff_role text default null,
  p_guest_session_id uuid default null,
  p_device text default null
) returns int
language plpgsql security definer set search_path = '' as $$
declare
  v_count int;
  v_ev jsonb;
  v_kind text;
  v_name text;
  v_path text;
  v_inserted int := 0;
begin
  if p_actor is null or p_actor not in ('staff', 'guest') then
    raise exception 'invalid_actor' using errcode = '22023';
  end if;
  if p_visit_id is null or char_length(p_visit_id) not between 1 and 80 then
    raise exception 'invalid_visit' using errcode = '22023';
  end if;
  if p_events is null or jsonb_typeof(p_events) <> 'array' or jsonb_array_length(p_events) > 30 then
    raise exception 'invalid_events' using errcode = '22023';
  end if;
  if not exists (select 1 from public.restaurants r where r.id = p_restaurant_id) then
    return 0;
  end if;

  -- Cap per visit: max 120 events per minute so a malfunctioning client or spammer cannot bloat the table.
  select count(*) into v_count
  from public.usage_events u
  where u.visit_id = p_visit_id and u.at > now() - interval '1 minute';
  if v_count >= 120 then
    return 0;
  end if;

  for v_ev in select * from jsonb_array_elements(p_events) loop
    v_kind := v_ev->>'kind';
    v_name := left(btrim(coalesce(v_ev->>'name', '')), 120);
    v_path := left(btrim(coalesce(v_ev->>'path', '/')), 200);
    if v_kind in ('page_view', 'tap', 'print', 'error', 'slow') and v_name <> '' and v_path <> '' then
      insert into public.usage_events (
        restaurant_id, visit_id, actor, staff_id, staff_role, guest_session_id, kind, name, path, props, device
      ) values (
        p_restaurant_id, p_visit_id, p_actor, p_staff_id, p_staff_role, p_guest_session_id,
        v_kind, v_name, v_path,
        case when jsonb_typeof(v_ev->'props') = 'object' then v_ev->'props' else '{}'::jsonb end,
        left(p_device, 80)
      );
      v_inserted := v_inserted + 1;
    end if;
  end loop;
  return v_inserted;
end
$$;
revoke execute on function public.ingest_usage_events(uuid, text, text, jsonb, uuid, text, uuid, text)
  from public, anon, authenticated;
grant execute on function public.ingest_usage_events(uuid, text, text, jsonb, uuid, text, uuid, text)
  to service_role;

-- 5. Daily rollup & retention (usage_events 180 days, activity_log 2 years, usage_daily kept permanently) ------
create function public.rollup_and_prune_activity() returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_rolled int := 0;
  v_deleted_usage int := 0;
  v_deleted_activity int := 0;
begin
  with claimed as (
    update public.usage_events
    set rolled_up = true
    where not rolled_up and restaurant_id is not null
    returning id, (at at time zone 'Asia/Dhaka')::date as day, restaurant_id,
      coalesce(staff_id::text, 'guest') as actor_key, staff_id, kind, name
  ),
  agg as (
    select day, restaurant_id, actor_key, max(staff_id::text)::uuid as staff_id, kind, name, count(*)::int as events, count(*) as raw_n
    from claimed
    group by day, restaurant_id, actor_key, kind, name
  )
  insert into public.usage_daily (day, restaurant_id, actor_key, staff_id, kind, name, events)
  select day, restaurant_id, actor_key, staff_id, kind, name, events from agg
  on conflict (day, restaurant_id, actor_key, kind, name)
  do update set events = public.usage_daily.events + excluded.events;

  get diagnostics v_rolled = row_count;

  delete from public.usage_events where at < now() - interval '180 days' and rolled_up;
  get diagnostics v_deleted_usage = row_count;

  delete from public.activity_log where at < now() - interval '2 years';
  get diagnostics v_deleted_activity = row_count;

  return jsonb_build_object(
    'rolledGroups', v_rolled,
    'deletedUsage', v_deleted_usage,
    'deletedActivity', v_deleted_activity
  );
end
$$;
revoke execute on function public.rollup_and_prune_activity() from public, anon, authenticated, service_role;

-- Nightly at 02:15 Asia/Dhaka (20:15 UTC).
select cron.schedule('servdeck-activity-rollup', '15 20 * * *', 'select public.rollup_and_prune_activity()');
