# Servdeck Plan 3: Ordering loop — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** A customer places the cart as an order, follows each round on a "My table" page with a live status and countdown, the kitchen works orders from a realtime board (accept with ETA, reject with a reason, ready, served, sold-out toggles), and waiters confirm new tables, serve ready orders and mark a table paid to close its tab — after first landing the database and customer-flow carry-overs from Plan 2's review.

**Architecture:** Three new restaurant-owned tables (`table_sessions` = a table's tab, `orders` = rounds, `order_items` = line snapshots) that nobody writes directly: anon has no access, staff only `SELECT` through RLS. Customers place orders through the server action `placeOrder`, which reads the menu with `get_menu_by_qr`, parses it with zod, prices and validates every line in TypeScript (the single pricing implementation from Plan 2) and then calls the `security definer` RPC `place_order`, executable by the **service role only**, which locks the table, opens the tab if needed, enforces idempotency and rate limits, re-checks availability and writes the order atomically. Staff change orders only through `security definer` RPCs that check role, restaurant and the allowed status transition. Staff screens subscribe to Supabase Realtime `postgres_changes` and re-render from the server (`router.refresh()`); customers poll a server action backed by the anon RPC `get_tab_by_qr` every 5 s.

**Tech Stack:** Next.js 16.4.6 (App Router, `src/proxy.ts`, `cacheComponents` off), React 19.3, TypeScript, Tailwind CSS v4, `@supabase/ssr` 0.12.7 (`createServerClient`, `createBrowserClient`) + `@supabase/supabase-js` 2.119.2 (Postgres, Auth, Realtime), zod 4.6, Vitest 5 (unit), pgTAP via `scripts/run-pgtap.mjs` (database/RLS), Playwright 1.65 (end-to-end).

Spec: `docs/superpowers/specs/2026-11-26-servdeck-design.md` (§2 payment / order timer / table visit, §3 `placeOrder` + abuse protection, §4 `table_sessions` / `orders` / `order_items` + rules, §5.1 steps 3–5, §5.2, §5.3 ready orders / served / tables / mark paid / confirm new table, §6 ordering edge cases) · Roadmap: `docs/superpowers/plans/2026-11-26-servdeck-roadmap.md` (Plan 3 row + "Carry-forward constraints → Plan 3") · Previous plans: `docs/superpowers/plans/2026-11-26-plan-1-foundation.md`, `docs/superpowers/plans/2026-11-26-plan-2-menu.md`.

## Global Constraints

- Package manager: **npm**. Node ≥ 20 (machine has v24). Read `AGENTS.md`: this Next.js has breaking changes; check `node_modules/next/dist/docs/` before using an API this plan does not already show. Docs this plan relies on: `01-app/03-api-reference/03-file-conventions/error.md` (error boundaries receive `{ error, retry }`, not `reset`), `01-app/02-guides/server-actions.md` (actions are dispatched **one at a time per client**; an action that calls `revalidatePath` re-renders the current route in the same response; invoking an action from an event handler or effect), `01-app/03-api-reference/04-functions/use-router.md` (`router.refresh()` re-renders server components and keeps client state), `01-app/03-api-reference/04-functions/generate-metadata.md` (`robots`).
- **How the project runs (hosted Supabase dev project, no Docker):** `npm run db:push` applies migrations via `scripts/supabase-remote.sh` (user-approved `--yes` for this dev project only). `npm run test:db` runs the Node pgTAP runner `scripts/run-pgtap.mjs` over `supabase/tests/*.test.sql`. `npm run db:types` writes `src/lib/supabase/database.types.ts`; always follow it with `npx prettier --write src/lib/supabase/database.types.ts`. `npm test` = Vitest unit tests in `tests/unit/`. `npm run test:e2e` = Playwright; needs `NEXT_PUBLIC_SITE_URL=http://localhost:3000` in `.env.local`; always run it with `--workers=1` (e.g. `npm run test:e2e -- e2e/kitchen.spec.ts --workers=1`). Supabase "Confirm email" is OFF; sign-up/sign-in rate limits are raised to about 1000.
- Playwright reuses a running dev server (`reuseExistingServer: true`).
- The latest applied migration is `20261127000200_image_limit.sql`. This plan adds `20261128000100_ordering.sql` and `20261128000110_ordering_rpcs.sql` (new ones use `202611280001xx_*.sql`).
- Every pgTAP file starts with `begin;` and ends with `rollback;` with **no transaction control in between** (the runner refuses anything else): the tests run against the shared dev database and must never commit. "Service role" pgTAP tests must set `request.jwt.claims` explicitly: `reset role` does **not** clear the claims. Inside one test transaction `now()` never moves, so tests that need time to pass back-date rows as `postgres`.
- Supabase grants `EXECUTE` on every new `public` function to `anon`, `authenticated` and `service_role` and `ALL` on every new table to `anon` and `authenticated` by default. Every migration in this plan therefore revokes explicitly (`from public, anon` or `from public, anon, authenticated`) and grants back only what is needed.
- **e2e locator conventions:** Next injects a route announcer with `role="alert"`, so always scope `getByRole('alert' | 'status')` to the relevant form/region/dialog. Use `exact: true` whenever an accessible name could substring-match another element (`Tables` vs `Live tables`, `Ready` vs `Mark ready`, `Reject` vs `Confirm rejection`, `Confirm` vs `Confirm rejection`, `Round 1` vs `Round 10`). New UI gives every interactive element a unique accessible name within its region; regions/forms/dialogs/articles carry `aria-label`s so tests can scope.
- **Money** is integer **poisha** (1 ৳ = 100 poisha), displayed with `formatTaka` as `৳ 250` / `৳ 250.50` (Latin digits in both languages). `order_items.unit_price_snapshot`, `order_items.line_total` and `orders.total` are **`bigint`** (worst case `unit price × 20` exceeds int4). `formatTaka`/`takaAmount` throw on non-integers: never pass them a computed float.
- `SUPABASE_SECRET_KEY` is read only in `src/lib/supabase/admin.ts`. `createAdminClient()` is used by Plan 1's staff actions and, new in this plan, **only** by `placeOrder` in `src/app/t/[qrCode]/order-actions.ts` to call `place_order`.
- **Trust boundary for orders:** `place_order(p_code, p_request_id, p_lines)` trusts the prices, names and option snapshots in `p_lines` because only the service role can execute it and the only caller is `placeOrder`, which computed them from the menu it just read (`validateSelection` before `unitPrice`, `lineTotal`, `isOrderable`, `cleanNote`). The RPC still re-checks, inside its transaction, that the table and restaurant are active, ordering isn't paused, every dish belongs to the restaurant and is available, and every option belongs to its dish. It computes `line_total` (generated column) and `orders.total` itself. Client-sent prices are never read.
- **Order rules (one place each, keep them in sync):** at most **50 lines** per order (`MAX_LINES`), quantity **1–20** (`MAX_QTY`), note ≤ **140 code points** (`MAX_NOTE`, Postgres `char_length`), rate limit **5 orders per tab per rolling 10 minutes** and **15 seconds** minimum between two orders of a tab (both in `place_order`), ETA **1–180** minutes (default = `restaurants.default_wait_minutes`, ±5 buttons), reject reason **1–140** characters after trimming. Duplicate cart lines (same dish + options + note) are merged by adding quantities.
- **Status flow:** `pending_confirm → placed` (waiter/manager `confirm_order`), `placed → accepted` (kitchen/manager `accept_order`), `accepted → ready` (kitchen/manager `mark_order_ready`), `ready → served` (kitchen/waiter/manager `mark_order_served`), `pending_confirm → rejected` (waiter/manager) and `placed → rejected` (kitchen/manager) via `reject_order`. A tab closes (`close_session`: `paid = true`, `status = 'closed'`, `closed_at`, `closed_by`) only when none of its orders is `pending_confirm`, `placed`, `accepted` or `ready`. The table bill is the sum of `orders.total` over non-rejected orders.
- **Confirm-first-order:** when `restaurants.confirm_first_order` is on, orders of a tab start as `pending_confirm` until a waiter has confirmed one order of that tab (`table_sessions.confirmed_at`); a tab opened while the setting was off is trusted from the start.
- **Live updates:** staff screens subscribe to Realtime `postgres_changes` on `orders` (kitchen) and `orders` + `table_sessions` (live tables) filtered by `restaurant_id`, debounce 250 ms and call `router.refresh()` (never render payloads). They also refresh when the channel (re)subscribes, when the tab becomes visible, and every 30 s as a fallback. A status pill (`role="status"`, name "Live updates") shows `Connecting…`, `Live` or `Reconnecting…`. Customers poll `fetchTab` every **5 s** while the page is visible and immediately when it becomes visible again.
- **Server-action pattern:** call `requireStaff(roles)` first; validate ids with `parseId()`; never return raw `error.message` — map known RPC errors with `staffOrderError()`, everything else with `fail(context, error)`; forms use `useActionState`, and failed actions return `values: formValues(form)` with `key={formKey(state)}` where the form has uncontrolled text inputs.
- **Password gate:** `requireStaff()` redirects any user with `mustChangePassword` to `/app`; only the staff layout and the `/app` home page pass `{ allowMustChangePassword: true }`.
- **Languages:** customer UI strings come from the typed dictionary in `src/lib/i18n.ts` (`Record<Lang, Dictionary>`); every new key gets a natural Bangla translation that differs from the English (`tests/unit/i18n.test.ts` enforces it, calling functions with `('X', 2, 3)`, so never key a function on an enum argument). Order line names show `localized(lang, nameEn, nameBn)`; staff screens stay English.
- **React lint (eslint-plugin-react-hooks 7):** no `Date.now()`/`crypto.*` during render, no synchronous `setState` in an effect body, no reading `ref.current` during render. Clocks use `useNow()` (a `useSyncExternalStore` hook returning `null` on the server); state updates happen in event handlers, timers or after an `await`.
- Images stay ≤ 4 MB (unchanged).
- Commit messages end with a blank line and `Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>` (the commit commands below use a second `-m` for that).
- **Spec deviations (intentional):** (a) **Tab identity = QR code.** A customer's tab is the open `table_sessions` row of the table behind the scanned code; anyone holding the code sees and adds to that tab (spec §2: everyone who scans joins). There is no signed device cookie (spec §3): it would only stop someone *at the table* from seeing the table's own bill, and the printed code is the real secret. (b) The spec's separate "order status page" (§5.1 step 4) and "My table" (step 5) are one page, `/t/[qrCode]/table`, showing every round's status bar and countdown. It is its own route rather than a section of the menu page: the menu page stays as it is, the polling lives in one client component, and customers and tests get a URL to come back to. (c) Customers poll every 5 s instead of using Realtime (anon has no table access, and polling a `security definer` RPC keeps it that way). (d) Confirm-first-order keeps applying to a tab until one of its orders is confirmed (a rejected first order does not unlock the tab). (e) Only orders with status `placed` are rejected by the kitchen; once accepted, an order can only go forward. (f) The waiter's live tables screen (`/app/live`) is built here because confirm / serve / close need it; Plan 4 adds help calls, push and the manager overview on top.
- **Test baselines:** Plans 1–2 left **203** unit tests (17 files), **99** pgTAP assertions (2 files) and **30** e2e tests (7 specs), all passing. They must keep passing; only the edits listed in Tasks 1, 7, 8, 9 and 11 touch existing tests, on purpose. End of Plan 3: **301** unit tests (24 files), **207** pgTAP assertions (4 files), **41** e2e tests (10 specs).

## File Structure

```
README.md                                       + Ordering section (rate limits, service role, Realtime)
supabase/migrations/
  20261128000100_ordering.sql                   strict photo/logo paths, option indexes, table_sessions/orders/order_items, RLS, Realtime publication
  20261128000110_ordering_rpcs.sql              place_order, order_json, get_tab_by_qr, get_open_tabs, acting_staff_id, staff transitions, set_dish_available
supabase/tests/
  menu_rls.test.sql                             uuid photo fixture + 2 strict-path assertions (45)
  ordering_rls.test.sql                         privileges, constraints, RLS, Realtime, bigint, dish deletion (27) — new
  ordering_rpc.test.sql                         every RPC by role and restaurant, transitions, idempotency, rate limit, re-checks (79) — new
src/lib/
  supabase/database.types.ts                    regenerated (Tasks 1, 2)
  supabase/browser.ts                           createBrowserSupabase() — new
  use-now.ts                                    useNow(intervalMs) — new
  i18n.ts                                       + ordering / My table strings; − orderingOpensSoon
  menu/parse.ts                                 customerMenuSchema, parseCustomerMenu — new
  orders/schemas.ts                             order/tab zod schemas + types, parseTabSnapshot, parseOpenTabs, etaSchema, rejectReasonSchema — new
  orders/build.ts                               buildOrder (per-line reasons, merging) — new
  orders/request.ts                             requestIdFor, newRequestId, pendingRequestKey — new
  orders/errors.ts                              PlaceOrderResult, placeOrderRpcFailure, staffOrderError — new
  orders/status.ts                              progress steps, totals, countdown, ETA clamp, kitchen columns, applySnapshot — new
  orders/load.ts                                loadOpenTabs (staff, RLS) — new
src/app/t/[qrCode]/
  page.tsx                                      uses loadCustomerMenu + CustomerHeader (zod-parsed menu, "My table" link)
  load.ts                                       loadCustomerMenu, loadTab — new
  customer-header.tsx                           header shared by menu and My table — new
  order-actions.ts                              placeOrder, fetchTab (server actions) — new
  use-place-order.ts                            request-id reuse, submit state — new
  use-cart.ts                                   + clear()
  cart-panel.tsx                                Place order, per-line problems, focus fallback
  menu-view.tsx                                 wires ordering; persistent "Added to cart" live region; sold-out card styling
  dish-sheet.tsx                                skips option groups with no options; no backdrop discard
  use-modal-dialog.ts                           scroll lock; closeOnBackdrop option
  error.tsx                                     bilingual error boundary — new
  table/page.tsx, table/tab-view.tsx            My table page with polling + countdown — new
src/app/app/
  layout.tsx                                    role-aware nav: Kitchen, Live tables
  page.tsx                                      kitchen/waiter home links
  live-updates.tsx                              Realtime subscription → router.refresh() — new
  orders/actions.ts                             acceptOrder, rejectOrder, markOrderReady, markOrderServed, confirmOrder, closeTab — new
  orders/order-lines.tsx, order-action-button.tsx, reject-order-form.tsx — new
  kitchen/page.tsx, kitchen-board.tsx, use-order-chime.ts — new
  kitchen/actions.ts, sold-out-list.tsx         kitchen availability toggle — new
  live/page.tsx, live/tab-card.tsx              live tables + mark paid & close — new
tests/unit/
  menu-parse, order-schemas, order-build, order-request, order-errors, order-status, place-order (.test.ts) — new
e2e/
  helpers.ts                                    + addTableLinks, setUpOrderingRestaurant, orderDishes, createStaff, logIn, openStaffSession, openLiveScreen
  staff.spec.ts                                 uses shared createStaff/logIn; exact "Tables" link
  customer-menu.spec.ts                         Place order, polish assertions, Bangla dish sheet
  checkout.spec.ts                              place order, sold out at checkout, idempotent retry — new
  kitchen.spec.ts                               role nav, live board accept/ready + countdown, reject, sold-out toggle — new
  live-tables.spec.ts                           full loop to close + next tab, confirm-first-order, close guard — new
```

---

### Task 1: Ordering schema, RLS, Realtime and the Plan 2 database carry-overs

Lands the three ordering tables with no write path for app users, adds them to Realtime, and folds in the roadmap's strict photo/logo path checks and option indexes.

**Files:**
- Create: `supabase/migrations/20261128000100_ordering.sql`
- Create: `supabase/tests/ordering_rls.test.sql`
- Modify: `supabase/tests/menu_rls.test.sql` (photo fixture + 2 assertions, plan 43 → 45)
- Modify: `src/lib/supabase/database.types.ts` (regenerated)

**Interfaces:**
- Consumes: `public.restaurants`, `public.staff`, `public.tables`, `public.menu_items`, `public.option_groups`, `public.options`, `is_staff_of(uuid)` (Plans 1–2).
- Produces:
  - Enums `public.session_status ('open','closed')`, `public.order_status ('pending_confirm','placed','accepted','ready','served','rejected')`.
  - `public.tables` gains `unique (id, restaurant_id)` (`tables_id_restaurant_key`).
  - `public.table_sessions (id, restaurant_id, table_id, status session_status default 'open', opened_at, confirmed_at, closed_at, paid bool default false, closed_by → staff(id) on delete set null)`; `(table_id, restaurant_id)` → `tables`; `unique (id, restaurant_id)`; partial unique index `table_sessions_one_open_per_table (table_id) where status = 'open'`; check `(status = 'closed') = (closed_at is not null)`.
  - `public.orders (id, restaurant_id, session_id, round_no 1–1000, request_id uuid unique, status order_status, total bigint ≥ 0 default 0, placed_at, accepted_at, eta_minutes 1–180, ready_at, served_at, rejected_at, reject_reason 1–140)`; `(session_id, restaurant_id)` → `table_sessions`; `unique (session_id, round_no)`, `unique (id, restaurant_id)`; checks `orders_accepted_has_eta`, `orders_rejected_has_reason`.
  - `public.order_items (id, restaurant_id, order_id, item_id → menu_items(id) on delete set null, name_snapshot_en 1–80, name_snapshot_bn ≤ 80, unit_price_snapshot bigint ≥ 0, qty 1–20, line_total bigint generated = unit_price_snapshot × qty, note ≤ 140 code points, options_snapshot jsonb array, sort)`; `(order_id, restaurant_id)` → `orders`.
  - RLS: `authenticated` may only `SELECT` the three tables, rows of restaurants they are active staff of; `anon` has no privileges.
  - Publication `supabase_realtime` includes `public.orders` and `public.table_sessions`.
  - Checks `menu_items_photo_path_format` (`^<restaurant_id>/items/<uuid>\.(jpg|png|webp)$`) and `restaurants_logo_path_format` (`^<id>/logo/<uuid>\.(jpg|png|webp)$`) replace the Plan 2 prefix checks; indexes `option_groups_restaurant_idx`, `options_restaurant_idx`.

- [ ] **Step 1: Write the failing pgTAP file**

`supabase/tests/ordering_rls.test.sql`:

```sql
begin;
create extension if not exists pgtap with schema extensions;
select plan(27);

-- Fixtures (run as postgres, which bypasses RLS)
insert into auth.users (id, email) values
  ('30000000-0000-0000-0000-0000000000a1', 'ordrls-kim@example.com'),
  ('30000000-0000-0000-0000-0000000000b1', 'ordrls-bob@example.com');

insert into public.restaurants (id, name, slug) values
  ('3a3a3a3a-0000-0000-0000-000000000001', 'Rls Alpha', 'ordrls-alpha-test'),
  ('3b3b3b3b-0000-0000-0000-000000000002', 'Rls Beta', 'ordrls-beta-test');

insert into public.staff (restaurant_id, user_id, name, role, phone, is_owner) values
  ('3a3a3a3a-0000-0000-0000-000000000001', '30000000-0000-0000-0000-0000000000a1', 'Rls Kim', 'kitchen', '+8801799930001', false),
  ('3b3b3b3b-0000-0000-0000-000000000002', '30000000-0000-0000-0000-0000000000b1', 'Rls Bob', 'manager', null, true);

insert into public.tables (id, restaurant_id, label, qr_code) values
  ('3d000000-0000-0000-0000-000000000001', '3a3a3a3a-0000-0000-0000-000000000001', 'A1', 'aaaaaaaaaaaaaaaaaaaaaaaaaaaa4001'),
  ('3d000000-0000-0000-0000-000000000002', '3b3b3b3b-0000-0000-0000-000000000002', 'B1', 'bbbbbbbbbbbbbbbbbbbbbbbbbbbb4001');

insert into public.menu_categories (id, restaurant_id, name_en) values
  ('3f000000-0000-0000-0000-000000000001', '3a3a3a3a-0000-0000-0000-000000000001', 'Mains');
insert into public.menu_items (id, restaurant_id, category_id, name_en, price) values
  ('3e000000-0000-0000-0000-000000000001', '3a3a3a3a-0000-0000-0000-000000000001', '3f000000-0000-0000-0000-000000000001', 'Biryani', 25000);

insert into public.table_sessions (id, restaurant_id, table_id) values
  ('3c000000-0000-0000-0000-000000000001', '3a3a3a3a-0000-0000-0000-000000000001', '3d000000-0000-0000-0000-000000000001');
insert into public.orders (id, restaurant_id, session_id, round_no, request_id, status, total) values
  ('3c100000-0000-0000-0000-000000000001', '3a3a3a3a-0000-0000-0000-000000000001', '3c000000-0000-0000-0000-000000000001',
   1, '9c000000-0000-0000-0000-000000000001', 'placed', 60000);
insert into public.order_items (restaurant_id, order_id, item_id, name_snapshot_en, unit_price_snapshot, qty) values
  ('3a3a3a3a-0000-0000-0000-000000000001', '3c100000-0000-0000-0000-000000000001', '3e000000-0000-0000-0000-000000000001', 'Biryani', 30000, 2);

-- Privileges: orders arrive through place_order() and change through staff RPCs only
select ok(
  not has_table_privilege('anon', 'public.table_sessions', 'select')
    and not has_table_privilege('anon', 'public.orders', 'select')
    and not has_table_privilege('anon', 'public.order_items', 'select'),
  'anon has no access to tabs, orders or order lines');
select ok(
  not has_table_privilege('authenticated', 'public.table_sessions', 'insert, update, delete')
    and not has_table_privilege('authenticated', 'public.orders', 'insert, update, delete')
    and not has_table_privilege('authenticated', 'public.order_items', 'insert, update, delete'),
  'signed-in users cannot write tabs, orders or order lines directly');
select ok(
  has_table_privilege('authenticated', 'public.table_sessions', 'select')
    and has_table_privilege('authenticated', 'public.orders', 'select')
    and has_table_privilege('authenticated', 'public.order_items', 'select'),
  'staff read them through RLS');

-- Realtime
select ok(
  exists (select 1 from pg_publication_tables
          where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = 'orders'),
  'orders are published to Realtime');
select ok(
  exists (select 1 from pg_publication_tables
          where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = 'table_sessions'),
  'tabs are published to Realtime');

-- Plan 2 carry-over: RLS on option rows filters by restaurant_id
select ok(
  exists (select 1 from pg_indexes where schemaname = 'public' and indexname = 'option_groups_restaurant_idx')
    and exists (select 1 from pg_indexes where schemaname = 'public' and indexname = 'options_restaurant_idx'),
  'option groups and options are indexed by restaurant');

-- Constraints
select throws_ok(
  $$ insert into public.table_sessions (restaurant_id, table_id)
     values ('3a3a3a3a-0000-0000-0000-000000000001', '3d000000-0000-0000-0000-000000000001') $$,
  '23505', null,
  'a table has at most one open tab');
select throws_ok(
  $$ insert into public.table_sessions (restaurant_id, table_id, status)
     values ('3a3a3a3a-0000-0000-0000-000000000001', '3d000000-0000-0000-0000-000000000001', 'closed') $$,
  '23514', null,
  'a closed tab records when it closed');
select throws_ok(
  $$ insert into public.table_sessions (restaurant_id, table_id)
     values ('3a3a3a3a-0000-0000-0000-000000000001', '3d000000-0000-0000-0000-000000000002') $$,
  '23503', null,
  'a tab belongs to a table of the same restaurant');
select throws_ok(
  $$ update public.orders set reject_reason = 'No' where id = '3c100000-0000-0000-0000-000000000001' $$,
  '23514', null,
  'only rejected orders carry a reject reason');
select throws_ok(
  $$ insert into public.order_items (restaurant_id, order_id, name_snapshot_en, unit_price_snapshot, qty)
     values ('3a3a3a3a-0000-0000-0000-000000000001', '3c100000-0000-0000-0000-000000000001', 'Too many', 100, 21) $$,
  '23514', null,
  'a line has at most 20 of a dish');
select throws_ok(
  $$ insert into public.order_items (restaurant_id, order_id, name_snapshot_en, unit_price_snapshot, qty, note)
     values ('3a3a3a3a-0000-0000-0000-000000000001', '3c100000-0000-0000-0000-000000000001', 'Biryani', 100, 1, repeat('é', 141)) $$,
  '23514', null,
  'notes are limited to 140 characters');
select lives_ok(
  $$ insert into public.order_items (restaurant_id, order_id, item_id, name_snapshot_en, unit_price_snapshot, qty, note)
     values ('3a3a3a3a-0000-0000-0000-000000000001', '3c100000-0000-0000-0000-000000000001',
             '3e000000-0000-0000-0000-000000000001', 'Biryani', 100, 1, repeat('😀', 140)) $$,
  'note length is counted in code points, like cleanNote()');
select lives_ok(
  $$ insert into public.order_items (restaurant_id, order_id, item_id, name_snapshot_en, unit_price_snapshot, qty)
     values ('3a3a3a3a-0000-0000-0000-000000000001', '3c100000-0000-0000-0000-000000000001',
             '3e000000-0000-0000-0000-000000000001', 'Biryani', 150000000, 20) $$,
  'line amounts beyond int4 are stored');
select is(
  (select line_total from public.order_items where unit_price_snapshot = 150000000),
  3000000000::bigint, 'line totals are bigint poisha');
select is(
  (select line_total from public.order_items where unit_price_snapshot = 30000),
  60000::bigint, 'the line total is unit price × quantity');

-- Kim, kitchen at Alpha
set local role authenticated;
set local request.jwt.claims to '{"sub":"30000000-0000-0000-0000-0000000000a1","role":"authenticated"}';
select is((select count(*)::int from public.orders), 1, 'kitchen staff read their restaurant''s orders');
select is((select count(*)::int from public.order_items), 3, 'and their order lines');
select is((select count(*)::int from public.table_sessions), 1, 'and their tabs');
select throws_ok(
  $$ insert into public.orders (restaurant_id, session_id, round_no, request_id, status)
     values ('3a3a3a3a-0000-0000-0000-000000000001', '3c000000-0000-0000-0000-000000000001', 2,
             '9c000000-0000-0000-0000-000000000002', 'placed') $$,
  '42501', null,
  'staff cannot insert orders directly');
select throws_ok(
  $$ update public.table_sessions set paid = true $$,
  '42501', null,
  'staff cannot mark a tab paid directly');
select throws_ok(
  $$ delete from public.order_items $$,
  '42501', null,
  'staff cannot delete order lines');

-- Bob, manager of Beta
set local request.jwt.claims to '{"sub":"30000000-0000-0000-0000-0000000000b1","role":"authenticated"}';
select is((select count(*)::int from public.orders), 0, 'another restaurant sees none of these orders');
select is((select count(*)::int from public.table_sessions), 0, 'nor these tabs');

-- Anonymous customer
set local request.jwt.claims to '{"role":"anon"}';
set local role anon;
select throws_ok(
  $$ select id from public.table_sessions $$,
  '42501', null,
  'anon cannot read tabs directly');
reset role;

-- Deleting a dish keeps its order lines (roadmap: on delete set null, never NO ACTION)
select lives_ok(
  $$ delete from public.menu_items where id = '3e000000-0000-0000-0000-000000000001' $$,
  'a dish that was ordered can still be deleted');
select is(
  (select count(*)::int from public.order_items where item_id is null and name_snapshot_en = 'Biryani'),
  3, 'its order lines keep their snapshot');

select * from finish();
rollback;
```

- [ ] **Step 2: Update `supabase/tests/menu_rls.test.sql` for strict image paths**

Change `select plan(43);` to:

```sql
select plan(45);
```

Replace the Ann block's photo test:

```sql
select lives_ok(
  $$ update public.menu_items
     set price = 26000, photo_path = 'a1a1a1a1-0000-0000-0000-000000000001/items/biryani.png'
     where id = 'd0000000-0000-0000-0000-000000000001' $$,
  'a manager can edit a dish and set a photo in their folder');
```

with:

```sql
select lives_ok(
  $$ update public.menu_items
     set price = 26000,
         photo_path = 'a1a1a1a1-0000-0000-0000-000000000001/items/0b9c1f2e-1111-4222-8333-444455556666.png'
     where id = 'd0000000-0000-0000-0000-000000000001' $$,
  'a manager can edit a dish and set a photo in their folder');
select throws_ok(
  $$ update public.menu_items set photo_path = 'a1a1a1a1-0000-0000-0000-000000000001/items/biryani.png'
     where id = 'd0000000-0000-0000-0000-000000000001' $$,
  '23514', null,
  'a dish photo is named <uuid>.<jpg|png|webp>');
select throws_ok(
  $$ update public.restaurants
     set logo_path = 'a1a1a1a1-0000-0000-0000-000000000001/logo/0b9c1f2e-1111-4222-8333-444455556666.gif'
     where id = 'a1a1a1a1-0000-0000-0000-000000000001' $$,
  '23514', null,
  'a logo is named <uuid>.<jpg|png|webp>');
```

And in the anonymous-customer block replace:

```sql
select is(
  public.get_menu_by_qr('aaaaaaaaaaaaaaaaaaaaaaaaaaaa1001') #>> '{categories,0,items,0,photoPath}',
  'a1a1a1a1-0000-0000-0000-000000000001/items/biryani.png', 'photo paths are included');
```

with:

```sql
select is(
  public.get_menu_by_qr('aaaaaaaaaaaaaaaaaaaaaaaaaaaa1001') #>> '{categories,0,items,0,photoPath}',
  'a1a1a1a1-0000-0000-0000-000000000001/items/0b9c1f2e-1111-4222-8333-444455556666.png', 'photo paths are included');
```

- [ ] **Step 3: Run the database tests to verify they fail**

Run: `npm run test:db`
Expected: FAIL — `ordering_rls.test.sql` errors with `relation "public.table_sessions" does not exist (code 42P01)`; `menu_rls.test.sql` reports `not ok` for "a dish photo is named <uuid>.<jpg|png|webp>" and the logo test (the old prefix checks accept them); `RESULT: FAIL`.

- [ ] **Step 4: Write the migration**

`supabase/migrations/20261128000100_ordering.sql`:

```sql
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
```

- [ ] **Step 5: Push and regenerate types**

Run:

```bash
npm run db:push
npm run db:types
npx prettier --write src/lib/supabase/database.types.ts
```

Expected: `db:push` lists `20261128000100_ordering.sql` and ends with `Finished supabase db push.`; `database.types.ts` now has `table_sessions`, `orders` and `order_items` under `Tables` (with `line_total` in `Row`) and `session_status` / `order_status` under `Enums`.

- [ ] **Step 6: Run the database tests to verify they pass**

Run: `npm run test:db`
Expected: `foundation_rls.test.sql` 56 ok, `menu_rls.test.sql` 45 ok, `ordering_rls.test.sql` 27 ok, `RESULT: PASS`.

- [ ] **Step 7: Commit**

```bash
git add supabase/migrations/20261128000100_ordering.sql supabase/tests/ordering_rls.test.sql supabase/tests/menu_rls.test.sql src/lib/supabase/database.types.ts
git commit -m "feat: add tabs, orders and order lines with read-only RLS, Realtime and strict image paths" -m "Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
```

---

### Task 2: Ordering RPCs — place, read, transition, close, availability

Every write to the ordering tables goes through these functions. `place_order` is for the server only; the staff RPCs check role, restaurant and transition; the read RPCs give customers their tab and staff their open tabs.

**Files:**
- Create: `supabase/migrations/20261128000110_ordering_rpcs.sql`
- Create: `supabase/tests/ordering_rpc.test.sql`
- Modify: `src/lib/supabase/database.types.ts` (regenerated)

**Interfaces:**
- Consumes: Task 1 tables and enums; `public.staff_role`; `public.restaurants.default_wait_minutes`, `confirm_first_order`, `ordering_paused`, `status`.
- Produces (SQL; `void` functions return nothing; errors are `raise exception '<message>' using errcode = …`):
  - `public.place_order(p_code text, p_request_id uuid, p_lines jsonb) returns jsonb` — **service_role only**. `p_lines` is a JSON array (1–50) of `{ "itemId": uuid, "nameEn": text, "nameBn": text, "unitPrice": int poisha, "qty": 1–20, "note": text, "options": [{ "id": uuid, "nameEn": text, "nameBn": text, "priceDelta": int }] }`. Returns `{ "orderId": uuid, "status": "placed" | "pending_confirm" | …, "duplicate": bool }`. Errors: `invalid_lines` (22023), `table_inactive`, `request_conflict`, `ordering_paused`, `too_soon`, `rate_limited`, `item_unavailable` (P0001; `detail` = the item id).
  - `public.order_json(p_order_id uuid) returns jsonb` (security invoker; authenticated) — `{ id, roundNo, status, total, placedAt, acceptedAt, etaMinutes, readyAt, servedAt, rejectReason, items: [{ nameEn, nameBn, unitPrice, qty, lineTotal, note, options }] }` (timestamps ISO strings, money numbers in poisha).
  - `public.get_tab_by_qr(p_code text) returns jsonb` (anon + authenticated) — `null` for an unknown/inactive code or suspended restaurant; otherwise `{ "now": timestamptz, "tab": null | { "id", "openedAt", "orders": [order_json…] by round } }`.
  - `public.get_open_tabs(p_restaurant_id uuid) returns jsonb` (security invoker; authenticated, RLS applies) — `[{ "id", "tableLabel", "openedAt", "orders": [order_json…] }]` ordered by `opened_at`.
  - `public.acting_staff_id(p_restaurant_id uuid, p_roles public.staff_role[]) returns uuid` — internal (no app role may execute); raises `not_allowed` (42501).
  - Staff RPCs (authenticated): `accept_order(p_order_id uuid, p_eta_minutes int default null)`, `reject_order(p_order_id uuid, p_reason text)`, `mark_order_ready(p_order_id uuid)`, `mark_order_served(p_order_id uuid)`, `confirm_order(p_order_id uuid)`, `close_session(p_session_id uuid)`, `set_dish_available(p_item_id uuid, p_available boolean)`. Errors: `order_not_found` / `tab_not_found` / `item_not_found` (P0002), `not_allowed` (42501), `wrong_status`, `tab_not_open`, `tab_has_active_orders` (P0001), `invalid_eta`, `invalid_reason`, `invalid_availability` (22023).
  - Generated TS (after `db:types`): e.g. `place_order: { Args: { p_code: string; p_lines: Json; p_request_id: string }; Returns: Json }`, `accept_order: { Args: { p_eta_minutes?: number; p_order_id: string }; Returns: undefined }`, `get_open_tabs: { Args: { p_restaurant_id: string }; Returns: Json }`, `get_tab_by_qr: { Args: { p_code: string }; Returns: Json }`.

- [ ] **Step 1: Write the failing pgTAP file**

`supabase/tests/ordering_rpc.test.sql`:

```sql
begin;
create extension if not exists pgtap with schema extensions;
select plan(79);

-- Fixtures (run as postgres, which bypasses RLS)
insert into auth.users (id, email) values
  ('20000000-0000-0000-0000-0000000000a1', 'ordrpc-ann@example.com'),
  ('20000000-0000-0000-0000-0000000000a2', 'ordrpc-kim@example.com'),
  ('20000000-0000-0000-0000-0000000000a3', 'ordrpc-will@example.com'),
  ('20000000-0000-0000-0000-0000000000b1', 'ordrpc-bob@example.com');

insert into public.restaurants (id, name, slug, default_wait_minutes) values
  ('2a2a2a2a-0000-0000-0000-000000000001', 'Order Alpha', 'ordrpc-alpha-test', 20),
  ('2b2b2b2b-0000-0000-0000-000000000002', 'Order Beta', 'ordrpc-beta-test', 20);

insert into public.staff (id, restaurant_id, user_id, name, role, phone, is_owner) values
  ('2c000000-0000-0000-0000-0000000000a1', '2a2a2a2a-0000-0000-0000-000000000001', '20000000-0000-0000-0000-0000000000a1', 'Ord Ann', 'manager', null, true),
  ('2c000000-0000-0000-0000-0000000000a2', '2a2a2a2a-0000-0000-0000-000000000001', '20000000-0000-0000-0000-0000000000a2', 'Ord Kim', 'kitchen', '+8801799920002', false),
  ('2c000000-0000-0000-0000-0000000000a3', '2a2a2a2a-0000-0000-0000-000000000001', '20000000-0000-0000-0000-0000000000a3', 'Ord Will', 'waiter', '+8801799920003', false),
  ('2c000000-0000-0000-0000-0000000000b1', '2b2b2b2b-0000-0000-0000-000000000002', '20000000-0000-0000-0000-0000000000b1', 'Ord Bob', 'manager', null, true);

insert into public.tables (id, restaurant_id, label, qr_code) values
  ('2d000000-0000-0000-0000-000000000001', '2a2a2a2a-0000-0000-0000-000000000001', 'A1', 'aaaaaaaaaaaaaaaaaaaaaaaaaaaa3001'),
  ('2d000000-0000-0000-0000-000000000002', '2a2a2a2a-0000-0000-0000-000000000001', 'A2', 'aaaaaaaaaaaaaaaaaaaaaaaaaaaa3002'),
  ('2d000000-0000-0000-0000-000000000003', '2b2b2b2b-0000-0000-0000-000000000002', 'B1', 'bbbbbbbbbbbbbbbbbbbbbbbbbbbb3001');

insert into public.menu_categories (id, restaurant_id, name_en) values
  ('2f000000-0000-0000-0000-000000000001', '2a2a2a2a-0000-0000-0000-000000000001', 'Mains'),
  ('2f000000-0000-0000-0000-000000000002', '2b2b2b2b-0000-0000-0000-000000000002', 'Beta Mains');

insert into public.menu_items (id, restaurant_id, category_id, name_en, name_bn, price, available) values
  ('2e000000-0000-0000-0000-000000000001', '2a2a2a2a-0000-0000-0000-000000000001', '2f000000-0000-0000-0000-000000000001', 'Biryani', 'বিরিয়ানি', 25000, true),
  ('2e000000-0000-0000-0000-000000000002', '2a2a2a2a-0000-0000-0000-000000000001', '2f000000-0000-0000-0000-000000000001', 'Mango Lassi', '', 12000, true),
  ('2e000000-0000-0000-0000-000000000003', '2a2a2a2a-0000-0000-0000-000000000001', '2f000000-0000-0000-0000-000000000001', 'Fish Curry', '', 18000, false),
  ('2e000000-0000-0000-0000-000000000004', '2b2b2b2b-0000-0000-0000-000000000002', '2f000000-0000-0000-0000-000000000002', 'Beta Burger', '', 30000, true);

insert into public.option_groups (id, restaurant_id, item_id, name_en, min_select, max_select) values
  ('2e100000-0000-0000-0000-000000000001', '2a2a2a2a-0000-0000-0000-000000000001', '2e000000-0000-0000-0000-000000000001', 'Size', 1, 1);
insert into public.options (id, restaurant_id, group_id, name_en, name_bn, price_delta) values
  ('2e200000-0000-0000-0000-000000000001', '2a2a2a2a-0000-0000-0000-000000000001', '2e100000-0000-0000-0000-000000000001', 'Regular', '', 0),
  ('2e200000-0000-0000-0000-000000000002', '2a2a2a2a-0000-0000-0000-000000000001', '2e100000-0000-0000-0000-000000000001', 'Large', 'বড়', 5000);

-- Order lines below are what placeOrder() sends: prices already computed by the app.
-- Biryani (Large) × 2 = '[{"itemId":"2e000000-…-0001", … "unitPrice":30000,"qty":2, …}]'
-- Mango Lassi × 1     = '[{"itemId":"2e000000-…-0002", … "unitPrice":12000,"qty":1, …}]'

-- Who may call what
select ok(
  not has_function_privilege('anon', 'public.place_order(text, uuid, jsonb)', 'execute')
    and not has_function_privilege('authenticated', 'public.place_order(text, uuid, jsonb)', 'execute')
    and has_function_privilege('service_role', 'public.place_order(text, uuid, jsonb)', 'execute'),
  'only the service role can place orders');
select ok(
  has_function_privilege('anon', 'public.get_tab_by_qr(text)', 'execute'),
  'customers can read their tab');
select ok(
  not has_function_privilege('anon', 'public.accept_order(uuid, integer)', 'execute')
    and not has_function_privilege('anon', 'public.reject_order(uuid, text)', 'execute')
    and not has_function_privilege('anon', 'public.mark_order_ready(uuid)', 'execute')
    and not has_function_privilege('anon', 'public.mark_order_served(uuid)', 'execute')
    and not has_function_privilege('anon', 'public.confirm_order(uuid)', 'execute')
    and not has_function_privilege('anon', 'public.close_session(uuid)', 'execute')
    and not has_function_privilege('anon', 'public.set_dish_available(uuid, boolean)', 'execute')
    and not has_function_privilege('anon', 'public.get_open_tabs(uuid)', 'execute')
    and not has_function_privilege('anon', 'public.order_json(uuid)', 'execute'),
  'anon cannot call any staff RPC');
select ok(
  not has_function_privilege('anon', 'public.acting_staff_id(uuid, public.staff_role[])', 'execute')
    and not has_function_privilege('authenticated', 'public.acting_staff_id(uuid, public.staff_role[])', 'execute'),
  'the role check helper is internal');

-- The server places orders (service role)
set local request.jwt.claims to '{"role":"service_role"}';
set local role service_role;
select is(
  public.place_order('aaaaaaaaaaaaaaaaaaaaaaaaaaaa3001', '9a000000-0000-0000-0000-000000000001',
    '[{"itemId":"2e000000-0000-0000-0000-000000000001","nameEn":"Biryani","nameBn":"বিরিয়ানি","unitPrice":30000,"qty":2,"note":"no onions","options":[{"id":"2e200000-0000-0000-0000-000000000002","nameEn":"Large","nameBn":"বড়","priceDelta":5000}]}]'
  ) ->> 'status',
  'placed', 'the first order of a new tab is placed');
reset role;
select is(
  (select round_no || ':' || total from public.orders where request_id = '9a000000-0000-0000-0000-000000000001'),
  '1:60000', 'it is round 1 and costs what the app priced: (250 + 50) × 2');
select is(
  (select count(*)::int from public.table_sessions where table_id = '2d000000-0000-0000-0000-000000000001' and status = 'open'),
  1, 'placing the first order opened a tab');
select is(
  (select i.name_snapshot_bn || '|' || i.note || '|' || (i.options_snapshot -> 0 ->> 'nameEn') || '|' || i.line_total
   from public.order_items i join public.orders o on o.id = i.order_id
   where o.request_id = '9a000000-0000-0000-0000-000000000001'),
  'বিরিয়ানি|no onions|Large|60000', 'order lines snapshot names, note, options and totals');

set local role service_role;
select is(
  public.place_order('aaaaaaaaaaaaaaaaaaaaaaaaaaaa3001', '9a000000-0000-0000-0000-000000000001',
    '[{"itemId":"2e000000-0000-0000-0000-000000000001","nameEn":"Biryani","nameBn":"বিরিয়ানি","unitPrice":30000,"qty":2,"note":"no onions","options":[{"id":"2e200000-0000-0000-0000-000000000002","nameEn":"Large","nameBn":"বড়","priceDelta":5000}]}]'
  ) ->> 'orderId',
  (select id::text from public.orders where request_id = '9a000000-0000-0000-0000-000000000001'),
  'a retry with the same request id returns the same order');
select is(
  (select count(*)::int from public.orders o join public.table_sessions s on s.id = o.session_id
   where s.table_id = '2d000000-0000-0000-0000-000000000001'),
  1, 'and places nothing new');
select throws_ok(
  $$ select public.place_order('aaaaaaaaaaaaaaaaaaaaaaaaaaaa3001', '9a000000-0000-0000-0000-000000000002',
     '[{"itemId":"2e000000-0000-0000-0000-000000000002","nameEn":"Mango Lassi","nameBn":"","unitPrice":12000,"qty":1,"note":"","options":[]}]') $$,
  'P0001', 'too_soon',
  'a tab cannot order again within 15 seconds');
reset role;
update public.orders set placed_at = now() - interval '1 minute'
  where request_id = '9a000000-0000-0000-0000-000000000001';
set local role service_role;
select is(
  public.place_order('aaaaaaaaaaaaaaaaaaaaaaaaaaaa3001', '9a000000-0000-0000-0000-000000000002',
    '[{"itemId":"2e000000-0000-0000-0000-000000000002","nameEn":"Mango Lassi","nameBn":"","unitPrice":12000,"qty":1,"note":"","options":[]}]'
  ) ->> 'status',
  'placed', 'a later order of the same tab is placed');
reset role;
select is(
  (select round_no from public.orders where request_id = '9a000000-0000-0000-0000-000000000002'),
  2, 'and becomes round 2');

-- Rate limit: at most 5 orders per tab in 10 minutes. Three more recent rounds fill the window.
update public.orders set placed_at = now() - interval '2 minutes'
  where request_id = '9a000000-0000-0000-0000-000000000002';
insert into public.orders (restaurant_id, session_id, round_no, request_id, status, placed_at)
select '2a2a2a2a-0000-0000-0000-000000000001', s.id, n,
       ('9b000000-0000-0000-0000-00000000000' || n)::uuid, 'placed', now() - interval '2 minutes'
from public.table_sessions s, generate_series(3, 5) as n
where s.table_id = '2d000000-0000-0000-0000-000000000001' and s.status = 'open';
set local role service_role;
select throws_ok(
  $$ select public.place_order('aaaaaaaaaaaaaaaaaaaaaaaaaaaa3001', '9a000000-0000-0000-0000-000000000003',
     '[{"itemId":"2e000000-0000-0000-0000-000000000002","nameEn":"Mango Lassi","nameBn":"","unitPrice":12000,"qty":1,"note":"","options":[]}]') $$,
  'P0001', 'rate_limited',
  'a tab cannot place more than 5 orders in 10 minutes');
reset role;
delete from public.orders where request_id::text like '9b000000-%';

-- Re-checks inside the transaction (table A2 has no tab yet)
set local role service_role;
select throws_ok(
  $$ select public.place_order('aaaaaaaaaaaaaaaaaaaaaaaaaaaa3002', '9a000000-0000-0000-0000-000000000004',
     '[{"itemId":"2e000000-0000-0000-0000-000000000003","nameEn":"Fish Curry","nameBn":"","unitPrice":18000,"qty":1,"note":"","options":[]}]') $$,
  'P0001', 'item_unavailable',
  'a dish marked unavailable is refused');
select throws_ok(
  $$ select public.place_order('aaaaaaaaaaaaaaaaaaaaaaaaaaaa3002', '9a000000-0000-0000-0000-000000000004',
     '[{"itemId":"2e000000-0000-0000-0000-000000000004","nameEn":"Beta Burger","nameBn":"","unitPrice":1,"qty":1,"note":"","options":[]}]') $$,
  'P0001', 'item_unavailable',
  'another restaurant''s dish is refused');
select throws_ok(
  $$ select public.place_order('aaaaaaaaaaaaaaaaaaaaaaaaaaaa3002', '9a000000-0000-0000-0000-000000000004',
     '[{"itemId":"2e000000-0000-0000-0000-000000000002","nameEn":"Mango Lassi","nameBn":"","unitPrice":17000,"qty":1,"note":"","options":[{"id":"2e200000-0000-0000-0000-000000000002","nameEn":"Large","nameBn":"","priceDelta":5000}]}]') $$,
  'P0001', 'item_unavailable',
  'an option of another dish is refused');
reset role;
select is(
  (select count(*)::int from public.table_sessions where table_id = '2d000000-0000-0000-0000-000000000002'),
  0, 'a refused order opens no tab');

update public.restaurants set ordering_paused = true where id = '2a2a2a2a-0000-0000-0000-000000000001';
set local role service_role;
select throws_ok(
  $$ select public.place_order('aaaaaaaaaaaaaaaaaaaaaaaaaaaa3002', '9a000000-0000-0000-0000-000000000005',
     '[{"itemId":"2e000000-0000-0000-0000-000000000002","nameEn":"Mango Lassi","nameBn":"","unitPrice":12000,"qty":1,"note":"","options":[]}]') $$,
  'P0001', 'ordering_paused',
  'a paused restaurant takes no orders');
select is(
  public.place_order('aaaaaaaaaaaaaaaaaaaaaaaaaaaa3001', '9a000000-0000-0000-0000-000000000001',
    '[{"itemId":"2e000000-0000-0000-0000-000000000001","nameEn":"Biryani","nameBn":"বিরিয়ানি","unitPrice":30000,"qty":2,"note":"no onions","options":[{"id":"2e200000-0000-0000-0000-000000000002","nameEn":"Large","nameBn":"বড়","priceDelta":5000}]}]'
  ) ->> 'duplicate',
  'true', 'but a retry of an order that went through still gets it');
reset role;
update public.restaurants set ordering_paused = false where id = '2a2a2a2a-0000-0000-0000-000000000001';
set local role service_role;
select throws_ok(
  $$ select public.place_order('ffffffffffffffffffffffffffffffff', '9a000000-0000-0000-0000-000000000006',
     '[{"itemId":"2e000000-0000-0000-0000-000000000002","nameEn":"Mango Lassi","nameBn":"","unitPrice":12000,"qty":1,"note":"","options":[]}]') $$,
  'P0001', 'table_inactive',
  'an unknown code takes no orders');
select throws_ok(
  $$ select public.place_order('aaaaaaaaaaaaaaaaaaaaaaaaaaaa3002', '9a000000-0000-0000-0000-000000000001',
     '[{"itemId":"2e000000-0000-0000-0000-000000000002","nameEn":"Mango Lassi","nameBn":"","unitPrice":12000,"qty":1,"note":"","options":[]}]') $$,
  'P0001', 'request_conflict',
  'a request id already used at another table is refused');
select throws_ok(
  $$ select public.place_order('aaaaaaaaaaaaaaaaaaaaaaaaaaaa3002', '9a000000-0000-0000-0000-000000000007', '[]') $$,
  '22023', 'invalid_lines',
  'an empty order is refused');
reset role;

update public.restaurants set confirm_first_order = true where id = '2a2a2a2a-0000-0000-0000-000000000001';
set local role service_role;
select is(
  public.place_order('aaaaaaaaaaaaaaaaaaaaaaaaaaaa3002', '9a000000-0000-0000-0000-000000000008',
    '[{"itemId":"2e000000-0000-0000-0000-000000000002","nameEn":"Mango Lassi","nameBn":"","unitPrice":12000,"qty":1,"note":"","options":[]}]'
  ) ->> 'status',
  'pending_confirm', 'with confirm-first-order on, a new tab''s order waits for a waiter');
reset role;

-- Anonymous customer
set local request.jwt.claims to '{"role":"anon"}';
set local role anon;
select throws_ok(
  $$ select public.place_order('aaaaaaaaaaaaaaaaaaaaaaaaaaaa3002', '9a000000-0000-0000-0000-000000000009',
     '[{"itemId":"2e000000-0000-0000-0000-000000000002","nameEn":"Mango Lassi","nameBn":"","unitPrice":1,"qty":1,"note":"","options":[]}]') $$,
  '42501', null,
  'anon cannot place orders directly');
select throws_ok(
  $$ select id from public.orders $$,
  '42501', null,
  'anon cannot read orders');
select is(
  jsonb_array_length(public.get_tab_by_qr('aaaaaaaaaaaaaaaaaaaaaaaaaaaa3001') #> '{tab,orders}'),
  2, 'the tab lists this table''s rounds');
select is(
  public.get_tab_by_qr('aaaaaaaaaaaaaaaaaaaaaaaaaaaa3001') #>> '{tab,orders,0,items,0,options,0,nameEn}',
  'Large', 'with their line snapshots');
select is(
  public.get_tab_by_qr('aaaaaaaaaaaaaaaaaaaaaaaaaaaa3001') #>> '{tab,orders,0,total}',
  '60000', 'and amounts in poisha');
select ok(
  public.get_tab_by_qr('aaaaaaaaaaaaaaaaaaaaaaaaaaaa3001') ->> 'now' is not null,
  'the server''s clock is included for countdowns');
select is(
  public.get_tab_by_qr('aaaaaaaaaaaaaaaaaaaaaaaaaaaa3002') #>> '{tab,orders,0,status}',
  'pending_confirm', 'each table sees only its own tab');
select is(
  public.get_tab_by_qr('bbbbbbbbbbbbbbbbbbbbbbbbbbbb3001') -> 'tab',
  'null'::jsonb, 'a table without an open tab has no tab');
select ok(
  public.get_tab_by_qr('ffffffffffffffffffffffffffffffff') is null,
  'an unknown code gets nothing');
reset role;

-- Kim, kitchen at Alpha
set local role authenticated;
set local request.jwt.claims to '{"sub":"20000000-0000-0000-0000-0000000000a2","role":"authenticated"}';
select is((select count(*)::int from public.orders), 3, 'kitchen staff read their restaurant''s orders');
select throws_ok(
  $$ update public.orders set status = 'served' $$,
  '42501', null,
  'orders cannot be updated directly');
select throws_ok(
  $$ select public.accept_order((select id from public.orders where request_id = '9a000000-0000-0000-0000-000000000002'), 181) $$,
  '22023', 'invalid_eta',
  'the ETA must be 1–180 minutes');
select lives_ok(
  $$ select public.accept_order((select id from public.orders where request_id = '9a000000-0000-0000-0000-000000000001'), 15) $$,
  'the kitchen accepts an order with an ETA');
select lives_ok(
  $$ select public.accept_order((select id from public.orders where request_id = '9a000000-0000-0000-0000-000000000002')) $$,
  'or with the restaurant''s default ETA');
select is(
  (select string_agg(status::text || ':' || eta_minutes, ',' order by round_no) from public.orders
   where request_id in ('9a000000-0000-0000-0000-000000000001', '9a000000-0000-0000-0000-000000000002')),
  'accepted:15,accepted:20', 'accepted orders carry their ETA');
select throws_ok(
  $$ select public.accept_order((select id from public.orders where request_id = '9a000000-0000-0000-0000-000000000001'), 15) $$,
  'P0001', 'wrong_status',
  'an order is accepted only once');
select throws_ok(
  $$ select public.accept_order((select id from public.orders where request_id = '9a000000-0000-0000-0000-000000000008'), 15) $$,
  'P0001', 'wrong_status',
  'the kitchen cannot accept an order that waits for a waiter');
select throws_ok(
  $$ select public.confirm_order((select id from public.orders where request_id = '9a000000-0000-0000-0000-000000000008')) $$,
  '42501', 'not_allowed',
  'the kitchen cannot confirm new tables');
select throws_ok(
  $$ select public.reject_order((select id from public.orders where request_id = '9a000000-0000-0000-0000-000000000002'), 'Late') $$,
  'P0001', 'wrong_status',
  'an accepted order can no longer be rejected');
select lives_ok(
  $$ select public.mark_order_ready((select id from public.orders where request_id = '9a000000-0000-0000-0000-000000000001')) $$,
  'the kitchen marks an order ready');
select throws_ok(
  $$ select public.mark_order_ready((select id from public.orders where request_id = '9a000000-0000-0000-0000-000000000001')) $$,
  'P0001', 'wrong_status',
  'only accepted orders become ready');
select throws_ok(
  $$ select public.close_session((select id from public.table_sessions where table_id = '2d000000-0000-0000-0000-000000000001' and status = 'open')) $$,
  '42501', 'not_allowed',
  'the kitchen cannot close tabs');
select lives_ok(
  $$ select public.set_dish_available('2e000000-0000-0000-0000-000000000003', true) $$,
  'the kitchen marks a dish back in stock');
reset role;
select is(
  (select available from public.menu_items where id = '2e000000-0000-0000-0000-000000000003'),
  true, 'the dish is available again');

-- Will, waiter at Alpha
set local role authenticated;
set local request.jwt.claims to '{"sub":"20000000-0000-0000-0000-0000000000a3","role":"authenticated"}';
select lives_ok(
  $$ select public.confirm_order((select id from public.orders where request_id = '9a000000-0000-0000-0000-000000000008')) $$,
  'a waiter confirms a new table''s first order');
reset role;
select is(
  (select o.status::text || ':' || (s.confirmed_at is not null)
   from public.orders o join public.table_sessions s on s.id = o.session_id
   where o.request_id = '9a000000-0000-0000-0000-000000000008'),
  'placed:true', 'the order goes to the kitchen and the tab is trusted from now on');
set local role authenticated;
select throws_ok(
  $$ select public.accept_order((select id from public.orders where request_id = '9a000000-0000-0000-0000-000000000008'), 20) $$,
  '42501', 'not_allowed',
  'waiters do not accept orders');
select throws_ok(
  $$ select public.reject_order((select id from public.orders where request_id = '9a000000-0000-0000-0000-000000000008'), 'No') $$,
  '42501', 'not_allowed',
  'waiters do not reject orders the kitchen owns');
select throws_ok(
  $$ select public.set_dish_available('2e000000-0000-0000-0000-000000000003', false) $$,
  '42501', 'not_allowed',
  'waiters do not change availability');
select throws_ok(
  $$ select public.close_session((select id from public.table_sessions where table_id = '2d000000-0000-0000-0000-000000000001' and status = 'open')) $$,
  'P0001', 'tab_has_active_orders',
  'a tab with unfinished orders stays open');
select lives_ok(
  $$ select public.mark_order_served((select id from public.orders where request_id = '9a000000-0000-0000-0000-000000000001')) $$,
  'a waiter serves a ready order');
select throws_ok(
  $$ select public.mark_order_served((select id from public.orders where request_id = '9a000000-0000-0000-0000-000000000002')) $$,
  'P0001', 'wrong_status',
  'only ready orders are served');

-- Kim again
set local request.jwt.claims to '{"sub":"20000000-0000-0000-0000-0000000000a2","role":"authenticated"}';
select throws_ok(
  $$ select public.reject_order((select id from public.orders where request_id = '9a000000-0000-0000-0000-000000000008'), '   ') $$,
  '22023', 'invalid_reason',
  'a rejection needs a reason');
select lives_ok(
  $$ select public.reject_order((select id from public.orders where request_id = '9a000000-0000-0000-0000-000000000008'), '  Out of mangoes  ') $$,
  'the kitchen rejects a placed order with a reason');
select lives_ok(
  $$ select public.mark_order_ready((select id from public.orders where request_id = '9a000000-0000-0000-0000-000000000002')) $$,
  'the kitchen finishes round 2');
reset role;
select is(
  (select status::text || ':' || reject_reason from public.orders where request_id = '9a000000-0000-0000-0000-000000000008'),
  'rejected:Out of mangoes', 'the reason is trimmed and kept');

-- Will closes the tabs
set local role authenticated;
set local request.jwt.claims to '{"sub":"20000000-0000-0000-0000-0000000000a3","role":"authenticated"}';
select lives_ok(
  $$ select public.mark_order_served((select id from public.orders where request_id = '9a000000-0000-0000-0000-000000000002')) $$,
  'round 2 is served');
select lives_ok(
  $$ select public.close_session((select id from public.table_sessions where table_id = '2d000000-0000-0000-0000-000000000001' and status = 'open')) $$,
  'a waiter marks the tab paid and closes it');
reset role;
select is(
  (select status::text || ':' || paid || ':' || (closed_at is not null) || ':' || closed_by
   from public.table_sessions where table_id = '2d000000-0000-0000-0000-000000000001'),
  'closed:true:true:2c000000-0000-0000-0000-0000000000a3', 'closing records paid, when and by whom');
set local role authenticated;
select throws_ok(
  $$ select public.close_session((select id from public.table_sessions where table_id = '2d000000-0000-0000-0000-000000000001')) $$,
  'P0001', 'tab_not_open',
  'a closed tab cannot be closed again');
select lives_ok(
  $$ select public.close_session((select id from public.table_sessions where table_id = '2d000000-0000-0000-0000-000000000002' and status = 'open')) $$,
  'a tab whose only order was rejected can be closed');
reset role;

-- The next scan starts a new tab
set local request.jwt.claims to '{"role":"service_role"}';
set local role service_role;
select is(
  public.place_order('aaaaaaaaaaaaaaaaaaaaaaaaaaaa3001', '9a000000-0000-0000-0000-000000000010',
    '[{"itemId":"2e000000-0000-0000-0000-000000000002","nameEn":"Mango Lassi","nameBn":"","unitPrice":12000,"qty":1,"note":"","options":[]}]'
  ) ->> 'status',
  'pending_confirm', 'the next order at that table opens a new tab, which needs confirming again');
reset role;
select is(
  (select count(*)::int from public.table_sessions where table_id = '2d000000-0000-0000-0000-000000000001'),
  2, 'the table now has its closed tab and a new open one');
select is(
  (select round_no from public.orders where request_id = '9a000000-0000-0000-0000-000000000010'),
  1, 'and the new tab starts again at round 1');

-- Other restaurants cannot touch any of it (ids are passed in, not looked up through RLS)
do $$
begin
  perform set_config('test.tab', (select id::text from public.table_sessions
    where table_id = '2d000000-0000-0000-0000-000000000001' and status = 'open'), true);
  perform set_config('test.order', (select id::text from public.orders
    where request_id = '9a000000-0000-0000-0000-000000000010'), true);
end
$$;
set local role authenticated;
set local request.jwt.claims to '{"sub":"20000000-0000-0000-0000-0000000000b1","role":"authenticated"}';
select is((select count(*)::int from public.orders), 0, 'another restaurant''s manager sees none of these orders');
select is(public.get_open_tabs('2a2a2a2a-0000-0000-0000-000000000001'), '[]'::jsonb, 'nor their open tabs');
select throws_ok(
  $$ select public.accept_order(current_setting('test.order')::uuid, 20) $$,
  '42501', 'not_allowed',
  'nor accept their orders');
select throws_ok(
  $$ select public.confirm_order(current_setting('test.order')::uuid) $$,
  '42501', 'not_allowed',
  'nor confirm them');
select throws_ok(
  $$ select public.close_session(current_setting('test.tab')::uuid) $$,
  '42501', 'not_allowed',
  'nor close their tabs');
select throws_ok(
  $$ select public.set_dish_available('2e000000-0000-0000-0000-000000000002', false) $$,
  '42501', 'not_allowed',
  'nor change their menu availability');

-- Ann, manager of Alpha
set local request.jwt.claims to '{"sub":"20000000-0000-0000-0000-0000000000a1","role":"authenticated"}';
select is(jsonb_array_length(public.get_open_tabs('2a2a2a2a-0000-0000-0000-000000000001')), 1, 'a manager sees the open tabs');
select is(
  public.get_open_tabs('2a2a2a2a-0000-0000-0000-000000000001') #>> '{0,tableLabel}',
  'A1', 'labelled by table');
select lives_ok(
  $$ select public.confirm_order(current_setting('test.order')::uuid) $$,
  'managers can confirm');
select lives_ok(
  $$ select public.accept_order(current_setting('test.order')::uuid, 10) $$,
  'and accept');
select throws_ok(
  $$ select public.accept_order('00000000-0000-0000-0000-000000000000', 10) $$,
  'P0002', 'order_not_found',
  'an unknown order is reported as such');
reset role;

select * from finish();
rollback;
```

- [ ] **Step 2: Run the database tests to verify they fail**

Run: `npm run test:db`
Expected: FAIL — `ordering_rpc.test.sql` errors with `function public.place_order(text, uuid, jsonb) does not exist` (or the first `has_function_privilege` raising `function … does not exist`), `RESULT: FAIL`. The other three files still pass.

- [ ] **Step 3: Write the migration**

`supabase/migrations/20261128000110_ordering_rpcs.sql`:

```sql
-- Servdeck Plan 3: the only ways to write orders.
--   place_order()          server only (service role): the app priced the lines from the menu it just read.
--   staff RPCs             security definer, check role + restaurant + allowed transition.
--   get_tab_by_qr()        anon: one table's open tab.
--   get_open_tabs()        staff, security invoker: RLS decides what they see.

-- Internal: the caller's staff id at this restaurant, if their role is one of p_roles.
create function public.acting_staff_id(p_restaurant_id uuid, p_roles public.staff_role[])
returns uuid
language plpgsql stable security definer set search_path = '' as $$
declare
  v_staff_id uuid;
begin
  select s.id into v_staff_id
  from public.staff s
  where s.restaurant_id = p_restaurant_id and s.user_id = auth.uid() and s.active and s.role = any (p_roles);
  if v_staff_id is null then
    raise exception 'not_allowed' using errcode = '42501';
  end if;
  return v_staff_id;
end
$$;
revoke execute on function public.acting_staff_id(uuid, public.staff_role[]) from public, anon, authenticated;

-- Places one order for the table behind p_code. Only the server calls this (service role), with lines
-- it priced from the menu: unitPrice, names and option snapshots are trusted, everything else re-checked.
create function public.place_order(p_code text, p_request_id uuid, p_lines jsonb)
returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_table_id uuid;
  v_restaurant_id uuid;
  v_paused boolean;
  v_confirm_first boolean;
  v_existing_id uuid;
  v_existing_status public.order_status;
  v_existing_table_id uuid;
  v_session_id uuid;
  v_confirmed_at timestamptz;
  v_recent int;
  v_last_placed timestamptz;
  v_round int;
  v_status public.order_status;
  v_order_id uuid;
  v_line jsonb;
  v_item_id uuid;
  v_sort int := 0;
begin
  if p_request_id is null or p_lines is null or jsonb_typeof(p_lines) <> 'array'
     or jsonb_array_length(p_lines) not between 1 and 50 then
    raise exception 'invalid_lines' using errcode = '22023';
  end if;

  -- Lock the table: one table's orders are placed one at a time.
  select t.id, t.restaurant_id, r.ordering_paused, r.confirm_first_order
    into v_table_id, v_restaurant_id, v_paused, v_confirm_first
  from public.tables t
  join public.restaurants r on r.id = t.restaurant_id
  where t.qr_code = p_code and t.active and r.status = 'active'
  for update of t;
  if v_table_id is null then
    raise exception 'table_inactive' using errcode = 'P0001';
  end if;

  -- Idempotency first: a retry of an order that went through gets that order back.
  select o.id, o.status, s.table_id into v_existing_id, v_existing_status, v_existing_table_id
  from public.orders o
  join public.table_sessions s on s.id = o.session_id
  where o.request_id = p_request_id;
  if v_existing_id is not null then
    if v_existing_table_id <> v_table_id then
      raise exception 'request_conflict' using errcode = 'P0001';
    end if;
    return jsonb_build_object('orderId', v_existing_id, 'status', v_existing_status, 'duplicate', true);
  end if;

  if v_paused then
    raise exception 'ordering_paused' using errcode = 'P0001';
  end if;

  -- Join the table's open tab or open one. FOR UPDATE waits for a close_session() in progress and
  -- then skips the tab it closed.
  select s.id, s.confirmed_at into v_session_id, v_confirmed_at
  from public.table_sessions s
  where s.table_id = v_table_id and s.status = 'open'
  for update;
  if v_session_id is null then
    insert into public.table_sessions (restaurant_id, table_id)
    values (v_restaurant_id, v_table_id)
    returning id into v_session_id;
  end if;

  -- Rate limits per tab: 15 seconds between orders, 5 orders per 10 minutes.
  select count(*), max(o.placed_at) into v_recent, v_last_placed
  from public.orders o
  where o.session_id = v_session_id and o.placed_at > now() - interval '10 minutes';
  if v_last_placed is not null and v_last_placed > now() - interval '15 seconds' then
    raise exception 'too_soon' using errcode = 'P0001';
  end if;
  if v_recent >= 5 then
    raise exception 'rate_limited' using errcode = 'P0001';
  end if;

  select coalesce(max(o.round_no), 0) + 1 into v_round from public.orders o where o.session_id = v_session_id;

  if v_confirm_first and v_confirmed_at is null then
    v_status := 'pending_confirm';
  else
    v_status := 'placed';
    update public.table_sessions set confirmed_at = coalesce(confirmed_at, now()) where id = v_session_id;
  end if;

  insert into public.orders (restaurant_id, session_id, round_no, request_id, status)
  values (v_restaurant_id, v_session_id, v_round, p_request_id, v_status)
  returning id into v_order_id;

  for v_line in select value from jsonb_array_elements(p_lines) loop
    v_item_id := (v_line ->> 'itemId')::uuid;
    -- The dish is this restaurant's and still available (sold out since the app read the menu?).
    perform 1 from public.menu_items i
    where i.id = v_item_id and i.restaurant_id = v_restaurant_id and i.available
    for share;
    if not found then
      raise exception 'item_unavailable' using errcode = 'P0001', detail = v_item_id::text;
    end if;
    -- Every chosen option belongs to this dish.
    if exists (
      select 1
      from jsonb_array_elements(coalesce(v_line -> 'options', '[]'::jsonb)) as chosen
      where not exists (
        select 1 from public.options o
        join public.option_groups g on g.id = o.group_id
        where o.id = (chosen ->> 'id')::uuid and g.item_id = v_item_id
      )
    ) then
      raise exception 'item_unavailable' using errcode = 'P0001', detail = v_item_id::text;
    end if;

    insert into public.order_items (
      restaurant_id, order_id, item_id, name_snapshot_en, name_snapshot_bn,
      unit_price_snapshot, qty, note, options_snapshot, sort
    ) values (
      v_restaurant_id, v_order_id, v_item_id, v_line ->> 'nameEn', coalesce(v_line ->> 'nameBn', ''),
      (v_line ->> 'unitPrice')::bigint, (v_line ->> 'qty')::int, coalesce(v_line ->> 'note', ''),
      coalesce(v_line -> 'options', '[]'::jsonb), v_sort
    );
    v_sort := v_sort + 1;
  end loop;

  update public.orders
  set total = (select coalesce(sum(i.line_total), 0) from public.order_items i where i.order_id = v_order_id)
  where id = v_order_id;

  return jsonb_build_object('orderId', v_order_id, 'status', v_status, 'duplicate', false);
end
$$;
revoke execute on function public.place_order(text, uuid, jsonb) from public, anon, authenticated;
grant execute on function public.place_order(text, uuid, jsonb) to service_role;

-- One order as JSON. Security invoker: staff get it through RLS; get_tab_by_qr (definer) as owner.
create function public.order_json(p_order_id uuid)
returns jsonb
language sql stable security invoker set search_path = '' as $$
  select jsonb_build_object(
    'id', o.id,
    'roundNo', o.round_no,
    'status', o.status,
    'total', o.total,
    'placedAt', o.placed_at,
    'acceptedAt', o.accepted_at,
    'etaMinutes', o.eta_minutes,
    'readyAt', o.ready_at,
    'servedAt', o.served_at,
    'rejectReason', o.reject_reason,
    'items', coalesce((
      select jsonb_agg(jsonb_build_object(
        'nameEn', i.name_snapshot_en,
        'nameBn', i.name_snapshot_bn,
        'unitPrice', i.unit_price_snapshot,
        'qty', i.qty,
        'lineTotal', i.line_total,
        'note', i.note,
        'options', i.options_snapshot
      ) order by i.sort, i.id)
      from public.order_items i where i.order_id = o.id
    ), '[]'::jsonb)
  )
  from public.orders o
  where o.id = p_order_id
$$;
revoke execute on function public.order_json(uuid) from public, anon;
grant execute on function public.order_json(uuid) to authenticated;

-- A customer's view of the table behind p_code: its open tab (or null) and the server clock.
-- Null for an unknown or disabled code or a suspended restaurant. Whoever holds the code sees the tab.
create function public.get_tab_by_qr(p_code text)
returns jsonb
language sql stable security definer set search_path = '' as $$
  select jsonb_build_object(
    'now', now(),
    'tab', (
      select jsonb_build_object(
        'id', s.id,
        'openedAt', s.opened_at,
        'orders', coalesce((
          select jsonb_agg(public.order_json(o.id) order by o.round_no)
          from public.orders o where o.session_id = s.id
        ), '[]'::jsonb)
      )
      from public.table_sessions s
      where s.table_id = t.id and s.status = 'open'
    )
  )
  from public.tables t
  join public.restaurants r on r.id = t.restaurant_id
  where t.qr_code = p_code and t.active and r.status = 'active'
$$;
revoke execute on function public.get_tab_by_qr(text) from public;
grant execute on function public.get_tab_by_qr(text) to anon, authenticated;

-- Staff: every open tab of a restaurant with its orders. Security invoker, so RLS decides.
create function public.get_open_tabs(p_restaurant_id uuid)
returns jsonb
language sql stable security invoker set search_path = '' as $$
  select coalesce(jsonb_agg(jsonb_build_object(
    'id', s.id,
    'tableLabel', t.label,
    'openedAt', s.opened_at,
    'orders', coalesce((
      select jsonb_agg(public.order_json(o.id) order by o.round_no)
      from public.orders o where o.session_id = s.id
    ), '[]'::jsonb)
  ) order by s.opened_at, s.id), '[]'::jsonb)
  from public.table_sessions s
  join public.tables t on t.id = s.table_id
  where s.restaurant_id = p_restaurant_id and s.status = 'open'
$$;
revoke execute on function public.get_open_tabs(uuid) from public, anon;
grant execute on function public.get_open_tabs(uuid) to authenticated;

-- Kitchen / manager: placed → accepted, with an ETA (default: the restaurant's default wait).
create function public.accept_order(p_order_id uuid, p_eta_minutes int default null)
returns void
language plpgsql security definer set search_path = '' as $$
declare
  v_restaurant_id uuid;
  v_status public.order_status;
  v_eta int;
begin
  select o.restaurant_id, o.status into v_restaurant_id, v_status
  from public.orders o where o.id = p_order_id for update;
  if v_restaurant_id is null then
    raise exception 'order_not_found' using errcode = 'P0002';
  end if;
  perform public.acting_staff_id(v_restaurant_id, array['kitchen', 'manager']::public.staff_role[]);
  if v_status <> 'placed' then
    raise exception 'wrong_status' using errcode = 'P0001';
  end if;
  select coalesce(p_eta_minutes, r.default_wait_minutes) into v_eta
  from public.restaurants r where r.id = v_restaurant_id;
  if v_eta not between 1 and 180 then
    raise exception 'invalid_eta' using errcode = '22023';
  end if;
  update public.orders set status = 'accepted', accepted_at = now(), eta_minutes = v_eta where id = p_order_id;
end
$$;

-- Waiter / manager reject an order waiting for confirmation; kitchen / manager reject a placed one.
create function public.reject_order(p_order_id uuid, p_reason text)
returns void
language plpgsql security definer set search_path = '' as $$
declare
  v_restaurant_id uuid;
  v_status public.order_status;
  v_reason text := btrim(coalesce(p_reason, ''));
begin
  select o.restaurant_id, o.status into v_restaurant_id, v_status
  from public.orders o where o.id = p_order_id for update;
  if v_restaurant_id is null then
    raise exception 'order_not_found' using errcode = 'P0002';
  end if;
  if v_status = 'pending_confirm' then
    perform public.acting_staff_id(v_restaurant_id, array['waiter', 'manager']::public.staff_role[]);
  elsif v_status = 'placed' then
    perform public.acting_staff_id(v_restaurant_id, array['kitchen', 'manager']::public.staff_role[]);
  else
    perform public.acting_staff_id(v_restaurant_id, array['kitchen', 'waiter', 'manager']::public.staff_role[]);
    raise exception 'wrong_status' using errcode = 'P0001';
  end if;
  if char_length(v_reason) not between 1 and 140 then
    raise exception 'invalid_reason' using errcode = '22023';
  end if;
  update public.orders set status = 'rejected', rejected_at = now(), reject_reason = v_reason where id = p_order_id;
end
$$;

-- Kitchen / manager: accepted → ready.
create function public.mark_order_ready(p_order_id uuid)
returns void
language plpgsql security definer set search_path = '' as $$
declare
  v_restaurant_id uuid;
  v_status public.order_status;
begin
  select o.restaurant_id, o.status into v_restaurant_id, v_status
  from public.orders o where o.id = p_order_id for update;
  if v_restaurant_id is null then
    raise exception 'order_not_found' using errcode = 'P0002';
  end if;
  perform public.acting_staff_id(v_restaurant_id, array['kitchen', 'manager']::public.staff_role[]);
  if v_status <> 'accepted' then
    raise exception 'wrong_status' using errcode = 'P0001';
  end if;
  update public.orders set status = 'ready', ready_at = now() where id = p_order_id;
end
$$;

-- Kitchen / waiter / manager: ready → served.
create function public.mark_order_served(p_order_id uuid)
returns void
language plpgsql security definer set search_path = '' as $$
declare
  v_restaurant_id uuid;
  v_status public.order_status;
begin
  select o.restaurant_id, o.status into v_restaurant_id, v_status
  from public.orders o where o.id = p_order_id for update;
  if v_restaurant_id is null then
    raise exception 'order_not_found' using errcode = 'P0002';
  end if;
  perform public.acting_staff_id(v_restaurant_id, array['kitchen', 'waiter', 'manager']::public.staff_role[]);
  if v_status <> 'ready' then
    raise exception 'wrong_status' using errcode = 'P0001';
  end if;
  update public.orders set status = 'served', served_at = now() where id = p_order_id;
end
$$;

-- Waiter / manager: pending_confirm → placed; the tab is trusted from now on.
create function public.confirm_order(p_order_id uuid)
returns void
language plpgsql security definer set search_path = '' as $$
declare
  v_restaurant_id uuid;
  v_session_id uuid;
  v_status public.order_status;
begin
  select o.restaurant_id, o.session_id, o.status into v_restaurant_id, v_session_id, v_status
  from public.orders o where o.id = p_order_id for update;
  if v_restaurant_id is null then
    raise exception 'order_not_found' using errcode = 'P0002';
  end if;
  perform public.acting_staff_id(v_restaurant_id, array['waiter', 'manager']::public.staff_role[]);
  if v_status <> 'pending_confirm' then
    raise exception 'wrong_status' using errcode = 'P0001';
  end if;
  update public.orders set status = 'placed' where id = p_order_id;
  update public.table_sessions set confirmed_at = coalesce(confirmed_at, now()) where id = v_session_id;
end
$$;

-- Waiter / manager: mark the tab paid and close it. The next order at the table opens a new tab.
create function public.close_session(p_session_id uuid)
returns void
language plpgsql security definer set search_path = '' as $$
declare
  v_restaurant_id uuid;
  v_status public.session_status;
  v_staff_id uuid;
begin
  select s.restaurant_id, s.status into v_restaurant_id, v_status
  from public.table_sessions s where s.id = p_session_id for update;
  if v_restaurant_id is null then
    raise exception 'tab_not_found' using errcode = 'P0002';
  end if;
  v_staff_id := public.acting_staff_id(v_restaurant_id, array['waiter', 'manager']::public.staff_role[]);
  if v_status <> 'open' then
    raise exception 'tab_not_open' using errcode = 'P0001';
  end if;
  if exists (
    select 1 from public.orders o
    where o.session_id = p_session_id and o.status in ('pending_confirm', 'placed', 'accepted', 'ready')
  ) then
    raise exception 'tab_has_active_orders' using errcode = 'P0001';
  end if;
  update public.table_sessions
  set status = 'closed', paid = true, closed_at = now(), closed_by = v_staff_id
  where id = p_session_id;
end
$$;

-- Kitchen / manager: sold out today, or back in stock. (Managers can also use the menu page.)
create function public.set_dish_available(p_item_id uuid, p_available boolean)
returns void
language plpgsql security definer set search_path = '' as $$
declare
  v_restaurant_id uuid;
begin
  if p_available is null then
    raise exception 'invalid_availability' using errcode = '22023';
  end if;
  select i.restaurant_id into v_restaurant_id from public.menu_items i where i.id = p_item_id;
  if v_restaurant_id is null then
    raise exception 'item_not_found' using errcode = 'P0002';
  end if;
  perform public.acting_staff_id(v_restaurant_id, array['kitchen', 'manager']::public.staff_role[]);
  update public.menu_items set available = p_available where id = p_item_id;
end
$$;

revoke execute on function
  public.accept_order(uuid, int),
  public.reject_order(uuid, text),
  public.mark_order_ready(uuid),
  public.mark_order_served(uuid),
  public.confirm_order(uuid),
  public.close_session(uuid),
  public.set_dish_available(uuid, boolean)
from public, anon;
grant execute on function
  public.accept_order(uuid, int),
  public.reject_order(uuid, text),
  public.mark_order_ready(uuid),
  public.mark_order_served(uuid),
  public.confirm_order(uuid),
  public.close_session(uuid),
  public.set_dish_available(uuid, boolean)
to authenticated;
```

- [ ] **Step 4: Push and regenerate types**

Run:

```bash
npm run db:push
npm run db:types
npx prettier --write src/lib/supabase/database.types.ts
```

Expected: `db:push` applies `20261128000110_ordering_rpcs.sql`; `database.types.ts` `Functions` now lists `accept_order`, `acting_staff_id`, `close_session`, `confirm_order`, `get_open_tabs`, `get_tab_by_qr`, `mark_order_ready`, `mark_order_served`, `order_json`, `place_order`, `reject_order` and `set_dish_available` with the `Args` shown in **Interfaces**.

- [ ] **Step 5: Run the database tests to verify they pass**

Run: `npm run test:db`
Expected: `foundation_rls.test.sql` 56 ok, `menu_rls.test.sql` 45 ok, `ordering_rls.test.sql` 27 ok, `ordering_rpc.test.sql` 79 ok, `RESULT: PASS`.

- [ ] **Step 6: Commit**

```bash
git add supabase/migrations/20261128000110_ordering_rpcs.sql supabase/tests/ordering_rpc.test.sql src/lib/supabase/database.types.ts
git commit -m "feat: add place_order, tab reads and role-checked order transitions" -m "Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
```

---

### Task 3: Parse the menu and order JSON with zod

Roadmap carry-over: pricing must never depend on a cast of `get_menu_by_qr`. The same task adds the zod schemas for the tab/order JSON of Task 2 and the staff input schemas, and moves the customer page onto the parser.

**Files:**
- Create: `src/lib/menu/parse.ts`
- Create: `src/lib/orders/schemas.ts`
- Create: `src/app/t/[qrCode]/load.ts`
- Modify: `src/app/t/[qrCode]/page.tsx`
- Test: `tests/unit/menu-parse.test.ts`, `tests/unit/order-schemas.test.ts`

**Interfaces:**
- Consumes: `CustomerMenu` from `src/lib/menu/types.ts`; `get_menu_by_qr`, `get_table_by_qr` (Plans 1–2); the JSON shapes of `get_tab_by_qr` / `get_open_tabs` / `place_order` (Task 2); `dictionaries`, `Lang` from `src/lib/i18n.ts`.
- Produces:
  - `src/lib/menu/parse.ts`: `customerMenuSchema` (zod, `satisfies z.ZodType<CustomerMenu>`), `parseCustomerMenu(data: unknown): CustomerMenu | null` (null for `null`/`undefined`, throws `ZodError` on a malformed menu).
  - `src/lib/orders/schemas.ts`: `ORDER_STATUSES`, `type OrderStatus`, `optionSnapshotSchema`, `orderLineSchema`, `tabOrderSchema`, `customerTabSchema`, `tabSnapshotSchema`, `openTabSchema`, `placedOrderSchema`; types `OptionSnapshot`, `OrderLine`, `TabOrder`, `CustomerTab`, `TabSnapshot = { now: string; tab: CustomerTab | null }`, `OpenTab = { id: string; tableLabel: string; openedAt: string; orders: TabOrder[] }`; `parseTabSnapshot(data: unknown): TabSnapshot | null`; `parseOpenTabs(data: unknown): OpenTab[]`; `WAIT_MESSAGE`, `etaSchema` (form value → 1–180 int), `MAX_REASON = 140`, `rejectReasonSchema` (trimmed, 1–140 code points).
  - `src/app/t/[qrCode]/load.ts`: `type CustomerPage = { kind: 'menu'; menu: CustomerMenu } | { kind: 'notice'; title: string; body: string }`; `loadCustomerMenu(qrCode: string, lang: Lang): Promise<CustomerPage>`.

- [ ] **Step 1: Write the failing tests**

`tests/unit/menu-parse.test.ts`:

```ts
import { describe, it, expect } from 'vitest'
import { parseCustomerMenu } from '@/lib/menu/parse'
import { menu } from './fixtures/menu'

/** A deep copy of the fixture with one value replaced (or removed when value is undefined). */
function broken(path: (string | number)[], value: unknown): unknown {
  const raw: unknown = structuredClone(menu)
  let node = raw as Record<string | number, unknown>
  for (const key of path.slice(0, -1)) node = node[key] as Record<string | number, unknown>
  const last = path[path.length - 1]
  if (value === undefined) delete node[last]
  else node[last] = value
  return raw
}

describe('parseCustomerMenu', () => {
  it('accepts the menu exactly as get_menu_by_qr returns it', () => {
    expect(parseCustomerMenu(JSON.parse(JSON.stringify(menu)))).toEqual(menu)
  })

  it('returns null when the code has no menu', () => {
    expect(parseCustomerMenu(null)).toBeNull()
  })

  it('drops keys the app does not use', () => {
    const raw = { ...menu, extra: true, restaurant: { ...menu.restaurant, status: 'active' } }
    expect(parseCustomerMenu(raw)).toEqual(menu)
  })

  it.each([
    ['a fractional price', ['categories', 0, 'items', 0, 'price'], 250.5],
    ['a price sent as text', ['categories', 0, 'items', 0, 'price'], '250'],
    ['a negative option price', ['categories', 0, 'items', 0, 'groups', 0, 'options', 1, 'priceDelta'], -100],
    ['a missing availability flag', ['categories', 0, 'items', 0, 'available'], undefined],
  ])('throws on %s', (_name, path, value) => {
    expect(() => parseCustomerMenu(broken(path, value))).toThrow()
  })
})
```

`tests/unit/order-schemas.test.ts`:

```ts
import { describe, it, expect } from 'vitest'
import { etaSchema, parseOpenTabs, parseTabSnapshot, rejectReasonSchema } from '@/lib/orders/schemas'

const order = {
  id: 'o1',
  roundNo: 1,
  status: 'accepted',
  total: 30000,
  placedAt: '2026-11-28T10:00:00.123456+00:00',
  acceptedAt: '2026-11-28T10:01:00+00:00',
  etaMinutes: 20,
  readyAt: null,
  servedAt: null,
  rejectReason: null,
  items: [
    {
      nameEn: 'Chicken Biryani',
      nameBn: 'চিকেন বিরিয়ানি',
      unitPrice: 30000,
      qty: 1,
      lineTotal: 30000,
      note: '',
      options: [{ id: 'large', nameEn: 'Large', nameBn: 'বড়', priceDelta: 5000 }],
    },
  ],
}

describe('parseTabSnapshot', () => {
  it('reads a tab as get_tab_by_qr returns it', () => {
    const snapshot = parseTabSnapshot({
      now: '2026-11-28T10:05:00+00:00',
      tab: { id: 't1', openedAt: '2026-11-28T10:00:00+00:00', orders: [order] },
    })
    expect(snapshot?.tab?.orders[0].items[0].options[0].nameEn).toBe('Large')
    expect(snapshot?.tab?.orders[0].status).toBe('accepted')
  })

  it('reads a table that has no open tab', () => {
    expect(parseTabSnapshot({ now: '2026-11-28T10:05:00+00:00', tab: null })).toEqual({
      now: '2026-11-28T10:05:00+00:00',
      tab: null,
    })
  })

  it('returns null for an inactive code', () => {
    expect(parseTabSnapshot(null)).toBeNull()
  })

  it('throws on a status the app does not know', () => {
    const tab = { id: 't1', openedAt: 'x', orders: [{ ...order, status: 'cooking' }] }
    expect(() => parseTabSnapshot({ now: 'x', tab })).toThrow()
  })
})

describe('parseOpenTabs', () => {
  it('reads open tabs with their table label', () => {
    const tabs = parseOpenTabs([{ id: 't1', tableLabel: 'T1', openedAt: 'x', orders: [order] }])
    expect(tabs[0].tableLabel).toBe('T1')
    expect(tabs[0].orders[0].total).toBe(30000)
  })

  it('throws when the RPC returns something else', () => {
    expect(() => parseOpenTabs(null)).toThrow()
  })
})

describe('etaSchema', () => {
  it.each([
    ['20', 20],
    ['1', 1],
    ['180', 180],
  ])('accepts %s minutes', (input, minutes) => {
    expect(etaSchema.parse(input)).toBe(minutes)
  })

  it.each(['0', '181', '12.5', ''])('rejects %j', (input) => {
    const result = etaSchema.safeParse(input)
    expect(result.success).toBe(false)
    expect(result.error?.issues[0]?.message).toBe('Wait time must be 1–180 whole minutes')
  })
})

describe('rejectReasonSchema', () => {
  it('trims the reason', () => {
    expect(rejectReasonSchema.parse('  Out of fish ')).toBe('Out of fish')
  })

  it('requires a reason', () => {
    expect(rejectReasonSchema.safeParse('   ').success).toBe(false)
  })

  it('allows 140 characters, counted like Postgres', () => {
    expect(rejectReasonSchema.safeParse('😀'.repeat(140)).success).toBe(true)
    expect(rejectReasonSchema.safeParse('😀'.repeat(141)).success).toBe(false)
  })
})
```

- [ ] **Step 2: Run them to verify they fail**

Run: `npx vitest run tests/unit/menu-parse.test.ts tests/unit/order-schemas.test.ts`
Expected: FAIL — `Failed to resolve import "@/lib/menu/parse"` and `"@/lib/orders/schemas"`.

- [ ] **Step 3: Implement the schemas**

`src/lib/menu/parse.ts`:

```ts
import { z } from 'zod'
import type { CustomerMenu } from './types'

const id = z.string().min(1)
const poisha = z.number().int().min(0)

const menuOptionSchema = z.object({ id, nameEn: z.string(), nameBn: z.string(), priceDelta: poisha })

const menuGroupSchema = z.object({
  id,
  nameEn: z.string(),
  nameBn: z.string(),
  minSelect: z.number().int().min(0),
  maxSelect: z.number().int().min(1),
  options: z.array(menuOptionSchema),
})

const menuItemSchema = z.object({
  id,
  nameEn: z.string(),
  nameBn: z.string(),
  descriptionEn: z.string(),
  descriptionBn: z.string(),
  price: poisha,
  photoPath: z.string().nullable(),
  available: z.boolean(),
  groups: z.array(menuGroupSchema),
})

const menuCategorySchema = z.object({ id, nameEn: z.string(), nameBn: z.string(), items: z.array(menuItemSchema) })

/** public.get_menu_by_qr()'s JSON. Prices are computed from it, so it is parsed, never cast. */
export const customerMenuSchema = z.object({
  table: z.object({ id, label: z.string() }),
  restaurant: z.object({ id, name: z.string(), logoPath: z.string().nullable(), orderingPaused: z.boolean() }),
  categories: z.array(menuCategorySchema),
}) satisfies z.ZodType<CustomerMenu>

/** The menu, or null when the code has none (unknown or disabled table, suspended restaurant). Throws on a malformed menu. */
export function parseCustomerMenu(data: unknown): CustomerMenu | null {
  if (data === null || data === undefined) return null
  return customerMenuSchema.parse(data)
}
```

`src/lib/orders/schemas.ts`:

```ts
import { z } from 'zod'

// The order JSON of public.order_json() / get_tab_by_qr() / get_open_tabs(), and staff form input.
// Money is integer poisha; timestamps are ISO strings from Postgres (microseconds included).

export const ORDER_STATUSES = ['pending_confirm', 'placed', 'accepted', 'ready', 'served', 'rejected'] as const
export type OrderStatus = (typeof ORDER_STATUSES)[number]

const poisha = z.number().int().min(0)
const timestamp = z.string()

export const optionSnapshotSchema = z.object({
  id: z.string(),
  nameEn: z.string(),
  nameBn: z.string(),
  priceDelta: poisha,
})

export const orderLineSchema = z.object({
  nameEn: z.string(),
  nameBn: z.string(),
  unitPrice: poisha,
  qty: z.number().int().min(1),
  lineTotal: poisha,
  note: z.string(),
  options: z.array(optionSnapshotSchema),
})

export const tabOrderSchema = z.object({
  id: z.string(),
  roundNo: z.number().int().min(1),
  status: z.enum(ORDER_STATUSES),
  total: poisha,
  placedAt: timestamp,
  acceptedAt: timestamp.nullable(),
  etaMinutes: z.number().int().nullable(),
  readyAt: timestamp.nullable(),
  servedAt: timestamp.nullable(),
  rejectReason: z.string().nullable(),
  items: z.array(orderLineSchema),
})

export const customerTabSchema = z.object({ id: z.string(), openedAt: timestamp, orders: z.array(tabOrderSchema) })

export const tabSnapshotSchema = z.object({ now: timestamp, tab: customerTabSchema.nullable() })

export const openTabSchema = z.object({
  id: z.string(),
  tableLabel: z.string(),
  openedAt: timestamp,
  orders: z.array(tabOrderSchema),
})

export const placedOrderSchema = z.object({
  orderId: z.string(),
  status: z.enum(ORDER_STATUSES),
  duplicate: z.boolean(),
})

export type OptionSnapshot = z.infer<typeof optionSnapshotSchema>
export type OrderLine = z.infer<typeof orderLineSchema>
export type TabOrder = z.infer<typeof tabOrderSchema>
export type CustomerTab = z.infer<typeof customerTabSchema>
export type TabSnapshot = z.infer<typeof tabSnapshotSchema>
export type OpenTab = z.infer<typeof openTabSchema>

/** get_tab_by_qr() → the snapshot, or null for an unknown/disabled code. Throws on malformed JSON. */
export function parseTabSnapshot(data: unknown): TabSnapshot | null {
  if (data === null || data === undefined) return null
  return tabSnapshotSchema.parse(data)
}

/** get_open_tabs() → open tabs. Throws on malformed JSON. */
export function parseOpenTabs(data: unknown): OpenTab[] {
  return z.array(openTabSchema).parse(data)
}

export const WAIT_MESSAGE = 'Wait time must be 1–180 whole minutes'

/** The kitchen's ETA field (a form value) → whole minutes. */
export const etaSchema = z.coerce.number().int(WAIT_MESSAGE).min(1, WAIT_MESSAGE).max(180, WAIT_MESSAGE)

export const MAX_REASON = 140

/** A reject reason: trimmed, 1–140 characters counted in code points (Postgres char_length). */
export const rejectReasonSchema = z
  .string()
  .trim()
  .min(1, 'Enter a reason')
  .refine((reason) => Array.from(reason).length <= MAX_REASON, `Keep the reason to ${MAX_REASON} characters`)
```

- [ ] **Step 4: Run the tests to verify they pass**

Run: `npx vitest run tests/unit/menu-parse.test.ts tests/unit/order-schemas.test.ts`
Expected: PASS — 7 + 16 tests.

- [ ] **Step 5: Load the customer menu through the parser**

`src/app/t/[qrCode]/load.ts`:

```ts
import { createClient } from '@/lib/supabase/server'
import { dictionaries, type Lang } from '@/lib/i18n'
import { parseCustomerMenu } from '@/lib/menu/parse'
import type { CustomerMenu } from '@/lib/menu/types'

export type CustomerPage = { kind: 'menu'; menu: CustomerMenu } | { kind: 'notice'; title: string; body: string }

/** The menu behind a QR code, or the notice to show instead (unknown or disabled code, suspended restaurant). */
export async function loadCustomerMenu(qrCode: string, lang: Lang): Promise<CustomerPage> {
  const t = dictionaries[lang]
  const supabase = await createClient()
  const { data, error } = await supabase.rpc('get_menu_by_qr', { p_code: qrCode })
  if (error) throw error
  const menu = parseCustomerMenu(data)
  if (menu) return { kind: 'menu', menu }

  // No menu: tell a suspended restaurant apart from an unknown or disabled code.
  const { data: tables, error: tableError } = await supabase.rpc('get_table_by_qr', { p_code: qrCode })
  if (tableError) throw tableError
  const table = tables?.[0]
  if (table?.restaurant_status === 'suspended') {
    return { kind: 'notice', title: t.restaurantUnavailable(table.restaurant_name), body: t.askStaff }
  }
  return { kind: 'notice', title: t.codeInactive, body: t.askStaff }
}
```

`src/app/t/[qrCode]/page.tsx` (full file):

```tsx
import type { Metadata } from 'next'
import Image from 'next/image'
import { Notice } from '@/components/notice'
import { dictionaries } from '@/lib/i18n'
import { getLang } from '@/lib/i18n-server'
import { publicImageUrl } from '@/lib/images'
import { LanguageToggle } from './language-toggle'
import { MenuView } from './menu-view'
import { loadCustomerMenu } from './load'

// Table pages are reached by scanning a QR code; they must never show up in search results.
export const metadata: Metadata = {
  title: 'Menu',
  robots: { index: false, follow: false },
}

export default async function CustomerTablePage({ params }: { params: Promise<{ qrCode: string }> }) {
  const { qrCode } = await params
  const lang = await getLang()
  const t = dictionaries[lang]
  const loaded = await loadCustomerMenu(qrCode, lang)
  if (loaded.kind === 'notice') return <Notice title={loaded.title} body={loaded.body} lang={lang} />

  const { menu } = loaded
  const { restaurant, table } = menu
  return (
    <main lang={lang} className="mx-auto max-w-2xl pb-28">
      <header className="flex items-center gap-3 p-4">
        {restaurant.logoPath && (
          <Image
            src={publicImageUrl(restaurant.logoPath)}
            alt={t.logoAlt(restaurant.name)}
            width={48}
            height={48}
            className="h-12 w-12 shrink-0 rounded-md object-cover"
          />
        )}
        <div className="min-w-0">
          <h1 className="truncate text-2xl font-semibold">{restaurant.name}</h1>
          <p className="text-neutral-600">{t.table(table.label)}</p>
        </div>
        <LanguageToggle lang={lang} label={t.languageLabel} />
      </header>
      {restaurant.orderingPaused && (
        <p role="status" className="mx-4 rounded-md bg-amber-50 p-3 text-sm text-amber-900">
          {t.pausedBanner}
        </p>
      )}
      <MenuView menu={menu} lang={lang} qrCode={qrCode} />
    </main>
  )
}
```

- [ ] **Step 6: Check the customer pages still work**

Run:

```bash
npm test
npx tsc --noEmit
npm run test:e2e -- e2e/customer-menu.spec.ts e2e/tables.spec.ts --workers=1
```

Expected: unit 226 passed (19 files); no type errors; Playwright 12 passed.

- [ ] **Step 7: Commit**

```bash
git add src/lib/menu/parse.ts src/lib/orders/schemas.ts "src/app/t/[qrCode]/load.ts" "src/app/t/[qrCode]/page.tsx" tests/unit/menu-parse.test.ts tests/unit/order-schemas.test.ts
git commit -m "feat: parse the customer menu and order JSON with zod" -m "Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
```

---

### Task 4: Build orders from the cart — per-line reasons, merging, request ids

The single place that turns submitted cart lines into priced order lines. Pure TypeScript, reused by `placeOrder` (Task 6).

**Files:**
- Create: `src/lib/orders/build.ts`
- Create: `src/lib/orders/request.ts`
- Test: `tests/unit/order-build.test.ts`, `tests/unit/order-request.test.ts`

**Interfaces:**
- Consumes: `CustomerMenu`, `MenuItem` (`src/lib/menu/types.ts`); `MAX_QTY`, `isOrderable`, `selectionFromOptionIds`, `validateSelection`, `unitPrice`, `lineTotal`, `optionsOf` (`src/lib/menu/pricing.ts`); `MAX_LINES`, `cleanNote`, `lineKey` (`src/lib/menu/cart.ts`).
- Produces:
  - `src/lib/orders/build.ts`: `type LineProblemReason = 'gone' | 'unavailable' | 'options' | 'quantity'`; `type LineProblem = { key: string; itemId: string; reason: LineProblemReason }`; `type OrderOptionSnapshot = { id: string; nameEn: string; nameBn: string; priceDelta: number }`; `type OrderLinePayload = { itemId: string; nameEn: string; nameBn: string; unitPrice: number; qty: number; note: string; options: OrderOptionSnapshot[] }` (the `p_lines` element of `place_order`); `type BuiltLine = { key: string; payload: OrderLinePayload; lineTotal: number }`; `type BuildResult = { ok: true; lines: BuiltLine[]; total: number } | { ok: false; reason: 'invalid' } | { ok: false; reason: 'lines'; problems: LineProblem[] }`; `buildOrder(menu: CustomerMenu, input: unknown): BuildResult`. A problem's `key` is the cart's `lineKey`, i.e. equal to `PricedLine.key` of the same cart line.
  - `src/lib/orders/request.ts`: `type PendingRequest = { cart: string; requestId: string }`; `pendingRequestKey(qrCode: string): string` (`servdeck:order-request:<code>`); `requestIdFor(stored: string | null, cart: string, newId: () => string): PendingRequest`; `newRequestId(): string` (UUID v4 from `crypto.getRandomValues`).

- [ ] **Step 1: Write the failing tests**

`tests/unit/order-build.test.ts`:

```ts
import { describe, it, expect } from 'vitest'
import { buildOrder } from '@/lib/orders/build'
import { reconcileCart, type Cart } from '@/lib/menu/cart'
import type { CustomerMenu, MenuItem } from '@/lib/menu/types'
import { lassi, menu } from './fixtures/menu'

const line = (itemId: string, optionIds: string[] = [], qty = 1, note = '') => ({ itemId, optionIds, qty, note })

describe('buildOrder', () => {
  it('prices every line from the menu and ignores prices sent by the browser', () => {
    const result = buildOrder(menu, [{ ...line('biryani', ['large', 'raita'], 2), unitPrice: 1 }, line('lassi')])
    if (!result.ok) throw new Error('expected the order to build')
    // (250 + 50 + 20) × 2 = 640, plus 120
    expect(result.total).toBe(76000)
    expect(result.lines.map((l) => [l.payload.unitPrice, l.payload.qty, l.lineTotal])).toEqual([
      [32000, 2, 64000],
      [12000, 1, 12000],
    ])
  })

  it('snapshots names and options in menu order and cleans the note', () => {
    const result = buildOrder(menu, [line('biryani', ['raita', 'large'], 1, '  no onions  ')])
    if (!result.ok) throw new Error('expected the order to build')
    expect(result.lines[0].payload).toEqual({
      itemId: 'biryani',
      nameEn: 'Chicken Biryani',
      nameBn: 'চিকেন বিরিয়ানি',
      unitPrice: 32000,
      qty: 1,
      note: 'no onions',
      options: [
        { id: 'large', nameEn: 'Large', nameBn: 'বড়', priceDelta: 5000 },
        { id: 'raita', nameEn: 'Raita', nameBn: '', priceDelta: 2000 },
      ],
    })
  })

  it('merges duplicate lines (same dish, options in any order, same note)', () => {
    const result = buildOrder(menu, [line('biryani', ['large', 'raita'], 1, 'x'), line('biryani', ['raita', 'large'], 2, ' x ')])
    if (!result.ok) throw new Error('expected the order to build')
    expect(result.lines).toHaveLength(1)
    expect(result.lines[0].payload.qty).toBe(3)
    expect(result.total).toBe(96000)
  })

  it('rejects with a reason for every line it cannot serve, never dropping one silently', () => {
    const result = buildOrder(menu, [
      line('lassi'),
      line('gone-dish'),
      line('fish'),
      line('biryani'),
      line('biryani', ['regular'], 21),
      line('biryani', ['large', 'regular']),
    ])
    expect(result).toEqual({
      ok: false,
      reason: 'lines',
      problems: [
        { key: 'gone-dish||', itemId: 'gone-dish', reason: 'gone' },
        { key: 'fish||', itemId: 'fish', reason: 'unavailable' },
        { key: 'biryani||', itemId: 'biryani', reason: 'options' },
        { key: 'biryani|regular|', itemId: 'biryani', reason: 'quantity' },
        { key: 'biryani|large,regular|', itemId: 'biryani', reason: 'options' },
      ],
    })
  })

  it('treats a dish no selection can satisfy as unavailable', () => {
    const flavoured: MenuItem = {
      ...lassi,
      groups: [
        {
          id: 'flavour',
          nameEn: 'Flavour',
          nameBn: '',
          minSelect: 2,
          maxSelect: 2,
          options: [{ id: 'mango', nameEn: 'Mango', nameBn: '', priceDelta: 0 }],
        },
      ],
    }
    const drinks: CustomerMenu = { ...menu, categories: [{ id: 'drinks', nameEn: 'Drinks', nameBn: '', items: [flavoured] }] }
    expect(buildOrder(drinks, [line('lassi', ['mango'])])).toEqual({
      ok: false,
      reason: 'lines',
      problems: [{ key: 'lassi|mango|', itemId: 'lassi', reason: 'unavailable' }],
    })
  })

  it.each([1.5, 0])('rejects a quantity of %s', (qty) => {
    expect(buildOrder(menu, [line('lassi', [], qty)])).toEqual({
      ok: false,
      reason: 'lines',
      problems: [{ key: 'lassi||', itemId: 'lassi', reason: 'quantity' }],
    })
  })

  it('rejects merged quantities above the limit', () => {
    expect(buildOrder(menu, [line('lassi', [], 15), line('lassi', [], 10)])).toEqual({
      ok: false,
      reason: 'lines',
      problems: [{ key: 'lassi||', itemId: 'lassi', reason: 'quantity' }],
    })
  })

  it.each([
    ['a non-list', { lines: [] }],
    ['an empty order', []],
    ['more than 50 lines', Array.from({ length: 51 }, (_, i) => line(`dish-${i}`))],
    ['a malformed line', [{ itemId: 7, optionIds: [], qty: 1, note: '' }]],
  ])('refuses %s', (_name, input) => {
    expect(buildOrder(menu, input)).toEqual({ ok: false, reason: 'invalid' })
  })

  it('uses the cart line keys, so a problem lands on the right cart line', () => {
    const cart: Cart = { version: 1, lines: [line('biryani', ['raita', 'large'], 1, 'spicy')] }
    const [priced] = reconcileCart(cart, menu).lines
    const soldOut: CustomerMenu = {
      ...menu,
      categories: menu.categories.map((category) => ({
        ...category,
        items: category.items.map((item) => (item.id === 'biryani' ? { ...item, available: false } : item)),
      })),
    }
    expect(buildOrder(soldOut, cart.lines)).toEqual({
      ok: false,
      reason: 'lines',
      problems: [{ key: priced.key, itemId: 'biryani', reason: 'unavailable' }],
    })
  })
})
```

`tests/unit/order-request.test.ts`:

```ts
import { describe, it, expect } from 'vitest'
import { newRequestId, pendingRequestKey, requestIdFor } from '@/lib/orders/request'

const ID = '6f9619ff-8b86-4011-b42d-00c04fc964ff'

describe('requestIdFor', () => {
  it('reuses the stored id while the cart is unchanged, so a retry cannot order twice', () => {
    const stored = JSON.stringify({ cart: 'cart-a', requestId: ID })
    expect(requestIdFor(stored, 'cart-a', () => 'new')).toEqual({ cart: 'cart-a', requestId: ID })
  })

  it('starts a new request when the cart changed', () => {
    const stored = JSON.stringify({ cart: 'cart-a', requestId: ID })
    expect(requestIdFor(stored, 'cart-b', () => 'new')).toEqual({ cart: 'cart-b', requestId: 'new' })
  })

  it.each([null, '', 'not json', '{"cart":"cart-a","requestId":"nope"}'])('starts a new request when storage holds %j', (stored) => {
    expect(requestIdFor(stored, 'cart-a', () => 'new')).toEqual({ cart: 'cart-a', requestId: 'new' })
  })
})

describe('newRequestId', () => {
  it('returns RFC 4122 version 4 UUIDs', () => {
    expect(newRequestId()).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/)
  })

  it('returns a different id each time', () => {
    expect(new Set(Array.from({ length: 50 }, () => newRequestId())).size).toBe(50)
  })
})

describe('pendingRequestKey', () => {
  it('keys the pending request by table code', () => {
    expect(pendingRequestKey('abc')).toBe('servdeck:order-request:abc')
  })
})
```

- [ ] **Step 2: Run them to verify they fail**

Run: `npx vitest run tests/unit/order-build.test.ts tests/unit/order-request.test.ts`
Expected: FAIL — `Failed to resolve import "@/lib/orders/build"` and `"@/lib/orders/request"`.

- [ ] **Step 3: Implement `buildOrder`**

`src/lib/orders/build.ts`:

```ts
import { z } from 'zod'
import type { CustomerMenu, MenuItem } from '@/lib/menu/types'
import {
  MAX_QTY,
  isOrderable,
  lineTotal,
  optionsOf,
  selectionFromOptionIds,
  unitPrice,
  validateSelection,
} from '@/lib/menu/pricing'
import { MAX_LINES, cleanNote, lineKey } from '@/lib/menu/cart'

export type LineProblemReason = 'gone' | 'unavailable' | 'options' | 'quantity'
/** Why one cart line cannot be ordered. `key` is the cart's lineKey, so the cart can show it on that line. */
export type LineProblem = { key: string; itemId: string; reason: LineProblemReason }

export type OrderOptionSnapshot = { id: string; nameEn: string; nameBn: string; priceDelta: number }
/** One element of place_order()'s p_lines. Prices are poisha computed here, never by the browser. */
export type OrderLinePayload = {
  itemId: string
  nameEn: string
  nameBn: string
  unitPrice: number
  qty: number
  note: string
  options: OrderOptionSnapshot[]
}
export type BuiltLine = { key: string; payload: OrderLinePayload; lineTotal: number }

export type BuildResult =
  | { ok: true; lines: BuiltLine[]; total: number }
  | { ok: false; reason: 'invalid' }
  | { ok: false; reason: 'lines'; problems: LineProblem[] }

// What the browser sends: the cart lines (no prices). Anything else is ignored.
const submittedLines = z
  .array(
    z.object({
      itemId: z.string().min(1).max(64),
      optionIds: z.array(z.string().min(1).max(64)).max(50),
      qty: z.number(),
      note: z.string().max(2000),
    }),
  )
  .min(1)
  .max(MAX_LINES)

type MergedLine = { key: string; itemId: string; optionIds: string[]; note: string; qty: number }

/**
 * Turns submitted cart lines into priced order lines from the current menu. Unlike reconcileCart it
 * never drops a line: any line the menu cannot serve fails the whole order with a reason per line.
 */
export function buildOrder(menu: CustomerMenu, input: unknown): BuildResult {
  const parsed = submittedLines.safeParse(input)
  if (!parsed.success) return { ok: false, reason: 'invalid' }

  // Same dish + same options (any order) + same note = one line.
  const merged = new Map<string, MergedLine>()
  for (const line of parsed.data) {
    const note = cleanNote(line.note)
    const key = lineKey({ itemId: line.itemId, optionIds: line.optionIds, note })
    const existing = merged.get(key)
    if (existing) existing.qty += line.qty
    else merged.set(key, { key, itemId: line.itemId, optionIds: line.optionIds, note, qty: line.qty })
  }

  const items = new Map(menu.categories.flatMap((category) => category.items.map((item) => [item.id, item] as const)))
  const lines: BuiltLine[] = []
  const problems: LineProblem[] = []
  for (const line of merged.values()) {
    const result = priceLine(items.get(line.itemId), line)
    if ('reason' in result) problems.push({ key: line.key, itemId: line.itemId, reason: result.reason })
    else lines.push(result)
  }
  if (problems.length > 0) return { ok: false, reason: 'lines', problems }
  return { ok: true, lines, total: lines.reduce((sum, line) => sum + line.lineTotal, 0) }
}

function priceLine(item: MenuItem | undefined, line: MergedLine): BuiltLine | { reason: LineProblemReason } {
  if (!item) return { reason: 'gone' }
  if (!isOrderable(item)) return { reason: 'unavailable' }
  // validateSelection always runs before unitPrice, which throws on an option of another dish.
  const selection = selectionFromOptionIds(item, line.optionIds)
  const checked = selection ? validateSelection(item, selection) : null
  if (!checked || !checked.ok) return { reason: 'options' }
  if (!Number.isInteger(line.qty) || line.qty < 1 || line.qty > MAX_QTY) return { reason: 'quantity' }

  const optionIds = checked.optionIds
  return {
    key: line.key,
    lineTotal: lineTotal(item, optionIds, line.qty),
    payload: {
      itemId: item.id,
      nameEn: item.nameEn,
      nameBn: item.nameBn,
      unitPrice: unitPrice(item, optionIds),
      qty: line.qty,
      note: line.note,
      options: optionsOf(item, optionIds).map(({ id, nameEn, nameBn, priceDelta }) => ({ id, nameEn, nameBn, priceDelta })),
    },
  }
}
```

- [ ] **Step 4: Implement request ids**

`src/lib/orders/request.ts`:

```ts
import { z } from 'zod'

/** The request id used to submit one exact cart. Stored next to the cart until the order goes through. */
export type PendingRequest = { cart: string; requestId: string }

const storedRequest = z.object({ cart: z.string(), requestId: z.uuid() })

export function pendingRequestKey(qrCode: string): string {
  return `servdeck:order-request:${qrCode}`
}

/**
 * Reuses the stored request id while the cart is unchanged, so retrying after a lost response
 * returns the same order instead of placing a second one; a changed cart is a new request.
 */
export function requestIdFor(stored: string | null, cart: string, newId: () => string): PendingRequest {
  let json: unknown = null
  try {
    json = stored ? JSON.parse(stored) : null
  } catch {
    json = null
  }
  const parsed = storedRequest.safeParse(json)
  if (parsed.success && parsed.data.cart === cart) return parsed.data
  return { cart, requestId: newId() }
}

/** A random UUID v4. crypto.randomUUID() exists only on https/localhost; getRandomValues works on plain http too (phones on the LAN). */
export function newRequestId(): string {
  const bytes = crypto.getRandomValues(new Uint8Array(16))
  bytes[6] = (bytes[6] & 0x0f) | 0x40
  bytes[8] = (bytes[8] & 0x3f) | 0x80
  const hex = Array.from(bytes, (byte) => byte.toString(16).padStart(2, '0')).join('')
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`
}
```

- [ ] **Step 5: Run the tests to verify they pass**

Run: `npx vitest run tests/unit/order-build.test.ts tests/unit/order-request.test.ts`
Expected: PASS — 13 + 9 tests.

- [ ] **Step 6: Commit**

```bash
git add src/lib/orders/build.ts src/lib/orders/request.ts tests/unit/order-build.test.ts tests/unit/order-request.test.ts
git commit -m "feat: build priced orders from the cart with per-line reasons and request ids" -m "Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
```

---

### Task 5: Order status helpers — progress, totals, countdown, kitchen columns

Framework-free rules the customer page, kitchen board and live tables share.

**Files:**
- Create: `src/lib/orders/status.ts`
- Create: `src/lib/use-now.ts`
- Test: `tests/unit/order-status.test.ts`

**Interfaces:**
- Consumes: `OrderStatus`, `TabOrder`, `OpenTab`, `TabSnapshot` (Task 3).
- Produces (`src/lib/orders/status.ts`):
  - `PROGRESS_STEPS = ['placed', 'accepted', 'ready', 'served'] as const`; `progressIndex(status: OrderStatus): number` (−1 for `pending_confirm`/`rejected`).
  - `ACTIVE_STATUSES: readonly OrderStatus[]` (`pending_confirm`, `placed`, `accepted`, `ready`); `tabTotal(orders: Pick<TabOrder, 'status' | 'total'>[]): number`; `canCloseTab(orders: Pick<TabOrder, 'status'>[]): boolean`.
  - `remainingMs(acceptedAt: string, etaMinutes: number, now: number): number` (≥ 0); `formatCountdown(ms: number): string` (`m:ss`); `elapsedMinutes(since: string, now: number): number`.
  - `MIN_ETA = 1`, `MAX_ETA = 180`, `ETA_STEP = 5`; `clampEta(minutes: number): number`.
  - `type Ticket = TabOrder & { tableLabel: string }`; `type KitchenColumns = { new: Ticket[]; preparing: Ticket[]; ready: Ticket[] }`; `kitchenColumns(tabs: OpenTab[]): KitchenColumns`.
  - `newArrivals(seen: ReadonlySet<string> | null, ids: string[]): string[]`.
  - `STAFF_STATUS_LABEL: Record<OrderStatus, string>`.
  - `type TabViewState = { snapshot: TabSnapshot; offsetMs: number; settled: boolean }`; `applySnapshot(prev: TabViewState, next: TabSnapshot, receivedAt: number): TabViewState`.
- Produces (`src/lib/use-now.ts`): `useNow(intervalMs: number): number | null` — the time rounded down to the interval, ticking every interval; `null` on the server and during hydration.

- [ ] **Step 1: Write the failing test**

`tests/unit/order-status.test.ts`:

```ts
import { describe, it, expect } from 'vitest'
import {
  applySnapshot,
  canCloseTab,
  clampEta,
  elapsedMinutes,
  formatCountdown,
  kitchenColumns,
  newArrivals,
  progressIndex,
  remainingMs,
  tabTotal,
  type TabViewState,
} from '@/lib/orders/status'
import type { OpenTab, OrderStatus, TabOrder, TabSnapshot } from '@/lib/orders/schemas'

function order(overrides: Partial<TabOrder> = {}): TabOrder {
  return {
    id: 'o1',
    roundNo: 1,
    status: 'placed',
    total: 12000,
    placedAt: '2026-11-28T10:00:00.000Z',
    acceptedAt: null,
    etaMinutes: null,
    readyAt: null,
    servedAt: null,
    rejectReason: null,
    items: [],
    ...overrides,
  }
}

describe('progressIndex', () => {
  it.each([
    ['placed', 0],
    ['accepted', 1],
    ['ready', 2],
    ['served', 3],
    ['pending_confirm', -1],
    ['rejected', -1],
  ] as const)('%s → %i', (status, index) => {
    expect(progressIndex(status)).toBe(index)
  })
})

describe('tabTotal', () => {
  it('adds every round except rejected ones', () => {
    const orders = [order({ total: 64000, status: 'served' }), order({ total: 12000, status: 'rejected' }), order({ total: 18000 })]
    expect(tabTotal(orders)).toBe(82000)
  })
})

describe('canCloseTab', () => {
  it.each<[OrderStatus[], boolean]>([
    [['served', 'rejected'], true],
    [[], true],
    [['served', 'ready'], false],
    [['pending_confirm'], false],
    [['placed'], false],
    [['accepted'], false],
  ])('%j → %s', (statuses, closable) => {
    expect(canCloseTab(statuses.map((status) => order({ status })))).toBe(closable)
  })
})

describe('remainingMs', () => {
  it('counts down from acceptance', () => {
    expect(remainingMs('2026-11-28T10:00:00.000Z', 20, Date.parse('2026-11-28T10:05:30.000Z'))).toBe(14.5 * 60_000)
  })

  it('never goes below zero', () => {
    expect(remainingMs('2026-11-28T10:00:00.000Z', 20, Date.parse('2026-11-28T11:00:00.000Z'))).toBe(0)
  })

  it('reads Postgres timestamps with microseconds', () => {
    expect(remainingMs('2026-11-28T10:00:00.123456+00:00', 1, Date.parse('2026-11-28T10:00:00.123Z'))).toBe(60_000)
  })
})

describe('formatCountdown', () => {
  it.each([
    [14.5 * 60_000, '14:30'],
    [59_001, '1:00'],
    [1_000, '0:01'],
    [125 * 60_000, '125:00'],
  ])('%i ms → %s', (ms, text) => {
    expect(formatCountdown(ms)).toBe(text)
  })
})

describe('elapsedMinutes', () => {
  it('counts whole minutes and never goes negative', () => {
    expect(elapsedMinutes('2026-11-28T10:00:00.000Z', Date.parse('2026-11-28T10:07:59.000Z'))).toBe(7)
    expect(elapsedMinutes('2026-11-28T10:00:00.000Z', Date.parse('2026-11-28T09:59:00.000Z'))).toBe(0)
  })
})

describe('clampEta', () => {
  it.each([
    [15, 15],
    [0, 1],
    [-4, 1],
    [200, 180],
    [12.6, 13],
    [Number.NaN, 1],
  ])('%d → %d', (minutes, clamped) => {
    expect(clampEta(minutes)).toBe(clamped)
  })
})

describe('kitchenColumns', () => {
  it('sorts live orders into New, Preparing and Ready, oldest first, and leaves the rest out', () => {
    const tabs: OpenTab[] = [
      {
        id: 't1',
        tableLabel: 'T1',
        openedAt: '2026-11-28T09:50:00.000Z',
        orders: [
          order({ id: 'a', status: 'served' }),
          order({ id: 'b', roundNo: 2, placedAt: '2026-11-28T10:05:00.000Z' }),
        ],
      },
      {
        id: 't2',
        tableLabel: 'T2',
        openedAt: '2026-11-28T09:55:00.000Z',
        orders: [
          order({ id: 'c', placedAt: '2026-11-28T10:01:00.000Z' }),
          order({ id: 'd', roundNo: 2, status: 'accepted' }),
          order({ id: 'e', roundNo: 3, status: 'ready' }),
          order({ id: 'f', roundNo: 4, status: 'pending_confirm' }),
          order({ id: 'g', roundNo: 5, status: 'rejected', rejectReason: 'Sold out' }),
        ],
      },
    ]
    const columns = kitchenColumns(tabs)
    expect(columns.new.map((ticket) => `${ticket.tableLabel}/${ticket.id}`)).toEqual(['T2/c', 'T1/b'])
    expect(columns.preparing.map((ticket) => ticket.id)).toEqual(['d'])
    expect(columns.ready.map((ticket) => ticket.id)).toEqual(['e'])
  })
})

describe('newArrivals', () => {
  it('treats the first load as nothing new', () => {
    expect(newArrivals(null, ['a', 'b'])).toEqual([])
  })

  it('returns the ids not seen before', () => {
    expect(newArrivals(new Set(['a']), ['a', 'b', 'c'])).toEqual(['b', 'c'])
  })
})

describe('applySnapshot', () => {
  const tab = (id: string): TabSnapshot['tab'] => ({ id, openedAt: '2026-11-28T10:00:00.000Z', orders: [order()] })
  const snapshot = (now: string, current: TabSnapshot['tab']): TabSnapshot => ({ now, tab: current })
  const NOW = '2026-11-28T10:00:05.000Z'

  it('records how far the server clock is ahead of this device', () => {
    const start: TabViewState = { snapshot: snapshot('2026-11-28T10:00:00.000Z', null), offsetMs: 0, settled: false }
    const next = applySnapshot(start, snapshot(NOW, tab('t1')), Date.parse('2026-11-28T10:00:03.000Z'))
    expect(next.offsetMs).toBe(2000)
    expect(next.settled).toBe(false)
    expect(next.snapshot.tab?.id).toBe('t1')
  })

  it('marks the bill settled when the open tab closes', () => {
    const open: TabViewState = { snapshot: snapshot(NOW, tab('t1')), offsetMs: 0, settled: false }
    expect(applySnapshot(open, snapshot(NOW, null), Date.parse(NOW)).settled).toBe(true)
  })

  it('stays settled until a new tab opens', () => {
    const settled: TabViewState = { snapshot: snapshot(NOW, null), offsetMs: 0, settled: true }
    expect(applySnapshot(settled, snapshot(NOW, null), Date.parse(NOW)).settled).toBe(true)
    expect(applySnapshot(settled, snapshot(NOW, tab('t2')), Date.parse(NOW)).settled).toBe(false)
  })
})
```

- [ ] **Step 2: Run it to verify it fails**

Run: `npx vitest run tests/unit/order-status.test.ts`
Expected: FAIL — `Failed to resolve import "@/lib/orders/status"`.

- [ ] **Step 3: Implement the helpers**

`src/lib/orders/status.ts`:

```ts
import type { OpenTab, OrderStatus, TabOrder, TabSnapshot } from './schemas'

/** The customer's step bar. Orders waiting for confirmation or rejected are not on it. */
export const PROGRESS_STEPS = ['placed', 'accepted', 'ready', 'served'] as const

export function progressIndex(status: OrderStatus): number {
  return (PROGRESS_STEPS as readonly string[]).indexOf(status)
}

/** Orders that still need someone: a tab with any of these cannot be closed. */
export const ACTIVE_STATUSES: readonly OrderStatus[] = ['pending_confirm', 'placed', 'accepted', 'ready']

/** The table bill so far: every round except rejected ones, in poisha. */
export function tabTotal(orders: Pick<TabOrder, 'status' | 'total'>[]): number {
  return orders.filter((order) => order.status !== 'rejected').reduce((sum, order) => sum + order.total, 0)
}

export function canCloseTab(orders: Pick<TabOrder, 'status'>[]): boolean {
  return orders.every((order) => !ACTIVE_STATUSES.includes(order.status))
}

/** Milliseconds until accepted_at + ETA, never negative. `now` is the server's clock as seen from here. */
export function remainingMs(acceptedAt: string, etaMinutes: number, now: number): number {
  return Math.max(0, Date.parse(acceptedAt) + etaMinutes * 60_000 - now)
}

/** 870000 → "14:30" (minutes can go past 59: "125:00"). Rounds up so it reaches 0:00 only at zero. */
export function formatCountdown(ms: number): string {
  const seconds = Math.ceil(ms / 1000)
  return `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, '0')}`
}

export function elapsedMinutes(since: string, now: number): number {
  return Math.max(0, Math.floor((now - Date.parse(since)) / 60_000))
}

export const MIN_ETA = 1
export const MAX_ETA = 180
export const ETA_STEP = 5

export function clampEta(minutes: number): number {
  if (!Number.isFinite(minutes)) return MIN_ETA
  return Math.min(MAX_ETA, Math.max(MIN_ETA, Math.round(minutes)))
}

export type Ticket = TabOrder & { tableLabel: string }
export type KitchenColumns = { new: Ticket[]; preparing: Ticket[]; ready: Ticket[] }

/** The kitchen board. Orders waiting for a waiter's confirmation never reach the kitchen. */
export function kitchenColumns(tabs: OpenTab[]): KitchenColumns {
  const tickets: Ticket[] = tabs.flatMap((tab) => tab.orders.map((order) => ({ ...order, tableLabel: tab.tableLabel })))
  const oldestFirst = (a: Ticket, b: Ticket) => Date.parse(a.placedAt) - Date.parse(b.placedAt)
  return {
    new: tickets.filter((ticket) => ticket.status === 'placed').sort(oldestFirst),
    preparing: tickets.filter((ticket) => ticket.status === 'accepted').sort(oldestFirst),
    ready: tickets.filter((ticket) => ticket.status === 'ready').sort(oldestFirst),
  }
}

/** Ids not seen before. The first load (seen = null) has nothing new, so opening the board stays quiet. */
export function newArrivals(seen: ReadonlySet<string> | null, ids: string[]): string[] {
  if (!seen) return []
  return ids.filter((id) => !seen.has(id))
}

export const STAFF_STATUS_LABEL: Record<OrderStatus, string> = {
  pending_confirm: 'Waiting for confirmation',
  placed: 'New',
  accepted: 'Preparing',
  ready: 'Ready',
  served: 'Served',
  rejected: 'Rejected',
}

/** The customer's My table state. offsetMs = server clock − this device's clock. */
export type TabViewState = { snapshot: TabSnapshot; offsetMs: number; settled: boolean }

/** Applies a polled snapshot; the bill is "settled" when the tab being shown closes, until a new one opens. */
export function applySnapshot(prev: TabViewState, next: TabSnapshot, receivedAt: number): TabViewState {
  const settled = next.tab === null && (prev.settled || prev.snapshot.tab !== null)
  return { snapshot: next, offsetMs: Date.parse(next.now) - receivedAt, settled }
}
```

`src/lib/use-now.ts`:

```ts
import { useCallback, useSyncExternalStore } from 'react'

/**
 * The current time rounded down to `intervalMs`, re-rendering every interval. Null on the server and
 * during hydration, so server and client HTML match (render a placeholder for null).
 */
export function useNow(intervalMs: number): number | null {
  const subscribe = useCallback(
    (onChange: () => void) => {
      const timer = setInterval(onChange, intervalMs)
      return () => clearInterval(timer)
    },
    [intervalMs],
  )
  return useSyncExternalStore(
    subscribe,
    () => Math.floor(Date.now() / intervalMs) * intervalMs,
    () => null,
  )
}
```

- [ ] **Step 4: Run the test to verify it passes**

Run: `npx vitest run tests/unit/order-status.test.ts`
Expected: PASS — 33 tests.

- [ ] **Step 5: Commit**

```bash
git add src/lib/orders/status.ts src/lib/use-now.ts tests/unit/order-status.test.ts
git commit -m "feat: add order progress, bill, countdown and kitchen column helpers" -m "Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
```

---

### Task 6: `placeOrder` and `fetchTab` server actions

The customer's two server calls. `placeOrder` is the only caller of `place_order` and the only new user of `createAdminClient()`.

**Files:**
- Create: `src/lib/orders/errors.ts`
- Create: `src/app/t/[qrCode]/order-actions.ts`
- Modify: `src/app/t/[qrCode]/load.ts` (add `loadTab`)
- Test: `tests/unit/order-errors.test.ts`, `tests/unit/place-order.test.ts`

**Interfaces:**
- Consumes: `customerMenuSchema` (Task 3), `placedOrderSchema`, `parseTabSnapshot`, `TabSnapshot` (Task 3), `buildOrder`, `BuiltLine`, `LineProblem` (Task 4), `place_order` / `get_tab_by_qr` (Task 2), `createClient` (`src/lib/supabase/server.ts`), `createAdminClient` (`src/lib/supabase/admin.ts`), `fail`, `parseId` (`src/lib/actions.ts`).
- Produces:
  - `src/lib/orders/errors.ts`: `type PlaceOrderError = 'invalid' | 'inactive' | 'paused' | 'lines' | 'too_soon' | 'rate_limited' | 'failed'`; `type PlaceOrderResult = { ok: true; orderId: string } | { ok: false; error: PlaceOrderError; problems?: LineProblem[] }`; `type FetchTabResult = { ok: true; snapshot: TabSnapshot } | { ok: false }`; `placeOrderRpcFailure(error: { code?: string; message: string; details?: string | null }, lines: BuiltLine[]): { error: PlaceOrderError; problems?: LineProblem[] } | null`; `staffOrderError(error: { code?: string; message: string }): string | null`.
  - `src/app/t/[qrCode]/order-actions.ts` (`'use server'`): `placeOrder(qrCode: string, requestId: string, lines: unknown): Promise<PlaceOrderResult>`; `fetchTab(qrCode: string): Promise<FetchTabResult>`.
  - `src/app/t/[qrCode]/load.ts`: `loadTab(qrCode: string): Promise<TabSnapshot | null>` (throws on a database error).

- [ ] **Step 1: Write the failing tests**

`tests/unit/order-errors.test.ts`:

```ts
import { describe, it, expect } from 'vitest'
import { placeOrderRpcFailure, staffOrderError } from '@/lib/orders/errors'
import type { BuiltLine } from '@/lib/orders/build'

const lines: BuiltLine[] = [
  {
    key: 'lassi||',
    lineTotal: 12000,
    payload: { itemId: 'lassi', nameEn: 'Mango Lassi', nameBn: '', unitPrice: 12000, qty: 1, note: '', options: [] },
  },
  {
    key: 'biryani|large|',
    lineTotal: 30000,
    payload: { itemId: 'biryani', nameEn: 'Chicken Biryani', nameBn: '', unitPrice: 30000, qty: 1, note: '', options: [] },
  },
]

describe('placeOrderRpcFailure', () => {
  it.each([
    ['table_inactive', 'inactive'],
    ['ordering_paused', 'paused'],
    ['too_soon', 'too_soon'],
    ['rate_limited', 'rate_limited'],
    ['invalid_lines', 'invalid'],
    ['request_conflict', 'invalid'],
  ])('%s → %s', (message, error) => {
    expect(placeOrderRpcFailure({ code: 'P0001', message }, lines)).toEqual({ error })
  })

  it('puts a sold-out race inside place_order on the lines of that dish', () => {
    expect(placeOrderRpcFailure({ code: 'P0001', message: 'item_unavailable', details: 'lassi' }, lines)).toEqual({
      error: 'lines',
      problems: [{ key: 'lassi||', itemId: 'lassi', reason: 'unavailable' }],
    })
  })

  it('returns null for anything unexpected, so it gets logged', () => {
    expect(placeOrderRpcFailure({ code: '57014', message: 'canceling statement due to statement timeout' }, lines)).toBeNull()
    expect(placeOrderRpcFailure({ message: 'toString' }, lines)).toBeNull()
  })
})

describe('staffOrderError', () => {
  it.each([
    ['wrong_status', 'Someone already updated this order. The board now shows its latest state.'],
    ['tab_has_active_orders', 'Serve or reject every order before closing the table.'],
    ['not_allowed', "Your role can't do that."],
  ])('explains %s', (message, text) => {
    expect(staffOrderError({ code: 'P0001', message })).toBe(text)
  })

  it('returns null for unknown errors, so they get logged', () => {
    expect(staffOrderError({ message: 'constructor' })).toBeNull()
  })
})
```

`tests/unit/place-order.test.ts`:

```ts
import { describe, it, expect, vi, beforeEach } from 'vitest'
import type { CustomerMenu } from '@/lib/menu/types'
import { menu } from './fixtures/menu'

type DbError = { code?: string; message: string; details?: string }

const state = vi.hoisted(() => ({
  menu: null as unknown,
  placed: null as unknown,
  placeError: null as DbError | null,
  placeCalls: [] as { fn: string; args: Record<string, unknown> }[],
}))

vi.mock('@/lib/supabase/server', () => ({
  createClient: async () => ({
    rpc: async (fn: string) =>
      fn === 'get_menu_by_qr' ? { data: state.menu, error: null } : { data: null, error: { message: `unexpected ${fn}` } },
  }),
}))

vi.mock('@/lib/supabase/admin', () => ({
  createAdminClient: () => ({
    rpc: async (fn: string, args: Record<string, unknown>) => {
      state.placeCalls.push({ fn, args })
      return { data: state.placed, error: state.placeError }
    },
  }),
}))

import { placeOrder } from '@/app/t/[qrCode]/order-actions'

const CODE = 'aaaaaaaaaaaaaaaaaaaaaaaaaaaa1001'
const REQUEST = '6f9619ff-8b86-4011-b42d-00c04fc964ff'
const ORDER = '0d3f8a52-6b1e-4c1a-9f3e-2b8c5d7e9a10'

beforeEach(() => {
  state.menu = structuredClone(menu)
  state.placed = { orderId: ORDER, status: 'placed', duplicate: false }
  state.placeError = null
  state.placeCalls = []
  vi.spyOn(console, 'error').mockImplementation(() => {})
})

describe('placeOrder', () => {
  it('prices the order from the menu and sends it to place_order', async () => {
    const result = await placeOrder(CODE, REQUEST, [
      { itemId: 'biryani', optionIds: ['large', 'raita'], qty: 2, note: ' no onions ', unitPrice: 1 },
    ])
    expect(result).toEqual({ ok: true, orderId: ORDER })
    expect(state.placeCalls).toEqual([
      {
        fn: 'place_order',
        args: {
          p_code: CODE,
          p_request_id: REQUEST,
          p_lines: [
            {
              itemId: 'biryani',
              nameEn: 'Chicken Biryani',
              nameBn: 'চিকেন বিরিয়ানি',
              unitPrice: 32000,
              qty: 2,
              note: 'no onions',
              options: [
                { id: 'large', nameEn: 'Large', nameBn: 'বড়', priceDelta: 5000 },
                { id: 'raita', nameEn: 'Raita', nameBn: '', priceDelta: 2000 },
              ],
            },
          ],
        },
      },
    ])
  })

  it('refuses lines the menu cannot serve without calling place_order', async () => {
    const result = await placeOrder(CODE, REQUEST, [{ itemId: 'fish', optionIds: [], qty: 1, note: '' }])
    expect(result).toEqual({ ok: false, error: 'lines', problems: [{ key: 'fish||', itemId: 'fish', reason: 'unavailable' }] })
    expect(state.placeCalls).toEqual([])
  })

  it('refuses while ordering is paused', async () => {
    const paused: CustomerMenu = structuredClone(menu)
    paused.restaurant.orderingPaused = true
    state.menu = paused
    expect(await placeOrder(CODE, REQUEST, [{ itemId: 'lassi', optionIds: [], qty: 1, note: '' }])).toEqual({
      ok: false,
      error: 'paused',
    })
    expect(state.placeCalls).toEqual([])
  })

  it('reports a code that has no menu as inactive', async () => {
    state.menu = null
    expect(await placeOrder(CODE, REQUEST, [{ itemId: 'lassi', optionIds: [], qty: 1, note: '' }])).toEqual({
      ok: false,
      error: 'inactive',
    })
  })

  it('refuses a malformed request id', async () => {
    expect(await placeOrder(CODE, 'not-a-uuid', [{ itemId: 'lassi', optionIds: [], qty: 1, note: '' }])).toEqual({
      ok: false,
      error: 'invalid',
    })
    expect(state.placeCalls).toEqual([])
  })

  it('puts a sold-out race inside place_order on the cart line', async () => {
    state.placeError = { code: 'P0001', message: 'item_unavailable', details: 'lassi' }
    expect(await placeOrder(CODE, REQUEST, [{ itemId: 'lassi', optionIds: [], qty: 1, note: '' }])).toEqual({
      ok: false,
      error: 'lines',
      problems: [{ key: 'lassi||', itemId: 'lassi', reason: 'unavailable' }],
    })
  })

  it('passes rate limits on to the customer', async () => {
    state.placeError = { code: 'P0001', message: 'too_soon' }
    expect(await placeOrder(CODE, REQUEST, [{ itemId: 'lassi', optionIds: [], qty: 1, note: '' }])).toEqual({
      ok: false,
      error: 'too_soon',
    })
  })

  it('hides unexpected database errors', async () => {
    state.placeError = { code: 'XX000', message: 'connection reset' }
    expect(await placeOrder(CODE, REQUEST, [{ itemId: 'lassi', optionIds: [], qty: 1, note: '' }])).toEqual({
      ok: false,
      error: 'failed',
    })
    expect(console.error).toHaveBeenCalledWith('place order failed', 'XX000', 'connection reset')
  })
})
```

- [ ] **Step 2: Run them to verify they fail**

Run: `npx vitest run tests/unit/order-errors.test.ts tests/unit/place-order.test.ts`
Expected: FAIL — `Failed to resolve import "@/lib/orders/errors"` and `"@/app/t/[qrCode]/order-actions"`.

- [ ] **Step 3: Implement the error mapping**

`src/lib/orders/errors.ts`:

```ts
import type { BuiltLine, LineProblem } from './build'
import type { TabSnapshot } from './schemas'

export type PlaceOrderError = 'invalid' | 'inactive' | 'paused' | 'lines' | 'too_soon' | 'rate_limited' | 'failed'

export type PlaceOrderResult =
  | { ok: true; orderId: string }
  | { ok: false; error: PlaceOrderError; problems?: LineProblem[] }

export type FetchTabResult = { ok: true; snapshot: TabSnapshot } | { ok: false }

/** A failed RPC as Supabase reports it (PostgrestError). */
type DbError = { code?: string; message: string; details?: string | null }

// place_order() raises these messages (see 20261128000110_ordering_rpcs.sql).
const PLACE_ORDER_ERRORS: Record<string, PlaceOrderError> = {
  table_inactive: 'inactive',
  ordering_paused: 'paused',
  too_soon: 'too_soon',
  rate_limited: 'rate_limited',
  invalid_lines: 'invalid',
  request_conflict: 'invalid',
}

/** place_order()'s refusals → what the customer is told. Null for anything unexpected (log it). */
export function placeOrderRpcFailure(
  error: DbError,
  lines: BuiltLine[],
): { error: PlaceOrderError; problems?: LineProblem[] } | null {
  if (error.message === 'item_unavailable') {
    // Sold out (or moved) between reading the menu and placing: the detail is the dish id.
    const problems: LineProblem[] = lines
      .filter((line) => line.payload.itemId === error.details)
      .map((line) => ({ key: line.key, itemId: line.payload.itemId, reason: 'unavailable' }))
    return problems.length > 0 ? { error: 'lines', problems } : null
  }
  return Object.hasOwn(PLACE_ORDER_ERRORS, error.message) ? { error: PLACE_ORDER_ERRORS[error.message] } : null
}

// The staff RPCs raise these messages.
const STAFF_ERRORS: Record<string, string> = {
  order_not_found: 'Order not found. It may have been removed.',
  tab_not_found: 'Table not found. It may already be closed.',
  item_not_found: 'Dish not found. It may have been deleted.',
  not_allowed: "Your role can't do that.",
  wrong_status: 'Someone already updated this order. The board now shows its latest state.',
  tab_not_open: 'This table is already closed.',
  tab_has_active_orders: 'Serve or reject every order before closing the table.',
  invalid_eta: 'Wait time must be 1–180 whole minutes',
  invalid_reason: 'Enter a reason of up to 140 characters',
  invalid_availability: 'Choose sold out or back in stock',
}

/** A staff RPC error → a message for the screen. Null for anything unexpected (log it with fail()). */
export function staffOrderError(error: { code?: string; message: string }): string | null {
  return Object.hasOwn(STAFF_ERRORS, error.message) ? STAFF_ERRORS[error.message] : null
}
```

- [ ] **Step 4: Add `loadTab` to `src/app/t/[qrCode]/load.ts`**

Add the import and the function (the file's existing `loadCustomerMenu` stays as it is):

```ts
import { parseTabSnapshot, type TabSnapshot } from '@/lib/orders/schemas'
```

```ts
/** The open tab of the table behind a QR code plus the server clock; null for an unknown or disabled code. */
export async function loadTab(qrCode: string): Promise<TabSnapshot | null> {
  const supabase = await createClient()
  const { data, error } = await supabase.rpc('get_tab_by_qr', { p_code: qrCode })
  if (error) throw error
  return parseTabSnapshot(data)
}
```

- [ ] **Step 5: Implement the server actions**

`src/app/t/[qrCode]/order-actions.ts`:

```ts
'use server'

import { createClient } from '@/lib/supabase/server'
import { createAdminClient } from '@/lib/supabase/admin'
import { fail, parseId } from '@/lib/actions'
import { customerMenuSchema } from '@/lib/menu/parse'
import { buildOrder } from '@/lib/orders/build'
import { placeOrderRpcFailure, type FetchTabResult, type PlaceOrderResult } from '@/lib/orders/errors'
import { placedOrderSchema } from '@/lib/orders/schemas'
import { loadTab } from './load'

/**
 * Places the cart as an order for the table behind qrCode. Every price comes from the menu read here,
 * never from the browser: place_order() is executable by the service role only, so this action is the
 * one place that decides what an order costs. The same requestId always returns the same order.
 */
export async function placeOrder(qrCode: string, requestId: string, lines: unknown): Promise<PlaceOrderResult> {
  if (typeof qrCode !== 'string') return { ok: false, error: 'inactive' }
  const id = parseId(requestId)
  if (!id) return { ok: false, error: 'invalid' }

  const supabase = await createClient()
  const { data, error } = await supabase.rpc('get_menu_by_qr', { p_code: qrCode })
  if (error) {
    fail('read menu for order', error)
    return { ok: false, error: 'failed' }
  }
  const parsed = customerMenuSchema.nullable().safeParse(data)
  if (!parsed.success) {
    fail('parse menu for order', { message: parsed.error.message })
    return { ok: false, error: 'failed' }
  }
  const menu = parsed.data
  if (!menu) return { ok: false, error: 'inactive' }
  if (menu.restaurant.orderingPaused) return { ok: false, error: 'paused' }

  const built = buildOrder(menu, lines)
  if (!built.ok) {
    return built.reason === 'lines'
      ? { ok: false, error: 'lines', problems: built.problems }
      : { ok: false, error: 'invalid' }
  }

  const { data: placed, error: placeError } = await createAdminClient().rpc('place_order', {
    p_code: qrCode,
    p_request_id: id,
    p_lines: built.lines.map((line) => line.payload),
  })
  if (placeError) {
    const failure = placeOrderRpcFailure(placeError, built.lines)
    if (failure) return { ok: false, ...failure }
    fail('place order', placeError)
    return { ok: false, error: 'failed' }
  }
  const result = placedOrderSchema.safeParse(placed)
  if (!result.success) {
    fail('read placed order', { message: result.error.message })
    return { ok: false, error: 'failed' }
  }
  return { ok: true, orderId: result.data.orderId }
}

/** The customer's tab, polled by My table. { ok: false } when the code stopped working or the read failed. */
export async function fetchTab(qrCode: string): Promise<FetchTabResult> {
  if (typeof qrCode !== 'string') return { ok: false }
  try {
    const snapshot = await loadTab(qrCode)
    return snapshot ? { ok: true, snapshot } : { ok: false }
  } catch (error) {
    fail('read tab', error instanceof Error ? error : { message: String(error) })
    return { ok: false }
  }
}
```

- [ ] **Step 6: Run the tests to verify they pass**

Run: `npx vitest run tests/unit/order-errors.test.ts tests/unit/place-order.test.ts`
Expected: PASS — 12 + 8 tests.

- [ ] **Step 7: Type-check and run every unit test**

Run: `npx tsc --noEmit && npm test`
Expected: no type errors; 301 passed (24 files).

- [ ] **Step 8: Commit**

```bash
git add src/lib/orders/errors.ts "src/app/t/[qrCode]/order-actions.ts" "src/app/t/[qrCode]/load.ts" tests/unit/order-errors.test.ts tests/unit/place-order.test.ts
git commit -m "feat: add placeOrder and fetchTab server actions" -m "Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
```

---

### Task 7: Customer checkout and the My table page

The cart's **Place order** goes live: on success the cart empties and the customer lands on My table, which polls the tab every 5 s and shows each round's progress, the countdown and the running bill. Failures keep the cart and explain each refused line in the customer's language.

**Files:**
- Modify: `src/lib/i18n.ts` (ordering + My table strings; `orderingOpensSoon` removed)
- Modify: `src/app/t/[qrCode]/use-cart.ts` (`clear()`)
- Create: `src/app/t/[qrCode]/use-place-order.ts`
- Modify: `src/app/t/[qrCode]/cart-panel.tsx`
- Modify: `src/app/t/[qrCode]/menu-view.tsx`
- Create: `src/app/t/[qrCode]/customer-header.tsx`
- Modify: `src/app/t/[qrCode]/page.tsx`
- Create: `src/app/t/[qrCode]/table/page.tsx`
- Create: `src/app/t/[qrCode]/table/tab-view.tsx`
- Create: `src/app/t/[qrCode]/error.tsx`
- Modify: `e2e/helpers.ts`
- Modify: `e2e/customer-menu.spec.ts` (Place order replaces "Ordering opens soon")
- Create: `e2e/checkout.spec.ts`

**Interfaces:**
- Consumes: `placeOrder`, `fetchTab` (Task 6); `loadCustomerMenu`, `loadTab` (Tasks 3, 6); `PlaceOrderError` (Task 6); `LineProblem`, `LineProblemReason` (Task 4); `pendingRequestKey`, `requestIdFor`, `newRequestId` (Task 4); `PROGRESS_STEPS`, `progressIndex`, `tabTotal`, `remainingMs`, `formatCountdown`, `applySnapshot`, `TabViewState` (Task 5); `useNow` (Task 5); `TabSnapshot`, `TabOrder` (Task 3); `readCartRaw`, `writeCartRaw` (`cart-store.ts`); `serializeCart`, `emptyCart`, `Cart`, `PricedLine` (`src/lib/menu/cart.ts`); `useModalDialog` (`use-modal-dialog.ts`).
- Produces:
  - `useCart(...)` also returns `clear(): void`.
  - `type OrderFailure = PlaceOrderError | 'network'`; `usePlaceOrder(qrCode: string, handlers: { onPlaced: () => void; onStale: () => void }): { placing: boolean; failure: OrderFailure | null; problems: LineProblem[]; submit: (cart: Cart) => Promise<void> }`.
  - `CustomerHeader({ menu, lang, link }: { menu: CustomerMenu; lang: Lang; link: { href: string; label: string } })`.
  - Route `/t/[qrCode]/table` (noindex) rendering `TabView({ qrCode, lang, initial }: { qrCode: string; lang: Lang; initial: TabSnapshot })`.
  - Customer accessible names: cart button `Place order` / `অর্ডার দিন`; round regions `Round N` / `রাউন্ড N`; step list `Order progress` with `aria-current="step"` on the current step (`Placed`, `Preparing`, `Ready`, `Served`); countdown text `Ready in about m:ss`; total `Total so far: ৳ X`; link `Order more`; header links `My table` and `Menu`.
  - e2e helpers: `addTableLinks(page, count): Promise<string[]>`, `setUpOrderingRestaurant(page, name, tableCount): Promise<string[]>` (menu: Mains → Chicken Biryani ৳ 250 (চিকেন বিরিয়ানি), Fish Curry ৳ 180 (মাছের ঝোল); Drinks → Mango Lassi ৳ 120), `orderDishes(page, href, dishes): Promise<void>` (ends on My table).

- [ ] **Step 1: Write the failing e2e spec**

Add to `e2e/helpers.ts` (after `addFirstTable`):

```ts
/** Adds `count` tables (T1…Tn) to a new restaurant and returns their customer page paths. */
export async function addTableLinks(page: Page, count: number): Promise<string[]> {
  await page.goto('/app/tables')
  await page.getByLabel('Number of tables to add').fill(String(count))
  await page.getByRole('button', { name: 'Add tables' }).click()
  const hrefs: string[] = []
  for (let n = 1; n <= count; n++) {
    const link = page.getByRole('link', { name: `Open T${n} customer page`, exact: true })
    await expect(link).toBeVisible()
    const href = await link.getAttribute('href')
    expect(href).toMatch(/^\/t\/[0-9a-f]{32}$/)
    hrefs.push(href!)
  }
  return hrefs
}

/**
 * Signs up a manager and sets up a small menu for ordering tests:
 * Mains → Chicken Biryani ৳ 250, Fish Curry ৳ 180; Drinks → Mango Lassi ৳ 120. Returns T1…Tn paths.
 */
export async function setUpOrderingRestaurant(page: Page, name: string, tableCount: number): Promise<string[]> {
  await signUpManager(page, name)
  const tables = await addTableLinks(page, tableCount)
  await addCategory(page, 'Mains', 'প্রধান খাবার')
  await addCategory(page, 'Drinks', 'পানীয়')
  await addDish(page, { category: 'Mains', nameEn: 'Chicken Biryani', nameBn: 'চিকেন বিরিয়ানি', price: '250' })
  await addDish(page, { category: 'Mains', nameEn: 'Fish Curry', nameBn: 'মাছের ঝোল', price: '180' })
  await addDish(page, { category: 'Drinks', nameEn: 'Mango Lassi', price: '120' })
  return tables
}

/** Adds one of each dish (no options) to the cart, places the order and waits for My table. */
export async function orderDishes(page: Page, href: string, dishes: string[]) {
  await page.goto(href)
  for (const dish of dishes) {
    await page.getByRole('button', { name: `Add ${dish}`, exact: true }).click()
    const sheet = page.getByRole('dialog', { name: dish })
    await sheet.getByRole('button', { name: /^Add to cart/ }).click()
    await expect(sheet).toHaveCount(0)
  }
  await page.getByRole('button', { name: /^View cart/ }).click()
  await page.getByRole('dialog', { name: 'Your cart' }).getByRole('button', { name: 'Place order', exact: true }).click()
  await expect(page).toHaveURL(new RegExp(`${href}/table$`))
}
```

In `e2e/customer-menu.spec.ts` replace:

```ts
  await expect(cart.getByRole('button', { name: 'Ordering opens soon' })).toBeDisabled()
```

with:

```ts
  await expect(cart.getByRole('button', { name: 'Place order', exact: true })).toBeEnabled()
```

`e2e/checkout.spec.ts`:

```ts
import { test, expect, type BrowserContext, type Page } from '@playwright/test'
import { orderDishes, setUpOrderingRestaurant } from './helpers'

// One restaurant for the whole file (fewer sign-ups); one table per test so each test has its own tab.
test.describe.configure({ mode: 'serial' })

let managerContext: BrowserContext
let manager: Page
let tables: string[]

test.beforeAll(async ({ browser }) => {
  test.setTimeout(180_000)
  managerContext = await browser.newContext()
  manager = await managerContext.newPage()
  tables = await setUpOrderingRestaurant(manager, 'Checkout Cafe', 3)
})

test.afterAll(async () => {
  await managerContext.close()
})

test('a customer places an order and follows it on My table', async ({ page }) => {
  await orderDishes(page, tables[0], ['Chicken Biryani', 'Mango Lassi'])

  await expect(page.getByRole('heading', { name: 'My table', exact: true })).toBeVisible()
  await expect(page.locator('meta[name="robots"]')).toHaveAttribute('content', 'noindex, nofollow')
  const round = page.getByRole('region', { name: 'Round 1', exact: true })
  await expect(round).toContainText('1 × Chicken Biryani')
  await expect(round).toContainText('1 × Mango Lassi')
  await expect(round.locator('[aria-current="step"]')).toHaveText('Placed')
  await expect(page.getByText('Total so far: ৳ 370')).toBeVisible()

  await page.getByRole('link', { name: 'Order more' }).click()
  await expect(page).toHaveURL(new RegExp(`${tables[0]}$`))
  // the cart was emptied when the order went through
  await expect(page.getByRole('article', { name: 'Mango Lassi', exact: true })).toBeVisible()
  await expect(page.getByRole('button', { name: /^View cart/ })).toHaveCount(0)
  await page.getByRole('link', { name: 'My table', exact: true }).click()
  await expect(page.getByRole('region', { name: 'Round 1', exact: true })).toBeVisible()
})

test('a dish sold out after it went into the cart is refused at checkout and the cart is kept', async ({ page }) => {
  await page.goto(tables[1])
  for (const dish of ['Mango Lassi', 'Fish Curry']) {
    await page.getByRole('button', { name: `Add ${dish}`, exact: true }).click()
    await page.getByRole('dialog', { name: dish }).getByRole('button', { name: /^Add to cart/ }).click()
  }

  await manager.goto('/app/menu')
  await manager.getByRole('button', { name: 'Mark Fish Curry unavailable', exact: true }).click()
  await expect(manager.getByRole('button', { name: 'Mark Fish Curry available', exact: true })).toBeVisible()

  await page.getByRole('button', { name: /^View cart/ }).click()
  const cart = page.getByRole('dialog', { name: 'Your cart' })
  await cart.getByRole('button', { name: 'Place order', exact: true }).click()
  await expect(cart.getByRole('alert')).toHaveText("Some items can't be ordered. Remove them and try again.")
  await expect(cart.getByRole('listitem', { name: 'Fish Curry', exact: true })).toContainText('Sold out — please remove it')
  await expect(cart.getByRole('listitem', { name: 'Mango Lassi', exact: true })).not.toContainText('Sold out')
  await expect(page).not.toHaveURL(/\/table$/)

  await cart.getByRole('button', { name: 'Remove Fish Curry', exact: true }).click()
  await cart.getByRole('button', { name: 'Place order', exact: true }).click()
  await expect(page).toHaveURL(/\/table$/)
  const round = page.getByRole('region', { name: 'Round 1', exact: true })
  await expect(round).toContainText('1 × Mango Lassi')
  await expect(round).not.toContainText('Fish Curry')

  await manager.getByRole('button', { name: 'Mark Fish Curry available', exact: true }).click()
  await expect(manager.getByRole('button', { name: 'Mark Fish Curry unavailable', exact: true })).toBeVisible()
})

test('retrying after a lost response places the order only once', async ({ page }) => {
  await page.goto(tables[2])
  await page.getByRole('button', { name: 'Add Mango Lassi', exact: true }).click()
  await page.getByRole('dialog', { name: 'Mango Lassi' }).getByRole('button', { name: /^Add to cart/ }).click()
  await page.getByRole('button', { name: /^View cart/ }).click()
  const cart = page.getByRole('dialog', { name: 'Your cart' })

  // The first Place order reaches the server, which places the order, but the phone never hears back.
  let dropped = false
  await page.route(`**${tables[2]}`, async (route) => {
    if (route.request().method() !== 'POST' || dropped) return route.continue()
    dropped = true
    await route.fetch()
    await route.abort('failed')
  })
  await cart.getByRole('button', { name: 'Place order', exact: true }).click()
  await expect(cart.getByRole('alert')).toHaveText("Couldn't reach the restaurant. Check your connection and try again.")
  expect(dropped).toBe(true)

  // Same cart, same request id: the server returns the order it already placed.
  await cart.getByRole('button', { name: 'Place order', exact: true }).click()
  await expect(page).toHaveURL(/\/table$/)
  await expect(page.getByRole('region', { name: /^Round \d+$/ })).toHaveCount(1)
  await expect(page.getByRole('region', { name: 'Round 1', exact: true })).toContainText('1 × Mango Lassi')
  await expect(page.getByText('Total so far: ৳ 120')).toBeVisible()
})
```

- [ ] **Step 2: Run it to verify it fails**

Run: `npm run test:e2e -- e2e/checkout.spec.ts --workers=1`
Expected: FAIL — the first test times out waiting for `getByRole('button', { name: 'Place order', exact: true })` (the cart still shows the disabled "Ordering opens soon").

- [ ] **Step 3: Add the customer strings**

`src/lib/i18n.ts` (full file):

```ts
export type Lang = 'en' | 'bn'

export const LANG_COOKIE = 'lang'

export function isLang(value: unknown): value is Lang {
  return value === 'en' || value === 'bn'
}

/**
 * The customer's language: the `lang` cookie if set, otherwise whichever of Bengali or English the
 * browser ranks higher in Accept-Language, otherwise English.
 */
export function pickLang(cookie: string | undefined, acceptLanguage: string | null | undefined): Lang {
  if (isLang(cookie)) return cookie
  const ranked = (acceptLanguage ?? '')
    .split(',')
    .map((part, index) => {
      const [tag = '', ...params] = part.trim().split(';')
      const q = params.map((p) => p.trim()).find((p) => p.startsWith('q='))
      const quality = q ? Number(q.slice(2)) : 1
      return { primary: tag.trim().toLowerCase().split('-')[0], quality: Number.isFinite(quality) ? quality : 0, index }
    })
    .filter((entry) => entry.quality > 0)
    .sort((a, b) => b.quality - a.quality || a.index - b.index)
  const preferred = ranked.find((entry) => entry.primary === 'bn' || entry.primary === 'en')
  return preferred?.primary === 'bn' ? 'bn' : 'en'
}

/** Bangla text when there is some, otherwise the English text. */
export function localized(lang: Lang, en: string, bn: string): string {
  return lang === 'bn' && bn.trim() !== '' ? bn : en
}

export type Dictionary = {
  languageLabel: string
  sections: string
  table: (label: string) => string
  logoAlt: (name: string) => string
  pausedBanner: string
  emptyMenu: string
  unavailableToday: string
  add: string
  addDish: (name: string) => string
  groupRule: (min: number, max: number) => string
  none: string
  chooseAtLeast: (group: string, min: number) => string
  chooseAtMost: (group: string, max: number) => string
  quantity: string
  decrease: string
  increase: string
  noteLabel: string
  notePlaceholder: string
  addToCart: (price: string) => string
  close: string
  added: string
  viewCart: (count: number, total: string) => string
  yourCart: string
  cartEmpty: string
  note: (text: string) => string
  decreaseItem: (name: string) => string
  increaseItem: (name: string) => string
  removeItem: (name: string) => string
  remove: string
  total: string
  cartChanged: string
  codeInactive: string
  askStaff: string
  restaurantUnavailable: (name: string) => string
  // Ordering
  placeOrder: string
  placingOrder: string
  orderingPaused: string
  lineGone: string
  lineSoldOut: string
  lineOptionsChanged: string
  lineTooMany: (max: number) => string
  linesRejected: string
  orderTooSoon: string
  orderRateLimited: string
  orderInactive: string
  orderFailed: string
  orderNetwork: string
  // My table
  myTable: string
  menuLink: string
  noOrdersYet: string
  round: (n: number) => string
  progress: string
  stepPlaced: string
  stepPreparing: string
  stepReady: string
  stepServed: string
  waitingForConfirm: string
  rejected: (reason: string) => string
  readyIn: (time: string) => string
  takingLonger: string
  totalSoFar: string
  orderMore: string
  billSettled: string
  refreshFailed: string
}

const en: Dictionary = {
  languageLabel: 'Language',
  sections: 'Menu sections',
  table: (label) => `Table ${label}`,
  logoAlt: (name) => `${name} logo`,
  pausedBanner: 'Ordering is paused right now. You can still browse the menu.',
  emptyMenu: 'The menu is being prepared. Please check back soon.',
  unavailableToday: 'Unavailable today',
  add: 'Add',
  addDish: (name) => `Add ${name}`,
  groupRule: (min, max) =>
    min === 0 ? `Optional · choose up to ${max}` : min === max ? `Required · choose ${min}` : `Required · choose ${min}–${max}`,
  none: 'None',
  chooseAtLeast: (group, min) => (min === 1 ? `Choose an option for ${group}` : `Choose at least ${min} for ${group}`),
  chooseAtMost: (group, max) => `Choose at most ${max} for ${group}`,
  quantity: 'Quantity',
  decrease: 'Decrease quantity',
  increase: 'Increase quantity',
  noteLabel: 'Note for the kitchen (optional)',
  notePlaceholder: 'e.g. no onions',
  addToCart: (price) => `Add to cart · ${price}`,
  close: 'Close',
  added: 'Added to cart',
  viewCart: (count, total) => `View cart · ${count} ${count === 1 ? 'item' : 'items'} · ${total}`,
  yourCart: 'Your cart',
  cartEmpty: 'Your cart is empty.',
  note: (text) => `Note: ${text}`,
  decreaseItem: (name) => `Decrease ${name}`,
  increaseItem: (name) => `Increase ${name}`,
  removeItem: (name) => `Remove ${name}`,
  remove: 'Remove',
  total: 'Total',
  cartChanged: 'Some items were removed from your cart because the menu changed.',
  codeInactive: 'This code is no longer active',
  askStaff: 'Please ask a staff member for help.',
  restaurantUnavailable: (name) => `${name} is temporarily unavailable`,
  placeOrder: 'Place order',
  placingOrder: 'Placing order…',
  orderingPaused: 'Ordering is paused',
  lineGone: 'No longer on the menu — please remove it',
  lineSoldOut: 'Sold out — please remove it',
  lineOptionsChanged: 'The options changed — remove it and add it again',
  lineTooMany: (max) => `Order at most ${max} at a time`,
  linesRejected: "Some items can't be ordered. Remove them and try again.",
  orderTooSoon: 'Please wait a few seconds before ordering again.',
  orderRateLimited: 'This table has placed many orders in a short time. Please ask a staff member.',
  orderInactive: "This table can't take orders right now. Please ask a staff member.",
  orderFailed: "Your order didn't go through. Please try again.",
  orderNetwork: "Couldn't reach the restaurant. Check your connection and try again.",
  myTable: 'My table',
  menuLink: 'Menu',
  noOrdersYet: 'No orders yet.',
  round: (n) => `Round ${n}`,
  progress: 'Order progress',
  stepPlaced: 'Placed',
  stepPreparing: 'Preparing',
  stepReady: 'Ready',
  stepServed: 'Served',
  waitingForConfirm: 'Waiting for staff to confirm',
  rejected: (reason) => `Not accepted: ${reason}`,
  readyIn: (time) => `Ready in about ${time}`,
  takingLonger: 'Taking a little longer…',
  totalSoFar: 'Total so far',
  orderMore: 'Order more',
  billSettled: 'Your bill is settled. Thank you!',
  refreshFailed: "Couldn't refresh. Trying again…",
}

const bn: Dictionary = {
  languageLabel: 'ভাষা',
  sections: 'মেনুর বিভাগ',
  table: (label) => `টেবিল ${label}`,
  logoAlt: (name) => `${name} লোগো`,
  pausedBanner: 'এই মুহূর্তে অর্ডার নেওয়া বন্ধ আছে। আপনি মেনু দেখতে পারেন।',
  emptyMenu: 'মেনু তৈরি হচ্ছে। একটু পরে আবার দেখুন।',
  unavailableToday: 'আজ পাওয়া যাচ্ছে না',
  add: 'যোগ করুন',
  addDish: (name) => `${name} যোগ করুন`,
  groupRule: (min, max) =>
    min === 0 ? `ঐচ্ছিক · সর্বোচ্চ ${max}টি` : min === max ? `আবশ্যক · ${min}টি বেছে নিন` : `আবশ্যক · ${min}–${max}টি বেছে নিন`,
  none: 'লাগবে না',
  chooseAtLeast: (group, min) => (min === 1 ? `${group}: একটি বেছে নিন` : `${group}: অন্তত ${min}টি বেছে নিন`),
  chooseAtMost: (group, max) => `${group}: সর্বোচ্চ ${max}টি বেছে নিন`,
  quantity: 'পরিমাণ',
  decrease: 'পরিমাণ কমান',
  increase: 'পরিমাণ বাড়ান',
  noteLabel: 'রান্নাঘরের জন্য নোট (ঐচ্ছিক)',
  notePlaceholder: 'যেমন: পেঁয়াজ ছাড়া',
  addToCart: (price) => `কার্টে যোগ করুন · ${price}`,
  close: 'বন্ধ করুন',
  added: 'কার্টে যোগ হয়েছে',
  viewCart: (count, total) => `কার্ট দেখুন · ${count}টি আইটেম · ${total}`,
  yourCart: 'আপনার কার্ট',
  cartEmpty: 'আপনার কার্ট খালি।',
  note: (text) => `নোট: ${text}`,
  decreaseItem: (name) => `${name} একটি কমান`,
  increaseItem: (name) => `${name} একটি বাড়ান`,
  removeItem: (name) => `${name} বাদ দিন`,
  remove: 'বাদ দিন',
  total: 'মোট',
  cartChanged: 'মেনু বদলে যাওয়ায় কিছু আইটেম আপনার কার্ট থেকে সরিয়ে দেওয়া হয়েছে।',
  codeInactive: 'এই কোডটি আর চালু নেই',
  askStaff: 'সাহায্যের জন্য একজন কর্মীকে বলুন।',
  restaurantUnavailable: (name) => `${name} সাময়িকভাবে বন্ধ আছে`,
  placeOrder: 'অর্ডার দিন',
  placingOrder: 'অর্ডার পাঠানো হচ্ছে…',
  orderingPaused: 'অর্ডার নেওয়া বন্ধ আছে',
  lineGone: 'এটি আর মেনুতে নেই — দয়া করে বাদ দিন',
  lineSoldOut: 'শেষ হয়ে গেছে — দয়া করে বাদ দিন',
  lineOptionsChanged: 'অপশন বদলে গেছে — বাদ দিয়ে আবার যোগ করুন',
  lineTooMany: (max) => `একবারে সর্বোচ্চ ${max}টি অর্ডার করা যায়`,
  linesRejected: 'কিছু আইটেম অর্ডার করা যাচ্ছে না। সেগুলো বাদ দিয়ে আবার চেষ্টা করুন।',
  orderTooSoon: 'আবার অর্ডার করার আগে কয়েক সেকেন্ড অপেক্ষা করুন।',
  orderRateLimited: 'এই টেবিল থেকে অল্প সময়ে অনেক অর্ডার এসেছে। একজন কর্মীকে বলুন।',
  orderInactive: 'এই টেবিল থেকে এখন অর্ডার নেওয়া যাচ্ছে না। একজন কর্মীকে বলুন।',
  orderFailed: 'আপনার অর্ডার যায়নি। আবার চেষ্টা করুন।',
  orderNetwork: 'রেস্টুরেন্টের সাথে যোগাযোগ করা যায়নি। ইন্টারনেট সংযোগ দেখে আবার চেষ্টা করুন।',
  myTable: 'আমার টেবিল',
  menuLink: 'মেনু',
  noOrdersYet: 'এখনো কোনো অর্ডার নেই।',
  round: (n) => `রাউন্ড ${n}`,
  progress: 'অর্ডারের অগ্রগতি',
  stepPlaced: 'অর্ডার হয়েছে',
  stepPreparing: 'তৈরি হচ্ছে',
  stepReady: 'তৈরি',
  stepServed: 'পরিবেশন করা হয়েছে',
  waitingForConfirm: 'কর্মীর নিশ্চিত করার অপেক্ষায়',
  rejected: (reason) => `গ্রহণ করা হয়নি: ${reason}`,
  readyIn: (time) => `আনুমানিক ${time} বাকি`,
  takingLonger: 'আরেকটু সময় লাগছে…',
  totalSoFar: 'এ পর্যন্ত মোট',
  orderMore: 'আরও অর্ডার করুন',
  billSettled: 'আপনার বিল পরিশোধ হয়েছে। ধন্যবাদ!',
  refreshFailed: 'হালনাগাদ করা যায়নি। আবার চেষ্টা হচ্ছে…',
}

export const dictionaries: Record<Lang, Dictionary> = { en, bn }
```

- [ ] **Step 4: Let the cart be cleared and orders be submitted**

`src/app/t/[qrCode]/use-cart.ts` (full file):

```ts
import { useMemo, useSyncExternalStore } from 'react'
import {
  addLine,
  cartStorageKey,
  emptyCart,
  parseCart,
  reconcileCart,
  removeLine,
  serializeCart,
  setLineQty,
  type Cart,
  type CartLine,
} from '@/lib/menu/cart'
import type { CustomerMenu } from '@/lib/menu/types'
import { readCartRaw, subscribeCart, writeCartRaw } from './cart-store'

/** The table's cart, always re-priced from the current menu. The server render sees an empty cart. */
export function useCart(qrCode: string, menu: CustomerMenu) {
  const key = cartStorageKey(qrCode)
  const raw = useSyncExternalStore(subscribeCart, () => readCartRaw(key), () => null)
  const reconciled = useMemo(() => reconcileCart(parseCart(raw), menu), [raw, menu])

  // Changes start from the reconciled cart, so lines the menu dropped are cleaned up on the next write.
  const save = (update: (cart: Cart) => Cart) => writeCartRaw(key, serializeCart(update(reconciled.cart)))

  return {
    ...reconciled,
    add: (line: CartLine) => save((cart) => addLine(cart, line)),
    setQty: (lineKey: string, qty: number) => save((cart) => setLineQty(cart, lineKey, qty)),
    remove: (lineKey: string) => save((cart) => removeLine(cart, lineKey)),
    clear: () => writeCartRaw(key, serializeCart(emptyCart())),
  }
}
```

`src/app/t/[qrCode]/use-place-order.ts`:

```ts
import { useState } from 'react'
import { serializeCart, type Cart } from '@/lib/menu/cart'
import type { LineProblem } from '@/lib/orders/build'
import type { PlaceOrderError } from '@/lib/orders/errors'
import { newRequestId, pendingRequestKey, requestIdFor } from '@/lib/orders/request'
import { readCartRaw, writeCartRaw } from './cart-store'
import { placeOrder } from './order-actions'

export type OrderFailure = PlaceOrderError | 'network'

type State = { placing: boolean; failure: OrderFailure | null; problems: LineProblem[] }

type Handlers = {
  /** The order went through (or had already gone through): empty the cart and show My table. */
  onPlaced: () => void
  /** The page is out of date (ordering paused or the code stopped working): re-render it. */
  onStale: () => void
}

/**
 * Submits the cart. The request id is stored with the exact cart it was made for, so pressing Place order
 * again after a lost response (same cart) returns the order that already went through.
 */
export function usePlaceOrder(qrCode: string, { onPlaced, onStale }: Handlers) {
  const [state, setState] = useState<State>({ placing: false, failure: null, problems: [] })

  async function submit(cart: Cart) {
    if (state.placing) return
    const key = pendingRequestKey(qrCode)
    const pending = requestIdFor(readCartRaw(key), serializeCart(cart), newRequestId)
    writeCartRaw(key, JSON.stringify(pending))
    setState({ placing: true, failure: null, problems: [] })

    let result: Awaited<ReturnType<typeof placeOrder>>
    try {
      result = await placeOrder(qrCode, pending.requestId, cart.lines)
    } catch {
      setState({ placing: false, failure: 'network', problems: [] })
      return
    }
    if (result.ok) {
      writeCartRaw(key, '')
      onPlaced() // stays "placing" while the page changes
      return
    }
    setState({ placing: false, failure: result.error, problems: result.problems ?? [] })
    if (result.error === 'paused' || result.error === 'inactive') onStale()
  }

  return { ...state, submit }
}
```

- [ ] **Step 5: Turn on Place order in the cart**

`src/app/t/[qrCode]/cart-panel.tsx` (full file):

```tsx
'use client'

import { useRef } from 'react'
import { useModalDialog } from './use-modal-dialog'
import type { OrderFailure } from './use-place-order'
import { dictionaries, localized, type Dictionary, type Lang } from '@/lib/i18n'
import { formatTaka } from '@/lib/money'
import { MAX_QTY } from '@/lib/menu/pricing'
import type { PricedLine } from '@/lib/menu/cart'
import type { LineProblem, LineProblemReason } from '@/lib/orders/build'

type Props = {
  lang: Lang
  opener: HTMLElement | null
  lines: PricedLine[]
  total: number
  canOrder: boolean
  placing: boolean
  failure: OrderFailure | null
  problems: LineProblem[]
  onQty: (key: string, qty: number) => void
  onRemove: (key: string) => void
  onPlaceOrder: () => void
  onClose: () => void
}

function problemText(t: Dictionary, reason: LineProblemReason): string {
  switch (reason) {
    case 'gone':
      return t.lineGone
    case 'unavailable':
      return t.lineSoldOut
    case 'options':
      return t.lineOptionsChanged
    case 'quantity':
      return t.lineTooMany(MAX_QTY)
  }
}

function failureText(t: Dictionary, failure: OrderFailure): string {
  switch (failure) {
    case 'lines':
      return t.linesRejected
    case 'paused':
      return t.pausedBanner
    case 'inactive':
      return t.orderInactive
    case 'too_soon':
      return t.orderTooSoon
    case 'rate_limited':
      return t.orderRateLimited
    case 'network':
      return t.orderNetwork
    case 'invalid':
    case 'failed':
      return t.orderFailed
  }
}

export function CartPanel(props: Props) {
  const { lang, opener, lines, total, canOrder, placing, failure, problems, onQty, onRemove, onPlaceOrder, onClose } = props
  const t = dictionaries[lang]
  const modal = useModalDialog(onClose, opener)
  const closeRef = useRef<HTMLButtonElement>(null)
  const empty = lines.length === 0

  return (
    <dialog
      {...modal}
      aria-labelledby="cart-title"
      className="fixed inset-0 z-30 m-0 h-full max-h-none w-full max-w-none hidden items-end justify-center bg-black/40 p-0 backdrop:bg-transparent open:flex sm:items-center"
    >
      <div className="max-h-[90dvh] w-full max-w-lg overflow-y-auto rounded-t-2xl bg-background p-4 text-foreground sm:rounded-2xl">
        <div className="flex items-start gap-3">
          <h2 id="cart-title" className="flex-1 text-xl font-semibold">{t.yourCart}</h2>
          <button ref={closeRef} type="button" onClick={onClose} aria-label={t.close} className="px-2 text-2xl leading-none">
            ×
          </button>
        </div>

        {empty ? (
          <p className="mt-4 text-neutral-600">{t.cartEmpty}</p>
        ) : (
          <ul className="mt-4 divide-y">
            {lines.map((line) => {
              const name = localized(lang, line.item.nameEn, line.item.nameBn)
              const options = line.options.map((option) => localized(lang, option.nameEn, option.nameBn)).join(', ')
              const problem = problems.find((p) => p.key === line.key)
              return (
                <li key={line.key} aria-label={name} className="py-3">
                  <div className="flex gap-3">
                    <div className="min-w-0 flex-1">
                      <p className="font-medium">{name}</p>
                      {options && <p className="text-sm text-neutral-600">{options}</p>}
                      {line.note && <p className="text-sm text-neutral-600">{t.note(line.note)}</p>}
                    </div>
                    <p className="whitespace-nowrap font-medium">{formatTaka(line.lineTotal)}</p>
                  </div>
                  <div className="mt-2 flex items-center gap-2">
                    <button
                      type="button"
                      aria-label={t.decreaseItem(name)}
                      onClick={() => onQty(line.key, line.qty - 1)}
                      className="btn-secondary"
                    >
                      −
                    </button>
                    <span className="w-6 text-center">{line.qty}</span>
                    <button
                      type="button"
                      aria-label={t.increaseItem(name)}
                      disabled={line.qty >= MAX_QTY}
                      onClick={() => onQty(line.key, line.qty + 1)}
                      className="btn-secondary"
                    >
                      +
                    </button>
                    <button
                      type="button"
                      aria-label={t.removeItem(name)}
                      onClick={() => onRemove(line.key)}
                      className="ml-auto text-sm underline"
                    >
                      {t.remove}
                    </button>
                  </div>
                  {problem && <p className="mt-2 text-sm font-medium text-red-700">{problemText(t, problem.reason)}</p>}
                </li>
              )
            })}
          </ul>
        )}

        <div className="mt-4 flex items-center justify-between border-t pt-3 font-semibold">
          <span>{t.total}</span>
          <span className="whitespace-nowrap">{formatTaka(total)}</span>
        </div>
        {failure && (
          <p role="alert" className="mt-3 text-sm text-red-700">
            {failureText(t, failure)}
          </p>
        )}
        <button
          type="button"
          onClick={onPlaceOrder}
          disabled={!canOrder || placing || empty}
          className="btn mt-4 w-full justify-center"
        >
          {!canOrder ? t.orderingPaused : placing ? t.placingOrder : t.placeOrder}
        </button>
      </div>
    </dialog>
  )
}
```

(`closeRef` gets its focus-fallback effect in Task 11.)

`src/app/t/[qrCode]/menu-view.tsx` (full file):

```tsx
'use client'

import Image from 'next/image'
import { useRouter } from 'next/navigation'
import { useState } from 'react'
import { dictionaries, localized, type Lang } from '@/lib/i18n'
import { formatTaka } from '@/lib/money'
import { publicImageUrl } from '@/lib/images'
import { isOrderable } from '@/lib/menu/pricing'
import type { CustomerMenu, MenuItem } from '@/lib/menu/types'
import { CartPanel } from './cart-panel'
import { DishSheet } from './dish-sheet'
import { useCart } from './use-cart'
import { usePlaceOrder } from './use-place-order'

export type MenuViewProps = { menu: CustomerMenu; lang: Lang; qrCode: string }

export function MenuView({ menu, lang, qrCode }: MenuViewProps) {
  const t = dictionaries[lang]
  const router = useRouter()
  const cart = useCart(qrCode, menu)
  const [openItemId, setOpenItemId] = useState<string | null>(null)
  const [cartOpen, setCartOpen] = useState(false)
  // iOS Safari does not focus buttons on tap, so remember what opened each dialog explicitly.
  const [opener, setOpener] = useState<HTMLElement | null>(null)
  const [added, setAdded] = useState(false)
  const order = usePlaceOrder(qrCode, {
    onPlaced: () => {
      cart.clear()
      router.push(`/t/${qrCode}/table`)
    },
    onStale: () => router.refresh(),
  })

  const canOrder = !menu.restaurant.orderingPaused
  const categories = menu.categories.filter((category) => category.items.length > 0)
  const openItem = categories.flatMap((category) => category.items).find((item) => item.id === openItemId)

  return (
    <>
      {cart.dropped > 0 && (
        <p role="status" className="mx-4 mt-3 rounded-md bg-amber-50 p-3 text-sm text-amber-900">
          {t.cartChanged}
        </p>
      )}

      {categories.length === 0 ? (
        <p className="p-4 text-neutral-600">{t.emptyMenu}</p>
      ) : (
        <>
          <nav aria-label={t.sections} className="sticky top-0 z-10 flex gap-2 overflow-x-auto border-b bg-background px-4 py-2">
            {categories.map((category) => (
              <a key={category.id} href={`#category-${category.id}`} className="shrink-0 rounded-full border px-3 py-1 text-sm">
                {localized(lang, category.nameEn, category.nameBn)}
              </a>
            ))}
          </nav>
          {categories.map((category) => (
            <section
              key={category.id}
              id={`category-${category.id}`}
              aria-labelledby={`category-heading-${category.id}`}
              className="scroll-mt-14 px-4 pt-6"
            >
              <h2 id={`category-heading-${category.id}`} className="mb-3 text-lg font-semibold">
                {localized(lang, category.nameEn, category.nameBn)}
              </h2>
              <ul className="space-y-3">
                {category.items.map((item) => (
                  <li key={item.id}>
                    <DishCard item={item} lang={lang} canOrder={canOrder} onOpen={(trigger) => {
                        setOpener(trigger)
                        setOpenItemId(item.id)
                      }} />
                  </li>
                ))}
              </ul>
            </section>
          ))}
        </>
      )}

      {cart.count > 0 && (
        <div className="fixed inset-x-0 bottom-0 z-20 border-t bg-background p-3">
          <div className="mx-auto flex max-w-2xl items-center gap-3">
            {added && <p role="status" className="text-sm text-green-700">{t.added}</p>}
            <button
              type="button"
              className="btn ml-auto"
              onClick={(event) => {
                setOpener(event.currentTarget)
                setCartOpen(true)
                setAdded(false)
              }}
            >
              {t.viewCart(cart.count, formatTaka(cart.total))}
            </button>
          </div>
        </div>
      )}

      {openItem && canOrder && isOrderable(openItem) && (
        <DishSheet
          key={openItem.id}
          item={openItem}
          lang={lang}
          opener={opener}
          onClose={() => setOpenItemId(null)}
          onAdd={(line) => {
            cart.add(line)
            setOpenItemId(null)
            setAdded(true)
          }}
        />
      )}

      {cartOpen && (
        <CartPanel
          lang={lang}
          opener={opener}
          lines={cart.lines}
          total={cart.total}
          canOrder={canOrder}
          placing={order.placing}
          failure={order.failure}
          problems={order.problems}
          onQty={cart.setQty}
          onRemove={cart.remove}
          onPlaceOrder={() => void order.submit(cart.cart)}
          onClose={() => setCartOpen(false)}
        />
      )}
    </>
  )
}

type DishCardProps = { item: MenuItem; lang: Lang; canOrder: boolean; onOpen: (trigger: HTMLElement) => void }

function DishCard({ item, lang, canOrder, onOpen }: DishCardProps) {
  const t = dictionaries[lang]
  const name = localized(lang, item.nameEn, item.nameBn)
  const description = localized(lang, item.descriptionEn, item.descriptionBn)
  const orderable = isOrderable(item)
  const headingId = `dish-${item.id}`
  return (
    <article aria-labelledby={headingId} className={`flex gap-3 rounded-lg border p-3 ${orderable ? '' : 'opacity-50'}`}>
      {item.photoPath && (
        <Image
          src={publicImageUrl(item.photoPath)}
          alt=""
          width={96}
          height={96}
          className="h-24 w-24 shrink-0 rounded-md object-cover"
        />
      )}
      <div className="min-w-0 flex-1">
        <h3 id={headingId} className="font-medium">{name}</h3>
        {description && <p className="mt-1 line-clamp-2 text-sm text-neutral-600">{description}</p>}
        <div className="mt-2 flex items-center gap-3">
          <p className="whitespace-nowrap font-medium">{formatTaka(item.price)}</p>
          {orderable ? (
            <button
              type="button"
              disabled={!canOrder}
              onClick={(event) => onOpen(event.currentTarget)}
              aria-label={t.addDish(name)}
              className="btn-secondary ml-auto"
            >
              {t.add}
            </button>
          ) : (
            <p className="ml-auto text-sm font-medium">{t.unavailableToday}</p>
          )}
        </div>
      </div>
    </article>
  )
}
```

- [ ] **Step 6: Share the header and add the My table page**

`src/app/t/[qrCode]/customer-header.tsx`:

```tsx
import Image from 'next/image'
import Link from 'next/link'
import { dictionaries, type Lang } from '@/lib/i18n'
import { publicImageUrl } from '@/lib/images'
import type { CustomerMenu } from '@/lib/menu/types'
import { LanguageToggle } from './language-toggle'

type Props = { menu: CustomerMenu; lang: Lang; link: { href: string; label: string } }

/** Restaurant name, logo and table, a link to the other customer page, and the EN/বাংলা toggle. */
export function CustomerHeader({ menu, lang, link }: Props) {
  const t = dictionaries[lang]
  const { restaurant, table } = menu
  return (
    <header className="flex items-center gap-3 p-4">
      {restaurant.logoPath && (
        <Image
          src={publicImageUrl(restaurant.logoPath)}
          alt={t.logoAlt(restaurant.name)}
          width={48}
          height={48}
          className="h-12 w-12 shrink-0 rounded-md object-cover"
        />
      )}
      <div className="min-w-0">
        <h1 className="truncate text-2xl font-semibold">{restaurant.name}</h1>
        <p className="text-neutral-600">{t.table(table.label)}</p>
        <Link href={link.href} className="text-sm underline">
          {link.label}
        </Link>
      </div>
      <LanguageToggle lang={lang} label={t.languageLabel} />
    </header>
  )
}
```

`src/app/t/[qrCode]/page.tsx` (full file):

```tsx
import type { Metadata } from 'next'
import { Notice } from '@/components/notice'
import { dictionaries } from '@/lib/i18n'
import { getLang } from '@/lib/i18n-server'
import { CustomerHeader } from './customer-header'
import { MenuView } from './menu-view'
import { loadCustomerMenu } from './load'

// Table pages are reached by scanning a QR code; they must never show up in search results.
export const metadata: Metadata = {
  title: 'Menu',
  robots: { index: false, follow: false },
}

export default async function CustomerTablePage({ params }: { params: Promise<{ qrCode: string }> }) {
  const { qrCode } = await params
  const lang = await getLang()
  const t = dictionaries[lang]
  const loaded = await loadCustomerMenu(qrCode, lang)
  if (loaded.kind === 'notice') return <Notice title={loaded.title} body={loaded.body} lang={lang} />

  const { menu } = loaded
  return (
    <main lang={lang} className="mx-auto max-w-2xl pb-28">
      <CustomerHeader menu={menu} lang={lang} link={{ href: `/t/${qrCode}/table`, label: t.myTable }} />
      {menu.restaurant.orderingPaused && (
        <p role="status" className="mx-4 rounded-md bg-amber-50 p-3 text-sm text-amber-900">
          {t.pausedBanner}
        </p>
      )}
      <MenuView menu={menu} lang={lang} qrCode={qrCode} />
    </main>
  )
}
```

`src/app/t/[qrCode]/table/page.tsx`:

```tsx
import type { Metadata } from 'next'
import { Notice } from '@/components/notice'
import { dictionaries } from '@/lib/i18n'
import { getLang } from '@/lib/i18n-server'
import { CustomerHeader } from '../customer-header'
import { loadCustomerMenu, loadTab } from '../load'
import { TabView } from './tab-view'

export const metadata: Metadata = {
  title: 'My table',
  robots: { index: false, follow: false },
}

export default async function MyTablePage({ params }: { params: Promise<{ qrCode: string }> }) {
  const { qrCode } = await params
  const lang = await getLang()
  const t = dictionaries[lang]
  const loaded = await loadCustomerMenu(qrCode, lang)
  if (loaded.kind === 'notice') return <Notice title={loaded.title} body={loaded.body} lang={lang} />

  const snapshot = await loadTab(qrCode)
  if (!snapshot) return <Notice title={t.codeInactive} body={t.askStaff} lang={lang} />

  return (
    <main lang={lang} className="mx-auto max-w-2xl pb-10">
      <CustomerHeader menu={loaded.menu} lang={lang} link={{ href: `/t/${qrCode}`, label: t.menuLink }} />
      <TabView qrCode={qrCode} lang={lang} initial={snapshot} />
    </main>
  )
}
```

`src/app/t/[qrCode]/table/tab-view.tsx`:

```tsx
'use client'

import Link from 'next/link'
import { useEffect, useState } from 'react'
import { dictionaries, localized, type Lang } from '@/lib/i18n'
import { formatTaka } from '@/lib/money'
import type { TabOrder, TabSnapshot } from '@/lib/orders/schemas'
import {
  PROGRESS_STEPS,
  applySnapshot,
  formatCountdown,
  progressIndex,
  remainingMs,
  tabTotal,
  type TabViewState,
} from '@/lib/orders/status'
import { useNow } from '@/lib/use-now'
import { fetchTab } from '../order-actions'

const POLL_MS = 5000

type Props = { qrCode: string; lang: Lang; initial: TabSnapshot }

/** Every round of this table's tab, refreshed every 5 s while the page is visible. */
export function TabView({ qrCode, lang, initial }: Props) {
  const t = dictionaries[lang]
  const [view, setView] = useState<TabViewState>({ snapshot: initial, offsetMs: 0, settled: false })
  const [failed, setFailed] = useState(false)
  const now = useNow(1000)

  useEffect(() => {
    let cancelled = false
    async function poll() {
      if (document.visibilityState === 'hidden') return
      try {
        const result = await fetchTab(qrCode)
        if (cancelled) return
        if (result.ok) {
          const receivedAt = Date.now()
          setView((prev) => applySnapshot(prev, result.snapshot, receivedAt))
        }
        setFailed(!result.ok)
      } catch {
        if (!cancelled) setFailed(true)
      }
    }
    void poll() // right away: also measures the server clock for the countdown
    const timer = setInterval(poll, POLL_MS)
    const onVisible = () => {
      if (document.visibilityState === 'visible') void poll()
    }
    document.addEventListener('visibilitychange', onVisible)
    return () => {
      cancelled = true
      clearInterval(timer)
      document.removeEventListener('visibilitychange', onVisible)
    }
  }, [qrCode])

  const tab = view.snapshot.tab
  const serverNow = now === null ? null : now + view.offsetMs

  return (
    <section aria-labelledby="my-table-heading" className="space-y-4 px-4">
      <h2 id="my-table-heading" className="text-xl font-semibold">{t.myTable}</h2>
      {failed && <p className="text-sm text-amber-800">{t.refreshFailed}</p>}
      {!tab || tab.orders.length === 0 ? (
        <p className="text-neutral-600">{view.settled ? t.billSettled : t.noOrdersYet}</p>
      ) : (
        <>
          {tab.orders.map((order) => (
            <Round key={order.id} order={order} lang={lang} serverNow={serverNow} />
          ))}
          <p className="border-t pt-3 text-lg font-semibold">
            {t.totalSoFar}: {formatTaka(tabTotal(tab.orders))}
          </p>
        </>
      )}
      <Link href={`/t/${qrCode}`} className="btn">
        {t.orderMore}
      </Link>
    </section>
  )
}

function Round({ order, lang, serverNow }: { order: TabOrder; lang: Lang; serverNow: number | null }) {
  const t = dictionaries[lang]
  const headingId = `round-${order.id}`
  const step = progressIndex(order.status)
  const stepLabels = [t.stepPlaced, t.stepPreparing, t.stepReady, t.stepServed]
  const left =
    order.status === 'accepted' && order.acceptedAt && order.etaMinutes !== null && serverNow !== null
      ? remainingMs(order.acceptedAt, order.etaMinutes, serverNow)
      : null

  return (
    <section aria-labelledby={headingId} className="space-y-2 rounded-lg border p-3">
      <div className="flex items-baseline gap-2">
        <h3 id={headingId} className="font-semibold">{t.round(order.roundNo)}</h3>
        <span className={`ml-auto ${order.status === 'rejected' ? 'text-neutral-500 line-through' : ''}`}>
          {formatTaka(order.total)}
        </span>
      </div>
      {order.status === 'pending_confirm' && <p className="text-amber-800">{t.waitingForConfirm}</p>}
      {order.status === 'rejected' && <p className="text-red-700">{t.rejected(order.rejectReason ?? '')}</p>}
      {step >= 0 && (
        <ol aria-label={t.progress} className="flex flex-wrap gap-x-3 gap-y-1 text-sm">
          {PROGRESS_STEPS.map((name, index) => (
            <li
              key={name}
              aria-current={index === step ? 'step' : undefined}
              className={index <= step ? 'font-semibold text-green-700' : 'text-neutral-500'}
            >
              {stepLabels[index]}
            </li>
          ))}
        </ol>
      )}
      {left !== null && <p className="font-medium">{left > 0 ? t.readyIn(formatCountdown(left)) : t.takingLonger}</p>}
      <ul className="space-y-1 text-sm">
        {order.items.map((item, index) => (
          <li key={index}>
            {item.qty} × {localized(lang, item.nameEn, item.nameBn)}
            {item.options.length > 0 && (
              <span className="text-neutral-600">
                {' '}
                ({item.options.map((option) => localized(lang, option.nameEn, option.nameBn)).join(', ')})
              </span>
            )}
            {item.note && <span className="block text-neutral-600">{t.note(item.note)}</span>}
          </li>
        ))}
      </ul>
    </section>
  )
}
```

`src/app/t/[qrCode]/error.tsx` (no `getLang()` in a client error boundary, so it speaks both languages):

```tsx
'use client'

export default function CustomerError({ retry }: { error: unknown; retry: () => void }) {
  return (
    <main role="alert" className="mx-auto max-w-md space-y-3 p-6 text-center">
      <h1 className="text-xl font-semibold">
        <span lang="en">Something went wrong</span>
        <span className="block" lang="bn">কিছু একটা সমস্যা হয়েছে</span>
      </h1>
      <p className="text-neutral-600">
        <span lang="en">Please try again.</span> <span lang="bn">আবার চেষ্টা করুন।</span>
      </p>
      <button type="button" onClick={() => retry()} className="btn">
        <span lang="en">Try again</span>&nbsp;·&nbsp;<span lang="bn">আবার চেষ্টা করুন</span>
      </button>
    </main>
  )
}
```

- [ ] **Step 7: Run the customer e2e specs to verify they pass**

Run: `npm run test:e2e -- e2e/checkout.spec.ts e2e/customer-menu.spec.ts e2e/tables.spec.ts --workers=1`
Expected: PASS — 15 passed (checkout 3, customer-menu 6, tables 6).

- [ ] **Step 8: Unit tests, types and lint**

Run: `npm test && npx tsc --noEmit && npm run lint`
Expected: 301 unit tests pass (`tests/unit/i18n.test.ts` checks every new key has a different Bangla string); no type or lint errors.

- [ ] **Step 9: Commit**

```bash
git add src/lib/i18n.ts "src/app/t/[qrCode]" e2e/helpers.ts e2e/customer-menu.spec.ts e2e/checkout.spec.ts
git commit -m "feat: place orders from the cart and follow them on My table" -m "Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
```

---

### Task 8: Kitchen board with Realtime — accept with ETA, reject, ready, served

**Files:**
- Create: `src/lib/supabase/browser.ts`
- Create: `src/lib/orders/load.ts`
- Create: `src/app/app/live-updates.tsx`
- Create: `src/app/app/orders/actions.ts`
- Create: `src/app/app/orders/order-lines.tsx`
- Create: `src/app/app/orders/order-action-button.tsx`
- Create: `src/app/app/orders/reject-order-form.tsx`
- Create: `src/app/app/kitchen/page.tsx`
- Create: `src/app/app/kitchen/kitchen-board.tsx`
- Create: `src/app/app/kitchen/use-order-chime.ts`
- Modify: `src/app/app/layout.tsx` (Kitchen nav link)
- Modify: `src/app/app/page.tsx` (kitchen home links to the board)
- Modify: `e2e/helpers.ts` (shared `createStaff`, `logIn`; `openStaffSession`, `openLiveScreen`)
- Modify: `e2e/staff.spec.ts` (uses the shared helpers)
- Create: `e2e/kitchen.spec.ts`

**Interfaces:**
- Consumes: `get_open_tabs`, `accept_order`, `reject_order`, `mark_order_ready`, `mark_order_served`, `confirm_order`, `close_session` (Task 2); `parseOpenTabs`, `OpenTab`, `OrderLine`, `etaSchema`, `rejectReasonSchema`, `MAX_REASON` (Task 3); `staffOrderError` (Task 6); `kitchenColumns`, `KitchenColumns`, `Ticket`, `clampEta`, `ETA_STEP`, `MIN_ETA`, `MAX_ETA`, `elapsedMinutes`, `remainingMs`, `newArrivals` (Task 5); `useNow` (Task 5); `requireStaff`, `createClient`, `fail`, `parseId`, `firstIssue`, `formValues`, `formKey`, `FormState`, `Field`, `FormMessage`.
- Produces:
  - `createBrowserSupabase()` — `createBrowserClient<Database>` with the publishable key.
  - `loadOpenTabs(supabase: Awaited<ReturnType<typeof createClient>>, restaurantId: string): Promise<OpenTab[]>`.
  - `LiveUpdates({ restaurantId, tables }: { restaurantId: string; tables: LiveTable[] })` with `type LiveTable = 'orders' | 'table_sessions'`; renders `role="status"` named "Live updates" with text `Connecting…` / `Live` / `Reconnecting…`.
  - Server actions in `src/app/app/orders/actions.ts`, all `Promise<FormState>`: `acceptOrder(orderId, prev, form)` (field `eta`), `rejectOrder(orderId, prev, form)` (field `reason`), `markOrderReady(orderId, prev, form)`, `markOrderServed(orderId, prev, form)`, `confirmOrder(orderId, prev, form)`, `closeTab(sessionId, prev, form)`. Each revalidates `/app/kitchen` and `/app/live`.
  - Components: `OrderLines({ items }: { items: OrderLine[] })`, `OrderActionButton({ action, label, className? }: { action: (state: FormState, form: FormData) => Promise<FormState>; label: string; className?: string })`, `RejectOrderForm({ orderId }: { orderId: string })` (button `Reject` → form "Reject order" with field `Reason`, buttons `Confirm rejection` / `Cancel`).
  - Route `/app/kitchen` (kitchen + manager): regions `New orders`, `Preparing`, `Ready`; tickets are articles named `Table <label>, round <n>`; new tickets have `−5 min`, `Wait (minutes)`, `+5 min`, `Accept`, `Reject`; preparing tickets `Mark ready` and "Due in N min"; ready tickets `Mark served`; an `Enable sound` / `Sound on` toggle (`aria-pressed`).
  - `useOrderChime(newOrderIds: string[]): { enabled: boolean; toggle: () => void }`.
  - e2e helpers: `STAFF_PASSWORD`, `createStaff(page, name, role)`, `logIn(page, identifier, password)`, `openStaffSession(browser, manager, name, role: 'kitchen' | 'waiter'): Promise<{ context: BrowserContext; page: Page }>`, `openLiveScreen(page, path: '/app/kitchen' | '/app/live')`.

- [ ] **Step 1: Share the staff helpers and write the failing kitchen spec**

In `e2e/helpers.ts` change the first import to:

```ts
import { expect, type Browser, type BrowserContext, type Page } from '@playwright/test'
```

and add at the end:

```ts
export const STAFF_PASSWORD = 'my-own-password-1'

/** Creates a staff account from /app/staff and returns its mobile number and temporary password. */
export async function createStaff(page: Page, name: string, role: 'waiter' | 'kitchen' | 'manager') {
  const mobile = uniqueBdMobile()
  await page.goto('/app/staff')
  await page.getByLabel('Name', { exact: true }).fill(name)
  await page.getByLabel('Mobile number').fill(mobile)
  await page.getByLabel('Role').selectOption(role)
  await page.getByRole('button', { name: 'Create account' }).click()
  const tempPassword = await page.getByLabel('Temporary password', { exact: true }).inputValue()
  expect(tempPassword).toMatch(/^[A-Za-z0-9]{10}$/)
  await expect(page.getByRole('cell', { name, exact: true })).toBeVisible()
  return { mobile, tempPassword }
}

export async function logIn(page: Page, identifier: string, password: string) {
  await page.goto('/login')
  await page.getByLabel('Email or mobile number').fill(identifier)
  await page.getByLabel('Password', { exact: true }).fill(password)
  await page.getByRole('button', { name: 'Log in' }).click()
}

/** Creates a kitchen or waiter account and signs it in, in its own browser context, past the first-login password change. */
export async function openStaffSession(
  browser: Browser,
  manager: Page,
  name: string,
  role: 'kitchen' | 'waiter',
): Promise<{ context: BrowserContext; page: Page }> {
  const { mobile, tempPassword } = await createStaff(manager, name, role)
  const context = await browser.newContext()
  const page = await context.newPage()
  await logIn(page, mobile, tempPassword)
  await page.getByLabel('New password', { exact: true }).fill(STAFF_PASSWORD)
  await page.getByLabel('Confirm new password').fill(STAFF_PASSWORD)
  await page.getByRole('button', { name: 'Save password' }).click()
  await expect(page.getByRole('banner').getByText(`${name} · ${role}`)).toBeVisible()
  return { context, page }
}

/** Opens a staff screen and waits until its Realtime subscription is live. */
export async function openLiveScreen(page: Page, path: '/app/kitchen' | '/app/live') {
  await page.goto(path)
  await expect(page.getByRole('status', { name: 'Live updates' })).toHaveText('Live', { timeout: 20_000 })
}
```

In `e2e/staff.spec.ts` replace the imports and the two local helpers (everything above the first `test(`) with:

```ts
import { test, expect } from '@playwright/test'
import { createStaff, logIn, signUpManager } from './helpers'

const NEW_PASSWORD = 'my-own-password-1'
```

(The four tests stay unchanged; they now use the shared `createStaff` and `logIn`.)

`e2e/kitchen.spec.ts`:

```ts
import { test, expect, type BrowserContext, type Page } from '@playwright/test'
import { openLiveScreen, openStaffSession, orderDishes, setUpOrderingRestaurant } from './helpers'

// One restaurant and one kitchen login for the whole file; one table per ordering test.
test.describe.configure({ mode: 'serial' })

let managerContext: BrowserContext
let manager: Page
let kitchenContext: BrowserContext
let kitchen: Page
let tables: string[]

test.beforeAll(async ({ browser }) => {
  test.setTimeout(180_000)
  managerContext = await browser.newContext()
  manager = await managerContext.newPage()
  tables = await setUpOrderingRestaurant(manager, 'Kitchen Cafe', 3)
  ;({ context: kitchenContext, page: kitchen } = await openStaffSession(browser, manager, 'Kona Cook', 'kitchen'))
})

test.afterAll(async () => {
  await kitchenContext.close()
  await managerContext.close()
})

test('kitchen staff get the kitchen board and not the manager pages', async () => {
  await kitchen.goto('/app')
  const banner = kitchen.getByRole('banner')
  await expect(banner.getByRole('link', { name: 'Kitchen', exact: true })).toBeVisible()
  await expect(banner.getByRole('link', { name: 'Live tables', exact: true })).toHaveCount(0)
  await expect(banner.getByRole('link', { name: 'Menu', exact: true })).toHaveCount(0)
  await kitchen.getByRole('link', { name: 'Open the kitchen board' }).click()
  await expect(kitchen).toHaveURL(/\/app\/kitchen$/)
  await expect(kitchen.getByRole('heading', { level: 1, name: 'Kitchen', exact: true })).toBeVisible()
})

test('a new order reaches the kitchen live; accepting with an ETA starts the customer countdown', async ({ page }) => {
  await openLiveScreen(kitchen, '/app/kitchen')
  await orderDishes(page, tables[0], ['Chicken Biryani'])

  // Pushed by Realtime: no reload, and well inside the 30 s fallback refresh.
  const fresh = kitchen.getByRole('region', { name: 'New orders' }).getByRole('article', { name: 'Table T1, round 1' })
  await expect(fresh).toBeVisible({ timeout: 15_000 })
  await expect(fresh).toContainText('1 × Chicken Biryani')
  await expect(fresh.getByLabel('Wait (minutes)')).toHaveValue('20')
  await fresh.getByRole('button', { name: '−5 min' }).click()
  await expect(fresh.getByLabel('Wait (minutes)')).toHaveValue('15')
  await fresh.getByRole('button', { name: 'Accept', exact: true }).click()

  const preparing = kitchen.getByRole('region', { name: 'Preparing' }).getByRole('article', { name: 'Table T1, round 1' })
  await expect(preparing).toContainText(/Due in 1[45] min/)
  const round = page.getByRole('region', { name: 'Round 1', exact: true })
  await expect(round.locator('[aria-current="step"]')).toHaveText('Preparing', { timeout: 15_000 })
  await expect(round.getByText(/^Ready in about 1[45]:\d{2}$/)).toBeVisible()

  await preparing.getByRole('button', { name: 'Mark ready' }).click()
  await expect(
    kitchen.getByRole('region', { name: 'Ready', exact: true }).getByRole('article', { name: 'Table T1, round 1' }),
  ).toBeVisible()
  await expect(round.locator('[aria-current="step"]')).toHaveText('Ready', { timeout: 15_000 })
  await expect(round.getByText(/^Ready in about/)).toHaveCount(0)
})

test('the kitchen rejects an order with a reason the customer sees', async ({ page }) => {
  await openLiveScreen(kitchen, '/app/kitchen')
  await orderDishes(page, tables[1], ['Mango Lassi'])

  const ticket = kitchen.getByRole('region', { name: 'New orders' }).getByRole('article', { name: 'Table T2, round 1' })
  await expect(ticket).toBeVisible({ timeout: 15_000 })
  await ticket.getByRole('button', { name: 'Reject', exact: true }).click()
  await ticket.getByLabel('Reason').fill('Out of mangoes')
  await ticket.getByRole('button', { name: 'Confirm rejection' }).click()
  await expect(kitchen.getByRole('article', { name: 'Table T2, round 1' })).toHaveCount(0)

  const round = page.getByRole('region', { name: 'Round 1', exact: true })
  await expect(round).toContainText('Not accepted: Out of mangoes', { timeout: 15_000 })
  await expect(round.getByRole('list', { name: 'Order progress' })).toHaveCount(0)
  await expect(page.getByText('Total so far: ৳ 0')).toBeVisible()
})
```

- [ ] **Step 2: Run it to verify it fails**

Run: `npm run test:e2e -- e2e/kitchen.spec.ts --workers=1`
Expected: FAIL — the first test cannot find the `Kitchen` link in the banner (and `/app/kitchen` is a 404).

- [ ] **Step 3: Browser client, staff loader and the Realtime refresher**

`src/lib/supabase/browser.ts`:

```ts
import { createBrowserClient } from '@supabase/ssr'
import type { Database } from './database.types'

/**
 * The signed-in staff member's Supabase client in the browser, used only for Realtime subscriptions
 * (data is always re-read through the server). createBrowserClient reuses one instance per page.
 */
export function createBrowserSupabase() {
  return createBrowserClient<Database>(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY!,
  )
}
```

`src/lib/orders/load.ts`:

```ts
import type { createClient } from '@/lib/supabase/server'
import { parseOpenTabs, type OpenTab } from './schemas'

type Client = Awaited<ReturnType<typeof createClient>>

/** A restaurant's open tabs with their orders, read with the staff member's own session (RLS decides). */
export async function loadOpenTabs(supabase: Client, restaurantId: string): Promise<OpenTab[]> {
  const { data, error } = await supabase.rpc('get_open_tabs', { p_restaurant_id: restaurantId })
  if (error) throw error
  return parseOpenTabs(data)
}
```

`src/app/app/live-updates.tsx`:

```tsx
'use client'

import { useRouter } from 'next/navigation'
import { useEffect, useState } from 'react'
import { createBrowserSupabase } from '@/lib/supabase/browser'

export type LiveTable = 'orders' | 'table_sessions'

type Status = 'connecting' | 'live' | 'offline'

const LABEL: Record<Status, string> = { connecting: 'Connecting…', live: 'Live', offline: 'Reconnecting…' }
const FALLBACK_MS = 30_000

/**
 * Keeps a staff screen current: any change to these tables for this restaurant re-renders the page from
 * the server (payloads are never rendered). RLS decides which rows this user is told about.
 */
export function LiveUpdates({ restaurantId, tables }: { restaurantId: string; tables: LiveTable[] }) {
  const router = useRouter()
  const [status, setStatus] = useState<Status>('connecting')
  const watched = tables.join(',')

  useEffect(() => {
    const supabase = createBrowserSupabase()
    let pending: ReturnType<typeof setTimeout> | undefined
    // A new order writes several rows at once: refresh once for the burst.
    const refresh = () => {
      clearTimeout(pending)
      pending = setTimeout(() => router.refresh(), 250)
    }

    const channel = supabase.channel(`staff-live:${restaurantId}:${watched}`, {
      config: { postgres_changes_options: { wait: true } },
    })
    for (const table of watched.split(',')) {
      channel.on(
        'postgres_changes',
        { event: '*', schema: 'public', table, filter: `restaurant_id=eq.${restaurantId}` },
        refresh,
      )
    }
    channel.subscribe((state) => {
      if (state === 'SUBSCRIBED') {
        setStatus('live')
        refresh() // catch up on anything that changed while (re)connecting
      } else {
        setStatus(state === 'CLOSED' ? 'connecting' : 'offline')
      }
    })

    // Fallbacks for a socket that drops silently: on focus and every 30 s.
    const onVisible = () => {
      if (document.visibilityState === 'visible') router.refresh()
    }
    document.addEventListener('visibilitychange', onVisible)
    const interval = setInterval(onVisible, FALLBACK_MS)

    return () => {
      clearTimeout(pending)
      clearInterval(interval)
      document.removeEventListener('visibilitychange', onVisible)
      void supabase.removeChannel(channel)
    }
  }, [restaurantId, watched, router])

  return (
    <p
      role="status"
      aria-label="Live updates"
      className={`rounded-full px-3 py-1 text-sm ${status === 'live' ? 'bg-green-100 text-green-800' : 'bg-amber-100 text-amber-900'}`}
    >
      {LABEL[status]}
    </p>
  )
}
```

- [ ] **Step 4: Order transition actions and shared order components**

`src/app/app/orders/actions.ts`:

```ts
'use server'

import { revalidatePath } from 'next/cache'
import { requireStaff } from '@/lib/auth/staff'
import { createClient } from '@/lib/supabase/server'
import { fail, parseId } from '@/lib/actions'
import { firstIssue, formValues, type FormState, type FormValues } from '@/lib/forms'
import { staffOrderError } from '@/lib/orders/errors'
import { etaSchema, rejectReasonSchema } from '@/lib/orders/schemas'

const ORDER_NOT_FOUND = 'Order not found. It may have been removed.'
const TAB_NOT_FOUND = 'Table not found. It may already be closed.'

type RpcCall = PromiseLike<{ error: { code?: string; message: string } | null }>

/**
 * Runs one staff RPC and re-renders both live screens (the current one in this response), also on
 * failure, so a "someone already updated this order" error comes with the latest board.
 */
async function transition(context: string, call: RpcCall, values?: FormValues): Promise<FormState> {
  const { error } = await call
  revalidatePath('/app/kitchen')
  revalidatePath('/app/live')
  if (error) return { error: staffOrderError(error) ?? fail(context, error), values }
  return {}
}

export async function acceptOrder(orderId: string, _prev: FormState, form: FormData): Promise<FormState> {
  await requireStaff(['kitchen', 'manager'])
  const id = parseId(orderId)
  if (!id) return { error: ORDER_NOT_FOUND }
  const eta = etaSchema.safeParse(form.get('eta'))
  if (!eta.success) return { error: firstIssue(eta.error) }
  const supabase = await createClient()
  return transition('accept order', supabase.rpc('accept_order', { p_order_id: id, p_eta_minutes: eta.data }))
}

export async function rejectOrder(orderId: string, _prev: FormState, form: FormData): Promise<FormState> {
  // Kitchen rejects placed orders, waiters reject orders waiting for confirmation: reject_order() decides.
  await requireStaff(['kitchen', 'waiter', 'manager'])
  const id = parseId(orderId)
  if (!id) return { error: ORDER_NOT_FOUND }
  const reason = rejectReasonSchema.safeParse(form.get('reason') ?? '')
  if (!reason.success) return { error: firstIssue(reason.error), values: formValues(form) }
  const supabase = await createClient()
  return transition(
    'reject order',
    supabase.rpc('reject_order', { p_order_id: id, p_reason: reason.data }),
    formValues(form),
  )
}

// useActionState passes (prev, formData) after the bound id; both are unused here
/* eslint-disable-next-line @typescript-eslint/no-unused-vars */
export async function markOrderReady(orderId: string, _prev: FormState, _form: FormData): Promise<FormState> {
  await requireStaff(['kitchen', 'manager'])
  const id = parseId(orderId)
  if (!id) return { error: ORDER_NOT_FOUND }
  const supabase = await createClient()
  return transition('mark order ready', supabase.rpc('mark_order_ready', { p_order_id: id }))
}

/* eslint-disable-next-line @typescript-eslint/no-unused-vars */
export async function markOrderServed(orderId: string, _prev: FormState, _form: FormData): Promise<FormState> {
  await requireStaff(['kitchen', 'waiter', 'manager'])
  const id = parseId(orderId)
  if (!id) return { error: ORDER_NOT_FOUND }
  const supabase = await createClient()
  return transition('mark order served', supabase.rpc('mark_order_served', { p_order_id: id }))
}

/* eslint-disable-next-line @typescript-eslint/no-unused-vars */
export async function confirmOrder(orderId: string, _prev: FormState, _form: FormData): Promise<FormState> {
  await requireStaff(['waiter', 'manager'])
  const id = parseId(orderId)
  if (!id) return { error: ORDER_NOT_FOUND }
  const supabase = await createClient()
  return transition('confirm order', supabase.rpc('confirm_order', { p_order_id: id }))
}

/* eslint-disable-next-line @typescript-eslint/no-unused-vars */
export async function closeTab(sessionId: string, _prev: FormState, _form: FormData): Promise<FormState> {
  await requireStaff(['waiter', 'manager'])
  const id = parseId(sessionId)
  if (!id) return { error: TAB_NOT_FOUND }
  const supabase = await createClient()
  return transition('close tab', supabase.rpc('close_session', { p_session_id: id }))
}
```

`src/app/app/orders/order-lines.tsx`:

```tsx
import type { OrderLine } from '@/lib/orders/schemas'

/** An order's lines for staff: quantity × English name, options and the customer's note. */
export function OrderLines({ items }: { items: OrderLine[] }) {
  return (
    <ul className="space-y-1 text-sm">
      {items.map((item, index) => (
        <li key={index}>
          <span className="font-medium">
            {item.qty} × {item.nameEn}
          </span>
          {item.options.length > 0 && (
            <span className="text-neutral-600"> ({item.options.map((option) => option.nameEn).join(', ')})</span>
          )}
          {item.note && <span className="block text-amber-800">Note: {item.note}</span>}
        </li>
      ))}
    </ul>
  )
}
```

`src/app/app/orders/order-action-button.tsx`:

```tsx
'use client'

import { useActionState } from 'react'
import { FormMessage } from '@/components/form-message'
import type { FormState } from '@/lib/forms'

type Props = {
  action: (state: FormState, form: FormData) => Promise<FormState>
  label: string
  className?: string
}

/** One-button form for an order transition; shows why it failed instead of failing silently. */
export function OrderActionButton({ action, label, className = 'btn' }: Props) {
  const [state, formAction, pending] = useActionState<FormState, FormData>(action, {})
  return (
    <form action={formAction} className="space-y-1">
      <button disabled={pending} className={className}>
        {label}
      </button>
      <FormMessage state={state} />
    </form>
  )
}
```

`src/app/app/orders/reject-order-form.tsx`:

```tsx
'use client'

import { useActionState, useState } from 'react'
import { Field } from '@/components/field'
import { FormMessage } from '@/components/form-message'
import { formKey, type FormState } from '@/lib/forms'
import { MAX_REASON } from '@/lib/orders/schemas'
import { rejectOrder } from './actions'

const QUICK_REASONS = ['Sold out', 'Kitchen is closing', 'Duplicate order']

/** "Reject" opens a reason field (type one or pick a suggestion). The customer sees the reason. */
export function RejectOrderForm({ orderId }: { orderId: string }) {
  const [open, setOpen] = useState(false)
  const [state, action, pending] = useActionState<FormState, FormData>(rejectOrder.bind(null, orderId), {})
  if (!open) {
    return (
      <button type="button" onClick={() => setOpen(true)} className="btn-secondary">
        Reject
      </button>
    )
  }
  const listId = `reject-reasons-${orderId}`
  return (
    <form key={formKey(state)} action={action} aria-label="Reject order" className="w-full space-y-2">
      <Field
        label="Reason"
        name="reason"
        list={listId}
        maxLength={MAX_REASON}
        required
        defaultValue={state.values?.reason ?? ''}
      />
      <datalist id={listId}>
        {QUICK_REASONS.map((reason) => (
          <option key={reason} value={reason} />
        ))}
      </datalist>
      <div className="flex gap-2">
        <button disabled={pending} className="btn">
          Confirm rejection
        </button>
        <button type="button" onClick={() => setOpen(false)} className="btn-secondary">
          Cancel
        </button>
      </div>
      <FormMessage state={state} />
    </form>
  )
}
```

- [ ] **Step 5: The kitchen board**

`src/app/app/kitchen/use-order-chime.ts`:

```ts
import { useEffect, useRef, useState } from 'react'
import { newArrivals } from '@/lib/orders/status'

/** A short two-note chime. */
function chime(context: AudioContext) {
  for (const [offset, frequency] of [
    [0, 880],
    [0.18, 1175],
  ] as const) {
    const start = context.currentTime + offset
    const oscillator = context.createOscillator()
    const gain = context.createGain()
    oscillator.type = 'sine'
    oscillator.frequency.value = frequency
    gain.gain.setValueAtTime(0.0001, start)
    gain.gain.exponentialRampToValueAtTime(0.3, start + 0.02)
    gain.gain.exponentialRampToValueAtTime(0.0001, start + 0.35)
    oscillator.connect(gain).connect(context.destination)
    oscillator.start(start)
    oscillator.stop(start + 0.4)
  }
}

/**
 * Chimes when a new order id appears. Browsers only allow audio after a user gesture, so sound starts
 * off and the "Enable sound" click creates the AudioContext (and plays one chime to confirm it works).
 */
export function useOrderChime(newOrderIds: string[]) {
  const [enabled, setEnabled] = useState(false)
  const audio = useRef<AudioContext | null>(null)
  const seen = useRef<Set<string> | null>(null)
  const ids = newOrderIds.join(' ')

  useEffect(() => {
    const current = ids ? ids.split(' ') : []
    const fresh = newArrivals(seen.current, current)
    seen.current = new Set([...(seen.current ?? []), ...current])
    if (fresh.length > 0 && enabled && audio.current) chime(audio.current)
  }, [ids, enabled])

  function toggle() {
    if (!enabled) {
      audio.current ??= new AudioContext()
      void audio.current.resume()
      chime(audio.current)
    }
    setEnabled(!enabled)
  }

  return { enabled, toggle }
}
```

`src/app/app/kitchen/kitchen-board.tsx`:

```tsx
'use client'

import { useActionState, useState, type ReactNode } from 'react'
import { Field } from '@/components/field'
import { FormMessage } from '@/components/form-message'
import type { FormState } from '@/lib/forms'
import {
  ETA_STEP,
  MAX_ETA,
  MIN_ETA,
  clampEta,
  elapsedMinutes,
  remainingMs,
  type KitchenColumns,
  type Ticket,
} from '@/lib/orders/status'
import { useNow } from '@/lib/use-now'
import { acceptOrder, markOrderReady, markOrderServed } from '../orders/actions'
import { OrderActionButton } from '../orders/order-action-button'
import { OrderLines } from '../orders/order-lines'
import { RejectOrderForm } from '../orders/reject-order-form'
import { useOrderChime } from './use-order-chime'

type Props = { columns: KitchenColumns; defaultEta: number }

export function KitchenBoard({ columns, defaultEta }: Props) {
  const now = useNow(15_000)
  const chime = useOrderChime(columns.new.map((ticket) => ticket.id))

  return (
    <div className="space-y-4">
      <button type="button" aria-pressed={chime.enabled} onClick={chime.toggle} className="btn-secondary">
        {chime.enabled ? 'Sound on' : 'Enable sound'}
      </button>
      <div className="grid gap-4 lg:grid-cols-3">
        <Column label="New orders" count={columns.new.length} empty="No new orders.">
          {columns.new.map((ticket) => (
            <TicketCard key={ticket.id} ticket={ticket} now={now} fresh>
              <AcceptForm orderId={ticket.id} defaultEta={defaultEta} />
              <RejectOrderForm orderId={ticket.id} />
            </TicketCard>
          ))}
        </Column>
        <Column label="Preparing" count={columns.preparing.length} empty="Nothing cooking.">
          {columns.preparing.map((ticket) => (
            <TicketCard key={ticket.id} ticket={ticket} now={now}>
              <OrderActionButton action={markOrderReady.bind(null, ticket.id)} label="Mark ready" />
            </TicketCard>
          ))}
        </Column>
        <Column label="Ready" count={columns.ready.length} empty="Nothing waiting to be served.">
          {columns.ready.map((ticket) => (
            <TicketCard key={ticket.id} ticket={ticket} now={now}>
              <OrderActionButton action={markOrderServed.bind(null, ticket.id)} label="Mark served" />
            </TicketCard>
          ))}
        </Column>
      </div>
    </div>
  )
}

function Column({ label, count, empty, children }: { label: string; count: number; empty: string; children: ReactNode }) {
  return (
    <section aria-label={label} className="space-y-3 rounded-lg bg-neutral-500/10 p-3">
      <h2 className="font-semibold">
        {label} ({count})
      </h2>
      {count === 0 ? <p className="text-sm text-neutral-600">{empty}</p> : children}
    </section>
  )
}

function dueText(ticket: Ticket, now: number): string | null {
  if (ticket.status !== 'accepted' || !ticket.acceptedAt || ticket.etaMinutes === null) return null
  const left = remainingMs(ticket.acceptedAt, ticket.etaMinutes, now)
  return left > 0 ? `Due in ${Math.max(1, Math.round(left / 60_000))} min` : 'Due now'
}

type TicketCardProps = { ticket: Ticket; now: number | null; fresh?: boolean; children: ReactNode }

function TicketCard({ ticket, now, fresh = false, children }: TicketCardProps) {
  const due = now === null ? null : dueText(ticket, now)
  return (
    <article
      aria-label={`Table ${ticket.tableLabel}, round ${ticket.roundNo}`}
      className={`space-y-3 rounded-lg border bg-background p-3 ${fresh ? 'border-amber-500 ring-2 ring-amber-300' : ''}`}
    >
      <header className="flex items-baseline gap-2">
        <h3 className="text-lg font-semibold">
          Table {ticket.tableLabel} · Round {ticket.roundNo}
        </h3>
        {now !== null && (
          <p className="ml-auto text-sm text-neutral-600">{elapsedMinutes(ticket.placedAt, now)} min ago</p>
        )}
      </header>
      <OrderLines items={ticket.items} />
      {due && <p className="text-sm font-medium">{due}</p>}
      <div className="flex flex-wrap items-start gap-2">{children}</div>
    </article>
  )
}

function AcceptForm({ orderId, defaultEta }: { orderId: string; defaultEta: number }) {
  const [state, action, pending] = useActionState<FormState, FormData>(acceptOrder.bind(null, orderId), {})
  const [eta, setEta] = useState(String(defaultEta))
  const step = (delta: number) => setEta((value) => String(clampEta((Number(value) || defaultEta) + delta)))

  return (
    <form action={action} aria-label="Accept order" className="space-y-2">
      <div className="flex items-end gap-2">
        <button type="button" onClick={() => step(-ETA_STEP)} className="btn-secondary">
          −5 min
        </button>
        <Field
          label="Wait (minutes)"
          name="eta"
          type="number"
          inputMode="numeric"
          min={MIN_ETA}
          max={MAX_ETA}
          value={eta}
          onChange={(event) => setEta(event.currentTarget.value)}
          className="w-20 rounded-md border border-neutral-300 px-3 py-2"
        />
        <button type="button" onClick={() => step(ETA_STEP)} className="btn-secondary">
          +5 min
        </button>
        <button disabled={pending} className="btn">
          Accept
        </button>
      </div>
      <FormMessage state={state} />
    </form>
  )
}
```

`src/app/app/kitchen/page.tsx`:

```tsx
import { requireStaff } from '@/lib/auth/staff'
import { createClient } from '@/lib/supabase/server'
import { loadOpenTabs } from '@/lib/orders/load'
import { kitchenColumns } from '@/lib/orders/status'
import { LiveUpdates } from '../live-updates'
import { KitchenBoard } from './kitchen-board'

export default async function KitchenPage() {
  const staff = await requireStaff(['kitchen', 'manager'])
  const supabase = await createClient()
  const [tabs, restaurant] = await Promise.all([
    loadOpenTabs(supabase, staff.restaurantId),
    supabase.from('restaurants').select('default_wait_minutes').eq('id', staff.restaurantId).single(),
  ])
  if (restaurant.error) throw restaurant.error

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center gap-3">
        <h1 className="text-xl font-semibold">Kitchen</h1>
        <LiveUpdates restaurantId={staff.restaurantId} tables={['orders']} />
      </div>
      <KitchenBoard columns={kitchenColumns(tabs)} defaultEta={restaurant.data.default_wait_minutes} />
    </div>
  )
}
```

- [ ] **Step 6: Kitchen nav link and home page**

In `src/app/app/layout.tsx` replace:

```tsx
  const isManager = staff.role === 'manager'
```

with:

```tsx
  const isManager = staff.role === 'manager'
  const cooks = staff.role === 'kitchen' || isManager
```

and replace:

```tsx
          <Link href="/app">Home</Link>
          {isManager && (
```

with:

```tsx
          <Link href="/app">Home</Link>
          {cooks && <Link href="/app/kitchen">Kitchen</Link>}
          {isManager && (
```

In `src/app/app/page.tsx` replace the non-manager block:

```tsx
  if (staff.role !== 'manager') {
    return (
      <section>
        <h1 className="text-xl font-semibold">Welcome, {staff.name}</h1>
        <p className="mt-2 text-neutral-600">
          {staff.role === 'kitchen'
            ? 'New orders will appear here once your restaurant starts taking QR orders.'
            : 'Help calls and ready orders will appear here once your restaurant starts taking QR orders.'}
        </p>
      </section>
    )
  }
```

with:

```tsx
  if (staff.role === 'kitchen') {
    return (
      <section className="space-y-3">
        <h1 className="text-xl font-semibold">Welcome, {staff.name}</h1>
        <p className="text-neutral-600">New orders appear on the kitchen board the moment customers place them.</p>
        <Link href="/app/kitchen" className="btn">
          Open the kitchen board
        </Link>
      </section>
    )
  }
  if (staff.role !== 'manager') {
    return (
      <section>
        <h1 className="text-xl font-semibold">Welcome, {staff.name}</h1>
        <p className="mt-2 text-neutral-600">
          Help calls and ready orders will appear here once your restaurant starts taking QR orders.
        </p>
      </section>
    )
  }
```

- [ ] **Step 7: Run the kitchen and staff specs to verify they pass**

Run: `npm run test:e2e -- e2e/kitchen.spec.ts e2e/staff.spec.ts --workers=1`
Expected: PASS — 7 passed (kitchen 3, staff 4). If the kitchen status pill stays `Reconnecting…`, check `pg_publication_tables` lists `orders` (Task 1) and that the browser has the staff session cookies (`@supabase/ssr` keeps them readable by `createBrowserClient`).

- [ ] **Step 8: Types, lint and unit tests**

Run: `npx tsc --noEmit && npm run lint && npm test`
Expected: no errors; 301 unit tests pass.

- [ ] **Step 9: Commit**

```bash
git add src/lib/supabase/browser.ts src/lib/orders/load.ts src/app/app/live-updates.tsx src/app/app/orders src/app/app/kitchen src/app/app/layout.tsx src/app/app/page.tsx e2e/helpers.ts e2e/staff.spec.ts e2e/kitchen.spec.ts
git commit -m "feat: add the realtime kitchen board with accept, reject, ready and served" -m "Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
```

---

### Task 9: Live tables — confirm new tables, serve, mark paid & close

**Files:**
- Create: `src/app/app/live/page.tsx`
- Create: `src/app/app/live/tab-card.tsx`
- Modify: `src/app/app/layout.tsx` (Live tables nav link)
- Modify: `src/app/app/page.tsx` (waiter home links to live tables)
- Modify: `e2e/staff.spec.ts` (`Tables` link check becomes exact)
- Create: `e2e/live-tables.spec.ts`

**Interfaces:**
- Consumes: `loadOpenTabs` (Task 8), `LiveUpdates` (Task 8), `confirmOrder`, `markOrderServed`, `closeTab` (Task 8), `OrderActionButton`, `OrderLines`, `RejectOrderForm` (Task 8), `tabTotal`, `canCloseTab`, `STAFF_STATUS_LABEL` (Task 5), `OpenTab`, `TabOrder` (Task 3), `ConfirmSubmit`, `FormMessage`, `formatTaka`.
- Produces:
  - Route `/app/live` (waiter + manager): one region per open tab named `Table <label>` with the bill, a `New table — confirm` badge while an order waits, one article per round named `Round <n>` with its status label (`Waiting for confirmation`, `New`, `Preparing`, `Ready`, `Served`, `Rejected`), `Confirm` + `Reject` on waiting orders, `Mark served` on ready ones, and `Mark paid & close table` (confirm dialog; disabled with "Serve or reject every order before closing the table." while any order is unfinished).
  - Nav: kitchen sees `Kitchen`; waiter sees `Live tables`; manager sees both plus Plan 1–2 links. Waiter home links `Open live tables`.

- [ ] **Step 1: Write the failing spec**

In `e2e/staff.spec.ts` replace:

```ts
  await expect(waiter.getByRole('link', { name: 'Tables' })).toHaveCount(0)
```

with:

```ts
  await expect(waiter.getByRole('link', { name: 'Tables', exact: true })).toHaveCount(0)
```

`e2e/live-tables.spec.ts`:

```ts
import { test, expect, type BrowserContext, type Page } from '@playwright/test'
import { openLiveScreen, openStaffSession, orderDishes, setUpOrderingRestaurant } from './helpers'

// One restaurant with a kitchen and a waiter login for the whole file; one table per test.
test.describe.configure({ mode: 'serial' })

let managerContext: BrowserContext
let manager: Page
let kitchenContext: BrowserContext
let kitchen: Page
let waiterContext: BrowserContext
let waiter: Page
let tables: string[]

test.beforeAll(async ({ browser }) => {
  test.setTimeout(240_000)
  managerContext = await browser.newContext()
  manager = await managerContext.newPage()
  tables = await setUpOrderingRestaurant(manager, 'Live Cafe', 3)
  ;({ context: kitchenContext, page: kitchen } = await openStaffSession(browser, manager, 'Kona Cook', 'kitchen'))
  ;({ context: waiterContext, page: waiter } = await openStaffSession(browser, manager, 'Wasi Waiter', 'waiter'))
})

test.afterAll(async () => {
  await waiterContext.close()
  await kitchenContext.close()
  await managerContext.close()
})

test('full loop: order, cook, serve, mark paid; the next order opens a new tab', async ({ page }) => {
  await manager.goto('/app')
  await expect(manager.getByRole('banner').getByRole('link', { name: 'Kitchen', exact: true })).toBeVisible()
  await expect(manager.getByRole('banner').getByRole('link', { name: 'Live tables', exact: true })).toBeVisible()
  await waiter.goto('/app')
  await expect(waiter.getByRole('banner').getByRole('link', { name: 'Kitchen', exact: true })).toHaveCount(0)
  await waiter.getByRole('link', { name: 'Open live tables' }).click()
  await expect(waiter).toHaveURL(/\/app\/live$/)

  await openLiveScreen(kitchen, '/app/kitchen')
  await openLiveScreen(waiter, '/app/live')
  await orderDishes(page, tables[0], ['Chicken Biryani', 'Mango Lassi'])

  const card = waiter.getByRole('region', { name: 'Table T1', exact: true })
  await expect(card).toBeVisible({ timeout: 15_000 })
  await expect(card.getByRole('article', { name: 'Round 1' })).toContainText('New')
  await expect(card).toContainText('৳ 370')
  await expect(card.getByRole('button', { name: 'Mark paid & close table' })).toBeDisabled()

  const fresh = kitchen.getByRole('region', { name: 'New orders' }).getByRole('article', { name: 'Table T1, round 1' })
  await expect(fresh).toBeVisible({ timeout: 15_000 })
  await fresh.getByRole('button', { name: 'Accept', exact: true }).click()
  await kitchen
    .getByRole('region', { name: 'Preparing' })
    .getByRole('article', { name: 'Table T1, round 1' })
    .getByRole('button', { name: 'Mark ready' })
    .click()
  await expect(
    kitchen.getByRole('region', { name: 'Ready', exact: true }).getByRole('article', { name: 'Table T1, round 1' }),
  ).toBeVisible()

  const round = card.getByRole('article', { name: 'Round 1' })
  await expect(round).toContainText('Ready', { timeout: 15_000 })
  await round.getByRole('button', { name: 'Mark served' }).click()
  await expect(round).toContainText('Served')
  const customerRound = page.getByRole('region', { name: 'Round 1', exact: true })
  await expect(customerRound.locator('[aria-current="step"]')).toHaveText('Served', { timeout: 15_000 })

  waiter.once('dialog', (dialog) => dialog.accept())
  await card.getByRole('button', { name: 'Mark paid & close table' }).click()
  await expect(waiter.getByRole('region', { name: 'Table T1', exact: true })).toHaveCount(0)
  await expect(page.getByText('Your bill is settled. Thank you!')).toBeVisible({ timeout: 15_000 })

  // The next order at T1 starts a new tab: round 1 again, and only the new amount on the bill.
  await orderDishes(page, tables[0], ['Mango Lassi'])
  await expect(page.getByRole('region', { name: /^Round \d+$/ })).toHaveCount(1)
  await expect(page.getByRole('region', { name: 'Round 1', exact: true })).toContainText('1 × Mango Lassi')
  await expect(page.getByText('Total so far: ৳ 120')).toBeVisible()
  await expect(waiter.getByRole('region', { name: 'Table T1', exact: true })).toContainText('৳ 120', { timeout: 15_000 })
})

test('with confirm-first-order on, a new table waits for a waiter before reaching the kitchen', async ({ page }) => {
  await manager.goto('/app/settings')
  const settings = manager.getByRole('form', { name: 'Restaurant settings' })
  await settings.getByLabel("Waiter confirms a new table's first order").check()
  await settings.getByRole('button', { name: 'Save settings' }).click()
  await expect(settings.getByRole('status')).toHaveText('Settings saved')

  await openLiveScreen(waiter, '/app/live')
  await orderDishes(page, tables[1], ['Fish Curry'])
  const customerRound = page.getByRole('region', { name: 'Round 1', exact: true })
  await expect(customerRound).toContainText('Waiting for staff to confirm')

  const card = waiter.getByRole('region', { name: 'Table T2', exact: true })
  const round = card.getByRole('article', { name: 'Round 1' })
  await expect(round).toContainText('Waiting for confirmation', { timeout: 15_000 })
  await expect(card).toContainText('New table — confirm')

  // A fresh kitchen board does not show it yet…
  await openLiveScreen(kitchen, '/app/kitchen')
  await expect(kitchen.getByRole('article', { name: 'Table T2, round 1' })).toHaveCount(0)

  // …until a waiter confirms it.
  await round.getByRole('button', { name: 'Confirm', exact: true }).click()
  await expect(round).toContainText('New')
  await expect(
    kitchen.getByRole('region', { name: 'New orders' }).getByRole('article', { name: 'Table T2, round 1' }),
  ).toBeVisible({ timeout: 15_000 })
  await expect(customerRound.locator('[aria-current="step"]')).toHaveText('Placed', { timeout: 15_000 })

  await manager.goto('/app/settings')
  await settings.getByLabel("Waiter confirms a new table's first order").uncheck()
  await settings.getByRole('button', { name: 'Save settings' }).click()
  await expect(settings.getByRole('status')).toHaveText('Settings saved')
})

test('a table cannot be closed while an order is unfinished; a rejected order does not block it', async ({ page }) => {
  await openLiveScreen(kitchen, '/app/kitchen')
  await openLiveScreen(waiter, '/app/live')
  await orderDishes(page, tables[2], ['Mango Lassi'])

  const card = waiter.getByRole('region', { name: 'Table T3', exact: true })
  await expect(card).toBeVisible({ timeout: 15_000 })
  await expect(card.getByRole('button', { name: 'Mark paid & close table' })).toBeDisabled()
  await expect(card).toContainText('Serve or reject every order before closing the table.')

  const ticket = kitchen.getByRole('region', { name: 'New orders' }).getByRole('article', { name: 'Table T3, round 1' })
  await expect(ticket).toBeVisible({ timeout: 15_000 })
  await ticket.getByRole('button', { name: 'Reject', exact: true }).click()
  await ticket.getByLabel('Reason').fill('Kitchen is closing')
  await ticket.getByRole('button', { name: 'Confirm rejection' }).click()

  await expect(card.getByRole('article', { name: 'Round 1' })).toContainText('Rejected', { timeout: 15_000 })
  await expect(card).toContainText('৳ 0')
  waiter.once('dialog', (dialog) => dialog.accept())
  await card.getByRole('button', { name: 'Mark paid & close table' }).click()
  await expect(waiter.getByRole('region', { name: 'Table T3', exact: true })).toHaveCount(0)
})
```

- [ ] **Step 2: Run it to verify it fails**

Run: `npm run test:e2e -- e2e/live-tables.spec.ts --workers=1`
Expected: FAIL — the first test finds no `Live tables` link in the manager's banner.

- [ ] **Step 3: The live tables page**

`src/app/app/live/tab-card.tsx`:

```tsx
'use client'

import { useActionState } from 'react'
import { ConfirmSubmit } from '@/components/confirm-submit'
import { FormMessage } from '@/components/form-message'
import type { FormState } from '@/lib/forms'
import { formatTaka } from '@/lib/money'
import type { OpenTab, TabOrder } from '@/lib/orders/schemas'
import { STAFF_STATUS_LABEL, canCloseTab, tabTotal } from '@/lib/orders/status'
import { closeTab, confirmOrder, markOrderServed } from '../orders/actions'
import { OrderActionButton } from '../orders/order-action-button'
import { OrderLines } from '../orders/order-lines'
import { RejectOrderForm } from '../orders/reject-order-form'

/** One open table: its rounds, what needs doing, the bill and "Mark paid & close table". */
export function TabCard({ tab }: { tab: OpenTab }) {
  const [state, action, pending] = useActionState<FormState, FormData>(closeTab.bind(null, tab.id), {})
  const total = tabTotal(tab.orders)
  const closable = canCloseTab(tab.orders)
  const waiting = tab.orders.some((order) => order.status === 'pending_confirm')

  return (
    <section
      aria-label={`Table ${tab.tableLabel}`}
      className={`space-y-3 rounded-lg border p-4 ${waiting ? 'border-amber-500 ring-2 ring-amber-300' : ''}`}
    >
      <header className="flex flex-wrap items-baseline gap-3">
        <h2 className="text-lg font-semibold">Table {tab.tableLabel}</h2>
        {waiting && (
          <span className="rounded-full bg-amber-100 px-2 py-0.5 text-sm text-amber-900">New table — confirm</span>
        )}
        <p className="ml-auto text-lg font-semibold">{formatTaka(total)}</p>
      </header>
      {tab.orders.map((order) => (
        <RoundRow key={order.id} order={order} />
      ))}
      <form action={action}>
        <ConfirmSubmit
          message={`Mark Table ${tab.tableLabel} paid (${formatTaka(total)}) and close it?`}
          disabled={!closable || pending}
          className="btn"
        >
          Mark paid & close table
        </ConfirmSubmit>
      </form>
      {!closable && <p className="text-sm text-neutral-600">Serve or reject every order before closing the table.</p>}
      <FormMessage state={state} />
    </section>
  )
}

function RoundRow({ order }: { order: TabOrder }) {
  return (
    <article aria-label={`Round ${order.roundNo}`} className="space-y-2 border-t pt-3">
      <div className="flex items-baseline gap-2">
        <h3 className="font-medium">Round {order.roundNo}</h3>
        <span className="text-sm">{STAFF_STATUS_LABEL[order.status]}</span>
        <span className={`ml-auto text-sm ${order.status === 'rejected' ? 'text-neutral-500 line-through' : ''}`}>
          {formatTaka(order.total)}
        </span>
      </div>
      {order.rejectReason && <p className="text-sm text-red-700">Reason: {order.rejectReason}</p>}
      <OrderLines items={order.items} />
      {order.status === 'pending_confirm' && (
        <div className="flex flex-wrap items-start gap-2">
          <OrderActionButton action={confirmOrder.bind(null, order.id)} label="Confirm" />
          <RejectOrderForm orderId={order.id} />
        </div>
      )}
      {order.status === 'ready' && (
        <OrderActionButton action={markOrderServed.bind(null, order.id)} label="Mark served" />
      )}
    </article>
  )
}
```

`src/app/app/live/page.tsx`:

```tsx
import { requireStaff } from '@/lib/auth/staff'
import { createClient } from '@/lib/supabase/server'
import { loadOpenTabs } from '@/lib/orders/load'
import { LiveUpdates } from '../live-updates'
import { TabCard } from './tab-card'

export default async function LiveTablesPage() {
  const staff = await requireStaff(['waiter', 'manager'])
  const supabase = await createClient()
  const tabs = await loadOpenTabs(supabase, staff.restaurantId)
  // New tables waiting for confirmation first; otherwise in the order they opened (sort is stable).
  const waits = (tab: (typeof tabs)[number]) => tab.orders.some((order) => order.status === 'pending_confirm')
  const sorted = [...tabs].sort((a, b) => Number(waits(b)) - Number(waits(a)))

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center gap-3">
        <h1 className="text-xl font-semibold">Live tables</h1>
        <LiveUpdates restaurantId={staff.restaurantId} tables={['orders', 'table_sessions']} />
      </div>
      {sorted.length === 0 ? (
        <p className="text-neutral-600">No open tables right now.</p>
      ) : (
        <div className="grid gap-4 md:grid-cols-2">
          {sorted.map((tab) => (
            <TabCard key={tab.id} tab={tab} />
          ))}
        </div>
      )}
    </div>
  )
}
```

- [ ] **Step 4: Nav link and waiter home**

In `src/app/app/layout.tsx` replace:

```tsx
  const cooks = staff.role === 'kitchen' || isManager
```

with:

```tsx
  const cooks = staff.role === 'kitchen' || isManager
  const serves = staff.role === 'waiter' || isManager
```

and replace:

```tsx
          {cooks && <Link href="/app/kitchen">Kitchen</Link>}
```

with:

```tsx
          {cooks && <Link href="/app/kitchen">Kitchen</Link>}
          {serves && <Link href="/app/live">Live tables</Link>}
```

In `src/app/app/page.tsx` replace:

```tsx
  if (staff.role !== 'manager') {
    return (
      <section>
        <h1 className="text-xl font-semibold">Welcome, {staff.name}</h1>
        <p className="mt-2 text-neutral-600">
          Help calls and ready orders will appear here once your restaurant starts taking QR orders.
        </p>
      </section>
    )
  }
```

with:

```tsx
  if (staff.role === 'waiter') {
    return (
      <section className="space-y-3">
        <h1 className="text-xl font-semibold">Welcome, {staff.name}</h1>
        <p className="text-neutral-600">Confirm new tables, serve ready orders and close paid tables from live tables.</p>
        <Link href="/app/live" className="btn">
          Open live tables
        </Link>
      </section>
    )
  }
```

- [ ] **Step 5: Run the specs to verify they pass**

Run: `npm run test:e2e -- e2e/live-tables.spec.ts e2e/staff.spec.ts e2e/kitchen.spec.ts --workers=1`
Expected: PASS — 10 passed (live-tables 3, staff 4, kitchen 3).

- [ ] **Step 6: Types and lint**

Run: `npx tsc --noEmit && npm run lint`
Expected: no errors.

- [ ] **Step 7: Commit**

```bash
git add src/app/app/live src/app/app/layout.tsx src/app/app/page.tsx e2e/staff.spec.ts e2e/live-tables.spec.ts
git commit -m "feat: add live tables to confirm new tables, serve orders and close paid tabs" -m "Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
```

---

### Task 10: Kitchen "Sold out today" toggles

Roadmap: kitchen staff toggle availability (deferred from Plan 2) through `set_dish_available`, not by widening `menu_items` policies.

**Files:**
- Create: `src/app/app/kitchen/actions.ts`
- Create: `src/app/app/kitchen/sold-out-list.tsx`
- Modify: `src/app/app/kitchen/page.tsx`
- Modify: `e2e/kitchen.spec.ts` (one test appended)

**Interfaces:**
- Consumes: `set_dish_available` (Task 2), `staffOrderError` (Task 6), `requireStaff`, `createClient`, `fail`, `parseId`, `FormState`, `FormMessage`.
- Produces:
  - `setDishAvailability(itemId: string, available: boolean, prev: FormState, form: FormData): Promise<FormState>` (kitchen + manager; revalidates `/app/kitchen` and `/app/menu`).
  - `type SoldOutDish = { id: string; name_en: string; available: boolean }`; `SoldOutList({ dishes }: { dishes: SoldOutDish[] })`: region `Sold out today`; per dish a status (`Available` / `Sold out`) and a button with visible text `Mark sold out` / `Mark in stock` named `Mark sold out: <dish>` / `Mark in stock: <dish>`.

- [ ] **Step 1: Write the failing test**

Append to `e2e/kitchen.spec.ts`:

```ts
test('the kitchen marks a dish sold out for today and back in stock', async ({ page }) => {
  await kitchen.goto('/app/kitchen')
  const list = kitchen.getByRole('region', { name: 'Sold out today' })
  await list.getByRole('button', { name: 'Mark sold out: Fish Curry' }).click()
  await expect(list.getByRole('button', { name: 'Mark in stock: Fish Curry' })).toBeVisible()

  await page.goto(tables[2])
  await expect(page.getByRole('article', { name: 'Fish Curry', exact: true })).toContainText('Unavailable today')
  await expect(page.getByRole('button', { name: 'Add Fish Curry', exact: true })).toHaveCount(0)

  await list.getByRole('button', { name: 'Mark in stock: Fish Curry' }).click()
  await expect(list.getByRole('button', { name: 'Mark sold out: Fish Curry' })).toBeVisible()
  await page.reload()
  await expect(page.getByRole('button', { name: 'Add Fish Curry', exact: true })).toBeVisible()
})
```

- [ ] **Step 2: Run it to verify it fails**

Run: `npm run test:e2e -- e2e/kitchen.spec.ts --workers=1 -g "sold out"`
Expected: FAIL — no region named "Sold out today".

- [ ] **Step 3: The action and the list**

`src/app/app/kitchen/actions.ts`:

```ts
'use server'

import { revalidatePath } from 'next/cache'
import { requireStaff } from '@/lib/auth/staff'
import { createClient } from '@/lib/supabase/server'
import { fail, parseId } from '@/lib/actions'
import type { FormState } from '@/lib/forms'
import { staffOrderError } from '@/lib/orders/errors'

// useActionState passes (prev, formData) after the bound arguments; both are unused here
/* eslint-disable-next-line @typescript-eslint/no-unused-vars */
export async function setDishAvailability(itemId: string, available: boolean, _prev: FormState, _form: FormData): Promise<FormState> {
  await requireStaff(['kitchen', 'manager'])
  const id = parseId(itemId)
  if (!id || typeof available !== 'boolean') return { error: 'Dish not found. It may have been deleted.' }

  const supabase = await createClient()
  const { error } = await supabase.rpc('set_dish_available', { p_item_id: id, p_available: available })
  if (error) return { error: staffOrderError(error) ?? fail('set dish availability', error) }

  revalidatePath('/app/kitchen')
  revalidatePath('/app/menu')
  return {}
}
```

`src/app/app/kitchen/sold-out-list.tsx`:

```tsx
'use client'

import { useActionState } from 'react'
import { FormMessage } from '@/components/form-message'
import type { FormState } from '@/lib/forms'
import { setDishAvailability } from './actions'

export type SoldOutDish = { id: string; name_en: string; available: boolean }

/** Today's availability, for the kitchen. Customers cannot order a sold-out dish. */
export function SoldOutList({ dishes }: { dishes: SoldOutDish[] }) {
  return (
    <section aria-label="Sold out today" className="max-w-2xl space-y-3">
      <h2 className="text-lg font-semibold">Sold out today</h2>
      <p className="text-sm text-neutral-600">Customers can&apos;t order a sold-out dish until you mark it in stock again.</p>
      {dishes.length === 0 ? (
        <p className="text-neutral-600">No dishes on the menu yet.</p>
      ) : (
        <ul className="divide-y rounded-lg border">
          {dishes.map((dish) => (
            <DishToggle key={dish.id} dish={dish} />
          ))}
        </ul>
      )}
    </section>
  )
}

function DishToggle({ dish }: { dish: SoldOutDish }) {
  const [state, action, pending] = useActionState<FormState, FormData>(
    setDishAvailability.bind(null, dish.id, !dish.available),
    {},
  )
  const label = dish.available ? 'Mark sold out' : 'Mark in stock'
  return (
    <li className="flex flex-wrap items-center gap-3 px-3 py-2">
      <span className="font-medium">{dish.name_en}</span>
      <span className={`text-sm ${dish.available ? 'text-green-700' : 'font-medium text-red-700'}`}>
        {dish.available ? 'Available' : 'Sold out'}
      </span>
      <form action={action} className="ml-auto">
        <button disabled={pending} aria-label={`${label}: ${dish.name_en}`} className="btn-secondary">
          {label}
        </button>
      </form>
      <FormMessage state={state} />
    </li>
  )
}
```

`src/app/app/kitchen/page.tsx` (full file):

```tsx
import { requireStaff } from '@/lib/auth/staff'
import { createClient } from '@/lib/supabase/server'
import { loadOpenTabs } from '@/lib/orders/load'
import { kitchenColumns } from '@/lib/orders/status'
import { LiveUpdates } from '../live-updates'
import { KitchenBoard } from './kitchen-board'
import { SoldOutList } from './sold-out-list'

export default async function KitchenPage() {
  const staff = await requireStaff(['kitchen', 'manager'])
  const supabase = await createClient()
  const [tabs, restaurant, dishes] = await Promise.all([
    loadOpenTabs(supabase, staff.restaurantId),
    supabase.from('restaurants').select('default_wait_minutes').eq('id', staff.restaurantId).single(),
    supabase
      .from('menu_items')
      .select('id, name_en, available')
      .eq('restaurant_id', staff.restaurantId)
      .order('name_en')
      .order('id'),
  ])
  if (restaurant.error) throw restaurant.error
  if (dishes.error) throw dishes.error

  return (
    <div className="space-y-8">
      <div className="flex flex-wrap items-center gap-3">
        <h1 className="text-xl font-semibold">Kitchen</h1>
        <LiveUpdates restaurantId={staff.restaurantId} tables={['orders']} />
      </div>
      <KitchenBoard columns={kitchenColumns(tabs)} defaultEta={restaurant.data.default_wait_minutes} />
      <SoldOutList dishes={dishes.data} />
    </div>
  )
}
```

- [ ] **Step 4: Run the kitchen spec to verify it passes**

Run: `npm run test:e2e -- e2e/kitchen.spec.ts e2e/menu.spec.ts --workers=1`
Expected: PASS — 10 passed (kitchen 4, menu 6).

- [ ] **Step 5: Commit**

```bash
git add src/app/app/kitchen e2e/kitchen.spec.ts
git commit -m "feat: let the kitchen mark dishes sold out for today" -m "Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
```

---

### Task 11: Customer polish carried over from Plan 2

Roadmap carry-overs for the customer flow, each small and covered by `e2e/customer-menu.spec.ts`: sold-out cards without `opacity-50`, an "Added to cart" status that clears itself from a persistent live region, a dish sheet that locks page scroll and ignores backdrop taps, option groups without options left out of the sheet, focus kept in the cart when it empties, and a Bangla dish-sheet test. (The bilingual `error.tsx` landed in Task 7.)

**Files:**
- Modify: `src/app/t/[qrCode]/use-modal-dialog.ts`
- Modify: `src/app/t/[qrCode]/dish-sheet.tsx`
- Modify: `src/app/t/[qrCode]/cart-panel.tsx`
- Modify: `src/app/t/[qrCode]/menu-view.tsx`
- Modify: `e2e/customer-menu.spec.ts`

**Interfaces:**
- Consumes: Task 7's `MenuView`, `CartPanel`, `useModalDialog`.
- Produces: `useModalDialog(onClose: () => void, opener: HTMLElement | null, options?: { closeOnBackdrop?: boolean }): { ref; onCancel; onClick }` — locks `document.documentElement.style.overflow` while open; `closeOnBackdrop` defaults to `true` (the dish sheet passes `false`).

- [ ] **Step 1: Write the failing e2e changes**

In `e2e/customer-menu.spec.ts`:

In `beforeAll`, after the line `await addOption(manager, 'Extras', { nameEn: 'Boiled egg', nameBn: 'সেদ্ধ ডিম', price: '30' })`, add:

```ts
  await addOptionGroup(manager, { nameEn: 'Spice level', nameBn: 'ঝাল', min: 0, max: 1 }) // no options: never shown
```

In "the dish sheet enforces required options and the cart survives a reload", replace:

```ts
  await expect(page.getByRole('status').filter({ hasText: 'Added to cart' })).toBeVisible()
```

with:

```ts
  await expect(page.getByRole('status').filter({ hasText: 'Added to cart' })).toBeVisible()
  await expect(page.getByRole('status').filter({ hasText: 'Added to cart' })).toHaveCount(0, { timeout: 6_000 })
```

and replace:

```ts
  await cart.getByRole('button', { name: 'Remove Chicken Biryani', exact: true }).click()
  await expect(cart.getByText('Your cart is empty.')).toBeVisible()
```

with:

```ts
  await cart.getByRole('button', { name: 'Remove Chicken Biryani', exact: true }).click()
  await expect(cart.getByText('Your cart is empty.')).toBeVisible()
  // the focused Remove button is gone: focus stays inside the dialog
  await expect(cart.getByRole('button', { name: 'Close', exact: true })).toBeFocused()
```

In "unavailable dishes cannot be added and drop out of a stored cart", after the first line `await page.goto(menuHref)`, add:

```ts
  // greyed out by colour, not by fading the whole card (its text keeps full contrast)
  await expect(page.getByRole('article', { name: 'Fish Curry', exact: true })).toHaveCSS('opacity', '1')
```

Replace the whole test "the dish sheet is a real modal: focus moves in, Escape closes and focus returns" with:

```ts
test('the dish sheet is a real modal: focus moves in, the page stays put, Escape closes and focus returns', async ({ page }) => {
  await page.goto(menuHref)
  const addDish = page.getByRole('button', { name: 'Add Chicken Biryani', exact: true })
  await addDish.click()
  const sheet = page.getByRole('dialog', { name: 'Chicken Biryani' })
  await expect(sheet).toBeVisible()
  await expect(sheet.locator(':focus')).toHaveCount(1)
  expect(await page.evaluate(() => document.documentElement.style.overflow)).toBe('hidden')

  // a stray tap on the backdrop keeps what was picked
  await sheet.getByRole('radio', { name: 'Large', exact: true }).check()
  await page.mouse.click(5, 5)
  await expect(sheet).toBeVisible()
  await expect(sheet.getByRole('radio', { name: 'Large', exact: true })).toBeChecked()

  await page.keyboard.press('Escape')
  await expect(sheet).toHaveCount(0)
  await expect(addDish).toBeFocused()
  expect(await page.evaluate(() => document.documentElement.style.overflow)).toBe('')
})

test('the dish sheet works in Bangla', async ({ browser }) => {
  const context = await browser.newContext({ locale: 'bn-BD' })
  const page = await context.newPage()
  await page.goto(menuHref)
  await page.getByRole('button', { name: 'চিকেন বিরিয়ানি যোগ করুন', exact: true }).click()
  const sheet = page.getByRole('dialog', { name: 'চিকেন বিরিয়ানি' })
  const size = sheet.getByRole('group', { name: /^সাইজ/ })
  await expect(size).toContainText('আবশ্যক · 1টি বেছে নিন')
  await expect(sheet.getByRole('group', { name: /^অতিরিক্ত/ })).toContainText('ঐচ্ছিক · সর্বোচ্চ 2টি')
  await expect(sheet.getByRole('group', { name: /^ঝাল/ })).toHaveCount(0) // a group without options is left out

  const addButton = sheet.getByRole('button', { name: /^কার্টে যোগ করুন/ })
  await expect(addButton).toHaveText('কার্টে যোগ করুন · ৳ 250')
  await addButton.click()
  await expect(sheet.getByRole('alert')).toHaveText('সাইজ: একটি বেছে নিন')
  await size.getByRole('radio', { name: 'বড়', exact: true }).check()
  await sheet.getByRole('checkbox', { name: 'রায়তা', exact: true }).check()
  await expect(addButton).toHaveText('কার্টে যোগ করুন · ৳ 320')
  await sheet.getByLabel('রান্নাঘরের জন্য নোট (ঐচ্ছিক)').fill('কম ঝাল')
  await addButton.click()
  await expect(page.getByRole('status').filter({ hasText: 'কার্টে যোগ হয়েছে' })).toBeVisible()

  const viewCart = page.getByRole('button', { name: /^কার্ট দেখুন/ })
  await expect(viewCart).toHaveText('কার্ট দেখুন · 1টি আইটেম · ৳ 320')
  await viewCart.click()
  const cart = page.getByRole('dialog', { name: 'আপনার কার্ট' })
  const line = cart.getByRole('listitem', { name: 'চিকেন বিরিয়ানি', exact: true })
  await expect(line).toContainText('বড়, রায়তা')
  await expect(line).toContainText('নোট: কম ঝাল')
  await expect(cart.getByRole('button', { name: 'অর্ডার দিন', exact: true })).toBeEnabled()
  await context.close()
})
```

(The pausing test stays last in the file.)

- [ ] **Step 2: Run it to verify it fails**

Run: `npm run test:e2e -- e2e/customer-menu.spec.ts --workers=1`
Expected: FAIL — "Added to cart" never disappears; the Close button is not focused after the cart empties; Fish Curry's opacity is `0.5`; the page overflow is `''` while the sheet is open; the empty `ঝাল` group is rendered.

- [ ] **Step 3: Scroll lock and optional backdrop close**

`src/app/t/[qrCode]/use-modal-dialog.ts` (full file):

```ts
import { useEffect, useRef, type MouseEvent, type SyntheticEvent } from 'react'

type Options = {
  /** Close when the backdrop is clicked. Off for sheets where a stray tap would throw away choices. */
  closeOnBackdrop?: boolean
}

/**
 * Drives a native <dialog> as a modal: showModal() gives focus containment and an inert background,
 * the page behind stops scrolling, Escape (and backdrop clicks unless turned off) call onClose, and focus
 * returns to the opener (passed in, because iOS Safari does not focus buttons on tap) when it unmounts.
 */
export function useModalDialog(
  onClose: () => void,
  opener: HTMLElement | null,
  { closeOnBackdrop = true }: Options = {},
) {
  const ref = useRef<HTMLDialogElement>(null)

  useEffect(() => {
    const dialog = ref.current
    if (!dialog) return
    if (!dialog.open) dialog.showModal()
    // iOS scrolls the page behind a modal through its backdrop: lock it while the dialog is open.
    const root = document.documentElement
    const previousOverflow = root.style.overflow
    root.style.overflow = 'hidden'
    return () => {
      root.style.overflow = previousOverflow
      if (dialog.open) dialog.close()
      if (opener?.isConnected) opener.focus()
    }
    // The opener is fixed for the dialog's lifetime (it mounts when opened), so run once.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  return {
    ref,
    onCancel: (event: SyntheticEvent<HTMLDialogElement>) => {
      event.preventDefault() // let React unmount it instead of the browser closing it
      onClose()
    },
    // The dialog element fills the screen as the backdrop; a click on it (not its content) closes.
    onClick: (event: MouseEvent<HTMLDialogElement>) => {
      if (closeOnBackdrop && event.target === event.currentTarget) onClose()
    },
  }
}
```

- [ ] **Step 4: Dish sheet — no backdrop discard, no empty groups**

In `src/app/t/[qrCode]/dish-sheet.tsx` replace:

```tsx
  const modal = useModalDialog(onClose, opener)
```

with:

```tsx
  const modal = useModalDialog(onClose, opener, { closeOnBackdrop: false })
```

replace:

```tsx
  const chosenIds = item.groups.flatMap((group) => selection[group.id] ?? [])
```

with:

```tsx
  const chosenIds = item.groups.flatMap((group) => selection[group.id] ?? [])
  // A group the manager has not given options yet has nothing to choose (an empty required group makes
  // the dish unorderable, so it never opens here).
  const visibleGroups = item.groups.filter((group) => group.options.length > 0)
```

and replace:

```tsx
          {item.groups.map((group) => {
```

with:

```tsx
          {visibleGroups.map((group) => {
```

- [ ] **Step 5: Cart focus fallback**

In `src/app/t/[qrCode]/cart-panel.tsx` replace:

```tsx
import { useRef } from 'react'
```

with:

```tsx
import { useEffect, useRef } from 'react'
```

and replace:

```tsx
  const empty = lines.length === 0
```

with:

```tsx
  const empty = lines.length === 0

  // Removing the last line unmounts the focused Remove button: keep focus inside the dialog.
  useEffect(() => {
    if (empty) closeRef.current?.focus()
  }, [empty])
```

- [ ] **Step 6: Menu view — self-clearing status, sold-out styling**

In `src/app/t/[qrCode]/menu-view.tsx`:

Replace:

```tsx
import { useState } from 'react'
```

with:

```tsx
import { useEffect, useState } from 'react'
```

Replace:

```tsx
export type MenuViewProps = { menu: CustomerMenu; lang: Lang; qrCode: string }
```

with:

```tsx
export type MenuViewProps = { menu: CustomerMenu; lang: Lang; qrCode: string }

const ADDED_MS = 3000
```

Replace:

```tsx
  const [added, setAdded] = useState(false)
```

with:

```tsx
  // Bumped on every add; 0 = nothing to announce. Cleared again after 3 s.
  const [added, setAdded] = useState(0)
```

Replace:

```tsx
  const canOrder = !menu.restaurant.orderingPaused
```

with:

```tsx
  useEffect(() => {
    if (added === 0) return
    const timer = setTimeout(() => setAdded(0), ADDED_MS)
    return () => clearTimeout(timer)
  }, [added])

  const canOrder = !menu.restaurant.orderingPaused
```

Replace the bottom bar:

```tsx
      {cart.count > 0 && (
        <div className="fixed inset-x-0 bottom-0 z-20 border-t bg-background p-3">
          <div className="mx-auto flex max-w-2xl items-center gap-3">
            {added && <p role="status" className="text-sm text-green-700">{t.added}</p>}
            <button
              type="button"
              className="btn ml-auto"
              onClick={(event) => {
                setOpener(event.currentTarget)
                setCartOpen(true)
                setAdded(false)
              }}
            >
```

with:

```tsx
      {/* A live region must exist before its text changes to be announced, so it is always rendered. */}
      <p role="status" className="pointer-events-none fixed inset-x-0 bottom-20 z-20 flex justify-center">
        {added > 0 && <span className="rounded-full bg-green-700 px-3 py-1 text-sm text-white shadow">{t.added}</span>}
      </p>

      {cart.count > 0 && (
        <div className="fixed inset-x-0 bottom-0 z-20 border-t bg-background p-3">
          <div className="mx-auto flex max-w-2xl items-center gap-3">
            <button
              type="button"
              className="btn ml-auto"
              onClick={(event) => {
                setOpener(event.currentTarget)
                setCartOpen(true)
                setAdded(0)
              }}
            >
```

Replace, in the `DishSheet` `onAdd` handler:

```tsx
            setAdded(true)
```

with:

```tsx
            setAdded((count) => count + 1)
```

Replace the `DishCard` card, photo and label markup:

```tsx
    <article aria-labelledby={headingId} className={`flex gap-3 rounded-lg border p-3 ${orderable ? '' : 'opacity-50'}`}>
      {item.photoPath && (
        <Image
          src={publicImageUrl(item.photoPath)}
          alt=""
          width={96}
          height={96}
          className="h-24 w-24 shrink-0 rounded-md object-cover"
        />
      )}
```

with:

```tsx
    <article
      aria-labelledby={headingId}
      className={`flex gap-3 rounded-lg border p-3 ${orderable ? '' : 'border-dashed bg-neutral-500/10'}`}
    >
      {item.photoPath && (
        <Image
          src={publicImageUrl(item.photoPath)}
          alt=""
          width={96}
          height={96}
          className={`h-24 w-24 shrink-0 rounded-md object-cover ${orderable ? '' : 'grayscale'}`}
        />
      )}
```

and:

```tsx
            <p className="ml-auto text-sm font-medium">{t.unavailableToday}</p>
```

with:

```tsx
            <p className="ml-auto rounded-full bg-neutral-500/15 px-2 py-0.5 text-sm font-medium">{t.unavailableToday}</p>
```

- [ ] **Step 7: Run the customer specs to verify they pass**

Run: `npm run test:e2e -- e2e/customer-menu.spec.ts e2e/checkout.spec.ts --workers=1`
Expected: PASS — 10 passed (customer-menu 7, checkout 3).

- [ ] **Step 8: Lint and types**

Run: `npx tsc --noEmit && npm run lint`
Expected: no errors.

- [ ] **Step 9: Commit**

```bash
git add "src/app/t/[qrCode]" e2e/customer-menu.spec.ts
git commit -m "fix: polish the customer menu: clearer sold-out cards, self-clearing status, steadier dialogs" -m "Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
```

---

### Task 12: Docs and full verification

**Files:**
- Modify: `README.md` (Ordering section)

- [ ] **Step 1: Document ordering**

Append to `README.md`:

```markdown
## Ordering

- Customers place orders through the `placeOrder` server action. It reads the menu with `get_menu_by_qr`, prices every line in TypeScript (`src/lib/orders/build.ts`) and calls `place_order` with the **service role** (`createAdminClient()`), the only role allowed to execute it. Client-sent prices are never read.
- `place_order` locks the table, opens the table's tab if none is open, returns the same order for a repeated `request_id`, and refuses more than 5 orders per tab in 10 minutes or two orders within 15 seconds.
- Staff change orders only through role-checked RPCs (`accept_order`, `reject_order`, `mark_order_ready`, `mark_order_served`, `confirm_order`, `close_session`, `set_dish_available`); `orders`, `order_items` and `table_sessions` are read-only for signed-in staff and invisible to anon.
- `npm run db:push` adds `orders` and `table_sessions` to the `supabase_realtime` publication; the kitchen board and live tables subscribe to them (RLS decides who receives what) and re-render from the server. Customers' My table page polls every 5 seconds.
- Anyone holding a table's QR code sees that table's open tab (the printed code is the secret); regenerate a table's code if a printout leaks.
```

- [ ] **Step 2: Run every suite**

```bash
npm run db:push
npm test
npm run test:db
npm run test:e2e -- --workers=1
```

Expected:
- `db:push`: `Remote database is up to date.`
- Unit: 24 files, 301 tests PASS.
- pgTAP: `foundation_rls.test.sql` 56 ok, `menu_rls.test.sql` 45 ok, `ordering_rls.test.sql` 27 ok, `ordering_rpc.test.sql` 79 ok, `RESULT: PASS`.
- Playwright: 41 passed across 10 specs (auth 4, qr-print 1, settings 3, staff 4, tables 6, menu 6, customer-menu 7, checkout 3, kitchen 4, live-tables 3).

- [ ] **Step 3: Lint, type-check and build**

```bash
npm run lint
npx tsc --noEmit
npm run build
```

Expected: no errors; the build lists `/app/kitchen`, `/app/live`, `/t/[qrCode]` and `/t/[qrCode]/table` as dynamic (`ƒ`) routes.

- [ ] **Step 4: Confirm the secret key stays where it belongs**

Run: `grep -rln "SUPABASE_SECRET_KEY\|createAdminClient" src`
Expected: exactly `src/lib/supabase/admin.ts`, `src/app/app/staff/actions.ts` and `src/app/t/[qrCode]/order-actions.ts`.

Run: `grep -rn "from('orders')\|from('order_items')\|from('table_sessions')" src`
Expected: no output (orders are only read through `get_open_tabs` / `get_tab_by_qr` and written through RPCs).

- [ ] **Step 5: Manual smoke test on a phone and a tablet**

With `npm run dev -- -H 0.0.0.0` running and `NEXT_PUBLIC_SITE_URL=http://<your-mac-LAN-IP>:3000` in `.env.local` (restart after changing it): sign in as a kitchen account on a tablet (`/app/kitchen`, tap **Enable sound**) and as a waiter on a phone (`/app/live`). Scan a printed QR card with another phone and order two dishes. Expected: the kitchen chimes and shows the ticket within a second or two; accepting with −5 starts a countdown on the customer's My table that ticks every second and never goes negative; **Mark ready** moves it to Ready on the board and on the customer's step bar; the waiter serves it and **Mark paid & close table** asks for confirmation, removes the table and shows "Your bill is settled. Thank you!" to the customer; scanning again starts Round 1 of a new tab. Toggle a dish sold out from the kitchen and see it greyed out (not faded) on the customer menu. Restore `NEXT_PUBLIC_SITE_URL=http://localhost:3000` afterwards (the e2e suite needs it).

- [ ] **Step 6: Commit**

```bash
git add README.md
git commit -m "docs: document ordering, rate limits and realtime" -m "Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
```

If any check in Steps 2–5 needed a fix, commit it separately:

```bash
git add -A
git commit -m "chore: plan 3 verification fixes" -m "Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
```
