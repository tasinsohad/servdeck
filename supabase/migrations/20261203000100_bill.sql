-- Launch part 2: the bill. VAT and service charge per restaurant, manager discounts on a tab, payment methods,
-- bills with running numbers and split payments. The formula mirrors src/lib/bill/compute.ts exactly (integer
-- poisha, basis points, half-up rounding); supabase/tests/bill.test.sql checks the same hand-worked examples.

-- 1. Bill settings on the restaurant ------------------------------------------------------------------------
alter table public.restaurants
  add column vat_enabled boolean not null default false,
  add column vat_rate_bp int not null default 0 check (vat_rate_bp between 0 and 3000),
  add column vat_inclusive boolean not null default false,
  add column service_enabled boolean not null default false,
  add column service_rate_bp int not null default 0 check (service_rate_bp between 0 and 3000),
  add column bill_address text not null default '' check (char_length(bill_address) <= 160),
  add column bill_phone text not null default '' check (char_length(bill_phone) <= 40),
  add column bill_bin text not null default '' check (char_length(bill_bin) <= 40),
  add column bill_footer text not null default '' check (char_length(bill_footer) <= 120),
  add constraint restaurants_vat_rate_when_on check (not vat_enabled or vat_rate_bp > 0),
  add constraint restaurants_service_rate_when_on check (not service_enabled or service_rate_bp > 0);
-- Restaurant SELECT/UPDATE for staff is column-level (20261130000110, 20261126000100).
grant select (vat_enabled, vat_rate_bp, vat_inclusive, service_enabled, service_rate_bp,
  bill_address, bill_phone, bill_bin, bill_footer) on public.restaurants to authenticated;
grant update (vat_enabled, vat_rate_bp, vat_inclusive, service_enabled, service_rate_bp,
  bill_address, bill_phone, bill_bin, bill_footer) on public.restaurants to authenticated;

-- 2. Payment methods -----------------------------------------------------------------------------------------
create type public.payment_method as enum ('cash', 'card', 'bkash', 'nagad', 'rocket', 'upay', 'bangla_qr');

create table public.restaurant_payment_methods (
  restaurant_id uuid not null references public.restaurants(id) on delete cascade,
  method public.payment_method not null,
  enabled boolean not null default false,
  account_number text not null default '' check (account_number ~ '^[0-9+ -]{0,20}$'),
  account_type text check (account_type in ('personal', 'merchant', 'agent')),
  qr_path text check (char_length(qr_path) <= 200),
  primary key (restaurant_id, method)
);
alter table public.restaurant_payment_methods enable row level security;
create policy "staff read payment methods" on public.restaurant_payment_methods
  for select to authenticated using (public.is_staff_of(restaurant_id));
revoke insert, update, delete on public.restaurant_payment_methods from anon, authenticated;
grant select on public.restaurant_payment_methods to authenticated;

-- Internal: all seven methods in enum order, defaults filled in (cash on, the rest off, until a row says otherwise).
create function public.payment_methods_of(p_restaurant_id uuid) returns jsonb
language sql stable security definer set search_path = '' as $$
  select jsonb_agg(jsonb_build_object(
    'method', e.m,
    'enabled', coalesce(p.enabled, e.m = 'cash'),
    'accountNumber', coalesce(p.account_number, ''),
    'accountType', p.account_type,
    'qrPath', p.qr_path
  ) order by e.ord)
  from unnest(enum_range(null::public.payment_method)) with ordinality as e(m, ord)
  left join public.restaurant_payment_methods p on p.restaurant_id = p_restaurant_id and p.method = e.m
$$;
revoke execute on function public.payment_methods_of(uuid) from public, anon, authenticated;

-- Managers: turn a method on or off and save its account details. Cash and card take no account, number or QR;
-- Bangla QR takes only a QR image. At least one method stays on.
create function public.save_payment_method(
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
revoke execute on function public.save_payment_method(uuid, text, boolean, text, text, text) from public, anon;
grant execute on function public.save_payment_method(uuid, text, boolean, text, text, text) to authenticated;

-- 3. A manager's discount on a tab ---------------------------------------------------------------------------
alter table public.table_sessions
  add column discount_kind text check (discount_kind in ('percent', 'amount')),
  add column discount_value bigint check (discount_value > 0),
  add column discount_reason text check (char_length(discount_reason) between 3 and 140),
  add column discount_by uuid references public.staff(id) on delete set null,
  add constraint table_sessions_discount_complete check (
    (discount_kind is null) = (discount_value is null) and (discount_kind is null) = (discount_reason is null)
  ),
  add constraint table_sessions_discount_percent check (discount_kind <> 'percent' or discount_value <= 10000);
-- table_sessions has a table-wide SELECT grant for authenticated, so staff read these columns; staff have no
-- UPDATE on it: writes go through set_bill_discount().

-- 4. The formula (same as src/lib/bill/compute.ts) --------------------------------------------------------------
-- n / d rounded half up, for n >= 0 and d > 0 (integer division floors for non-negative values).
create function public.round_div(n bigint, d bigint) returns bigint
language sql immutable set search_path = '' as $$
  select (2 * n + d) / (2 * d)
$$;
revoke execute on function public.round_div(bigint, bigint) from public, anon, authenticated;

-- Internal: a tab's bill with the restaurant's current terms and the tab's discount. A setting that is off counts
-- as 0 bp. Subtotal = every order that wasn't rejected.
create function public.bill_figures(p_session_id uuid) returns jsonb
language sql stable security definer set search_path = '' as $$
  with t as (
    select
      (select coalesce(sum(o.total), 0)::bigint from public.orders o
       where o.session_id = s.id and o.status <> 'rejected') as subtotal,
      case when r.vat_enabled then r.vat_rate_bp else 0 end::bigint as vat_bp,
      (r.vat_enabled and r.vat_inclusive) as vat_inclusive,
      case when r.service_enabled then r.service_rate_bp else 0 end::bigint as service_bp,
      s.discount_kind, s.discount_value, s.discount_reason
    from public.table_sessions s
    join public.restaurants r on r.id = s.restaurant_id
    where s.id = p_session_id
  ), d as (
    select t.*,
      case t.discount_kind
        when 'percent' then public.round_div(t.subtotal * t.discount_value, 10000)
        when 'amount' then least(t.discount_value, t.subtotal)
        else 0
      end as discount
    from t
  ), sv as (
    select d.*,
      case when d.service_bp > 0 then public.round_div((d.subtotal - d.discount) * d.service_bp, 10000) else 0 end
        as service
    from d
  ), f as (
    select sv.*,
      case
        when sv.vat_bp <= 0 then 0
        when sv.vat_inclusive
          then public.round_div((sv.subtotal - sv.discount + sv.service) * sv.vat_bp, 10000 + sv.vat_bp)
        else public.round_div((sv.subtotal - sv.discount + sv.service) * sv.vat_bp, 10000)
      end as vat
    from sv
  )
  select jsonb_build_object(
    'subtotal', f.subtotal,
    'discount', f.discount,
    'service', f.service,
    'vat', f.vat,
    'total', f.subtotal - f.discount + f.service + case when f.vat_inclusive then 0 else f.vat end,
    'vatBp', f.vat_bp,
    'vatInclusive', f.vat_inclusive,
    'serviceBp', f.service_bp,
    'discountKind', f.discount_kind,
    'discountValue', f.discount_value,
    'discountReason', f.discount_reason
  )
  from f
$$;
revoke execute on function public.bill_figures(uuid) from public, anon, authenticated;

-- 5. Bills and payments ----------------------------------------------------------------------------------------
create table public.bill_counters (
  restaurant_id uuid primary key references public.restaurants(id) on delete cascade,
  last_no bigint not null default 0 check (last_no >= 0)
);
alter table public.bill_counters enable row level security;
revoke all on public.bill_counters from public, anon, authenticated, service_role;

create table public.bills (
  id uuid primary key default gen_random_uuid(),
  restaurant_id uuid not null references public.restaurants(id) on delete cascade,
  session_id uuid not null unique,
  request_id uuid not null unique,
  bill_no bigint not null check (bill_no > 0),
  subtotal bigint not null check (subtotal >= 0),
  discount_kind text check (discount_kind in ('percent', 'amount')),
  discount_value bigint,
  discount_amount bigint not null default 0 check (discount_amount >= 0),
  discount_reason text,
  discount_by uuid references public.staff(id) on delete set null,
  service_rate_bp int not null default 0,
  service_amount bigint not null default 0 check (service_amount >= 0),
  vat_rate_bp int not null default 0,
  vat_inclusive boolean not null default false,
  vat_amount bigint not null default 0 check (vat_amount >= 0),
  total bigint not null check (total >= 0),
  paid_at timestamptz not null default now(),
  closed_by uuid references public.staff(id) on delete set null,
  unique (id, restaurant_id),
  unique (restaurant_id, bill_no),
  foreign key (session_id, restaurant_id) references public.table_sessions (id, restaurant_id) on delete cascade
);
create index bills_restaurant_paid_idx on public.bills (restaurant_id, paid_at);

create table public.bill_payments (
  id uuid primary key default gen_random_uuid(),
  bill_id uuid not null,
  restaurant_id uuid not null,
  method public.payment_method not null,
  amount bigint not null check (amount > 0),
  trx_id text check (trx_id ~ '^[A-Za-z0-9-]{4,40}$'),
  received bigint check (received > 0),
  change bigint check (change >= 0),
  recorded_by uuid references public.staff(id) on delete set null,
  created_at timestamptz not null default now(),
  foreign key (bill_id, restaurant_id) references public.bills (id, restaurant_id) on delete cascade,
  constraint bill_payments_cash_fields check ((method = 'cash') or (received is null and change is null)),
  constraint bill_payments_trx_methods check (trx_id is null or method in ('bkash', 'nagad', 'rocket', 'upay', 'bangla_qr'))
);
create unique index bill_payments_trx_unique on public.bill_payments (restaurant_id, method, upper(trx_id))
  where trx_id is not null;
create index bill_payments_bill_idx on public.bill_payments (bill_id);

alter table public.bills enable row level security;
alter table public.bill_payments enable row level security;
create policy "staff read bills" on public.bills for select to authenticated using (public.is_staff_of(restaurant_id));
create policy "staff read bill payments" on public.bill_payments
  for select to authenticated using (public.is_staff_of(restaurant_id));
revoke insert, update, delete on public.bills, public.bill_payments from anon, authenticated;
grant select on public.bills, public.bill_payments to authenticated;

-- 6. Staff RPCs ---------------------------------------------------------------------------------------------
-- Waiters and managers: the tab's bill as it stands. payable = open, nothing still on its way, something to pay.
create function public.get_bill_preview(p_session_id uuid) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare
  v_restaurant_id uuid;
  v_status public.session_status;
  v_f jsonb;
begin
  select s.restaurant_id, s.status into v_restaurant_id, v_status
  from public.table_sessions s where s.id = p_session_id;
  if v_restaurant_id is null then
    raise exception 'tab_not_found' using errcode = 'P0002';
  end if;
  perform public.acting_staff_id(v_restaurant_id, array['waiter', 'manager']::public.staff_role[]);
  v_f := public.bill_figures(p_session_id);
  return jsonb_build_object(
    'subtotal', v_f -> 'subtotal',
    'discount', v_f -> 'discount',
    'service', v_f -> 'service',
    'vat', v_f -> 'vat',
    'total', v_f -> 'total',
    'terms', jsonb_build_object(
      'vatBp', v_f -> 'vatBp', 'vatInclusive', v_f -> 'vatInclusive', 'serviceBp', v_f -> 'serviceBp'),
    'discountTerms', case when v_f ->> 'discountKind' is null then null else jsonb_build_object(
      'kind', v_f -> 'discountKind', 'value', v_f -> 'discountValue', 'reason', v_f -> 'discountReason') end,
    'payable', v_status = 'open'
      and (v_f ->> 'subtotal')::bigint > 0
      and not exists (
        select 1 from public.orders o
        where o.session_id = p_session_id and o.status in ('pending_confirm', 'placed', 'accepted', 'ready')
      ),
    'methods', public.payment_methods_of(v_restaurant_id)
  );
end
$$;
revoke execute on function public.get_bill_preview(uuid) from public, anon;
grant execute on function public.get_bill_preview(uuid) to authenticated;

-- Managers: set (or with p_kind null, remove) the open tab's discount. Returns the new preview.
create function public.set_bill_discount(p_session_id uuid, p_kind text, p_value bigint, p_reason text)
returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_restaurant_id uuid;
  v_status public.session_status;
  v_staff_id uuid;
  v_reason text := btrim(coalesce(p_reason, ''));
  v_subtotal bigint;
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
  if p_kind is null then
    update public.table_sessions
    set discount_kind = null, discount_value = null, discount_reason = null, discount_by = null
    where id = p_session_id;
    return public.get_bill_preview(p_session_id);
  end if;
  if p_kind not in ('percent', 'amount') or p_value is null or p_value <= 0
     or (p_kind = 'percent' and p_value > 10000)
     or char_length(v_reason) not between 3 and 140 then
    raise exception 'invalid_discount' using errcode = 'P0001';
  end if;
  if p_kind = 'amount' then
    select coalesce(sum(o.total), 0) into v_subtotal
    from public.orders o where o.session_id = p_session_id and o.status <> 'rejected';
    if p_value > v_subtotal then
      raise exception 'discount_too_large' using errcode = 'P0001';
    end if;
  end if;
  update public.table_sessions
  set discount_kind = p_kind, discount_value = p_value, discount_reason = v_reason, discount_by = v_staff_id
  where id = p_session_id;
  return public.get_bill_preview(p_session_id);
end
$$;
revoke execute on function public.set_bill_discount(uuid, text, bigint, text) from public, anon;
grant execute on function public.set_bill_discount(uuid, text, bigint, text) to authenticated;

-- Waiters and managers: pay the tab and close it, in one transaction. The amounts are recomputed here; the
-- payments must add up to the total exactly. A repeated tap (same request id) returns the same bill.
-- p_payments = [{ method, amount, trxId?, received? }]; an empty array only for a ৳ 0 bill (100 % discount).
create function public.pay_bill(p_session_id uuid, p_request_id uuid, p_payments jsonb)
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
    on p.restaurant_id = v_restaurant_id and p.method::text = x ->> 'method' and p.trx_id is not null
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

  begin
    insert into public.bill_payments (bill_id, restaurant_id, method, amount, trx_id, received, change, recorded_by)
    select v_bill_id, v_restaurant_id, (x ->> 'method')::public.payment_method, (x ->> 'amount')::numeric::bigint,
      nullif(btrim(coalesce(x ->> 'trxId', '')), ''),
      (x ->> 'received')::numeric::bigint,
      (x ->> 'received')::numeric::bigint - (x ->> 'amount')::numeric::bigint,
      v_staff_id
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
      on p.restaurant_id = v_restaurant_id and p.method::text = x ->> 'method' and p.trx_id is not null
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
revoke execute on function public.pay_bill(uuid, uuid, jsonb) from public, anon;
grant execute on function public.pay_bill(uuid, uuid, jsonb) to authenticated;

-- 7. The guest's breakdown -------------------------------------------------------------------------------------
-- The open tab of the table behind p_code (as get_tab_by_qr finds it), without the discount's reason. Null for an
-- unknown or disabled code, a suspended restaurant or a table without an open tab.
create function public.get_bill_by_qr(p_code text) returns jsonb
language sql stable security definer set search_path = '' as $$
  select (
    select jsonb_build_object(
      'subtotal', f -> 'subtotal', 'discount', f -> 'discount', 'service', f -> 'service', 'vat', f -> 'vat',
      'total', f -> 'total', 'vatBp', f -> 'vatBp', 'vatInclusive', f -> 'vatInclusive', 'serviceBp', f -> 'serviceBp'
    )
    from public.table_sessions s
    cross join lateral public.bill_figures(s.id) as f
    where s.table_id = t.id and s.status = 'open'
  )
  from public.tables t
  join public.restaurants r on r.id = t.restaurant_id
  where t.qr_code = p_code and t.active and r.status = 'active'
$$;
revoke execute on function public.get_bill_by_qr(text) from public;
grant execute on function public.get_bill_by_qr(text) to anon, authenticated;

-- 8. Printing --------------------------------------------------------------------------------------------------
-- Any staff member: what a receipt needs. A paid tab prints its stored bill (figures, rates, payments, the staff
-- member who closed it); an open one prints today's figures as "not paid", with the caller's name.
create function public.get_bill_for_print(p_session_id uuid) returns jsonb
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
        ) order by p.created_at, p.method, p.id)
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
revoke execute on function public.get_bill_for_print(uuid) from public, anon;
grant execute on function public.get_bill_for_print(uuid) to authenticated;

-- 9. Storage: payment QR images go in the restaurant's payments/ folder ------------------------------------------
-- Same as 20261130000180, with payments/ added to the folders.
create or replace function public.can_upload_menu_image(p_name text) returns boolean
language plpgsql volatile security definer set search_path = '' as $$
declare
  v_restaurant_id uuid;
  v_quota bigint;
begin
  if p_name is null or p_name !~ ('^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/(items|logo|payments)/'
      || '[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\.(jpg|png|webp)$') then
    return false;
  end if;
  if not public.manages_storage_folder(p_name) then
    return false;
  end if;
  v_restaurant_id := split_part(p_name, '/', 1)::uuid;
  perform pg_advisory_xact_lock(hashtextextended('servdeck:storage:' || v_restaurant_id::text, 0));
  select r.storage_mb::bigint * 1048576 into v_quota from public.restaurants r where r.id = v_restaurant_id;
  return public.storage_used_bytes(v_restaurant_id) < v_quota;
end
$$;

-- Same as 20261130000160, and a QR image a payment method uses is not an orphan.
create or replace function public.admin_orphan_objects(p_admin_id uuid, p_limit int default 1000) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
begin
  perform public.admin_actor(p_admin_id, true);
  return coalesce((
    select jsonb_agg(x.name order by x.created_at, x.name)
    from (
      select o.name, o.created_at
      from storage.objects o
      where o.bucket_id = 'menu-images'
        and o.created_at < now() - interval '1 day'
        and not exists (select 1 from public.menu_items i where i.photo_path = o.name)
        and not exists (select 1 from public.restaurants r where r.logo_path = o.name)
        and not exists (select 1 from public.restaurant_payment_methods m where m.qr_path = o.name)
      order by o.created_at, o.name
      limit least(greatest(coalesce(p_limit, 1000), 1), 1000)
    ) x
  ), '[]'::jsonb);
end
$$;
