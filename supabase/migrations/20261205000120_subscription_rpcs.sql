-- Part 8: what admins and managers do with subscriptions. Admin RPCs follow 20261130000150: the acting admin's
-- id, admin_actor() for the role (owner only for writes), validation, the change and admin_audit_log in one
-- transaction. Every write locks the restaurant row first, so two admins take turns.

-- Internal helpers --------------------------------------------------------------------------------------------
create function public.subscription_period_json(p public.subscription_periods) returns jsonb
language sql stable set search_path = '' as $$
  select jsonb_build_object('id', p.id, 'kind', p.kind, 'plan', p.plan, 'startsOn', p.starts_on, 'endsOn', p.ends_on,
    'monthlyPrice', p.monthly_price, 'note', p.note)
$$;

-- Applies a preset: the plan, the five limits and the QR branding switch. Overrides made later stay until the next
-- plan change.
create function public.apply_plan_preset(p_restaurant_id uuid, p_plan public.restaurant_plan) returns void
language plpgsql security definer set search_path = '' as $$
declare
  v public.plan_presets;
begin
  select * into v from public.plan_presets where plan = p_plan;
  if not found then
    raise exception 'invalid_plan' using errcode = '22023';
  end if;
  update public.restaurants
  set plan = p_plan, max_tables = v.max_tables, max_staff = v.max_staff, max_dishes = v.max_dishes,
      storage_mb = v.storage_mb, ai_imports_per_month = v.ai_imports_per_month,
      qr_branding_removable = v.qr_branding_removable
  where id = p_restaurant_id;
end
$$;

-- One payment, validated: {amount, method, reference?, paidOn?, note?}. paidOn defaults to today; never in the future.
create function public.subscription_payment_insert(p_restaurant_id uuid, p_period_id uuid, p_payment jsonb, p_admin_id uuid)
returns uuid
language plpgsql security definer set search_path = '' as $$
declare
  v_amount bigint;
  v_paid_on date;
  v_method text := p_payment->>'method';
  v_reference text := nullif(btrim(coalesce(p_payment->>'reference', '')), '');
  v_note text := nullif(btrim(coalesce(p_payment->>'note', '')), '');
  v_id uuid;
begin
  begin
    v_amount := (p_payment->>'amount')::bigint;
    v_paid_on := coalesce((p_payment->>'paidOn')::date, public.dhaka_today());
  exception when others then
    raise exception 'invalid_payment' using errcode = '22023';
  end;
  if v_amount is null or v_amount not between 1 and 1000000000
     or v_method is null or v_method not in ('cash', 'bkash', 'nagad', 'rocket', 'bank_transfer', 'card', 'other')
     or (v_reference is not null and v_reference !~ '^[A-Za-z0-9 ./_-]{1,60}$')
     or v_paid_on > public.dhaka_today() or v_paid_on < date '2026-01-01'
     or char_length(coalesce(v_note, '')) > 500 then
    raise exception 'invalid_payment' using errcode = '22023';
  end if;
  insert into public.subscription_payments (restaurant_id, period_id, amount, method, reference, paid_on, note, recorded_by)
  values (p_restaurant_id, p_period_id, v_amount, v_method::public.subscription_payment_method, v_reference, v_paid_on,
    v_note, p_admin_id)
  returning id into v_id;
  return v_id;
end
$$;

revoke execute on function
  public.subscription_period_json(public.subscription_periods),
  public.apply_plan_preset(uuid, public.restaurant_plan),
  public.subscription_payment_insert(uuid, uuid, jsonb, uuid)
from public, anon, authenticated, service_role;

-- Owner: start a trial of N days from today. A trial running today restarts (its end moves); a paid or
-- complimentary period that ends today or later, or anything booked after today, refuses it.
create function public.admin_start_trial(
  p_admin_id uuid, p_restaurant_id uuid, p_days int, p_note text default null, p_ip inet default null
) returns uuid
language plpgsql security definer set search_path = '' as $$
declare
  v_admin public.platform_admins;
  v_today date := public.dhaka_today();
  v_note text := nullif(btrim(coalesce(p_note, '')), '');
  v_current public.subscription_periods;
  v_before jsonb;
  v_id uuid;
begin
  v_admin := public.admin_actor(p_admin_id, true);
  if p_days is null or p_days not between 1 and 90 then
    raise exception 'invalid_days' using errcode = '22023';
  end if;
  if char_length(coalesce(v_note, '')) > 500 then
    raise exception 'invalid_subscription_note' using errcode = '22023';
  end if;
  perform 1 from public.restaurants r where r.id = p_restaurant_id for update;
  if not found then
    raise exception 'restaurant_not_found' using errcode = 'P0002';
  end if;
  if exists (
    select 1 from public.subscription_periods p
    where p.restaurant_id = p_restaurant_id and p.ends_on >= v_today and (p.kind <> 'trial' or p.starts_on > v_today)
  ) then
    raise exception 'period_overlap' using errcode = 'P0001';
  end if;
  select * into v_current from public.subscription_periods p
  where p.restaurant_id = p_restaurant_id and p.starts_on <= v_today and p.ends_on >= v_today;
  if v_current.id is not null then
    v_before := public.subscription_period_json(v_current);
    update public.subscription_periods set ends_on = v_today + p_days - 1, note = coalesce(v_note, note)
    where id = v_current.id
    returning id into v_id;
  else
    insert into public.subscription_periods (restaurant_id, kind, plan, starts_on, ends_on, note, created_by)
    values (p_restaurant_id, 'trial', 'trial', v_today, v_today + p_days - 1, v_note, v_admin.user_id)
    returning id into v_id;
  end if;
  perform public.apply_plan_preset(p_restaurant_id, 'trial');
  perform public.write_admin_audit(v_admin, 'subscription_trial_started', p_restaurant_id, null, null, null, v_before,
    (select public.subscription_period_json(p) from public.subscription_periods p where p.id = v_id), p_ip);
  return v_id;
end
$$;

-- Owner: assign a plan for 1, 3, 6 or 12 months (or to an end date), starting today or the day after the last
-- period ends, optionally with a payment. Starting today cuts the period covering today to end yesterday, or
-- removes it when it started today and has no payments.
create function public.admin_assign_plan(
  p_admin_id uuid, p_restaurant_id uuid, p_plan text, p_kind text, p_starts_on date, p_months int default null,
  p_ends_on date default null, p_monthly_price bigint default null, p_note text default null, p_payment jsonb default null,
  p_ip inet default null
) returns uuid
language plpgsql security definer set search_path = '' as $$
declare
  v_admin public.platform_admins;
  v_today date := public.dhaka_today();
  v_note text := nullif(btrim(coalesce(p_note, '')), '');
  v_price bigint;
  v_last_end date;
  v_ends date;
  v_current public.subscription_periods;
  v_replaced jsonb;
  v_id uuid;
  v_payment_id uuid;
begin
  v_admin := public.admin_actor(p_admin_id, true);
  if p_plan is null or p_plan not in ('starter', 'standard', 'pro', 'custom') then
    raise exception 'invalid_plan' using errcode = '22023';
  end if;
  if p_kind is null or p_kind not in ('paid', 'complimentary') then
    raise exception 'invalid_kind' using errcode = '22023';
  end if;
  if p_kind = 'paid' then
    if p_monthly_price is null or p_monthly_price not between 1 and 100000000 then
      raise exception 'invalid_price' using errcode = '22023';
    end if;
    v_price := p_monthly_price;
  end if;
  if char_length(coalesce(v_note, '')) > 500 then
    raise exception 'invalid_subscription_note' using errcode = '22023';
  end if;
  if (p_months is null) = (p_ends_on is null) or (p_months is not null and p_months not in (1, 3, 6, 12)) then
    raise exception 'invalid_length' using errcode = '22023';
  end if;
  if p_payment is not null and (p_kind <> 'paid' or jsonb_typeof(p_payment) <> 'object') then
    raise exception 'invalid_payment' using errcode = '22023';
  end if;
  perform 1 from public.restaurants r where r.id = p_restaurant_id for update;
  if not found then
    raise exception 'restaurant_not_found' using errcode = 'P0002';
  end if;
  select max(p.ends_on) into v_last_end from public.subscription_periods p where p.restaurant_id = p_restaurant_id;
  if p_starts_on is null
     or not (p_starts_on = v_today or (v_last_end is not null and v_last_end >= v_today and p_starts_on = v_last_end + 1)) then
    raise exception 'invalid_start' using errcode = '22023';
  end if;
  v_ends := case when p_months is not null then (p_starts_on + make_interval(months => p_months))::date - 1 else p_ends_on end;
  if v_ends < p_starts_on or v_ends > p_starts_on + 1830 then
    raise exception 'invalid_length' using errcode = '22023';
  end if;
  if p_starts_on = v_today then
    select * into v_current from public.subscription_periods p
    where p.restaurant_id = p_restaurant_id and p.starts_on <= v_today and p.ends_on >= v_today;
    if v_current.id is not null then
      v_replaced := public.subscription_period_json(v_current);
      if v_current.starts_on < v_today then
        update public.subscription_periods set ends_on = v_today - 1 where id = v_current.id;
      elsif exists (select 1 from public.subscription_payments x where x.period_id = v_current.id) then
        raise exception 'period_overlap' using errcode = 'P0001';
      else
        delete from public.subscription_periods where id = v_current.id;
      end if;
    end if;
  end if;
  begin
    insert into public.subscription_periods (restaurant_id, kind, plan, starts_on, ends_on, monthly_price, note, created_by)
    values (p_restaurant_id, p_kind::public.subscription_kind, p_plan::public.restaurant_plan, p_starts_on, v_ends, v_price,
      v_note, v_admin.user_id)
    returning id into v_id;
  exception when exclusion_violation then
    raise exception 'period_overlap' using errcode = 'P0001';
  end;
  if p_payment is not null then
    v_payment_id := public.subscription_payment_insert(p_restaurant_id, v_id, p_payment, v_admin.user_id);
  end if;
  perform public.apply_plan_preset(p_restaurant_id, p_plan::public.restaurant_plan);
  perform public.write_admin_audit(v_admin, 'subscription_plan_assigned', p_restaurant_id, null, null, null,
    jsonb_build_object('replaced', v_replaced),
    (select public.subscription_period_json(p) from public.subscription_periods p where p.id = v_id)
      || jsonb_build_object('payment', (
        select jsonb_build_object('amount', x.amount, 'method', x.method, 'reference', x.reference)
        from public.subscription_payments x where x.id = v_payment_id)),
    p_ip);
  return v_id;
end
$$;

-- Owner: extend the latest period by days or months, or to a new end date, at any time. When it has already
-- ended, the extension counts from today (the gap is covered). Returns the new end.
create function public.admin_extend_subscription(
  p_admin_id uuid, p_restaurant_id uuid, p_reason text, p_days int default null, p_months int default null,
  p_ends_on date default null, p_ip inet default null
) returns date
language plpgsql security definer set search_path = '' as $$
declare
  v_admin public.platform_admins;
  v_reason text;
  v_today date := public.dhaka_today();
  v_latest public.subscription_periods;
  v_base date;
  v_new date;
begin
  v_admin := public.admin_actor(p_admin_id, true);
  v_reason := public.admin_check_reason(p_reason);
  if num_nonnulls(p_days, p_months, p_ends_on) <> 1
     or (p_days is not null and p_days not between 1 and 366)
     or (p_months is not null and p_months not between 1 and 12) then
    raise exception 'invalid_length' using errcode = '22023';
  end if;
  perform 1 from public.restaurants r where r.id = p_restaurant_id for update;
  if not found then
    raise exception 'restaurant_not_found' using errcode = 'P0002';
  end if;
  select * into v_latest from public.subscription_periods p
  where p.restaurant_id = p_restaurant_id order by p.ends_on desc limit 1;
  if v_latest.id is null then
    raise exception 'no_period' using errcode = 'P0001';
  end if;
  v_base := greatest(v_latest.ends_on, v_today - 1);
  v_new := case
    when p_days is not null then v_base + p_days
    when p_months is not null then (v_base + make_interval(months => p_months))::date
    else p_ends_on
  end;
  if v_new <= v_latest.ends_on or v_new < v_today or v_new > v_today + 1830 then
    raise exception 'invalid_length' using errcode = '22023';
  end if;
  update public.subscription_periods set ends_on = v_new where id = v_latest.id;
  perform public.write_admin_audit(v_admin, 'subscription_extended', p_restaurant_id, null, null, v_reason,
    public.subscription_period_json(v_latest),
    (select public.subscription_period_json(p) from public.subscription_periods p where p.id = v_latest.id), p_ip);
  return v_new;
end
$$;

-- Owner: the period covering today ends today; the expiry rules then apply. Refused while a later period is booked.
create function public.admin_end_subscription(
  p_admin_id uuid, p_restaurant_id uuid, p_reason text, p_ip inet default null
) returns void
language plpgsql security definer set search_path = '' as $$
declare
  v_admin public.platform_admins;
  v_reason text;
  v_today date := public.dhaka_today();
  v_current public.subscription_periods;
begin
  v_admin := public.admin_actor(p_admin_id, true);
  v_reason := public.admin_check_reason(p_reason);
  perform 1 from public.restaurants r where r.id = p_restaurant_id for update;
  if not found then
    raise exception 'restaurant_not_found' using errcode = 'P0002';
  end if;
  select * into v_current from public.subscription_periods p
  where p.restaurant_id = p_restaurant_id and p.starts_on <= v_today and p.ends_on >= v_today;
  if v_current.id is null then
    raise exception 'no_current_period' using errcode = 'P0001';
  end if;
  if exists (select 1 from public.subscription_periods p where p.restaurant_id = p_restaurant_id and p.starts_on > v_today) then
    raise exception 'later_period_exists' using errcode = 'P0001';
  end if;
  update public.subscription_periods set ends_on = v_today where id = v_current.id;
  perform public.write_admin_audit(v_admin, 'subscription_ended', p_restaurant_id, null, null, v_reason,
    public.subscription_period_json(v_current),
    (select public.subscription_period_json(p) from public.subscription_periods p where p.id = v_current.id), p_ip);
end
$$;

-- Owner: record a payment against a period.
create function public.admin_record_subscription_payment(
  p_admin_id uuid, p_period_id uuid, p_amount bigint, p_method text, p_reference text default null,
  p_paid_on date default null, p_note text default null, p_ip inet default null
) returns uuid
language plpgsql security definer set search_path = '' as $$
declare
  v_admin public.platform_admins;
  v_restaurant_id uuid;
  v_id uuid;
begin
  v_admin := public.admin_actor(p_admin_id, true);
  select p.restaurant_id into v_restaurant_id from public.subscription_periods p where p.id = p_period_id;
  if v_restaurant_id is null then
    raise exception 'period_not_found' using errcode = 'P0002';
  end if;
  perform 1 from public.restaurants r where r.id = v_restaurant_id for update;
  v_id := public.subscription_payment_insert(v_restaurant_id, p_period_id,
    jsonb_build_object('amount', p_amount, 'method', p_method, 'reference', p_reference, 'paidOn', p_paid_on, 'note', p_note),
    v_admin.user_id);
  perform public.write_admin_audit(v_admin, 'subscription_payment_recorded', v_restaurant_id, null, null, null, null,
    (select jsonb_build_object('paymentId', x.id, 'periodId', x.period_id, 'amount', x.amount, 'method', x.method,
       'reference', x.reference, 'paidOn', x.paid_on)
     from public.subscription_payments x where x.id = v_id), p_ip);
  return v_id;
end
$$;

-- Owner: correct a payment's amount, method and reference (a reason is required).
create function public.admin_correct_subscription_payment(
  p_admin_id uuid, p_payment_id uuid, p_amount bigint, p_method text, p_reason text, p_reference text default null,
  p_ip inet default null
) returns void
language plpgsql security definer set search_path = '' as $$
declare
  v_admin public.platform_admins;
  v_reason text;
  v_old public.subscription_payments;
  v_reference text := nullif(btrim(coalesce(p_reference, '')), '');
begin
  v_admin := public.admin_actor(p_admin_id, true);
  v_reason := public.admin_check_reason(p_reason);
  select * into v_old from public.subscription_payments where id = p_payment_id for update;
  if not found then
    raise exception 'payment_not_found' using errcode = 'P0002';
  end if;
  if p_amount is null or p_amount not between 1 and 1000000000
     or p_method is null or p_method not in ('cash', 'bkash', 'nagad', 'rocket', 'bank_transfer', 'card', 'other')
     or (v_reference is not null and v_reference !~ '^[A-Za-z0-9 ./_-]{1,60}$') then
    raise exception 'invalid_payment' using errcode = '22023';
  end if;
  update public.subscription_payments
  set amount = p_amount, method = p_method::public.subscription_payment_method, reference = v_reference
  where id = p_payment_id;
  perform public.write_admin_audit(v_admin, 'subscription_payment_corrected', v_old.restaurant_id, null, null, v_reason,
    jsonb_build_object('paymentId', v_old.id, 'amount', v_old.amount, 'method', v_old.method, 'reference', v_old.reference),
    jsonb_build_object('paymentId', v_old.id, 'amount', p_amount, 'method', p_method, 'reference', v_reference), p_ip);
end
$$;

-- Owner: one plan's preset. Restaurants already on the plan keep their limits until a plan is next assigned.
create function public.admin_set_plan_preset(
  p_admin_id uuid, p_plan text, p_max_tables int, p_max_staff int, p_max_dishes int, p_storage_mb int,
  p_ai_imports_per_month int, p_qr_branding_removable boolean, p_reason text, p_monthly_price bigint default null,
  p_ip inet default null
) returns void
language plpgsql security definer set search_path = '' as $$
declare
  v_admin public.platform_admins;
  v_reason text;
  v_before jsonb;
  v_price bigint := p_monthly_price;
begin
  v_admin := public.admin_actor(p_admin_id, true);
  v_reason := public.admin_check_reason(p_reason);
  if p_plan is null or p_plan not in ('trial', 'starter', 'standard', 'pro', 'custom') then
    raise exception 'invalid_plan' using errcode = '22023';
  end if;
  if p_plan = 'trial' then
    v_price := null;
  elsif (v_price is null and p_plan <> 'custom') or (v_price is not null and v_price not between 1 and 100000000) then
    raise exception 'invalid_price' using errcode = '22023';
  end if;
  if coalesce(p_max_tables, 0) not between 1 and 1000 or coalesce(p_max_staff, 0) not between 1 and 500
     or coalesce(p_max_dishes, 0) not between 1 and 5000 or coalesce(p_storage_mb, 0) not between 1 and 100000
     or coalesce(p_ai_imports_per_month, -1) not between 0 and 1000 then
    raise exception 'invalid_limits' using errcode = '22023';
  end if;
  if p_qr_branding_removable is null then
    raise exception 'invalid_branding' using errcode = '22023';
  end if;
  select jsonb_build_object('monthlyPrice', p.monthly_price, 'maxTables', p.max_tables, 'maxStaff', p.max_staff,
    'maxDishes', p.max_dishes, 'storageMb', p.storage_mb, 'aiImportsPerMonth', p.ai_imports_per_month,
    'qrBrandingRemovable', p.qr_branding_removable)
  into v_before
  from public.plan_presets p where p.plan = p_plan::public.restaurant_plan for update;
  update public.plan_presets
  set monthly_price = v_price, max_tables = p_max_tables, max_staff = p_max_staff, max_dishes = p_max_dishes,
      storage_mb = p_storage_mb, ai_imports_per_month = p_ai_imports_per_month,
      qr_branding_removable = p_qr_branding_removable, updated_at = now()
  where plan = p_plan::public.restaurant_plan;
  perform public.write_admin_audit(v_admin, 'plan_preset_updated', null, null, p_plan, v_reason, v_before,
    jsonb_build_object('monthlyPrice', v_price, 'maxTables', p_max_tables, 'maxStaff', p_max_staff,
      'maxDishes', p_max_dishes, 'storageMb', p_storage_mb, 'aiImportsPerMonth', p_ai_imports_per_month,
      'qrBrandingRemovable', p_qr_branding_removable), p_ip);
end
$$;

-- Owner: trial length for new sign-ups and how restaurants reach Servdeck to renew.
create function public.admin_set_subscription_settings(
  p_admin_id uuid, p_trial_days int, p_renew_phone text, p_renew_whatsapp text, p_renew_bkash text, p_reason text,
  p_ip inet default null
) returns void
language plpgsql security definer set search_path = '' as $$
declare
  v_admin public.platform_admins;
  v_reason text;
  v_phone text := btrim(coalesce(p_renew_phone, ''));
  v_whatsapp text := btrim(coalesce(p_renew_whatsapp, ''));
  v_bkash text := btrim(coalesce(p_renew_bkash, ''));
  v_before jsonb;
begin
  v_admin := public.admin_actor(p_admin_id, true);
  v_reason := public.admin_check_reason(p_reason);
  if p_trial_days is null or p_trial_days not between 1 and 90 then
    raise exception 'invalid_trial_days' using errcode = '22023';
  end if;
  if v_phone !~ '^[0-9+ -]{0,40}$' or v_whatsapp !~ '^[0-9+ -]{0,40}$' or v_bkash !~ '^[0-9+ -]{0,40}$' then
    raise exception 'invalid_contact' using errcode = '22023';
  end if;
  select jsonb_build_object('trialDays', s.trial_days, 'renewPhone', s.renew_phone, 'renewWhatsapp', s.renew_whatsapp,
    'renewBkash', s.renew_bkash)
  into v_before
  from public.platform_settings s where s.id for update;
  update public.platform_settings
  set trial_days = p_trial_days, renew_phone = v_phone, renew_whatsapp = v_whatsapp, renew_bkash = v_bkash, updated_at = now()
  where id;
  perform public.write_admin_audit(v_admin, 'subscription_settings_updated', null, null, null, v_reason, v_before,
    jsonb_build_object('trialDays', p_trial_days, 'renewPhone', v_phone, 'renewWhatsapp', v_whatsapp, 'renewBkash', v_bkash),
    p_ip);
end
$$;

-- Reads ------------------------------------------------------------------------------------------------------
create function public.admin_get_plans() returns jsonb
language sql stable security definer set search_path = '' as $$
  select jsonb_build_object(
    'presets', (
      select jsonb_agg(jsonb_build_object(
        'plan', p.plan, 'monthlyPrice', p.monthly_price, 'maxTables', p.max_tables, 'maxStaff', p.max_staff,
        'maxDishes', p.max_dishes, 'storageMb', p.storage_mb, 'aiImportsPerMonth', p.ai_imports_per_month,
        'qrBrandingRemovable', p.qr_branding_removable, 'updatedAt', p.updated_at)
        order by array_position(array['trial', 'starter', 'standard', 'pro', 'custom'], p.plan::text))
      from public.plan_presets p),
    'trialDays', s.trial_days,
    'renewPhone', s.renew_phone,
    'renewWhatsapp', s.renew_whatsapp,
    'renewBkash', s.renew_bkash)
  from public.platform_settings s
  where s.id
$$;

create function public.admin_restaurant_subscription(p_restaurant_id uuid) returns jsonb
language sql stable security definer set search_path = '' as $$
  select jsonb_build_object(
    'restaurantId', r.id, 'name', r.name, 'status', r.status, 'plan', r.plan, 'kind', r.subscription_kind,
    'endsOn', r.subscription_ends_on, 'today', t.today,
    'phase', public.subscription_phase(r.subscription_ends_on, t.today),
    'qrBrandingRemovable', r.qr_branding_removable,
    'limits', jsonb_build_object('maxTables', r.max_tables, 'maxStaff', r.max_staff, 'maxDishes', r.max_dishes,
      'storageMb', r.storage_mb, 'aiImportsPerMonth', r.ai_imports_per_month),
    'periods', coalesce((
      select jsonb_agg(public.subscription_period_json(p) || jsonb_build_object(
        'createdAt', p.created_at, 'createdBy', u.email,
        'paid', coalesce((select sum(x.amount) from public.subscription_payments x where x.period_id = p.id), 0))
        order by p.starts_on desc)
      from public.subscription_periods p
      left join auth.users u on u.id = p.created_by
      where p.restaurant_id = r.id), '[]'::jsonb),
    'payments', coalesce((
      select jsonb_agg(jsonb_build_object(
        'id', x.id, 'periodId', x.period_id, 'amount', x.amount, 'method', x.method, 'reference', x.reference,
        'paidOn', x.paid_on, 'note', x.note, 'recordedBy', u.email, 'createdAt', x.created_at)
        order by x.paid_on desc, x.created_at desc)
      from public.subscription_payments x
      left join auth.users u on u.id = x.recorded_by
      where x.restaurant_id = r.id), '[]'::jsonb))
  from public.restaurants r
  cross join (select public.dhaka_today() as today) t
  where r.id = p_restaurant_id
$$;

-- Managers: their own restaurant's plan, periods and payments (no admin notes), and how to renew.
create function public.get_my_subscription(p_restaurant_id uuid) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
begin
  perform public.acting_staff_id(p_restaurant_id, array['manager']::public.staff_role[]);
  return (
    select jsonb_build_object(
      'plan', r.plan, 'kind', r.subscription_kind, 'endsOn', r.subscription_ends_on, 'today', t.today,
      'phase', public.subscription_phase(r.subscription_ends_on, t.today),
      'periods', coalesce((
        select jsonb_agg(jsonb_build_object('id', p.id, 'kind', p.kind, 'plan', p.plan, 'startsOn', p.starts_on,
          'endsOn', p.ends_on, 'monthlyPrice', p.monthly_price) order by p.starts_on desc)
        from public.subscription_periods p where p.restaurant_id = r.id), '[]'::jsonb),
      'payments', coalesce((
        select jsonb_agg(jsonb_build_object('id', x.id, 'periodId', x.period_id, 'amount', x.amount, 'method', x.method,
          'reference', x.reference, 'paidOn', x.paid_on) order by x.paid_on desc, x.created_at desc)
        from public.subscription_payments x where x.restaurant_id = r.id), '[]'::jsonb),
      'contact', (
        select jsonb_build_object('phone', nullif(s.renew_phone, ''), 'whatsapp', nullif(s.renew_whatsapp, ''),
          'bkash', nullif(s.renew_bkash, ''))
        from public.platform_settings s where s.id))
    from public.restaurants r
    cross join (select public.dhaka_today() as today) t
    where r.id = p_restaurant_id);
end
$$;
revoke execute on function public.get_my_subscription(uuid) from public, anon;
grant execute on function public.get_my_subscription(uuid) to authenticated;

-- Guests: the menu says ordering is paused while the subscription is paused. Both table and counter menu reads are
-- kept under *_base names and wrapped (as 20261201000220 does), so their bodies are not copied here.
alter function public.get_menu_by_qr(text) rename to get_menu_by_qr_base;
revoke execute on function public.get_menu_by_qr_base(text) from public, anon, authenticated, service_role;
create function public.get_menu_by_qr(p_code text) returns jsonb
language sql stable security definer set search_path = '' as $$
  select case
    when x.m is null then null
    when public.subscription_allows_orders((x.m->'restaurant'->>'id')::uuid) then x.m
    else jsonb_set(x.m, '{restaurant,orderingPaused}', 'true'::jsonb)
  end
  from (select public.get_menu_by_qr_base(p_code) as m) x
$$;
revoke execute on function public.get_menu_by_qr(text) from public;
grant execute on function public.get_menu_by_qr(text) to anon, authenticated;

alter function public.get_menu_by_counter_qr(text) rename to get_menu_by_counter_qr_base;
revoke execute on function public.get_menu_by_counter_qr_base(text) from public, anon, authenticated, service_role;
create function public.get_menu_by_counter_qr(p_code text) returns jsonb
language sql stable security definer set search_path = '' as $$
  select case
    when x.m is null then null
    when public.subscription_allows_orders((x.m->'restaurant'->>'id')::uuid) then x.m
    else jsonb_set(x.m, '{restaurant,orderingPaused}', 'true'::jsonb)
  end
  from (select public.get_menu_by_counter_qr_base(p_code) as m) x
$$;
revoke execute on function public.get_menu_by_counter_qr(text) from public;
grant execute on function public.get_menu_by_counter_qr(text) to anon, authenticated;

-- "Limit overrides" keep working with the new plans. Same body as 20261130000150 apart from the plan list.
create or replace function public.admin_set_restaurant_limits(
  p_admin_id uuid, p_restaurant_id uuid, p_plan text, p_max_tables int, p_max_staff int, p_max_dishes int,
  p_storage_mb int, p_ai_imports_per_month int, p_reason text, p_ip inet default null
) returns void
language plpgsql security definer set search_path = '' as $$
declare
  v_admin public.platform_admins;
  v_reason text;
  v_before jsonb;
begin
  v_admin := public.admin_actor(p_admin_id, true);
  v_reason := public.admin_check_reason(p_reason);
  if p_plan is null or p_plan not in ('trial', 'starter', 'standard', 'pro', 'custom', 'free') then
    raise exception 'invalid_plan' using errcode = '22023';
  end if;
  if coalesce(p_max_tables, 0) not between 1 and 1000 or coalesce(p_max_staff, 0) not between 1 and 500
     or coalesce(p_max_dishes, 0) not between 1 and 5000 or coalesce(p_storage_mb, 0) not between 1 and 100000
     or coalesce(p_ai_imports_per_month, -1) not between 0 and 1000 then
    raise exception 'invalid_limits' using errcode = '22023';
  end if;
  select jsonb_build_object('plan', r.plan, 'maxTables', r.max_tables, 'maxStaff', r.max_staff,
    'maxDishes', r.max_dishes, 'storageMb', r.storage_mb, 'aiImportsPerMonth', r.ai_imports_per_month)
  into v_before
  from public.restaurants r where r.id = p_restaurant_id for update;
  if v_before is null then
    raise exception 'restaurant_not_found' using errcode = 'P0002';
  end if;
  update public.restaurants
  set plan = p_plan::public.restaurant_plan, max_tables = p_max_tables, max_staff = p_max_staff,
      max_dishes = p_max_dishes, storage_mb = p_storage_mb, ai_imports_per_month = p_ai_imports_per_month
  where id = p_restaurant_id;
  perform public.write_admin_audit(v_admin, 'restaurant_limits_updated', p_restaurant_id, null, null, v_reason, v_before,
    jsonb_build_object('plan', p_plan, 'maxTables', p_max_tables, 'maxStaff', p_max_staff, 'maxDishes', p_max_dishes,
      'storageMb', p_storage_mb, 'aiImportsPerMonth', p_ai_imports_per_month), p_ip);
end
$$;

revoke execute on function
  public.admin_start_trial(uuid, uuid, int, text, inet),
  public.admin_assign_plan(uuid, uuid, text, text, date, int, date, bigint, text, jsonb, inet),
  public.admin_extend_subscription(uuid, uuid, text, int, int, date, inet),
  public.admin_end_subscription(uuid, uuid, text, inet),
  public.admin_record_subscription_payment(uuid, uuid, bigint, text, text, date, text, inet),
  public.admin_correct_subscription_payment(uuid, uuid, bigint, text, text, text, inet),
  public.admin_set_plan_preset(uuid, text, int, int, int, int, int, boolean, text, bigint, inet),
  public.admin_set_subscription_settings(uuid, int, text, text, text, text, inet),
  public.admin_get_plans(),
  public.admin_restaurant_subscription(uuid)
from public, anon, authenticated;
grant execute on function
  public.admin_start_trial(uuid, uuid, int, text, inet),
  public.admin_assign_plan(uuid, uuid, text, text, date, int, date, bigint, text, jsonb, inet),
  public.admin_extend_subscription(uuid, uuid, text, int, int, date, inet),
  public.admin_end_subscription(uuid, uuid, text, inet),
  public.admin_record_subscription_payment(uuid, uuid, bigint, text, text, date, text, inet),
  public.admin_correct_subscription_payment(uuid, uuid, bigint, text, text, text, inet),
  public.admin_set_plan_preset(uuid, text, int, int, int, int, int, boolean, text, bigint, inet),
  public.admin_set_subscription_settings(uuid, int, text, text, text, text, inet),
  public.admin_get_plans(),
  public.admin_restaurant_subscription(uuid)
to service_role;
