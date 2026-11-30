# Waiter Orders, Takeaway and Kitchen Tickets Implementation Plan (Bangladesh launch, part 3 of 7)

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Waiters and managers take orders on Live tables (any table, open tab or not) from a staff menu picker that goes straight to the kitchen; takeaway parcels exist as their own tab kind with daily parcel numbers, opened by staff (**New takeaway**) or by guests scanning a per-restaurant **Takeaway QR**; and kitchen tickets print on receipt printers, once per order across all stations, plus on demand.

**Architecture:** One migration adds `table_sessions.kind` (`table` / `takeaway`) with the parcel columns, `orders.placed_by` and the ticket-claim columns, `restaurants.takeaway_qr_code`, and the RPCs. Staff orders are priced **in SQL** from dish and option ids (`public.priced_order_lines`), because `place_staff_order` is callable with the staff member's own session; the server action still runs the shared TypeScript `buildOrder` first so the picker shows the same per-line problems as the guest cart. Counter-QR orders go through a service-role RPC like `place_order`. Kitchen tickets are a `ReceiptDoc` built in the browser from the board's own data (`kitchenTicket`), printed with part 2's raster/Bluetooth path or the in-page portal + `window.print()` (never a new tab or a print route); `claim_kitchen_ticket` decides which station prints an order.

**Tech Stack:** Next.js 16 App Router (server actions, server components), React 19, TypeScript, Tailwind v4, Supabase Postgres (RLS, `security definer` RPCs, pg_cron), zod 4, Vitest, pgTAP, Playwright, Web Bluetooth.

**Spec:** `docs/superpowers/specs/2026-11-29-staff-orders-takeaway-tickets-design.md`. Decisions made while planning (Task 1 writes them into the spec):
1. **Staff-order prices come from SQL.** `place_staff_order` is executable by `authenticated` (it must check the caller with `acting_staff_id`), so it never trusts prices: it takes `{itemId, optionIds, qty, note}` and builds names, prices and option snapshots from the menu tables, checking availability and every option group's min/max. The action runs the shared `buildOrder` first only for friendly per-line messages.
2. **A parcel can be paid while it is still in the kitchen.** `pay_bill` skips the "every order served" rule for takeaway tabs and closes a parcel only once it is also handed over. A paid parcel takes no more orders (`already_paid`) and its rounds can no longer be rejected (`parcel_paid`), so the stored bill always matches what was made.
3. **Labels.** Where one short code is needed (tab badge, kitchen tile, overview table, push), a parcel is `P7`; everywhere a name is shown it is "Parcel #7 · Rahim" ("পার্সেল #7 · Rahim").
4. **Counter-QR abuse guard ("limited per browser").** The browser gets an http-only device cookie; per restaurant a browser may open a new parcel at most every 30 seconds and hold at most 3 open parcels; a restaurant accepts at most 30 counter parcels per 10 minutes. Counter orders follow the restaurant's "Confirm first order" setting exactly like table orders.
5. **A counter parcel is one order.** Ordering more means scanning again (a new parcel). Staff can add rounds to any unpaid parcel with **Take order**.
6. **Stations print orders that are in New or Preparing, placed in the last 30 minutes and not printed yet**, oldest first; `claim_kitchen_ticket` refuses anything else. Orders waiting for a waiter's confirmation print once confirmed (they reach New then).
7. **No-shows.** "Close without payment" on a parcel with something to pay is manager-only with a reason (like walk-outs) and cancels rounds still in the kitchen; an empty parcel closes with the existing "Close without payment". The 12-hour automatic close counts from when the parcel was opened and never touches a paid parcel.
8. **Pickup time** is a clock time today in Asia/Dhaka (`HH:MM`); **customer phone** is optional, 6–20 characters of digits, spaces, `+` and `-`.

## Global Constraints

- Money is integer **poisha** everywhere (`bigint` in SQL, `number` in TS); never floats for money. Display with `formatTaka` (`src/lib/money.ts`), English digits in both languages.
- Security: RLS on every new table (`enable row level security`, `revoke all ... from public, anon, authenticated` where nobody reads it directly). Every new RPC is `security definer set search_path = ''`, then `revoke execute ... from public, anon` (and from `authenticated, service_role` for internal helpers) and grants exactly the roles listed in its task. Staff RPCs check the caller with `public.acting_staff_id(p_restaurant_id, array[...]::public.staff_role[])` (suspension-aware: inactive staff and suspended or closed restaurants are refused with `42501`).
- Restaurant SELECT/UPDATE for `authenticated` is **column-level** (migrations `20261130000110`, `20261202000110`, `20261203000100`): every new `restaurants` column staff read needs `grant select (col)`, and every column managers write needs `grant update (col)`. `anon` has no grant on new columns.
- Prices never come from a browser: guest orders are priced by the server action (`place_order` / `place_takeaway_order` are `service_role` only); staff orders are priced inside `place_staff_order` (decision 1).
- Writes a double tap could duplicate are idempotent by a client-made request id: `place_staff_order` and `place_takeaway_order` return the existing order for a known `request_id`; `pay_bill` already does.
- Roles: managers and waiters take orders, hand over and pay parcels; kitchen staff cannot take orders. Kitchen and managers claim and print tickets. Only managers close a parcel that has something to pay without payment.
- Staff texts in English and Bangla (part 1's system): every new `.tsx` under `src/app/app` goes in `GUARDED` (`tests/unit/staff-no-english.test.ts`; its completeness test fails otherwise); every new English server message gets a Bangla entry in `src/lib/i18n/staff/messages.ts` (`tests/unit/staff-messages.test.ts` fails otherwise; new `src/lib` files with messages are added to its `SOURCES`); Bangla dictionaries are typed against English (`StaffText['area']`); English digits; polite আপনি forms. Guest texts go in the customer dictionary in `src/lib/i18n.ts` (both languages).
- Bangla terms for this part: Take order অর্ডার নিন · Parcel পার্সেল · Takeaway টেকঅ্যাওয়ে · New takeaway নতুন টেকঅ্যাওয়ে · Handed over হাতে দেওয়া হয়েছে · Customer name গ্রাহকের নাম · Pickup time নেওয়ার সময় · Kitchen ticket কিচেন টিকেট · Print ticket টিকেট প্রিন্ট করুন · Print again আবার প্রিন্ট করুন · Free tables খালি টেবিল · Counter কাউন্টার.
- The customer menu stays fast: guest pages (`src/app/t`, `src/app/p`) must not import staff dictionaries or `src/components/staff-text.tsx`.
- Browser printing happens in the same page through the off-screen portal and `window.print()` (`src/app/app/bills/use-in-page-print.tsx` after Task 9); never a new tab or a separate print route.
- Code style: single quotes, no semicolons; Prettier only on `src/lib/supabase/database.types.ts`. Commits path-limited: `git add <paths> && git commit -m "<msg>" -m "Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>" -- <paths>`. Never `git add -A`. Do not switch branches, merge or push.
- Only Task 1 runs `npm run db:push` / `npm run db:types`. Never edit an applied migration (anything up to `20261203000140`); this part's migration is `20261204000100`.
- Never read `.env.local` or print keys. No test calls a real AI or payment provider. The dev server on :3000 runs with `SERVDECK_FAKE_AI=1` and must not be killed (Playwright reuses it).
- Baselines that must keep passing: unit **1602** tests (`npx vitest run`), pgTAP all PASS (`npm run test:db`), `npx tsc --noEmit -p .` and `npx eslint` clean, e2e all pass (`caffeinate -i npx playwright test --workers=1`; always `--workers=1`; the kitchen/overview/help-calls/live-tables/kitchen-tickets realtime specs flake occasionally: re-run a failing spec alone before calling a failure real).

## File Structure

| File | Responsibility |
|---|---|
| `supabase/migrations/20261204000100_staff_orders_takeaway.sql` | Tab kinds and parcel columns, parcel counters, `orders.placed_by` + ticket columns, `restaurants.takeaway_qr_code`, menu JSON helper, staff/counter menus, `priced_order_lines`, `place_staff_order`, `place_takeaway_order`, parcel RPCs, 12-hour close + cron, `claim_kitchen_ticket`, and the replaced readers/`pay_bill`/`reject_order` |
| `supabase/tests/staff_orders.test.sql`, `takeaway.test.sql`, `kitchen_tickets.test.sql` | pgTAP for all of the above |
| `src/lib/orders/schemas.ts` | `TAB_KINDS`, `parcelSchema`, tab/order fields for kind, parcel, placed-by, ticket printed |
| `src/lib/orders/labels.ts` | `tabName()` — "Table T4" / "Parcel #7 · Rahim" |
| `src/lib/orders/staff-order.ts` | Staff order target + customer validation, `targetArgs()` |
| `src/lib/orders/parcels.ts` | `parcelState`, `sortParcels` (staff), `parcelSnapshotSchema`, `parcelStage` (guest) |
| `src/lib/i18n/staff/{en,bn}/{takeOrder,takeaway,tickets}.ts` | Staff texts for this part |
| `src/app/app/orders/staff-order-actions.ts` | `loadStaffMenu`, `placeStaffOrder` |
| `src/app/app/live/take-order.tsx`, `staff-dish-form.tsx`, `free-tables.tsx` | The staff menu picker and Take order |
| `src/app/app/live/takeaway-section.tsx`, `parcel-card.tsx` | Takeaway list, New takeaway, Handed over, no-show close |
| `src/app/app/tables/takeaway-qr-card.tsx`, `regenerate-takeaway-qr.tsx` | Counter QR on the Tables page |
| `src/app/t/[qrCode]/counter-actions.ts`, `src/app/p/[code]/page.tsx`, `last-parcel-link.tsx`, `src/app/p/[code]/[token]/page.tsx`, `parcel-status.tsx` | Guest counter ordering and the parcel status page |
| `src/lib/print/ticket.ts` | `kitchenTicket()` → `ReceiptDoc` |
| `src/app/app/bills/use-in-page-print.tsx` | The shared in-page print portal (bills and tickets) |
| `src/app/app/kitchen/use-ticket-printer.tsx`, `print-ticket-button.tsx`, `ticket-station.tsx` | Ticket printing, Print ticket, printer station mode |
| `src/lib/print/station-settings.ts`, `station-queue.ts` | Station settings on this device; which tickets to claim |
| `e2e/staff-orders.spec.ts`, `e2e/takeaway.spec.ts`, `e2e/kitchen-tickets.spec.ts` | End to end |

---

### Task 1: Database: tab kinds, staff orders, takeaway, counter QR and ticket claims

**Files:**
- Create: `supabase/migrations/20261204000100_staff_orders_takeaway.sql`, `supabase/tests/staff_orders.test.sql`, `supabase/tests/takeaway.test.sql`, `supabase/tests/kitchen_tickets.test.sql`
- Modify: `src/lib/supabase/database.types.ts` (generated), `docs/superpowers/specs/2026-11-29-staff-orders-takeaway-tickets-design.md` (the planning decisions)

**Interfaces:**
- Consumes: `public.acting_staff_id(uuid, staff_role[])`, `public.join_or_open_tab(uuid, uuid)`, `public.order_json(uuid)`, `public.bill_figures(uuid)`, `public.payment_methods_of(uuid)`, the `orders_assign_order_no` trigger (assigns `order_no` when it is not given), `cron.schedule` (pg_cron, `20261129000130`).
- Produces (all `security definer set search_path = ''`):
  - Enum `public.tab_kind ('table','takeaway')`. `public.table_sessions`: `table_id` nullable; `kind tab_kind`, `parcel_no int`, `parcel_day date`, `customer_name text`, `customer_phone text`, `pickup_at timestamptz`, `handed_over_at timestamptz`, `guest_token uuid unique`, `guest_device uuid`.
  - `public.orders`: `placed_by uuid` (staff, null for guests), `ticket_printed_at timestamptz`, `ticket_printed_by text`.
  - `public.restaurants.takeaway_qr_code text` (32 hex, unique; select + update granted to `authenticated`).
  - `get_staff_menu(p_restaurant_id uuid) returns jsonb` (waiters, managers): same shape as `get_menu_by_qr` with `"table": null`.
  - `get_menu_by_counter_qr(p_code text) returns jsonb` (anon, authenticated): same shape, `"table": null`; null unless the restaurant is active.
  - `get_counter_by_qr(p_code text) returns table (restaurant_name text, restaurant_status restaurant_status)` (anon, authenticated).
  - `place_staff_order(p_restaurant_id uuid, p_request_id uuid, p_lines jsonb, p_table_id uuid default null, p_session_id uuid default null, p_customer_name text default null, p_customer_phone text default null, p_pickup_time text default null) returns jsonb` (waiters, managers) → `{orderId, orderNo, status: 'placed', sessionId, duplicate}`. Exactly one target: a table (joins or opens its tab), an open tab, or a new takeaway (customer name given). `p_lines = [{itemId, optionIds, qty, note}]`.
  - `place_takeaway_order(p_code text, p_request_id uuid, p_device uuid, p_name text, p_phone text, p_lines jsonb) returns jsonb` (service_role) → `{orderId, orderNo, status, duplicate, parcelNo, token}`.
  - `get_parcel_by_token(p_token uuid) returns jsonb` (anon, authenticated) → `{now, restaurant: {name, logoPath}, parcel: {no, customerName, status, paid, handedOverAt, openedAt, orders: [order_json]}}` or null.
  - `hand_over_parcel(p_session_id uuid) returns jsonb` (waiters, managers) → `{closed boolean, billNo bigint|null}`.
  - `close_parcel_unpaid(p_session_id uuid, p_reason text) returns void` (managers).
  - `claim_kitchen_ticket(p_order_id uuid, p_device_id text) returns boolean` (kitchen, managers).
  - `get_open_tabs` adds `kind`, `parcel: {no, customerName, customerPhone, pickupAt, handedOverAt, fromCounter, billNo} | null`, and per order `placedByName`, `ticketPrintedAt`; `tableLabel` is `P<no>` for a parcel. `order_push_context` adds `parcelNo`. `get_bill_for_print` adds `kind`, `parcel: {no, customerName} | null`. `get_today_overview.closedTabs[]` adds `kind`, `parcelNo`, `customerName`.
  - Errors (`raise exception '<code>'`): `invalid_lines` (22023), `invalid_target` (22023), `invalid_device` (22023), `item_unavailable` (detail = dish id), `item_options_changed` (detail = dish id), `ordering_paused`, `table_inactive`, `tab_not_found` (P0002), `tab_not_open`, `already_paid` (detail = bill number), `invalid_customer`, `too_soon`, `rate_limited`, `request_conflict`, `not_a_parcel`, `parcel_not_ready`, `parcel_paid`, `invalid_walkout_reason`, `order_not_found` (P0002), `not_allowed` (42501).

- [ ] **Step 1: Write the staff-order pgTAP test**

`supabase/tests/staff_orders.test.sql`:

```sql
begin;
create extension if not exists pgtap with schema extensions;
select plan(33);

-- Runs a statement and returns 'sqlstate:message:detail' (or 'ok'), so one assertion can check an error's detail.
create function pg_temp.err_of(p_sql text) returns text
language plpgsql as $$
declare
  v_state text;
  v_message text;
  v_detail text;
begin
  execute p_sql;
  return 'ok';
exception when others then
  get stacked diagnostics v_state = returned_sqlstate, v_message = message_text, v_detail = pg_exception_detail;
  return v_state || ':' || v_message || ':' || coalesce(v_detail, '');
end
$$;

-- Fixtures (run as postgres, which bypasses RLS)
insert into auth.users (id, email) values
  ('f3000000-0000-0000-0000-0000000000a1', 'l3so-mira@example.com'),
  ('f3000000-0000-0000-0000-0000000000a2', 'l3so-wasim@example.com'),
  ('f3000000-0000-0000-0000-0000000000a3', 'l3so-kabir@example.com'),
  ('f3000000-0000-0000-0000-0000000000b1', 'l3so-bari@example.com');
insert into public.restaurants (id, name, slug) values
  ('f3f3f3f3-0000-0000-0000-000000000001', 'L3 Orders Alpha', 'l3so-alpha-test'),
  ('f3f3f3f3-0000-0000-0000-000000000002', 'L3 Orders Beta', 'l3so-beta-test');
update public.restaurants set max_tables = 30, max_staff = 15, max_dishes = 50
where id in ('f3f3f3f3-0000-0000-0000-000000000001', 'f3f3f3f3-0000-0000-0000-000000000002');
insert into public.staff (id, restaurant_id, user_id, name, role, phone, is_owner) values
  ('f3100000-0000-0000-0000-0000000000a1', 'f3f3f3f3-0000-0000-0000-000000000001', 'f3000000-0000-0000-0000-0000000000a1', 'Orders Mira', 'manager', null, true),
  ('f3100000-0000-0000-0000-0000000000a2', 'f3f3f3f3-0000-0000-0000-000000000001', 'f3000000-0000-0000-0000-0000000000a2', 'Orders Wasim', 'waiter', '+8801977130002', false),
  ('f3100000-0000-0000-0000-0000000000a3', 'f3f3f3f3-0000-0000-0000-000000000001', 'f3000000-0000-0000-0000-0000000000a3', 'Orders Kabir', 'kitchen', '+8801977130003', false),
  ('f3100000-0000-0000-0000-0000000000b1', 'f3f3f3f3-0000-0000-0000-000000000002', 'f3000000-0000-0000-0000-0000000000b1', 'Orders Bari', 'manager', null, true);
insert into public.tables (id, restaurant_id, label, qr_code, active) values
  ('f3400000-0000-0000-0000-000000000001', 'f3f3f3f3-0000-0000-0000-000000000001', 'A1', 'f3f3f3f3f3f3f3f3f3f3f3f3f3f30001', true),
  ('f3400000-0000-0000-0000-000000000002', 'f3f3f3f3-0000-0000-0000-000000000001', 'A2', 'f3f3f3f3f3f3f3f3f3f3f3f3f3f30002', false),
  ('f3400000-0000-0000-0000-000000000003', 'f3f3f3f3-0000-0000-0000-000000000002', 'B1', 'f3f3f3f3f3f3f3f3f3f3f3f3f3f30003', true);
insert into public.menu_categories (id, restaurant_id, name_en) values
  ('f3700000-0000-0000-0000-000000000001', 'f3f3f3f3-0000-0000-0000-000000000001', 'Mains'),
  ('f3700000-0000-0000-0000-000000000002', 'f3f3f3f3-0000-0000-0000-000000000002', 'Mains');
-- I1 Kacchi ৳ 350, I2 Lassi sold out, I3 Burger ৳ 200 with Size (1 of Regular/Large +৳ 50) and Extras (0–2 of
-- Cheese +৳ 30, Egg +৳ 20, Bacon +৳ 40); I4 is Beta's.
insert into public.menu_items (id, restaurant_id, category_id, name_en, name_bn, price, available) values
  ('f3710000-0000-0000-0000-000000000001', 'f3f3f3f3-0000-0000-0000-000000000001', 'f3700000-0000-0000-0000-000000000001', 'Kacchi', 'কাচ্চি', 35000, true),
  ('f3710000-0000-0000-0000-000000000002', 'f3f3f3f3-0000-0000-0000-000000000001', 'f3700000-0000-0000-0000-000000000001', 'Lassi', '', 12000, false),
  ('f3710000-0000-0000-0000-000000000003', 'f3f3f3f3-0000-0000-0000-000000000001', 'f3700000-0000-0000-0000-000000000001', 'Burger', 'বার্গার', 20000, true),
  ('f3710000-0000-0000-0000-000000000004', 'f3f3f3f3-0000-0000-0000-000000000002', 'f3700000-0000-0000-0000-000000000002', 'Beta Tea', '', 3000, true);
insert into public.option_groups (id, restaurant_id, item_id, name_en, min_select, max_select, sort) values
  ('f3720000-0000-0000-0000-000000000001', 'f3f3f3f3-0000-0000-0000-000000000001', 'f3710000-0000-0000-0000-000000000003', 'Size', 1, 1, 0),
  ('f3720000-0000-0000-0000-000000000002', 'f3f3f3f3-0000-0000-0000-000000000001', 'f3710000-0000-0000-0000-000000000003', 'Extras', 0, 2, 1);
insert into public.options (id, restaurant_id, group_id, name_en, price_delta, sort) values
  ('f3730000-0000-0000-0000-000000000001', 'f3f3f3f3-0000-0000-0000-000000000001', 'f3720000-0000-0000-0000-000000000001', 'Regular', 0, 0),
  ('f3730000-0000-0000-0000-000000000002', 'f3f3f3f3-0000-0000-0000-000000000001', 'f3720000-0000-0000-0000-000000000001', 'Large', 5000, 1),
  ('f3730000-0000-0000-0000-000000000003', 'f3f3f3f3-0000-0000-0000-000000000001', 'f3720000-0000-0000-0000-000000000002', 'Cheese', 3000, 0),
  ('f3730000-0000-0000-0000-000000000004', 'f3f3f3f3-0000-0000-0000-000000000001', 'f3720000-0000-0000-0000-000000000002', 'Egg', 2000, 1),
  ('f3730000-0000-0000-0000-000000000005', 'f3f3f3f3-0000-0000-0000-000000000001', 'f3720000-0000-0000-0000-000000000002', 'Bacon', 4000, 2);

-- 1. Who may call what
select ok(
  has_function_privilege('authenticated', 'public.place_staff_order(uuid, uuid, jsonb, uuid, uuid, text, text, text)', 'execute')
    and not has_function_privilege('anon', 'public.place_staff_order(uuid, uuid, jsonb, uuid, uuid, text, text, text)', 'execute')
    and not has_function_privilege('authenticated', 'public.priced_order_lines(uuid, jsonb)', 'execute')
    and not has_function_privilege('authenticated', 'public.insert_order_lines(uuid, uuid, jsonb)', 'execute')
    and not has_function_privilege('authenticated', 'public.menu_categories_json(uuid)', 'execute')
    and not has_function_privilege('authenticated', 'public.place_takeaway_order(text, uuid, uuid, text, text, jsonb)', 'execute')
    and not has_function_privilege('anon', 'public.place_takeaway_order(text, uuid, uuid, text, text, jsonb)', 'execute')
    and has_function_privilege('service_role', 'public.place_takeaway_order(text, uuid, uuid, text, text, jsonb)', 'execute'),
  'staff place orders with their own session; pricing helpers are internal; counter orders go through the server');

-- 2. Kitchen staff cannot take orders
set local role authenticated;
set local request.jwt.claims to '{"sub":"f3000000-0000-0000-0000-0000000000a3","role":"authenticated"}';
select throws_ok(
  $$select public.place_staff_order('f3f3f3f3-0000-0000-0000-000000000001', 'f3900000-0000-0000-0000-000000000001',
    '[{"itemId":"f3710000-0000-0000-0000-000000000001","optionIds":[],"qty":1,"note":""}]',
    p_table_id => 'f3400000-0000-0000-0000-000000000001')$$,
  '42501', 'not_allowed', 'kitchen staff cannot take orders');

-- 3. A waiter takes an order for an empty table. A price sent by the caller is ignored.
set local request.jwt.claims to '{"sub":"f3000000-0000-0000-0000-0000000000a2","role":"authenticated"}';
select lives_ok(
  $$select public.place_staff_order('f3f3f3f3-0000-0000-0000-000000000001', 'f3900000-0000-0000-0000-000000000002',
    '[{"itemId":"f3710000-0000-0000-0000-000000000003","optionIds":["f3730000-0000-0000-0000-000000000003","f3730000-0000-0000-0000-000000000002"],"qty":2,"note":"  no onion  ","unitPrice":1}]',
    p_table_id => 'f3400000-0000-0000-0000-000000000001')$$,
  'a waiter takes an order for a table with no open tab');
reset role;
select is(
  (select total from public.orders where request_id = 'f3900000-0000-0000-0000-000000000002'),
  56000::bigint, 'prices come from the menu: (৳ 200 + ৳ 50 + ৳ 30) × 2');
select is(
  (select i.unit_price_snapshot || ':' || (select string_agg(x ->> 'nameEn', ',' order by ord)
     from jsonb_array_elements(i.options_snapshot) with ordinality e(x, ord)) || ':' || i.note || ':' || i.name_snapshot_bn
   from public.order_items i join public.orders o on o.id = i.order_id
   where o.request_id = 'f3900000-0000-0000-0000-000000000002'),
  '28000:Large,Cheese:no onion:বার্গার', 'names, options (menu order) and the trimmed note are snapshots from the menu');
select is(
  (select status::text || ':' || placed_by from public.orders where request_id = 'f3900000-0000-0000-0000-000000000002'),
  'placed:f3100000-0000-0000-0000-0000000000a2', 'a staff order goes straight to the kitchen and records who placed it');
select ok(
  (select s.kind = 'table' and s.table_id = 'f3400000-0000-0000-0000-000000000001' and s.confirmed_at is not null
   from public.table_sessions s join public.orders o on o.session_id = s.id
   where o.request_id = 'f3900000-0000-0000-0000-000000000002'),
  'it opened the table''s tab, already confirmed');

-- 4. Idempotency
set local role authenticated;
select is(
  public.place_staff_order('f3f3f3f3-0000-0000-0000-000000000001', 'f3900000-0000-0000-0000-000000000002',
    '[{"itemId":"f3710000-0000-0000-0000-000000000001","optionIds":[],"qty":1,"note":""}]',
    p_table_id => 'f3400000-0000-0000-0000-000000000001') ->> 'duplicate',
  'true', 'a repeated tap returns the order already placed');
set local request.jwt.claims to '{"sub":"f3000000-0000-0000-0000-0000000000a1","role":"authenticated"}';
select throws_ok(
  $$select public.place_staff_order('f3f3f3f3-0000-0000-0000-000000000001', 'f3900000-0000-0000-0000-000000000002',
    '[{"itemId":"f3710000-0000-0000-0000-000000000001","optionIds":[],"qty":1,"note":""}]',
    p_table_id => 'f3400000-0000-0000-0000-000000000001')$$,
  'P0001', 'request_conflict', 'another staff member cannot reuse a request id');
reset role;
select is((select count(*) from public.orders where request_id = 'f3900000-0000-0000-0000-000000000002'), 1::bigint,
  'one order for one request id');

-- 5. A guest who scans the table later joins the same tab (and goes straight to the kitchen: staff confirmed it)
update public.restaurants set confirm_first_order = true where id = 'f3f3f3f3-0000-0000-0000-000000000001';
update public.orders set placed_at = now() - interval '1 minute' where request_id = 'f3900000-0000-0000-0000-000000000002';
select public.place_order('f3f3f3f3f3f3f3f3f3f3f3f3f3f30001', 'f3900000-0000-0000-0000-000000000005',
  '[{"itemId":"f3710000-0000-0000-0000-000000000001","nameEn":"Kacchi","nameBn":"কাচ্চি","unitPrice":35000,"qty":1,"note":"","options":[]}]');
select ok(
  (select g.session_id = s.session_id and g.status = 'placed'
   from public.orders g, public.orders s
   where g.request_id = 'f3900000-0000-0000-0000-000000000005' and s.request_id = 'f3900000-0000-0000-0000-000000000002'),
  'the guest''s order joins the waiter''s tab: one tab, one bill');
update public.restaurants set confirm_first_order = false where id = 'f3f3f3f3-0000-0000-0000-000000000001';

-- 6. Refusals, as the guest menu refuses (details checked as postgres with the waiter's claims)
set local request.jwt.claims to '{"sub":"f3000000-0000-0000-0000-0000000000a2","role":"authenticated"}';
set local role authenticated;
select throws_ok(
  $$select public.place_staff_order('f3f3f3f3-0000-0000-0000-000000000001', 'f3900000-0000-0000-0000-000000000006',
    '[{"itemId":"f3710000-0000-0000-0000-000000000002","optionIds":[],"qty":1,"note":""}]',
    p_table_id => 'f3400000-0000-0000-0000-000000000001')$$,
  'P0001', 'item_unavailable', 'a sold-out dish is refused');
reset role;
select is(pg_temp.err_of($$select public.place_staff_order('f3f3f3f3-0000-0000-0000-000000000001', 'f3900000-0000-0000-0000-000000000006',
    '[{"itemId":"f3710000-0000-0000-0000-000000000002","optionIds":[],"qty":1,"note":""}]',
    p_table_id => 'f3400000-0000-0000-0000-000000000001')$$),
  'P0001:item_unavailable:f3710000-0000-0000-0000-000000000002', 'the refusal names the sold-out dish');
select is(pg_temp.err_of($$select public.place_staff_order('f3f3f3f3-0000-0000-0000-000000000001', 'f3900000-0000-0000-0000-000000000007',
    '[{"itemId":"f3710000-0000-0000-0000-000000000003","optionIds":[],"qty":1,"note":""}]',
    p_table_id => 'f3400000-0000-0000-0000-000000000001')$$),
  'P0001:item_options_changed:f3710000-0000-0000-0000-000000000003', 'a required size missing is refused');
select is(pg_temp.err_of($$select public.place_staff_order('f3f3f3f3-0000-0000-0000-000000000001', 'f3900000-0000-0000-0000-000000000008',
    '[{"itemId":"f3710000-0000-0000-0000-000000000001","optionIds":["f3730000-0000-0000-0000-000000000001"],"qty":1,"note":""}]',
    p_table_id => 'f3400000-0000-0000-0000-000000000001')$$),
  'P0001:item_options_changed:f3710000-0000-0000-0000-000000000001', 'another dish''s option is refused');
select is(pg_temp.err_of($$select public.place_staff_order('f3f3f3f3-0000-0000-0000-000000000001', 'f3900000-0000-0000-0000-000000000009',
    '[{"itemId":"f3710000-0000-0000-0000-000000000003","optionIds":["f3730000-0000-0000-0000-000000000001","f3730000-0000-0000-0000-000000000003","f3730000-0000-0000-0000-000000000004","f3730000-0000-0000-0000-000000000005"],"qty":1,"note":""}]',
    p_table_id => 'f3400000-0000-0000-0000-000000000001')$$),
  'P0001:item_options_changed:f3710000-0000-0000-0000-000000000003', 'more extras than the group allows are refused');
select is(left(pg_temp.err_of($$select public.place_staff_order('f3f3f3f3-0000-0000-0000-000000000001', 'f3900000-0000-0000-0000-000000000010',
    '[{"itemId":"f3710000-0000-0000-0000-000000000001","optionIds":[],"qty":21,"note":""}]',
    p_table_id => 'f3400000-0000-0000-0000-000000000001')$$), 19),
  '22023:invalid_lines', 'more than 20 of a line is refused');
select is(left(pg_temp.err_of($$select public.place_staff_order('f3f3f3f3-0000-0000-0000-000000000001', 'f3900000-0000-0000-0000-000000000011',
    '[]', p_table_id => 'f3400000-0000-0000-0000-000000000001')$$), 19),
  '22023:invalid_lines', 'an empty order is refused');
update public.restaurants set ordering_paused = true where id = 'f3f3f3f3-0000-0000-0000-000000000001';
select is(pg_temp.err_of($$select public.place_staff_order('f3f3f3f3-0000-0000-0000-000000000001', 'f3900000-0000-0000-0000-000000000012',
    '[{"itemId":"f3710000-0000-0000-0000-000000000001","optionIds":[],"qty":1,"note":""}]',
    p_table_id => 'f3400000-0000-0000-0000-000000000001')$$),
  'P0001:ordering_paused:', 'paused ordering refuses staff orders too');
update public.restaurants set ordering_paused = false where id = 'f3f3f3f3-0000-0000-0000-000000000001';
select is(pg_temp.err_of($$select public.place_staff_order('f3f3f3f3-0000-0000-0000-000000000001', 'f3900000-0000-0000-0000-000000000013',
    '[{"itemId":"f3710000-0000-0000-0000-000000000001","optionIds":[],"qty":1,"note":""}]',
    p_table_id => 'f3400000-0000-0000-0000-000000000002')$$),
  'P0001:table_inactive:', 'a disabled table takes no orders');
select is(pg_temp.err_of($$select public.place_staff_order('f3f3f3f3-0000-0000-0000-000000000001', 'f3900000-0000-0000-0000-000000000014',
    '[{"itemId":"f3710000-0000-0000-0000-000000000001","optionIds":[],"qty":1,"note":""}]',
    p_table_id => 'f3400000-0000-0000-0000-000000000003')$$),
  'P0001:table_inactive:', 'another restaurant''s table is refused');
set local request.jwt.claims to '{"sub":"f3000000-0000-0000-0000-0000000000b1","role":"authenticated"}';
select is(pg_temp.err_of($$select public.place_staff_order('f3f3f3f3-0000-0000-0000-000000000001', 'f3900000-0000-0000-0000-000000000015',
    '[{"itemId":"f3710000-0000-0000-0000-000000000001","optionIds":[],"qty":1,"note":""}]',
    p_table_id => 'f3400000-0000-0000-0000-000000000001')$$),
  '42501:not_allowed:', 'another restaurant''s manager is refused');
set local request.jwt.claims to '{"sub":"f3000000-0000-0000-0000-0000000000a2","role":"authenticated"}';
select is(pg_temp.err_of($$select public.place_staff_order('f3f3f3f3-0000-0000-0000-000000000001', 'f3900000-0000-0000-0000-000000000016',
    '[{"itemId":"f3710000-0000-0000-0000-000000000001","optionIds":[],"qty":1,"note":""}]',
    p_table_id => 'f3400000-0000-0000-0000-000000000001', p_customer_name => 'Rahim')$$),
  '22023:invalid_target:', 'exactly one target');
select is(pg_temp.err_of($$select public.place_staff_order('f3f3f3f3-0000-0000-0000-000000000001', 'f3900000-0000-0000-0000-000000000017',
    '[{"itemId":"f3710000-0000-0000-0000-000000000001","optionIds":[],"qty":1,"note":""}]',
    p_customer_name => repeat('x', 61))$$),
  'P0001:invalid_customer:', 'a customer name over 60 characters is refused');

-- 7. Takeaway by staff: a parcel numbered for today, with the customer and a pickup time (Dhaka clock)
set local role authenticated;
select lives_ok(
  $$select public.place_staff_order('f3f3f3f3-0000-0000-0000-000000000001', 'f3900000-0000-0000-0000-000000000020',
    '[{"itemId":"f3710000-0000-0000-0000-000000000001","optionIds":[],"qty":1,"note":""}]',
    p_customer_name => ' Rahim ', p_customer_phone => '01712 345678', p_pickup_time => '18:30')$$,
  'a waiter opens a takeaway with its first order');
reset role;
select is(
  (select s.kind || ':' || s.parcel_no || ':' || s.customer_name || ':' || s.customer_phone || ':'
          || to_char(s.pickup_at at time zone 'Asia/Dhaka', 'HH24:MI') || ':' || (s.table_id is null)
   from public.table_sessions s join public.orders o on o.session_id = s.id
   where o.request_id = 'f3900000-0000-0000-0000-000000000020'),
  'takeaway:1:Rahim:01712 345678:18:30:true', 'parcel #1 has no table, the customer and the pickup time');
set local role authenticated;
select lives_ok(
  $$select public.place_staff_order('f3f3f3f3-0000-0000-0000-000000000001', 'f3900000-0000-0000-0000-000000000021',
    '[{"itemId":"f3710000-0000-0000-0000-000000000001","optionIds":[],"qty":1,"note":""}]',
    p_customer_name => 'Karim')$$,
  'a second takeaway');
reset role;
select is((select parcel_no from public.table_sessions where customer_name = 'Karim'
           and restaurant_id = 'f3f3f3f3-0000-0000-0000-000000000001'), 2, 'the next parcel is #2');

-- 8. The staff menu and the open tabs
set local role authenticated;
select is(
  (select jsonb_array_length(m -> 'categories') || ':' || (m -> 'table')::text || ':' || (m -> 'restaurant' ->> 'orderingPaused')
   from (select public.get_staff_menu('f3f3f3f3-0000-0000-0000-000000000001') m) x),
  '1:null:false', 'waiters read the whole menu, with no table');
set local request.jwt.claims to '{"sub":"f3000000-0000-0000-0000-0000000000a3","role":"authenticated"}';
select throws_ok($$select public.get_staff_menu('f3f3f3f3-0000-0000-0000-000000000001')$$, '42501', 'not_allowed',
  'kitchen staff do not take orders, so they get no picker menu');
set local request.jwt.claims to '{"sub":"f3000000-0000-0000-0000-0000000000a2","role":"authenticated"}';
select is(
  (select (t ->> 'kind') || ':' || (t ->> 'tableLabel') || ':' || (t -> 'parcel' ->> 'customerName') || ':'
          || (t -> 'parcel' ->> 'fromCounter') || ':' || (t -> 'orders' -> 0 ->> 'placedByName')
   from jsonb_array_elements(public.get_open_tabs('f3f3f3f3-0000-0000-0000-000000000001')) t
   where t ->> 'kind' = 'takeaway' and (t -> 'parcel' ->> 'no')::int = 1),
  'takeaway:P1:Rahim:false:Orders Wasim', 'open tabs carry the parcel and who placed each round');

-- 9. Another round on an open tab (the parcel)
select lives_ok(
  $$select public.place_staff_order('f3f3f3f3-0000-0000-0000-000000000001', 'f3900000-0000-0000-0000-000000000022',
    '[{"itemId":"f3710000-0000-0000-0000-000000000001","optionIds":[],"qty":1,"note":""}]',
    p_session_id => (select o.session_id from public.orders o where o.request_id = 'f3900000-0000-0000-0000-000000000020'))$$,
  'Take order adds a round to an open parcel');
reset role;
select is((select round_no from public.orders where request_id = 'f3900000-0000-0000-0000-000000000022'), 2,
  'it is round 2 of the parcel');

select * from finish();
rollback;
```

(33 assertions: count them before running; `select plan(33)` must match.)

- [ ] **Step 2: Write the takeaway pgTAP test**

`supabase/tests/takeaway.test.sql`:

```sql
begin;
create extension if not exists pgtap with schema extensions;
select plan(44);

-- Fixtures: R1 active with counter code ...c001, R2 suspended with ...c002.
insert into auth.users (id, email) values
  ('f4000000-0000-0000-0000-0000000000a1', 'l3ta-mira@example.com'),
  ('f4000000-0000-0000-0000-0000000000a2', 'l3ta-wasim@example.com'),
  ('f4000000-0000-0000-0000-0000000000a3', 'l3ta-kabir@example.com');
insert into public.restaurants (id, name, slug) values
  ('f4f4f4f4-0000-0000-0000-000000000001', 'L3 Takeaway Alpha', 'l3ta-alpha-test'),
  ('f4f4f4f4-0000-0000-0000-000000000002', 'L3 Takeaway Beta', 'l3ta-beta-test');
update public.restaurants set max_tables = 30, max_staff = 15, max_dishes = 50,
  takeaway_qr_code = case id when 'f4f4f4f4-0000-0000-0000-000000000001' then 'f4f4f4f4f4f4f4f4f4f4f4f4f4f4c001'
                             else 'f4f4f4f4f4f4f4f4f4f4f4f4f4f4c002' end
where id in ('f4f4f4f4-0000-0000-0000-000000000001', 'f4f4f4f4-0000-0000-0000-000000000002');
insert into public.staff (id, restaurant_id, user_id, name, role, phone, is_owner) values
  ('f4100000-0000-0000-0000-0000000000a1', 'f4f4f4f4-0000-0000-0000-000000000001', 'f4000000-0000-0000-0000-0000000000a1', 'Take Mira', 'manager', null, true),
  ('f4100000-0000-0000-0000-0000000000a2', 'f4f4f4f4-0000-0000-0000-000000000001', 'f4000000-0000-0000-0000-0000000000a2', 'Take Wasim', 'waiter', '+8801977140002', false),
  ('f4100000-0000-0000-0000-0000000000a3', 'f4f4f4f4-0000-0000-0000-000000000001', 'f4000000-0000-0000-0000-0000000000a3', 'Take Kabir', 'kitchen', '+8801977140003', false);
insert into public.menu_categories (id, restaurant_id, name_en) values
  ('f4700000-0000-0000-0000-000000000001', 'f4f4f4f4-0000-0000-0000-000000000001', 'Mains'),
  ('f4700000-0000-0000-0000-000000000002', 'f4f4f4f4-0000-0000-0000-000000000002', 'Mains');
insert into public.menu_items (id, restaurant_id, category_id, name_en, name_bn, price, available) values
  ('f4710000-0000-0000-0000-000000000001', 'f4f4f4f4-0000-0000-0000-000000000001', 'f4700000-0000-0000-0000-000000000001', 'Kacchi', 'কাচ্চি', 35000, true),
  ('f4710000-0000-0000-0000-000000000002', 'f4f4f4f4-0000-0000-0000-000000000001', 'f4700000-0000-0000-0000-000000000001', 'Lassi', '', 12000, false),
  ('f4710000-0000-0000-0000-000000000003', 'f4f4f4f4-0000-0000-0000-000000000002', 'f4700000-0000-0000-0000-000000000002', 'Beta Tea', '', 3000, true);
update public.restaurants set status = 'suspended' where id = 'f4f4f4f4-0000-0000-0000-000000000002';

-- 1. Who may call what, and who sees the counter code
select ok(
  has_function_privilege('anon', 'public.get_parcel_by_token(uuid)', 'execute')
    and has_function_privilege('anon', 'public.get_menu_by_counter_qr(text)', 'execute')
    and has_function_privilege('anon', 'public.get_counter_by_qr(text)', 'execute')
    and has_function_privilege('authenticated', 'public.hand_over_parcel(uuid)', 'execute')
    and not has_function_privilege('anon', 'public.hand_over_parcel(uuid)', 'execute')
    and has_function_privilege('authenticated', 'public.close_parcel_unpaid(uuid, text)', 'execute')
    and not has_function_privilege('authenticated', 'public.close_stale_parcels()', 'execute')
    and not has_function_privilege('authenticated', 'public.next_parcel_no(uuid, timestamptz)', 'execute'),
  'guests read parcels and the counter menu; staff hand over; the automatic close is internal');
select ok(
  has_column_privilege('authenticated', 'public.restaurants', 'takeaway_qr_code', 'select')
    and has_column_privilege('authenticated', 'public.restaurants', 'takeaway_qr_code', 'update')
    and not has_column_privilege('anon', 'public.restaurants', 'takeaway_qr_code', 'select'),
  'staff read (and managers change) the counter code; anon never reads it');

-- 2. Parcel numbers restart each Asia/Dhaka day (17:59 UTC = 23:59 in Dhaka; 18:01 UTC = 00:01 the next day)
select is(public.next_parcel_no('f4f4f4f4-0000-0000-0000-000000000001', '2030-01-01 17:59:00+00'), 1, 'first parcel of the day');
select is(public.next_parcel_no('f4f4f4f4-0000-0000-0000-000000000001', '2030-01-01 17:59:30+00'), 2, 'second parcel, same Dhaka day');
select is(public.next_parcel_no('f4f4f4f4-0000-0000-0000-000000000001', '2030-01-01 18:01:00+00'), 1, 'after midnight in Dhaka it restarts at 1');

-- 3. The counter menu
select is(
  (select (m -> 'table')::text || ':' || (m -> 'restaurant' ->> 'name') || ':' || jsonb_array_length(m -> 'categories')
   from (select public.get_menu_by_counter_qr('f4f4f4f4f4f4f4f4f4f4f4f4f4f4c001') m) x),
  'null:L3 Takeaway Alpha:1', 'the counter code opens the guest menu with no table');
select is(public.get_menu_by_counter_qr('f4f4f4f4f4f4f4f4f4f4f4f4f4f4c002'), null::jsonb,
  'a suspended restaurant''s counter shows no menu');
select is((select restaurant_status::text from public.get_counter_by_qr('f4f4f4f4f4f4f4f4f4f4f4f4f4f4c002')), 'suspended',
  'the counter lookup tells a suspended restaurant apart (same notice as tables)');

-- 4. A counter-QR order: each scan opens a new parcel for that guest
select ok(
  public.place_takeaway_order('f4f4f4f4f4f4f4f4f4f4f4f4f4f4c001', 'f4900000-0000-0000-0000-000000000001',
    'f4d00000-0000-0000-0000-000000000001', ' Karim ', '',
    '[{"itemId":"f4710000-0000-0000-0000-000000000001","optionIds":[],"qty":1,"note":""}]') ->> 'token' is not null,
  'a counter order returns the parcel''s token');
select is(
  (select s.kind || ':' || s.parcel_no || ':' || s.customer_name || ':' || coalesce(s.customer_phone, '-') || ':' || o.status
          || ':' || o.total || ':' || (o.placed_by is null)
   from public.orders o join public.table_sessions s on s.id = o.session_id
   where o.request_id = 'f4900000-0000-0000-0000-000000000001'),
  'takeaway:1:Karim:-:placed:35000:true', 'parcel #1 for Karim, priced from the menu, placed by a guest');
select is(
  (select (r ->> 'duplicate') || ':' || (r ->> 'parcelNo')
   from (select public.place_takeaway_order('f4f4f4f4f4f4f4f4f4f4f4f4f4f4c001', 'f4900000-0000-0000-0000-000000000001',
     'f4d00000-0000-0000-0000-000000000001', 'Karim', '',
     '[{"itemId":"f4710000-0000-0000-0000-000000000001","optionIds":[],"qty":1,"note":""}]') r) x),
  'true:1', 'a retry returns the same parcel');
select throws_ok(
  $$select public.place_takeaway_order('f4f4f4f4f4f4f4f4f4f4f4f4f4f4c001', 'f4900000-0000-0000-0000-000000000001',
    'f4d00000-0000-0000-0000-000000000009', 'Karim', '',
    '[{"itemId":"f4710000-0000-0000-0000-000000000001","optionIds":[],"qty":1,"note":""}]')$$,
  'P0001', 'request_conflict', 'another browser cannot claim the request id');
select throws_ok(
  $$select public.place_takeaway_order('f4f4f4f4f4f4f4f4f4f4f4f4f4f4c001', 'f4900000-0000-0000-0000-000000000002',
    'f4d00000-0000-0000-0000-000000000001', 'Karim', '',
    '[{"itemId":"f4710000-0000-0000-0000-000000000001","optionIds":[],"qty":1,"note":""}]')$$,
  'P0001', 'too_soon', 'one browser opens a new parcel at most every 30 seconds');
update public.table_sessions set opened_at = now() - interval '1 minute' where guest_device = 'f4d00000-0000-0000-0000-000000000001';
select lives_ok(
  $$select public.place_takeaway_order('f4f4f4f4f4f4f4f4f4f4f4f4f4f4c001', 'f4900000-0000-0000-0000-000000000002',
    'f4d00000-0000-0000-0000-000000000001', 'Karim', '01812345678',
    '[{"itemId":"f4710000-0000-0000-0000-000000000001","optionIds":[],"qty":1,"note":""}]')$$,
  'a later scan from the same browser');
select is((select count(distinct id) from public.table_sessions where guest_device = 'f4d00000-0000-0000-0000-000000000001'),
  2::bigint, 'each scan starts a new parcel: never shared');
update public.table_sessions set opened_at = now() - interval '1 minute' where guest_device = 'f4d00000-0000-0000-0000-000000000001';
select lives_ok(
  $$select public.place_takeaway_order('f4f4f4f4f4f4f4f4f4f4f4f4f4f4c001', 'f4900000-0000-0000-0000-000000000003',
    'f4d00000-0000-0000-0000-000000000001', 'Karim', '',
    '[{"itemId":"f4710000-0000-0000-0000-000000000001","optionIds":[],"qty":1,"note":""}]')$$,
  'a third open parcel for that browser');
update public.table_sessions set opened_at = now() - interval '1 minute' where guest_device = 'f4d00000-0000-0000-0000-000000000001';
select throws_ok(
  $$select public.place_takeaway_order('f4f4f4f4f4f4f4f4f4f4f4f4f4f4c001', 'f4900000-0000-0000-0000-000000000004',
    'f4d00000-0000-0000-0000-000000000001', 'Karim', '',
    '[{"itemId":"f4710000-0000-0000-0000-000000000001","optionIds":[],"qty":1,"note":""}]')$$,
  'P0001', 'rate_limited', 'at most 3 open parcels per browser');
select throws_ok(
  $$select public.place_takeaway_order('f4f4f4f4f4f4f4f4f4f4f4f4f4f4c001', 'f4900000-0000-0000-0000-000000000005',
    'f4d00000-0000-0000-0000-000000000002', '   ', '',
    '[{"itemId":"f4710000-0000-0000-0000-000000000001","optionIds":[],"qty":1,"note":""}]')$$,
  'P0001', 'invalid_customer', 'a counter parcel needs a name');
update public.restaurants set ordering_paused = true where id = 'f4f4f4f4-0000-0000-0000-000000000001';
select throws_ok(
  $$select public.place_takeaway_order('f4f4f4f4f4f4f4f4f4f4f4f4f4f4c001', 'f4900000-0000-0000-0000-000000000006',
    'f4d00000-0000-0000-0000-000000000002', 'Lina', '',
    '[{"itemId":"f4710000-0000-0000-0000-000000000001","optionIds":[],"qty":1,"note":""}]')$$,
  'P0001', 'ordering_paused', 'paused ordering refuses the counter too');
update public.restaurants set ordering_paused = false where id = 'f4f4f4f4-0000-0000-0000-000000000001';
select throws_ok(
  $$select public.place_takeaway_order('f4f4f4f4f4f4f4f4f4f4f4f4f4f4c001', 'f4900000-0000-0000-0000-000000000007',
    'f4d00000-0000-0000-0000-000000000002', 'Lina', '',
    '[{"itemId":"f4710000-0000-0000-0000-000000000002","optionIds":[],"qty":1,"note":""}]')$$,
  'P0001', 'item_unavailable', 'a sold-out dish is refused at the counter');
select throws_ok(
  $$select public.place_takeaway_order('f4f4f4f4f4f4f4f4f4f4f4f4f4f4c002', 'f4900000-0000-0000-0000-000000000008',
    'f4d00000-0000-0000-0000-000000000002', 'Lina', '',
    '[{"itemId":"f4710000-0000-0000-0000-000000000003","optionIds":[],"qty":1,"note":""}]')$$,
  'P0001', 'table_inactive', 'a suspended restaurant''s counter takes no orders');
update public.restaurants set confirm_first_order = true where id = 'f4f4f4f4-0000-0000-0000-000000000001';
select lives_ok(
  $$select public.place_takeaway_order('f4f4f4f4f4f4f4f4f4f4f4f4f4f4c001', 'f4900000-0000-0000-0000-000000000009',
    'f4d00000-0000-0000-0000-000000000003', 'Nila', '',
    '[{"itemId":"f4710000-0000-0000-0000-000000000001","optionIds":[],"qty":1,"note":""}]')$$,
  'a counter order while "Confirm first order" is on');
select is((select status::text from public.orders where request_id = 'f4900000-0000-0000-0000-000000000009'),
  'pending_confirm', 'counter orders follow Confirm first order like table orders');
update public.restaurants set confirm_first_order = false where id = 'f4f4f4f4-0000-0000-0000-000000000001';

-- 5. The guest's status page (the token is read as postgres first: anon cannot read table_sessions)
select set_config('l3.token', (select s.guest_token::text from public.table_sessions s join public.orders o on o.session_id = s.id
                               where o.request_id = 'f4900000-0000-0000-0000-000000000001'), true);
set local role anon;
set local request.jwt.claims to '{"role":"anon"}';
select is(
  (select (p -> 'parcel' ->> 'no') || ':' || (p -> 'parcel' ->> 'customerName') || ':' || jsonb_array_length(p -> 'parcel' -> 'orders')
   from (select public.get_parcel_by_token(current_setting('l3.token')::uuid) p) x),
  '1:Karim:1', 'the token shows the guest their parcel');
select is(public.get_parcel_by_token('f4e00000-0000-0000-0000-000000000000'), null::jsonb, 'an unknown token shows nothing');
reset role;

-- 6. Pay before ready; hand over closes a paid parcel. P1 = request ...001's parcel, P2 = ...002's, P3 = ...003's.
set local role authenticated;
set local request.jwt.claims to '{"sub":"f4000000-0000-0000-0000-0000000000a2","role":"authenticated"}';
select throws_ok(
  $$select public.hand_over_parcel((select session_id from public.orders where request_id = 'f4900000-0000-0000-0000-000000000001'))$$,
  'P0001', 'parcel_not_ready', 'a parcel still in the kitchen cannot be handed over');
select lives_ok(
  $$select public.pay_bill((select session_id from public.orders where request_id = 'f4900000-0000-0000-0000-000000000001'),
    'f4b00000-0000-0000-0000-000000000001', '[{"method":"cash","amount":35000}]')$$,
  'a parcel can be paid before it is ready');
reset role;
select is(
  (select s.status::text || ':' || exists (select 1 from public.bills b where b.session_id = s.id)
   from public.table_sessions s join public.orders o on o.session_id = s.id
   where o.request_id = 'f4900000-0000-0000-0000-000000000001'),
  'open:true', 'paid but not handed over: the parcel stays open');
set local role authenticated;
select throws_ok(
  $$select public.place_staff_order('f4f4f4f4-0000-0000-0000-000000000001', 'f4900000-0000-0000-0000-000000000010',
    '[{"itemId":"f4710000-0000-0000-0000-000000000001","optionIds":[],"qty":1,"note":""}]',
    p_session_id => (select session_id from public.orders where request_id = 'f4900000-0000-0000-0000-000000000001'))$$,
  'P0001', 'already_paid', 'a paid parcel takes no more orders');
set local request.jwt.claims to '{"sub":"f4000000-0000-0000-0000-0000000000a3","role":"authenticated"}';
select throws_ok(
  $$select public.reject_order((select id from public.orders where request_id = 'f4900000-0000-0000-0000-000000000001'), 'Out of rice')$$,
  'P0001', 'parcel_paid', 'a paid parcel''s round cannot be rejected');
reset role;
update public.orders set status = 'ready', accepted_at = now(), eta_minutes = 10, ready_at = now()
where request_id in ('f4900000-0000-0000-0000-000000000001', 'f4900000-0000-0000-0000-000000000002');
set local role authenticated;
set local request.jwt.claims to '{"sub":"f4000000-0000-0000-0000-0000000000a2","role":"authenticated"}';
select is(
  public.hand_over_parcel((select session_id from public.orders where request_id = 'f4900000-0000-0000-0000-000000000001')) ->> 'closed',
  'true', 'handing over a paid parcel closes it');
reset role;
select is(
  (select s.status::text || ':' || s.paid || ':' || o.status || ':' || (s.handed_over_at is not null)
   from public.table_sessions s join public.orders o on o.session_id = s.id
   where o.request_id = 'f4900000-0000-0000-0000-000000000001'),
  'closed:true:served:true', 'closed, paid, its rounds served');

-- 7. Hand over first, then pay: P2 closes on payment
set local role authenticated;
select is(
  public.hand_over_parcel((select session_id from public.orders where request_id = 'f4900000-0000-0000-0000-000000000002')) ->> 'closed',
  'false', 'handed over but not paid: still open');
select lives_ok(
  $$select public.pay_bill((select session_id from public.orders where request_id = 'f4900000-0000-0000-0000-000000000002'),
    'f4b00000-0000-0000-0000-000000000002', '[{"method":"cash","amount":35000}]')$$,
  'paying the handed-over parcel');
reset role;
select is(
  (select s.status::text || ':' || s.paid from public.table_sessions s join public.orders o on o.session_id = s.id
   where o.request_id = 'f4900000-0000-0000-0000-000000000002'),
  'closed:true', 'paid and handed over: closed');

-- 8. No-show: managers only, with a reason; rounds in the kitchen are cancelled
set local role authenticated;
select throws_ok(
  $$select public.close_parcel_unpaid((select session_id from public.orders where request_id = 'f4900000-0000-0000-0000-000000000003'), 'Never came')$$,
  '42501', 'not_allowed', 'a waiter cannot close a parcel with something to pay');
set local request.jwt.claims to '{"sub":"f4000000-0000-0000-0000-0000000000a1","role":"authenticated"}';
select lives_ok(
  $$select public.close_parcel_unpaid((select session_id from public.orders where request_id = 'f4900000-0000-0000-0000-000000000003'), 'Never came')$$,
  'a manager closes a no-show');
reset role;
select is(
  (select s.status::text || ':' || s.paid || ':' || s.unpaid_reason || ':' || o.status
   from public.table_sessions s join public.orders o on o.session_id = s.id
   where o.request_id = 'f4900000-0000-0000-0000-000000000003'),
  'closed:false:Never came:rejected', 'closed unpaid with the reason; its round left the kitchen');

-- 9. Not collected within 12 hours: closed as unpaid automatically (paid parcels never)
insert into public.table_sessions (id, restaurant_id, kind, parcel_no, parcel_day, customer_name, opened_at) values
  ('f4500000-0000-0000-0000-000000000001', 'f4f4f4f4-0000-0000-0000-000000000001', 'takeaway', 901, '2030-01-01', 'Old', now() - interval '13 hours'),
  ('f4500000-0000-0000-0000-000000000002', 'f4f4f4f4-0000-0000-0000-000000000001', 'takeaway', 902, '2030-01-01', 'Recent', now() - interval '11 hours');
insert into public.orders (id, restaurant_id, session_id, round_no, request_id, status, total) values
  ('f4600000-0000-0000-0000-000000000001', 'f4f4f4f4-0000-0000-0000-000000000001', 'f4500000-0000-0000-0000-000000000001', 1,
   'f4900000-0000-0000-0000-000000000099', 'ready', 35000);
select ok(public.close_stale_parcels() >= 1, 'the sweep closes stale parcels');
select is(
  (select s.status::text || ':' || s.paid || ':' || s.unpaid_reason || ':' || o.status || ':' || o.reject_reason
   from public.table_sessions s join public.orders o on o.session_id = s.id where s.id = 'f4500000-0000-0000-0000-000000000001'),
  'closed:false:Not collected within 12 hours:rejected:Not collected within 12 hours',
  'a parcel opened 13 hours ago is closed unpaid');
select is((select status::text from public.table_sessions where id = 'f4500000-0000-0000-0000-000000000002'), 'open',
  'an 11-hour-old parcel stays open');
select ok(exists (select 1 from cron.job where jobname = 'servdeck-close-stale-parcels'), 'the sweep runs on a schedule');

-- 10. Staff screens see counter parcels; receipts name the parcel
set local role authenticated;
set local request.jwt.claims to '{"sub":"f4000000-0000-0000-0000-0000000000a2","role":"authenticated"}';
select is(
  (select (t -> 'parcel' ->> 'fromCounter') || ':' || coalesce(t -> 'orders' -> 0 ->> 'placedByName', 'guest')
   from jsonb_array_elements(public.get_open_tabs('f4f4f4f4-0000-0000-0000-000000000001')) t
   where t -> 'parcel' ->> 'customerName' = 'Nila'),
  'true:guest', 'a counter parcel is marked as such and its round has no staff name');
select is(
  (select (b ->> 'tableLabel') || ':' || (b ->> 'kind') || ':' || (b -> 'parcel' ->> 'customerName')
   from (select public.get_bill_for_print((select session_id from public.orders
         where request_id = 'f4900000-0000-0000-0000-000000000002')) b) x),
  'P2:takeaway:Karim', 'a parcel''s receipt names the parcel and the customer');
reset role;

select * from finish();
rollback;
```

(44 assertions; `select plan(44)` must match.)

- [ ] **Step 3: Write the kitchen-ticket pgTAP test**

`supabase/tests/kitchen_tickets.test.sql`:

```sql
begin;
create extension if not exists pgtap with schema extensions;
select plan(14);

insert into auth.users (id, email) values
  ('f5000000-0000-0000-0000-0000000000a1', 'l3kt-mira@example.com'),
  ('f5000000-0000-0000-0000-0000000000a2', 'l3kt-wasim@example.com'),
  ('f5000000-0000-0000-0000-0000000000a3', 'l3kt-kabir@example.com');
insert into public.restaurants (id, name, slug) values
  ('f5f5f5f5-0000-0000-0000-000000000001', 'L3 Tickets Alpha', 'l3kt-alpha-test'),
  ('f5f5f5f5-0000-0000-0000-000000000002', 'L3 Tickets Beta', 'l3kt-beta-test');
update public.restaurants set max_tables = 30, max_staff = 15
where id in ('f5f5f5f5-0000-0000-0000-000000000001', 'f5f5f5f5-0000-0000-0000-000000000002');
insert into public.staff (id, restaurant_id, user_id, name, role, phone, is_owner) values
  ('f5100000-0000-0000-0000-0000000000a1', 'f5f5f5f5-0000-0000-0000-000000000001', 'f5000000-0000-0000-0000-0000000000a1', 'Ticket Mira', 'manager', null, true),
  ('f5100000-0000-0000-0000-0000000000a2', 'f5f5f5f5-0000-0000-0000-000000000001', 'f5000000-0000-0000-0000-0000000000a2', 'Ticket Wasim', 'waiter', '+8801977150002', false),
  ('f5100000-0000-0000-0000-0000000000a3', 'f5f5f5f5-0000-0000-0000-000000000001', 'f5000000-0000-0000-0000-0000000000a3', 'Ticket Kabir', 'kitchen', '+8801977150003', false);
insert into public.tables (id, restaurant_id, label, qr_code) values
  ('f5400000-0000-0000-0000-000000000001', 'f5f5f5f5-0000-0000-0000-000000000001', 'K1', 'f5f5f5f5f5f5f5f5f5f5f5f5f5f50001'),
  ('f5400000-0000-0000-0000-000000000002', 'f5f5f5f5-0000-0000-0000-000000000002', 'K2', 'f5f5f5f5f5f5f5f5f5f5f5f5f5f50002');
insert into public.table_sessions (id, restaurant_id, table_id) values
  ('f5500000-0000-0000-0000-000000000001', 'f5f5f5f5-0000-0000-0000-000000000001', 'f5400000-0000-0000-0000-000000000001'),
  ('f5500000-0000-0000-0000-000000000002', 'f5f5f5f5-0000-0000-0000-000000000002', 'f5400000-0000-0000-0000-000000000002');
-- O1 new, O2 preparing, O3 new but 40 minutes old, O4 ready, O5 Beta's, O6 new (for the manager)
insert into public.orders (id, restaurant_id, session_id, round_no, request_id, status, total, placed_at, accepted_at, eta_minutes) values
  ('f5600000-0000-0000-0000-000000000001', 'f5f5f5f5-0000-0000-0000-000000000001', 'f5500000-0000-0000-0000-000000000001', 1, 'f5900000-0000-0000-0000-000000000001', 'placed', 1000, now(), null, null),
  ('f5600000-0000-0000-0000-000000000002', 'f5f5f5f5-0000-0000-0000-000000000001', 'f5500000-0000-0000-0000-000000000001', 2, 'f5900000-0000-0000-0000-000000000002', 'accepted', 1000, now(), now(), 10),
  ('f5600000-0000-0000-0000-000000000003', 'f5f5f5f5-0000-0000-0000-000000000001', 'f5500000-0000-0000-0000-000000000001', 3, 'f5900000-0000-0000-0000-000000000003', 'placed', 1000, now() - interval '40 minutes', null, null),
  ('f5600000-0000-0000-0000-000000000004', 'f5f5f5f5-0000-0000-0000-000000000001', 'f5500000-0000-0000-0000-000000000001', 4, 'f5900000-0000-0000-0000-000000000004', 'ready', 1000, now(), now(), 10),
  ('f5600000-0000-0000-0000-000000000005', 'f5f5f5f5-0000-0000-0000-000000000002', 'f5500000-0000-0000-0000-000000000002', 1, 'f5900000-0000-0000-0000-000000000005', 'placed', 1000, now(), null, null),
  ('f5600000-0000-0000-0000-000000000006', 'f5f5f5f5-0000-0000-0000-000000000001', 'f5500000-0000-0000-0000-000000000001', 5, 'f5900000-0000-0000-0000-000000000006', 'placed', 1000, now(), null, null);

select ok(
  has_function_privilege('authenticated', 'public.claim_kitchen_ticket(uuid, text)', 'execute')
    and not has_function_privilege('anon', 'public.claim_kitchen_ticket(uuid, text)', 'execute'),
  'staff claim tickets; anon cannot');

set local role authenticated;
set local request.jwt.claims to '{"sub":"f5000000-0000-0000-0000-0000000000a2","role":"authenticated"}';
select throws_ok($$select public.claim_kitchen_ticket('f5600000-0000-0000-0000-000000000001', 'station-a')$$,
  '42501', 'not_allowed', 'waiters do not run printer stations');

set local request.jwt.claims to '{"sub":"f5000000-0000-0000-0000-0000000000a3","role":"authenticated"}';
select is(public.claim_kitchen_ticket('f5600000-0000-0000-0000-000000000001', 'station-a'), true, 'the first station prints the order');
select is(public.claim_kitchen_ticket('f5600000-0000-0000-0000-000000000001', 'station-b'), false, 'a second station does not');
select is(public.claim_kitchen_ticket('f5600000-0000-0000-0000-000000000001', 'station-a'), false,
  'the same station asking again does not print it twice');
reset role;
select is((select ticket_printed_by || ':' || (ticket_printed_at is not null) from public.orders
           where id = 'f5600000-0000-0000-0000-000000000001'), 'station-a:true', 'the claim records the station and the time');
set local role authenticated;
select is(public.claim_kitchen_ticket('f5600000-0000-0000-0000-000000000002', 'station-b'), true,
  'an order already being prepared that no station printed is printed (catching up)');
select is(public.claim_kitchen_ticket('f5600000-0000-0000-0000-000000000003', 'station-b'), false,
  'orders older than 30 minutes are not printed when a station catches up');
select is(public.claim_kitchen_ticket('f5600000-0000-0000-0000-000000000004', 'station-b'), false,
  'a ready order is past the kitchen: no ticket');
select throws_ok($$select public.claim_kitchen_ticket('f5600000-0000-0000-0000-000000000005', 'station-a')$$,
  '42501', 'not_allowed', 'another restaurant''s order is refused');
select throws_ok($$select public.claim_kitchen_ticket('f5600000-0000-0000-0000-000000000006', '')$$,
  '22023', 'invalid_device', 'a station needs a device id');
select throws_ok($$select public.claim_kitchen_ticket('f5600000-0000-0000-0000-0000000000ff', 'station-a')$$,
  'P0002', 'order_not_found', 'an unknown order');
select ok(
  (select (t -> 'orders' -> 0 ->> 'ticketPrintedAt') is not null and (t -> 'orders' -> 2 ->> 'ticketPrintedAt') is null
   from jsonb_array_elements(public.get_open_tabs('f5f5f5f5-0000-0000-0000-000000000001')) t),
  'open tabs tell the board which orders were printed');
set local request.jwt.claims to '{"sub":"f5000000-0000-0000-0000-0000000000a1","role":"authenticated"}';
select is(public.claim_kitchen_ticket('f5600000-0000-0000-0000-000000000006', 'station-m'), true, 'managers can run a station');
reset role;

select * from finish();
rollback;
```

- [ ] **Step 4: Run the three tests to see them fail**

Run: `npm run test:db 2>&1 | grep -E "staff_orders|takeaway|kitchen_tickets" -A3`
Expected: FAIL (`function public.place_staff_order(...) does not exist`, `column "takeaway_qr_code" does not exist`, ...).

- [ ] **Step 5: Write the migration, part 1: columns, tables and the menu helpers**

`supabase/migrations/20261204000100_staff_orders_takeaway.sql` (this step and Steps 6–9 all write into this one file, in order):

```sql
-- Launch part 3: waiter-entered orders, takeaway (parcel) tabs with a counter QR, and kitchen tickets.
-- Lock order everywhere stays: table -> tab -> counter -> order -> dish (share).

-- 1. Tab kinds. A takeaway tab has no table; it has a parcel number for its Asia/Dhaka day and a customer.
create type public.tab_kind as enum ('table', 'takeaway');

alter table public.table_sessions
  alter column table_id drop not null,
  add column kind public.tab_kind not null default 'table',
  add column parcel_no int check (parcel_no > 0),
  add column parcel_day date,
  add column customer_name text check (char_length(customer_name) between 1 and 60),
  add column customer_phone text check (customer_phone ~ '^[0-9+ -]{6,20}$'),
  add column pickup_at timestamptz,
  add column handed_over_at timestamptz,
  -- Counter-QR parcels only: the guest's status page key, and the guest's browser (the abuse guard counts by it).
  add column guest_token uuid unique,
  add column guest_device uuid,
  add constraint table_sessions_kind_shape check (
    (kind = 'table' and table_id is not null and parcel_no is null and parcel_day is null and customer_name is null
      and customer_phone is null and pickup_at is null and handed_over_at is null and guest_token is null
      and guest_device is null)
    or (kind = 'takeaway' and table_id is null and parcel_no is not null and parcel_day is not null
      and customer_name is not null)
  );
create unique index table_sessions_parcel_no_per_day on public.table_sessions (restaurant_id, parcel_day, parcel_no)
  where kind = 'takeaway';
create index table_sessions_guest_device_idx on public.table_sessions (restaurant_id, guest_device, opened_at)
  where guest_device is not null;
create index table_sessions_open_takeaway_idx on public.table_sessions (opened_at)
  where kind = 'takeaway' and status = 'open';

-- Parcel numbers: one counter row per restaurant and Dhaka day. Only definer functions touch it.
create table public.parcel_counters (
  restaurant_id uuid not null references public.restaurants(id) on delete cascade,
  day date not null,
  last_no int not null default 0 check (last_no >= 0),
  primary key (restaurant_id, day)
);
alter table public.parcel_counters enable row level security;
revoke all on public.parcel_counters from public, anon, authenticated, service_role;

-- 2. Who placed a round (staff; null = the guest), and which kitchen station printed its ticket.
alter table public.orders
  add column placed_by uuid references public.staff(id) on delete set null,
  add column ticket_printed_at timestamptz,
  add column ticket_printed_by text check (char_length(ticket_printed_by) between 1 and 64);
create index orders_unprinted_idx on public.orders (restaurant_id, placed_at) where ticket_printed_at is null;
-- (orders has a table-wide SELECT grant for authenticated, so staff read the new columns.)

-- 3. The counter QR: one code per restaurant, regenerated by managers (column grants, see 20261130000110).
alter table public.restaurants
  add column takeaway_qr_code text not null unique default replace(gen_random_uuid()::text, '-', '')
    check (takeaway_qr_code ~ '^[0-9a-f]{32}$');
grant select (takeaway_qr_code), update (takeaway_qr_code) on public.restaurants to authenticated;

-- 4. Internal: a restaurant's menu categories as get_menu_by_qr returns them (same keys and order).
create function public.menu_categories_json(p_restaurant_id uuid) returns jsonb
language sql stable security definer set search_path = '' as $$
  select coalesce((
    select jsonb_agg(jsonb_build_object(
      'id', c.id, 'nameEn', c.name_en, 'nameBn', c.name_bn,
      'items', coalesce((
        select jsonb_agg(jsonb_build_object(
          'id', i.id, 'nameEn', i.name_en, 'nameBn', i.name_bn,
          'descriptionEn', i.description_en, 'descriptionBn', i.description_bn,
          'price', i.price, 'photoPath', i.photo_path, 'available', i.available,
          'groups', coalesce((
            select jsonb_agg(jsonb_build_object(
              'id', g.id, 'nameEn', g.name_en, 'nameBn', g.name_bn,
              'minSelect', g.min_select, 'maxSelect', g.max_select,
              'options', coalesce((
                select jsonb_agg(jsonb_build_object(
                  'id', o.id, 'nameEn', o.name_en, 'nameBn', o.name_bn, 'priceDelta', o.price_delta
                ) order by o.sort, o.created_at, o.id)
                from public.options o where o.group_id = g.id
              ), '[]'::jsonb)
            ) order by g.sort, g.created_at, g.id)
            from public.option_groups g where g.item_id = i.id
          ), '[]'::jsonb)
        ) order by i.sort, i.created_at, i.id)
        from public.menu_items i where i.category_id = c.id
      ), '[]'::jsonb)
    ) order by c.sort, c.created_at, c.id)
    from public.menu_categories c where c.restaurant_id = p_restaurant_id
  ), '[]'::jsonb)
$$;
revoke execute on function public.menu_categories_json(uuid) from public, anon, authenticated, service_role;

-- Waiters and managers: the menu for the staff picker (the guest menu's JSON, with no table).
create function public.get_staff_menu(p_restaurant_id uuid) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
begin
  perform public.acting_staff_id(p_restaurant_id, array['waiter', 'manager']::public.staff_role[]);
  return (
    select jsonb_build_object(
      'table', null,
      'restaurant', jsonb_build_object(
        'id', r.id, 'name', r.name, 'logoPath', r.logo_path, 'orderingPaused', r.ordering_paused,
        'defaultWaitMinutes', r.default_wait_minutes),
      'categories', public.menu_categories_json(r.id))
    from public.restaurants r where r.id = p_restaurant_id
  );
end
$$;
revoke execute on function public.get_staff_menu(uuid) from public, anon;
grant execute on function public.get_staff_menu(uuid) to authenticated;

-- Guests at the counter: the menu behind a takeaway code (null unless the restaurant is active).
create function public.get_menu_by_counter_qr(p_code text) returns jsonb
language sql stable security definer set search_path = '' as $$
  select jsonb_build_object(
    'table', null,
    'restaurant', jsonb_build_object(
      'id', r.id, 'name', r.name, 'logoPath', r.logo_path, 'orderingPaused', r.ordering_paused,
      'defaultWaitMinutes', r.default_wait_minutes),
    'categories', public.menu_categories_json(r.id))
  from public.restaurants r
  where r.takeaway_qr_code = p_code and r.status = 'active'
$$;
revoke execute on function public.get_menu_by_counter_qr(text) from public;
grant execute on function public.get_menu_by_counter_qr(text) to anon, authenticated;

-- Guests at the counter: whose code this is, whatever the restaurant's status (to say "temporarily unavailable").
create function public.get_counter_by_qr(p_code text)
returns table (restaurant_name text, restaurant_status public.restaurant_status)
language sql stable security definer set search_path = '' as $$
  select r.name, r.status from public.restaurants r where r.takeaway_qr_code = p_code
$$;
revoke execute on function public.get_counter_by_qr(text) from public;
grant execute on function public.get_counter_by_qr(text) to anon, authenticated;
```

- [ ] **Step 6: Migration, part 2: pricing in SQL, parcel numbers and `place_staff_order`**

Append:

```sql
-- 5. Internal: order lines priced from the menu. p_lines = [{ itemId, optionIds, qty, note }] (anything else in a
--    line is ignored, prices included). Each dish must be this restaurant's and available; each option must be the
--    dish's; every option group's min/max must hold. Returns place_order's line shape:
--    [{ itemId, nameEn, nameBn, unitPrice, qty, note, options: [{ id, nameEn, nameBn, priceDelta }] }].
create function public.priced_order_lines(p_restaurant_id uuid, p_lines jsonb) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_line jsonb;
  v_item public.menu_items%rowtype;
  v_item_id uuid;
  v_option_ids uuid[];
  v_qty int;
  v_note text;
  v_options jsonb;
  v_delta bigint;
  v_out jsonb := '[]'::jsonb;
  v_uuid constant text := '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$';
begin
  if p_lines is null or jsonb_typeof(p_lines) <> 'array' or jsonb_array_length(p_lines) not between 1 and 50 then
    raise exception 'invalid_lines' using errcode = '22023';
  end if;
  for v_line in select value from jsonb_array_elements(p_lines) loop
    if jsonb_typeof(v_line) <> 'object'
       or jsonb_typeof(v_line -> 'itemId') is distinct from 'string'
       or jsonb_typeof(v_line -> 'optionIds') is distinct from 'array'
       or jsonb_typeof(v_line -> 'qty') is distinct from 'number'
       or coalesce(jsonb_typeof(v_line -> 'note'), 'string') <> 'string'
       or (v_line ->> 'itemId') !~* v_uuid
       or jsonb_array_length(v_line -> 'optionIds') > 50
       or exists (
         select 1 from jsonb_array_elements(v_line -> 'optionIds') x
         where jsonb_typeof(x) <> 'string' or (x #>> '{}') !~* v_uuid
       ) then
      raise exception 'invalid_lines' using errcode = '22023';
    end if;
    if (v_line ->> 'qty')::numeric <> trunc((v_line ->> 'qty')::numeric)
       or (v_line ->> 'qty')::numeric not between 1 and 20 then
      raise exception 'invalid_lines' using errcode = '22023';
    end if;
    v_qty := (v_line ->> 'qty')::numeric::int;
    v_note := btrim(coalesce(v_line ->> 'note', ''));
    if char_length(v_note) > 140 then
      raise exception 'invalid_lines' using errcode = '22023';
    end if;
    v_item_id := (v_line ->> 'itemId')::uuid;
    select coalesce(array_agg((x #>> '{}')::uuid), '{}') into v_option_ids
    from jsonb_array_elements(v_line -> 'optionIds') x;
    if cardinality(v_option_ids) <> (select count(distinct x) from unnest(v_option_ids) x) then
      raise exception 'invalid_lines' using errcode = '22023';
    end if;

    -- The dish: this restaurant's and still available (share lock: nobody marks it sold out mid-order).
    select i.* into v_item from public.menu_items i
    where i.id = v_item_id and i.restaurant_id = p_restaurant_id and i.available
    for share;
    if not found then
      raise exception 'item_unavailable' using errcode = 'P0001', detail = v_item_id::text;
    end if;
    -- Every chosen option is this dish's, and every option group's rule holds.
    if exists (
      select 1 from unnest(v_option_ids) x
      where not exists (
        select 1 from public.options o join public.option_groups g on g.id = o.group_id
        where o.id = x and g.item_id = v_item_id
      )
    ) or exists (
      select 1 from public.option_groups g
      where g.item_id = v_item_id
        and (select count(*) from public.options o where o.group_id = g.id and o.id = any (v_option_ids))
            not between g.min_select and g.max_select
    ) then
      raise exception 'item_options_changed' using errcode = 'P0001', detail = v_item_id::text;
    end if;

    select coalesce(jsonb_agg(jsonb_build_object('id', o.id, 'nameEn', o.name_en, 'nameBn', o.name_bn,
                                                 'priceDelta', o.price_delta)
                              order by g.sort, g.created_at, g.id, o.sort, o.created_at, o.id), '[]'::jsonb),
           coalesce(sum(o.price_delta), 0)
      into v_options, v_delta
    from public.options o join public.option_groups g on g.id = o.group_id
    where o.id = any (v_option_ids);

    v_out := v_out || jsonb_build_array(jsonb_build_object(
      'itemId', v_item_id, 'nameEn', v_item.name_en, 'nameBn', v_item.name_bn,
      'unitPrice', v_item.price + v_delta, 'qty', v_qty, 'note', v_note, 'options', v_options));
  end loop;
  return v_out;
end
$$;
revoke execute on function public.priced_order_lines(uuid, jsonb) from public, anon, authenticated, service_role;

-- Internal: writes priced lines to an order and sets its total.
create function public.insert_order_lines(p_restaurant_id uuid, p_order_id uuid, p_priced jsonb) returns void
language plpgsql security definer set search_path = '' as $$
begin
  insert into public.order_items (
    restaurant_id, order_id, item_id, name_snapshot_en, name_snapshot_bn,
    unit_price_snapshot, qty, note, options_snapshot, sort
  )
  select p_restaurant_id, p_order_id, (l ->> 'itemId')::uuid, l ->> 'nameEn', coalesce(l ->> 'nameBn', ''),
    (l ->> 'unitPrice')::bigint, (l ->> 'qty')::int, coalesce(l ->> 'note', ''),
    coalesce(l -> 'options', '[]'::jsonb), (ord - 1)::int
  from jsonb_array_elements(p_priced) with ordinality as e(l, ord);
  update public.orders
  set total = (select coalesce(sum(i.line_total), 0) from public.order_items i where i.order_id = p_order_id)
  where id = p_order_id;
end
$$;
revoke execute on function public.insert_order_lines(uuid, uuid, jsonb) from public, anon, authenticated, service_role;

-- Internal: the restaurant's next parcel number for the Asia/Dhaka day of p_at (1, 2, 3 ... from midnight).
create function public.next_parcel_no(p_restaurant_id uuid, p_at timestamptz default now()) returns int
language plpgsql security definer set search_path = '' as $$
declare
  v_no int;
begin
  insert into public.parcel_counters as c (restaurant_id, day, last_no)
  values (p_restaurant_id, (p_at at time zone 'Asia/Dhaka')::date, 1)
  on conflict (restaurant_id, day) do update set last_no = c.last_no + 1
  returning c.last_no into v_no;
  return v_no;
end
$$;
revoke execute on function public.next_parcel_no(uuid, timestamptz) from public, anon, authenticated, service_role;

-- 6. Waiters and managers take an order. Exactly one target: a table (its open tab, or a new one), an open tab
--    (a table's or a parcel's), or a new takeaway (p_customer_name, optional phone and pickup time HH:MM today in
--    Dhaka). Staff orders go straight to the kitchen and confirm the tab. The same request id returns the same order.
create function public.place_staff_order(
  p_restaurant_id uuid,
  p_request_id uuid,
  p_lines jsonb,
  p_table_id uuid default null,
  p_session_id uuid default null,
  p_customer_name text default null,
  p_customer_phone text default null,
  p_pickup_time text default null
) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_staff_id uuid;
  v_existing record;
  v_paused boolean;
  v_session_id uuid;
  v_status public.session_status;
  v_bill_no bigint;
  v_name text := btrim(coalesce(p_customer_name, ''));
  v_phone text := nullif(btrim(coalesce(p_customer_phone, '')), '');
  v_pickup timestamptz;
  v_priced jsonb;
  v_round int;
  v_order_id uuid;
  v_order_no bigint;
begin
  if p_restaurant_id is null or p_request_id is null then
    raise exception 'invalid_lines' using errcode = '22023';
  end if;
  v_staff_id := public.acting_staff_id(p_restaurant_id, array['waiter', 'manager']::public.staff_role[]);

  -- A repeated tap: the order this request already placed (only for the same staff member and restaurant).
  select o.id, o.order_no, o.status, o.session_id, o.restaurant_id, o.placed_by into v_existing
  from public.orders o where o.request_id = p_request_id;
  if found then
    if v_existing.restaurant_id <> p_restaurant_id or v_existing.placed_by is distinct from v_staff_id then
      raise exception 'request_conflict' using errcode = 'P0001';
    end if;
    return jsonb_build_object('orderId', v_existing.id, 'orderNo', v_existing.order_no, 'status', v_existing.status,
      'sessionId', v_existing.session_id, 'duplicate', true);
  end if;

  if (p_table_id is not null)::int + (p_session_id is not null)::int + (v_name <> '')::int <> 1 then
    raise exception 'invalid_target' using errcode = '22023';
  end if;
  select r.ordering_paused into v_paused from public.restaurants r where r.id = p_restaurant_id;
  if v_paused then
    raise exception 'ordering_paused' using errcode = 'P0001';
  end if;

  if p_table_id is not null then
    perform 1 from public.tables t
    where t.id = p_table_id and t.restaurant_id = p_restaurant_id and t.active
    for update;
    if not found then
      raise exception 'table_inactive' using errcode = 'P0001';
    end if;
    v_session_id := public.join_or_open_tab(p_table_id, p_restaurant_id);
  elsif p_session_id is not null then
    select s.status into v_status from public.table_sessions s
    where s.id = p_session_id and s.restaurant_id = p_restaurant_id
    for update;
    if not found then
      raise exception 'tab_not_found' using errcode = 'P0002';
    end if;
    if v_status <> 'open' then
      raise exception 'tab_not_open' using errcode = 'P0001';
    end if;
    -- A paid parcel takes no more orders (its bill would no longer match).
    select b.bill_no into v_bill_no from public.bills b where b.session_id = p_session_id;
    if v_bill_no is not null then
      raise exception 'already_paid' using errcode = 'P0001', detail = v_bill_no::text;
    end if;
    v_session_id := p_session_id;
  else
    if char_length(v_name) > 60
       or (v_phone is not null and v_phone !~ '^[0-9+ -]{6,20}$')
       or (p_pickup_time is not null and p_pickup_time !~ '^([01][0-9]|2[0-3]):[0-5][0-9]$') then
      raise exception 'invalid_customer' using errcode = 'P0001';
    end if;
    v_pickup := case when p_pickup_time is null then null
      else ((now() at time zone 'Asia/Dhaka')::date + p_pickup_time::time) at time zone 'Asia/Dhaka' end;
    insert into public.table_sessions (restaurant_id, kind, parcel_no, parcel_day, customer_name, customer_phone, pickup_at)
    values (p_restaurant_id, 'takeaway', public.next_parcel_no(p_restaurant_id), (now() at time zone 'Asia/Dhaka')::date,
            v_name, v_phone, v_pickup)
    returning id into v_session_id;
  end if;

  v_priced := public.priced_order_lines(p_restaurant_id, p_lines);
  select coalesce(max(o.round_no), 0) + 1 into v_round from public.orders o where o.session_id = v_session_id;
  update public.table_sessions set confirmed_at = coalesce(confirmed_at, now()) where id = v_session_id;
  -- order_no comes from the restaurant's counter (orders_assign_order_no, 20261130000156).
  insert into public.orders (restaurant_id, session_id, round_no, request_id, status, placed_by)
  values (p_restaurant_id, v_session_id, v_round, p_request_id, 'placed', v_staff_id)
  returning id, order_no into v_order_id, v_order_no;
  perform public.insert_order_lines(p_restaurant_id, v_order_id, v_priced);

  return jsonb_build_object('orderId', v_order_id, 'orderNo', v_order_no, 'status', 'placed',
    'sessionId', v_session_id, 'duplicate', false);
end
$$;
revoke execute on function public.place_staff_order(uuid, uuid, jsonb, uuid, uuid, text, text, text) from public, anon;
grant execute on function public.place_staff_order(uuid, uuid, jsonb, uuid, uuid, text, text, text) to authenticated;
```

- [ ] **Step 7: Migration, part 3: the counter QR, parcels and the 12-hour close**

Append:

```sql
-- 7. A guest at the counter (server only, like place_order): each new request opens a NEW parcel for that guest.
--    Abuse guard per browser (p_device, an http-only cookie): a new parcel at most every 30 seconds and at most 3
--    open; per restaurant at most 30 counter parcels in 10 minutes. Follows "Confirm first order" like tables.
create function public.place_takeaway_order(
  p_code text, p_request_id uuid, p_device uuid, p_name text, p_phone text, p_lines jsonb
) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_restaurant_id uuid;
  v_paused boolean;
  v_confirm_first boolean;
  v_existing record;
  v_name text := btrim(coalesce(p_name, ''));
  v_phone text := nullif(btrim(coalesce(p_phone, '')), '');
  v_priced jsonb;
  v_parcel_no int;
  v_session_id uuid;
  v_token uuid;
  v_status public.order_status;
  v_order_id uuid;
  v_order_no bigint;
begin
  if p_request_id is null or p_device is null then
    raise exception 'invalid_lines' using errcode = '22023';
  end if;
  select r.id, r.ordering_paused, r.confirm_first_order into v_restaurant_id, v_paused, v_confirm_first
  from public.restaurants r
  where r.takeaway_qr_code = p_code and r.status = 'active';
  if v_restaurant_id is null then
    raise exception 'table_inactive' using errcode = 'P0001';
  end if;

  -- Idempotency first: a retry gets its parcel back whatever has changed since.
  select o.id, o.order_no, o.status, s.parcel_no, s.guest_token, s.guest_device, s.restaurant_id into v_existing
  from public.orders o join public.table_sessions s on s.id = o.session_id
  where o.request_id = p_request_id;
  if found then
    if v_existing.restaurant_id <> v_restaurant_id or v_existing.guest_token is null
       or v_existing.guest_device is distinct from p_device then
      raise exception 'request_conflict' using errcode = 'P0001';
    end if;
    return jsonb_build_object('orderId', v_existing.id, 'orderNo', v_existing.order_no, 'status', v_existing.status,
      'duplicate', true, 'parcelNo', v_existing.parcel_no, 'token', v_existing.guest_token);
  end if;

  if p_lines is null or jsonb_typeof(p_lines) <> 'array' or jsonb_array_length(p_lines) not between 1 and 50 then
    raise exception 'invalid_lines' using errcode = '22023';
  end if;
  if v_paused then
    raise exception 'ordering_paused' using errcode = 'P0001';
  end if;
  if char_length(v_name) not between 1 and 60 or (v_phone is not null and v_phone !~ '^[0-9+ -]{6,20}$') then
    raise exception 'invalid_customer' using errcode = 'P0001';
  end if;
  if exists (
    select 1 from public.table_sessions s
    where s.restaurant_id = v_restaurant_id and s.guest_device = p_device and s.opened_at > now() - interval '30 seconds'
  ) then
    raise exception 'too_soon' using errcode = 'P0001';
  end if;
  if (select count(*) from public.table_sessions s
      where s.restaurant_id = v_restaurant_id and s.guest_device = p_device and s.status = 'open') >= 3
     or (select count(*) from public.table_sessions s
         where s.restaurant_id = v_restaurant_id and s.guest_token is not null
           and s.opened_at > now() - interval '10 minutes') >= 30 then
    raise exception 'rate_limited' using errcode = 'P0001';
  end if;

  v_priced := public.priced_order_lines(v_restaurant_id, p_lines);
  v_parcel_no := public.next_parcel_no(v_restaurant_id);
  v_status := case when v_confirm_first then 'pending_confirm' else 'placed' end;
  insert into public.table_sessions (
    restaurant_id, kind, parcel_no, parcel_day, customer_name, customer_phone, guest_token, guest_device, confirmed_at
  ) values (
    v_restaurant_id, 'takeaway', v_parcel_no, (now() at time zone 'Asia/Dhaka')::date, v_name, v_phone,
    gen_random_uuid(), p_device, case when v_status = 'placed' then now() end
  )
  returning id, guest_token into v_session_id, v_token;
  insert into public.orders (restaurant_id, session_id, round_no, request_id, status)
  values (v_restaurant_id, v_session_id, 1, p_request_id, v_status)
  returning id, order_no into v_order_id, v_order_no;
  perform public.insert_order_lines(v_restaurant_id, v_order_id, v_priced);

  return jsonb_build_object('orderId', v_order_id, 'orderNo', v_order_no, 'status', v_status, 'duplicate', false,
    'parcelNo', v_parcel_no, 'token', v_token);
end
$$;
revoke execute on function public.place_takeaway_order(text, uuid, uuid, text, text, jsonb) from public, anon, authenticated;
grant execute on function public.place_takeaway_order(text, uuid, uuid, text, text, jsonb) to service_role;

-- 8. The guest's parcel status page: whoever holds the token (kept in that browser) sees the parcel, for 2 days.
create function public.get_parcel_by_token(p_token uuid) returns jsonb
language sql stable security definer set search_path = '' as $$
  select jsonb_build_object(
    'now', now(),
    'restaurant', jsonb_build_object('name', r.name, 'logoPath', r.logo_path),
    'parcel', jsonb_build_object(
      'no', s.parcel_no,
      'customerName', s.customer_name,
      'status', s.status,
      'paid', s.paid or exists (select 1 from public.bills b where b.session_id = s.id),
      'handedOverAt', s.handed_over_at,
      'openedAt', s.opened_at,
      'orders', coalesce((
        select jsonb_agg(public.order_json(o.id) order by o.round_no)
        from public.orders o where o.session_id = s.id
      ), '[]'::jsonb)))
  from public.table_sessions s
  join public.restaurants r on r.id = s.restaurant_id
  where s.guest_token = p_token and s.kind = 'takeaway' and r.status = 'active'
    and s.opened_at > now() - interval '2 days'
$$;
revoke execute on function public.get_parcel_by_token(uuid) from public;
grant execute on function public.get_parcel_by_token(uuid) to anon, authenticated;

-- 9. Waiters and managers: the parcel left the counter. Ready rounds become served. A paid parcel closes now; an
--    unpaid one closes when it is paid (pay_bill).
create function public.hand_over_parcel(p_session_id uuid) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_restaurant_id uuid;
  v_kind public.tab_kind;
  v_status public.session_status;
  v_staff_id uuid;
  v_bill_no bigint;
begin
  select s.restaurant_id, s.kind, s.status into v_restaurant_id, v_kind, v_status
  from public.table_sessions s where s.id = p_session_id for update;
  if v_restaurant_id is null then
    raise exception 'tab_not_found' using errcode = 'P0002';
  end if;
  v_staff_id := public.acting_staff_id(v_restaurant_id, array['waiter', 'manager']::public.staff_role[]);
  if v_kind <> 'takeaway' then
    raise exception 'not_a_parcel' using errcode = 'P0001';
  end if;
  if v_status <> 'open' then
    raise exception 'tab_not_open' using errcode = 'P0001';
  end if;
  perform 1 from public.orders o where o.session_id = p_session_id for update;
  if exists (
    select 1 from public.orders o
    where o.session_id = p_session_id and o.status in ('pending_confirm', 'placed', 'accepted')
  ) then
    raise exception 'parcel_not_ready' using errcode = 'P0001';
  end if;
  if not exists (select 1 from public.orders o where o.session_id = p_session_id and o.status <> 'rejected') then
    raise exception 'tab_nothing_to_pay' using errcode = 'P0001';
  end if;
  update public.orders set status = 'served', served_at = now() where session_id = p_session_id and status = 'ready';
  update public.table_sessions set handed_over_at = coalesce(handed_over_at, now()) where id = p_session_id;
  select b.bill_no into v_bill_no from public.bills b where b.session_id = p_session_id;
  if v_bill_no is not null then
    update public.table_sessions
    set status = 'closed', paid = true, closed_at = now(), closed_by = v_staff_id
    where id = p_session_id;
  end if;
  return jsonb_build_object('closed', v_bill_no is not null, 'billNo', v_bill_no);
end
$$;
revoke execute on function public.hand_over_parcel(uuid) from public, anon;
grant execute on function public.hand_over_parcel(uuid) to authenticated;

-- 10. Managers: a parcel nobody paid for (a no-show). Rounds still in the kitchen are cancelled with the reason.
create function public.close_parcel_unpaid(p_session_id uuid, p_reason text) returns void
language plpgsql security definer set search_path = '' as $$
declare
  v_restaurant_id uuid;
  v_kind public.tab_kind;
  v_status public.session_status;
  v_staff_id uuid;
  v_bill_no bigint;
  v_reason text := btrim(coalesce(p_reason, ''));
begin
  select s.restaurant_id, s.kind, s.status into v_restaurant_id, v_kind, v_status
  from public.table_sessions s where s.id = p_session_id for update;
  if v_restaurant_id is null then
    raise exception 'tab_not_found' using errcode = 'P0002';
  end if;
  v_staff_id := public.acting_staff_id(v_restaurant_id, array['manager']::public.staff_role[]);
  if v_kind <> 'takeaway' then
    raise exception 'not_a_parcel' using errcode = 'P0001';
  end if;
  if v_status <> 'open' then
    raise exception 'tab_not_open' using errcode = 'P0001';
  end if;
  select b.bill_no into v_bill_no from public.bills b where b.session_id = p_session_id;
  if v_bill_no is not null then
    raise exception 'already_paid' using errcode = 'P0001', detail = v_bill_no::text;
  end if;
  if char_length(v_reason) not between 3 and 140 then
    raise exception 'invalid_walkout_reason' using errcode = 'P0001';
  end if;
  update public.orders set status = 'rejected', rejected_at = now(), reject_reason = v_reason
  where session_id = p_session_id and status in ('pending_confirm', 'placed', 'accepted', 'ready');
  update public.table_sessions
  set status = 'closed', paid = false, closed_at = now(), closed_by = v_staff_id, unpaid_reason = v_reason
  where id = p_session_id;
end
$$;
revoke execute on function public.close_parcel_unpaid(uuid, text) from public, anon;
grant execute on function public.close_parcel_unpaid(uuid, text) to authenticated;

-- 11. pg_cron: an unpaid parcel not collected within 12 hours of opening is closed as unpaid (paid ones never).
create function public.close_stale_parcels() returns int
language plpgsql security definer set search_path = '' as $$
declare
  v_id uuid;
  v_count int := 0;
begin
  for v_id in
    select s.id from public.table_sessions s
    where s.kind = 'takeaway' and s.status = 'open' and s.opened_at <= now() - interval '12 hours'
      and not exists (select 1 from public.bills b where b.session_id = s.id)
    for update of s skip locked
  loop
    update public.orders set status = 'rejected', rejected_at = now(), reject_reason = 'Not collected within 12 hours'
    where session_id = v_id and status in ('pending_confirm', 'placed', 'accepted', 'ready');
    update public.table_sessions
    set status = 'closed', paid = false, closed_at = now(), unpaid_reason = 'Not collected within 12 hours'
    where id = v_id;
    v_count := v_count + 1;
  end loop;
  return v_count;
end
$$;
revoke execute on function public.close_stale_parcels() from public, anon, authenticated, service_role;
-- Every 15 minutes. cron.schedule() with a job name replaces an existing job of that name.
select cron.schedule('servdeck-close-stale-parcels', '*/15 * * * *', 'select public.close_stale_parcels()');

-- 12. Kitchen and managers: a printer station claims an order's ticket. True for exactly one call per order: the
--     order must be in New or Preparing, placed in the last 30 minutes, and not printed yet.
create function public.claim_kitchen_ticket(p_order_id uuid, p_device_id text) returns boolean
language plpgsql security definer set search_path = '' as $$
declare
  v_restaurant_id uuid;
begin
  if p_device_id is null or char_length(p_device_id) not between 1 and 64 then
    raise exception 'invalid_device' using errcode = '22023';
  end if;
  select o.restaurant_id into v_restaurant_id from public.orders o where o.id = p_order_id;
  if v_restaurant_id is null then
    raise exception 'order_not_found' using errcode = 'P0002';
  end if;
  perform public.acting_staff_id(v_restaurant_id, array['kitchen', 'manager']::public.staff_role[]);
  -- Two stations racing: the second waits for the first's row lock, then sees ticket_printed_at set.
  update public.orders
  set ticket_printed_at = now(), ticket_printed_by = p_device_id
  where id = p_order_id and ticket_printed_at is null and status in ('placed', 'accepted')
    and placed_at > now() - interval '30 minutes';
  return found;
end
$$;
revoke execute on function public.claim_kitchen_ticket(uuid, text) from public, anon;
grant execute on function public.claim_kitchen_ticket(uuid, text) to authenticated;
```

- [ ] **Step 8: Migration, part 4: the readers and RPCs that change**

Append the four small replacements in full:

```sql
-- 13. Readers that joined tables: a parcel has none. tableLabel is 'P<no>' for a parcel (decision 3).

-- Staff: open tabs with their kind and parcel, and per round who placed it and whether its ticket printed.
create or replace function public.get_open_tabs(p_restaurant_id uuid)
returns jsonb
language sql stable security invoker set search_path = '' as $$
  select coalesce(jsonb_agg(jsonb_build_object(
    'id', s.id,
    'kind', s.kind,
    'tableLabel', coalesce(t.label, 'P' || s.parcel_no),
    'openedAt', s.opened_at,
    'parcel', case when s.kind = 'takeaway' then jsonb_build_object(
      'no', s.parcel_no,
      'customerName', s.customer_name,
      'customerPhone', s.customer_phone,
      'pickupAt', s.pickup_at,
      'handedOverAt', s.handed_over_at,
      'fromCounter', s.guest_token is not null,
      'billNo', (select b.bill_no from public.bills b where b.session_id = s.id)
    ) end,
    'orders', coalesce((
      select jsonb_agg(public.order_json(o.id) || jsonb_build_object(
        'placedByName', st.name, 'ticketPrintedAt', o.ticket_printed_at
      ) order by o.round_no)
      from public.orders o
      left join public.staff st on st.id = o.placed_by
      where o.session_id = s.id
    ), '[]'::jsonb)
  ) order by s.opened_at, s.id), '[]'::jsonb)
  from public.table_sessions s
  left join public.tables t on t.id = s.table_id
  where s.restaurant_id = p_restaurant_id and s.status = 'open'
$$;

-- Server only: what an "order ready" / "new table" push says (plus the parcel number).
create or replace function public.order_push_context(p_order_id uuid)
returns jsonb
language sql stable security definer set search_path = '' as $$
  select jsonb_build_object(
    'orderId', o.id, 'restaurantId', o.restaurant_id, 'orderNo', o.order_no, 'roundNo', o.round_no, 'status', o.status,
    'tableLabel', coalesce(t.label, 'P' || s.parcel_no), 'parcelNo', s.parcel_no
  )
  from public.orders o
  join public.table_sessions s on s.id = o.session_id
  left join public.tables t on t.id = s.table_id
  where o.id = p_order_id
$$;

-- Waiters / managers: the bill preview. A parcel is payable while it is still in the kitchen (decision 2), but
-- not twice.
create or replace function public.get_bill_preview(p_session_id uuid) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare
  v_restaurant_id uuid;
  v_status public.session_status;
  v_kind public.tab_kind;
  v_f jsonb;
begin
  select s.restaurant_id, s.status, s.kind into v_restaurant_id, v_status, v_kind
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
      and not exists (select 1 from public.bills b where b.session_id = p_session_id)
      and (v_kind = 'takeaway' or not exists (
        select 1 from public.orders o
        where o.session_id = p_session_id and o.status in ('pending_confirm', 'placed', 'accepted', 'ready')
      )),
    'methods', public.payment_methods_of(v_restaurant_id)
  );
end
$$;

-- Waiter / manager reject an order waiting for confirmation; kitchen / manager reject a placed one. A paid parcel's
-- rounds cannot be rejected (decision 2).
create or replace function public.reject_order(p_order_id uuid, p_reason text)
returns void
language plpgsql security definer set search_path = '' as $$
declare
  v_restaurant_id uuid;
  v_session_id uuid;
  v_status public.order_status;
  v_reason text := btrim(coalesce(p_reason, ''));
begin
  select o.restaurant_id, o.session_id, o.status into v_restaurant_id, v_session_id, v_status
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
  if exists (select 1 from public.bills b where b.session_id = v_session_id) then
    raise exception 'parcel_paid' using errcode = 'P0001';
  end if;
  update public.orders set status = 'rejected', rejected_at = now(), reject_reason = v_reason where id = p_order_id;
end
$$;
```

(`create or replace` keeps each function's grants.)

- [ ] **Step 9: Migration, part 5: four large functions copied with exact edits**

Append each function below by opening the named latest definition, copying it **exactly** (comment, signature, body), and applying only the listed edits. Keep `create or replace` (grants are kept).

**(a) `public.pay_bill`** — copy from `supabase/migrations/20261203000110_bill_hardening.sql` (section "5. pay_bill", the `create or replace function public.pay_bill(...)` through its closing `$$;`). Edits:

1. In `declare`, after `v_used bigint;` add:
```sql
  v_kind public.tab_kind;
  v_handed_over timestamptz;
```
2. In step 2, replace
```sql
  select s.restaurant_id, s.status into v_restaurant_id, v_status
  from public.table_sessions s where s.id = p_session_id for update;
```
with
```sql
  select s.restaurant_id, s.status, s.kind, s.handed_over_at into v_restaurant_id, v_status, v_kind, v_handed_over
  from public.table_sessions s where s.id = p_session_id for update;
```
3. Replace the whole step 3 block (from `-- 3. Already paid` through the `end if;` that follows `raise exception 'tab_not_open' ...`) with:
```sql
  -- 3. Already paid (two staff paying one tab: the first wins; a tap racing itself gets its own bill back). A parcel
  --    can be paid while it is still open (before it is handed over), so the bill is looked up whatever the status.
  select b.* into v_bill from public.bills b where b.session_id = p_session_id;
  if found then
    if v_bill.request_id = p_request_id then
      return jsonb_build_object('billId', v_bill.id, 'billNo', v_bill.bill_no, 'total', v_bill.total);
    end if;
    raise exception 'already_paid' using errcode = 'P0001', detail = v_bill.bill_no::text;
  end if;
  if v_status <> 'open' then
    raise exception 'tab_not_open' using errcode = 'P0001';
  end if;
```
4. In step 4, change the first `if exists (` to `if v_kind = 'table' and exists (` (a parcel may be paid before it is ready).
5. Replace step 8 (the `update public.table_sessions ... where id = p_session_id;` and the `update public.help_calls ...;` after `-- 8. Close the tab`) with:
```sql
  -- 8. Close the tab, as close_session() does. A parcel closes once it is also handed over (hand_over_parcel).
  if v_kind = 'table' or v_handed_over is not null then
    update public.table_sessions
    set status = 'closed', paid = true, closed_at = now(), closed_by = v_staff_id
    where id = p_session_id;
    update public.help_calls set status = 'cancelled', done_at = now()
    where session_id = p_session_id and status in ('open', 'claimed');
  end if;
```

**(b) `public.get_bill_for_print`** — copy from `20261203000110_bill_hardening.sql` (section "6."). Edits in the final `select jsonb_build_object(`:
1. Replace `'tableLabel', t.label,` with
```sql
      'tableLabel', coalesce(t.label, 'P' || s.parcel_no),
      'kind', s.kind,
      'parcel', case when s.kind = 'takeaway' then
        jsonb_build_object('no', s.parcel_no, 'customerName', s.customer_name) end,
```
2. Replace `join public.tables t on t.id = s.table_id` with `left join public.tables t on t.id = s.table_id`.

**(c) `public.get_today_overview`** — copy from `20261203000140_overview_bill_totals.sql`. Edits in `closedTabs`:
1. After `'items', c.items` add `, 'kind', c.kind, 'parcelNo', c.parcel_no, 'customerName', c.customer_name` (inside the same `jsonb_build_object`).
2. Replace `select s.id, t.label, s.opened_at, s.closed_at, s.paid,` with `select s.id, coalesce(t.label, 'P' || s.parcel_no) as label, s.kind, s.parcel_no, s.customer_name, s.opened_at, s.closed_at, s.paid,`.
3. Replace `join public.tables t on t.id = s.table_id` with `left join public.tables t on t.id = s.table_id`.

**(d) `public.admin_restaurant_detail_base`** — copy `public.admin_restaurant_detail` from `20261130000155_order_numbers.sql` (it was renamed to `admin_restaurant_detail_base` by `20261201000220_admin_ai_imports.sql`; write it as `create or replace function public.admin_restaurant_detail_base(p_restaurant_id uuid)`). Edits in `recentOrders`:
1. Replace `select o.id, o.order_no, o.round_no, o.status, o.total, o.placed_at, t.label` with `select o.id, o.order_no, o.round_no, o.status, o.total, o.placed_at, coalesce(t.label, 'P' || s.parcel_no) as label`.
2. Replace `join public.tables t on t.id = s.table_id` (the one in `recentOrders`) with `left join public.tables t on t.id = s.table_id`.

After appending, `grep -n "join public.tables t on t.id = s.table_id" supabase/migrations/20261204000100_staff_orders_takeaway.sql` must print only `left join` lines.

- [ ] **Step 10: Apply, regenerate types, run the database tests**

```bash
npm run db:push
npm run db:types
npx prettier --write src/lib/supabase/database.types.ts
npm run test:db 2>&1 | tail -4
npx tsc --noEmit -p .
npx vitest run 2>&1 | tail -4
```
Expected: `RESULT: PASS` (the three new files and every existing file all ok), no `tsc` output, unit 1602 passing. If an existing pgTAP file compares a whole `get_open_tabs` or `get_bill_preview` object, update that assertion to the new keys (never weaken what it checks) and say so in the commit message.

- [ ] **Step 11: Write the planning decisions into the spec**

In `docs/superpowers/specs/2026-11-29-staff-orders-takeaway-tickets-design.md`, add a section at the end:

```markdown
## 6. Decisions made while planning
1. Staff-order prices are computed in the database from dish and option ids (`place_staff_order` runs with the staff
   member's own session); the app checks the cart with the guest menu's rules first, for the same per-line messages.
2. A parcel can be paid while it is in the kitchen; it closes once paid and handed over. A paid parcel takes no more
   orders and its rounds can't be rejected, so its bill always matches what was made.
3. Short label `P7` where one code fits (tiles, overview, push); "Parcel #7 · Rahim" everywhere else.
4. Counter QR limits per browser (an http-only cookie): a new parcel at most every 30 seconds, at most 3 open; per
   restaurant at most 30 counter parcels in 10 minutes. Counter orders follow "Confirm first order".
5. A counter parcel is one order; ordering more means scanning again. Staff can add rounds to an unpaid parcel.
6. Stations print orders in New or Preparing, placed in the last 30 minutes, not printed yet, oldest first. Orders
   waiting for confirmation print once confirmed.
7. "Close without payment" on a parcel with something to pay is manager-only with a reason and cancels rounds still in
   the kitchen. The 12-hour close counts from opening and never touches a paid parcel.
8. Pickup time is a clock time today (Asia/Dhaka); the customer phone is optional, 6–20 digits, spaces, + or -.
```

- [ ] **Step 12: Commit**

```bash
git add supabase/migrations/20261204000100_staff_orders_takeaway.sql supabase/tests/staff_orders.test.sql supabase/tests/takeaway.test.sql supabase/tests/kitchen_tickets.test.sql src/lib/supabase/database.types.ts docs/superpowers/specs/2026-11-29-staff-orders-takeaway-tickets-design.md
git commit -m "feat: staff orders, takeaway parcels, counter QR and kitchen ticket claims in the database" -m "Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>" -- supabase/migrations/20261204000100_staff_orders_takeaway.sql supabase/tests/staff_orders.test.sql supabase/tests/takeaway.test.sql supabase/tests/kitchen_tickets.test.sql src/lib/supabase/database.types.ts docs/superpowers/specs/2026-11-29-staff-orders-takeaway-tickets-design.md
```

---

### Task 2: Shared order model, tab names and this part's staff texts

**Files:**
- Create: `src/lib/orders/labels.ts`, `src/lib/i18n/staff/en/takeOrder.ts`, `src/lib/i18n/staff/bn/takeOrder.ts`, `src/lib/i18n/staff/en/takeaway.ts`, `src/lib/i18n/staff/bn/takeaway.ts`, `src/lib/i18n/staff/en/tickets.ts`, `src/lib/i18n/staff/bn/tickets.ts`, `tests/unit/tab-labels.test.ts`, `tests/unit/open-tabs-takeaway.test.ts`, `tests/unit/staff-cart.test.ts`
- Modify: `src/lib/orders/schemas.ts`, `src/lib/orders/build.ts`, `src/lib/menu/cart.ts` (`reconcileCart` parameter type), `src/lib/menu/types.ts`, `src/lib/menu/parse.ts`, `src/app/t/[qrCode]/customer-header.tsx`, `src/lib/i18n.ts` (customer key `takeaway`), `src/lib/i18n/staff/en/index.ts`, `src/lib/i18n/staff/bn/index.ts`

**Interfaces:**
- Consumes: Task 1's JSON (`get_open_tabs` kind/parcel/placedByName/ticketPrintedAt; menus with `"table": null`).
- Produces:
  - `TAB_KINDS = ['table', 'takeaway'] as const`, `type TabKind`, `parcelSchema`, `type Parcel = { no: number; customerName: string; customerPhone: string | null; pickupAt: string | null; handedOverAt: string | null; fromCounter: boolean; billNo: number | null }` in `src/lib/orders/schemas.ts`; `TabOrder` gains optional `placedByName?: string | null`, `ticketPrintedAt?: string | null`; `OpenTab` gains optional `kind?: TabKind`, `parcel?: Parcel | null`.
  - `staffPlacedOrderSchema` (`{ orderId, orderNo, status, sessionId, duplicate }`) and `takeawayPlacedSchema` (`placedOrderSchema` + `{ parcelNo: number; token: string }`).
  - `type TabIdentity = { kind?: TabKind; tableLabel: string; parcel?: { no: number; customerName: string } | null }`, `parcelOf(tab: TabIdentity)`, `tabName(t: StaffText, tab: TabIdentity): string` in `src/lib/orders/labels.ts`.
  - `rpcLines(lines: BuiltLine[]): { itemId: string; optionIds: string[]; qty: number; note: string }[]` in `src/lib/orders/build.ts`; `buildOrder(menu: Pick<CustomerMenu, 'categories'>, input: unknown)`; `reconcileCart(cart: Cart, menu: Pick<CustomerMenu, 'categories'>)`.
  - `CustomerMenu.table: { id: string; label: string } | null`.
  - Staff dictionary areas `takeOrder`, `takeaway`, `tickets` (all keys below, both languages). Later tasks use them; they add no keys to these three areas.

- [ ] **Step 1: Write the failing tests**

`tests/unit/tab-labels.test.ts`:

```ts
import { describe, it, expect } from 'vitest'
import { staffText } from '@/lib/i18n/staff'
import { parcelOf, tabName } from '@/lib/orders/labels'

const en = staffText('en')
const bn = staffText('bn')

describe('tabName', () => {
  it('names a table tab (no kind: a tab from before part 3 is a table)', () => {
    expect(tabName(en, { tableLabel: 'T4' })).toBe('Table T4')
    expect(tabName(en, { kind: 'table', tableLabel: 'T4', parcel: null })).toBe('Table T4')
    expect(tabName(bn, { tableLabel: 'T4' })).toBe('টেবিল T4')
  })
  it('names a parcel by its number and customer, English digits in Bangla too', () => {
    const tab = { kind: 'takeaway' as const, tableLabel: 'P7', parcel: { no: 7, customerName: 'Rahim' } }
    expect(tabName(en, tab)).toBe('Parcel #7 · Rahim')
    expect(tabName(bn, tab)).toBe('পার্সেল #7 · Rahim')
    expect(parcelOf(tab)).toEqual({ no: 7, customerName: 'Rahim' })
  })
  it('falls back to the short label when a takeaway tab has no parcel details', () => {
    expect(tabName(en, { kind: 'takeaway', tableLabel: 'P7', parcel: null })).toBe('Table P7')
    expect(parcelOf({ kind: 'takeaway', tableLabel: 'P7', parcel: null })).toBeNull()
  })
})
```

`tests/unit/open-tabs-takeaway.test.ts`:

```ts
import { describe, it, expect } from 'vitest'
import { parseOpenTabs, staffPlacedOrderSchema, takeawayPlacedSchema } from '@/lib/orders/schemas'

const order = {
  id: 'o1',
  orderNo: 7,
  roundNo: 1,
  status: 'placed',
  total: 35000,
  placedAt: '2026-12-04T08:05:00.123456+00:00',
  acceptedAt: null,
  etaMinutes: null,
  readyAt: null,
  servedAt: null,
  rejectReason: null,
  items: [],
}

describe('open tabs with parcels', () => {
  it('reads a parcel tab and who placed each round', () => {
    const [tab] = parseOpenTabs([
      {
        id: 's1',
        kind: 'takeaway',
        tableLabel: 'P7',
        openedAt: '2026-12-04T08:00:00+00:00',
        parcel: {
          no: 7,
          customerName: 'Rahim',
          customerPhone: '01712345678',
          pickupAt: '2026-12-04T12:30:00+00:00',
          handedOverAt: null,
          fromCounter: false,
          billNo: null,
        },
        orders: [{ ...order, placedByName: 'Wasim', ticketPrintedAt: '2026-12-04T08:05:02+00:00' }],
      },
    ])
    expect(tab.kind).toBe('takeaway')
    expect(tab.parcel?.customerName).toBe('Rahim')
    expect(tab.orders[0].placedByName).toBe('Wasim')
    expect(tab.orders[0].ticketPrintedAt).toBe('2026-12-04T08:05:02+00:00')
  })
  it('still reads a table tab without the new fields', () => {
    const [tab] = parseOpenTabs([{ id: 's2', tableLabel: 'T4', openedAt: '2026-12-04T08:00:00+00:00', orders: [order] }])
    expect(tab.kind).toBeUndefined()
    expect(tab.parcel).toBeUndefined()
    expect(tab.orders[0].placedByName).toBeUndefined()
  })
  it('refuses a parcel without its number', () => {
    expect(() =>
      parseOpenTabs([{ id: 's3', kind: 'takeaway', tableLabel: 'P1', openedAt: 'x', parcel: { customerName: 'A' }, orders: [] }]),
    ).toThrow()
  })
  it('reads what the order RPCs return', () => {
    expect(
      staffPlacedOrderSchema.parse({ orderId: 'o1', orderNo: 3, status: 'placed', sessionId: 's1', duplicate: false }).sessionId,
    ).toBe('s1')
    expect(
      takeawayPlacedSchema.parse({ orderId: 'o1', orderNo: 3, status: 'pending_confirm', duplicate: false, parcelNo: 2, token: 't' })
        .parcelNo,
    ).toBe(2)
  })
})
```

`tests/unit/staff-cart.test.ts`:

```ts
import { describe, it, expect } from 'vitest'
import { buildOrder, rpcLines } from '@/lib/orders/build'
import { addLine, emptyCart, reconcileCart } from '@/lib/menu/cart'
import { parseCustomerMenu } from '@/lib/menu/parse'
import type { CustomerMenu } from '@/lib/menu/types'
import { menu } from './fixtures/menu'

// The staff picker's menu (and the counter QR's) is the guest menu with no table.
const staffMenu: CustomerMenu = { ...menu, table: null }

describe('the staff cart is the guest cart, with the same rules', () => {
  it('reads a menu with no table', () => {
    expect(parseCustomerMenu(JSON.parse(JSON.stringify(staffMenu)))?.table).toBeNull()
  })
  it('prices a staff cart exactly like a guest cart', () => {
    const cart = addLine(addLine(emptyCart(), { itemId: 'biryani', optionIds: ['large'], qty: 2, note: '' }), {
      itemId: 'lassi',
      optionIds: [],
      qty: 1,
      note: '',
    })
    expect(reconcileCart(cart, staffMenu).total).toBe(72000)
    expect(reconcileCart(cart, staffMenu).total).toBe(reconcileCart(cart, menu).total)
  })
  it('refuses a sold-out dish and a missing required size, line by line', () => {
    const result = buildOrder(staffMenu, [
      { itemId: 'fish', optionIds: [], qty: 1, note: '' },
      { itemId: 'biryani', optionIds: [], qty: 1, note: '' },
    ])
    if (result.ok || result.reason !== 'lines') throw new Error('expected line problems')
    expect(result.problems.map((problem) => [problem.itemId, problem.reason])).toEqual([
      ['fish', 'unavailable'],
      ['biryani', 'options'],
    ])
  })
  it('sends the database ids, quantities and notes, never prices', () => {
    const result = buildOrder(staffMenu, [{ itemId: 'biryani', optionIds: ['raita', 'large'], qty: 2, note: ' less spicy ' }])
    if (!result.ok) throw new Error('expected the order to build')
    expect(rpcLines(result.lines)).toEqual([{ itemId: 'biryani', optionIds: ['large', 'raita'], qty: 2, note: 'less spicy' }])
  })
})
```

- [ ] **Step 2: Run them to see them fail**

Run: `npx vitest run tests/unit/tab-labels.test.ts tests/unit/open-tabs-takeaway.test.ts tests/unit/staff-cart.test.ts`
Expected: FAIL (cannot find `@/lib/orders/labels`; `rpcLines` and `staffPlacedOrderSchema` are not exported; `table: null` is refused).

- [ ] **Step 3: The order schemas**

In `src/lib/orders/schemas.ts`:

1. After `export type OrderStatus = ...` add:
```ts
export const TAB_KINDS = ['table', 'takeaway'] as const
export type TabKind = (typeof TAB_KINDS)[number]
```
2. In `tabOrderSchema`, after `items: z.array(orderLineSchema),` add:
```ts
  // Staff screens only (get_open_tabs): who placed the round (null: the guest) and when a kitchen station printed it.
  placedByName: z.string().nullish(),
  ticketPrintedAt: timestamp.nullish(),
```
3. Replace `openTabSchema` with:
```ts
/** A takeaway tab's parcel (get_open_tabs). billNo: paid already (a parcel can be paid before it is handed over). */
export const parcelSchema = z.object({
  no: z.number().int().positive(),
  customerName: z.string(),
  customerPhone: z.string().nullable(),
  pickupAt: timestamp.nullable(),
  handedOverAt: timestamp.nullable(),
  fromCounter: z.boolean(),
  billNo: z.number().int().positive().nullable(),
})

export const openTabSchema = z.object({
  id: z.string(),
  // Missing on a tab read before part 3: a table.
  kind: z.enum(TAB_KINDS).optional(),
  /** A table's label, or "P7" for parcel #7. */
  tableLabel: z.string(),
  openedAt: timestamp,
  parcel: parcelSchema.nullish(),
  orders: z.array(tabOrderSchema),
})
```
4. After `placedOrderSchema` add:
```ts
/** place_staff_order(): the order and the tab it went on. */
export const staffPlacedOrderSchema = z.object({
  orderId: z.string(),
  orderNo: z.number().int().positive(),
  status: z.enum(ORDER_STATUSES),
  sessionId: z.string(),
  duplicate: z.boolean(),
})

/** place_takeaway_order(): the order, plus the guest's parcel number and the status page's token. */
export const takeawayPlacedSchema = placedOrderSchema.extend({
  parcelNo: z.number().int().positive(),
  token: z.string(),
})
```
5. In the type exports add `export type Parcel = z.infer<typeof parcelSchema>`.

- [ ] **Step 4: Tab names**

`src/lib/orders/labels.ts`:

```ts
import type { StaffText } from '@/lib/i18n/staff'
import type { TabKind } from './schemas'

/** What a name needs: an open tab, a kitchen ticket, a closed tab of the overview. */
export type TabIdentity = { kind?: TabKind; tableLabel: string; parcel?: { no: number; customerName: string } | null }

/** The parcel of a takeaway tab, or null for a table (or a takeaway tab read without its details). */
export function parcelOf(tab: TabIdentity): { no: number; customerName: string } | null {
  return tab.kind === 'takeaway' && tab.parcel ? { no: tab.parcel.no, customerName: tab.parcel.customerName } : null
}

/** "Table T4", or "Parcel #7 · Rahim", in the staff member's language. */
export function tabName(t: StaffText, tab: TabIdentity): string {
  const parcel = parcelOf(tab)
  return parcel ? t.takeaway.parcelName(parcel.no, parcel.customerName) : t.common.table(tab.tableLabel)
}
```

- [ ] **Step 5: Menus without a table, and lines for the order RPCs**

1. `src/lib/menu/types.ts`: in `CustomerMenu`, replace `table: { id: string; label: string }` with
```ts
  /** The table behind the QR code; null for the counter (takeaway) QR and the staff picker. */
  table: { id: string; label: string } | null
```
2. `src/lib/menu/parse.ts`: replace `table: z.object({ id, label: z.string() }),` with `table: z.object({ id, label: z.string() }).nullable(),` and the comment above `customerMenuSchema` with `/** The menu JSON of get_menu_by_qr(), get_menu_by_counter_qr() and get_staff_menu(). Prices are computed from it, so it is parsed, never cast. */`.
3. `src/lib/menu/cart.ts`: change the signature to `export function reconcileCart(cart: Cart, menu: Pick<CustomerMenu, 'categories'>): ReconciledCart {` (the body only reads `menu.categories`).
4. `src/lib/orders/build.ts`: change the signature to `export function buildOrder(menu: Pick<CustomerMenu, 'categories'>, input: unknown): BuildResult {` and append:
```ts
/** A built order as the takeaway and staff order RPCs take it: ids, quantities and notes. They price it themselves. */
export function rpcLines(lines: BuiltLine[]): { itemId: string; optionIds: string[]; qty: number; note: string }[] {
  return lines.map(({ payload }) => ({
    itemId: payload.itemId,
    optionIds: payload.options.map((option) => option.id),
    qty: payload.qty,
    note: payload.note,
  }))
}
```
5. `src/lib/i18n.ts`: in `Dictionary` after `dineIn: string` add `takeaway: string`; in `en` after `dineIn: 'Servdeck Dine-in',` add `takeaway: 'Takeaway',`; in `bn` after its `dineIn` line add `takeaway: 'টেকঅ্যাওয়ে',`.
6. `src/app/t/[qrCode]/customer-header.tsx`: make the link optional and show "Takeaway" instead of a table pill when there is no table:
   - In `Props`, `link: { ... }` becomes `link?: { href: string; label: string; kind?: 'table' | 'menu' }`.
   - Replace `const linkLabel = link.kind === 'table' ? t.myTable : link.kind === 'menu' ? t.menuLink : link.label` with `const linkLabel = !link ? null : link.kind === 'table' ? t.myTable : link.kind === 'menu' ? t.menuLink : link.label`.
   - Replace `{t.dineIn}` with `{table ? t.dineIn : t.takeaway}`.
   - Replace `{t.table(table.label)}` with `{table ? t.table(table.label) : t.takeaway}`.
   - Replace the `<Link href={link.href} ...>{linkLabel}</Link>` element with `{link && (<Link href={link.href} className="inline-flex min-h-6 items-center text-[12px] font-semibold text-brand underline">{linkLabel}</Link>)}`.

- [ ] **Step 6: This part's staff texts**

`src/lib/i18n/staff/en/takeOrder.ts`:

```ts
export const takeOrder = {
  takeOrder: 'Take order',
  panelTitle: (name: string) => `Take order · ${name}`,
  panelHint: 'Goes straight to the kitchen.',
  freeTables: 'Free tables',
  freeTablesHint: 'No open tab yet. Taking an order opens one.',
  takeOrderFor: (name: string) => `Take order: ${name}`,
  loadingMenu: 'Loading the menu…',
  emptyMenu: 'The menu has no dishes yet.',
  paused: 'Ordering is paused right now.',
  soldOut: 'Sold out',
  add: 'Add',
  addDish: (name: string) => `Add ${name}`,
  groupRule: (min: number, max: number) =>
    min === 0
      ? max === 1
        ? 'Optional'
        : `Optional · up to ${max}`
      : min === max
        ? min === 1
          ? 'Required'
          : `Choose ${min}`
        : `Choose ${min} to ${max}`,
  none: 'None',
  chooseAtLeast: (group: string, min: number) =>
    min === 1 ? `Choose an option for ${group}` : `Choose at least ${min} for ${group}`,
  chooseAtMost: (group: string, max: number) => `Choose at most ${max} for ${group}`,
  quantity: 'Quantity',
  decrease: 'Decrease quantity',
  increase: 'Increase quantity',
  noteLabel: 'Note for the kitchen (optional)',
  notePlaceholder: 'e.g. less spicy',
  addToOrder: (price: string) => `Add to order · ${price}`,
  back: 'Back to the menu',
  thisOrder: 'This order',
  noDishesYet: 'No dishes yet. Tap Add on a dish.',
  decreaseLine: (name: string) => `Decrease ${name}`,
  increaseLine: (name: string) => `Increase ${name}`,
  removeLine: (name: string) => `Remove ${name}`,
  note: (text: string) => `Note: ${text}`,
  total: 'Total',
  placeOrder: 'Place order',
  placing: 'Placing…',
  lineGone: 'No longer on the menu: remove it',
  lineSoldOut: 'Sold out: remove it',
  lineOptionsChanged: 'The options changed: remove it and add it again',
  lineTooMany: (max: number) => `At most ${max} at a time`,
}
```

`src/lib/i18n/staff/bn/takeOrder.ts`:

```ts
import type { StaffText } from '../en'

export const takeOrder: StaffText['takeOrder'] = {
  takeOrder: 'অর্ডার নিন',
  panelTitle: (name) => `অর্ডার নিন · ${name}`,
  panelHint: 'সরাসরি কিচেনে যাবে।',
  freeTables: 'খালি টেবিল',
  freeTablesHint: 'এখনও কোনো ট্যাব খোলা নেই। অর্ডার নিলে একটি খুলবে।',
  takeOrderFor: (name) => `অর্ডার নিন: ${name}`,
  loadingMenu: 'মেনু লোড হচ্ছে…',
  emptyMenu: 'মেনুতে এখনও কোনো খাবার নেই।',
  paused: 'এখন অর্ডার নেওয়া বন্ধ আছে।',
  soldOut: 'শেষ',
  add: 'যোগ করুন',
  addDish: (name) => `${name} যোগ করুন`,
  groupRule: (min, max) =>
    min === 0
      ? max === 1
        ? 'ঐচ্ছিক'
        : `ঐচ্ছিক · সর্বোচ্চ ${max}টি`
      : min === max
        ? min === 1
          ? 'আবশ্যক'
          : `${min}টি বেছে নিন`
        : `${min} থেকে ${max}টি বেছে নিন`,
  none: 'কিছু না',
  chooseAtLeast: (group, min) =>
    min === 1 ? `${group}-এর জন্য একটি অপশন বেছে নিন` : `${group}-এর জন্য কমপক্ষে ${min}টি বেছে নিন`,
  chooseAtMost: (group, max) => `${group}-এর জন্য সর্বোচ্চ ${max}টি বেছে নিন`,
  quantity: 'পরিমাণ',
  decrease: 'পরিমাণ কমান',
  increase: 'পরিমাণ বাড়ান',
  noteLabel: 'কিচেনের জন্য নোট (ঐচ্ছিক)',
  notePlaceholder: 'যেমন: ঝাল কম',
  addToOrder: (price) => `অর্ডারে যোগ করুন · ${price}`,
  back: 'মেনুতে ফিরুন',
  thisOrder: 'এই অর্ডার',
  noDishesYet: 'এখনও কোনো খাবার নেই। কোনো খাবারের পাশে যোগ করুন চাপুন।',
  decreaseLine: (name) => `${name} কমান`,
  increaseLine: (name) => `${name} বাড়ান`,
  removeLine: (name) => `${name} সরান`,
  note: (text) => `নোট: ${text}`,
  total: 'মোট',
  placeOrder: 'অর্ডার দিন',
  placing: 'অর্ডার যাচ্ছে…',
  lineGone: 'মেনুতে আর নেই: সরিয়ে দিন',
  lineSoldOut: 'শেষ হয়ে গেছে: সরিয়ে দিন',
  lineOptionsChanged: 'অপশন বদলে গেছে: সরিয়ে আবার যোগ করুন',
  lineTooMany: (max) => `একবারে সর্বোচ্চ ${max}টি`,
}
```

`src/lib/i18n/staff/en/takeaway.ts`:

```ts
export const takeaway = {
  parcel: (no: number) => `Parcel #${no}`,
  parcelName: (no: number, name: string) => `Parcel #${no} · ${name}`,
  title: 'Takeaway',
  openCount: (n: number) => `${n} open`,
  noParcels: 'No parcels right now.',
  newTakeaway: 'New takeaway',
  newHint: 'Who is it for? Next, choose the dishes.',
  customerName: 'Customer name',
  customerPhone: 'Phone (optional)',
  pickupTime: 'Pickup time (optional)',
  next: 'Choose dishes',
  pickupAt: (time: string) => `Pickup ${time}`,
  fromCounter: 'Counter QR',
  waiting: 'Waiting for confirmation',
  inKitchen: 'In the kitchen',
  ready: 'Ready for pickup',
  handedOver: 'Handed over',
  noOrder: 'No order yet',
  paid: (billNo: number) => `Paid · Bill #${billNo}`,
  notPaid: 'Not paid',
  handOverConfirm: (name: string) => `${name}: hand it over now? Ready rounds are marked served.`,
  closeWhenPaid: 'Take payment to close this parcel.',
  closeNoShow: 'Close without payment',
  noShowTitle: (name: string) => `Close ${name} without payment`,
  noShowHint: 'For a customer who never came. Rounds still in the kitchen are cancelled.',
  noShowReason: 'Reason',
  noShowReasonHint: 'For example: customer did not come. 3 to 140 characters.',
  closeEmptyConfirm: (name: string) => `Close ${name}? Nothing on it is to be paid for.`,
}
```

`src/lib/i18n/staff/bn/takeaway.ts`:

```ts
import type { StaffText } from '../en'

export const takeaway: StaffText['takeaway'] = {
  parcel: (no) => `পার্সেল #${no}`,
  parcelName: (no, name) => `পার্সেল #${no} · ${name}`,
  title: 'টেকঅ্যাওয়ে',
  openCount: (n) => `${n}টি খোলা`,
  noParcels: 'এখন কোনো পার্সেল নেই।',
  newTakeaway: 'নতুন টেকঅ্যাওয়ে',
  newHint: 'কার জন্য? এরপর খাবার বেছে নিন।',
  customerName: 'গ্রাহকের নাম',
  customerPhone: 'ফোন (ঐচ্ছিক)',
  pickupTime: 'নেওয়ার সময় (ঐচ্ছিক)',
  next: 'খাবার বেছে নিন',
  pickupAt: (time) => `নেবেন ${time}-এ`,
  fromCounter: 'কাউন্টার QR',
  waiting: 'নিশ্চিত করার অপেক্ষায়',
  inKitchen: 'কিচেনে তৈরি হচ্ছে',
  ready: 'নেওয়ার জন্য রেডি',
  handedOver: 'হাতে দেওয়া হয়েছে',
  noOrder: 'এখনও কোনো অর্ডার নেই',
  paid: (billNo) => `পরিশোধিত · বিল #${billNo}`,
  notPaid: 'অপরিশোধিত',
  handOverConfirm: (name) => `${name}: এখন হাতে দেবেন? রেডি রাউন্ডগুলো সার্ভ করা হিসেবে চিহ্নিত হবে।`,
  closeWhenPaid: 'এই পার্সেল বন্ধ করতে পেমেন্ট নিন।',
  closeNoShow: 'পেমেন্ট ছাড়া বন্ধ করুন',
  noShowTitle: (name) => `${name} পেমেন্ট ছাড়া বন্ধ করুন`,
  noShowHint: 'যে গ্রাহক আসেননি তাঁর জন্য। কিচেনে থাকা রাউন্ডগুলো বাতিল হবে।',
  noShowReason: 'কারণ',
  noShowReasonHint: 'যেমন: গ্রাহক আসেননি। 3 থেকে 140 অক্ষর।',
  closeEmptyConfirm: (name) => `${name} বন্ধ করবেন? এতে পরিশোধের কিছু নেই।`,
}
```

`src/lib/i18n/staff/en/tickets.ts`:

```ts
export const tickets = {
  printTicket: 'Print ticket',
  printTicketFor: (orderNo: string) => `Print ticket ${orderNo}`,
  printing: 'Printing…',
  takeaway: 'Takeaway',
  parcelTicketLabel: (name: string, round: number) => `${name}, round ${round}`,
  newParcelTitle: (name: string) => `New order: ${name}`,
  placedBy: (name: string) => `By ${name}`,
  placedByGuest: 'By guest',
  // Printer station (kitchen page)
  stationTitle: 'Kitchen tickets',
  stationToggle: 'This device prints kitchen tickets',
  stationHint:
    'Each new order prints once, even with several stations. Orders that came while this device was offline print when it is back (last 30 minutes).',
  stationOn: 'Printing new orders on this device',
  printWith: 'Print with',
  bluetoothPrinter: (name: string) => `Bluetooth printer: ${name}`,
  bluetoothNone: 'Bluetooth printer (none paired on this device)',
  browserPrint: 'Browser print',
  browserPrintHint:
    'On a PC, start Chrome in kiosk-printing mode to print without the dialog. On phones the print dialog opens for each ticket.',
  couldNotPrint: (orderNo: string) => `Couldn't print ticket ${orderNo}`,
  printAgain: 'Print again',
  dismiss: 'Dismiss',
  // On the printed ticket (the station's language)
  ticketTable: (label: string) => `TABLE ${label}`,
  ticketParcel: (no: number) => `PARCEL #${no}`,
  ticketBanner: '*** TAKEAWAY ***',
  ticketOrder: (orderNo: string) => `Order ${orderNo}`,
  ticketByGuest: 'Guest order',
  ticketBy: (name: string) => `By ${name}`,
  ticketNote: (note: string) => `NOTE: ${note}`,
}
```

`src/lib/i18n/staff/bn/tickets.ts`:

```ts
import type { StaffText } from '../en'

export const tickets: StaffText['tickets'] = {
  printTicket: 'টিকেট প্রিন্ট করুন',
  printTicketFor: (orderNo) => `টিকেট ${orderNo} প্রিন্ট করুন`,
  printing: 'প্রিন্ট হচ্ছে…',
  takeaway: 'টেকঅ্যাওয়ে',
  parcelTicketLabel: (name, round) => `${name}, রাউন্ড ${round}`,
  newParcelTitle: (name) => `নতুন অর্ডার: ${name}`,
  placedBy: (name) => `অর্ডার নিয়েছেন ${name}`,
  placedByGuest: 'গ্রাহকের অর্ডার',
  stationTitle: 'কিচেন টিকেট',
  stationToggle: 'এই ডিভাইস কিচেন টিকেট প্রিন্ট করবে',
  stationHint:
    'কয়েকটি স্টেশন থাকলেও প্রতিটি নতুন অর্ডার একবারই প্রিন্ট হয়। ডিভাইস অফলাইনে থাকার সময় যেসব অর্ডার এসেছে, ফিরে এলে সেগুলো প্রিন্ট হবে (গত 30 মিনিটের)।',
  stationOn: 'এই ডিভাইসে নতুন অর্ডার প্রিন্ট হচ্ছে',
  printWith: 'যেভাবে প্রিন্ট হবে',
  bluetoothPrinter: (name) => `ব্লুটুথ প্রিন্টার: ${name}`,
  bluetoothNone: 'ব্লুটুথ প্রিন্টার (এই ডিভাইসে কোনোটি যুক্ত নেই)',
  browserPrint: 'ব্রাউজার প্রিন্ট',
  browserPrintHint:
    'পিসিতে ডায়ালগ ছাড়া প্রিন্ট করতে Chrome কিয়স্ক-প্রিন্টিং মোডে চালু করুন। ফোনে প্রতিটি টিকেটের জন্য প্রিন্ট ডায়ালগ খুলবে।',
  couldNotPrint: (orderNo) => `টিকেট ${orderNo} প্রিন্ট করা যায়নি`,
  printAgain: 'আবার প্রিন্ট করুন',
  dismiss: 'বাদ দিন',
  ticketTable: (label) => `টেবিল ${label}`,
  ticketParcel: (no) => `পার্সেল #${no}`,
  ticketBanner: '*** টেকঅ্যাওয়ে ***',
  ticketOrder: (orderNo) => `অর্ডার ${orderNo}`,
  ticketByGuest: 'গ্রাহকের অর্ডার',
  ticketBy: (name) => `অর্ডার নিয়েছেন ${name}`,
  ticketNote: (note) => `নোট: ${note}`,
}
```

Register the three areas: in `src/lib/i18n/staff/en/index.ts` add `import { takeOrder } from './takeOrder'`, `import { takeaway } from './takeaway'`, `import { tickets } from './tickets'` and the keys `takeOrder,`, `takeaway,`, `tickets,` to `staffEn` (after `tables,`); in `src/lib/i18n/staff/bn/index.ts` the same imports from `./takeOrder`, `./takeaway`, `./tickets` and the same three keys in `staffBn`.

- [ ] **Step 7: Run the tests and the checks**

Run: `npx vitest run && npx tsc --noEmit -p . && npx eslint src tests`
Expected: all pass (1602 + 11 new), no `tsc` or eslint output. (`tsc` checks every Bangla area against English.)

- [ ] **Step 8: Commit**

```bash
git add src/lib/orders/schemas.ts src/lib/orders/labels.ts src/lib/orders/build.ts src/lib/menu/cart.ts src/lib/menu/types.ts src/lib/menu/parse.ts 'src/app/t/[qrCode]/customer-header.tsx' src/lib/i18n.ts src/lib/i18n/staff/en/index.ts src/lib/i18n/staff/bn/index.ts src/lib/i18n/staff/en/takeOrder.ts src/lib/i18n/staff/bn/takeOrder.ts src/lib/i18n/staff/en/takeaway.ts src/lib/i18n/staff/bn/takeaway.ts src/lib/i18n/staff/en/tickets.ts src/lib/i18n/staff/bn/tickets.ts tests/unit/tab-labels.test.ts tests/unit/open-tabs-takeaway.test.ts tests/unit/staff-cart.test.ts
git commit -m "feat: parcels in the order model, tab names, staff texts for orders, takeaway and tickets" -m "Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>" -- src/lib/orders/schemas.ts src/lib/orders/labels.ts src/lib/orders/build.ts src/lib/menu/cart.ts src/lib/menu/types.ts src/lib/menu/parse.ts 'src/app/t/[qrCode]/customer-header.tsx' src/lib/i18n.ts src/lib/i18n/staff/en/index.ts src/lib/i18n/staff/bn/index.ts src/lib/i18n/staff/en/takeOrder.ts src/lib/i18n/staff/bn/takeOrder.ts src/lib/i18n/staff/en/takeaway.ts src/lib/i18n/staff/bn/takeaway.ts src/lib/i18n/staff/en/tickets.ts src/lib/i18n/staff/bn/tickets.ts tests/unit/tab-labels.test.ts tests/unit/open-tabs-takeaway.test.ts tests/unit/staff-cart.test.ts
```

---

### Task 3: Server actions: staff orders, parcels and ticket claims

**Files:**
- Create: `src/lib/orders/staff-order.ts`, `src/app/app/orders/staff-order-actions.ts`, `tests/unit/staff-order-actions.test.ts`
- Modify: `src/lib/orders/errors.ts`, `src/app/app/orders/actions.ts` (`handOverParcel`, `closeParcelUnpaid`), `src/app/app/kitchen/actions.ts` (`claimTicket`), `src/lib/i18n/staff/messages.ts`, `tests/unit/staff-messages.test.ts` (`SOURCES`)

**Interfaces:**
- Consumes: Task 1's RPCs; Task 2's `buildOrder`, `rpcLines`, `customerMenuSchema` (table nullable), `staffPlacedOrderSchema`; `billError` (`src/lib/bill/errors.ts`, falls back to `staffOrderError`).
- Produces:
  - `src/lib/orders/staff-order.ts`: `parcelCustomerSchema` (`{ name, phone, pickupTime }`, all strings, phone and pickupTime may be `''`), `type ParcelCustomer`, `staffOrderTargetSchema`, `type StaffOrderTarget = { kind: 'table'; tableId: string } | { kind: 'tab'; sessionId: string } | { kind: 'takeaway'; customer: ParcelCustomer }`, `targetArgs(target)`, constants `CUSTOMER_NAME_MESSAGE`, `CUSTOMER_PHONE_MESSAGE`, `PICKUP_TIME_MESSAGE`, `STAFF_ORDER_PAUSED`, `STAFF_ORDER_LINES`, `type StaffOrderResult = { ok: true; orderId: string; orderNo: number } | { ok: false; error: string; problems?: LineProblem[] }`.
  - `loadStaffMenu(): Promise<{ ok: true; menu: CustomerMenu } | { ok: false; error: string }>` and `placeStaffOrder(input: { requestId: string; target: StaffOrderTarget; lines: unknown }): Promise<StaffOrderResult>` (`src/app/app/orders/staff-order-actions.ts`, waiters and managers).
  - `handOverParcel(sessionId: string, prev: FormState, form: FormData): Promise<FormState>`; `closeParcelUnpaid(sessionId: string, prev: FormState, form: FormData): Promise<FormState>` (managers; field `reason`) in `src/app/app/orders/actions.ts`.
  - `claimTicket(orderId: string, deviceId: string): Promise<{ ok: true; print: boolean } | { ok: false; error: string }>` in `src/app/app/kitchen/actions.ts`.
  - `placeOrderRpcFailure` also maps `item_options_changed` (reason `options`); `staffOrderError` knows `table_inactive`, `ordering_paused`, `invalid_customer`, `not_a_parcel`, `parcel_not_ready`, `parcel_paid`.

- [ ] **Step 1: Write the failing tests**

`tests/unit/staff-order-actions.test.ts`:

```ts
import { describe, it, expect, vi, beforeEach } from 'vitest'

type DbError = { code?: string; message: string; details?: string }

const state = vi.hoisted(() => ({
  role: 'waiter' as 'waiter' | 'manager' | 'kitchen',
  rpc: [] as { fn: string; args: Record<string, unknown> }[],
  rpcResult: {} as Record<string, { data: unknown; error: DbError | null }>,
}))

vi.mock('server-only', () => ({}))
vi.mock('next/cache', () => ({ revalidatePath: () => {}, revalidateTag: () => {} }))
vi.mock('next/server', () => ({ after: () => {} }))
vi.mock('@/lib/push/notify', () => ({ notifyOrderReady: async () => {} }))
vi.mock('@/lib/auth/staff', () => ({
  requireStaff: async () => ({
    staffId: 's1',
    restaurantId: '0b0b0b0b-0000-4000-8000-000000000001',
    role: state.role,
    lang: 'en',
  }),
}))
vi.mock('@/lib/supabase/server', () => ({
  createClient: async () => ({
    rpc: async (fn: string, args: Record<string, unknown>) => {
      state.rpc.push({ fn, args })
      return state.rpcResult[fn] ?? { data: null, error: null }
    },
  }),
}))

import { loadStaffMenu, placeStaffOrder } from '@/app/app/orders/staff-order-actions'
import { closeParcelUnpaid, handOverParcel } from '@/app/app/orders/actions'
import { claimTicket } from '@/app/app/kitchen/actions'
import { GENERIC_ERROR } from '@/lib/actions'
import { CUSTOMER_NAME_MESSAGE, STAFF_ORDER_LINES, STAFF_ORDER_PAUSED } from '@/lib/orders/staff-order'
import { menu } from './fixtures/menu'

const RESTAURANT = '0b0b0b0b-0000-4000-8000-000000000001'
const TABLE = '1c0b2a52-6b1e-4c1a-9f3e-2b8c5d7e9a10'
const TAB = '7c0b2a52-6b1e-4c1a-9f3e-2b8c5d7e9a10'
const REQUEST = '0d3f8a52-6b1e-4c1a-9f3e-2b8c5d7e9a10'
const ORDER = '2e3f8a52-6b1e-4c1a-9f3e-2b8c5d7e9a10'
const staffMenu = { ...menu, table: null }
const biryani = { itemId: 'biryani', optionIds: ['raita', 'large'], qty: 2, note: ' less spicy ' }
const placed = { orderId: 'o1', orderNo: 12, status: 'placed', sessionId: TAB, duplicate: false }

function form(fields: Record<string, string>): FormData {
  const data = new FormData()
  for (const [key, value] of Object.entries(fields)) data.set(key, value)
  return data
}

const calls = (fn: string) => state.rpc.filter((call) => call.fn === fn)

beforeEach(() => {
  state.role = 'waiter'
  state.rpc = []
  state.rpcResult = { get_staff_menu: { data: staffMenu, error: null }, place_staff_order: { data: placed, error: null } }
})

describe('placeStaffOrder', () => {
  it('sends dish ids, quantities and notes (never prices) for a table', async () => {
    const result = await placeStaffOrder({ requestId: REQUEST, target: { kind: 'table', tableId: TABLE }, lines: [biryani] })
    expect(result).toEqual({ ok: true, orderId: 'o1', orderNo: 12 })
    expect(calls('get_staff_menu')[0].args).toEqual({ p_restaurant_id: RESTAURANT })
    expect(calls('place_staff_order')[0].args).toEqual({
      p_restaurant_id: RESTAURANT,
      p_request_id: REQUEST,
      p_lines: [{ itemId: 'biryani', optionIds: ['large', 'raita'], qty: 2, note: 'less spicy' }],
      p_table_id: TABLE,
    })
  })

  it('sends an open tab, or a new takeaway with its customer', async () => {
    await placeStaffOrder({ requestId: REQUEST, target: { kind: 'tab', sessionId: TAB }, lines: [biryani] })
    expect(calls('place_staff_order')[0].args.p_session_id).toBe(TAB)
    await placeStaffOrder({
      requestId: REQUEST,
      target: { kind: 'takeaway', customer: { name: ' Rahim ', phone: '', pickupTime: '18:30' } },
      lines: [biryani],
    })
    const args = calls('place_staff_order')[1].args
    expect(args.p_customer_name).toBe('Rahim')
    expect(args.p_pickup_time).toBe('18:30')
    expect('p_customer_phone' in args).toBe(false)
  })

  it('refuses a takeaway without a name before asking the database', async () => {
    const result = await placeStaffOrder({
      requestId: REQUEST,
      target: { kind: 'takeaway', customer: { name: '  ', phone: '', pickupTime: '' } },
      lines: [biryani],
    })
    expect(result).toEqual({ ok: false, error: CUSTOMER_NAME_MESSAGE })
    expect(state.rpc).toEqual([])
  })

  it('refuses a bad request id without any RPC', async () => {
    const result = await placeStaffOrder({ requestId: 'nope', target: { kind: 'table', tableId: TABLE }, lines: [biryani] })
    expect(result).toEqual({ ok: false, error: GENERIC_ERROR })
    expect(state.rpc).toEqual([])
  })

  it('says ordering is paused, like the guest menu', async () => {
    state.rpcResult.get_staff_menu = { data: { ...staffMenu, restaurant: { ...staffMenu.restaurant, orderingPaused: true } }, error: null }
    const result = await placeStaffOrder({ requestId: REQUEST, target: { kind: 'table', tableId: TABLE }, lines: [biryani] })
    expect(result).toEqual({ ok: false, error: STAFF_ORDER_PAUSED })
    expect(calls('place_staff_order')).toEqual([])
  })

  it('names the lines that cannot be ordered (shared rules) without placing anything', async () => {
    const result = await placeStaffOrder({
      requestId: REQUEST,
      target: { kind: 'table', tableId: TABLE },
      lines: [{ itemId: 'fish', optionIds: [], qty: 1, note: '' }],
    })
    expect(result).toMatchObject({ ok: false, error: STAFF_ORDER_LINES, problems: [{ itemId: 'fish', reason: 'unavailable' }] })
    expect(calls('place_staff_order')).toEqual([])
  })

  it('maps the database refusals', async () => {
    const target = { kind: 'tab' as const, sessionId: TAB }
    state.rpcResult.place_staff_order = { data: null, error: { message: 'item_unavailable', details: 'biryani' } }
    expect(await placeStaffOrder({ requestId: REQUEST, target, lines: [biryani] })).toMatchObject({
      error: STAFF_ORDER_LINES,
      problems: [{ itemId: 'biryani', reason: 'unavailable' }],
    })
    state.rpcResult.place_staff_order = { data: null, error: { message: 'item_options_changed', details: 'biryani' } }
    expect(await placeStaffOrder({ requestId: REQUEST, target, lines: [biryani] })).toMatchObject({
      problems: [{ itemId: 'biryani', reason: 'options' }],
    })
    state.rpcResult.place_staff_order = { data: null, error: { message: 'already_paid', details: '4' } }
    expect(await placeStaffOrder({ requestId: REQUEST, target, lines: [biryani] })).toEqual({
      ok: false,
      error: 'Already paid as bill #4',
    })
    state.rpcResult.place_staff_order = { data: null, error: { message: 'ordering_paused' } }
    expect(await placeStaffOrder({ requestId: REQUEST, target, lines: [biryani] })).toEqual({ ok: false, error: STAFF_ORDER_PAUSED })
    state.rpcResult.place_staff_order = { data: null, error: { message: 'table_inactive' } }
    expect(await placeStaffOrder({ requestId: REQUEST, target, lines: [biryani] })).toEqual({
      ok: false,
      error: 'This table is turned off. Turn it on in Tables to take its orders.',
    })
  })
})

describe('loadStaffMenu', () => {
  it('reads the restaurant menu for the picker', async () => {
    const result = await loadStaffMenu()
    expect(result.ok && result.menu.categories.length).toBe(2)
  })
})

describe('parcels', () => {
  it('hands a parcel over', async () => {
    expect(await handOverParcel(TAB, {}, form({}))).toEqual({})
    expect(calls('hand_over_parcel')[0].args).toEqual({ p_session_id: TAB })
  })
  it('only a manager closes a parcel with something to pay, with a reason', async () => {
    expect(await closeParcelUnpaid(TAB, {}, form({ reason: 'Never came' }))).toEqual({
      error: 'Only a manager can close a parcel without payment',
    })
    expect(calls('close_parcel_unpaid')).toEqual([])
    state.role = 'manager'
    expect(await closeParcelUnpaid(TAB, {}, form({ reason: '  Never came ' }))).toEqual({})
    expect(calls('close_parcel_unpaid')[0].args).toEqual({ p_session_id: TAB, p_reason: 'Never came' })
  })
})

describe('claimTicket', () => {
  it('tells the station whether to print', async () => {
    state.rpcResult.claim_kitchen_ticket = { data: true, error: null }
    expect(await claimTicket(ORDER, 'station-1')).toEqual({ ok: true, print: true })
    expect(calls('claim_kitchen_ticket')[0].args).toEqual({ p_order_id: ORDER, p_device_id: 'station-1' })
    state.rpcResult.claim_kitchen_ticket = { data: false, error: null }
    expect(await claimTicket(ORDER, 'station-1')).toEqual({ ok: true, print: false })
  })
  it('refuses a bad device id without asking the database', async () => {
    expect(await claimTicket(ORDER, '')).toEqual({ ok: false, error: GENERIC_ERROR })
    expect(calls('claim_kitchen_ticket')).toEqual([])
  })
})
```

- [ ] **Step 2: Run it to see it fail**

Run: `npx vitest run tests/unit/staff-order-actions.test.ts`
Expected: FAIL (cannot find `@/app/app/orders/staff-order-actions`).

- [ ] **Step 3: Validation and targets**

`src/lib/orders/staff-order.ts`:

```ts
import { z } from 'zod'
import type { LineProblem } from './build'

export const CUSTOMER_NAME_MESSAGE = "Enter the customer's name (up to 60 characters)"
export const CUSTOMER_PHONE_MESSAGE = 'Enter a phone number of 6 to 20 digits, or leave it empty'
export const PICKUP_TIME_MESSAGE = 'Enter a pickup time like 18:30, or leave it empty'
export const STAFF_ORDER_PAUSED = 'Ordering is paused right now.'
export const STAFF_ORDER_LINES = "Some dishes can't be ordered. Remove them and try again."

/** New takeaway: the customer's name (1–60 characters), and optionally a phone number and a pickup time today. */
export const parcelCustomerSchema = z.object({
  name: z
    .string()
    .trim()
    .min(1, CUSTOMER_NAME_MESSAGE)
    .refine((name) => Array.from(name).length <= 60, CUSTOMER_NAME_MESSAGE),
  phone: z
    .string()
    .trim()
    .refine((phone) => phone === '' || /^[0-9+ -]{6,20}$/.test(phone), CUSTOMER_PHONE_MESSAGE),
  pickupTime: z
    .string()
    .trim()
    .refine((time) => time === '' || /^([01]\d|2[0-3]):[0-5]\d$/.test(time), PICKUP_TIME_MESSAGE),
})
export type ParcelCustomer = z.infer<typeof parcelCustomerSchema>

/** Where a staff order goes: a table (its open tab or a new one), an open tab, or a new takeaway. */
export const staffOrderTargetSchema = z.discriminatedUnion('kind', [
  z.object({ kind: z.literal('table'), tableId: z.uuid() }),
  z.object({ kind: z.literal('tab'), sessionId: z.uuid() }),
  z.object({ kind: z.literal('takeaway'), customer: parcelCustomerSchema }),
])
export type StaffOrderTarget = z.infer<typeof staffOrderTargetSchema>

export type StaffOrderResult =
  | { ok: true; orderId: string; orderNo: number }
  | { ok: false; error: string; problems?: LineProblem[] }

type TargetArgs = {
  p_table_id?: string
  p_session_id?: string
  p_customer_name?: string
  p_customer_phone?: string
  p_pickup_time?: string
}

/** place_staff_order()'s target arguments (empty optional fields are left out: the database stores null). */
export function targetArgs(target: StaffOrderTarget): TargetArgs {
  switch (target.kind) {
    case 'table':
      return { p_table_id: target.tableId.toLowerCase() }
    case 'tab':
      return { p_session_id: target.sessionId.toLowerCase() }
    case 'takeaway':
      return {
        p_customer_name: target.customer.name,
        ...(target.customer.phone ? { p_customer_phone: target.customer.phone } : {}),
        ...(target.customer.pickupTime ? { p_pickup_time: target.customer.pickupTime } : {}),
      }
  }
}
```

- [ ] **Step 4: The error words**

In `src/lib/orders/errors.ts`:
1. Replace the body of `placeOrderRpcFailure`'s `if (error.message === 'item_unavailable') { ... }` block with:
```ts
  if (error.message === 'item_unavailable' || error.message === 'item_options_changed') {
    // Sold out, moved, or its options changed between reading the menu and placing: the detail is the dish id.
    const reason = error.message === 'item_unavailable' ? 'unavailable' : 'options'
    const problems: LineProblem[] = lines
      .filter((line) => line.payload.itemId === error.details)
      .map((line) => ({ key: line.key, itemId: line.payload.itemId, reason }))
    return problems.length > 0 ? { error: 'lines', problems } : null
  }
```
2. In `STAFF_ERRORS`, after `invalid_on_shift: ...,` add:
```ts
  table_inactive: 'This table is turned off. Turn it on in Tables to take its orders.',
  ordering_paused: 'Ordering is paused right now.',
  invalid_customer: "Enter the customer's name (up to 60 characters)",
  not_a_parcel: 'This is not a takeaway parcel.',
  parcel_not_ready: 'Hand it over once every round is ready.',
  parcel_paid: "This parcel is already paid, so its rounds can't be rejected.",
```

- [ ] **Step 5: The actions**

`src/app/app/orders/staff-order-actions.ts`:

```ts
'use server'

import { revalidatePath } from 'next/cache'
import { requireStaff } from '@/lib/auth/staff'
import { createClient } from '@/lib/supabase/server'
import { GENERIC_ERROR, fail, parseId } from '@/lib/actions'
import { firstIssue } from '@/lib/forms'
import { billError } from '@/lib/bill/errors'
import { customerMenuSchema } from '@/lib/menu/parse'
import type { CustomerMenu } from '@/lib/menu/types'
import { buildOrder, rpcLines } from '@/lib/orders/build'
import { placeOrderRpcFailure, staffOrderError } from '@/lib/orders/errors'
import { staffPlacedOrderSchema } from '@/lib/orders/schemas'
import {
  STAFF_ORDER_LINES,
  STAFF_ORDER_PAUSED,
  staffOrderTargetSchema,
  targetArgs,
  type StaffOrderResult,
  type StaffOrderTarget,
} from '@/lib/orders/staff-order'

/** The staff picker's menu: the guest menu (both names, sizes, extras, sold-out dishes) of this restaurant. */
export async function loadStaffMenu(): Promise<{ ok: true; menu: CustomerMenu } | { ok: false; error: string }> {
  const staff = await requireStaff(['waiter', 'manager'])
  const supabase = await createClient()
  const { data, error } = await supabase.rpc('get_staff_menu', { p_restaurant_id: staff.restaurantId })
  if (error) return { ok: false, error: staffOrderError(error) ?? fail('load staff menu', error) }
  const parsed = customerMenuSchema.safeParse(data)
  if (!parsed.success) return { ok: false, error: fail('read staff menu', { message: parsed.error.message }) }
  return { ok: true, menu: parsed.data }
}

/**
 * A waiter or manager places an order. The cart is checked with the guest menu's own rules first (for per-line
 * messages); place_staff_order() then prices it from the menu again and puts it straight into the kitchen. The
 * request id is made once per cart in the picker, so a repeated tap returns the same order.
 */
export async function placeStaffOrder(input: {
  requestId: string
  target: StaffOrderTarget
  lines: unknown
}): Promise<StaffOrderResult> {
  const staff = await requireStaff(['waiter', 'manager'])
  const requestId = parseId(input?.requestId)
  if (!requestId) return { ok: false, error: GENERIC_ERROR }
  const target = staffOrderTargetSchema.safeParse(input?.target)
  if (!target.success) return { ok: false, error: firstIssue(target.error) }

  const supabase = await createClient()
  const { data: menuData, error: menuError } = await supabase.rpc('get_staff_menu', { p_restaurant_id: staff.restaurantId })
  if (menuError) return { ok: false, error: staffOrderError(menuError) ?? fail('read menu for staff order', menuError) }
  const menu = customerMenuSchema.safeParse(menuData)
  if (!menu.success) return { ok: false, error: fail('parse menu for staff order', { message: menu.error.message }) }
  if (menu.data.restaurant.orderingPaused) return { ok: false, error: STAFF_ORDER_PAUSED }
  const built = buildOrder(menu.data, input.lines)
  if (!built.ok) {
    return built.reason === 'invalid'
      ? { ok: false, error: GENERIC_ERROR }
      : { ok: false, error: STAFF_ORDER_LINES, problems: built.problems }
  }

  const { data, error } = await supabase.rpc('place_staff_order', {
    p_restaurant_id: staff.restaurantId,
    p_request_id: requestId,
    p_lines: rpcLines(built.lines),
    ...targetArgs(target.data),
  })
  revalidatePath('/app/live')
  revalidatePath('/app/kitchen')
  revalidatePath('/app')
  if (error) {
    const failure = placeOrderRpcFailure(error, built.lines)
    if (failure?.error === 'lines') return { ok: false, error: STAFF_ORDER_LINES, problems: failure.problems }
    return { ok: false, error: billError(error) ?? fail('place staff order', error) }
  }
  const placed = staffPlacedOrderSchema.safeParse(data)
  if (!placed.success) return { ok: false, error: fail('read staff order', { message: placed.error.message }) }
  return { ok: true, orderId: placed.data.orderId, orderNo: placed.data.orderNo }
}
```

(`placeOrderRpcFailure` maps `ordering_paused` and `table_inactive` too, but only its `lines` answer is used here; the rest go through `billError` → `staffOrderError`, which has the staff wording.)

Append to `src/app/app/orders/actions.ts`:

```ts
/* eslint-disable-next-line @typescript-eslint/no-unused-vars */
export async function handOverParcel(sessionId: string, _prev: FormState, _form: FormData): Promise<FormState> {
  await requireStaff(['waiter', 'manager'])
  const id = parseId(sessionId)
  if (!id) return { error: TAB_NOT_FOUND }
  const supabase = await createClient()
  return transition('hand over parcel', supabase.rpc('hand_over_parcel', { p_session_id: id }))
}

/** A no-show (managers): a parcel with something to pay that nobody collected. Rounds in the kitchen are cancelled. */
export async function closeParcelUnpaid(sessionId: string, _prev: FormState, form: FormData): Promise<FormState> {
  const staff = await requireStaff(['waiter', 'manager'])
  if (staff.role !== 'manager') return { error: 'Only a manager can close a parcel without payment' }
  const id = parseId(sessionId)
  if (!id) return { error: TAB_NOT_FOUND }
  const reason = String(form.get('reason') ?? '').trim()
  if (reason.length < 3 || reason.length > 140) return { error: WALKOUT_REASON_MESSAGE, values: formValues(form) }
  const supabase = await createClient()
  return transition(
    'close parcel unpaid',
    supabase.rpc('close_parcel_unpaid', { p_session_id: id, p_reason: reason }),
    formValues(form),
  )
}
```

Append to `src/app/app/kitchen/actions.ts` (and add `GENERIC_ERROR` to its `@/lib/actions` import):

```ts
/**
 * A printer station asks to print an order's ticket: true for exactly one station per order (claim_kitchen_ticket).
 * No revalidation: the claim changes the order row, and Live updates refresh every board.
 */
export async function claimTicket(
  orderId: string,
  deviceId: string,
): Promise<{ ok: true; print: boolean } | { ok: false; error: string }> {
  await requireStaff(['kitchen', 'manager'])
  const id = parseId(orderId)
  if (!id || typeof deviceId !== 'string' || deviceId.length < 1 || deviceId.length > 64) {
    return { ok: false, error: GENERIC_ERROR }
  }
  const supabase = await createClient()
  const { data, error } = await supabase.rpc('claim_kitchen_ticket', { p_order_id: id, p_device_id: deviceId })
  if (error) return { ok: false, error: staffOrderError(error) ?? fail('claim kitchen ticket', error) }
  return { ok: true, print: data === true }
}
```

- [ ] **Step 6: Bangla for every new message**

In `src/lib/i18n/staff/messages.ts`, in `BN` under `// Kitchen, orders, tables, help calls`, add:

```ts
  "Enter the customer's name (up to 60 characters)": 'গ্রাহকের নাম লিখুন (সর্বোচ্চ 60 অক্ষর)',
  'Enter a phone number of 6 to 20 digits, or leave it empty': '6 থেকে 20 অঙ্কের ফোন নম্বর লিখুন, অথবা খালি রাখুন',
  'Enter a pickup time like 18:30, or leave it empty': 'নেওয়ার সময় লিখুন, যেমন 18:30, অথবা খালি রাখুন',
  'Ordering is paused right now.': 'এখন অর্ডার নেওয়া বন্ধ আছে।',
  "Some dishes can't be ordered. Remove them and try again.": 'কিছু খাবার অর্ডার করা যাচ্ছে না। সেগুলো সরিয়ে আবার চেষ্টা করুন।',
  'This table is turned off. Turn it on in Tables to take its orders.':
    'এই টেবিলটি বন্ধ করা আছে। অর্ডার নিতে টেবিল পেজ থেকে এটি চালু করুন।',
  'This is not a takeaway parcel.': 'এটি টেকঅ্যাওয়ে পার্সেল নয়।',
  'Hand it over once every round is ready.': 'প্রতিটি রাউন্ড রেডি হলে তারপর হাতে দিন।',
  "This parcel is already paid, so its rounds can't be rejected.":
    'এই পার্সেলের পেমেন্ট আগেই হয়ে গেছে, তাই এর রাউন্ড ফিরিয়ে দেওয়া যাবে না।',
  'Only a manager can close a parcel without payment': 'শুধু একজন ম্যানেজার পেমেন্ট ছাড়া পার্সেল বন্ধ করতে পারেন',
```

In `tests/unit/staff-messages.test.ts`, add `'src/lib/orders/staff-order.ts',` to `SOURCES` (after `'src/lib/orders/errors.ts',`).

- [ ] **Step 7: Run the tests and the checks**

Run: `npx vitest run && npx tsc --noEmit -p . && npx eslint src tests`
Expected: all pass, including `staff-messages.test.ts` (it finds the new messages and their Bangla).

- [ ] **Step 8: Commit**

```bash
git add src/lib/orders/staff-order.ts src/lib/orders/errors.ts src/app/app/orders/staff-order-actions.ts src/app/app/orders/actions.ts src/app/app/kitchen/actions.ts src/lib/i18n/staff/messages.ts tests/unit/staff-messages.test.ts tests/unit/staff-order-actions.test.ts
git commit -m "feat: server actions for staff orders, parcel hand-over and no-shows, and ticket claims" -m "Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>" -- src/lib/orders/staff-order.ts src/lib/orders/errors.ts src/app/app/orders/staff-order-actions.ts src/app/app/orders/actions.ts src/app/app/kitchen/actions.ts src/lib/i18n/staff/messages.ts tests/unit/staff-messages.test.ts tests/unit/staff-order-actions.test.ts
```

---

### Task 4: The staff menu picker and Take order on Live tables

**Files:**
- Create: `src/app/app/live/take-order.tsx`, `src/app/app/live/staff-dish-form.tsx`, `src/app/app/live/free-tables.tsx`
- Modify: `src/app/app/live/tab-card.tsx` (Take order button; export `RoundRow`, `reduceTabOrders`, `OptimisticOrder`, `OrderOptimisticAction`), `src/app/app/live/page.tsx`, `tests/unit/staff-no-english.test.ts` (`GUARDED`)

**Interfaces:**
- Consumes: `loadStaffMenu`, `placeStaffOrder` (Task 3); `StaffOrderTarget` (Task 3); `reconcileCart`, `addLine`, `setLineQty`, `removeLine`, `emptyCart`, `serializeCart` (`src/lib/menu/cart.ts`); `validateSelection`, `lineTotal`, `isOrderable`, `MAX_QTY` (`src/lib/menu/pricing.ts`); `requestIdFor`, `newRequestId` (`src/lib/orders/request.ts`); `tabName` (Task 2).
- Produces:
  - `TakeOrderHost({ children })`, `useTakeOrder(): ((request: TakeOrderRequest, opener: HTMLElement) => void) | null`, `type TakeOrderRequest = { target: StaffOrderTarget; name: string }` in `take-order.tsx`.
  - `StaffDishForm({ item, onAdd, onBack }: { item: MenuItem; onAdd: (line: CartLine) => void; onBack: () => void })`.
  - `FreeTables({ tables }: { tables: { id: string; label: string }[] })`.
  - Exports from `tab-card.tsx`: `type OptimisticOrder`, `type OrderOptimisticAction`, `reduceTabOrders`, `RoundRow`.

- [ ] **Step 1: Guard the new screen files first (the scanner fails until they exist and are clean)**

In `tests/unit/staff-no-english.test.ts`, add to `GUARDED` after `'src/app/app/live/bill-panel.tsx',`:

```ts
  'src/app/app/live/take-order.tsx',
  'src/app/app/live/staff-dish-form.tsx',
  'src/app/app/live/free-tables.tsx',
```

Run: `npx vitest run tests/unit/staff-no-english.test.ts`
Expected: FAIL ("lists no file that does not exist").

- [ ] **Step 2: The dish form (sizes, extras, quantity, note: the guest menu's rules)**

`src/app/app/live/staff-dish-form.tsx`:

```tsx
'use client'

import { useState } from 'react'
import { DialogBody, DialogFooter } from '@/components/form-dialog'
import { MinusIcon, PlusIcon } from '@/components/icons'
import { useStaffLang, useT } from '@/components/staff-text'
import { localized } from '@/lib/i18n'
import { formatTaka } from '@/lib/money'
import { MAX_QTY, lineTotal, validateSelection, type Selection, type SelectionError } from '@/lib/menu/pricing'
import { MAX_NOTE, type CartLine } from '@/lib/menu/cart'
import type { MenuItem, MenuOptionGroup } from '@/lib/menu/types'

/** One dish in the staff picker: both names, its option groups with the guest menu's rules, quantity and a note. */
export function StaffDishForm({
  item,
  onAdd,
  onBack,
}: {
  item: MenuItem
  onAdd: (line: CartLine) => void
  onBack: () => void
}) {
  const t = useT()
  const lang = useStaffLang()
  const [selection, setSelection] = useState<Selection>({})
  const [qty, setQty] = useState(1)
  const [note, setNote] = useState('')
  const [errors, setErrors] = useState<SelectionError[]>([])
  const chosenIds = item.groups.flatMap((group) => selection[group.id] ?? [])
  const groups = item.groups.filter((group) => group.options.length > 0)
  const price = lineTotal(item, chosenIds, qty)

  function choose(group: MenuOptionGroup, optionId: string | null, checked: boolean) {
    setErrors([])
    setSelection((current) => {
      const picked = current[group.id] ?? []
      if (group.maxSelect === 1) return { ...current, [group.id]: optionId && checked ? [optionId] : [] }
      if (!optionId) return current
      return { ...current, [group.id]: checked ? [...picked, optionId] : picked.filter((id) => id !== optionId) }
    })
  }

  function errorFor(group: MenuOptionGroup, name: string): string | null {
    const error = errors.find((candidate) => candidate.groupId === group.id)
    if (!error) return null
    return error.reason === 'too_many'
      ? t.takeOrder.chooseAtMost(name, group.maxSelect)
      : t.takeOrder.chooseAtLeast(name, Math.max(1, group.minSelect))
  }

  function submit() {
    const result = validateSelection(item, selection)
    if (!result.ok) {
      setErrors(result.errors)
      return
    }
    onAdd({ itemId: item.id, optionIds: result.optionIds, qty, note })
  }

  return (
    <form
      aria-label={item.nameEn}
      className="flex min-h-0 flex-1 flex-col"
      onSubmit={(event) => {
        event.preventDefault()
        submit()
      }}
    >
      <DialogBody>
        <div>
          <h3 className="text-base font-semibold text-ink">{item.nameEn}</h3>
          {item.nameBn && (
            <p lang="bn" className="text-sm text-neutral-600">
              {item.nameBn}
            </p>
          )}
        </div>
        {groups.map((group) => {
          const name = localized(lang, group.nameEn, group.nameBn)
          const picked = selection[group.id] ?? []
          const single = group.maxSelect === 1
          const error = errorFor(group, name)
          return (
            <fieldset key={group.id} className="space-y-1.5">
              <legend className="mb-1 text-sm font-semibold text-ink">
                {name} <span className="chip ml-1 bg-mist text-xs text-neutral-600">{t.takeOrder.groupRule(group.minSelect, group.maxSelect)}</span>
              </legend>
              {single && group.minSelect === 0 && (
                <label className="flex min-h-11 items-center gap-2 rounded-lg border border-line px-3 text-sm">
                  <input type="radio" name={group.id} checked={picked.length === 0} onChange={() => choose(group, null, true)} />
                  {t.takeOrder.none}
                </label>
              )}
              {group.options.map((option) => {
                const checked = picked.includes(option.id)
                const full = !single && !checked && picked.length >= group.maxSelect
                return (
                  <label key={option.id} className="flex min-h-11 items-center gap-2 rounded-lg border border-line px-3 text-sm">
                    <input
                      type={single ? 'radio' : 'checkbox'}
                      name={group.id}
                      checked={checked}
                      disabled={full}
                      onChange={(event) => choose(group, option.id, event.currentTarget.checked)}
                    />
                    <span className="flex-1">{localized(lang, option.nameEn, option.nameBn)}</span>
                    {option.priceDelta > 0 && <span className="tabular-nums text-neutral-600">+{formatTaka(option.priceDelta)}</span>}
                  </label>
                )
              })}
              {error && (
                <p role="alert" className="text-sm font-medium text-red-700">
                  {error}
                </p>
              )}
            </fieldset>
          )
        })}
        <div className="flex items-center gap-3">
          <span className="text-sm font-semibold text-ink">{t.takeOrder.quantity}</span>
          <button
            type="button"
            aria-label={t.takeOrder.decrease}
            disabled={qty <= 1}
            onClick={() => setQty((current) => current - 1)}
            className="btn-secondary min-h-11 min-w-11 justify-center"
          >
            <MinusIcon />
          </button>
          <span className="w-8 text-center font-semibold tabular-nums">{qty}</span>
          <button
            type="button"
            aria-label={t.takeOrder.increase}
            disabled={qty >= MAX_QTY}
            onClick={() => setQty((current) => current + 1)}
            className="btn-secondary min-h-11 min-w-11 justify-center"
          >
            <PlusIcon />
          </button>
        </div>
        <label className="block">
          <span className="mb-1.5 block text-sm font-medium text-neutral-700">{t.takeOrder.noteLabel}</span>
          <textarea
            value={note}
            onChange={(event) => setNote(event.currentTarget.value)}
            maxLength={MAX_NOTE}
            rows={2}
            placeholder={t.takeOrder.notePlaceholder}
            className="input"
          />
        </label>
      </DialogBody>
      <DialogFooter>
        <button type="button" onClick={onBack} className="btn-secondary min-h-11">
          {t.takeOrder.back}
        </button>
        <button type="submit" className="btn min-h-11">
          {t.takeOrder.addToOrder(formatTaka(price))}
        </button>
      </DialogFooter>
    </form>
  )
}
```

- [ ] **Step 3: The picker panel and its host**

`src/app/app/live/take-order.tsx`:

```tsx
'use client'

import { useRouter } from 'next/navigation'
import { createContext, useCallback, useContext, useEffect, useState, useTransition, type ReactNode } from 'react'
import { DialogBody, DialogFooter, FormDialog } from '@/components/form-dialog'
import { MinusIcon, PlusIcon } from '@/components/icons'
import { useMessage, useStaffLang, useT } from '@/components/staff-text'
import { GENERIC_ERROR } from '@/lib/actions'
import { localized } from '@/lib/i18n'
import type { StaffText } from '@/lib/i18n/staff'
import { formatTaka } from '@/lib/money'
import { MAX_QTY, isOrderable } from '@/lib/menu/pricing'
import { addLine, emptyCart, reconcileCart, removeLine, serializeCart, setLineQty, type Cart } from '@/lib/menu/cart'
import type { CustomerMenu, MenuItem } from '@/lib/menu/types'
import type { LineProblem, LineProblemReason } from '@/lib/orders/build'
import { newRequestId, requestIdFor, type PendingRequest } from '@/lib/orders/request'
import type { StaffOrderTarget } from '@/lib/orders/staff-order'
import { loadStaffMenu, placeStaffOrder } from '../orders/staff-order-actions'
import { StaffDishForm } from './staff-dish-form'

/** What Take order opens: where the order goes, and the name shown in the panel's title. */
export type TakeOrderRequest = { target: StaffOrderTarget; name: string }
type OpenTakeOrder = (request: TakeOrderRequest, opener: HTMLElement) => void

const TakeOrderContext = createContext<OpenTakeOrder | null>(null)

/** Opens the staff menu picker (null outside a TakeOrderHost). */
export function useTakeOrder(): OpenTakeOrder | null {
  return useContext(TakeOrderContext)
}

/** Holds the open picker above the cards, so a Live update re-rendering the cards does not close it. */
export function TakeOrderHost({ children }: { children: ReactNode }) {
  const [open, setOpen] = useState<{ request: TakeOrderRequest; opener: HTMLElement } | null>(null)
  const openTakeOrder = useCallback<OpenTakeOrder>((request, opener) => setOpen({ request, opener }), [])
  return (
    <TakeOrderContext.Provider value={openTakeOrder}>
      {children}
      {open && <TakeOrderPanel request={open.request} opener={open.opener} onClose={() => setOpen(null)} />}
    </TakeOrderContext.Provider>
  )
}

function problemText(t: StaffText, reason: LineProblemReason): string {
  switch (reason) {
    case 'gone':
      return t.takeOrder.lineGone
    case 'unavailable':
      return t.takeOrder.lineSoldOut
    case 'options':
      return t.takeOrder.lineOptionsChanged
    case 'quantity':
      return t.takeOrder.lineTooMany(MAX_QTY)
  }
}

/**
 * The staff menu picker: the menu with both names (sold-out dishes shown, not addable), a dish's options, the cart
 * and Place order. The cart lives only in this panel. One request id per cart: a repeated tap (or a retry after a lost
 * response) returns the same order.
 */
function TakeOrderPanel({ request, opener, onClose }: { request: TakeOrderRequest; opener: HTMLElement; onClose: () => void }) {
  const t = useT()
  const lang = useStaffLang()
  const message = useMessage()
  const router = useRouter()
  const [menu, setMenu] = useState<CustomerMenu | null>(null)
  const [loadError, setLoadError] = useState<string | null>(null)
  const [attempt, setAttempt] = useState(0)
  const [cart, setCart] = useState<Cart>(() => emptyCart())
  const [dish, setDish] = useState<MenuItem | null>(null)
  const [pending, setPending] = useState<PendingRequest | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [problems, setProblems] = useState<LineProblem[]>([])
  const [placing, startPlacing] = useTransition()

  useEffect(() => {
    let cancelled = false
    loadStaffMenu().then(
      (result) => {
        if (cancelled) return
        if (result.ok) {
          setMenu(result.menu)
          setLoadError(null)
        } else {
          setLoadError(result.error)
        }
      },
      () => {
        if (!cancelled) setLoadError(GENERIC_ERROR)
      },
    )
    return () => {
      cancelled = true
    }
  }, [attempt])

  const priced = menu ? reconcileCart(cart, menu) : null
  const paused = menu?.restaurant.orderingPaused ?? false
  const lines = priced?.lines ?? []

  function change(update: (current: Cart) => Cart) {
    setError(null)
    setProblems([])
    setCart((current) => update(menu ? reconcileCart(current, menu).cart : current))
  }

  function place() {
    if (!priced || priced.lines.length === 0) return
    const next = requestIdFor(pending ? JSON.stringify(pending) : null, serializeCart(priced.cart), newRequestId)
    setPending(next)
    setError(null)
    startPlacing(async () => {
      try {
        const result = await placeStaffOrder({ requestId: next.requestId, target: request.target, lines: priced.cart.lines })
        if (result.ok) {
          onClose()
          router.refresh()
          return
        }
        setError(result.error)
        setProblems(result.problems ?? [])
      } catch {
        // The order may or may not have gone through: a retry sends the same request id, so it can't be placed twice.
        setError(GENERIC_ERROR)
      }
    })
  }

  return (
    <FormDialog title={t.takeOrder.panelTitle(request.name)} description={t.takeOrder.panelHint} variant="panel" onClose={onClose} opener={opener}>
      {dish ? (
        <StaffDishForm
          key={dish.id}
          item={dish}
          onAdd={(line) => {
            change((current) => addLine(current, line))
            setDish(null)
          }}
          onBack={() => setDish(null)}
        />
      ) : (
        <>
          <DialogBody>
            {!menu && !loadError && <p className="text-sm text-muted">{t.takeOrder.loadingMenu}</p>}
            {loadError && (
              <div className="space-y-2">
                <p role="alert" className="text-sm font-medium text-red-700">
                  {message(loadError)}
                </p>
                <button type="button" onClick={() => setAttempt(attempt + 1)} className="btn-secondary min-h-10">
                  {t.common.tryAgain}
                </button>
              </div>
            )}
            {paused && (
              <p role="status" className="rounded-lg border border-amber-200 bg-amber-50 p-3 text-sm text-amber-900">
                {t.takeOrder.paused}
              </p>
            )}
            {menu && <MenuList menu={menu} canOrder={!paused} onPick={setDish} />}
            {menu && (
              <section aria-label={t.takeOrder.thisOrder} className="space-y-2">
                <h3 className="text-sm font-bold uppercase tracking-wide text-ink">{t.takeOrder.thisOrder}</h3>
                {lines.length === 0 ? (
                  <p className="text-sm text-muted">{t.takeOrder.noDishesYet}</p>
                ) : (
                  <ul className="divide-y divide-line">
                    {lines.map((line) => {
                      const name = localized(lang, line.item.nameEn, line.item.nameBn)
                      const problem = problems.find((candidate) => candidate.key === line.key)
                      return (
                        <li key={line.key} aria-label={name} className="space-y-1 py-2">
                          <div className="flex gap-3 text-sm">
                            <span className="min-w-0 flex-1">
                              <span className="font-semibold text-ink">{name}</span>
                              {line.options.length > 0 && (
                                <span className="block text-neutral-500">
                                  {line.options.map((option) => localized(lang, option.nameEn, option.nameBn)).join(' • ')}
                                </span>
                              )}
                              {line.note && <span className="block text-neutral-500">{t.takeOrder.note(line.note)}</span>}
                            </span>
                            <span className="tabular-nums text-ink">{formatTaka(line.lineTotal)}</span>
                          </div>
                          <div className="flex items-center gap-2">
                            <button
                              type="button"
                              aria-label={t.takeOrder.decreaseLine(name)}
                              onClick={() => change((current) => setLineQty(current, line.key, line.qty - 1))}
                              className="btn-secondary min-h-10 min-w-10 justify-center"
                            >
                              <MinusIcon />
                            </button>
                            <span className="w-6 text-center font-semibold tabular-nums">{line.qty}</span>
                            <button
                              type="button"
                              aria-label={t.takeOrder.increaseLine(name)}
                              disabled={line.qty >= MAX_QTY}
                              onClick={() => change((current) => setLineQty(current, line.key, line.qty + 1))}
                              className="btn-secondary min-h-10 min-w-10 justify-center"
                            >
                              <PlusIcon />
                            </button>
                            <button
                              type="button"
                              aria-label={t.takeOrder.removeLine(name)}
                              onClick={() => change((current) => removeLine(current, line.key))}
                              className="ml-auto inline-flex min-h-10 items-center px-2 text-sm font-medium text-red-700 underline"
                            >
                              {t.common.remove}
                            </button>
                          </div>
                          {problem && (
                            <p role="alert" className="text-sm font-medium text-red-700">
                              {problemText(t, problem.reason)}
                            </p>
                          )}
                        </li>
                      )
                    })}
                  </ul>
                )}
              </section>
            )}
          </DialogBody>
          <DialogFooter
            message={
              <div className="space-y-1">
                {error && (
                  <p role="alert" className="text-sm font-medium text-red-700">
                    {message(error)}
                  </p>
                )}
                <p className="flex justify-between text-sm font-semibold tabular-nums text-ink">
                  <span>{t.takeOrder.total}</span>
                  <span>{formatTaka(priced?.total ?? 0)}</span>
                </p>
              </div>
            }
          >
            <button type="button" onClick={onClose} className="btn-secondary min-h-11">
              {t.common.cancel}
            </button>
            <button type="button" onClick={place} disabled={lines.length === 0 || paused || placing} className="btn min-h-11">
              {placing ? t.takeOrder.placing : t.takeOrder.placeOrder}
            </button>
          </DialogFooter>
        </>
      )}
    </FormDialog>
  )
}

/** Every category and dish, both names; sold-out dishes are shown but can't be added. */
function MenuList({ menu, canOrder, onPick }: { menu: CustomerMenu; canOrder: boolean; onPick: (item: MenuItem) => void }) {
  const t = useT()
  const categories = menu.categories.filter((category) => category.items.length > 0)
  if (categories.length === 0) return <p className="text-sm text-muted">{t.takeOrder.emptyMenu}</p>
  return (
    <div className="space-y-4">
      {categories.map((category) => (
        <section key={category.id} aria-label={category.nameEn} className="space-y-2">
          <h3 className="text-sm font-bold uppercase tracking-wide text-ink">
            {category.nameEn}
            {category.nameBn && (
              <span lang="bn" className="ml-2 font-semibold normal-case text-neutral-600">
                {category.nameBn}
              </span>
            )}
          </h3>
          <ul className="divide-y divide-line rounded-xl border border-line">
            {category.items.map((item) => {
              const orderable = isOrderable(item)
              return (
                <li key={item.id} className="flex items-center gap-3 px-3 py-2">
                  <span className="min-w-0 flex-1">
                    <span className={`block text-sm font-semibold ${orderable ? 'text-ink' : 'text-neutral-500 line-through'}`}>
                      {item.nameEn}
                    </span>
                    {item.nameBn && (
                      <span lang="bn" className="block text-sm text-neutral-600">
                        {item.nameBn}
                      </span>
                    )}
                  </span>
                  <span className="text-sm tabular-nums text-ink">{formatTaka(item.price)}</span>
                  {orderable ? (
                    <button
                      type="button"
                      disabled={!canOrder}
                      aria-label={t.takeOrder.addDish(item.nameEn)}
                      onClick={() => onPick(item)}
                      className="btn-secondary min-h-10"
                    >
                      <PlusIcon className="h-4 w-4" />
                      {t.takeOrder.add}
                    </button>
                  ) : (
                    <span className="chip bg-amber-50 text-amber-800">{t.takeOrder.soldOut}</span>
                  )}
                </li>
              )
            })}
          </ul>
        </section>
      ))}
    </div>
  )
}
```

- [ ] **Step 4: Free tables**

`src/app/app/live/free-tables.tsx`:

```tsx
'use client'

import { useT } from '@/components/staff-text'
import { useTakeOrder } from './take-order'

/** Active tables with no open tab: Take order opens one (place_staff_order joins or opens the table's tab). */
export function FreeTables({ tables }: { tables: { id: string; label: string }[] }) {
  const t = useT()
  const openTakeOrder = useTakeOrder()
  if (tables.length === 0) return null
  return (
    <section aria-label={t.takeOrder.freeTables} className="space-y-2">
      <h2 className="text-sm font-bold uppercase tracking-wide text-ink">{t.takeOrder.freeTables}</h2>
      <p className="text-sm text-muted">{t.takeOrder.freeTablesHint}</p>
      <ul className="flex flex-wrap gap-2">
        {tables.map((table) => {
          const name = t.common.table(table.label)
          return (
            <li key={table.id}>
              <button
                type="button"
                aria-haspopup="dialog"
                aria-label={t.takeOrder.takeOrderFor(name)}
                disabled={!openTakeOrder}
                onClick={(event) => openTakeOrder?.({ target: { kind: 'table', tableId: table.id }, name }, event.currentTarget)}
                className="inline-flex min-h-11 min-w-14 items-center justify-center rounded-lg border border-line bg-white px-3 text-sm font-bold text-ink hover:bg-mist"
              >
                {table.label}
              </button>
            </li>
          )
        })}
      </ul>
    </section>
  )
}
```

- [ ] **Step 5: Take order on every tab card, and the exports the parcel card needs**

In `src/app/app/live/tab-card.tsx`:
1. Change `type OptimisticOrder = ...` to `export type OptimisticOrder = ...`, `type OrderOptimisticAction = ...` to `export type OrderOptimisticAction = ...`, `function reduceTabOrders(` to `export function reduceTabOrders(`, and `function RoundRow(` to `export function RoundRow(`.
2. Add imports: `import { tabName } from '@/lib/orders/labels'` and `import { useTakeOrder } from './take-order'`.
3. In `TabCard`, after `const openBill = useOpenBill()` add `const openTakeOrder = useTakeOrder()` and `const name = tabName(t, tab)`.
4. Directly after the `{orders.length === 0 && ...}` line, add:
```tsx
      {openTakeOrder && (
        <button
          type="button"
          aria-haspopup="dialog"
          onClick={(event) => openTakeOrder({ target: { kind: 'tab', sessionId: tab.id }, name }, event.currentTarget)}
          className="btn-secondary min-h-11 w-full sm:w-auto"
        >
          {t.takeOrder.takeOrder}
        </button>
      )}
```

- [ ] **Step 6: Live tables: the host and the free tables**

In `src/app/app/live/page.tsx`:
1. Add imports: `import { sortByLabel } from '@/lib/tables'`, `import { TakeOrderHost } from './take-order'`, `import { FreeTables } from './free-tables'`.
2. Replace the `const [tabs, calls] = await Promise.all([ ... ])` statement with:
```tsx
  const [tabs, calls, tables] = await Promise.all([
    loadOpenTabs(supabase, staff.restaurantId),
    loadActiveCalls(supabase, staff.restaurantId),
    supabase.from('tables').select('id, label').eq('restaurant_id', staff.restaurantId).eq('active', true),
  ])
  if (tables.error) throw tables.error
```
3. After `const sorted = ...` add:
```tsx
  // Labels are unique per restaurant: a table with an open tab is not free.
  const busy = new Set(tabs.filter((tab) => tab.kind !== 'takeaway').map((tab) => tab.tableLabel))
  const free = sortByLabel(tables.data.filter((table) => !busy.has(table.label)))
```
4. Wrap everything from `<ReadyList tabs={sorted} />` through the closing `</BillPanelHost>` in `<TakeOrderHost> ... </TakeOrderHost>`, and put `<FreeTables tables={free} />` right after the closing `</BillPanelHost>` (inside `TakeOrderHost`).

- [ ] **Step 7: Run the checks and the live specs**

Run: `npx vitest run && npx tsc --noEmit -p . && npx eslint src tests`, then `caffeinate -i npx playwright test e2e/live-tables.spec.ts --workers=1`.
Expected: all pass (the scanner passes for the three new files; live-tables is unchanged in behaviour).

- [ ] **Step 8: Commit**

```bash
git add src/app/app/live/take-order.tsx src/app/app/live/staff-dish-form.tsx src/app/app/live/free-tables.tsx src/app/app/live/tab-card.tsx src/app/app/live/page.tsx tests/unit/staff-no-english.test.ts
git commit -m "feat: waiters take orders on Live tables (staff menu picker, free tables)" -m "Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>" -- src/app/app/live/take-order.tsx src/app/app/live/staff-dish-form.tsx src/app/app/live/free-tables.tsx src/app/app/live/tab-card.tsx src/app/app/live/page.tsx tests/unit/staff-no-english.test.ts
```

---

### Task 5: Takeaway on Live tables: New takeaway, the parcel list, payment, Handed over, no-shows

**Files:**
- Create: `src/lib/orders/parcels.ts`, `src/app/app/live/takeaway-section.tsx`, `src/app/app/live/parcel-card.tsx`, `tests/unit/parcels.test.ts`
- Modify: `src/app/app/live/page.tsx` (final version below), `src/app/app/live/bill-panel.tsx` (title), `src/lib/i18n/staff/{en,bn}/bill.ts` (`panelTitle` takes the whole name), `src/lib/i18n/staff/{en,bn}/push.ts` (parcel titles), `src/lib/bill/schemas.ts` (`billForPrintSchema` kind/parcel), `src/lib/print/receipt.ts` (parcel heading), `tests/unit/staff-no-english.test.ts` (`GUARDED`)

**Interfaces:**
- Consumes: `handOverParcel`, `closeParcelUnpaid`, `closeTabUnpaid` (Task 3, `src/app/app/orders/actions.ts`); `useTakeOrder`, `RoundRow`, `reduceTabOrders` (Task 4); `useOpenBill` (`bill-panel.tsx`); `parcelCustomerSchema` (Task 3); `tabName`, `parcelOf` (Task 2).
- Produces:
  - `type ParcelState = 'empty' | 'waiting' | 'kitchen' | 'ready' | 'handed_over'`, `parcelState(tab: { orders: Pick<TabOrder, 'status'>[]; parcel?: { handedOverAt: string | null } | null }): ParcelState`, `sortParcels(tabs: OpenTab[]): OpenTab[]` in `src/lib/orders/parcels.ts`.
  - `TakeawaySection({ parcels, isManager })`, `ParcelCard({ tab, isManager })`.
  - Dictionary: `bill.panelTitle(name: string)` = "Take payment · Table T1" / "Take payment · Parcel #7 · Rahim"; `push.parcelReadyTitle(no: number)`, `push.parcelPendingTitle(no: number)`.
  - `BillForPrint` gains `kind?: TabKind`, `parcel?: { no: number; customerName: string } | null`; `billReceipt` heads a parcel's receipt with "Parcel #7 · Rahim".

- [ ] **Step 1: Write the failing tests**

`tests/unit/parcels.test.ts`:

```ts
import { describe, it, expect } from 'vitest'
import { billForPrintSchema } from '@/lib/bill/schemas'
import { billReceipt } from '@/lib/print/receipt'
import { parcelState, sortParcels } from '@/lib/orders/parcels'
import type { OpenTab, OrderStatus, TabOrder } from '@/lib/orders/schemas'

function order(id: string, status: OrderStatus): TabOrder {
  return {
    id,
    orderNo: 1,
    roundNo: 1,
    status,
    total: 1000,
    placedAt: '2026-12-04T08:00:00+00:00',
    acceptedAt: null,
    etaMinutes: null,
    readyAt: null,
    servedAt: null,
    rejectReason: status === 'rejected' ? 'x' : null,
    items: [],
  }
}

function parcelTab(id: string, openedAt: string, statuses: OrderStatus[], handedOverAt: string | null = null): OpenTab {
  return {
    id,
    kind: 'takeaway',
    tableLabel: `P${id}`,
    openedAt,
    parcel: { no: Number(id), customerName: 'A', customerPhone: null, pickupAt: null, handedOverAt, fromCounter: false, billNo: null },
    orders: statuses.map((status, index) => order(`${id}-${index}`, status)),
  }
}

describe('parcelState', () => {
  it('follows the rounds, rejected ones left out', () => {
    expect(parcelState({ orders: [] })).toBe('empty')
    expect(parcelState({ orders: [order('a', 'rejected')] })).toBe('empty')
    expect(parcelState({ orders: [order('a', 'pending_confirm')] })).toBe('waiting')
    expect(parcelState({ orders: [order('a', 'ready'), order('b', 'accepted')] })).toBe('kitchen')
    expect(parcelState({ orders: [order('a', 'placed')] })).toBe('kitchen')
    expect(parcelState({ orders: [order('a', 'ready'), order('b', 'rejected'), order('c', 'served')] })).toBe('ready')
  })
  it('is handed over once the counter says so', () => {
    expect(parcelState({ orders: [order('a', 'served')], parcel: { handedOverAt: '2026-12-04T09:00:00+00:00' } })).toBe(
      'handed_over',
    )
  })
})

describe('sortParcels', () => {
  it('puts ready parcels first, then the oldest first', () => {
    const sorted = sortParcels([
      parcelTab('1', '2026-12-04T08:00:00+00:00', ['accepted']),
      parcelTab('2', '2026-12-04T08:10:00+00:00', ['ready']),
      parcelTab('3', '2026-12-04T08:05:00+00:00', ['ready']),
      parcelTab('4', '2026-12-04T07:00:00+00:00', []),
    ])
    expect(sorted.map((tab) => tab.id)).toEqual(['3', '2', '4', '1'])
  })
})

describe('a parcel receipt', () => {
  it('is headed by the parcel and the customer', () => {
    const data = billForPrintSchema.parse({
      restaurant: { name: 'Spice Garden', logoPath: null, address: null, phone: null, bin: null, footer: null },
      tableLabel: 'P7',
      kind: 'takeaway',
      parcel: { no: 7, customerName: 'Rahim' },
      staffName: null,
      openedAt: '2026-12-04T08:00:00+00:00',
      paid: null,
      figures: {
        subtotal: 35000,
        discount: 0,
        service: 0,
        vat: 0,
        total: 35000,
        terms: { vatBp: 0, vatInclusive: false, serviceBp: 0 },
        discountTerms: null,
      },
      lines: [{ qty: 1, nameEn: 'Kacchi', nameBn: 'কাচ্চি', options: [], lineTotal: 35000 }],
    })
    const texts = billReceipt(data, 'en').lines.flatMap((line) => (line.kind === 'text' ? [line.text] : []))
    expect(texts).toContain('Parcel #7 · Rahim')
    expect(texts).not.toContain('Table P7')
    expect(billReceipt(data, 'bn').lines.some((line) => line.kind === 'text' && line.text === 'পার্সেল #7 · Rahim')).toBe(true)
  })
})
```

Add to `GUARDED` in `tests/unit/staff-no-english.test.ts` (after the Task 4 lines):

```ts
  'src/app/app/live/takeaway-section.tsx',
  'src/app/app/live/parcel-card.tsx',
```

- [ ] **Step 2: Run them to see them fail**

Run: `npx vitest run tests/unit/parcels.test.ts tests/unit/staff-no-english.test.ts`
Expected: FAIL (cannot find `@/lib/orders/parcels`; guarded files do not exist).

- [ ] **Step 3: Parcel state and order**

`src/lib/orders/parcels.ts`:

```ts
import type { OpenTab, TabOrder } from './schemas'

export type ParcelState = 'empty' | 'waiting' | 'kitchen' | 'ready' | 'handed_over'

/** Where a parcel stands at the counter (rejected rounds left out). */
export function parcelState(tab: {
  orders: Pick<TabOrder, 'status'>[]
  parcel?: { handedOverAt: string | null } | null
}): ParcelState {
  if (tab.parcel?.handedOverAt) return 'handed_over'
  const live = tab.orders.filter((order) => order.status !== 'rejected')
  if (live.length === 0) return 'empty'
  if (live.some((order) => order.status === 'pending_confirm')) return 'waiting'
  if (live.some((order) => order.status === 'placed' || order.status === 'accepted')) return 'kitchen'
  return 'ready'
}

/** The Takeaway list on Live tables: ready parcels first, then oldest first. */
export function sortParcels(tabs: OpenTab[]): OpenTab[] {
  const rank = (tab: OpenTab) => (parcelState(tab) === 'ready' ? 0 : 1)
  return [...tabs].sort((a, b) => rank(a) - rank(b) || a.openedAt.localeCompare(b.openedAt) || a.id.localeCompare(b.id))
}
```

- [ ] **Step 4: Texts that now name a tab or a parcel**

1. `src/lib/i18n/staff/en/bill.ts`: `panelTitle: (table: string) => \`Take payment · Table ${table}\`,` becomes `panelTitle: (name: string) => \`Take payment · ${name}\`,`. `src/lib/i18n/staff/bn/bill.ts`: `panelTitle: (table: string) => \`পেমেন্ট নিন · টেবিল ${table}\`,` becomes `panelTitle: (name: string) => \`পেমেন্ট নিন · ${name}\`,`.
2. `src/lib/i18n/staff/en/push.ts`: after `pendingTitle` add `parcelReadyTitle: (no: number) => \`Ready: Parcel #${no}\`,` and `parcelPendingTitle: (no: number) => \`New parcel: #${no}\`,`. `src/lib/i18n/staff/bn/push.ts`: after `pendingTitle` add `parcelReadyTitle: (no) => \`রেডি: পার্সেল #${no}\`,` and `parcelPendingTitle: (no) => \`নতুন পার্সেল: #${no}\`,`.
3. `src/app/app/live/bill-panel.tsx`: add `import { tabName } from '@/lib/orders/labels'` and change `title={t.bill.panelTitle(tab.tableLabel)}` to `title={t.bill.panelTitle(tabName(t, tab))}`.
4. `src/lib/bill/schemas.ts`: add `import { TAB_KINDS } from '@/lib/orders/schemas'` and, in `billForPrintSchema` after `tableLabel: z.string(),`:
```ts
  // A parcel (get_bill_for_print, 20261204000100): its receipt is headed "Parcel #7 · Rahim".
  kind: z.enum(TAB_KINDS).optional(),
  parcel: z.object({ no: z.number().int().positive(), customerName: z.string() }).nullish(),
```
5. `src/lib/print/receipt.ts`: add `import { tabName } from '@/lib/orders/labels'` and replace `text(t.receiptTable(data.tableLabel), { bold: true })` with `text(data.kind === 'takeaway' && data.parcel ? tabName(staffText(lang), data) : t.receiptTable(data.tableLabel), { bold: true })`.

- [ ] **Step 5: The parcel card**

`src/app/app/live/parcel-card.tsx`:

```tsx
'use client'

import { useActionState, useOptimistic } from 'react'
import { useStaffLang, useT } from '@/components/staff-text'
import { ConfirmSubmit } from '@/components/confirm-submit'
import { FormMessage } from '@/components/form-message'
import { DialogBody, DialogFooter, FormDialog, useDialogTrigger } from '@/components/form-dialog'
import { Field } from '@/components/field'
import type { FormState } from '@/lib/forms'
import { staffDateFormat } from '@/lib/i18n/staff'
import { formatTaka } from '@/lib/money'
import { tabName } from '@/lib/orders/labels'
import { parcelState, type ParcelState } from '@/lib/orders/parcels'
import type { OpenTab } from '@/lib/orders/schemas'
import { hasPayableOrders, tabTotal } from '@/lib/orders/status'
import { closeParcelUnpaid, closeTabUnpaid, handOverParcel } from '../orders/actions'
import { PrintBillButton } from '../bills/print-bill-button'
import { useOpenBill } from './bill-panel'
import { RoundRow, reduceTabOrders, type OptimisticOrder, type OrderOptimisticAction } from './tab-card'
import { useTakeOrder } from './take-order'

const STATE_CHIP: Record<ParcelState, string> = {
  empty: 'bg-mist text-neutral-700',
  waiting: 'bg-amber-50 text-amber-800',
  kitchen: 'bg-blue-50 text-blue-700',
  ready: 'bg-brand-tint text-brand-strong',
  handed_over: 'bg-mist text-neutral-700',
}

/**
 * One takeaway parcel: its rounds, Take order (until paid), Take payment (before or after it is ready), Handed over
 * (once ready), and closing without payment. It closes once paid and handed over.
 */
export function ParcelCard({ tab, isManager }: { tab: OpenTab; isManager: boolean }) {
  const t = useT()
  const lang = useStaffLang()
  const openBill = useOpenBill()
  const openTakeOrder = useTakeOrder()
  const [orders, applyOrderAction] = useOptimistic<OptimisticOrder[], OrderOptimisticAction>(tab.orders, reduceTabOrders)
  const [handState, handAction, handing] = useActionState<FormState, FormData>(handOverParcel.bind(null, tab.id), {})
  const [emptyState, emptyAction, closingEmpty] = useActionState<FormState, FormData>(closeTabUnpaid.bind(null, tab.id), {})
  const parcel = tab.parcel
  if (!parcel) return null

  const name = tabName(t, tab)
  const state = parcelState({ orders, parcel })
  const payable = hasPayableOrders(orders)
  const busy = orders.some((order) => order.optimistic)
  const billNo = parcel.billNo
  const stateText: Record<ParcelState, string> = {
    empty: t.takeaway.noOrder,
    waiting: t.takeaway.waiting,
    kitchen: t.takeaway.inKitchen,
    ready: t.takeaway.ready,
    handed_over: t.takeaway.handedOver,
  }
  const time = staffDateFormat(lang, { hour: '2-digit', minute: '2-digit' })
  const details = [
    parcel.customerPhone,
    parcel.pickupAt ? t.takeaway.pickupAt(time.format(new Date(parcel.pickupAt))) : null,
    parcel.fromCounter ? t.takeaway.fromCounter : null,
  ].filter((part): part is string => !!part)

  return (
    <section aria-label={name} className={`card space-y-3 p-4 ${state === 'ready' ? 'border-emerald-400 ring-1 ring-emerald-200' : ''}`}>
      <div className="flex items-start gap-3">
        <span
          aria-hidden
          className="flex h-10 min-w-10 shrink-0 items-center justify-center rounded-lg border border-line bg-mist px-2 text-base font-bold text-ink"
        >
          {tab.tableLabel}
        </span>
        <div className="min-w-0 flex-1">
          <h3 className="text-sm font-semibold text-ink">{name}</h3>
          {details.length > 0 && <p className="text-sm text-neutral-600">{details.join(' · ')}</p>}
          <div className="mt-1 flex flex-wrap gap-1.5">
            <span className={`chip ${STATE_CHIP[state]}`}>{stateText[state]}</span>
            <span className={`chip ${billNo !== null ? 'bg-brand-tint text-brand-strong' : 'bg-mist text-neutral-700'}`}>
              {billNo !== null ? t.takeaway.paid(billNo) : t.takeaway.notPaid}
            </span>
          </div>
        </div>
        <span className="text-sm font-semibold tabular-nums text-ink">{formatTaka(tabTotal(orders))}</span>
      </div>
      {orders.map((order) => (
        <RoundRow key={order.id} order={order} onAction={applyOrderAction} />
      ))}
      <div className="flex flex-wrap gap-2">
        {billNo === null && openTakeOrder && (
          <button
            type="button"
            aria-haspopup="dialog"
            onClick={(event) => openTakeOrder({ target: { kind: 'tab', sessionId: tab.id }, name }, event.currentTarget)}
            className="btn-secondary min-h-11"
          >
            {t.takeOrder.takeOrder}
          </button>
        )}
        {billNo === null && payable && (
          <button
            type="button"
            aria-haspopup="dialog"
            disabled={busy || !openBill}
            onClick={(event) => openBill?.(tab, event.currentTarget)}
            className="btn min-h-11"
          >
            {t.live.takePayment}
          </button>
        )}
        {payable && <PrintBillButton sessionId={tab.id} label={t.bill.printBill} className="btn-secondary min-h-11" />}
        {state === 'ready' && (
          <form action={handAction}>
            <ConfirmSubmit message={t.takeaway.handOverConfirm(name)} disabled={handing || busy} className="btn-action min-h-11">
              {t.takeaway.handedOver}
            </ConfirmSubmit>
          </form>
        )}
        {isManager && payable && billNo === null && <NoShowClose tabId={tab.id} name={name} disabled={busy} />}
        {!payable && (
          <form action={emptyAction}>
            <ConfirmSubmit message={t.takeaway.closeEmptyConfirm(name)} disabled={closingEmpty || busy} className="btn-secondary min-h-11">
              {t.takeaway.closeNoShow}
            </ConfirmSubmit>
          </form>
        )}
      </div>
      {state === 'handed_over' && billNo === null && <p className="text-sm text-neutral-600">{t.takeaway.closeWhenPaid}</p>}
      <FormMessage state={handState} />
      {!payable && <FormMessage state={emptyState} />}
    </section>
  )
}

/** A no-show (managers): close a parcel with something to pay, with a reason. Rounds in the kitchen are cancelled. */
function NoShowClose({ tabId, name, disabled }: { tabId: string; name: string; disabled: boolean }) {
  const t = useT()
  const dialog = useDialogTrigger()
  const [state, action, closing] = useActionState<FormState, FormData>(closeParcelUnpaid.bind(null, tabId), {})
  return (
    <>
      <button
        type="button"
        aria-haspopup="dialog"
        disabled={disabled}
        onClick={(event) => dialog.show(event.currentTarget)}
        className="btn-secondary min-h-11"
      >
        {t.takeaway.closeNoShow}
      </button>
      {dialog.open && (
        <FormDialog title={t.takeaway.noShowTitle(name)} description={t.takeaway.noShowHint} onClose={dialog.close} opener={dialog.opener}>
          <form action={action} className="flex min-h-0 flex-1 flex-col">
            <DialogBody>
              <Field
                label={t.takeaway.noShowReason}
                name="reason"
                required
                minLength={3}
                maxLength={140}
                autoComplete="off"
                defaultValue={state.values?.reason ?? ''}
              />
              <p className="text-sm text-muted">{t.takeaway.noShowReasonHint}</p>
            </DialogBody>
            <DialogFooter message={<FormMessage state={state} />}>
              <button type="button" onClick={dialog.close} className="btn-secondary min-h-11">
                {t.common.cancel}
              </button>
              <button type="submit" disabled={closing} className="btn-danger min-h-11">
                {t.takeaway.closeNoShow}
              </button>
            </DialogFooter>
          </form>
        </FormDialog>
      )}
    </>
  )
}
```

- [ ] **Step 6: The Takeaway section and New takeaway**

`src/app/app/live/takeaway-section.tsx`:

```tsx
'use client'

import { useState } from 'react'
import { DialogBody, DialogFooter, FormDialog, useDialogTrigger } from '@/components/form-dialog'
import { Field } from '@/components/field'
import { PlusIcon } from '@/components/icons'
import { useMessage, useT } from '@/components/staff-text'
import { firstIssue } from '@/lib/forms'
import type { OpenTab } from '@/lib/orders/schemas'
import { parcelCustomerSchema } from '@/lib/orders/staff-order'
import { ParcelCard } from './parcel-card'
import { useTakeOrder } from './take-order'

/** Live tables → Takeaway: New takeaway and the open parcels (ready ones first; the page sorts them). */
export function TakeawaySection({ parcels, isManager }: { parcels: OpenTab[]; isManager: boolean }) {
  const t = useT()
  return (
    <section aria-label={t.takeaway.title} className="space-y-3">
      <div className="flex items-center justify-between gap-3">
        <h2 className="flex items-center gap-2 text-sm font-bold uppercase tracking-wide text-ink">
          {t.takeaway.title}
          <span className="text-xs font-semibold normal-case tracking-normal text-neutral-600">
            {t.takeaway.openCount(parcels.length)}
          </span>
        </h2>
        <NewTakeaway />
      </div>
      {parcels.length === 0 ? (
        <p className="card p-4 text-sm text-neutral-500">{t.takeaway.noParcels}</p>
      ) : (
        <div className="grid items-start gap-3 md:grid-cols-2">
          {parcels.map((tab) => (
            <ParcelCard key={tab.id} tab={tab} isManager={isManager} />
          ))}
        </div>
      )}
    </section>
  )
}

/** Asks for the customer's name, optional phone and pickup time, then opens the staff menu picker. The parcel is
 * made with its first order (Place order), so a cancelled picker leaves nothing behind. */
function NewTakeaway() {
  const t = useT()
  const message = useMessage()
  const openTakeOrder = useTakeOrder()
  const dialog = useDialogTrigger()
  const [error, setError] = useState<string | null>(null)
  return (
    <>
      <button
        type="button"
        aria-haspopup="dialog"
        disabled={!openTakeOrder}
        onClick={(event) => {
          setError(null)
          dialog.show(event.currentTarget)
        }}
        className="btn min-h-10"
      >
        <PlusIcon className="h-4 w-4" />
        {t.takeaway.newTakeaway}
      </button>
      {dialog.open && (
        <FormDialog title={t.takeaway.newTakeaway} description={t.takeaway.newHint} onClose={dialog.close} opener={dialog.opener}>
          <form
            className="flex min-h-0 flex-1 flex-col"
            onSubmit={(event) => {
              event.preventDefault()
              const form = new FormData(event.currentTarget)
              const parsed = parcelCustomerSchema.safeParse({
                name: String(form.get('name') ?? ''),
                phone: String(form.get('phone') ?? ''),
                pickupTime: String(form.get('pickupTime') ?? ''),
              })
              if (!parsed.success) {
                setError(firstIssue(parsed.error))
                return
              }
              const opener = dialog.opener
              dialog.close()
              if (opener && openTakeOrder) {
                openTakeOrder(
                  { target: { kind: 'takeaway', customer: parsed.data }, name: `${t.takeaway.newTakeaway} · ${parsed.data.name}` },
                  opener,
                )
              }
            }}
          >
            <DialogBody>
              <Field label={t.takeaway.customerName} name="name" required maxLength={60} autoComplete="off" />
              <Field label={t.takeaway.customerPhone} name="phone" type="tel" inputMode="tel" maxLength={20} autoComplete="off" />
              <Field label={t.takeaway.pickupTime} name="pickupTime" type="time" />
            </DialogBody>
            <DialogFooter
              message={
                error ? (
                  <p role="alert" className="text-sm font-medium text-red-700">
                    {message(error)}
                  </p>
                ) : undefined
              }
            >
              <button type="button" onClick={dialog.close} className="btn-secondary min-h-11">
                {t.common.cancel}
              </button>
              <button type="submit" className="btn min-h-11">
                {t.takeaway.next}
              </button>
            </DialogFooter>
          </form>
        </FormDialog>
      )}
    </>
  )
}
```

- [ ] **Step 7: Live tables, final layout**

Replace `src/app/app/live/page.tsx` with:

```tsx
import { requireStaff } from '@/lib/auth/staff'
import { serverTimestamp } from '@/lib/cache'
import { createClient } from '@/lib/supabase/server'
import { staffText } from '@/lib/i18n/staff'
import { loadActiveCalls } from '@/lib/help/load'
import { loadOpenTabs } from '@/lib/orders/load'
import { parcelOf } from '@/lib/orders/labels'
import { sortParcels } from '@/lib/orders/parcels'
import type { OpenTab } from '@/lib/orders/schemas'
import { formatOrderNo } from '@/lib/orders/status'
import { sortByLabel } from '@/lib/tables'
import { LiveUpdates } from '../live-updates'
import { HelpCallsPanel, type WaiterArrivalAlert } from './help-calls-panel'
import { ReadyList } from './ready-list'
import { PushSetup } from './push-setup'
import { TabCard } from './tab-card'
import { BillPanelHost } from './bill-panel'
import { TakeOrderHost } from './take-order'
import { FreeTables } from './free-tables'
import { TakeawaySection } from './takeaway-section'

export default async function LiveTablesPage() {
  const staff = await requireStaff(['waiter', 'manager'])
  const t = staffText(staff.lang)
  const supabase = await createClient()
  const [tabs, calls, tables] = await Promise.all([
    loadOpenTabs(supabase, staff.restaurantId),
    loadActiveCalls(supabase, staff.restaurantId),
    supabase.from('tables').select('id, label').eq('restaurant_id', staff.restaurantId).eq('active', true),
  ])
  if (tables.error) throw tables.error
  const renderedAt = serverTimestamp()
  // New tables waiting for confirmation first; otherwise in the order they opened (sort is stable).
  const waits = (tab: OpenTab) => tab.orders.some((order) => order.status === 'pending_confirm')
  const sorted = [...tabs].sort((a, b) => Number(waits(b)) - Number(waits(a)))
  const tableTabs = sorted.filter((tab) => tab.kind !== 'takeaway')
  const parcels = sortParcels(tabs.filter((tab) => tab.kind === 'takeaway'))
  // Labels are unique per restaurant: a table with an open tab is not free.
  const busy = new Set(tableTabs.map((tab) => tab.tableLabel))
  const free = sortByLabel(tables.data.filter((table) => !busy.has(table.label)))
  const orderAlerts: WaiterArrivalAlert[] = sorted.flatMap((tab) => {
    const parcel = parcelOf(tab)
    return tab.orders.flatMap((order) => {
      if (order.status === 'pending_confirm') {
        return [
          {
            key: `pending:${order.id}`,
            title: parcel ? t.push.parcelPendingTitle(parcel.no) : t.live.newTableTitle(tab.tableLabel),
            body: t.live.pendingAlertBody(formatOrderNo(order.orderNo), order.roundNo),
            tag: `order-${order.id}`,
          },
        ]
      }
      if (order.status === 'ready') {
        return [
          {
            key: `ready:${order.id}`,
            title: parcel ? t.push.parcelReadyTitle(parcel.no) : t.live.readyAlertTitle(tab.tableLabel),
            body: t.live.readyAlertBody(formatOrderNo(order.orderNo), order.roundNo),
            tag: `order-${order.id}`,
          },
        ]
      }
      return []
    })
  })

  return (
    <div className="space-y-6">
      <div className="flex items-center justify-between gap-3">
        <h1 className="page-title">{t.live.title}</h1>
        <LiveUpdates
          restaurantId={staff.restaurantId}
          tables={['orders', 'table_sessions', 'help_calls']}
          renderedAt={renderedAt}
        />
      </div>
      <PushSetup />
      <HelpCallsPanel
        calls={calls}
        staffId={staff.staffId}
        isManager={staff.role === 'manager'}
        onShift={staff.onShift}
        orderAlerts={orderAlerts}
      />
      <TakeOrderHost>
        <BillPanelHost tabs={sorted} isManager={staff.role === 'manager'}>
          <div className="space-y-6">
            {/* Parcels are handed over at the counter, not served at a table: the ready list is for tables. */}
            <ReadyList tabs={tableTabs} />
            <TakeawaySection parcels={parcels} isManager={staff.role === 'manager'} />
            <div className="flex items-center justify-between gap-3">
              <h2 className="flex items-center gap-2 text-sm font-bold uppercase tracking-wide text-ink">
                {t.live.tables}
                <span className="text-xs font-semibold normal-case tracking-normal text-neutral-600">
                  {t.live.activeCount(tableTabs.length)}
                </span>
              </h2>
            </div>
            {tableTabs.length === 0 ? (
              <p className="card p-4 text-sm text-neutral-500">{t.live.noOpenTables}</p>
            ) : (
              <div className="grid items-start gap-3 md:grid-cols-2">
                {tableTabs.map((tab) => (
                  <TabCard key={tab.id} tab={tab} isManager={staff.role === 'manager'} />
                ))}
              </div>
            )}
            <FreeTables tables={free} />
          </div>
        </BillPanelHost>
      </TakeOrderHost>
    </div>
  )
}
```

- [ ] **Step 8: Run the checks and the specs that use Take payment**

Run: `npx vitest run && npx tsc --noEmit -p . && npx eslint src tests`, then `caffeinate -i npx playwright test e2e/live-tables.spec.ts e2e/bill.spec.ts e2e/overview.spec.ts --workers=1`.
Expected: all pass ("Take payment · Table T1" is unchanged for tables).

- [ ] **Step 9: Commit**

```bash
git add src/lib/orders/parcels.ts src/app/app/live/takeaway-section.tsx src/app/app/live/parcel-card.tsx src/app/app/live/page.tsx src/app/app/live/bill-panel.tsx src/lib/i18n/staff/en/bill.ts src/lib/i18n/staff/bn/bill.ts src/lib/i18n/staff/en/push.ts src/lib/i18n/staff/bn/push.ts src/lib/bill/schemas.ts src/lib/print/receipt.ts tests/unit/parcels.test.ts tests/unit/staff-no-english.test.ts
git commit -m "feat: takeaway on Live tables: New takeaway, parcels (ready first), pay before or after ready, Handed over, no-shows" -m "Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>" -- src/lib/orders/parcels.ts src/app/app/live/takeaway-section.tsx src/app/app/live/parcel-card.tsx src/app/app/live/page.tsx src/app/app/live/bill-panel.tsx src/lib/i18n/staff/en/bill.ts src/lib/i18n/staff/bn/bill.ts src/lib/i18n/staff/en/push.ts src/lib/i18n/staff/bn/push.ts src/lib/bill/schemas.ts src/lib/print/receipt.ts tests/unit/parcels.test.ts tests/unit/staff-no-english.test.ts
```

---

### Task 6: Parcels on the kitchen board, the overview and in push notifications

**Files:**
- Create: `tests/unit/parcel-labels-elsewhere.test.ts`
- Modify: `src/lib/orders/status.ts` (`Ticket`, `kitchenColumns`), `src/app/app/kitchen/kitchen-board.tsx` (`TicketCard`, the desktop alert title), `src/lib/overview/schemas.ts`, `src/app/app/overview/overview-dashboard.tsx`, `src/lib/push/schemas.ts`, `src/lib/push/messages.ts`

**Interfaces:**
- Consumes: Task 1's `get_open_tabs` / `get_today_overview` / `order_push_context` fields; `tabName`, `parcelOf` (Task 2); `t.tickets.*`, `t.push.parcelReadyTitle`, `t.push.parcelPendingTitle` (Tasks 2 and 5).
- Produces: `type Ticket = TabOrder & { tableLabel: string; kind?: TabKind; parcel?: Parcel | null }` (Tasks 9–10 build tickets from it); `closedTabSchema` gains `kind?`, `parcelNo?`, `customerName?`; `orderPushContextSchema` gains `parcelNo?: number | null`; `orderReadyMessage` / `pendingOrderMessage` accept `parcelNo?: number | null`.

- [ ] **Step 1: Write the failing tests**

`tests/unit/parcel-labels-elsewhere.test.ts`:

```ts
import { describe, it, expect } from 'vitest'
import { kitchenColumns } from '@/lib/orders/status'
import { closedTabSchema } from '@/lib/overview/schemas'
import { orderPushContextSchema } from '@/lib/push/schemas'
import { orderReadyMessage, pendingOrderMessage } from '@/lib/push/messages'
import type { OpenTab } from '@/lib/orders/schemas'

const order = {
  id: 'o1',
  orderNo: 12,
  roundNo: 1,
  status: 'placed' as const,
  total: 35000,
  placedAt: '2026-12-04T08:00:00+00:00',
  acceptedAt: null,
  etaMinutes: null,
  readyAt: null,
  servedAt: null,
  rejectReason: null,
  items: [],
  placedByName: 'Wasim',
}

describe('parcels outside Live tables', () => {
  it('kitchen tickets carry the parcel and who placed the round', () => {
    const tab: OpenTab = {
      id: 's1',
      kind: 'takeaway',
      tableLabel: 'P7',
      openedAt: '2026-12-04T08:00:00+00:00',
      parcel: { no: 7, customerName: 'Rahim', customerPhone: null, pickupAt: null, handedOverAt: null, fromCounter: false, billNo: null },
      orders: [order],
    }
    const [ticket] = kitchenColumns([tab]).new
    expect(ticket.kind).toBe('takeaway')
    expect(ticket.parcel?.no).toBe(7)
    expect(ticket.placedByName).toBe('Wasim')
  })
  it('the overview reads a closed parcel', () => {
    const tab = closedTabSchema.parse({
      id: 's1',
      tableLabel: 'P7',
      openedAt: 'x',
      closedAt: 'y',
      rounds: 1,
      orderNos: [12],
      total: 35000,
      billNo: 3,
      paid: true,
      items: 'Kacchi (1)',
      kind: 'takeaway',
      parcelNo: 7,
      customerName: 'Rahim',
    })
    expect(tab.parcelNo).toBe(7)
  })
  it('push notifications name a parcel by its number', () => {
    const context = orderPushContextSchema.parse({
      orderId: 'o1',
      restaurantId: 'r1',
      orderNo: 12,
      roundNo: 1,
      status: 'ready',
      tableLabel: 'P7',
      parcelNo: 7,
    })
    expect(context?.parcelNo).toBe(7)
    expect(orderReadyMessage('en', { orderId: 'o1', tableLabel: 'P7', roundNo: 1, orderNo: 12, parcelNo: 7 }).title).toBe(
      'Ready: Parcel #7',
    )
    expect(orderReadyMessage('bn', { orderId: 'o1', tableLabel: 'P7', roundNo: 1, orderNo: 12, parcelNo: 7 }).title).toBe(
      'রেডি: পার্সেল #7',
    )
    expect(pendingOrderMessage('en', { orderId: 'o1', tableLabel: 'P7', roundNo: 1, orderNo: 12, parcelNo: 7 }).title).toBe(
      'New parcel: #7',
    )
    expect(orderReadyMessage('en', { orderId: 'o1', tableLabel: 'T4', roundNo: 1, orderNo: 12 }).title).toBe('Ready: Table T4')
  })
})
```

- [ ] **Step 2: Run it to see it fail**

Run: `npx vitest run tests/unit/parcel-labels-elsewhere.test.ts`
Expected: FAIL (ticket has no `kind`; `parcelNo` stripped by the schemas; the parcel title is the table title).

- [ ] **Step 3: Tickets carry the parcel**

In `src/lib/orders/status.ts`:
1. Change the import to `import type { OpenTab, OrderStatus, Parcel, TabKind, TabOrder, TabSnapshot } from './schemas'`.
2. Replace `export type Ticket = TabOrder & { tableLabel: string }` with
```ts
export type Ticket = TabOrder & { tableLabel: string; kind?: TabKind; parcel?: Parcel | null }
```
3. In `kitchenColumns`, replace the `tickets` line with
```ts
  const tickets: Ticket[] = tabs.flatMap((tab) =>
    tab.orders.map((order) => ({ ...order, tableLabel: tab.tableLabel, kind: tab.kind, parcel: tab.parcel })),
  )
```

- [ ] **Step 4: The kitchen board marks TAKEAWAY and who placed it**

In `src/app/app/kitchen/kitchen-board.tsx`:
1. Add `import { parcelOf, tabName } from '@/lib/orders/labels'`.
2. In the `useArrivalChime` callback, replace `title: t.kitchen.newOrderTitle(ticket.tableLabel),` with
```tsx
          title: parcelOf(ticket) ? t.tickets.newParcelTitle(tabName(t, ticket)) : t.kitchen.newOrderTitle(ticket.tableLabel),
```
3. Replace the whole `function TicketCard(...) { ... }` with:
```tsx
function TicketCard({ ticket, now, ready = false, hidden = false, children }: TicketCardProps) {
  const t = useT()
  const parcel = parcelOf(ticket)
  const due = now === null ? null : dueInfo(ticket, now, t)
  const minutes = now === null ? null : elapsedMinutes(ticket.placedAt, now)
  const level = ready || minutes === null ? 'ok' : minutes >= 20 ? 'red' : minutes >= 10 ? 'amber' : 'ok'
  const chipTone = {
    ok: ready
      ? 'border-emerald-700 bg-emerald-950/50 text-emerald-300'
      : 'border-transparent bg-slate-800 text-slate-300',
    amber: 'border-amber-600 bg-amber-950/40 text-amber-300',
    red: 'border-red-600 bg-red-950/50 text-red-300',
  }[level]
  const border = level === 'red' ? 'border-2 border-red-700' : 'border border-[#1F2937]'
  return (
    <article
      aria-label={
        parcel
          ? t.tickets.parcelTicketLabel(tabName(t, ticket), ticket.roundNo)
          : t.kitchen.ticketLabel(ticket.tableLabel, ticket.roundNo)
      }
      className={`${hidden ? 'hidden' : 'space-y-4 rounded-xl bg-[#111827] p-5'} ${border}`}
    >
      {parcel && (
        <p className="w-fit rounded-md bg-amber-400 px-2.5 py-0.5 text-sm font-bold uppercase tracking-widest text-slate-950">
          {t.tickets.takeaway}
        </p>
      )}
      <header className="flex items-center gap-2 border-b border-[#1F2937] pb-4">
        <h3 className="flex items-center gap-2.5 text-3xl font-bold text-slate-50">
          {!parcel && <span className="sr-only">{t.kitchen.tableWord} </span>}
          {ticket.tableLabel}
          <span className="sr-only"> · </span>
          <span className="rounded-md bg-slate-800 px-2 py-0.5 text-sm font-medium text-slate-300">
            {t.common.round(ticket.roundNo)}
          </span>
        </h3>
        <p className="rounded-md bg-slate-800 px-2 py-0.5 text-sm font-semibold tabular-nums text-slate-300">
          {formatOrderNo(ticket.orderNo)}
        </p>
        {minutes !== null && (
          <p
            className={`ml-auto inline-flex items-center gap-1.5 rounded-md border px-2 py-1 text-sm font-semibold tabular-nums ${chipTone}`}
          >
            {ready ? <TimerIcon /> : level === 'ok' ? <ClockIcon /> : <AlertIcon />}
            {t.common.minutes(minutes)}
          </p>
        )}
      </header>
      <p className="text-sm text-slate-300">
        {parcel && <span className="font-semibold text-slate-50">{parcel.customerName} · </span>}
        {ticket.placedByName ? t.tickets.placedBy(ticket.placedByName) : t.tickets.placedByGuest}
      </p>
      <OrderLines items={ticket.items} dark />
      {due && (
        <p
          className={`flex items-center justify-center gap-2 rounded-lg border px-3 py-2.5 text-center text-sm font-semibold tabular-nums ${
            due.overdue ? 'border-red-900 bg-red-950/50 text-red-300' : 'border-blue-900 bg-blue-950/50 text-blue-300'
          }`}
        >
          {due.overdue ? <AlarmIcon /> : <HourglassIcon />}
          <span aria-hidden>{due.text}</span>
          <span className="sr-only">{due.label}</span>
        </p>
      )}
      <div className="flex flex-wrap items-center gap-2">{children}</div>
    </article>
  )
}
```

- [ ] **Step 5: The overview names closed and cooking parcels**

1. `src/lib/overview/schemas.ts`: add `import { TAB_KINDS } from '@/lib/orders/schemas'` and, in `closedTabSchema` after `items: z.string(),`:
```ts
  // Parcels (20261204000100): tableLabel is then "P7".
  kind: z.enum(TAB_KINDS).optional(),
  parcelNo: z.number().int().positive().nullish(),
  customerName: z.string().nullish(),
```
2. `src/app/app/overview/overview-dashboard.tsx`:
   - Add `import { tabName } from '@/lib/orders/labels'` and `import type { Parcel, TabKind } from '@/lib/orders/schemas'`.
   - `type KitchenNowTicket = { id: string; tableLabel: string; ... }` becomes `type KitchenNowTicket = { id: string; tableLabel: string; kind?: TabKind; parcel?: Parcel | null; orderNo: number; items: string; status: 'accepted' | 'ready' }`.
   - In `loadDashboard`'s `kitchenNow` map, after `tableLabel: ticket.tableLabel,` add `kind: ticket.kind,` and `parcel: ticket.parcel,`.
   - Replace `{t.common.table(ticket.tableLabel)} · {formatOrderNo(ticket.orderNo)}` with `{tabName(t, ticket)} · {formatOrderNo(ticket.orderNo)}`.
   - Replace `{t.common.table(tab.tableLabel)}` in the closed-tabs table cell with
```tsx
{tabName(t, {
  kind: tab.kind,
  tableLabel: tab.tableLabel,
  parcel: tab.parcelNo ? { no: tab.parcelNo, customerName: tab.customerName ?? '' } : null,
})}
```

- [ ] **Step 6: Push notifications for parcels**

1. `src/lib/push/schemas.ts`: in `orderPushContextSchema`, after `tableLabel: z.string(),` add `parcelNo: z.number().int().positive().nullish(),`.
2. `src/lib/push/messages.ts`: in both `orderReadyMessage` and `pendingOrderMessage`, the `order` parameter type becomes `{ orderId: string; tableLabel: string; roundNo: number; orderNo: number; parcelNo?: number | null }`; their titles become `title: order.parcelNo ? t.push.parcelReadyTitle(order.parcelNo) : t.push.readyTitle(order.tableLabel),` and `title: order.parcelNo ? t.push.parcelPendingTitle(order.parcelNo) : t.push.pendingTitle(order.tableLabel),`.

(`notifyOrderReady` and `notifyPendingOrder` in `src/lib/push/notify.ts` pass the whole parsed context to these builders, so `parcelNo` reaches them with no change there.)

- [ ] **Step 7: Run the checks and the kitchen and overview specs**

Run: `npx vitest run && npx tsc --noEmit -p . && npx eslint src tests`, then `caffeinate -i npx playwright test e2e/kitchen.spec.ts e2e/overview.spec.ts --workers=1` (re-run a failing realtime spec alone once).
Expected: all pass.

- [ ] **Step 8: Commit**

```bash
git add src/lib/orders/status.ts src/app/app/kitchen/kitchen-board.tsx src/lib/overview/schemas.ts src/app/app/overview/overview-dashboard.tsx src/lib/push/schemas.ts src/lib/push/messages.ts tests/unit/parcel-labels-elsewhere.test.ts
git commit -m "feat: parcels on the kitchen board (TAKEAWAY, who placed it), the overview and push" -m "Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>" -- src/lib/orders/status.ts src/app/app/kitchen/kitchen-board.tsx src/lib/overview/schemas.ts src/app/app/overview/overview-dashboard.tsx src/lib/push/schemas.ts src/lib/push/messages.ts tests/unit/parcel-labels-elsewhere.test.ts
```

---

### Task 7: The Takeaway QR on the Tables page

**Files:**
- Create: `src/app/app/tables/takeaway-qr-card.tsx`, `src/app/app/tables/regenerate-takeaway-qr.tsx`, `tests/unit/counter-qr.test.ts`
- Modify: `src/lib/site.ts` (`counterUrl`), `src/lib/site-server.ts` (`counterQr`), `src/lib/app/cached-setup.ts` (`loadCachedCounterQr`), `src/app/app/tables/actions.ts` (`regenerateTakeawayQr`), `src/app/app/tables/page.tsx`, `src/app/app/tables/print/page.tsx`, `src/lib/i18n/staff/{en,bn}/tables.ts`, `src/lib/i18n/staff/messages.ts`, `tests/unit/staff-no-english.test.ts` (`GUARDED`)

**Interfaces:**
- Consumes: `restaurants.takeaway_qr_code` (Task 1; select and update granted to staff); `newQrCode()` (`src/lib/codes.ts`, 32 lowercase hex); `CUSTOMER_MENU_TAG`, `STAFF_TABLES_TAG`.
- Produces: `counterUrl(code: string, base?: string): string` (`<base>/p/<code>`), `counterQr(code: string, base: string): Promise<{ url: string; svg: string }>`, `loadCachedCounterQr(restaurantId: string, base: string): Promise<{ code: string; url: string; svg: string }>`, `regenerateTakeawayQr(prev: FormState, form: FormData): Promise<FormState>` (managers). Guests reach the counter menu at `/p/<code>` (Task 8).

- [ ] **Step 1: Write the failing test**

`tests/unit/counter-qr.test.ts`:

```ts
import { describe, it, expect } from 'vitest'
import { counterUrl, tableUrl } from '@/lib/site'
import { translateMessage } from '@/lib/i18n/staff/messages'

describe('the counter QR', () => {
  it('opens /p/<code> on the same site as table codes', () => {
    expect(counterUrl('abc123', 'http://192.168.1.5:3000/')).toBe('http://192.168.1.5:3000/p/abc123')
    expect(tableUrl('abc123', 'http://192.168.1.5:3000')).toBe('http://192.168.1.5:3000/t/abc123')
  })
  it('says a new code was made, in Bangla too', () => {
    expect(
      translateMessage('bn', 'New takeaway code made. Print the new Takeaway QR card: the old one no longer works.'),
    ).toBe('নতুন টেকঅ্যাওয়ে কোড তৈরি হয়েছে। নতুন টেকঅ্যাওয়ে QR কার্ড প্রিন্ট করুন: পুরনোটি আর কাজ করবে না।')
  })
})
```

Add to `GUARDED` (after `'src/app/app/tables/table-row.tsx',`):

```ts
  'src/app/app/tables/takeaway-qr-card.tsx',
  'src/app/app/tables/regenerate-takeaway-qr.tsx',
```

- [ ] **Step 2: Run them to see them fail**

Run: `npx vitest run tests/unit/counter-qr.test.ts tests/unit/staff-no-english.test.ts`
Expected: FAIL (`counterUrl` is not exported; guarded files do not exist).

- [ ] **Step 3: URL, QR and cache**

1. `src/lib/site.ts`, after `tableUrl`:
```ts
/** The takeaway counter's guest URL: each scan starts a new parcel. */
export function counterUrl(code: string, base: string = siteUrl()): string {
  return `${base.replace(/\/+$/, '')}/p/${code}`
}
```
2. `src/lib/site-server.ts`: import `counterUrl` next to `tableUrl` and add:
```ts
/** The takeaway counter's guest URL and its QR code as an SVG string. */
export async function counterQr(code: string, base: string): Promise<{ url: string; svg: string }> {
  const url = counterUrl(code, base)
  const svg = await QRCode.toString(url, { type: 'svg', margin: 1, errorCorrectionLevel: 'M' })
  return { url, svg }
}
```
3. `src/lib/app/cached-setup.ts`: import `counterQr` from `@/lib/site-server` (next to `tableQr`) and add after `loadCachedTablesWithQr`:
```ts
export const loadCachedCounterQr = unstable_cache(
  async (restaurantId: string, base: string) => {
    const admin = createAdminClient()
    const { data, error } = await admin.from('restaurants').select('takeaway_qr_code').eq('id', restaurantId).single()
    if (error) throw error
    return { code: data.takeaway_qr_code, ...(await counterQr(data.takeaway_qr_code, base)) }
  },
  ['staff-counter-qr'],
  { tags: [STAFF_TABLES_TAG], revalidate: 60 },
)
```

- [ ] **Step 4: Texts**

`src/lib/i18n/staff/en/tables.ts`, before the closing `}` (after `cardPoweredBy`):
```ts
  takeawayQrTitle: 'Takeaway QR',
  takeawayQrHint: "One code for the counter. Every scan starts a new parcel in the guest's name.",
  openTakeaway: 'Open the takeaway page',
  newTakeawayCode: 'New code',
  confirmNewTakeawayCode: 'Make a new takeaway QR code? The old printed code will stop working.',
  // Printed on the counter card in both languages, like cardScan.
  cardTakeaway: 'Takeaway',
  cardScanTakeaway: 'Scan to order a parcel',
```
`src/lib/i18n/staff/bn/tables.ts`, same place:
```ts
  takeawayQrTitle: 'টেকঅ্যাওয়ে QR',
  takeawayQrHint: 'কাউন্টারের জন্য একটি কোড। প্রতিবার স্ক্যান করলে গ্রাহকের নামে একটি নতুন পার্সেল শুরু হয়।',
  openTakeaway: 'টেকঅ্যাওয়ে পেজ খুলুন',
  newTakeawayCode: 'নতুন কোড',
  confirmNewTakeawayCode: 'নতুন টেকঅ্যাওয়ে QR কোড তৈরি করবেন? পুরনো প্রিন্ট করা কোডটি আর কাজ করবে না।',
  cardTakeaway: 'টেকঅ্যাওয়ে',
  cardScanTakeaway: 'পার্সেল অর্ডার করতে স্ক্যান করুন',
```
`src/lib/i18n/staff/messages.ts`, in `BN` under `// Kitchen, orders, tables, help calls`:
```ts
  'New takeaway code made. Print the new Takeaway QR card: the old one no longer works.':
    'নতুন টেকঅ্যাওয়ে কোড তৈরি হয়েছে। নতুন টেকঅ্যাওয়ে QR কার্ড প্রিন্ট করুন: পুরনোটি আর কাজ করবে না।',
```

- [ ] **Step 5: The action**

Append to `src/app/app/tables/actions.ts`:

```ts
/* eslint-disable-next-line @typescript-eslint/no-unused-vars */
export async function regenerateTakeawayQr(_prev: FormState, _form: FormData): Promise<FormState> {
  const staff = await requireStaff(['manager'])
  const supabase = await createClient()
  const { data, error } = await supabase
    .from('restaurants')
    .update({ takeaway_qr_code: newQrCode() })
    .eq('id', staff.restaurantId)
    .select('id')
  if (error) return { error: fail('regenerate takeaway QR code', error) }
  if (data.length === 0) return { error: fail('regenerate takeaway QR code', { message: 'no row updated' }) }
  // The old code's cached counter menu goes too.
  invalidateTag(CUSTOMER_MENU_TAG, STAFF_TABLES_TAG)
  revalidatePath('/app/tables')
  return { message: 'New takeaway code made. Print the new Takeaway QR card: the old one no longer works.' }
}
```

- [ ] **Step 6: The card on the Tables page**

`src/app/app/tables/regenerate-takeaway-qr.tsx`:

```tsx
'use client'

import { useActionState } from 'react'
import { ConfirmSubmit } from '@/components/confirm-submit'
import { FormMessage } from '@/components/form-message'
import { useT } from '@/components/staff-text'
import type { FormState } from '@/lib/forms'
import { regenerateTakeawayQr } from './actions'

/** New code for the counter: the old printed card stops working. */
export function RegenerateTakeawayQr() {
  const t = useT()
  const [state, action, pending] = useActionState<FormState, FormData>(regenerateTakeawayQr, {})
  return (
    <form action={action} className="space-y-2">
      <ConfirmSubmit message={t.tables.confirmNewTakeawayCode} disabled={pending} className="btn-secondary min-h-10">
        {t.tables.newTakeawayCode}
      </ConfirmSubmit>
      <FormMessage state={state} />
    </form>
  )
}
```

`src/app/app/tables/takeaway-qr-card.tsx`:

```tsx
import Link from 'next/link'
import type { Lang } from '@/lib/i18n'
import { staffText } from '@/lib/i18n/staff'
import { RegenerateTakeawayQr } from './regenerate-takeaway-qr'

/** The restaurant's one takeaway (counter) QR: open it, print it with the table cards, or make a new code. */
export function TakeawayQrCard({ lang, code, url, svg }: { lang: Lang; code: string; url: string; svg: string }) {
  const t = staffText(lang).tables
  return (
    <section aria-label={t.takeawayQrTitle} className="card flex flex-wrap items-center gap-4 p-4 sm:p-5">
      <div role="img" aria-label={t.takeawayQrTitle} className="w-28 shrink-0" dangerouslySetInnerHTML={{ __html: svg }} />
      <div className="min-w-0 flex-1 space-y-1">
        <h2 className="text-base font-semibold text-ink">{t.takeawayQrTitle}</h2>
        <p className="text-sm text-muted">{t.takeawayQrHint}</p>
        <p className="break-all text-xs text-neutral-500">{url}</p>
      </div>
      <div className="flex flex-wrap items-start gap-2">
        <Link href={`/p/${code}`} aria-label={t.openTakeaway} className="btn-secondary min-h-10">
          {t.open}
        </Link>
        <RegenerateTakeawayQr />
      </div>
    </section>
  )
}
```

In `src/app/app/tables/page.tsx`:
1. Change the cached-setup import to `import { loadCachedCounterQr, loadCachedTablesWithQr } from '@/lib/app/cached-setup'` and add `import { TakeawayQrCard } from './takeaway-qr-card'`.
2. Replace `const tables = await loadCachedTablesWithQr(staff.restaurantId, base)` with
```tsx
  const [tables, counter] = await Promise.all([
    loadCachedTablesWithQr(staff.restaurantId, base),
    loadCachedCounterQr(staff.restaurantId, base),
  ])
```
3. The counter card always prints: replace `{tables.length > 0 && (<Link href="/app/tables/print" ...>...</Link>)}` with the same `<Link href="/app/tables/print" className="btn-secondary min-h-10"><PrinterIcon />{t.tables.printQr}</Link>` without the condition.
4. Directly after the closing `/>` of `<PageHeader ... />`, add `<TakeawayQrCard lang={staff.lang} code={counter.code} url={counter.url} svg={counter.svg} />`.

- [ ] **Step 7: The counter card on the print page**

In `src/app/app/tables/print/page.tsx`:
1. Change the site-server import to `import { counterQr, requestSiteUrl, tableQr } from '@/lib/site-server'`.
2. After the `if (error) throw error` that follows the tables query, add:
```tsx
  const { data: restaurant, error: restaurantError } = await supabase
    .from('restaurants')
    .select('takeaway_qr_code')
    .eq('id', staff.restaurantId)
    .single()
  if (restaurantError) throw restaurantError
```
3. After `const cards = await Promise.all(...)`, add `const counter = await counterQr(restaurant.takeaway_qr_code, base)`.
4. Make the Print button unconditional: `{cards.length > 0 && <PrintButton />}` becomes `<PrintButton />`.
5. Replace the whole `{cards.length === 0 ? ( ... ) : ( ... )}` block with:
```tsx
      <div className="grid grid-cols-1 gap-6 sm:grid-cols-2 print:grid-cols-2 print:gap-4">
        <article
          data-testid="takeaway-qr-card"
          className="break-inside-avoid rounded-lg border border-neutral-300 bg-white p-6 text-center text-black"
        >
          {logoUrl && (
            // eager: lazily loaded images can be missing from the printout
            <Image
              src={logoUrl}
              alt={t.common.logoAlt(staff.restaurantName)}
              width={64}
              height={64}
              sizes="64px"
              loading="eager"
              className="mx-auto mb-2 h-16 w-16 object-contain"
            />
          )}
          <p className="text-lg font-semibold">{staff.restaurantName}</p>
          <p className="mt-2 inline-block rounded-md bg-mist px-4 py-1 text-2xl font-bold print:bg-white print:ring-1 print:ring-black">
            {staffText('en').tables.cardTakeaway} · <span lang="bn">{staffText('bn').tables.cardTakeaway}</span>
          </p>
          <div role="img" aria-label={t.tables.takeawayQrTitle} className="mx-auto my-4 w-48" dangerouslySetInnerHTML={{ __html: counter.svg }} />
          <p className="font-medium">{staffText('en').tables.cardScanTakeaway}</p>
          <p className="font-medium" lang="bn">{staffText('bn').tables.cardScanTakeaway}</p>
          <p className="mt-2 break-all text-xs text-neutral-500 print:text-black">{counter.url}</p>
          <div className="mt-3 flex items-center justify-center gap-1.5 text-xs text-neutral-500 print:text-black">
            <LogoMark className="h-4 w-4" />
            <span>{t.tables.cardPoweredBy}</span>
          </div>
        </article>
        {cards.map((card) => (
          <article
            key={card.id}
            data-testid="qr-card"
            className="break-inside-avoid rounded-lg border border-neutral-300 bg-white p-6 text-center text-black"
          >
            {logoUrl && (
              // eager: lazily loaded images can be missing from the printout
              <Image
                src={logoUrl}
                alt={t.common.logoAlt(staff.restaurantName)}
                width={64}
                height={64}
                sizes="64px"
                loading="eager"
                className="mx-auto mb-2 h-16 w-16 object-contain"
              />
            )}
            <p className="text-lg font-semibold">{staff.restaurantName}</p>
            <p className="mt-2 inline-block rounded-md bg-mist px-4 py-1 text-3xl font-bold print:bg-white print:ring-1 print:ring-black">{card.label}</p>
            <div role="img" aria-label={t.tables.qrFor(card.label)} className="mx-auto my-4 w-48" dangerouslySetInnerHTML={{ __html: card.svg }} />
            <p className="font-medium">{staffText('en').tables.cardScan}</p>
            <p className="font-medium" lang="bn">{staffText('bn').tables.cardScan}</p>
            <p className="mt-2 break-all text-xs text-neutral-500 print:text-black">{card.url}</p>
            <div className="mt-3 flex items-center justify-center gap-1.5 text-xs text-neutral-500 print:text-black">
              <LogoMark className="h-4 w-4" />
              <span>{t.tables.cardPoweredBy}</span>
            </div>
          </article>
        ))}
      </div>
      {cards.length === 0 && (
        <div className="card mt-6 print:hidden">
          <EmptyState icon={<QrIcon className="h-5 w-5" />}>
            {t.tables.noActive} <Link href="/app/tables" className="font-medium text-brand-strong underline">{t.tables.addTablesLink}</Link>
          </EmptyState>
        </div>
      )}
```

- [ ] **Step 8: Run the checks and the table specs**

Run: `npx vitest run && npx tsc --noEmit -p . && npx eslint src tests`, then `caffeinate -i npx playwright test e2e/tables.spec.ts e2e/qr-print.spec.ts e2e/settings.spec.ts --workers=1`.
Expected: all pass (table cards keep `data-testid="qr-card"`; the counter card has its own test id).

- [ ] **Step 9: Commit**

```bash
git add src/lib/site.ts src/lib/site-server.ts src/lib/app/cached-setup.ts src/app/app/tables/actions.ts src/app/app/tables/page.tsx src/app/app/tables/print/page.tsx src/app/app/tables/takeaway-qr-card.tsx src/app/app/tables/regenerate-takeaway-qr.tsx src/lib/i18n/staff/en/tables.ts src/lib/i18n/staff/bn/tables.ts src/lib/i18n/staff/messages.ts tests/unit/counter-qr.test.ts tests/unit/staff-no-english.test.ts
git commit -m "feat: one printable Takeaway QR per restaurant on the Tables page (regenerable)" -m "Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>" -- src/lib/site.ts src/lib/site-server.ts src/lib/app/cached-setup.ts src/app/app/tables/actions.ts src/app/app/tables/page.tsx src/app/app/tables/print/page.tsx src/app/app/tables/takeaway-qr-card.tsx src/app/app/tables/regenerate-takeaway-qr.tsx src/lib/i18n/staff/en/tables.ts src/lib/i18n/staff/bn/tables.ts src/lib/i18n/staff/messages.ts tests/unit/counter-qr.test.ts tests/unit/staff-no-english.test.ts
```

---

### Task 8: Guest counter menu (`/p/[code]`) and live parcel status (`/p/[code]/[token]`)

- `src/lib/i18n.ts`: customer keys for takeaway checkout and parcel tracking (EN + BN).
- `src/lib/orders/parcels.ts`: `parcelSnapshotSchema`, `parseParcelSnapshot`, `parcelStage` (pure, zero staff dictionary imports).
- `src/app/t/[qrCode]/counter-actions.ts`: `placeCounterOrder` (with `servdeck_counter_device` httpOnly cookie) and `fetchParcel`.
- `src/app/t/[qrCode]/{use-place-order,cart-panel,menu-view}.tsx`: optional `mode="takeaway"` checkout fields (name required, phone optional) redirecting to `/p/[code]/[token]`.
- `src/app/p/[code]/{load.ts,last-parcel-link.tsx,page.tsx,loading.tsx,error.tsx}` and `src/app/p/[code]/[token]/{page.tsx,parcel-status.tsx}`.
- Unit tests in `tests/unit/counter-order-actions.test.ts` and `tests/unit/parcels.test.ts`.

---

### Task 9: Kitchen tickets and printer station mode

- `src/lib/print/ticket.ts`: `kitchenTicket(ticket, lang)` (table or `*** TAKEAWAY ***` parcel header, order/round, Dhaka time, placer, Bangla/English dish names, options, notes).
- `src/lib/print/station-settings.ts` & `src/lib/print/station-queue.ts`: persistent station device toggle + ID, 30-minute oldest-first queue filter (`ticketsToClaim`).
- `src/lib/print/bluetooth.ts`: `findSavedPrinter()` for background station printing without user activation prompts.
- `src/app/app/bills/use-in-page-print.tsx`: shared `#receipt-print` off-screen portal used by both `PrintBillButton` and kitchen tickets.
- `src/app/app/kitchen/{use-ticket-printer,print-ticket-button,ticket-station}.tsx` + `kitchen-board.tsx`.
- Unit tests in `tests/unit/kitchen-tickets.test.ts` and `GUARDED` updates in `tests/unit/staff-no-english.test.ts`.

---

### Task 10: End-to-end tests and README

- `e2e/staff-orders.spec.ts`, `e2e/takeaway.spec.ts`, `e2e/kitchen-tickets.spec.ts`.
- `README.md`: waiter orders, takeaway parcels, 12-hour cron close, kitchen tickets & Chrome `--kiosk-printing` instructions.
