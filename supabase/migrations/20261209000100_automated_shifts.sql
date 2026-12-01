-- Automated waiter shift schedules (per restaurant default + per waiter override) with manual absent toggle.

alter table public.restaurants
  add column default_shift_start time,
  add column default_shift_end time,
  add constraint restaurants_shift_pair check (
    (default_shift_start is null) = (default_shift_end is null)
    and (default_shift_start is null or default_shift_start <> default_shift_end)
  );

alter table public.staff
  add column shift_start time,
  add column shift_end time,
  add column shift_override text check (shift_override is null or shift_override in ('on', 'off')),
  add column shift_override_until timestamptz,
  add constraint staff_shift_pair check (
    (shift_start is null) = (shift_end is null)
    and (shift_start is null or shift_start <> shift_end)
  );

create function public.is_in_shift_window(p_start time, p_end time, p_at timestamptz default now())
returns boolean
language sql stable set search_path = '' as $$
  select case
    when p_start is null or p_end is null or p_start = p_end then false
    when p_start < p_end then
      (p_at at time zone 'Asia/Dhaka')::time >= p_start
      and (p_at at time zone 'Asia/Dhaka')::time < p_end
    else
      (p_at at time zone 'Asia/Dhaka')::time >= p_start
      or (p_at at time zone 'Asia/Dhaka')::time < p_end
  end
$$;

create function public.next_dhaka_time(p_time time, p_at timestamptz default now())
returns timestamptz
language sql stable set search_path = '' as $$
  select case
    when (((p_at at time zone 'Asia/Dhaka')::date + p_time) at time zone 'Asia/Dhaka') > p_at
      then ((p_at at time zone 'Asia/Dhaka')::date + p_time) at time zone 'Asia/Dhaka'
    else (((p_at at time zone 'Asia/Dhaka')::date + 1 + p_time) at time zone 'Asia/Dhaka')
  end
$$;

create function public.effective_waiter_on_shift(p_staff public.staff, p_rest public.restaurants, p_at timestamptz default now())
returns boolean
language plpgsql stable set search_path = '' as $$
declare
  v_start time;
  v_end time;
begin
  if not p_staff.active or p_staff.role <> 'waiter' then
    return false;
  end if;
  if p_staff.shift_override is not null and (p_staff.shift_override_until is null or p_staff.shift_override_until > p_at) then
    return p_staff.shift_override = 'on';
  end if;
  v_start := coalesce(p_staff.shift_start, p_rest.default_shift_start);
  v_end := coalesce(p_staff.shift_end, p_rest.default_shift_end);
  if v_start is not null and v_end is not null then
    return public.is_in_shift_window(v_start, v_end, p_at);
  end if;
  return p_staff.on_shift;
end
$$;

-- Internal: apply manual shift toggle to a single waiter, preserving schedule-aware overrides.
create function public.apply_manual_shift_toggle(p_staff_id uuid, p_on_shift boolean, p_at timestamptz default now())
returns void
language plpgsql security definer set search_path = '' as $$
declare
  v_staff public.staff%rowtype;
  v_rest public.restaurants%rowtype;
  v_start time;
  v_end time;
  v_scheduled boolean;
  v_override text := null;
  v_until timestamptz := null;
begin
  select s.* into v_staff from public.staff s where s.id = p_staff_id for update;
  if not found then
    raise exception 'staff_not_found' using errcode = 'P0002';
  end if;
  select r.* into v_rest from public.restaurants r where r.id = v_staff.restaurant_id;

  v_start := coalesce(v_staff.shift_start, v_rest.default_shift_start);
  v_end := coalesce(v_staff.shift_end, v_rest.default_shift_end);

  if v_start is not null and v_end is not null then
    v_scheduled := public.is_in_shift_window(v_start, v_end, p_at);
    if p_on_shift <> v_scheduled then
      v_override := case when p_on_shift then 'on' else 'off' end;
      if p_on_shift then
        v_until := least(public.next_dhaka_time(v_start, p_at), public.next_dhaka_time('05:00:00'::time, p_at));
      else
        v_until := public.next_dhaka_time(v_end, p_at);
      end if;
    end if;
  end if;

  update public.staff
  set on_shift = p_on_shift,
      shift_override = v_override,
      shift_override_until = v_until
  where id = p_staff_id;
end
$$;
revoke execute on function public.apply_manual_shift_toggle(uuid, boolean, timestamptz) from public, anon, authenticated, service_role;

-- Waiter / any active staff member toggles their own on-shift state (e.g. absent today).
create or replace function public.set_my_on_shift(p_on_shift boolean)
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
  perform public.apply_manual_shift_toggle(v_staff_id, p_on_shift, now());
end
$$;
revoke execute on function public.set_my_on_shift(boolean) from public, anon, service_role;
grant execute on function public.set_my_on_shift(boolean) to authenticated;

-- Waiter updates their own automated shift window (null/null resets to the restaurant default).
create function public.set_my_shift_schedule(p_start time, p_end time)
returns void
language plpgsql security definer set search_path = '' as $$
declare
  v_restaurant_id uuid;
  v_staff_id uuid;
  v_rest public.restaurants%rowtype;
  v_staff public.staff%rowtype;
begin
  if (p_start is null) <> (p_end is null) or (p_start is not null and p_start = p_end) then
    raise exception 'invalid_shift_time' using errcode = '22023';
  end if;
  select s.restaurant_id into v_restaurant_id from public.staff s where s.user_id = auth.uid();
  if v_restaurant_id is null then
    raise exception 'not_allowed' using errcode = '42501';
  end if;
  v_staff_id := public.acting_staff_id(v_restaurant_id, array['waiter']::public.staff_role[]);
  select * into v_rest from public.restaurants where id = v_restaurant_id;

  update public.staff
  set shift_start = p_start,
      shift_end = p_end,
      shift_override = null,
      shift_override_until = null
  where id = v_staff_id
  returning * into v_staff;

  update public.staff
  set on_shift = public.effective_waiter_on_shift(v_staff, v_rest, now())
  where id = v_staff_id;
end
$$;
revoke execute on function public.set_my_shift_schedule(time, time) from public, anon, service_role;
grant execute on function public.set_my_shift_schedule(time, time) to authenticated;

-- Manager updates a waiter's shift schedule and/or toggles them on/off (e.g. waiter absent).
create function public.set_staff_shift(
  p_staff_id uuid,
  p_on_shift boolean default null,
  p_start time default null,
  p_end time default null,
  p_update_schedule boolean default false
)
returns void
language plpgsql security definer set search_path = '' as $$
declare
  v_staff public.staff%rowtype;
  v_rest public.restaurants%rowtype;
begin
  if p_update_schedule and ((p_start is null) <> (p_end is null) or (p_start is not null and p_start = p_end)) then
    raise exception 'invalid_shift_time' using errcode = '22023';
  end if;
  select * into v_staff from public.staff where id = p_staff_id for update;
  if not found or v_staff.role <> 'waiter' then
    raise exception 'staff_not_found' using errcode = 'P0002';
  end if;
  perform public.acting_staff_id(v_staff.restaurant_id, array['manager']::public.staff_role[]);
  select * into v_rest from public.restaurants where id = v_staff.restaurant_id;

  if p_update_schedule then
    update public.staff
    set shift_start = p_start,
        shift_end = p_end,
        shift_override = null,
        shift_override_until = null
    where id = p_staff_id
    returning * into v_staff;

    update public.staff
    set on_shift = public.effective_waiter_on_shift(v_staff, v_rest, now())
    where id = p_staff_id;
  end if;

  if p_on_shift is not null then
    perform public.apply_manual_shift_toggle(p_staff_id, p_on_shift, now());
  end if;
end
$$;
revoke execute on function public.set_staff_shift(uuid, boolean, time, time, boolean) from public, anon, service_role;
grant execute on function public.set_staff_shift(uuid, boolean, time, time, boolean) to authenticated;

-- Manager sets the restaurant-wide default waiter shift window and immediately syncs waiters using that default.
create function public.set_restaurant_default_shift(p_start time, p_end time)
returns void
language plpgsql security definer set search_path = '' as $$
declare
  v_restaurant_id uuid;
  v_rest public.restaurants%rowtype;
begin
  if (p_start is null) <> (p_end is null) or (p_start is not null and p_start = p_end) then
    raise exception 'invalid_shift_time' using errcode = '22023';
  end if;
  select s.restaurant_id into v_restaurant_id from public.staff s where s.user_id = auth.uid();
  if v_restaurant_id is null then
    raise exception 'not_allowed' using errcode = '42501';
  end if;
  perform public.acting_staff_id(v_restaurant_id, array['manager']::public.staff_role[]);

  update public.restaurants
  set default_shift_start = p_start,
      default_shift_end = p_end
  where id = v_restaurant_id
  returning * into v_rest;

  update public.staff s
  set shift_override = null,
      shift_override_until = null,
      on_shift = case
        when p_start is not null then public.is_in_shift_window(p_start, p_end, now())
        else s.on_shift
      end
  where s.restaurant_id = v_restaurant_id
    and s.role = 'waiter'
    and s.active
    and s.shift_start is null;
end
$$;
revoke execute on function public.set_restaurant_default_shift(time, time) from public, anon, service_role;
grant execute on function public.set_restaurant_default_shift(time, time) to authenticated;

-- Syncs scheduled waiter shifts every minute and expires manual overrides once their shift boundary passes.
create function public.sync_scheduled_shifts()
returns int
language plpgsql security definer set search_path = '' as $$
declare
  v_count int := 0;
begin
  update public.staff
  set shift_override = null,
      shift_override_until = null
  where shift_override is not null
    and shift_override_until is not null
    and shift_override_until <= now();

  with desired as (
    select s.id, public.effective_waiter_on_shift(s, r, now()) as should_be_on
    from public.staff s
    join public.restaurants r on r.id = s.restaurant_id
    where s.role = 'waiter'
      and s.active
      and r.status = 'active'
      and (s.shift_start is not null or r.default_shift_start is not null or s.shift_override is not null)
  )
  update public.staff s
  set on_shift = d.should_be_on
  from desired d
  where s.id = d.id and s.on_shift is distinct from d.should_be_on;

  get diagnostics v_count = row_count;
  return v_count;
end
$$;
revoke execute on function public.sync_scheduled_shifts() from public, anon, authenticated, service_role;

-- Update 05:00 reset_shifts(): unscheduled waiters still reset off; scheduled waiters stay synced to their hours.
create or replace function public.reset_shifts()
returns int
language plpgsql security definer set search_path = '' as $$
declare
  v_count int;
begin
  update public.staff s
  set on_shift = false,
      shift_override = null,
      shift_override_until = null
  from public.restaurants r
  where r.id = s.restaurant_id
    and s.on_shift
    and s.shift_start is null
    and r.default_shift_start is null;
  get diagnostics v_count = row_count;
  perform public.sync_scheduled_shifts();
  return v_count;
end
$$;
revoke execute on function public.reset_shifts() from public, anon, authenticated, service_role;

select cron.schedule('servdeck-sync-shifts', '* * * * *', 'select public.sync_scheduled_shifts()');

-- Keep push delivery instant at shift boundaries using effective_waiter_on_shift().
create or replace function public.push_recipients(p_restaurant_id uuid, p_audience text)
returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare
  v_result jsonb;
begin
  if p_audience is null or p_audience not in ('floor', 'waiters') then
    raise exception 'invalid_audience' using errcode = '22023';
  end if;
  with waiters as (
    select s.id
    from public.staff s
    join public.restaurants r on r.id = s.restaurant_id
    where s.restaurant_id = p_restaurant_id
      and public.effective_waiter_on_shift(s, r, now())
  ), reachable as (
    select w.id from waiters w
    where exists (select 1 from public.push_subscriptions p where p.staff_id = w.id and p.restaurant_id = p_restaurant_id)
  ), chosen as (
    select w.id from waiters w
    union all
    select s.id from public.staff s
    where p_audience = 'floor' and not exists (select 1 from reachable)
      and s.restaurant_id = p_restaurant_id and s.active and s.role = 'manager'
  )
  select coalesce(jsonb_agg(jsonb_build_object(
    'id', p.id, 'endpoint', p.endpoint, 'p256dh', p.p256dh, 'auth', p.auth,
    'lang', coalesce(st.lang, r.staff_lang)
  ) order by p.created_at, p.id), '[]'::jsonb)
  into v_result
  from public.push_subscriptions p
  join chosen c on c.id = p.staff_id
  join public.staff st on st.id = p.staff_id
  join public.restaurants r on r.id = p.restaurant_id
  where p.restaurant_id = p_restaurant_id and r.status = 'active';
  return v_result;
end
$$;
revoke execute on function public.push_recipients(uuid, text) from public, anon, authenticated;
grant execute on function public.push_recipients(uuid, text) to service_role;

grant select (
  id, restaurant_id, user_id, name, role, phone, active,
  must_change_password, is_owner, on_shift, created_at, lang,
  shift_start, shift_end, shift_override, shift_override_until
) on public.staff to authenticated;
