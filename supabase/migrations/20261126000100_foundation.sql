-- Servdeck Plan 1: restaurants, staff, tables, platform admins

create type public.staff_role as enum ('manager', 'kitchen', 'waiter');
create type public.restaurant_status as enum ('active', 'suspended');

create table public.restaurants (
  id uuid primary key default gen_random_uuid(),
  name text not null check (char_length(name) between 1 and 120),
  slug text not null unique,
  logo_path text,
  currency text not null default 'BDT',
  default_wait_minutes int not null default 20 check (default_wait_minutes between 1 and 180),
  confirm_first_order boolean not null default false,
  ordering_paused boolean not null default false,
  status public.restaurant_status not null default 'active',
  created_at timestamptz not null default now()
);

create table public.staff (
  id uuid primary key default gen_random_uuid(),
  restaurant_id uuid not null references public.restaurants(id) on delete cascade,
  user_id uuid not null unique references auth.users(id) on delete cascade,
  name text not null check (char_length(name) between 1 and 80),
  role public.staff_role not null,
  phone text unique check (phone ~ '^\+8801[3-9][0-9]{8}$'),  -- null for the email-signup owner
  must_change_password boolean not null default false,
  active boolean not null default true,
  on_shift boolean not null default false,
  created_at timestamptz not null default now()
);
create index staff_restaurant_id_idx on public.staff (restaurant_id);

create table public.tables (
  id uuid primary key default gen_random_uuid(),
  restaurant_id uuid not null references public.restaurants(id) on delete cascade,
  label text not null check (char_length(label) between 1 and 30),
  qr_code text not null unique default replace(gen_random_uuid()::text, '-', ''),
  active boolean not null default true,
  created_at timestamptz not null default now(),
  unique (restaurant_id, label)
);

create table public.platform_admins (
  user_id uuid primary key references auth.users(id) on delete cascade
);

-- Membership helpers (security definer so policies don't recurse through staff RLS)
create function public.is_staff_of(r uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from public.staff s
    where s.restaurant_id = r and s.user_id = auth.uid() and s.active
  )
$$;

create function public.is_manager_of(r uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from public.staff s
    where s.restaurant_id = r and s.user_id = auth.uid() and s.active and s.role = 'manager'
  )
$$;

-- Row Level Security
alter table public.restaurants enable row level security;
alter table public.staff enable row level security;
alter table public.tables enable row level security;
alter table public.platform_admins enable row level security;

create policy "staff read own restaurant" on public.restaurants
  for select to authenticated using (public.is_staff_of(id));
create policy "manager updates restaurant" on public.restaurants
  for update to authenticated using (public.is_manager_of(id)) with check (public.is_manager_of(id));

create policy "staff read colleagues" on public.staff
  for select to authenticated using (public.is_staff_of(restaurant_id));
create policy "user reads own staff row" on public.staff
  for select to authenticated using (user_id = auth.uid());
create policy "manager updates staff" on public.staff
  for update to authenticated using (public.is_manager_of(restaurant_id)) with check (public.is_manager_of(restaurant_id));

create policy "staff read tables" on public.tables
  for select to authenticated using (public.is_staff_of(restaurant_id));
create policy "manager adds tables" on public.tables
  for insert to authenticated with check (public.is_manager_of(restaurant_id));
create policy "manager updates tables" on public.tables
  for update to authenticated using (public.is_manager_of(restaurant_id)) with check (public.is_manager_of(restaurant_id));

-- Column-level limits: staff may not change status, ids or ownership
revoke update on public.restaurants from anon, authenticated;
grant update (name, logo_path, default_wait_minutes, confirm_first_order, ordering_paused)
  on public.restaurants to authenticated;
revoke update on public.staff from anon, authenticated;
grant update (name, role, active, on_shift) on public.staff to authenticated;
revoke all on public.platform_admins from anon, authenticated;

-- Signup: create a restaurant and make the caller its manager
create function public.create_restaurant_with_manager(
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
  insert into public.staff (restaurant_id, user_id, name, role)
    values (v_restaurant_id, auth.uid(), p_manager_name, 'manager');
  return v_restaurant_id;
end
$$;
revoke execute on function public.create_restaurant_with_manager(text, text, text) from public, anon;
grant execute on function public.create_restaurant_with_manager(text, text, text) to authenticated;

-- Customer: resolve a QR code without exposing the tables table to anon
create function public.get_table_by_qr(p_code text)
returns table (
  table_id uuid, table_label text, restaurant_id uuid, restaurant_name text,
  restaurant_status public.restaurant_status, ordering_paused boolean
)
language sql stable security definer set search_path = '' as $$
  select t.id, t.label, r.id, r.name, r.status, r.ordering_paused
  from public.tables t
  join public.restaurants r on r.id = t.restaurant_id
  where t.qr_code = p_code and t.active
$$;
grant execute on function public.get_table_by_qr(text) to anon, authenticated;

-- First login: staff clear their own "must change password" flag after setting a new password.
-- (Calling it without changing the password only skips a UX gate; the temporary password still works.)
create function public.clear_must_change_password() returns void
language sql security definer set search_path = '' as $$
  update public.staff set must_change_password = false where user_id = auth.uid()
$$;
revoke execute on function public.clear_must_change_password() from public, anon;
grant execute on function public.clear_must_change_password() to authenticated;
