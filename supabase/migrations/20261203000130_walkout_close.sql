-- Launch part 2, Take payment: walk-outs. Guests who ate and left without paying leave a tab with served orders.
-- close_session_unpaid refuses such a tab (tab_has_payable_orders) and close_session (paid, no bill) is no longer
-- callable by staff, so a manager closes it here, unpaid, with a reason. No bill is made (nothing was paid).

-- Why a tab was closed without payment (walk-outs only; null otherwise). table_sessions has a table-wide SELECT grant
-- for authenticated, so staff read it; nobody writes it except close_session_walkout.
alter table public.table_sessions
  add column unpaid_reason text check (char_length(unpaid_reason) between 3 and 140);

create function public.close_session_walkout(p_session_id uuid, p_reason text)
returns void
language plpgsql security definer set search_path = '' as $$
declare
  v_restaurant_id uuid;
  v_status public.session_status;
  v_staff_id uuid;
  v_reason text := btrim(coalesce(p_reason, ''));
begin
  select s.restaurant_id, s.status into v_restaurant_id, v_status
  from public.table_sessions s where s.id = p_session_id for update;
  if v_restaurant_id is null then
    raise exception 'tab_not_found' using errcode = 'P0002';
  end if;
  v_staff_id := public.acting_staff_id(v_restaurant_id, array['manager']::public.staff_role[]);
  if v_status <> 'open' then
    raise exception 'tab_not_open' using errcode = 'P0001';
  end if;
  -- Nothing may still be on its way: the kitchen would keep cooking for a closed table.
  if exists (
    select 1 from public.orders o
    where o.session_id = p_session_id and o.status in ('pending_confirm', 'placed', 'accepted', 'ready')
  ) then
    raise exception 'tab_has_active_orders' using errcode = 'P0001';
  end if;
  if char_length(v_reason) not between 3 and 140 then
    raise exception 'invalid_walkout_reason' using errcode = 'P0001';
  end if;
  update public.table_sessions
  set status = 'closed', paid = false, closed_at = now(), closed_by = v_staff_id, unpaid_reason = v_reason
  where id = p_session_id;
  update public.help_calls set status = 'cancelled', done_at = now()
  where session_id = p_session_id and status in ('open', 'claimed');
end
$$;
revoke execute on function public.close_session_walkout(uuid, text) from public, anon;
grant execute on function public.close_session_walkout(uuid, text) to authenticated;

-- Nothing calls the old paid close any more (staff pay through pay_bill).
revoke execute on function public.close_session(uuid) from service_role;
