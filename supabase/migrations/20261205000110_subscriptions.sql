-- Part 8: subscriptions. Plan presets, periods and payments, the restaurant's copy of its latest period, the
-- state functions (mirrored by src/lib/subscription/state.ts), the order pause, a trial at sign-up, 30 free days
-- for every restaurant that exists at release, and the platform defaults moving into the Trial preset.

create extension if not exists btree_gist with schema extensions;

create type public.subscription_kind as enum ('trial', 'paid', 'complimentary');
create type public.subscription_payment_method as enum ('cash', 'bkash', 'nagad', 'rocket', 'bank_transfer', 'card', 'other');

-- 1. Days and phases (Asia/Dhaka). Ending soon: ends_on − today ≤ 7. Grace: 3 days after. Paused after that.
create function public.dhaka_today() returns date
language sql stable set search_path = '' as $$
  select (now() at time zone 'Asia/Dhaka')::date
$$;

create function public.subscription_phase(p_ends_on date, p_today date) returns text
language sql immutable set search_path = '' as $$
  select case
    when p_ends_on is null then 'none'
    when p_today > p_ends_on + 3 then 'paused'
    when p_today > p_ends_on then 'grace'
    when p_ends_on - p_today <= 7 then 'ending_soon'
    else 'active'
  end
$$;

-- 2. Plan presets: what assigning a plan applies. 'free' is for old rows only and has no preset.
create table public.plan_presets (
  plan public.restaurant_plan primary key check (plan <> 'free'),
  monthly_price bigint check (monthly_price between 1 and 100000000),
  max_tables int not null check (max_tables between 1 and 1000),
  max_staff int not null check (max_staff between 1 and 500),
  max_dishes int not null check (max_dishes between 1 and 5000),
  storage_mb int not null check (storage_mb between 1 and 100000),
  ai_imports_per_month int not null check (ai_imports_per_month between 0 and 1000),
  -- Part 10: whether "Powered by Servdeck" may be removed from QR cards.
  qr_branding_removable boolean not null default false,
  updated_at timestamptz not null default now(),
  constraint plan_presets_price check (
    case plan when 'trial' then monthly_price is null when 'custom' then true else monthly_price is not null end)
);
alter table public.plan_presets enable row level security;
revoke all on public.plan_presets from public, anon, authenticated, service_role;

-- The Trial preset takes over the platform's "default limits for new restaurants".
insert into public.plan_presets (plan, monthly_price, max_tables, max_staff, max_dishes, storage_mb, ai_imports_per_month,
  qr_branding_removable)
select 'trial', null, s.default_max_tables, s.default_max_staff, s.default_max_dishes, s.default_storage_mb,
  s.default_ai_imports_per_month, false
from public.platform_settings s where s.id;
insert into public.plan_presets (plan, monthly_price, max_tables, max_staff, max_dishes, storage_mb, ai_imports_per_month,
  qr_branding_removable)
values
  ('starter', 99900, 10, 5, 150, 100, 0, false),
  ('standard', 199900, 30, 15, 300, 250, 2, false),
  ('pro', 349900, 1000, 100, 2000, 1000, 10, true),
  ('custom', null, 1000, 100, 2000, 1000, 10, true);

alter table public.platform_settings
  add column trial_days int not null default 14 check (trial_days between 1 and 90),
  add column renew_phone text not null default '' check (renew_phone ~ '^[0-9+ -]{0,40}$'),
  add column renew_whatsapp text not null default '' check (renew_whatsapp ~ '^[0-9+ -]{0,40}$'),
  add column renew_bkash text not null default '' check (renew_bkash ~ '^[0-9+ -]{0,40}$');

-- 3. The restaurant: its latest period (kept by the trigger below) and the QR branding switch.
alter table public.restaurants
  alter column plan set default 'trial',
  add column subscription_ends_on date,
  add column subscription_kind public.subscription_kind,
  add column qr_branding_removable boolean not null default false;
-- Restaurant SELECT for staff is column-level (20261130000110). No UPDATE: only admin RPCs and triggers write these.
grant select (subscription_ends_on, subscription_kind, qr_branding_removable) on public.restaurants to authenticated;

-- 4. Periods and payments. A period runs from the start of starts_on to the end of ends_on (Dhaka days).
create table public.subscription_periods (
  id uuid primary key default gen_random_uuid(),
  restaurant_id uuid not null references public.restaurants(id) on delete cascade,
  kind public.subscription_kind not null,
  plan public.restaurant_plan not null,
  starts_on date not null,
  ends_on date not null,
  monthly_price bigint,
  note text check (char_length(note) <= 500),
  created_by uuid, -- the admin's user id; null for sign-up trials and the release period. No foreign key (as the audit log).
  created_at timestamptz not null default now(),
  unique (id, restaurant_id),
  constraint subscription_periods_dates check (ends_on >= starts_on),
  constraint subscription_periods_price check (
    (kind = 'paid') = (monthly_price is not null) and (monthly_price is null or monthly_price between 1 and 100000000)),
  constraint subscription_periods_no_overlap
    exclude using gist (restaurant_id with =, daterange(starts_on, ends_on, '[]') with &&)
);
create index subscription_periods_restaurant_idx on public.subscription_periods (restaurant_id, ends_on desc);

create table public.subscription_payments (
  id uuid primary key default gen_random_uuid(),
  restaurant_id uuid not null references public.restaurants(id) on delete cascade,
  period_id uuid not null,
  amount bigint not null check (amount between 1 and 1000000000),
  method public.subscription_payment_method not null,
  reference text check (reference ~ '^[A-Za-z0-9 ./_-]{1,60}$'),
  paid_on date not null,
  note text check (char_length(note) <= 500),
  recorded_by uuid,
  created_at timestamptz not null default now(),
  -- The RPCs never delete a period that has payments; the cascade is for deleting the whole restaurant.
  foreign key (period_id, restaurant_id) references public.subscription_periods (id, restaurant_id) on delete cascade
);
create index subscription_payments_restaurant_idx on public.subscription_payments (restaurant_id, paid_on desc);
create index subscription_payments_paid_on_idx on public.subscription_payments (paid_on);

alter table public.subscription_periods enable row level security;
alter table public.subscription_payments enable row level security;
revoke all on public.subscription_periods, public.subscription_payments from public, anon, authenticated, service_role;

-- 5. Keep the restaurant's copy of its latest period.
create function public.sync_restaurant_subscription() returns trigger
language plpgsql security definer set search_path = '' as $$
declare
  v_restaurant_id uuid;
begin
  if tg_op = 'DELETE' then
    v_restaurant_id := old.restaurant_id;
  else
    v_restaurant_id := new.restaurant_id;
  end if;
  update public.restaurants r
  set subscription_ends_on = (select max(p.ends_on) from public.subscription_periods p where p.restaurant_id = v_restaurant_id),
      subscription_kind = (select p.kind from public.subscription_periods p where p.restaurant_id = v_restaurant_id
                           order by p.ends_on desc limit 1)
  where r.id = v_restaurant_id;
  return null;
end
$$;
create trigger subscription_periods_sync after insert or update or delete on public.subscription_periods
  for each row execute function public.sync_restaurant_subscription();

-- 6. The pause. A restaurant with no period takes orders.
create function public.subscription_allows_orders(p_restaurant_id uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select coalesce((
    select public.subscription_phase(r.subscription_ends_on, public.dhaka_today()) <> 'paused'
    from public.restaurants r where r.id = p_restaurant_id
  ), true)
$$;

-- Every new order (guest place_order, part 3's place_staff_order and takeaway RPCs) and every new takeaway tab is
-- refused while paused. ordering_paused is what the guest and staff screens already explain; the detail says why.
create function public.refuse_orders_when_paused() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if not public.subscription_allows_orders(new.restaurant_id) then
    raise exception 'ordering_paused' using errcode = 'P0001', detail = 'subscription';
  end if;
  return new;
end
$$;
create trigger orders_subscription_pause before insert on public.orders
  for each row execute function public.refuse_orders_when_paused();
create trigger table_sessions_subscription_pause before insert on public.table_sessions
  for each row when (new.kind = 'takeaway') execute function public.refuse_orders_when_paused();

-- 7. New restaurants: the Trial preset's limits (before insert, replacing the platform defaults) and a trial period.
create or replace function public.apply_default_limits() returns trigger
language plpgsql security definer set search_path = '' as $$
declare
  v public.plan_presets;
begin
  select * into v from public.plan_presets where plan = 'trial';
  if found then
    new.plan := 'trial';
    new.max_tables := v.max_tables;
    new.max_staff := v.max_staff;
    new.max_dishes := v.max_dishes;
    new.storage_mb := v.storage_mb;
    new.ai_imports_per_month := v.ai_imports_per_month;
    new.qr_branding_removable := v.qr_branding_removable;
  end if;
  return new;
end
$$;

create function public.start_signup_trial() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  insert into public.subscription_periods (restaurant_id, kind, plan, starts_on, ends_on)
  select new.id, 'trial', 'trial', public.dhaka_today(), public.dhaka_today() + s.trial_days - 1
  from public.platform_settings s where s.id;
  return null;
end
$$;
create trigger restaurants_start_trial after insert on public.restaurants
  for each row execute function public.start_signup_trial();

-- 8. Release: every restaurant that exists now gets 30 free days from today, so nothing pauses on day one.
insert into public.subscription_periods (restaurant_id, kind, plan, starts_on, ends_on, note)
select r.id, 'complimentary', r.plan, public.dhaka_today(), public.dhaka_today() + 29,
  'Release: 30 days free while subscriptions start'
from public.restaurants r;

revoke execute on function
  public.dhaka_today(),
  public.subscription_phase(date, date),
  public.subscription_allows_orders(uuid),
  public.sync_restaurant_subscription(),
  public.refuse_orders_when_paused(),
  public.start_signup_trial()
from public, anon, authenticated, service_role;

-- 9. Platform settings without the defaults (now the Trial preset). Same bodies as 20261201000230 (read) and
--    20261201000215 (write) apart from the defaults.
create or replace function public.admin_get_settings()
returns jsonb
language sql stable security definer set search_path = '' as $$
  select jsonb_build_object(
    'signupsOpen', s.signups_open,
    'bannerEnabled', s.banner_enabled,
    'bannerTextEn', s.banner_text_en,
    'updatedAt', s.updated_at,
    'ai', (
      select jsonb_build_object(
        'enabled', a.enabled, 'provider', a.provider, 'model', a.model, 'baseUrl', a.base_url,
        'keySaved', a.key_secret_id is not null, 'keyLast4', a.key_last4,
        'keyProvider', a.key_provider, 'keyMismatch', public.ai_key_mismatch(a),
        'updatedAt', a.updated_at)
      from public.ai_settings a where a.id))
  from public.platform_settings s
  where s.id
$$;

drop function public.admin_update_settings(uuid, boolean, boolean, text, int, int, int, int, int, text, inet);
create function public.admin_update_settings(
  p_admin_id uuid, p_signups_open boolean, p_banner_enabled boolean, p_banner_text_en text, p_reason text,
  p_ip inet default null
) returns void
language plpgsql security definer set search_path = '' as $$
declare
  v_admin public.platform_admins;
  v_reason text;
  v_text text := btrim(coalesce(p_banner_text_en, ''));
  v_before jsonb;
begin
  v_admin := public.admin_actor(p_admin_id, true);
  v_reason := public.admin_check_reason(p_reason);
  if p_signups_open is null or p_banner_enabled is null then
    raise exception 'invalid_settings' using errcode = '22023';
  end if;
  if char_length(v_text) > 280 or (p_banner_enabled and v_text = '') then
    raise exception 'invalid_banner' using errcode = '22023';
  end if;
  perform 1 from public.platform_settings where id for update;
  v_before := public.admin_get_settings() - 'updatedAt' - 'ai';
  update public.platform_settings
  set signups_open = p_signups_open, banner_enabled = p_banner_enabled, banner_text_en = v_text, updated_at = now()
  where id;
  perform public.write_admin_audit(v_admin, 'settings_updated', null, null, null, v_reason, v_before,
    public.admin_get_settings() - 'updatedAt' - 'ai', p_ip);
end
$$;
revoke execute on function public.admin_update_settings(uuid, boolean, boolean, text, text, inet) from public, anon, authenticated;
grant execute on function public.admin_update_settings(uuid, boolean, boolean, text, text, inet) to service_role;

alter table public.platform_settings
  drop column default_max_tables,
  drop column default_max_staff,
  drop column default_max_dishes,
  drop column default_storage_mb,
  drop column default_ai_imports_per_month;
