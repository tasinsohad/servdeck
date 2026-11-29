-- Launch part 1: Bangla staff screens. Each staff member may choose a language (null = the restaurant's default),
-- and the manager sets the restaurant default. Push notifications are written in each recipient's language.

alter table public.restaurants
  add column staff_lang text not null default 'en' check (staff_lang in ('en', 'bn'));
grant update (staff_lang) on public.restaurants to authenticated;

alter table public.staff
  add column lang text check (lang in ('en', 'bn'));
-- No column grant on staff.lang: staff change their own through set_my_language().

create function public.set_my_language(p_lang text) returns void
language plpgsql security definer set search_path = '' as $$
declare
  v_restaurant_id uuid;
  v_staff_id uuid;
begin
  if p_lang is not null and p_lang not in ('en', 'bn') then
    raise exception 'invalid_language' using errcode = '22023';
  end if;
  select s.restaurant_id into v_restaurant_id from public.staff s where s.user_id = auth.uid();
  if v_restaurant_id is null then
    raise exception 'not_staff' using errcode = '42501';
  end if;
  -- Active staff of an active restaurant only (suspension-aware), any role.
  v_staff_id := public.acting_staff_id(v_restaurant_id, array['manager', 'kitchen', 'waiter']::public.staff_role[]);
  update public.staff set lang = p_lang where id = v_staff_id;
end
$$;
revoke execute on function public.set_my_language(text) from public, anon, service_role;
grant execute on function public.set_my_language(text) to authenticated;

-- Same body as 20261129000200_review_fixes.sql apart from 'lang' in each row.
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
