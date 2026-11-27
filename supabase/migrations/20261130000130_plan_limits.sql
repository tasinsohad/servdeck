-- Servdeck Plan 6: plan limits hold whichever path adds rows (manager RLS writes, the server's staff insert, batch
-- inserts, switching a row back on), and an admin's ordering lock holds against the manager's Settings.
-- Errors: P0001 limit_tables | limit_staff | limit_dishes with detail = the limit (src/lib/limits.ts words them).
-- An advisory lock per restaurant and kind makes concurrent requests take turns, so two cannot both take the last
-- place. Rows inserted earlier in the same statement are visible here, so a batch is counted row by row.

create function public.enforce_table_limit() returns trigger
language plpgsql security definer set search_path = '' as $$
declare
  v_max int;
  v_count int;
begin
  -- Only a row that starts counting: a new active table, or one switched back on.
  if tg_op = 'UPDATE' then
    if old.active or not new.active then
      return new;
    end if;
  elsif not new.active then
    return new;
  end if;
  perform pg_advisory_xact_lock(hashtextextended('servdeck:limit:tables:' || new.restaurant_id::text, 0));
  select r.max_tables into v_max from public.restaurants r where r.id = new.restaurant_id;
  select count(*) into v_count from public.tables t
  where t.restaurant_id = new.restaurant_id and t.active and t.id <> new.id;
  if v_count >= v_max then
    raise exception 'limit_tables' using errcode = 'P0001', detail = v_max::text;
  end if;
  return new;
end
$$;

create function public.enforce_staff_limit() returns trigger
language plpgsql security definer set search_path = '' as $$
declare
  v_max int;
  v_count int;
begin
  if tg_op = 'UPDATE' then
    if old.active or not new.active then
      return new;
    end if;
  elsif not new.active then
    return new;
  end if;
  perform pg_advisory_xact_lock(hashtextextended('servdeck:limit:staff:' || new.restaurant_id::text, 0));
  select r.max_staff into v_max from public.restaurants r where r.id = new.restaurant_id;
  select count(*) into v_count from public.staff s
  where s.restaurant_id = new.restaurant_id and s.active and s.id <> new.id;
  if v_count >= v_max then
    raise exception 'limit_staff' using errcode = 'P0001', detail = v_max::text;
  end if;
  return new;
end
$$;

create function public.enforce_dish_limit() returns trigger
language plpgsql security definer set search_path = '' as $$
declare
  v_max int;
  v_count int;
begin
  perform pg_advisory_xact_lock(hashtextextended('servdeck:limit:dishes:' || new.restaurant_id::text, 0));
  select r.max_dishes into v_max from public.restaurants r where r.id = new.restaurant_id;
  select count(*) into v_count from public.menu_items i where i.restaurant_id = new.restaurant_id;
  if v_count >= v_max then
    raise exception 'limit_dishes' using errcode = 'P0001', detail = v_max::text;
  end if;
  return new;
end
$$;

-- Staff sessions (auth.uid() set) cannot resume ordering an admin locked; admin RPCs run as the service role
-- (no auth.uid()) and change both columns together.
create function public.keep_ordering_lock() returns trigger
language plpgsql set search_path = '' as $$
begin
  if auth.uid() is not null and old.ordering_locked
     and (new.ordering_paused is distinct from old.ordering_paused
          or new.ordering_locked is distinct from old.ordering_locked) then
    raise exception 'ordering_locked' using errcode = 'P0001';
  end if;
  return new;
end
$$;

revoke execute on function
  public.enforce_table_limit(),
  public.enforce_staff_limit(),
  public.enforce_dish_limit(),
  public.keep_ordering_lock()
from public, anon, authenticated, service_role;

create trigger tables_enforce_limit before insert or update of active on public.tables
  for each row execute function public.enforce_table_limit();
create trigger staff_enforce_limit before insert or update of active on public.staff
  for each row execute function public.enforce_staff_limit();
create trigger menu_items_enforce_limit before insert on public.menu_items
  for each row execute function public.enforce_dish_limit();
create trigger restaurants_keep_ordering_lock before update on public.restaurants
  for each row execute function public.keep_ordering_lock();
