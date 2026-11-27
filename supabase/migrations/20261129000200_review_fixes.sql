-- Servdeck Plan 4 final-review fixes.
--   1. "On shift" is cleared every morning (05:00 Asia/Dhaka), so a waiter who forgot to switch off does not
--      keep receiving help-call pushes the next day.
--   2. Help calls fall back to the managers when no on-shift waiter has a push subscription (not only when
--      nobody is on shift): a waiter on shift whose phone has no notifications cannot hear the call.

-- Internal: everyone goes off shift. Called by pg_cron only.
create function public.reset_shifts()
returns int
language plpgsql security definer set search_path = '' as $$
declare
  v_count int;
begin
  update public.staff set on_shift = false where on_shift;
  get diagnostics v_count = row_count;
  return v_count;
end
$$;
revoke execute on function public.reset_shifts() from public, anon, authenticated, service_role;

-- pg_cron runs in UTC: 23:00 UTC is 05:00 in Dhaka (UTC+6, no daylight saving). Re-scheduling a name replaces it.
select cron.schedule('servdeck-reset-shifts', '0 23 * * *', 'select public.reset_shifts()');

-- Same signature and grants as before. floor = active waiters on shift who have a subscription, else every
-- active manager; waiters = active waiters on shift.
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
    select s.id from public.staff s
    where s.restaurant_id = p_restaurant_id and s.active and s.role = 'waiter' and s.on_shift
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

comment on function public.set_my_on_shift(boolean) is
  'Any active staff member switches their own on-shift flag. Managers cannot yet change anyone else''s; everyone is reset to off shift at 05:00 Asia/Dhaka.';
