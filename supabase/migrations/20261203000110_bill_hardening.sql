-- Launch part 2, review fixes for 20261203000100_bill.sql: table privileges on the money tables, a lock against two
-- managers turning off the last two payment methods at once, pay_bill edge cases, payments kept in the order entered,
-- and an index for the orphan sweep. Functions below are the 20261203000100 bodies with only the stated changes.

-- 1. Supabase's default privileges gave anon and authenticated TRUNCATE, TRIGGER, REFERENCES (and anon SELECT) on the
-- new tables. Staff only read them; every write goes through the definer RPCs (as orders and table_sessions).
revoke all on public.restaurant_payment_methods, public.bills, public.bill_payments from anon, authenticated;
grant select on public.restaurant_payment_methods, public.bills, public.bill_payments to authenticated;
revoke all on public.bill_counters from public, anon, authenticated, service_role;

-- 2. Payments keep the order they were entered in (the receipt lists them that way).
alter table public.bill_payments add column position int not null default 0 check (position between 0 and 9);

-- 3. The orphan sweep finds payment QR images by index.
create index restaurant_payment_methods_qr_path_idx on public.restaurant_payment_methods (qr_path)
  where qr_path is not null;

-- 4. save_payment_method: lock the restaurant row before the upsert and the "at least one method" check.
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
  perform 1 from public.restaurants r where r.id = p_restaurant_id for update;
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

-- 5. pay_bill: a request id racing on two tabs -> invalid_payment; orders worth ৳ 0 -> tab_nothing_to_pay; the
-- transaction ID lookups compare the enum (so bill_payments_trx_unique is used); payments record their position.
create or replace function public.pay_bill(p_session_id uuid, p_request_id uuid, p_payments jsonb)
returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_bill public.bills%rowtype;
  v_restaurant_id uuid;
  v_status public.session_status;
  v_staff_id uuid;
  v_f jsonb;
  v_total bigint;
  v_methods jsonb;
  v_payment jsonb;
  v_method public.payment_method;
  v_amount bigint;
  v_trx text;
  v_received bigint;
  v_sum bigint := 0;
  v_bill_no bigint;
  v_bill_id uuid;
  v_constraint text;
  v_used bigint;
begin
  if p_request_id is null then
    raise exception 'invalid_payment' using errcode = 'P0001';
  end if;

  -- 1. A repeated tap: the bill this request already made.
  select b.* into v_bill from public.bills b where b.request_id = p_request_id;
  if found then
    perform public.acting_staff_id(v_bill.restaurant_id, array['waiter', 'manager']::public.staff_role[]);
    if v_bill.session_id <> p_session_id then
      raise exception 'invalid_payment' using errcode = 'P0001';
    end if;
    return jsonb_build_object('billId', v_bill.id, 'billNo', v_bill.bill_no, 'total', v_bill.total);
  end if;

  -- 2. Lock the tab (then its orders, as everywhere: tab → order), and check who is asking.
  select s.restaurant_id, s.status into v_restaurant_id, v_status
  from public.table_sessions s where s.id = p_session_id for update;
  if v_restaurant_id is null then
    raise exception 'tab_not_found' using errcode = 'P0002';
  end if;
  v_staff_id := public.acting_staff_id(v_restaurant_id, array['waiter', 'manager']::public.staff_role[]);
  perform 1 from public.orders o where o.session_id = p_session_id for update;

  -- 3. Already paid (two staff paying one table: the first wins; a tap racing itself gets its own bill back).
  if v_status <> 'open' then
    select b.* into v_bill from public.bills b where b.session_id = p_session_id;
    if found then
      if v_bill.request_id = p_request_id then
        return jsonb_build_object('billId', v_bill.id, 'billNo', v_bill.bill_no, 'total', v_bill.total);
      end if;
      raise exception 'already_paid' using errcode = 'P0001', detail = v_bill.bill_no::text;
    end if;
    raise exception 'tab_not_open' using errcode = 'P0001';
  end if;

  -- 4. Everything served or rejected, and something to pay.
  if exists (
    select 1 from public.orders o
    where o.session_id = p_session_id and o.status in ('pending_confirm', 'placed', 'accepted', 'ready')
  ) then
    raise exception 'tab_has_active_orders' using errcode = 'P0001';
  end if;
  if not exists (select 1 from public.orders o where o.session_id = p_session_id and o.status <> 'rejected') then
    raise exception 'tab_nothing_to_pay' using errcode = 'P0001';
  end if;

  -- 5. The figures, and the payments against them.
  v_f := public.bill_figures(p_session_id);
  -- Orders that add up to ৳ 0 are nothing to pay either (get_bill_preview says payable = false for them).
  if (v_f ->> 'subtotal')::bigint <= 0 then
    raise exception 'tab_nothing_to_pay' using errcode = 'P0001';
  end if;
  v_total := (v_f ->> 'total')::bigint;
  v_methods := public.payment_methods_of(v_restaurant_id);
  if p_payments is null or jsonb_typeof(p_payments) <> 'array' or jsonb_array_length(p_payments) > 10 then
    raise exception 'invalid_payment' using errcode = 'P0001';
  end if;
  for v_payment in select value from jsonb_array_elements(p_payments) loop
    if jsonb_typeof(v_payment) <> 'object'
       or jsonb_typeof(v_payment -> 'method') is distinct from 'string'
       or not ((v_payment ->> 'method') = any (enum_range(null::public.payment_method)::text[])) then
      raise exception 'invalid_payment' using errcode = 'P0001';
    end if;
    v_method := (v_payment ->> 'method')::public.payment_method;
    if not exists (
      select 1 from jsonb_array_elements(v_methods) m
      where m ->> 'method' = v_method::text and (m ->> 'enabled')::boolean
    ) then
      raise exception 'payment_method_off' using errcode = 'P0001';
    end if;
    if jsonb_typeof(v_payment -> 'amount') is distinct from 'number'
       or (v_payment ->> 'amount')::numeric <> trunc((v_payment ->> 'amount')::numeric)
       or (v_payment ->> 'amount')::numeric not between 1 and 1000000000000 then
      raise exception 'invalid_payment' using errcode = 'P0001';
    end if;
    v_amount := (v_payment ->> 'amount')::numeric::bigint;
    -- trxId: optional, only for the phone and QR methods; an empty one counts as none.
    if coalesce(jsonb_typeof(v_payment -> 'trxId'), 'null') not in ('null', 'string') then
      raise exception 'invalid_payment' using errcode = 'P0001';
    end if;
    v_trx := nullif(btrim(coalesce(v_payment ->> 'trxId', '')), '');
    if v_trx is not null and (
      v_method not in ('bkash', 'nagad', 'rocket', 'upay', 'bangla_qr') or v_trx !~ '^[A-Za-z0-9-]{4,40}$'
    ) then
      raise exception 'invalid_payment' using errcode = 'P0001';
    end if;
    -- received: optional, cash only, at least the amount.
    if coalesce(jsonb_typeof(v_payment -> 'received'), 'null') <> 'null' then
      if v_method <> 'cash' or jsonb_typeof(v_payment -> 'received') <> 'number'
         or (v_payment ->> 'received')::numeric <> trunc((v_payment ->> 'received')::numeric)
         or (v_payment ->> 'received')::numeric not between v_amount and 1000000000000 then
        raise exception 'invalid_payment' using errcode = 'P0001';
      end if;
    end if;
    v_sum := v_sum + v_amount;
  end loop;
  -- One transaction ID once per request too (the unique index would only say "used").
  if exists (
    select 1 from jsonb_array_elements(p_payments) x
    where nullif(btrim(coalesce(x ->> 'trxId', '')), '') is not null
    group by x ->> 'method', upper(btrim(x ->> 'trxId'))
    having count(*) > 1
  ) then
    raise exception 'invalid_payment' using errcode = 'P0001';
  end if;
  if v_sum <> v_total then
    raise exception 'payments_dont_match' using errcode = 'P0001', detail = v_total::text;
  end if;
  -- A transaction ID this restaurant already took.
  select b.bill_no into v_used
  from jsonb_array_elements(p_payments) x
  join public.bill_payments p
    on p.restaurant_id = v_restaurant_id and p.method = (x ->> 'method')::public.payment_method
       and p.trx_id is not null
       and upper(p.trx_id) = upper(btrim(x ->> 'trxId'))
  join public.bills b on b.id = p.bill_id
  order by b.bill_no
  limit 1;
  if v_used is not null then
    raise exception 'trx_used' using errcode = 'P0001', detail = v_used::text;
  end if;

  -- 6. The bill number.
  insert into public.bill_counters as c (restaurant_id, last_no) values (v_restaurant_id, 1)
  on conflict (restaurant_id) do update set last_no = c.last_no + 1
  returning c.last_no into v_bill_no;

  -- 7. The bill (figures, rates and discount as used) and its payments.
  begin
    insert into public.bills (
      restaurant_id, session_id, request_id, bill_no, subtotal, discount_kind, discount_value, discount_amount,
      discount_reason, discount_by, service_rate_bp, service_amount, vat_rate_bp, vat_inclusive, vat_amount, total,
      closed_by
    )
    select v_restaurant_id, p_session_id, p_request_id, v_bill_no, (v_f ->> 'subtotal')::bigint,
      v_f ->> 'discountKind', (v_f ->> 'discountValue')::bigint, (v_f ->> 'discount')::bigint, v_f ->> 'discountReason',
      case when v_f ->> 'discountKind' is null then null else s.discount_by end,
      (v_f ->> 'serviceBp')::int, (v_f ->> 'service')::bigint, (v_f ->> 'vatBp')::int,
      (v_f ->> 'vatInclusive')::boolean, (v_f ->> 'vat')::bigint, v_total, v_staff_id
    from public.table_sessions s where s.id = p_session_id
    returning id into v_bill_id;
  exception when unique_violation then
    -- The same request id is being paid on another tab at this very moment (step 1 catches it otherwise).
    get stacked diagnostics v_constraint = constraint_name;
    if v_constraint = 'bills_request_id_key' then
      raise exception 'invalid_payment' using errcode = 'P0001';
    end if;
    raise;
  end;

  begin
    insert into public.bill_payments (
      bill_id, restaurant_id, method, amount, trx_id, received, change, recorded_by, position
    )
    select v_bill_id, v_restaurant_id, (x ->> 'method')::public.payment_method, (x ->> 'amount')::numeric::bigint,
      nullif(btrim(coalesce(x ->> 'trxId', '')), ''),
      (x ->> 'received')::numeric::bigint,
      (x ->> 'received')::numeric::bigint - (x ->> 'amount')::numeric::bigint,
      v_staff_id,
      (e.ord - 1)::int
    from jsonb_array_elements(p_payments) with ordinality as e(x, ord)
    order by e.ord;
  exception when unique_violation then
    -- Another table took the same transaction ID a moment ago.
    get stacked diagnostics v_constraint = constraint_name;
    if v_constraint <> 'bill_payments_trx_unique' then
      raise;
    end if;
    select b.bill_no into v_used
    from jsonb_array_elements(p_payments) x
    join public.bill_payments p
      on p.restaurant_id = v_restaurant_id and p.method = (x ->> 'method')::public.payment_method
         and p.trx_id is not null
         and upper(p.trx_id) = upper(btrim(x ->> 'trxId'))
    join public.bills b on b.id = p.bill_id
    order by b.bill_no
    limit 1;
    raise exception 'trx_used' using errcode = 'P0001', detail = coalesce(v_used::text, '');
  end;

  -- 8. Close the tab, as close_session() does.
  update public.table_sessions
  set status = 'closed', paid = true, closed_at = now(), closed_by = v_staff_id
  where id = p_session_id;
  update public.help_calls set status = 'cancelled', done_at = now()
  where session_id = p_session_id and status in ('open', 'claimed');

  return jsonb_build_object('billId', v_bill_id, 'billNo', v_bill_no, 'total', v_total);
end
$$;

-- 6. get_bill_for_print: payments in the order they were entered.
create or replace function public.get_bill_for_print(p_session_id uuid) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare
  v_restaurant_id uuid;
  v_staff_id uuid;
  v_bill public.bills%rowtype;
  v_figures jsonb;
  v_f jsonb;
  v_paid jsonb := null;
  v_staff_name text;
begin
  select s.restaurant_id into v_restaurant_id from public.table_sessions s where s.id = p_session_id;
  if v_restaurant_id is null then
    raise exception 'tab_not_found' using errcode = 'P0002';
  end if;
  v_staff_id := public.acting_staff_id(v_restaurant_id, array['waiter', 'manager', 'kitchen']::public.staff_role[]);

  select b.* into v_bill from public.bills b where b.session_id = p_session_id;
  if found then
    v_figures := jsonb_build_object(
      'subtotal', v_bill.subtotal, 'discount', v_bill.discount_amount, 'service', v_bill.service_amount,
      'vat', v_bill.vat_amount, 'total', v_bill.total,
      'terms', jsonb_build_object(
        'vatBp', v_bill.vat_rate_bp, 'vatInclusive', v_bill.vat_inclusive, 'serviceBp', v_bill.service_rate_bp),
      'discountTerms', case when v_bill.discount_kind is null then null else jsonb_build_object(
        'kind', v_bill.discount_kind, 'value', v_bill.discount_value, 'reason', v_bill.discount_reason) end
    );
    v_paid := jsonb_build_object(
      'billNo', v_bill.bill_no,
      'paidAt', v_bill.paid_at,
      'payments', coalesce((
        select jsonb_agg(jsonb_build_object(
          'method', p.method, 'amount', p.amount, 'trxId', p.trx_id, 'received', p.received, 'change', p.change
        ) order by p.position, p.id)
        from public.bill_payments p where p.bill_id = v_bill.id
      ), '[]'::jsonb)
    );
    select st.name into v_staff_name from public.staff st where st.id = v_bill.closed_by;
  else
    v_f := public.bill_figures(p_session_id);
    v_figures := jsonb_build_object(
      'subtotal', v_f -> 'subtotal', 'discount', v_f -> 'discount', 'service', v_f -> 'service',
      'vat', v_f -> 'vat', 'total', v_f -> 'total',
      'terms', jsonb_build_object(
        'vatBp', v_f -> 'vatBp', 'vatInclusive', v_f -> 'vatInclusive', 'serviceBp', v_f -> 'serviceBp'),
      'discountTerms', case when v_f ->> 'discountKind' is null then null else jsonb_build_object(
        'kind', v_f -> 'discountKind', 'value', v_f -> 'discountValue', 'reason', v_f -> 'discountReason') end
    );
  end if;
  if v_staff_name is null then
    select st.name into v_staff_name from public.staff st where st.id = v_staff_id;
  end if;

  return (
    select jsonb_build_object(
      'restaurant', jsonb_build_object(
        'name', r.name, 'logoPath', r.logo_path, 'address', r.bill_address, 'phone', r.bill_phone,
        'bin', r.bill_bin, 'footer', r.bill_footer),
      'tableLabel', t.label,
      'staffName', v_staff_name,
      'openedAt', s.opened_at,
      'paid', v_paid,
      'figures', v_figures,
      'lines', coalesce((
        select jsonb_agg(jsonb_build_object(
          'qty', i.qty,
          'nameEn', i.name_snapshot_en,
          'nameBn', i.name_snapshot_bn,
          'options', coalesce((
            select jsonb_agg(jsonb_build_object(
              'nameEn', coalesce(op ->> 'nameEn', ''), 'nameBn', coalesce(op ->> 'nameBn', '')
            ) order by op_ord)
            from jsonb_array_elements(i.options_snapshot) with ordinality as x(op, op_ord)
          ), '[]'::jsonb),
          'lineTotal', i.line_total
        ) order by o.round_no, i.sort, i.id)
        from public.orders o
        join public.order_items i on i.order_id = o.id
        where o.session_id = s.id and o.status <> 'rejected'
      ), '[]'::jsonb)
    )
    from public.table_sessions s
    join public.restaurants r on r.id = s.restaurant_id
    join public.tables t on t.id = s.table_id
    where s.id = p_session_id
  );
end
$$;
