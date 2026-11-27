-- Safety net for 20261130000155: any insert into orders that does not name an order number (fixtures, future
-- code paths) takes the restaurant's next one from the same counter. place_order sets it itself, so this
-- never fires for it.
create function public.orders_assign_order_no()
returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if new.order_no is null then
    insert into public.order_counters (restaurant_id, last_no) values (new.restaurant_id, 1)
    on conflict (restaurant_id) do update set last_no = public.order_counters.last_no + 1
    returning last_no into new.order_no;
  end if;
  return new;
end
$$;
revoke execute on function public.orders_assign_order_no() from public, anon, authenticated, service_role;

create trigger orders_assign_order_no
  before insert on public.orders
  for each row execute function public.orders_assign_order_no();
