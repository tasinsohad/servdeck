-- Servdeck Plan 4: help calls, staff push subscriptions, and the indexes the manager overview reads.

-- 1. Help calls: a customer's "Call waiter / Bring the bill / Water", tied to the table's tab.
create type public.help_call_type as enum ('waiter', 'bill', 'water');
create type public.help_call_status as enum ('open', 'claimed', 'done', 'cancelled');

create table public.help_calls (
  id uuid primary key default gen_random_uuid(),
  restaurant_id uuid not null references public.restaurants(id) on delete cascade,
  session_id uuid not null,
  table_id uuid not null,
  type public.help_call_type not null,
  status public.help_call_status not null default 'open',
  created_at timestamptz not null default now(),
  claimed_by uuid references public.staff(id) on delete set null,
  claimed_at timestamptz,
  -- When the call finished: done by staff, or cancelled because its tab closed.
  done_at timestamptz,
  -- Unclaimed for 2 minutes (then every 2 minutes): when it last escalated, how often, and which
  -- escalation was last pushed (escalation_pushed_at = the escalated_at that went out).
  escalated_at timestamptz,
  escalation_count int not null default 0 check (escalation_count between 0 and 100000),
  escalation_pushed_at timestamptz,
  foreign key (session_id, restaurant_id) references public.table_sessions (id, restaurant_id) on delete cascade,
  foreign key (table_id, restaurant_id) references public.tables (id, restaurant_id) on delete cascade,
  constraint help_calls_claimed_at check (status <> 'claimed' or claimed_at is not null),
  constraint help_calls_done_at check ((status in ('done', 'cancelled')) = (done_at is not null)),
  constraint help_calls_escalated_at check ((escalation_count = 0) = (escalated_at is null))
);
-- One open or claimed call per type per tab: a repeated tap gets that call back.
create unique index help_calls_one_active_per_type on public.help_calls (session_id, type)
  where status in ('open', 'claimed');
-- Cooldown and the customer's view: a tab's calls by time.
create index help_calls_session_idx on public.help_calls (session_id, created_at);
-- Staff lists and the overview: a restaurant's unfinished calls.
create index help_calls_active_idx on public.help_calls (restaurant_id, created_at) where status in ('open', 'claimed');
-- Escalation scans every restaurant's open calls once a minute.
create index help_calls_open_idx on public.help_calls (created_at) where status = 'open';
-- Deleting a staff member sets claimed_by to null.
create index help_calls_claimed_by_idx on public.help_calls (claimed_by);

alter table public.help_calls enable row level security;
create policy "staff read help calls" on public.help_calls
  for select to authenticated using (public.is_staff_of(restaurant_id));

-- Nobody writes help calls from a browser: customers call through call_help() (service role only) and
-- staff change them through role-checked RPCs. Calls are never deleted (Realtime DELETE events are not
-- filtered by RLS): they end as done or cancelled.
revoke all on public.help_calls from anon, authenticated;
grant select on public.help_calls to authenticated;

-- 2. Push subscriptions: one row per browser endpoint, owned by the staff member who enabled it.
alter table public.staff add constraint staff_id_restaurant_key unique (id, restaurant_id);

create table public.push_subscriptions (
  id uuid primary key default gen_random_uuid(),
  restaurant_id uuid not null references public.restaurants(id) on delete cascade,
  staff_id uuid not null,
  endpoint text not null unique check (endpoint ~ '^https://' and char_length(endpoint) <= 1000),
  p256dh text not null check (char_length(p256dh) between 1 and 200),
  auth text not null check (char_length(auth) between 1 and 100),
  created_at timestamptz not null default now(),
  last_success_at timestamptz,
  foreign key (staff_id, restaurant_id) references public.staff (id, restaurant_id) on delete cascade
);
create index push_subscriptions_staff_idx on public.push_subscriptions (staff_id);
create index push_subscriptions_restaurant_idx on public.push_subscriptions (restaurant_id);

alter table public.push_subscriptions enable row level security;
create policy "staff read own push subscriptions" on public.push_subscriptions
  for select to authenticated using (
    exists (select 1 from public.staff s where s.id = staff_id and s.user_id = auth.uid() and s.active)
  );
create policy "managers read the team's push subscriptions" on public.push_subscriptions
  for select to authenticated using (public.is_manager_of(restaurant_id));

-- Written through save_push_subscription()/delete_push_subscription(); the endpoint and keys are read by
-- the server (service role) only, so browsers get the columns that say who has push and nothing else.
revoke all on public.push_subscriptions from anon, authenticated;
grant select (id, restaurant_id, staff_id, created_at, last_success_at) on public.push_subscriptions to authenticated;

-- 3. Tabs: closed with paid = false means "closed without payment". An open tab is never paid.
alter table public.table_sessions
  add constraint table_sessions_paid_only_when_closed check (status = 'closed' or not paid);

-- 4. Today's overview: tabs closed today and orders placed today, per restaurant.
create index table_sessions_closed_idx on public.table_sessions (restaurant_id, closed_at) where status = 'closed';
create index orders_restaurant_placed_idx on public.orders (restaurant_id, placed_at);

-- 5. Realtime: waiter screens follow help calls; the kitchen's sold-out list follows dishes. menu_items
-- rows are hard-deleted by deleteDish, so clients subscribe to its INSERT and UPDATE events only.
alter publication supabase_realtime add table public.help_calls, public.menu_items;
