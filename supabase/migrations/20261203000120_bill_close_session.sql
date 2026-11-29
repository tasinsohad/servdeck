-- Launch part 2, Take payment: staff close a paid tab only through pay_bill.
-- 1. close_session (the old "Mark paid & close table") marks a tab paid without a bill, so the sale has no bill
--    number, VAT or payment records. Staff can no longer call it; close_session_unpaid (walk-outs, empty tabs) stays.
revoke execute on function public.close_session(uuid) from public, anon, authenticated;

-- 2. save_payment_method: lock the restaurant row FOR NO KEY UPDATE. FOR UPDATE also blocks every insert that
--    references the restaurant (orders, table_sessions, help_calls take a KEY SHARE lock through their foreign key),
--    so a manager saving a payment method would stall guests placing orders. NO KEY UPDATE still serialises two saves.
--    Body otherwise copied from 20261203000110_bill_hardening.sql.
create or replace function public.save_payment_method(
  p_restaurant_id uuid, p_method text, p_enabled boolean, p_account_number text, p_account_type text, p_qr_path text
) returns void
language plpgsql security definer set search_path = '' as $$
declare
  v_method public.payment_method;
  v_number text := coalesce(btrim(p_account_number), '');
  v_type text := nullif(btrim(coalesce(p_account_type, '')), '');
  v_qr text := nullif(btrim(coalesce(p_qr_path, '')), '');
begin
  perform public.acting_staff_id(p_restaurant_id, array['manager']::public.staff_role[]);
  -- One save at a time per restaurant, so two managers turning off the last two methods can't both pass the check.
  perform 1 from public.restaurants r where r.id = p_restaurant_id for no key update;
  if p_method is null or p_enabled is null
     or not (p_method = any (enum_range(null::public.payment_method)::text[])) then
    raise exception 'invalid_payment_method' using errcode = 'P0001';
  end if;
  v_method := p_method::public.payment_method;
  if v_number !~ '^[0-9+ -]{0,20}$'
     or (v_type is not null and v_type not in ('personal', 'merchant', 'agent'))
     or (v_qr is not null and v_qr !~ ('^' || p_restaurant_id::text
         || '/payments/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\.(jpg|png|webp)$'))
     or (v_method in ('cash', 'card') and (v_number <> '' or v_type is not null or v_qr is not null))
     or (v_method = 'bangla_qr' and (v_number <> '' or v_type is not null)) then
    raise exception 'invalid_payment_method' using errcode = 'P0001';
  end if;
  insert into public.restaurant_payment_methods (restaurant_id, method, enabled, account_number, account_type, qr_path)
  values (p_restaurant_id, v_method, p_enabled, v_number, v_type, v_qr)
  on conflict (restaurant_id, method) do update
  set enabled = excluded.enabled, account_number = excluded.account_number,
      account_type = excluded.account_type, qr_path = excluded.qr_path;
  if not exists (
    select 1 from jsonb_array_elements(public.payment_methods_of(p_restaurant_id)) m where (m ->> 'enabled')::boolean
  ) then
    raise exception 'last_payment_method' using errcode = 'P0001';
  end if;
end
$$;
