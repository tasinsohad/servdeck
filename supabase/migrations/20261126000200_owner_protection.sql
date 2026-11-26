-- The account that created a restaurant is its owner. Nobody using the app can deactivate
-- or demote the owner; only the service role (no auth.uid()) can.
alter table public.staff add column is_owner boolean not null default false;

-- Owners are the only staff rows created without a phone number.
update public.staff set is_owner = true where phone is null and role = 'manager';

create unique index staff_one_owner_per_restaurant on public.staff (restaurant_id) where is_owner;

create or replace function public.create_restaurant_with_manager(
  p_restaurant_name text, p_slug text, p_manager_name text
) returns uuid
language plpgsql security definer set search_path = '' as $$
declare
  v_restaurant_id uuid;
begin
  if auth.uid() is null then
    raise exception 'not authenticated';
  end if;
  if exists (select 1 from public.staff where user_id = auth.uid()) then
    raise exception 'user already belongs to a restaurant';
  end if;
  insert into public.restaurants (name, slug)
    values (p_restaurant_name, p_slug)
    returning id into v_restaurant_id;
  insert into public.staff (restaurant_id, user_id, name, role, is_owner)
    values (v_restaurant_id, auth.uid(), p_manager_name, 'manager', true);
  return v_restaurant_id;
end
$$;
revoke execute on function public.create_restaurant_with_manager(text, text, text) from public, anon;
grant execute on function public.create_restaurant_with_manager(text, text, text) to authenticated;

create function public.protect_restaurant_owner() returns trigger
language plpgsql set search_path = '' as $$
begin
  if auth.uid() is not null then
    if old.is_owner and (new.active is distinct from old.active or new.role is distinct from old.role) then
      raise exception 'the restaurant owner cannot be deactivated or demoted';
    end if;
    if new.is_owner is distinct from old.is_owner then
      raise exception 'the restaurant owner cannot be deactivated or demoted';
    end if;
  end if;
  return new;
end
$$;

create trigger staff_protect_owner before update on public.staff
  for each row execute function public.protect_restaurant_owner();
