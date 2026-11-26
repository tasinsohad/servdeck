-- Servdeck Plan 3: tabs (table_sessions), orders (rounds) and order lines, plus Plan 2 carry-overs.
-- Money is integer poisha; order amounts are bigint (unit price × 20 can exceed int4).

-- 1. Plan 2 carry-over: image paths are exactly what imagePath() writes:
--    <restaurant_id>/items/<uuid>.<ext> and <restaurant_id>/logo/<uuid>.<ext>.
--    Pre-launch dev rows with hand-made paths are cleared rather than migrated.
update public.menu_items set photo_path = null
where photo_path is not null
  and photo_path !~ ('^' || restaurant_id::text
    || '/items/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\.(jpg|png|webp)$');
alter table public.menu_items drop constraint menu_items_photo_in_restaurant_folder;
alter table public.menu_items add constraint menu_items_photo_path_format check (
  photo_path is null
  or photo_path ~ ('^' || restaurant_id::text
    || '/items/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\.(jpg|png|webp)$')
);

update public.restaurants set logo_path = null
where logo_path is not null
  and logo_path !~ ('^' || id::text
    || '/logo/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\.(jpg|png|webp)$');
alter table public.restaurants drop constraint restaurants_logo_in_restaurant_folder;
alter table public.restaurants add constraint restaurants_logo_path_format check (
  logo_path is null
  or logo_path ~ ('^' || id::text
    || '/logo/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\.(jpg|png|webp)$')
);

-- 2. Plan 2 carry-over: RLS on option rows filters by restaurant_id.
create index option_groups_restaurant_idx on public.option_groups (restaurant_id);
create index options_restaurant_idx on public.options (restaurant_id);

-- 3. Tabs, orders and order lines
alter table public.tables add constraint tables_id_restaurant_key unique (id, restaurant_id);

create type public.session_status as enum ('open', 'closed');
create type public.order_status as enum ('pending_confirm', 'placed', 'accepted', 'ready', 'served', 'rejected');

-- A table's tab: opened by its first order, closed when staff mark it paid.
create table public.table_sessions (
  id uuid primary key default gen_random_uuid(),
  restaurant_id uuid not null references public.restaurants(id) on delete cascade,
  table_id uuid not null,
  status public.session_status not null default 'open',
  opened_at timestamptz not null default now(),
  -- Set once an order of this tab skipped or passed waiter confirmation (confirm_first_order).
  confirmed_at timestamptz,
  closed_at timestamptz,
  paid boolean not null default false,
  closed_by uuid references public.staff(id) on delete set null,
  unique (id, restaurant_id),
  foreign key (table_id, restaurant_id) references public.tables (id, restaurant_id) on delete cascade,
  constraint table_sessions_closed_at check ((status = 'closed') = (closed_at is not null))
);
-- Spec §4: a table has at most one open tab; later scans join it.
create unique index table_sessions_one_open_per_table on public.table_sessions (table_id) where status = 'open';
create index table_sessions_open_idx on public.table_sessions (restaurant_id, opened_at) where status = 'open';

-- One ordering round of a tab.
create table public.orders (
  id uuid primary key default gen_random_uuid(),
  restaurant_id uuid not null references public.restaurants(id) on delete cascade,
  session_id uuid not null,
  round_no int not null check (round_no between 1 and 1000),
  -- Client-generated; a retry with the same id returns the same order.
  request_id uuid not null unique,
  status public.order_status not null,
  total bigint not null default 0 check (total >= 0),
  placed_at timestamptz not null default now(),
  accepted_at timestamptz,
  eta_minutes int check (eta_minutes between 1 and 180),
  ready_at timestamptz,
  served_at timestamptz,
  rejected_at timestamptz,
  reject_reason text check (char_length(reject_reason) between 1 and 140),
  unique (id, restaurant_id),
  unique (session_id, round_no),
  foreign key (session_id, restaurant_id) references public.table_sessions (id, restaurant_id) on delete cascade,
  constraint orders_accepted_has_eta check (accepted_at is null or eta_minutes is not null),
  constraint orders_rejected_has_reason check ((status = 'rejected') = (reject_reason is not null))
);
create index orders_restaurant_status_idx on public.orders (restaurant_id, status);
create index orders_session_placed_idx on public.orders (session_id, placed_at);

-- A line of an order. Names, price and options are snapshots: later menu edits never change a bill.
create table public.order_items (
  id uuid primary key default gen_random_uuid(),
  restaurant_id uuid not null references public.restaurants(id) on delete cascade,
  order_id uuid not null,
  -- The dish may be deleted later; the line keeps its snapshot (never block deleteDish).
  item_id uuid references public.menu_items(id) on delete set null,
  name_snapshot_en text not null check (char_length(name_snapshot_en) between 1 and 80),
  name_snapshot_bn text not null default '' check (char_length(name_snapshot_bn) <= 80),
  unit_price_snapshot bigint not null check (unit_price_snapshot >= 0),
  qty int not null check (qty between 1 and 20),
  line_total bigint generated always as (unit_price_snapshot * qty) stored,
  note text not null default '' check (char_length(note) <= 140),
  -- [{ "id", "nameEn", "nameBn", "priceDelta" }] in menu order
  options_snapshot jsonb not null default '[]'::jsonb check (jsonb_typeof(options_snapshot) = 'array'),
  sort int not null default 0,
  foreign key (order_id, restaurant_id) references public.orders (id, restaurant_id) on delete cascade
);
create index order_items_order_idx on public.order_items (order_id, sort);
create index order_items_item_idx on public.order_items (item_id);

-- Row Level Security: staff read their restaurant's tabs and orders.
alter table public.table_sessions enable row level security;
alter table public.orders enable row level security;
alter table public.order_items enable row level security;

create policy "staff read tabs" on public.table_sessions
  for select to authenticated using (public.is_staff_of(restaurant_id));
create policy "staff read orders" on public.orders
  for select to authenticated using (public.is_staff_of(restaurant_id));
create policy "staff read order lines" on public.order_items
  for select to authenticated using (public.is_staff_of(restaurant_id));

-- Nobody writes these from a browser: orders arrive through place_order() (service role only) and
-- change through the staff RPCs (security definer) of the next migration. Customers read their tab
-- through get_tab_by_qr().
revoke all on public.table_sessions, public.orders, public.order_items from anon, authenticated;
grant select on public.table_sessions, public.orders, public.order_items to authenticated;

-- Realtime: staff screens subscribe to these; RLS decides who receives which row.
alter publication supabase_realtime add table public.orders, public.table_sessions;
