# Servdeck Plan 4: Waiters & help calls — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

> **Approval needed before building.** This plan applies four new migrations to the hosted Supabase dev project, creates throwaway test restaurants, staff and orders there (pgTAP fixtures roll back; e2e data stays), and enables the `pg_cron` and `pg_net` extensions (Task 9). Get the user's fresh approval for all three before running Task 1's `npm run db:push`, and again before Task 9's push.

**Goal:** Customers call a waiter, the bill or water with one tap and see "Waiter notified → On the way"; on-shift waiters get the call live on `/app/live` (with sound) and as a Web Push notification on their installed phone app, claim it with "I'm on it" and finish it with "Done"; unclaimed calls escalate every 2 minutes through `pg_cron`; waiters also get pushes for ready orders and new tables to confirm; managers get a live overview with today's orders and revenue (Asia/Dhaka), a "Close without payment" for empty or all-rejected tabs, and push status per waiter — plus the UX and test carry-overs from Plan 3's review.

**Architecture:** One new restaurant-owned table, `help_calls`, follows the ordering pattern exactly: no write path for app users, SELECT-only RLS for staff, `security definer` RPCs with `search_path = ''` for every change, published to Realtime (never hard-deleted). Customers call help through the anon server action `callHelp`, which calls the **service-role-only** RPC `call_help`; that RPC locks the table, joins or opens the tab through the new internal helper `join_or_open_tab` (also used by a re-created `place_order`), applies the cooldown and returns the call. Push is server-only: `push_subscriptions` rows are written through own-row RPCs and read only by the service role (`push_recipients`), `src/lib/push/send.ts` sends with `web-push` and prunes dead endpoints, and `src/lib/push/notify.ts` is the single place that decides who hears about what; sends run in `after()` so no customer or staff response waits for them. Escalation runs entirely in Postgres (`pg_cron` every minute → `escalate_help_calls()`), then `pg_net` POSTs to `/api/push/escalations` with a bearer secret read from Supabase Vault; the route claims pending escalations atomically (`take_escalations`) and pushes them.

**Tech Stack:** Next.js 16.4.6 (App Router, `src/proxy.ts`, `cacheComponents` off, `after()` from `next/server`, route handlers, `app/manifest.ts`), React 19.3, TypeScript 5.9, Tailwind CSS v4, `@supabase/ssr` 0.12.7 + `@supabase/supabase-js` 2.119.2 (Postgres, Auth, Realtime), Supabase `pg_cron`, `pg_net` and Vault (hosted), `web-push` 3.6.7 (VAPID), zod 4.6, Vitest 5 (unit), pgTAP via `scripts/run-pgtap.mjs`, Playwright 1.65 (end-to-end).

Spec: `docs/superpowers/specs/2026-11-26-servdeck-design.md` (§2 staff platform + help-call routing, §3 `callHelp` / `sendPush` / help-call rate limits, §4 `help_calls` / `push_subscriptions` / `staff.on_shift`, §5.1 step 6, §5.3, §5.4 live overview + push status per waiter, §6 help call unclaimed for 2 minutes + push blocked) · Roadmap: `docs/superpowers/plans/2026-11-26-servdeck-roadmap.md` (Plan 4 row + "Carry-forward constraints → Plan 4") · Previous plans: `docs/superpowers/plans/2026-11-26-plan-1-foundation.md`, `2026-11-26-plan-2-menu.md`, `2026-11-28-plan-3-ordering.md`. Not in this plan: AI menu import (Plan 5), platform admin (Plan 6).

## Global Constraints

- Package manager: **npm**. Node ≥ 20 (machine has v24). Read `AGENTS.md`: this Next.js has breaking changes; check `node_modules/next/dist/docs/` before using an API this plan does not already show. Docs this plan relies on: `01-app/02-guides/progressive-web-apps.md` (manifest, service worker, Web Push with server actions, VAPID keys, `/sw.js` headers), `01-app/03-api-reference/04-functions/after.md` (`after()` runs after the response in server actions and route handlers; callbacks run even when the action fails), `01-app/03-api-reference/03-file-conventions/route.md` (`export async function POST(request: Request)`), `01-app/03-api-reference/03-file-conventions/01-metadata/manifest.md`, plus the Plan 3 list (`error.md`, `server-actions.md`, `use-router.md`, `generate-metadata.md`). If `next dev` re-adds its block to `AGENTS.md`, commit that change with the task that produced it.
- **How the project runs (hosted Supabase dev project, no Docker):** `npm run db:push` applies migrations via `scripts/supabase-remote.sh` (user-approved `--yes` for this dev project only). `npm run test:db` runs the Node pgTAP runner `scripts/run-pgtap.mjs` over `supabase/tests/*.test.sql`. `npm run db:types` writes `src/lib/supabase/database.types.ts`; always follow it with `npx prettier --write src/lib/supabase/database.types.ts`. `npm test` = Vitest unit tests in `tests/unit/` (`npx tsc --noEmit` type-checks them too). `npm run test:e2e` = Playwright; needs `NEXT_PUBLIC_SITE_URL=http://localhost:3000` in `.env.local`; always run it with `--workers=1` (e.g. `npm run test:e2e -- e2e/help-calls.spec.ts --workers=1`). Supabase "Confirm email" is OFF; sign-up/sign-in rate limits are raised to about 1000 — still, every new spec signs up **one** restaurant per file in `beforeAll` and shares it (`test.describe.configure({ mode: 'serial' })`).
- Playwright reuses a running dev server (`reuseExistingServer: true`). Use a separate browser context per staff member and for the customer (`openStaffSession` makes staff contexts; the test's own `page` is the customer).
- The latest applied migration is `20261128000200_retry_and_confirm_fixes.sql`. **Never edit an applied migration.** This plan adds `20261129000100_help_calls.sql`, `20261129000110_help_call_rpcs.sql`, `20261129000120_push_and_overview.sql` and `20261129000130_help_escalation.sql` (new ones use `202611290001xx_*.sql`).
- Every pgTAP file starts with `begin;` and ends with `rollback;` with **no transaction control in between** (the runner refuses anything else): the tests run against the shared dev database and must never commit. "Service role" pgTAP tests set `request.jwt.claims` explicitly (`reset role` does **not** clear the claims). Inside one test transaction `now()` never moves, so tests that need time to pass back-date rows as `postgres`. Ids that a role cannot see through RLS (another restaurant's, an inactive account's) are passed in with `set_config('test.x', …, true)` / `current_setting('test.x')`.
- Supabase grants `EXECUTE` on every new `public` function to `anon`, `authenticated` and `service_role` and `ALL` on every new table to `anon` and `authenticated` by default. Every migration in this plan revokes explicitly (`from public, anon`, `from public, anon, authenticated`, or — for internal helpers — `from public, anon, authenticated, service_role`) and grants back only what is needed. New RPCs are `security definer` with `set search_path = ''` and fully qualified names; staff RPCs check role, restaurant and active status through `public.acting_staff_id(restaurant_id, roles)`.
- **Lock order is table → tab → order / help call everywhere** (`place_order`, `call_help`, the shared `join_or_open_tab`, and the re-created `confirm_order`, which now locks the tab before the order).
- **No hard deletes on any table in the `supabase_realtime` publication** (Realtime DELETE events are not RLS-filtered): `help_calls` end as `done` or `cancelled`. `menu_items` joins the publication for the kitchen but is hard-deleted by `deleteDish`, so `LiveUpdates` subscribes to its `INSERT` and `UPDATE` events only.
- **e2e locator conventions:** Next injects a route announcer with `role="alert"`, so always scope `getByRole('alert' | 'status')` to the relevant form/region/dialog (or filter by text). Use `exact: true` whenever an accessible name could substring-match another element. New UI gives every interactive element a unique accessible name within its region; regions/forms/dialogs/articles carry `aria-label`s so tests can scope. **A button's accessible name starts with its visible text** (`Mark unavailable: Fish Curry`, `Move up: Beef Tehari`), never reorders it.
- **Money** is integer **poisha** (1 ৳ = 100 poisha), displayed with `formatTaka` as `৳ 250` / `৳ 250.50`. `formatTaka`/`takaAmount` throw on non-integers: revenue from Postgres is parsed with `z.number().int()` first.
- **Service role / admin client.** `SUPABASE_SECRET_KEY` is read only in `src/lib/supabase/admin.ts`. `createAdminClient()` may be called **only** from server-only modules, and after this plan exactly these: `src/app/app/staff/actions.ts` (Plan 1, auth admin API), `src/app/t/[qrCode]/order-actions.ts` (`placeOrder` → `place_order`, and its retry probe), `src/app/t/[qrCode]/help-actions.ts` (`callHelp` → `call_help`), `src/lib/push/notify.ts` (`push_recipients`, `order_push_context`), `src/lib/push/send.ts` (prune dead subscriptions, record `last_success_at`) and `src/app/api/push/escalations/route.ts` (`take_escalations`).
- **Push secrets.** `VAPID_PRIVATE_KEY`, `VAPID_SUBJECT` and `CRON_SECRET` are read only in `src/lib/push/config.ts` (`import 'server-only'`). `NEXT_PUBLIC_VAPID_PUBLIC_KEY` is public and may be read anywhere. The names (no values) go in `.env.example`; values live only in the git-ignored `.env.local` (dev) and the host's environment (production). Never print, log or commit a secret: scripts print variable names only.
- **Help-call rules (one place each, keep them in sync):** types `waiter | bill | water`; statuses `open → claimed → done`, `open → done` (managers only), and `open | claimed → cancelled` when the tab closes. At most **one open or claimed call per type per tab** (a repeat returns that call, `duplicate: true`), **20 seconds** between calls of a tab and **6 calls per tab per rolling 10 minutes** (all in `call_help`; errors `help_too_soon`, `help_rate_limited`). Calls work while ordering is paused but not for an inactive table or a suspended restaurant (`table_inactive`). Customers see open and claimed calls plus calls done in the last **2 minutes**. Escalation: a call still `open` **2 minutes** after it was created, or after its previous escalation, escalates again (`escalated_at`, `escalation_count`) — for at most **1 hour** after it was made; every escalation is pushed once (`escalation_pushed_at`).
- **Push audiences** (in `push_recipients`, tested by pgTAP; mapped per event in `src/lib/push/messages.ts`): `floor` = active **waiters on shift**, or every active **manager** when no waiter is on shift — for new help calls and escalations; `waiters` = active waiters on shift only — for "order ready" (sent from `markOrderReady` after the RPC succeeds, never from a trigger) and new `pending_confirm` orders (from `placeOrder`). Kitchen staff and inactive accounts never receive pushes; a suspended restaurant gets none.
- **Tabs and payment.** A help call may open a tab with no orders and no `confirmed_at`. `close_session` (Mark paid & close) now refuses a tab with nothing to pay (`tab_nothing_to_pay`); `close_session_unpaid` (Close without payment) closes a tab whose orders are all rejected or that has none, with `paid = false`. Both cancel the tab's open and claimed calls. Revenue = sum of non-rejected `orders.total` over tabs with `status = 'closed' and paid` closed since midnight **Asia/Dhaka**; "orders today" counts non-rejected orders placed since then.
- **Server-action pattern:** call `requireStaff(roles)` first; validate ids with `parseId()`; anon actions cap `qrCode` with `parseQrCode()` (≤ 64 characters) before any query; never return raw `error.message` — map known RPC errors with `staffOrderError()` (or `callHelpRpcFailure()`), everything else with `fail(context, error)`; forms use `useActionState` and `FormMessage`; failed actions with uncontrolled text inputs return `values: formValues(form)` with `key={formKey(state)}`. Every new action returns `FormState`, and so do the formerly silent ones the roadmap lists (Task 12); the dish editor's `removeDishPhoto`, `deleteOptionGroup` and `deleteOption` still return `void` (not on the list; left for a later pass).
- **Live updates:** staff screens subscribe with `LiveUpdates` (`orders`, `table_sessions`, `help_calls`; the kitchen also `menu_items`), debounce 250 ms, `router.refresh()`, refresh on (re)subscribe, on becoming visible and every 30 s. The status pill (`role="status"`, name "Live updates") shows `Connecting…` only before the first subscription and `Reconnecting…` for every other non-`SUBSCRIBED` state, `CLOSED` included. Customers poll `fetchTab` every **5 s** while an order is in progress or a help call is open/claimed (or just sent), every **20 s** when everything on the tab is settled (My table), and not at all on the menu page unless a help call is active; never while the page is hidden.
- **Password gate:** `requireStaff()` redirects any user with `mustChangePassword` to `/app`; only the staff layout and the `/app` home page pass `{ allowMustChangePassword: true }`.
- **Languages:** customer UI strings come from `src/lib/i18n.ts` (`Record<Lang, Dictionary>`); every new key gets a natural Bangla translation that differs from the English (`tests/unit/i18n.test.ts` enforces it, calling functions with `('X', 2, 3)`). Staff screens, staff hints (install, notifications, iOS) and push notifications are English.
- **React lint (eslint-plugin-react-hooks 7):** no `Date.now()`/`crypto.*` during render, no synchronous `setState` in an effect body, no reading `ref.current` during render. Clocks use `useNow()`; browser-only facts (display mode, push support) use `useSyncExternalStore` with a server snapshot; state updates happen in event handlers, timers or after an `await`.
- **Web Push / PWA:** `web-push` is pinned to **3.6.7** (CommonJS, ships the `web-push` CLI; 4.0.0 is ESM-only and three weeks old) with `@types/web-push` 3.6.4. Payloads are JSON `{ title, body, tag, url }`; the service worker (`public/sw.js`, scope `/`) shows them with the tag (`help-<callId>`, `order-<orderId>`) so a repeat replaces the earlier notification, and opens or focuses `/app/live` on click. Real push delivery is never e2e-tested; e2e grants no notification permission.
- Commit messages end with a blank line and `Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>` (the commit commands below use a second `-m` for that).
- **Spec deviations (intentional):** (a) Help calls have a fourth status, `cancelled`, for calls whose tab closed (spec §4 lists open/claimed/done); and a `table_id` column so staff lists need no join through the tab. (b) "Close without payment" stores `paid = false` on a closed tab rather than a new close-reason column: the spec's data model already separates `status` from `paid`, revenue already sums `paid` tabs, a new check makes `paid` impossible on an open tab, and no enum or column has to be kept in sync — an extra reason ("walked out") can become a column when it is needed. (c) The live overview (§5.4) shows today's numbers, calls, kitchen column counts, open tables and staff status with links to the full kitchen board and live tables, rather than embedding both boards. (d) Escalation pushes come from a route handler called by `pg_net`, because Postgres cannot sign Web Push messages; without Vault secrets (dev: hosted Supabase cannot reach `localhost`) calls still escalate and show as escalated, they just aren't re-pushed. (e) The install/notifications hint is shown on `/app/live` to waiters **and** managers (managers receive help-call pushes when no waiter is on shift). (f) Re-escalation stops one hour after a call was made: a call nobody answered for an hour was abandoned, and re-pushing it every 2 minutes all evening would teach waiters to ignore pushes. It stays open and flagged until staff finish it or the tab closes.
- **Test baselines:** Plans 1–3 left **319** unit tests (24 files), **211** pgTAP assertions (4 files: foundation 56, menu 45, ordering_rls 27, ordering_rpc 83) and **41** e2e tests (10 specs), all passing. They must keep passing; only the edits listed in Tasks 2, 5, 6, 10, 11 and 12 touch existing tests, on purpose. End of Plan 4: **455** unit tests (39 files), **382** pgTAP assertions (9 files), **51** e2e tests (13 specs).

## File Structure

```
.env.example                                    + NEXT_PUBLIC_VAPID_PUBLIC_KEY, VAPID_PRIVATE_KEY, VAPID_SUBJECT, CRON_SECRET (names only)
package.json                                    + web-push 3.6.7, @types/web-push 3.6.4, "cron:target" script
next.config.ts                                  + headers() for /sw.js
README.md                                       + Help calls & push, escalation (pg_cron / pg_net / Vault), PWA sections
public/sw.js                                    service worker: push → notification (tag), click → /app/live — new
public/icon.svg, icon-192.png, icon-512.png     app icons, written by scripts/make-icons.mjs — new
scripts/make-icons.mjs                          draws the icons (SVG + dependency-free PNG encoder) — new
scripts/add-push-env.mjs                        generates VAPID keys (web-push CLI) + CRON_SECRET into .env.local, prints names only — new
scripts/set-cron-target.mjs                     sets/clears the Vault secrets the escalation job posts with — new
supabase/migrations/
  20261129000100_help_calls.sql                 help_calls, push_subscriptions, paid-only-when-closed, overview indexes, Realtime
  20261129000110_help_call_rpcs.sql             join_or_open_tab, place_order, confirm_order, close_session(+_unpaid), call_help, claim/complete, set_my_on_shift, get_tab_by_qr, get_active_help_calls
  20261129000120_push_and_overview.sql          save/delete_push_subscription, push_recipients, order_push_context, get_today_overview
  20261129000130_help_escalation.sql            pg_cron + pg_net, escalate_help_calls, run_help_call_escalation, take_escalations, cron job
supabase/tests/
  help_calls_rls.test.sql                       privileges, constraints, RLS, column grants, Realtime, indexes (29) — new
  help_calls_rpc.test.sql                       call_help cooldown/limits/idempotency, claim/complete, on shift, close (un)paid, empty tab (65) — new
  push_rpc.test.sql                             subscriptions, recipients by audience, order context, overview (37) — new
  ordering_rpc_extra.test.sql                   roadmap list: 51 lines, eta 0, reason > 140, cross-restaurant, inactive staff/table, suspended, closed tab (21) — new
  help_escalation.test.sql                      cron job, escalation timing and 1-hour cap, take_escalations semantics (19) — new
  ordering_rpc.test.sql                         one assertion now uses close_session_unpaid (still 83)
src/lib/
  actions.ts                                    + MAX_QR_CODE_LENGTH, parseQrCode
  auth/staff.ts                                 CurrentStaff + onShift
  help/schemas.ts                               HELP_TYPES, STAFF_HELP_LABEL, customer/staff call schemas, parseStaffCalls — new
  help/errors.ts                                CallHelpResult, callHelpRpcFailure — new
  help/status.ts                                isActiveCall, activeCalls, mergeCalls, oldestFirst, sortStaffCalls, callChimeKeys — new
  help/load.ts                                  loadActiveCalls (staff, RLS) — new
  orders/schemas.ts                             customerTabSchema + calls
  orders/errors.ts                              FetchTabResult reason; help/push/close staff errors
  orders/status.ts                              + statusChanges, nextPollDelay, BUSY/IDLE_POLL_MS, hasPayableOrders
  overview/schemas.ts, overview/load.ts         today's overview — new
  push/config.ts                                server-only: VAPID + CRON_SECRET, bearerMatches — new
  push/messages.ts                              PushMessage builders, PUSH_AUDIENCE — new
  push/schemas.ts                               recipients, order context, escalations, browser subscription — new
  push/send.ts                                  server-only: sendPush (web-push, prune 404/410) — new
  push/notify.ts                                server-only: notifyHelpCall/OrderReady/PendingOrder — new
  push/keys.ts                                  urlBase64ToUint8Array — new
  push/status.ts                                pushStatusLabel — new
  menu/manager.ts                               needsOptions (via isOrderable) — new
src/app/
  manifest.ts                                   web app manifest — new
  globals.css                                   scrollbar-gutter: stable
  api/push/escalations/route.ts                 POST: bearer check → take_escalations → push — new
  t/[qrCode]/help-actions.ts                    callHelp (anon server action) — new
  t/[qrCode]/help-button.tsx                    floating Help button, dialog, persistent live region — new
  t/[qrCode]/menu-help.tsx                      Help on the menu page (polls only while a call is active) — new
  t/[qrCode]/use-tab-polling.ts                 shared polling: backoff, inactive, sent calls, round changes — new
  t/[qrCode]/order-actions.ts                   parseQrCode, fetchTab reason, probe logging, pending push
  t/[qrCode]/page.tsx, table/page.tsx, table/tab-view.tsx   Help on both pages; announcements; inactive notice
  t/[qrCode]/use-modal-dialog.ts                backdrop closes only when the press also started on it
  app/layout.tsx                                Overview link, on-shift toggle, apple web-app metadata
  app/on-shift-toggle.tsx                       — new
  app/live-updates.tsx                          help_calls, menu_items (insert/update), CLOSED → Reconnecting…
  app/use-chime.ts, app/chime-button.tsx        shared chime (try/catch, webkitAudioContext) — new (replaces kitchen/use-order-chime.ts)
  app/help/actions.ts                           claimHelpCall, completeHelpCall, setOnShift — new
  app/push/actions.ts                           savePushSubscription, deletePushSubscription — new
  app/live/page.tsx, live/help-calls-panel.tsx, live/push-setup.tsx, live/tab-card.tsx
  app/overview/page.tsx, overview/call-age.tsx  manager overview — new
  app/orders/actions.ts                         markOrderReady push, closeTabUnpaid
  app/kitchen/page.tsx, kitchen-board.tsx       menu_items live, shared chime
  app/staff/*, app/tables/*, app/menu/*, app/settings/logo-form.tsx + actions   UX pass (FormState results, labels, Needs options, push column)
tests/unit/
  push-config, push-messages, push-schemas, push-send, push-notify, push-keys, push-actions,
  help-schemas, call-help, help-status, help-actions, escalations-route, order-push, overview, menu-manager (.test.ts) — new
  actions, order-schemas, order-status, place-order (.test.ts) — extended
e2e/
  helpers.ts                                    + callHelp, openLiveScreen('/app/overview')
  help-calls.spec.ts                            shift + phone setup + PWA files, customer → waiter loop, cooldown + close without payment — new
  overview.spec.ts                              numbers after a paid close and a close without payment; push/shift status — new
  ux-pass.spec.ts                               action messages, Needs options, inactive notice, cart drag-release — new
  live-tables.spec.ts, menu.spec.ts, checkout.spec.ts, customer-menu.spec.ts   updated names / close without payment / timeout
```

---
### Task 1: Help-call and push-subscription schema, RLS, Realtime and overview indexes

Lands the two new tables with no write path for app users, publishes `help_calls` (and `menu_items`, for the kitchen) to Realtime, makes "paid" impossible on an open tab, and adds the two indexes the manager overview reads.

**Files:**
- Create: `supabase/migrations/20261129000100_help_calls.sql`
- Create: `supabase/tests/help_calls_rls.test.sql`
- Modify: `src/lib/supabase/database.types.ts` (regenerated)

**Interfaces:**
- Consumes: `public.restaurants`, `public.staff`, `public.tables`, `public.table_sessions` (with `unique (id, restaurant_id)`), `public.orders`, `public.menu_items`, `is_staff_of(uuid)`, `is_manager_of(uuid)` (Plans 1–3).
- Produces:
  - Enums `public.help_call_type ('waiter','bill','water')`, `public.help_call_status ('open','claimed','done','cancelled')`.
  - `public.help_calls (id, restaurant_id, session_id, table_id, type, status default 'open', created_at, claimed_by → staff(id) on delete set null, claimed_at, done_at, escalated_at, escalation_count int default 0, escalation_pushed_at)`; `(session_id, restaurant_id)` → `table_sessions`, `(table_id, restaurant_id)` → `tables`; checks `help_calls_claimed_at`, `help_calls_done_at` (`done`/`cancelled` ⇔ `done_at`), `help_calls_escalated_at` (`escalation_count = 0` ⇔ no `escalated_at`); partial unique index `help_calls_one_active_per_type (session_id, type) where status in ('open','claimed')`; indexes `help_calls_session_idx (session_id, created_at)`, `help_calls_active_idx (restaurant_id, created_at) where status in ('open','claimed')`, `help_calls_open_idx (created_at) where status = 'open'`, `help_calls_claimed_by_idx`.
  - `public.staff` gains `unique (id, restaurant_id)` (`staff_id_restaurant_key`).
  - `public.push_subscriptions (id, restaurant_id, staff_id, endpoint text unique (https://, ≤ 1000), p256dh 1–200, auth 1–100, created_at, last_success_at)`; `(staff_id, restaurant_id)` → `staff` on delete cascade.
  - RLS: `authenticated` may only `SELECT` help calls of restaurants they are active staff of; `push_subscriptions` rows are readable by their own staff member and by managers of the restaurant, and only the columns `id, restaurant_id, staff_id, created_at, last_success_at` (endpoint and keys never reach a browser). `anon` has no privileges on either.
  - Check `table_sessions_paid_only_when_closed (status = 'closed' or not paid)`.
  - Indexes `table_sessions_closed_idx (restaurant_id, closed_at) where status = 'closed'`, `orders_restaurant_placed_idx (restaurant_id, placed_at)`.
  - Publication `supabase_realtime` gains `public.help_calls` and `public.menu_items` (not `push_subscriptions`).

- [ ] **Step 1: Write the failing pgTAP file**

`supabase/tests/help_calls_rls.test.sql`:

```sql
begin;
create extension if not exists pgtap with schema extensions;
select plan(29);

-- Fixtures (run as postgres, which bypasses RLS)
insert into auth.users (id, email) values
  ('40000000-0000-0000-0000-0000000000a1', 'helprls-hana@example.com'),
  ('40000000-0000-0000-0000-0000000000a2', 'helprls-wahid@example.com'),
  ('40000000-0000-0000-0000-0000000000a3', 'helprls-kona@example.com'),
  ('40000000-0000-0000-0000-0000000000b1', 'helprls-bilal@example.com');

insert into public.restaurants (id, name, slug) values
  ('4a4a4a4a-0000-0000-0000-000000000001', 'Help Rls Alpha', 'helprls-alpha-test'),
  ('4b4b4b4b-0000-0000-0000-000000000002', 'Help Rls Beta', 'helprls-beta-test');

insert into public.staff (id, restaurant_id, user_id, name, role, phone, is_owner) values
  ('4c000000-0000-0000-0000-0000000000a1', '4a4a4a4a-0000-0000-0000-000000000001', '40000000-0000-0000-0000-0000000000a1', 'Rls Hana', 'manager', null, true),
  ('4c000000-0000-0000-0000-0000000000a2', '4a4a4a4a-0000-0000-0000-000000000001', '40000000-0000-0000-0000-0000000000a2', 'Rls Wahid', 'waiter', '+8801799940002', false),
  ('4c000000-0000-0000-0000-0000000000a3', '4a4a4a4a-0000-0000-0000-000000000001', '40000000-0000-0000-0000-0000000000a3', 'Rls Kona', 'kitchen', '+8801799940003', false),
  ('4c000000-0000-0000-0000-0000000000b1', '4b4b4b4b-0000-0000-0000-000000000002', '40000000-0000-0000-0000-0000000000b1', 'Rls Bilal', 'waiter', '+8801799940011', false);

insert into public.tables (id, restaurant_id, label, qr_code) values
  ('4d000000-0000-0000-0000-000000000001', '4a4a4a4a-0000-0000-0000-000000000001', 'A1', 'aaaaaaaaaaaaaaaaaaaaaaaaaaaa5001');

insert into public.table_sessions (id, restaurant_id, table_id) values
  ('4e000000-0000-0000-0000-000000000001', '4a4a4a4a-0000-0000-0000-000000000001', '4d000000-0000-0000-0000-000000000001');

insert into public.help_calls (id, restaurant_id, session_id, table_id, type) values
  ('4f000000-0000-0000-0000-000000000001', '4a4a4a4a-0000-0000-0000-000000000001',
   '4e000000-0000-0000-0000-000000000001', '4d000000-0000-0000-0000-000000000001', 'waiter');

insert into public.push_subscriptions (restaurant_id, staff_id, endpoint, p256dh, auth) values
  ('4a4a4a4a-0000-0000-0000-000000000001', '4c000000-0000-0000-0000-0000000000a2', 'https://push.example.com/helprls-wahid', 'p-wahid', 'a-wahid'),
  ('4a4a4a4a-0000-0000-0000-000000000001', '4c000000-0000-0000-0000-0000000000a3', 'https://push.example.com/helprls-kona', 'p-kona', 'a-kona');

-- Privileges: calls change through RPCs only; subscriptions are written through RPCs and read by the server
select ok(
  not has_table_privilege('anon', 'public.help_calls', 'select')
    and not has_table_privilege('anon', 'public.push_subscriptions', 'select'),
  'anon has no access to help calls or push subscriptions');
select ok(
  not has_table_privilege('authenticated', 'public.help_calls', 'insert, update, delete')
    and not has_table_privilege('authenticated', 'public.push_subscriptions', 'insert, update, delete'),
  'signed-in users cannot write help calls or push subscriptions directly');
select ok(
  has_table_privilege('authenticated', 'public.help_calls', 'select'),
  'staff read help calls through RLS');
select ok(
  has_column_privilege('authenticated', 'public.push_subscriptions', 'staff_id', 'select')
    and has_column_privilege('authenticated', 'public.push_subscriptions', 'last_success_at', 'select')
    and not has_column_privilege('authenticated', 'public.push_subscriptions', 'endpoint', 'select')
    and not has_column_privilege('authenticated', 'public.push_subscriptions', 'p256dh', 'select')
    and not has_column_privilege('authenticated', 'public.push_subscriptions', 'auth', 'select'),
  'browsers may see who has push, never the endpoint or keys');

-- Realtime
select ok(
  exists (select 1 from pg_publication_tables
          where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = 'help_calls'),
  'help calls are published to Realtime');
select ok(
  exists (select 1 from pg_publication_tables
          where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = 'menu_items'),
  'dishes are published to Realtime for the kitchen');
select ok(
  not exists (select 1 from pg_publication_tables
              where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = 'push_subscriptions'),
  'push subscriptions are not published');

-- Indexes the queries need
select ok(
  exists (select 1 from pg_indexes where schemaname = 'public' and indexname = 'help_calls_one_active_per_type')
    and exists (select 1 from pg_indexes where schemaname = 'public' and indexname = 'help_calls_session_idx')
    and exists (select 1 from pg_indexes where schemaname = 'public' and indexname = 'help_calls_active_idx')
    and exists (select 1 from pg_indexes where schemaname = 'public' and indexname = 'help_calls_open_idx'),
  'help calls are indexed for cooldowns, staff lists and escalation');
select ok(
  exists (select 1 from pg_indexes where schemaname = 'public' and indexname = 'table_sessions_closed_idx')
    and exists (select 1 from pg_indexes where schemaname = 'public' and indexname = 'orders_restaurant_placed_idx'),
  'tabs and orders are indexed for today''s overview');

-- Constraints
select throws_ok(
  $$ insert into public.help_calls (restaurant_id, session_id, table_id, type)
     values ('4a4a4a4a-0000-0000-0000-000000000001', '4e000000-0000-0000-0000-000000000001',
             '4d000000-0000-0000-0000-000000000001', 'waiter') $$,
  '23505', null,
  'a tab has at most one open call of each type');
select lives_ok(
  $$ insert into public.help_calls (id, restaurant_id, session_id, table_id, type)
     values ('4f000000-0000-0000-0000-000000000002', '4a4a4a4a-0000-0000-0000-000000000001',
             '4e000000-0000-0000-0000-000000000001', '4d000000-0000-0000-0000-000000000001', 'water') $$,
  'but can call for water while a waiter call is open');
select throws_ok(
  $$ insert into public.help_calls (restaurant_id, session_id, table_id, type)
     values ('4a4a4a4a-0000-0000-0000-000000000001', '4e000000-0000-0000-0000-000000000001',
             '4d000000-0000-0000-0000-000000000001', 'coffee') $$,
  '22P02', null,
  'only waiter, bill and water calls exist');
select throws_ok(
  $$ insert into public.help_calls (restaurant_id, session_id, table_id, type, status)
     values ('4a4a4a4a-0000-0000-0000-000000000001', '4e000000-0000-0000-0000-000000000001',
             '4d000000-0000-0000-0000-000000000001', 'bill', 'claimed') $$,
  '23514', null,
  'a claimed call records when it was claimed');
select throws_ok(
  $$ insert into public.help_calls (restaurant_id, session_id, table_id, type, status)
     values ('4a4a4a4a-0000-0000-0000-000000000001', '4e000000-0000-0000-0000-000000000001',
             '4d000000-0000-0000-0000-000000000001', 'bill', 'done') $$,
  '23514', null,
  'a finished call records when it finished');
select throws_ok(
  $$ insert into public.help_calls (restaurant_id, session_id, table_id, type, escalation_count)
     values ('4a4a4a4a-0000-0000-0000-000000000001', '4e000000-0000-0000-0000-000000000001',
             '4d000000-0000-0000-0000-000000000001', 'bill', 1) $$,
  '23514', null,
  'an escalated call records when it escalated');
select throws_ok(
  $$ insert into public.help_calls (restaurant_id, session_id, table_id, type)
     values ('4b4b4b4b-0000-0000-0000-000000000002', '4e000000-0000-0000-0000-000000000001',
             '4d000000-0000-0000-0000-000000000001', 'bill') $$,
  '23503', null,
  'a call belongs to a tab and table of its own restaurant');
select throws_ok(
  $$ update public.table_sessions set paid = true where id = '4e000000-0000-0000-0000-000000000001' $$,
  '23514', null,
  'an open tab cannot be paid');
select throws_ok(
  $$ insert into public.push_subscriptions (restaurant_id, staff_id, endpoint, p256dh, auth)
     values ('4a4a4a4a-0000-0000-0000-000000000001', '4c000000-0000-0000-0000-0000000000a1',
             'http://push.example.com/plain', 'p', 'a') $$,
  '23514', null,
  'push endpoints are https');
select throws_ok(
  $$ insert into public.push_subscriptions (restaurant_id, staff_id, endpoint, p256dh, auth)
     values ('4a4a4a4a-0000-0000-0000-000000000001', '4c000000-0000-0000-0000-0000000000a1',
             'https://push.example.com/helprls-wahid', 'p', 'a') $$,
  '23505', null,
  'an endpoint is stored once');
select throws_ok(
  $$ insert into public.push_subscriptions (restaurant_id, staff_id, endpoint, p256dh, auth)
     values ('4a4a4a4a-0000-0000-0000-000000000001', '4c000000-0000-0000-0000-0000000000b1',
             'https://push.example.com/helprls-bilal', 'p', 'a') $$,
  '23503', null,
  'a subscription belongs to staff of its own restaurant');

-- Wahid, waiter at Alpha
set local role authenticated;
set local request.jwt.claims to '{"sub":"40000000-0000-0000-0000-0000000000a2","role":"authenticated"}';
select is((select count(*)::int from public.help_calls), 2, 'a waiter reads his restaurant''s help calls');
select throws_ok(
  $$ update public.help_calls set status = 'cancelled', done_at = now() $$,
  '42501', null,
  'help calls cannot be updated directly');
select is((select count(staff_id)::int from public.push_subscriptions), 1, 'staff see only their own subscriptions');
select throws_ok(
  $$ select endpoint from public.push_subscriptions $$,
  '42501', null,
  'and never the endpoint');
select throws_ok(
  $$ insert into public.push_subscriptions (restaurant_id, staff_id, endpoint, p256dh, auth)
     values ('4a4a4a4a-0000-0000-0000-000000000001', '4c000000-0000-0000-0000-0000000000a2',
             'https://push.example.com/helprls-direct', 'p', 'a') $$,
  '42501', null,
  'subscriptions are saved through the RPC only');

-- Hana, manager at Alpha
set local request.jwt.claims to '{"sub":"40000000-0000-0000-0000-0000000000a1","role":"authenticated"}';
select is((select count(staff_id)::int from public.push_subscriptions), 2, 'a manager sees who on the team has push');

-- Bilal, waiter at Beta
set local request.jwt.claims to '{"sub":"40000000-0000-0000-0000-0000000000b1","role":"authenticated"}';
select is((select count(*)::int from public.help_calls), 0, 'another restaurant sees none of these calls');
select is((select count(staff_id)::int from public.push_subscriptions), 0, 'nor their subscriptions');
reset role;

select lives_ok(
  $$ update public.table_sessions set status = 'closed', closed_at = now(), paid = false
     where id = '4e000000-0000-0000-0000-000000000001' $$,
  'a closed tab may be unpaid (closed without payment)');

select * from finish();
rollback;
```

- [ ] **Step 2: Run it to verify it fails**

Run: `npm run test:db`
Expected: `help_calls_rls.test.sql` reports `ERROR … relation "public.help_calls" does not exist (code 42P01)`; the four existing files still pass; `RESULT: FAIL`.

- [ ] **Step 3: Write the migration**

`supabase/migrations/20261129000100_help_calls.sql`:

```sql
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
```

- [ ] **Step 4: Apply it and run the database tests**

Run: `npm run db:push`
Expected: `Applying migration 20261129000100_help_calls.sql...` then `Finished supabase db push.`

Run: `npm run test:db`
Expected: `foundation_rls.test.sql` 56 ok, `help_calls_rls.test.sql` 29 ok, `menu_rls.test.sql` 45 ok, `ordering_rls.test.sql` 27 ok, `ordering_rpc.test.sql` 83 ok, `RESULT: PASS`.

- [ ] **Step 5: Regenerate the database types and type-check**

```bash
npm run db:types
npx prettier --write src/lib/supabase/database.types.ts
npx tsc --noEmit
```

Expected: `database.types.ts` now has `help_calls`, `push_subscriptions` and the enums `help_call_type` / `help_call_status`; `tsc` prints nothing.

- [ ] **Step 6: Commit**

```bash
git add supabase/migrations/20261129000100_help_calls.sql supabase/tests/help_calls_rls.test.sql src/lib/supabase/database.types.ts
git commit -m "feat: add help calls and push subscriptions with read-only RLS, Realtime and overview indexes" -m "Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
```

---
### Task 2: Help-call RPCs, the shared "join or open tab" helper and closing without payment

Extracts the tab logic from `place_order` into an internal helper both ordering and help calls use, re-creates `confirm_order` with the table → tab → order lock order, adds the help-call lifecycle and the waiter's own on-shift switch, lets staff close a tab without payment, and shows the tab's calls to the customer.

**Files:**
- Create: `supabase/migrations/20261129000110_help_call_rpcs.sql`
- Create: `supabase/tests/help_calls_rpc.test.sql`
- Modify: `supabase/tests/ordering_rpc.test.sql` (one assertion: the all-rejected tab now closes with `close_session_unpaid`; still 83)
- Modify: `src/lib/supabase/database.types.ts` (regenerated)

**Interfaces:**
- Consumes: Task 1 tables and enums; `acting_staff_id(uuid, staff_role[])`, `order_json(uuid)`, `reject_order(uuid, text)` (Plan 3).
- Produces (all `security definer`, `search_path = ''`):
  - `public.join_or_open_tab(p_table_id uuid, p_restaurant_id uuid) returns uuid` — internal (no `EXECUTE` for `public`, `anon`, `authenticated`, `service_role`); the caller must already hold the table row lock.
  - `public.place_order(text, uuid, jsonb) returns jsonb` — re-created, same signature, behaviour and grants (service role only); uses the helper.
  - `public.confirm_order(uuid) returns void` — re-created; locks the tab, then the order.
  - `public.close_session(uuid) returns void` — re-created; also raises `tab_nothing_to_pay` and cancels the tab's open/claimed calls.
  - `public.close_session_unpaid(p_session_id uuid) returns void` — waiter/manager; raises `tab_not_found`, `not_allowed`, `tab_not_open`, `tab_has_payable_orders`; sets `status = 'closed', paid = false, closed_at, closed_by`; cancels calls.
  - `public.call_help(p_code text, p_type text) returns jsonb` — service role only; returns `{ "call": { "id", "type", "status", "createdAt", "claimedAt", "doneAt" }, "duplicate": bool, "restaurantId", "tableLabel" }`; raises `invalid_type` (22023), `table_inactive`, `help_too_soon`, `help_rate_limited` (P0001).
  - `public.claim_help_call(p_call_id uuid) returns void` — waiter/manager; `open → claimed`; raises `call_not_found` (P0002), `not_allowed` (42501), `call_not_open`.
  - `public.complete_help_call(p_call_id uuid) returns void` — `claimed → done` by the claimer or a manager, `open → done` by a manager; raises `call_not_found`, `not_allowed`, `call_not_yours`, `call_not_claimed`, `call_finished`.
  - `public.set_my_on_shift(p_on_shift boolean) returns void` — any active staff, own row only; raises `invalid_on_shift` (22023), `not_allowed`.
  - `public.get_tab_by_qr(text) returns jsonb` — re-created (anon + authenticated); `tab` gains `"calls": [{ "id", "type", "status", "createdAt", "claimedAt", "doneAt" }]` (open + claimed + done in the last 2 minutes, oldest first).
  - `public.get_active_help_calls(p_restaurant_id uuid) returns jsonb` — security **invoker** (RLS decides), authenticated only; `[{ "id", "tableLabel", "type", "status", "createdAt", "claimedAt", "claimedBy", "claimedByName", "escalatedAt", "escalationCount" }]` for open + claimed calls, oldest first.

- [ ] **Step 1: Write the failing pgTAP file**

`supabase/tests/help_calls_rpc.test.sql`:

```sql
begin;
create extension if not exists pgtap with schema extensions;
select plan(65);

-- Fixtures (run as postgres, which bypasses RLS)
insert into auth.users (id, email) values
  ('50000000-0000-0000-0000-0000000000a1', 'helprpc-mina@example.com'),
  ('50000000-0000-0000-0000-0000000000a2', 'helprpc-wali@example.com'),
  ('50000000-0000-0000-0000-0000000000a3', 'helprpc-wafi@example.com'),
  ('50000000-0000-0000-0000-0000000000a4', 'helprpc-wren@example.com'),
  ('50000000-0000-0000-0000-0000000000a5', 'helprpc-kai@example.com'),
  ('50000000-0000-0000-0000-0000000000b1', 'helprpc-bo@example.com');

insert into public.restaurants (id, name, slug) values
  ('5a5a5a5a-0000-0000-0000-000000000001', 'Help Alpha', 'helprpc-alpha-test'),
  ('5b5b5b5b-0000-0000-0000-000000000002', 'Help Beta', 'helprpc-beta-test');

insert into public.staff (id, restaurant_id, user_id, name, role, phone, is_owner, active) values
  ('5c000000-0000-0000-0000-0000000000a1', '5a5a5a5a-0000-0000-0000-000000000001', '50000000-0000-0000-0000-0000000000a1', 'Help Mina', 'manager', null, true, true),
  ('5c000000-0000-0000-0000-0000000000a2', '5a5a5a5a-0000-0000-0000-000000000001', '50000000-0000-0000-0000-0000000000a2', 'Help Wali', 'waiter', '+8801799950002', false, true),
  ('5c000000-0000-0000-0000-0000000000a3', '5a5a5a5a-0000-0000-0000-000000000001', '50000000-0000-0000-0000-0000000000a3', 'Help Wafi', 'waiter', '+8801799950003', false, true),
  ('5c000000-0000-0000-0000-0000000000a4', '5a5a5a5a-0000-0000-0000-000000000001', '50000000-0000-0000-0000-0000000000a4', 'Help Wren', 'waiter', '+8801799950004', false, false),
  ('5c000000-0000-0000-0000-0000000000a5', '5a5a5a5a-0000-0000-0000-000000000001', '50000000-0000-0000-0000-0000000000a5', 'Help Kai', 'kitchen', '+8801799950005', false, true),
  ('5c000000-0000-0000-0000-0000000000b1', '5b5b5b5b-0000-0000-0000-000000000002', '50000000-0000-0000-0000-0000000000b1', 'Help Bo', 'manager', null, true, true);

insert into public.tables (id, restaurant_id, label, qr_code, active) values
  ('5d000000-0000-0000-0000-000000000001', '5a5a5a5a-0000-0000-0000-000000000001', 'A1', 'aaaaaaaaaaaaaaaaaaaaaaaaaaaa6001', true),
  ('5d000000-0000-0000-0000-000000000002', '5a5a5a5a-0000-0000-0000-000000000001', 'A2', 'aaaaaaaaaaaaaaaaaaaaaaaaaaaa6002', true),
  ('5d000000-0000-0000-0000-000000000003', '5a5a5a5a-0000-0000-0000-000000000001', 'A3', 'aaaaaaaaaaaaaaaaaaaaaaaaaaaa6003', false),
  ('5d000000-0000-0000-0000-000000000004', '5a5a5a5a-0000-0000-0000-000000000001', 'A4', 'aaaaaaaaaaaaaaaaaaaaaaaaaaaa6004', true),
  ('5d000000-0000-0000-0000-000000000005', '5b5b5b5b-0000-0000-0000-000000000002', 'B1', 'bbbbbbbbbbbbbbbbbbbbbbbbbbbb6001', true);

insert into public.menu_categories (id, restaurant_id, name_en) values
  ('5f000000-0000-0000-0000-000000000001', '5a5a5a5a-0000-0000-0000-000000000001', 'Drinks');
insert into public.menu_items (id, restaurant_id, category_id, name_en, price) values
  ('5e000000-0000-0000-0000-000000000001', '5a5a5a5a-0000-0000-0000-000000000001', '5f000000-0000-0000-0000-000000000001', 'Mango Lassi', 12000);

-- Who may call what
select ok(
  not has_function_privilege('anon', 'public.call_help(text, text)', 'execute')
    and not has_function_privilege('authenticated', 'public.call_help(text, text)', 'execute')
    and has_function_privilege('service_role', 'public.call_help(text, text)', 'execute'),
  'only the server (service role) records help calls');
select ok(
  not has_function_privilege('anon', 'public.claim_help_call(uuid)', 'execute')
    and not has_function_privilege('anon', 'public.complete_help_call(uuid)', 'execute')
    and not has_function_privilege('anon', 'public.set_my_on_shift(boolean)', 'execute')
    and not has_function_privilege('anon', 'public.close_session_unpaid(uuid)', 'execute')
    and not has_function_privilege('anon', 'public.get_active_help_calls(uuid)', 'execute')
    and has_function_privilege('authenticated', 'public.claim_help_call(uuid)', 'execute')
    and has_function_privilege('authenticated', 'public.complete_help_call(uuid)', 'execute')
    and has_function_privilege('authenticated', 'public.set_my_on_shift(boolean)', 'execute')
    and has_function_privilege('authenticated', 'public.close_session_unpaid(uuid)', 'execute')
    and has_function_privilege('authenticated', 'public.get_active_help_calls(uuid)', 'execute'),
  'staff RPCs are for signed-in users only');
select ok(
  not has_function_privilege('anon', 'public.join_or_open_tab(uuid, uuid)', 'execute')
    and not has_function_privilege('authenticated', 'public.join_or_open_tab(uuid, uuid)', 'execute')
    and not has_function_privilege('service_role', 'public.join_or_open_tab(uuid, uuid)', 'execute'),
  'the join-or-open-tab helper is internal');
select ok(
  has_function_privilege('anon', 'public.get_tab_by_qr(text)', 'execute')
    and has_function_privilege('service_role', 'public.place_order(text, uuid, jsonb)', 'execute')
    and not has_function_privilege('authenticated', 'public.place_order(text, uuid, jsonb)', 'execute')
    and not has_function_privilege('anon', 'public.confirm_order(uuid)', 'execute')
    and not has_function_privilege('anon', 'public.close_session(uuid)', 'execute'),
  're-created functions keep their grants');

-- A help call opens a tab without an order (service role, as callHelp does)
set local request.jwt.claims to '{"role":"service_role"}';
set local role service_role;
select is(
  public.call_help('aaaaaaaaaaaaaaaaaaaaaaaaaaaa6001', 'waiter') #>> '{call,status}',
  'open', 'a customer calls a waiter');
reset role;
select is(
  (select count(*)::int from public.table_sessions
   where table_id = '5d000000-0000-0000-0000-000000000001' and status = 'open' and confirmed_at is null),
  1, 'the call opened an unconfirmed tab');
select is(
  (select count(*)::int from public.orders o join public.table_sessions s on s.id = o.session_id
   where s.table_id = '5d000000-0000-0000-0000-000000000001'),
  0, 'with no orders in it');
set local role service_role;
select is(
  public.call_help('aaaaaaaaaaaaaaaaaaaaaaaaaaaa6001', 'waiter') ->> 'duplicate',
  'true', 'calling the same way again is not a new call');
select is(
  (public.call_help('aaaaaaaaaaaaaaaaaaaaaaaaaaaa6001', 'waiter') #>> '{call,id}')::uuid,
  (select id from public.help_calls where table_id = '5d000000-0000-0000-0000-000000000001' and type = 'waiter'),
  'it returns the call that is already open');
select throws_ok(
  $$ select public.call_help('aaaaaaaaaaaaaaaaaaaaaaaaaaaa6001', 'water') $$,
  'P0001', 'help_too_soon',
  'another call within 20 seconds is refused');
reset role;
update public.help_calls set created_at = now() - interval '30 seconds'
  where table_id = '5d000000-0000-0000-0000-000000000001';
set local role service_role;
select is(
  public.call_help('aaaaaaaaaaaaaaaaaaaaaaaaaaaa6001', 'water') #>> '{call,type}',
  'water', 'after 20 seconds a different request goes through');
reset role;
select is(
  (select count(distinct session_id)::int from public.help_calls where table_id = '5d000000-0000-0000-0000-000000000001'),
  1, 'on the same tab');
set local role service_role;
select throws_ok(
  $$ select public.call_help('aaaaaaaaaaaaaaaaaaaaaaaaaaaa6001', 'coffee') $$,
  '22023', 'invalid_type',
  'only waiter, bill and water calls exist');
select throws_ok(
  $$ select public.call_help('aaaaaaaaaaaaaaaaaaaaaaaaaaaa6003', 'waiter') $$,
  'P0001', 'table_inactive',
  'a disabled table cannot call');
select throws_ok(
  $$ select public.call_help('ffffffffffffffffffffffffffffffff', 'waiter') $$,
  'P0001', 'table_inactive',
  'nor an unknown code');
reset role;
update public.restaurants set ordering_paused = true where id = '5a5a5a5a-0000-0000-0000-000000000001';
set local role service_role;
select is(
  public.call_help('aaaaaaaaaaaaaaaaaaaaaaaaaaaa6002', 'bill') #>> '{call,status}',
  'open', 'help calls still work while ordering is paused');
reset role;
update public.help_calls set created_at = now() - interval '1 minute'
  where table_id = '5d000000-0000-0000-0000-000000000002';
update public.restaurants set ordering_paused = false, status = 'suspended'
  where id = '5a5a5a5a-0000-0000-0000-000000000001';
set local role service_role;
select throws_ok(
  $$ select public.call_help('aaaaaaaaaaaaaaaaaaaaaaaaaaaa6004', 'waiter') $$,
  'P0001', 'table_inactive',
  'a suspended restaurant takes no calls');
reset role;
update public.restaurants set status = 'active' where id = '5a5a5a5a-0000-0000-0000-000000000001';

-- At most 6 calls per tab in 10 minutes: A1's two calls finish and four more finished calls fill the window.
update public.help_calls set status = 'done', done_at = now(), created_at = now() - interval '1 minute'
  where table_id = '5d000000-0000-0000-0000-000000000001';
insert into public.help_calls (restaurant_id, session_id, table_id, type, status, created_at, done_at)
select '5a5a5a5a-0000-0000-0000-000000000001', s.id, s.table_id, 'water', 'done', now() - interval '2 minutes', now()
from public.table_sessions s, generate_series(1, 4)
where s.table_id = '5d000000-0000-0000-0000-000000000001' and s.status = 'open';
set local role service_role;
select throws_ok(
  $$ select public.call_help('aaaaaaaaaaaaaaaaaaaaaaaaaaaa6001', 'bill') $$,
  'P0001', 'help_rate_limited',
  'a tab cannot call more than 6 times in 10 minutes');
reset role;
update public.help_calls set created_at = now() - interval '11 minutes', done_at = now() - interval '11 minutes'
  where table_id = '5d000000-0000-0000-0000-000000000001';
set local role service_role;
select is(
  public.call_help('aaaaaaaaaaaaaaaaaaaaaaaaaaaa6001', 'bill') #>> '{call,status}',
  'open', 'calls older than 10 minutes no longer count');

-- An order joins the tab the help call opened
select is(
  public.place_order('aaaaaaaaaaaaaaaaaaaaaaaaaaaa6001', '5a000000-0000-0000-0000-000000000001',
    '[{"itemId":"5e000000-0000-0000-0000-000000000001","nameEn":"Mango Lassi","nameBn":"","unitPrice":12000,"qty":1,"note":"","options":[]}]'
  ) ->> 'status',
  'placed', 'an order at a table with a help-call tab is placed');
reset role;
select is(
  (select o.session_id from public.orders o where o.request_id = '5a000000-0000-0000-0000-000000000001'),
  (select s.id from public.table_sessions s where s.table_id = '5d000000-0000-0000-0000-000000000001' and s.status = 'open'),
  'into the tab the help call opened');
select ok(
  (select confirmed_at is not null from public.table_sessions
   where table_id = '5d000000-0000-0000-0000-000000000001' and status = 'open'),
  'which the order confirmed (confirm-first-order is off)');
update public.restaurants set confirm_first_order = true where id = '5a5a5a5a-0000-0000-0000-000000000001';
set local role service_role;
select is(
  public.place_order('aaaaaaaaaaaaaaaaaaaaaaaaaaaa6002', '5a000000-0000-0000-0000-000000000002',
    '[{"itemId":"5e000000-0000-0000-0000-000000000001","nameEn":"Mango Lassi","nameBn":"","unitPrice":12000,"qty":1,"note":"","options":[]}]'
  ) ->> 'status',
  'pending_confirm', 'with confirm-first-order on, the first order of a help-call tab still waits for a waiter');
reset role;
update public.restaurants set confirm_first_order = false where id = '5a5a5a5a-0000-0000-0000-000000000001';

-- The customer sees the tab's calls
set local request.jwt.claims to '{"role":"anon"}';
set local role anon;
select is(
  jsonb_array_length(public.get_tab_by_qr('aaaaaaaaaaaaaaaaaaaaaaaaaaaa6001') #> '{tab,calls}'),
  1, 'the customer sees the open call, not old finished ones');
select is(
  public.get_tab_by_qr('aaaaaaaaaaaaaaaaaaaaaaaaaaaa6001') #>> '{tab,calls,0,type}',
  'bill', 'with its type');
select throws_ok(
  $$ select id from public.help_calls $$,
  '42501', null,
  'anon cannot read help calls');
reset role;

-- Ids for roles that cannot see the rows through RLS
do $$
begin
  perform set_config('test.a1_call', (select id::text from public.help_calls
    where table_id = '5d000000-0000-0000-0000-000000000001' and type = 'bill'), true);
  perform set_config('test.a2_call', (select id::text from public.help_calls
    where table_id = '5d000000-0000-0000-0000-000000000002' and type = 'bill'), true);
end
$$;

-- Kai, kitchen at Alpha
set local role authenticated;
set local request.jwt.claims to '{"sub":"50000000-0000-0000-0000-0000000000a5","role":"authenticated"}';
select throws_ok(
  $$ select public.claim_help_call(current_setting('test.a1_call')::uuid) $$,
  '42501', 'not_allowed',
  'the kitchen does not take help calls');

-- Wali, waiter at Alpha
set local request.jwt.claims to '{"sub":"50000000-0000-0000-0000-0000000000a2","role":"authenticated"}';
select is(
  jsonb_array_length(public.get_active_help_calls('5a5a5a5a-0000-0000-0000-000000000001')),
  2, 'a waiter sees the restaurant''s unfinished calls');
select is(
  public.get_active_help_calls('5a5a5a5a-0000-0000-0000-000000000001') #>> '{0,tableLabel}',
  'A2', 'oldest first, labelled by table');
select lives_ok(
  $$ select public.claim_help_call(current_setting('test.a1_call')::uuid) $$,
  'a waiter takes a call');
reset role;
select is(
  (select status::text || ':' || claimed_by || ':' || (claimed_at is not null)
   from public.help_calls where id = current_setting('test.a1_call')::uuid),
  'claimed:5c000000-0000-0000-0000-0000000000a2:true', 'it records who took it and when');
set local role authenticated;
select throws_ok(
  $$ select public.claim_help_call(current_setting('test.a1_call')::uuid) $$,
  'P0001', 'call_not_open',
  'the first waiter to tap wins');
reset role;
set local request.jwt.claims to '{"role":"anon"}';
set local role anon;
select is(
  public.get_tab_by_qr('aaaaaaaaaaaaaaaaaaaaaaaaaaaa6001') #>> '{tab,calls,0,status}',
  'claimed', 'the customer sees that someone is on the way');
reset role;

-- Wren (deactivated) and Bo (another restaurant)
set local role authenticated;
set local request.jwt.claims to '{"sub":"50000000-0000-0000-0000-0000000000a4","role":"authenticated"}';
select throws_ok(
  $$ select public.claim_help_call(current_setting('test.a2_call')::uuid) $$,
  '42501', 'not_allowed',
  'a deactivated waiter cannot take calls');
set local request.jwt.claims to '{"sub":"50000000-0000-0000-0000-0000000000b1","role":"authenticated"}';
select throws_ok(
  $$ select public.claim_help_call(current_setting('test.a2_call')::uuid) $$,
  '42501', 'not_allowed',
  'another restaurant cannot take this restaurant''s calls');
select throws_ok(
  $$ select public.complete_help_call(current_setting('test.a1_call')::uuid) $$,
  '42501', 'not_allowed',
  'nor finish them');
select is(
  public.get_active_help_calls('5a5a5a5a-0000-0000-0000-000000000001'),
  '[]'::jsonb, 'nor list them');

-- Wali finishes his call
set local request.jwt.claims to '{"sub":"50000000-0000-0000-0000-0000000000a2","role":"authenticated"}';
select throws_ok(
  $$ select public.complete_help_call(current_setting('test.a2_call')::uuid) $$,
  'P0001', 'call_not_claimed',
  'a waiter takes a call before finishing it');
select lives_ok(
  $$ select public.complete_help_call(current_setting('test.a1_call')::uuid) $$,
  'the waiter on the call finishes it');
reset role;
select is(
  (select status::text || ':' || (done_at is not null) from public.help_calls where id = current_setting('test.a1_call')::uuid),
  'done:true', 'it is done, with the time');
set local role authenticated;
select throws_ok(
  $$ select public.complete_help_call(current_setting('test.a1_call')::uuid) $$,
  'P0001', 'call_finished',
  'a finished call stays finished');
reset role;
set local request.jwt.claims to '{"role":"anon"}';
set local role anon;
select is(
  public.get_tab_by_qr('aaaaaaaaaaaaaaaaaaaaaaaaaaaa6001') #>> '{tab,calls,0,status}',
  'done', 'the customer still sees the finished call for two minutes');
reset role;
update public.help_calls set done_at = now() - interval '3 minutes' where id = current_setting('test.a1_call')::uuid;
set local role anon;
select is(
  jsonb_array_length(public.get_tab_by_qr('aaaaaaaaaaaaaaaaaaaaaaaaaaaa6001') #> '{tab,calls}'),
  0, 'and then no longer');
reset role;

-- A call someone else took
insert into public.help_calls (restaurant_id, session_id, table_id, type, status, claimed_by, claimed_at)
select '5a5a5a5a-0000-0000-0000-000000000001', s.id, s.table_id, 'water', 'claimed', '5c000000-0000-0000-0000-0000000000a2', now()
from public.table_sessions s where s.table_id = '5d000000-0000-0000-0000-000000000001' and s.status = 'open';
do $$
begin
  perform set_config('test.a1_water', (select id::text from public.help_calls
    where table_id = '5d000000-0000-0000-0000-000000000001' and type = 'water' and status = 'claimed'), true);
end
$$;
set local role authenticated;
set local request.jwt.claims to '{"sub":"50000000-0000-0000-0000-0000000000a3","role":"authenticated"}';
select throws_ok(
  $$ select public.complete_help_call(current_setting('test.a1_water')::uuid) $$,
  'P0001', 'call_not_yours',
  'another waiter cannot finish a call someone else took');
set local request.jwt.claims to '{"sub":"50000000-0000-0000-0000-0000000000a1","role":"authenticated"}';
select lives_ok(
  $$ select public.complete_help_call(current_setting('test.a1_water')::uuid) $$,
  'a manager can finish any call');
select lives_ok(
  $$ select public.complete_help_call(current_setting('test.a2_call')::uuid) $$,
  'including one nobody took yet');
reset role;
select is(
  (select status::text || ':' || coalesce(claimed_by::text, 'nobody') from public.help_calls
   where id = current_setting('test.a2_call')::uuid),
  'done:nobody', 'without claiming it');

-- On shift
set local role authenticated;
set local request.jwt.claims to '{"sub":"50000000-0000-0000-0000-0000000000a2","role":"authenticated"}';
select lives_ok(
  $$ select public.set_my_on_shift(true) $$,
  'a waiter goes on shift');
reset role;
select is(
  (select string_agg(name || ':' || on_shift, ',' order by name) from public.staff
   where restaurant_id = '5a5a5a5a-0000-0000-0000-000000000001' and role = 'waiter'),
  'Help Wafi:false,Help Wali:true,Help Wren:false', 'only their own row changes');
set local role authenticated;
select throws_ok(
  $$ select public.set_my_on_shift(null) $$,
  '22023', 'invalid_on_shift',
  'on or off, nothing else');
set local request.jwt.claims to '{"sub":"50000000-0000-0000-0000-0000000000a4","role":"authenticated"}';
select throws_ok(
  $$ select public.set_my_on_shift(true) $$,
  '42501', 'not_allowed',
  'a deactivated account cannot go on shift');
reset role;
set local request.jwt.claims to '{"role":"anon"}';
set local role anon;
select throws_ok(
  $$ select public.set_my_on_shift(true) $$,
  '42501', null,
  'anon cannot');
reset role;

-- Closing without payment (A2: one pending order, which is rejected)
insert into public.help_calls (restaurant_id, session_id, table_id, type)
select '5a5a5a5a-0000-0000-0000-000000000001', s.id, s.table_id, 'water'
from public.table_sessions s where s.table_id = '5d000000-0000-0000-0000-000000000002' and s.status = 'open';
set local role authenticated;
set local request.jwt.claims to '{"sub":"50000000-0000-0000-0000-0000000000a1","role":"authenticated"}';
select lives_ok(
  $$ select public.reject_order((select id from public.orders where request_id = '5a000000-0000-0000-0000-000000000002'), 'Prank order') $$,
  'the manager rejects the only order of table A2');
select throws_ok(
  $$ select public.close_session((select id from public.table_sessions
     where table_id = '5d000000-0000-0000-0000-000000000002' and status = 'open')) $$,
  'P0001', 'tab_nothing_to_pay',
  'a tab with nothing to pay is not marked paid');
set local request.jwt.claims to '{"sub":"50000000-0000-0000-0000-0000000000a2","role":"authenticated"}';
select lives_ok(
  $$ select public.close_session_unpaid((select id from public.table_sessions
     where table_id = '5d000000-0000-0000-0000-000000000002' and status = 'open')) $$,
  'a waiter closes it without payment');
reset role;
select is(
  (select status::text || ':' || paid || ':' || closed_by from public.table_sessions
   where table_id = '5d000000-0000-0000-0000-000000000002'),
  'closed:false:5c000000-0000-0000-0000-0000000000a2', 'closed, unpaid, by that waiter');
select is(
  (select string_agg(type::text || ':' || status::text, ',' order by type) from public.help_calls
   where table_id = '5d000000-0000-0000-0000-000000000002'),
  'bill:done,water:cancelled', 'its open call is cancelled');

-- An empty tab (A4) and the payable check (A1)
set local request.jwt.claims to '{"role":"service_role"}';
set local role service_role;
select is(
  public.call_help('aaaaaaaaaaaaaaaaaaaaaaaaaaaa6004', 'waiter') #>> '{call,status}',
  'open', 'a call at A4 opens an empty tab');
reset role;
set local role authenticated;
set local request.jwt.claims to '{"sub":"50000000-0000-0000-0000-0000000000a2","role":"authenticated"}';
select throws_ok(
  $$ select public.close_session_unpaid((select id from public.table_sessions
     where table_id = '5d000000-0000-0000-0000-000000000001' and status = 'open')) $$,
  'P0001', 'tab_has_payable_orders',
  'a tab with a placed order needs payment');
set local request.jwt.claims to '{"sub":"50000000-0000-0000-0000-0000000000a5","role":"authenticated"}';
select throws_ok(
  $$ select public.close_session_unpaid((select id from public.table_sessions
     where table_id = '5d000000-0000-0000-0000-000000000004' and status = 'open')) $$,
  '42501', 'not_allowed',
  'the kitchen does not close tabs');
set local request.jwt.claims to '{"sub":"50000000-0000-0000-0000-0000000000a2","role":"authenticated"}';
select lives_ok(
  $$ select public.close_session_unpaid((select id from public.table_sessions
     where table_id = '5d000000-0000-0000-0000-000000000004' and status = 'open')) $$,
  'an empty tab closes without payment');
reset role;
select is(
  (select status::text from public.help_calls where table_id = '5d000000-0000-0000-0000-000000000004'),
  'cancelled', 'and its call is cancelled');
set local role authenticated;
select throws_ok(
  $$ select public.claim_help_call((select id from public.help_calls where table_id = '5d000000-0000-0000-0000-000000000004')) $$,
  'P0001', 'call_not_open',
  'a cancelled call cannot be taken');
reset role;

-- A paid close cancels open calls too (A1: its order is served)
update public.orders
set status = 'served', accepted_at = now(), eta_minutes = 10, ready_at = now(), served_at = now()
where request_id = '5a000000-0000-0000-0000-000000000001';
insert into public.help_calls (restaurant_id, session_id, table_id, type)
select '5a5a5a5a-0000-0000-0000-000000000001', s.id, s.table_id, 'waiter'
from public.table_sessions s where s.table_id = '5d000000-0000-0000-0000-000000000001' and s.status = 'open';
set local role authenticated;
select lives_ok(
  $$ select public.close_session((select id from public.table_sessions
     where table_id = '5d000000-0000-0000-0000-000000000001' and status = 'open')) $$,
  'a paid close works as before');
reset role;
select is(
  (select s.paid || ':' || (select count(*) from public.help_calls c where c.session_id = s.id and c.status in ('open', 'claimed'))
   from public.table_sessions s where s.table_id = '5d000000-0000-0000-0000-000000000001'),
  'true:0', 'the tab is paid and none of its calls is left open');

select * from finish();
rollback;
```

- [ ] **Step 2: Update the one Plan 3 assertion that closed an all-rejected tab as paid**

In `supabase/tests/ordering_rpc.test.sql`, replace:

```sql
select lives_ok(
  $$ select public.close_session((select id from public.table_sessions where table_id = '2d000000-0000-0000-0000-000000000002' and status = 'open')) $$,
  'a tab whose only order was rejected can be closed');
```

with:

```sql
select lives_ok(
  $$ select public.close_session_unpaid((select id from public.table_sessions where table_id = '2d000000-0000-0000-0000-000000000002' and status = 'open')) $$,
  'a tab whose only order was rejected is closed without payment');
```

(`plan(83)` stays: one assertion replaced by one.)

- [ ] **Step 3: Run the database tests to verify they fail**

Run: `npm run test:db`
Expected: `help_calls_rpc.test.sql` reports `ERROR … function public.call_help(unknown, unknown) does not exist` (or the first missing function); `ordering_rpc.test.sql` fails at the replaced assertion (`close_session_unpaid` does not exist); `RESULT: FAIL`.

- [ ] **Step 4: Write the migration**

`supabase/migrations/20261129000110_help_call_rpcs.sql`:

```sql
-- Servdeck Plan 4: help calls and tabs without orders.
-- Lock order everywhere: table → tab → order / help call.

-- Internal: the open tab of a table, opened if there is none. The caller must already hold the table row
-- lock (SELECT … FOR UPDATE of the tables row). FOR UPDATE waits for a close_session() in progress and then
-- skips the tab it closed. A new tab is not confirmed: confirmed_at stays null until an order confirms it.
create function public.join_or_open_tab(p_table_id uuid, p_restaurant_id uuid)
returns uuid
language plpgsql security definer set search_path = '' as $$
declare
  v_session_id uuid;
begin
  select s.id into v_session_id
  from public.table_sessions s
  where s.table_id = p_table_id and s.status = 'open'
  for update;
  if v_session_id is null then
    insert into public.table_sessions (restaurant_id, table_id)
    values (p_restaurant_id, p_table_id)
    returning id into v_session_id;
  end if;
  return v_session_id;
end
$$;
revoke execute on function public.join_or_open_tab(uuid, uuid) from public, anon, authenticated, service_role;

-- Same as 20261128000200, with the tab logic moved into join_or_open_tab().
create or replace function public.place_order(p_code text, p_request_id uuid, p_lines jsonb)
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
  if p_request_id is null then
    raise exception 'invalid_lines' using errcode = '22023';
  end if;

  -- Lock the table: one table's orders and help calls are taken one at a time.
  select t.id, t.restaurant_id, r.ordering_paused, r.confirm_first_order
    into v_table_id, v_restaurant_id, v_paused, v_confirm_first
  from public.tables t
  join public.restaurants r on r.id = t.restaurant_id
  where t.qr_code = p_code and t.active and r.status = 'active'
  for update of t;
  if v_table_id is null then
    raise exception 'table_inactive' using errcode = 'P0001';
  end if;

  -- Idempotency first, before the lines are inspected or the pause is checked: a retry of an order that
  -- went through gets that order back whatever has changed since.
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

  -- Only a new order has to be well formed and wait for an unpaused restaurant.
  if p_lines is null or jsonb_typeof(p_lines) <> 'array' or jsonb_array_length(p_lines) not between 1 and 50 then
    raise exception 'invalid_lines' using errcode = '22023';
  end if;

  if v_paused then
    raise exception 'ordering_paused' using errcode = 'P0001';
  end if;

  v_session_id := public.join_or_open_tab(v_table_id, v_restaurant_id);
  select s.confirmed_at into v_confirmed_at from public.table_sessions s where s.id = v_session_id;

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

-- Waiter / manager: pending_confirm → placed. Locks the tab before the order (table → tab → order), so two
-- staff confirming different rounds of one tab queue on the tab instead of deadlocking on each other's orders.
create or replace function public.confirm_order(p_order_id uuid)
returns void
language plpgsql security definer set search_path = '' as $$
declare
  v_restaurant_id uuid;
  v_session_id uuid;
  v_status public.order_status;
begin
  select o.session_id into v_session_id from public.orders o where o.id = p_order_id;
  if v_session_id is null then
    raise exception 'order_not_found' using errcode = 'P0002';
  end if;
  perform 1 from public.table_sessions s where s.id = v_session_id for update;
  select o.restaurant_id, o.status into v_restaurant_id, v_status
  from public.orders o where o.id = p_order_id for update;
  if v_restaurant_id is null then
    raise exception 'order_not_found' using errcode = 'P0002';
  end if;
  perform public.acting_staff_id(v_restaurant_id, array['waiter', 'manager']::public.staff_role[]);
  if v_status <> 'pending_confirm' then
    raise exception 'wrong_status' using errcode = 'P0001';
  end if;
  -- The tab is trusted now: every order of it that was waiting goes to the kitchen.
  update public.orders set status = 'placed' where session_id = v_session_id and status = 'pending_confirm';
  update public.table_sessions set confirmed_at = coalesce(confirmed_at, now()) where id = v_session_id;
end
$$;
revoke execute on function public.confirm_order(uuid) from public, anon;
grant execute on function public.confirm_order(uuid) to authenticated;

-- Waiter / manager: mark the tab paid and close it. A tab with nothing to pay (no orders, or every order
-- rejected) is closed with close_session_unpaid() instead, so it never counts as a ৳ 0 sale.
create or replace function public.close_session(p_session_id uuid)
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
  if not exists (select 1 from public.orders o where o.session_id = p_session_id and o.status <> 'rejected') then
    raise exception 'tab_nothing_to_pay' using errcode = 'P0001';
  end if;
  update public.table_sessions
  set status = 'closed', paid = true, closed_at = now(), closed_by = v_staff_id
  where id = p_session_id;
  update public.help_calls set status = 'cancelled', done_at = now()
  where session_id = p_session_id and status in ('open', 'claimed');
end
$$;
revoke execute on function public.close_session(uuid) from public, anon;
grant execute on function public.close_session(uuid) to authenticated;

-- Waiter / manager: close a tab that has nothing to pay (no orders, or every order rejected).
create function public.close_session_unpaid(p_session_id uuid)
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
  if exists (select 1 from public.orders o where o.session_id = p_session_id and o.status <> 'rejected') then
    raise exception 'tab_has_payable_orders' using errcode = 'P0001';
  end if;
  update public.table_sessions
  set status = 'closed', paid = false, closed_at = now(), closed_by = v_staff_id
  where id = p_session_id;
  update public.help_calls set status = 'cancelled', done_at = now()
  where session_id = p_session_id and status in ('open', 'claimed');
end
$$;
revoke execute on function public.close_session_unpaid(uuid) from public, anon;
grant execute on function public.close_session_unpaid(uuid) to authenticated;

-- A customer's help call at the table behind p_code. Only the server calls this (service role), from callHelp.
-- Works while ordering is paused; not for a disabled table or a suspended restaurant.
create function public.call_help(p_code text, p_type text)
returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_type public.help_call_type;
  v_table_id uuid;
  v_restaurant_id uuid;
  v_label text;
  v_session_id uuid;
  v_call public.help_calls%rowtype;
  v_duplicate boolean := false;
  v_recent int;
  v_last timestamptz;
begin
  if p_type is null or p_type not in ('waiter', 'bill', 'water') then
    raise exception 'invalid_type' using errcode = '22023';
  end if;
  v_type := p_type::public.help_call_type;

  -- Lock the table, as place_order does.
  select t.id, t.restaurant_id, t.label into v_table_id, v_restaurant_id, v_label
  from public.tables t
  join public.restaurants r on r.id = t.restaurant_id
  where t.qr_code = p_code and t.active and r.status = 'active'
  for update of t;
  if v_table_id is null then
    raise exception 'table_inactive' using errcode = 'P0001';
  end if;

  v_session_id := public.join_or_open_tab(v_table_id, v_restaurant_id);

  -- A repeated tap while the same kind of call is still open or claimed returns that call.
  select c.* into v_call from public.help_calls c
  where c.session_id = v_session_id and c.type = v_type and c.status in ('open', 'claimed');
  if found then
    v_duplicate := true;
  else
    -- Cooldown per tab: 20 seconds between calls, 6 calls per 10 minutes.
    select count(*), max(c.created_at) into v_recent, v_last
    from public.help_calls c
    where c.session_id = v_session_id and c.created_at > now() - interval '10 minutes';
    if v_last is not null and v_last > now() - interval '20 seconds' then
      raise exception 'help_too_soon' using errcode = 'P0001';
    end if;
    if v_recent >= 6 then
      raise exception 'help_rate_limited' using errcode = 'P0001';
    end if;
    insert into public.help_calls (restaurant_id, session_id, table_id, type)
    values (v_restaurant_id, v_session_id, v_table_id, v_type)
    returning * into v_call;
  end if;

  return jsonb_build_object(
    'call', jsonb_build_object(
      'id', v_call.id, 'type', v_call.type, 'status', v_call.status, 'createdAt', v_call.created_at,
      'claimedAt', v_call.claimed_at, 'doneAt', v_call.done_at
    ),
    'duplicate', v_duplicate,
    'restaurantId', v_restaurant_id,
    'tableLabel', v_label
  );
end
$$;
revoke execute on function public.call_help(text, text) from public, anon, authenticated;
grant execute on function public.call_help(text, text) to service_role;

-- Waiter / manager: "I'm on it". The first to tap wins.
create function public.claim_help_call(p_call_id uuid)
returns void
language plpgsql security definer set search_path = '' as $$
declare
  v_restaurant_id uuid;
  v_status public.help_call_status;
  v_staff_id uuid;
begin
  select c.restaurant_id, c.status into v_restaurant_id, v_status
  from public.help_calls c where c.id = p_call_id for update;
  if v_restaurant_id is null then
    raise exception 'call_not_found' using errcode = 'P0002';
  end if;
  v_staff_id := public.acting_staff_id(v_restaurant_id, array['waiter', 'manager']::public.staff_role[]);
  if v_status <> 'open' then
    raise exception 'call_not_open' using errcode = 'P0001';
  end if;
  update public.help_calls set status = 'claimed', claimed_by = v_staff_id, claimed_at = now() where id = p_call_id;
end
$$;

-- "Done": the waiter who claimed the call, or a manager (who may also finish a call nobody claimed).
create function public.complete_help_call(p_call_id uuid)
returns void
language plpgsql security definer set search_path = '' as $$
declare
  v_restaurant_id uuid;
  v_status public.help_call_status;
  v_claimed_by uuid;
  v_staff_id uuid;
  v_is_manager boolean;
begin
  select c.restaurant_id, c.status, c.claimed_by into v_restaurant_id, v_status, v_claimed_by
  from public.help_calls c where c.id = p_call_id for update;
  if v_restaurant_id is null then
    raise exception 'call_not_found' using errcode = 'P0002';
  end if;
  v_staff_id := public.acting_staff_id(v_restaurant_id, array['waiter', 'manager']::public.staff_role[]);
  select s.role = 'manager' into v_is_manager from public.staff s where s.id = v_staff_id;
  if v_status = 'claimed' then
    if v_claimed_by is distinct from v_staff_id and not v_is_manager then
      raise exception 'call_not_yours' using errcode = 'P0001';
    end if;
  elsif v_status = 'open' then
    if not v_is_manager then
      raise exception 'call_not_claimed' using errcode = 'P0001';
    end if;
  else
    raise exception 'call_finished' using errcode = 'P0001';
  end if;
  update public.help_calls set status = 'done', done_at = now() where id = p_call_id;
end
$$;

-- Any active staff member: their own on-shift switch (managers can still change anyone's from the table).
create function public.set_my_on_shift(p_on_shift boolean)
returns void
language plpgsql security definer set search_path = '' as $$
declare
  v_restaurant_id uuid;
  v_staff_id uuid;
begin
  if p_on_shift is null then
    raise exception 'invalid_on_shift' using errcode = '22023';
  end if;
  select s.restaurant_id into v_restaurant_id from public.staff s where s.user_id = auth.uid();
  if v_restaurant_id is null then
    raise exception 'not_allowed' using errcode = '42501';
  end if;
  v_staff_id := public.acting_staff_id(v_restaurant_id, array['manager', 'kitchen', 'waiter']::public.staff_role[]);
  update public.staff set on_shift = p_on_shift where id = v_staff_id;
end
$$;

revoke execute on function
  public.claim_help_call(uuid),
  public.complete_help_call(uuid),
  public.set_my_on_shift(boolean)
from public, anon;
grant execute on function
  public.claim_help_call(uuid),
  public.complete_help_call(uuid),
  public.set_my_on_shift(boolean)
to authenticated;

-- A customer's view of the table behind p_code: its open tab (or null) with orders and help calls, and the
-- server clock. Null for an unknown or disabled code or a suspended restaurant. Calls: open and claimed ones,
-- plus calls done in the last 2 minutes (so the page can clear its "on the way" note).
create or replace function public.get_tab_by_qr(p_code text)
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
        ), '[]'::jsonb),
        'calls', coalesce((
          select jsonb_agg(jsonb_build_object(
            'id', c.id, 'type', c.type, 'status', c.status, 'createdAt', c.created_at,
            'claimedAt', c.claimed_at, 'doneAt', c.done_at
          ) order by c.created_at, c.id)
          from public.help_calls c
          where c.session_id = s.id
            and (c.status in ('open', 'claimed') or (c.status = 'done' and c.done_at > now() - interval '2 minutes'))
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

-- Staff: a restaurant's open and claimed calls, oldest first. Security invoker, so RLS decides.
create function public.get_active_help_calls(p_restaurant_id uuid)
returns jsonb
language sql stable security invoker set search_path = '' as $$
  select coalesce(jsonb_agg(jsonb_build_object(
    'id', c.id,
    'tableLabel', t.label,
    'type', c.type,
    'status', c.status,
    'createdAt', c.created_at,
    'claimedAt', c.claimed_at,
    'claimedBy', c.claimed_by,
    'claimedByName', st.name,
    'escalatedAt', c.escalated_at,
    'escalationCount', c.escalation_count
  ) order by c.created_at, c.id), '[]'::jsonb)
  from public.help_calls c
  join public.tables t on t.id = c.table_id
  left join public.staff st on st.id = c.claimed_by
  where c.restaurant_id = p_restaurant_id and c.status in ('open', 'claimed')
$$;
revoke execute on function public.get_active_help_calls(uuid) from public, anon;
grant execute on function public.get_active_help_calls(uuid) to authenticated;
```

- [ ] **Step 5: Apply it and run the database tests**

Run: `npm run db:push`
Expected: `Applying migration 20261129000110_help_call_rpcs.sql...` then `Finished supabase db push.`

Run: `npm run test:db`
Expected: `foundation_rls` 56 ok, `help_calls_rls` 29 ok, `help_calls_rpc` 65 ok, `menu_rls` 45 ok, `ordering_rls` 27 ok, `ordering_rpc` 83 ok, `RESULT: PASS`.

- [ ] **Step 6: Regenerate the database types and type-check**

```bash
npm run db:types
npx prettier --write src/lib/supabase/database.types.ts
npx tsc --noEmit
```

Expected: the new functions appear under `Functions` (`call_help: { Args: { p_code: string; p_type: string }; Returns: Json }`, `close_session_unpaid`, `claim_help_call`, `complete_help_call`, `set_my_on_shift`, `get_active_help_calls`); `tsc` prints nothing.

- [ ] **Step 7: Commit**

```bash
git add supabase/migrations/20261129000110_help_call_rpcs.sql supabase/tests/help_calls_rpc.test.sql supabase/tests/ordering_rpc.test.sql src/lib/supabase/database.types.ts
git commit -m "feat: add help-call RPCs, a shared join-or-open-tab helper and closing without payment" -m "Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
```

---
### Task 3: Push-subscription and overview RPCs, plus the roadmap's missing ordering tests

Adds the own-row subscription RPCs, the one server-side function that decides who gets a push (`push_recipients`), the order context a push needs, and the manager's "today" numbers in Asia/Dhaka. Also lands the ordering pgTAP cases the Plan 3 review listed.

**Files:**
- Create: `supabase/migrations/20261129000120_push_and_overview.sql`
- Create: `supabase/tests/push_rpc.test.sql`
- Create: `supabase/tests/ordering_rpc_extra.test.sql`
- Modify: `src/lib/supabase/database.types.ts` (regenerated)

**Interfaces:**
- Consumes: Task 1 tables; Task 2 `get_active_help_calls(uuid)`; Plan 3 `place_order`, `accept_order`, `reject_order`, `mark_order_ready`, `mark_order_served`, `close_session`, `get_tab_by_qr`, `acting_staff_id`.
- Produces (all `security definer`, `search_path = ''`, unless noted):
  - `public.save_push_subscription(p_endpoint text, p_p256dh text, p_auth text) returns void` — any active staff, authenticated only; upserts on `endpoint` and moves an existing endpoint to the caller (shared phone); raises `invalid_subscription` (22023), `not_allowed` (42501).
  - `public.delete_push_subscription(p_endpoint text) returns void` — deletes only the caller's own row with that endpoint; raises `not_allowed`.
  - `public.push_recipients(p_restaurant_id uuid, p_audience text) returns jsonb` — service role only; `[{ "id", "endpoint", "p256dh", "auth" }]`; audience `floor` (active waiters on shift, or every active manager when none is on shift) or `waiters` (active waiters on shift); `[]` for a suspended restaurant; raises `invalid_audience` (22023).
  - `public.order_push_context(p_order_id uuid) returns jsonb` — service role only; `{ "orderId", "restaurantId", "roundNo", "status", "tableLabel" }` or null.
  - `public.get_today_overview(p_restaurant_id uuid) returns jsonb` — security **invoker**, authenticated only; `{ "dayStart", "ordersToday", "revenueToday", "paidTabsToday", "unpaidTabsToday", "openTabs", "calls": <get_active_help_calls>, "staff": [{ "id", "name", "role", "onShift", "pushDevices", "lastPushAt" }] }` — "today" starts at midnight Asia/Dhaka; staff = active waiters and managers, waiters first.

- [ ] **Step 1: Write the failing pgTAP file for push and the overview**

`supabase/tests/push_rpc.test.sql`:

```sql
begin;
create extension if not exists pgtap with schema extensions;
select plan(37);

-- Fixtures (run as postgres, which bypasses RLS)
insert into auth.users (id, email) values
  ('60000000-0000-0000-0000-0000000000a1', 'pushrpc-maya@example.com'),
  ('60000000-0000-0000-0000-0000000000a2', 'pushrpc-moni@example.com'),
  ('60000000-0000-0000-0000-0000000000a3', 'pushrpc-mo@example.com'),
  ('60000000-0000-0000-0000-0000000000a4', 'pushrpc-wes@example.com'),
  ('60000000-0000-0000-0000-0000000000a5', 'pushrpc-wen@example.com'),
  ('60000000-0000-0000-0000-0000000000a6', 'pushrpc-wil@example.com'),
  ('60000000-0000-0000-0000-0000000000a7', 'pushrpc-kit@example.com'),
  ('60000000-0000-0000-0000-0000000000b1', 'pushrpc-ben@example.com');

insert into public.restaurants (id, name, slug) values
  ('6a6a6a6a-0000-0000-0000-000000000001', 'Push Alpha', 'pushrpc-alpha-test'),
  ('6b6b6b6b-0000-0000-0000-000000000002', 'Push Beta', 'pushrpc-beta-test');

insert into public.staff (id, restaurant_id, user_id, name, role, phone, is_owner, active, on_shift) values
  ('6c000000-0000-0000-0000-0000000000a1', '6a6a6a6a-0000-0000-0000-000000000001', '60000000-0000-0000-0000-0000000000a1', 'Push Maya', 'manager', null, true, true, false),
  ('6c000000-0000-0000-0000-0000000000a2', '6a6a6a6a-0000-0000-0000-000000000001', '60000000-0000-0000-0000-0000000000a2', 'Push Moni', 'manager', '+8801799960002', false, true, false),
  ('6c000000-0000-0000-0000-0000000000a3', '6a6a6a6a-0000-0000-0000-000000000001', '60000000-0000-0000-0000-0000000000a3', 'Push Mo', 'manager', '+8801799960003', false, false, false),
  ('6c000000-0000-0000-0000-0000000000a4', '6a6a6a6a-0000-0000-0000-000000000001', '60000000-0000-0000-0000-0000000000a4', 'Push Wes', 'waiter', '+8801799960004', false, true, true),
  ('6c000000-0000-0000-0000-0000000000a5', '6a6a6a6a-0000-0000-0000-000000000001', '60000000-0000-0000-0000-0000000000a5', 'Push Wen', 'waiter', '+8801799960005', false, true, false),
  ('6c000000-0000-0000-0000-0000000000a6', '6a6a6a6a-0000-0000-0000-000000000001', '60000000-0000-0000-0000-0000000000a6', 'Push Wil', 'waiter', '+8801799960006', false, false, true),
  ('6c000000-0000-0000-0000-0000000000a7', '6a6a6a6a-0000-0000-0000-000000000001', '60000000-0000-0000-0000-0000000000a7', 'Push Kit', 'kitchen', '+8801799960007', false, true, true),
  ('6c000000-0000-0000-0000-0000000000b1', '6b6b6b6b-0000-0000-0000-000000000002', '60000000-0000-0000-0000-0000000000b1', 'Push Ben', 'manager', null, true, true, false);

insert into public.tables (id, restaurant_id, label, qr_code) values
  ('6d000000-0000-0000-0000-000000000001', '6a6a6a6a-0000-0000-0000-000000000001', 'A1', 'aaaaaaaaaaaaaaaaaaaaaaaaaaaa7001'),
  ('6d000000-0000-0000-0000-000000000002', '6a6a6a6a-0000-0000-0000-000000000001', 'A2', 'aaaaaaaaaaaaaaaaaaaaaaaaaaaa7002'),
  ('6d000000-0000-0000-0000-000000000003', '6a6a6a6a-0000-0000-0000-000000000001', 'A3', 'aaaaaaaaaaaaaaaaaaaaaaaaaaaa7003'),
  ('6d000000-0000-0000-0000-000000000004', '6a6a6a6a-0000-0000-0000-000000000001', 'A4', 'aaaaaaaaaaaaaaaaaaaaaaaaaaaa7004');

-- Who may call what
select ok(
  has_function_privilege('authenticated', 'public.save_push_subscription(text, text, text)', 'execute')
    and has_function_privilege('authenticated', 'public.delete_push_subscription(text)', 'execute')
    and not has_function_privilege('anon', 'public.save_push_subscription(text, text, text)', 'execute')
    and not has_function_privilege('anon', 'public.delete_push_subscription(text)', 'execute'),
  'staff save and delete their own subscriptions');
select ok(
  has_function_privilege('service_role', 'public.push_recipients(uuid, text)', 'execute')
    and has_function_privilege('service_role', 'public.order_push_context(uuid)', 'execute')
    and not has_function_privilege('authenticated', 'public.push_recipients(uuid, text)', 'execute')
    and not has_function_privilege('authenticated', 'public.order_push_context(uuid)', 'execute')
    and not has_function_privilege('anon', 'public.push_recipients(uuid, text)', 'execute')
    and not has_function_privilege('anon', 'public.order_push_context(uuid)', 'execute'),
  'only the server reads push endpoints and order context');
select ok(
  has_function_privilege('authenticated', 'public.get_today_overview(uuid)', 'execute')
    and not has_function_privilege('anon', 'public.get_today_overview(uuid)', 'execute'),
  'the overview is for signed-in staff');

-- Saving subscriptions
set local role authenticated;
set local request.jwt.claims to '{"sub":"60000000-0000-0000-0000-0000000000a4","role":"authenticated"}';
select lives_ok(
  $$ select public.save_push_subscription('https://push.example.com/pushrpc-wes', 'p-wes', 'a-wes') $$,
  'a waiter saves this phone''s subscription');
reset role;
select is(
  (select staff_id || ':' || restaurant_id from public.push_subscriptions where endpoint = 'https://push.example.com/pushrpc-wes'),
  '6c000000-0000-0000-0000-0000000000a4:6a6a6a6a-0000-0000-0000-000000000001', 'it belongs to him and his restaurant');
set local role authenticated;
select throws_ok(
  $$ select public.save_push_subscription('http://push.example.com/plain', 'p', 'a') $$,
  '22023', 'invalid_subscription',
  'a subscription needs an https endpoint');
select throws_ok(
  $$ select public.save_push_subscription('https://push.example.com/pushrpc-nokeys', '', 'a') $$,
  '22023', 'invalid_subscription',
  'and its keys');
set local request.jwt.claims to '{"sub":"60000000-0000-0000-0000-0000000000a5","role":"authenticated"}';
select lives_ok(
  $$ select public.save_push_subscription('https://push.example.com/pushrpc-wen', 'p-wen', 'a-wen') $$,
  'another waiter saves his');
select lives_ok(
  $$ select public.save_push_subscription('https://push.example.com/pushrpc-shared', 'p-1', 'a-1') $$,
  'and one on a shared phone');
set local request.jwt.claims to '{"sub":"60000000-0000-0000-0000-0000000000a1","role":"authenticated"}';
select lives_ok(
  $$ select public.save_push_subscription('https://push.example.com/pushrpc-shared', 'p-2', 'a-2') $$,
  'signing in on the shared phone and enabling push moves its subscription');
reset role;
select is(
  (select staff_id || ':' || p256dh from public.push_subscriptions where endpoint = 'https://push.example.com/pushrpc-shared'),
  '6c000000-0000-0000-0000-0000000000a1:p-2', 'to the person now using it, with the new keys');
set local role authenticated;
set local request.jwt.claims to '{"sub":"60000000-0000-0000-0000-0000000000a4","role":"authenticated"}';
select lives_ok(
  $$ select public.delete_push_subscription('https://push.example.com/pushrpc-wen') $$,
  'deleting someone else''s subscription is not an error');
reset role;
select is(
  (select count(*)::int from public.push_subscriptions where endpoint = 'https://push.example.com/pushrpc-wen'),
  1, 'but deletes nothing');
set local role authenticated;
set local request.jwt.claims to '{"sub":"60000000-0000-0000-0000-0000000000a1","role":"authenticated"}';
select lives_ok(
  $$ select public.delete_push_subscription('https://push.example.com/pushrpc-shared') $$,
  'staff turn push off for their own phone');
reset role;
select is(
  (select count(*)::int from public.push_subscriptions where endpoint = 'https://push.example.com/pushrpc-shared'),
  0, 'and the subscription is gone');
set local role authenticated;
set local request.jwt.claims to '{"sub":"60000000-0000-0000-0000-0000000000a6","role":"authenticated"}';
select throws_ok(
  $$ select public.save_push_subscription('https://push.example.com/pushrpc-wil', 'p', 'a') $$,
  '42501', 'not_allowed',
  'a deactivated account cannot subscribe');
reset role;
set local request.jwt.claims to '{"role":"anon"}';
set local role anon;
select throws_ok(
  $$ select public.save_push_subscription('https://push.example.com/pushrpc-anon', 'p', 'a') $$,
  '42501', null,
  'anon cannot subscribe');
reset role;

insert into public.push_subscriptions (restaurant_id, staff_id, endpoint, p256dh, auth) values
  ('6a6a6a6a-0000-0000-0000-000000000001', '6c000000-0000-0000-0000-0000000000a1', 'https://push.example.com/pushrpc-maya', 'p-maya', 'a-maya'),
  ('6a6a6a6a-0000-0000-0000-000000000001', '6c000000-0000-0000-0000-0000000000a2', 'https://push.example.com/pushrpc-moni', 'p-moni', 'a-moni'),
  ('6a6a6a6a-0000-0000-0000-000000000001', '6c000000-0000-0000-0000-0000000000a3', 'https://push.example.com/pushrpc-mo', 'p-mo', 'a-mo'),
  ('6a6a6a6a-0000-0000-0000-000000000001', '6c000000-0000-0000-0000-0000000000a6', 'https://push.example.com/pushrpc-wil', 'p-wil', 'a-wil'),
  ('6a6a6a6a-0000-0000-0000-000000000001', '6c000000-0000-0000-0000-0000000000a7', 'https://push.example.com/pushrpc-kit', 'p-kit', 'a-kit'),
  ('6b6b6b6b-0000-0000-0000-000000000002', '6c000000-0000-0000-0000-0000000000b1', 'https://push.example.com/pushrpc-ben', 'p-ben', 'a-ben');

-- Who gets a push (service role, as src/lib/push/notify.ts asks)
set local request.jwt.claims to '{"role":"service_role"}';
set local role service_role;
select is(
  (select string_agg(e ->> 'endpoint', ',' order by e ->> 'endpoint')
   from jsonb_array_elements(public.push_recipients('6a6a6a6a-0000-0000-0000-000000000001', 'floor')) e),
  'https://push.example.com/pushrpc-wes', 'help calls go to the active waiters on shift');
select is(
  (select string_agg(e ->> 'endpoint', ',' order by e ->> 'endpoint')
   from jsonb_array_elements(public.push_recipients('6a6a6a6a-0000-0000-0000-000000000001', 'waiters')) e),
  'https://push.example.com/pushrpc-wes', 'and so do ready orders');
select is(
  public.push_recipients('6a6a6a6a-0000-0000-0000-000000000001', 'floor') #>> '{0,p256dh}'
    || ':' || (public.push_recipients('6a6a6a6a-0000-0000-0000-000000000001', 'floor') #>> '{0,auth}'),
  'p-wes:a-wes', 'with the keys the server encrypts for');
reset role;
update public.staff set on_shift = false where id = '6c000000-0000-0000-0000-0000000000a4';
set local role service_role;
select is(
  (select string_agg(e ->> 'endpoint', ',' order by e ->> 'endpoint')
   from jsonb_array_elements(public.push_recipients('6a6a6a6a-0000-0000-0000-000000000001', 'floor')) e),
  'https://push.example.com/pushrpc-maya,https://push.example.com/pushrpc-moni',
  'with no waiter on shift, help calls go to the active managers');
select is(
  public.push_recipients('6a6a6a6a-0000-0000-0000-000000000001', 'waiters'),
  '[]'::jsonb, 'ready orders go to waiters on shift only');
select is(
  (select string_agg(e ->> 'endpoint', ',')
   from jsonb_array_elements(public.push_recipients('6b6b6b6b-0000-0000-0000-000000000002', 'floor')) e),
  'https://push.example.com/pushrpc-ben', 'each restaurant hears only about its own calls');
reset role;
update public.restaurants set status = 'suspended' where id = '6a6a6a6a-0000-0000-0000-000000000001';
set local role service_role;
select is(
  public.push_recipients('6a6a6a6a-0000-0000-0000-000000000001', 'floor'),
  '[]'::jsonb, 'a suspended restaurant gets no pushes');
reset role;
update public.restaurants set status = 'active' where id = '6a6a6a6a-0000-0000-0000-000000000001';
set local role service_role;
select throws_ok(
  $$ select public.push_recipients('6a6a6a6a-0000-0000-0000-000000000001', 'everyone') $$,
  '22023', 'invalid_audience',
  'only the two audiences exist');
reset role;

-- Today: A1 open with a ready order and two calls; A2 paid today; A3 paid yesterday (Dhaka); A4 closed unpaid today
do $$
begin
  perform set_config('test.day', (date_trunc('day', now() at time zone 'Asia/Dhaka') at time zone 'Asia/Dhaka')::text, true);
end
$$;
insert into public.table_sessions (id, restaurant_id, table_id, status, opened_at, closed_at, paid) values
  ('6e000000-0000-0000-0000-000000000001', '6a6a6a6a-0000-0000-0000-000000000001', '6d000000-0000-0000-0000-000000000001', 'open', now(), null, false),
  ('6e000000-0000-0000-0000-000000000002', '6a6a6a6a-0000-0000-0000-000000000001', '6d000000-0000-0000-0000-000000000002', 'closed', now(), now(), true),
  ('6e000000-0000-0000-0000-000000000003', '6a6a6a6a-0000-0000-0000-000000000001', '6d000000-0000-0000-0000-000000000003', 'closed',
   current_setting('test.day')::timestamptz - interval '3 hours', current_setting('test.day')::timestamptz - interval '1 minute', true),
  ('6e000000-0000-0000-0000-000000000004', '6a6a6a6a-0000-0000-0000-000000000001', '6d000000-0000-0000-0000-000000000004', 'closed', now(), now(), false);
insert into public.orders (id, restaurant_id, session_id, round_no, request_id, status, total, placed_at,
                           accepted_at, eta_minutes, ready_at, served_at, rejected_at, reject_reason) values
  ('6e100000-0000-0000-0000-000000000001', '6a6a6a6a-0000-0000-0000-000000000001', '6e000000-0000-0000-0000-000000000001', 1,
   '6e900000-0000-0000-0000-000000000001', 'ready', 25000, now(), now(), 10, now(), null, null, null),
  ('6e100000-0000-0000-0000-000000000002', '6a6a6a6a-0000-0000-0000-000000000001', '6e000000-0000-0000-0000-000000000002', 1,
   '6e900000-0000-0000-0000-000000000002', 'served', 12000, now(), now(), 10, now(), now(), null, null),
  ('6e100000-0000-0000-0000-000000000003', '6a6a6a6a-0000-0000-0000-000000000001', '6e000000-0000-0000-0000-000000000002', 2,
   '6e900000-0000-0000-0000-000000000003', 'rejected', 5000, now(), null, null, null, null, now(), 'Out of stock'),
  ('6e100000-0000-0000-0000-000000000004', '6a6a6a6a-0000-0000-0000-000000000001', '6e000000-0000-0000-0000-000000000003', 1,
   '6e900000-0000-0000-0000-000000000004', 'served', 30000, current_setting('test.day')::timestamptz - interval '2 hours',
   current_setting('test.day')::timestamptz - interval '2 hours', 10, current_setting('test.day')::timestamptz - interval '2 hours',
   current_setting('test.day')::timestamptz - interval '2 hours', null, null),
  ('6e100000-0000-0000-0000-000000000005', '6a6a6a6a-0000-0000-0000-000000000001', '6e000000-0000-0000-0000-000000000004', 1,
   '6e900000-0000-0000-0000-000000000005', 'rejected', 8000, now(), null, null, null, null, now(), 'Prank');
insert into public.help_calls (restaurant_id, session_id, table_id, type, status, created_at, claimed_by, claimed_at,
                               escalated_at, escalation_count) values
  ('6a6a6a6a-0000-0000-0000-000000000001', '6e000000-0000-0000-0000-000000000001', '6d000000-0000-0000-0000-000000000001',
   'waiter', 'open', now() - interval '3 minutes', null, null, now(), 1),
  ('6a6a6a6a-0000-0000-0000-000000000001', '6e000000-0000-0000-0000-000000000001', '6d000000-0000-0000-0000-000000000001',
   'bill', 'claimed', now() - interval '1 minute', '6c000000-0000-0000-0000-0000000000a4', now(), null, 0);
update public.staff set on_shift = true where id = '6c000000-0000-0000-0000-0000000000a4';

-- What the server needs to push "order ready"
set local role service_role;
select is(
  (select c ->> 'tableLabel' || ':' || (c ->> 'roundNo') || ':' || (c ->> 'status')
   from (select public.order_push_context('6e100000-0000-0000-0000-000000000001') as c) x),
  'A1:1:ready', 'an order''s table, round and status');
select ok(
  public.order_push_context('00000000-0000-0000-0000-000000000000') is null,
  'nothing for an unknown order');
reset role;
set local role authenticated;
set local request.jwt.claims to '{"sub":"60000000-0000-0000-0000-0000000000a4","role":"authenticated"}';
select throws_ok(
  $$ select public.push_recipients('6a6a6a6a-0000-0000-0000-000000000001', 'floor') $$,
  '42501', null,
  'staff cannot read the team''s endpoints through the server function');

-- Maya, manager at Alpha
set local request.jwt.claims to '{"sub":"60000000-0000-0000-0000-0000000000a1","role":"authenticated"}';
do $$
begin
  perform set_config('test.ov', public.get_today_overview('6a6a6a6a-0000-0000-0000-000000000001')::text, true);
end
$$;
select is(current_setting('test.ov')::jsonb ->> 'ordersToday', '2', 'orders today leave out rejected ones and yesterday''s');
select is(current_setting('test.ov')::jsonb ->> 'revenueToday', '12000', 'revenue is the paid tabs closed today, without rejected rounds');
select is(
  (current_setting('test.ov')::jsonb ->> 'paidTabsToday') || ':' || (current_setting('test.ov')::jsonb ->> 'unpaidTabsToday')
    || ':' || (current_setting('test.ov')::jsonb ->> 'openTabs'),
  '1:1:1', 'one paid table, one closed without payment, one still open');
select is(jsonb_array_length(current_setting('test.ov')::jsonb -> 'calls'), 2, 'open and claimed calls are listed');
select is(
  (select count(*)::int from jsonb_array_elements(current_setting('test.ov')::jsonb -> 'calls') c
   where (c ->> 'escalationCount')::int > 0),
  1, 'with the escalated one flagged');
select is(
  (select string_agg((s ->> 'name') || ':' || (s ->> 'onShift') || ':' || (s ->> 'pushDevices'), ',' order by s ->> 'name')
   from jsonb_array_elements(current_setting('test.ov')::jsonb -> 'staff') s),
  'Push Maya:false:1,Push Moni:false:1,Push Wen:false:1,Push Wes:true:1',
  'active waiters and managers with their shift and push devices');
select ok(
  (current_setting('test.ov')::jsonb ->> 'dayStart')::timestamptz
    = date_trunc('day', now() at time zone 'Asia/Dhaka') at time zone 'Asia/Dhaka',
  'today starts at midnight in Bangladesh');

-- Ben, manager at Beta
set local request.jwt.claims to '{"sub":"60000000-0000-0000-0000-0000000000b1","role":"authenticated"}';
select is(
  (select (o ->> 'revenueToday') || ':' || jsonb_array_length(o -> 'staff') || ':' || jsonb_array_length(o -> 'calls')
   from (select public.get_today_overview('6a6a6a6a-0000-0000-0000-000000000001') as o) x),
  '0:0:0', 'another restaurant''s manager sees none of it');
reset role;
set local request.jwt.claims to '{"role":"anon"}';
set local role anon;
select throws_ok(
  $$ select public.get_today_overview('6a6a6a6a-0000-0000-0000-000000000001') $$,
  '42501', null,
  'anon cannot read the overview');
reset role;

select * from finish();
rollback;
```

- [ ] **Step 2: Write the failing pgTAP file for the roadmap's ordering cases**

`supabase/tests/ordering_rpc_extra.test.sql`:

```sql
begin;
create extension if not exists pgtap with schema extensions;
select plan(21);

-- Fixtures (run as postgres, which bypasses RLS)
insert into auth.users (id, email) values
  ('70000000-0000-0000-0000-0000000000a1', 'ordextra-mia@example.com'),
  ('70000000-0000-0000-0000-0000000000a2', 'ordextra-kit@example.com'),
  ('70000000-0000-0000-0000-0000000000a3', 'ordextra-kip@example.com'),
  ('70000000-0000-0000-0000-0000000000a4', 'ordextra-wes@example.com'),
  ('70000000-0000-0000-0000-0000000000b1', 'ordextra-bea@example.com');

insert into public.restaurants (id, name, slug) values
  ('7a7a7a7a-0000-0000-0000-000000000001', 'Extra Alpha', 'ordextra-alpha-test'),
  ('7b7b7b7b-0000-0000-0000-000000000002', 'Extra Beta', 'ordextra-beta-test');

insert into public.staff (id, restaurant_id, user_id, name, role, phone, is_owner, active) values
  ('7c000000-0000-0000-0000-0000000000a1', '7a7a7a7a-0000-0000-0000-000000000001', '70000000-0000-0000-0000-0000000000a1', 'Extra Mia', 'manager', null, true, true),
  ('7c000000-0000-0000-0000-0000000000a2', '7a7a7a7a-0000-0000-0000-000000000001', '70000000-0000-0000-0000-0000000000a2', 'Extra Kit', 'kitchen', '+8801799970002', false, true),
  ('7c000000-0000-0000-0000-0000000000a3', '7a7a7a7a-0000-0000-0000-000000000001', '70000000-0000-0000-0000-0000000000a3', 'Extra Kip', 'kitchen', '+8801799970003', false, false),
  ('7c000000-0000-0000-0000-0000000000a4', '7a7a7a7a-0000-0000-0000-000000000001', '70000000-0000-0000-0000-0000000000a4', 'Extra Wes', 'waiter', '+8801799970004', false, true),
  ('7c000000-0000-0000-0000-0000000000b1', '7b7b7b7b-0000-0000-0000-000000000002', '70000000-0000-0000-0000-0000000000b1', 'Extra Bea', 'kitchen', '+8801799970011', false, true);

insert into public.tables (id, restaurant_id, label, qr_code) values
  ('7d000000-0000-0000-0000-000000000001', '7a7a7a7a-0000-0000-0000-000000000001', 'A1', 'aaaaaaaaaaaaaaaaaaaaaaaaaaaa8001'),
  ('7d000000-0000-0000-0000-000000000002', '7a7a7a7a-0000-0000-0000-000000000001', 'A2', 'aaaaaaaaaaaaaaaaaaaaaaaaaaaa8002'),
  ('7d000000-0000-0000-0000-000000000003', '7a7a7a7a-0000-0000-0000-000000000001', 'A3', 'aaaaaaaaaaaaaaaaaaaaaaaaaaaa8003');

insert into public.menu_categories (id, restaurant_id, name_en) values
  ('7f000000-0000-0000-0000-000000000001', '7a7a7a7a-0000-0000-0000-000000000001', 'Drinks');
insert into public.menu_items (id, restaurant_id, category_id, name_en, price) values
  ('7e000000-0000-0000-0000-000000000001', '7a7a7a7a-0000-0000-0000-000000000001', '7f000000-0000-0000-0000-000000000001', 'Mango Lassi', 12000);

-- Order size (service role, as placeOrder calls it)
set local request.jwt.claims to '{"role":"service_role"}';
set local role service_role;
select throws_ok(
  $$ select public.place_order('aaaaaaaaaaaaaaaaaaaaaaaaaaaa8001', '7a000000-0000-0000-0000-000000000009',
     (select jsonb_agg(jsonb_build_object('itemId', '7e000000-0000-0000-0000-000000000001', 'nameEn', 'Mango Lassi',
        'nameBn', '', 'unitPrice', 12000, 'qty', 1, 'note', '', 'options', '[]'::jsonb))
      from generate_series(1, 51))) $$,
  '22023', 'invalid_lines',
  'an order of 51 lines is refused');
select is(
  public.place_order('aaaaaaaaaaaaaaaaaaaaaaaaaaaa8001', '7a000000-0000-0000-0000-000000000001',
    (select jsonb_agg(jsonb_build_object('itemId', '7e000000-0000-0000-0000-000000000001', 'nameEn', 'Mango Lassi',
       'nameBn', '', 'unitPrice', 12000, 'qty', 1, 'note', '', 'options', '[]'::jsonb))
     from generate_series(1, 50))) ->> 'status',
  'placed', 'an order of 50 lines is placed');
reset role;
select is(
  (select count(*)::int from public.order_items i join public.orders o on o.id = i.order_id
   where o.request_id = '7a000000-0000-0000-0000-000000000001'),
  50, 'with all 50 lines');
update public.orders set placed_at = now() - interval '1 minute' where request_id = '7a000000-0000-0000-0000-000000000001';
set local role service_role;
do $$
begin
  perform public.place_order('aaaaaaaaaaaaaaaaaaaaaaaaaaaa8001', '7a000000-0000-0000-0000-000000000002',
    '[{"itemId":"7e000000-0000-0000-0000-000000000001","nameEn":"Mango Lassi","nameBn":"","unitPrice":12000,"qty":1,"note":"","options":[]}]');
end
$$;
reset role;
do $$
begin
  perform set_config('test.round1', (select id::text from public.orders where request_id = '7a000000-0000-0000-0000-000000000001'), true);
  perform set_config('test.round2', (select id::text from public.orders where request_id = '7a000000-0000-0000-0000-000000000002'), true);
end
$$;

-- Kit, kitchen at Alpha
set local role authenticated;
set local request.jwt.claims to '{"sub":"70000000-0000-0000-0000-0000000000a2","role":"authenticated"}';
select throws_ok(
  $$ select public.accept_order(current_setting('test.round1')::uuid, 0) $$,
  '22023', 'invalid_eta',
  'an ETA of 0 minutes is refused');
select throws_ok(
  $$ select public.reject_order(current_setting('test.round2')::uuid, repeat('x', 141)) $$,
  '22023', 'invalid_reason',
  'a reason over 140 characters is refused');
select lives_ok(
  $$ select public.reject_order(current_setting('test.round2')::uuid, repeat('x', 140)) $$,
  'a reason of exactly 140 characters is kept');

-- Bea, kitchen at Beta, and Kip, a deactivated cook at Alpha
set local request.jwt.claims to '{"sub":"70000000-0000-0000-0000-0000000000b1","role":"authenticated"}';
select throws_ok(
  $$ select public.reject_order(current_setting('test.round1')::uuid, 'Not ours') $$,
  '42501', 'not_allowed',
  'another restaurant''s kitchen cannot reject this order');
set local request.jwt.claims to '{"sub":"70000000-0000-0000-0000-0000000000a2","role":"authenticated"}';
select lives_ok(
  $$ select public.accept_order(current_setting('test.round1')::uuid, 10) $$,
  'the kitchen accepts it');
set local request.jwt.claims to '{"sub":"70000000-0000-0000-0000-0000000000b1","role":"authenticated"}';
select throws_ok(
  $$ select public.mark_order_ready(current_setting('test.round1')::uuid) $$,
  '42501', 'not_allowed',
  'another restaurant''s kitchen cannot mark it ready');
set local request.jwt.claims to '{"sub":"70000000-0000-0000-0000-0000000000a3","role":"authenticated"}';
select throws_ok(
  $$ select public.mark_order_ready(current_setting('test.round1')::uuid) $$,
  '42501', 'not_allowed',
  'a deactivated cook cannot mark orders ready');
select throws_ok(
  $$ select public.reject_order(current_setting('test.round1')::uuid, 'Closing') $$,
  '42501', 'not_allowed',
  'nor reject them');
set local request.jwt.claims to '{"sub":"70000000-0000-0000-0000-0000000000a2","role":"authenticated"}';
select lives_ok(
  $$ select public.mark_order_ready(current_setting('test.round1')::uuid) $$,
  'the kitchen marks it ready');
set local request.jwt.claims to '{"sub":"70000000-0000-0000-0000-0000000000b1","role":"authenticated"}';
select throws_ok(
  $$ select public.mark_order_served(current_setting('test.round1')::uuid) $$,
  '42501', 'not_allowed',
  'another restaurant cannot serve it');
set local request.jwt.claims to '{"sub":"70000000-0000-0000-0000-0000000000a3","role":"authenticated"}';
select throws_ok(
  $$ select public.mark_order_served(current_setting('test.round1')::uuid) $$,
  '42501', 'not_allowed',
  'nor can a deactivated cook');
set local request.jwt.claims to '{"sub":"70000000-0000-0000-0000-0000000000a4","role":"authenticated"}';
select lives_ok(
  $$ select public.mark_order_served(current_setting('test.round1')::uuid) $$,
  'a waiter serves it');
select lives_ok(
  $$ select public.close_session((select session_id from public.orders where id = current_setting('test.round1')::uuid)) $$,
  'and marks the table paid');
reset role;

-- A closed tab is gone for the customer
set local request.jwt.claims to '{"role":"anon"}';
set local role anon;
select is(
  public.get_tab_by_qr('aaaaaaaaaaaaaaaaaaaaaaaaaaaa8001') -> 'tab',
  'null'::jsonb, 'a closed tab is no longer shown to customers');
reset role;

-- Inactive table, suspended restaurant
update public.tables set active = false where id = '7d000000-0000-0000-0000-000000000003';
set local request.jwt.claims to '{"role":"service_role"}';
set local role service_role;
select throws_ok(
  $$ select public.place_order('aaaaaaaaaaaaaaaaaaaaaaaaaaaa8003', '7a000000-0000-0000-0000-000000000003',
     '[{"itemId":"7e000000-0000-0000-0000-000000000001","nameEn":"Mango Lassi","nameBn":"","unitPrice":12000,"qty":1,"note":"","options":[]}]') $$,
  'P0001', 'table_inactive',
  'a disabled table takes no orders');
reset role;
set local request.jwt.claims to '{"role":"anon"}';
set local role anon;
select ok(public.get_tab_by_qr('aaaaaaaaaaaaaaaaaaaaaaaaaaaa8003') is null, 'and shows no tab');
reset role;
update public.restaurants set status = 'suspended' where id = '7a7a7a7a-0000-0000-0000-000000000001';
set local request.jwt.claims to '{"role":"service_role"}';
set local role service_role;
select throws_ok(
  $$ select public.place_order('aaaaaaaaaaaaaaaaaaaaaaaaaaaa8002', '7a000000-0000-0000-0000-000000000004',
     '[{"itemId":"7e000000-0000-0000-0000-000000000001","nameEn":"Mango Lassi","nameBn":"","unitPrice":12000,"qty":1,"note":"","options":[]}]') $$,
  'P0001', 'table_inactive',
  'a suspended restaurant takes no orders');
reset role;
set local request.jwt.claims to '{"role":"anon"}';
set local role anon;
select ok(public.get_tab_by_qr('aaaaaaaaaaaaaaaaaaaaaaaaaaaa8002') is null, 'and shows no tab');
reset role;

select * from finish();
rollback;
```

- [ ] **Step 3: Run the database tests to verify they fail**

Run: `npm run test:db`
Expected: `push_rpc.test.sql` reports `ERROR … function public.save_push_subscription(…) does not exist` (or the first privilege assertion fails on the missing function); `ordering_rpc_extra.test.sql` passes already (21 ok — it only exercises Plan 3 RPCs, which is the point: these were missing tests, not missing behaviour); `RESULT: FAIL`.

- [ ] **Step 4: Write the migration**

`supabase/migrations/20261129000120_push_and_overview.sql`:

```sql
-- Servdeck Plan 4: Web Push subscriptions, who gets which push, and the manager's "today" overview.

-- Any active staff member: store this browser's push subscription for themselves. A known endpoint moves to
-- the caller (another account signed in on a shared phone and enabled push).
create function public.save_push_subscription(p_endpoint text, p_p256dh text, p_auth text)
returns void
language plpgsql security definer set search_path = '' as $$
declare
  v_restaurant_id uuid;
  v_staff_id uuid;
begin
  if p_endpoint is null or p_endpoint !~ '^https://' or char_length(p_endpoint) > 1000
     or coalesce(char_length(p_p256dh), 0) not between 1 and 200
     or coalesce(char_length(p_auth), 0) not between 1 and 100 then
    raise exception 'invalid_subscription' using errcode = '22023';
  end if;
  select s.restaurant_id into v_restaurant_id from public.staff s where s.user_id = auth.uid();
  if v_restaurant_id is null then
    raise exception 'not_allowed' using errcode = '42501';
  end if;
  v_staff_id := public.acting_staff_id(v_restaurant_id, array['manager', 'kitchen', 'waiter']::public.staff_role[]);
  insert into public.push_subscriptions (restaurant_id, staff_id, endpoint, p256dh, auth)
  values (v_restaurant_id, v_staff_id, p_endpoint, p_p256dh, p_auth)
  on conflict (endpoint) do update
    set restaurant_id = excluded.restaurant_id,
        staff_id = excluded.staff_id,
        p256dh = excluded.p256dh,
        auth = excluded.auth,
        created_at = now(),
        last_success_at = null;
end
$$;

-- Any active staff member: forget this browser's subscription (their own row only).
create function public.delete_push_subscription(p_endpoint text)
returns void
language plpgsql security definer set search_path = '' as $$
declare
  v_restaurant_id uuid;
  v_staff_id uuid;
begin
  select s.restaurant_id into v_restaurant_id from public.staff s where s.user_id = auth.uid();
  if v_restaurant_id is null then
    raise exception 'not_allowed' using errcode = '42501';
  end if;
  v_staff_id := public.acting_staff_id(v_restaurant_id, array['manager', 'kitchen', 'waiter']::public.staff_role[]);
  delete from public.push_subscriptions where endpoint = p_endpoint and staff_id = v_staff_id;
end
$$;

revoke execute on function
  public.save_push_subscription(text, text, text),
  public.delete_push_subscription(text)
from public, anon;
grant execute on function
  public.save_push_subscription(text, text, text),
  public.delete_push_subscription(text)
to authenticated;

-- Server only: the subscriptions a push goes to.
--   floor   — help calls and escalations: active waiters on shift, or every active manager if none is on shift.
--   waiters — order ready, new table to confirm: active waiters on shift.
-- Kitchen staff, inactive accounts and suspended restaurants never get pushes.
create function public.push_recipients(p_restaurant_id uuid, p_audience text)
returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare
  v_result jsonb;
begin
  if p_audience is null or p_audience not in ('floor', 'waiters') then
    raise exception 'invalid_audience' using errcode = '22023';
  end if;
  with waiters as (
    select s.id from public.staff s
    where s.restaurant_id = p_restaurant_id and s.active and s.role = 'waiter' and s.on_shift
  ), chosen as (
    select w.id from waiters w
    union all
    select s.id from public.staff s
    where p_audience = 'floor' and not exists (select 1 from waiters)
      and s.restaurant_id = p_restaurant_id and s.active and s.role = 'manager'
  )
  select coalesce(jsonb_agg(jsonb_build_object(
    'id', p.id, 'endpoint', p.endpoint, 'p256dh', p.p256dh, 'auth', p.auth
  ) order by p.created_at, p.id), '[]'::jsonb)
  into v_result
  from public.push_subscriptions p
  join chosen c on c.id = p.staff_id
  where p.restaurant_id = p_restaurant_id
    and exists (select 1 from public.restaurants r where r.id = p_restaurant_id and r.status = 'active');
  return v_result;
end
$$;

-- Server only: what an "order ready" / "new table" push says.
create function public.order_push_context(p_order_id uuid)
returns jsonb
language sql stable security definer set search_path = '' as $$
  select jsonb_build_object(
    'orderId', o.id, 'restaurantId', o.restaurant_id, 'roundNo', o.round_no, 'status', o.status, 'tableLabel', t.label
  )
  from public.orders o
  join public.table_sessions s on s.id = o.session_id
  join public.tables t on t.id = s.table_id
  where o.id = p_order_id
$$;

revoke execute on function
  public.push_recipients(uuid, text),
  public.order_push_context(uuid)
from public, anon, authenticated;
grant execute on function
  public.push_recipients(uuid, text),
  public.order_push_context(uuid)
to service_role;

-- Manager overview for "today" (since midnight Asia/Dhaka). Security invoker: RLS decides what is counted.
--   ordersToday   non-rejected orders placed today
--   revenueToday  non-rejected order totals of tabs closed as paid today (poisha)
create function public.get_today_overview(p_restaurant_id uuid)
returns jsonb
language sql stable security invoker set search_path = '' as $$
  with today as (
    select date_trunc('day', now() at time zone 'Asia/Dhaka') at time zone 'Asia/Dhaka' as day_start
  )
  select jsonb_build_object(
    'dayStart', today.day_start,
    'ordersToday', (
      select count(*) from public.orders o
      where o.restaurant_id = p_restaurant_id and o.placed_at >= today.day_start and o.status <> 'rejected'
    ),
    'revenueToday', (
      select coalesce(sum(o.total), 0)
      from public.table_sessions s
      join public.orders o on o.session_id = s.id
      where s.restaurant_id = p_restaurant_id and s.status = 'closed' and s.paid
        and s.closed_at >= today.day_start and o.status <> 'rejected'
    ),
    'paidTabsToday', (
      select count(*) from public.table_sessions s
      where s.restaurant_id = p_restaurant_id and s.status = 'closed' and s.paid and s.closed_at >= today.day_start
    ),
    'unpaidTabsToday', (
      select count(*) from public.table_sessions s
      where s.restaurant_id = p_restaurant_id and s.status = 'closed' and not s.paid and s.closed_at >= today.day_start
    ),
    'openTabs', (
      select count(*) from public.table_sessions s where s.restaurant_id = p_restaurant_id and s.status = 'open'
    ),
    'calls', public.get_active_help_calls(p_restaurant_id),
    'staff', coalesce((
      select jsonb_agg(jsonb_build_object(
        'id', st.id,
        'name', st.name,
        'role', st.role,
        'onShift', st.on_shift,
        'pushDevices', (select count(p.staff_id) from public.push_subscriptions p where p.staff_id = st.id),
        'lastPushAt', (select max(p.last_success_at) from public.push_subscriptions p where p.staff_id = st.id)
      ) order by (st.role = 'manager'), st.name, st.id)
      from public.staff st
      where st.restaurant_id = p_restaurant_id and st.active and st.role in ('waiter', 'manager')
    ), '[]'::jsonb)
  )
  from today
$$;
revoke execute on function public.get_today_overview(uuid) from public, anon;
grant execute on function public.get_today_overview(uuid) to authenticated;
```

- [ ] **Step 5: Apply it and run the database tests**

Run: `npm run db:push`
Expected: `Applying migration 20261129000120_push_and_overview.sql...` then `Finished supabase db push.`

Run: `npm run test:db`
Expected: `foundation_rls` 56, `help_calls_rls` 29, `help_calls_rpc` 65, `menu_rls` 45, `ordering_rls` 27, `ordering_rpc` 83, `ordering_rpc_extra` 21, `push_rpc` 37 — all ok, `RESULT: PASS`.

- [ ] **Step 6: Regenerate the database types and type-check**

```bash
npm run db:types
npx prettier --write src/lib/supabase/database.types.ts
npx tsc --noEmit
```

Expected: `push_recipients`, `order_push_context`, `save_push_subscription`, `delete_push_subscription` and `get_today_overview` appear under `Functions`; `tsc` prints nothing.

- [ ] **Step 7: Commit**

```bash
git add supabase/migrations/20261129000120_push_and_overview.sql supabase/tests/push_rpc.test.sql supabase/tests/ordering_rpc_extra.test.sql src/lib/supabase/database.types.ts
git commit -m "feat: add push subscription, push recipient and today-overview RPCs; extend ordering RPC tests" -m "Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
```

---
### Task 4: Push library — VAPID settings, messages, sender and notifier

Installs `web-push`, generates the dev keys into `.env.local`, and builds the server-only push layer: settings and the cron bearer check (`config.ts`), what each notification says and who it is for (`messages.ts`), JSON schemas (`schemas.ts`), the sender that prunes dead subscriptions (`send.ts`) and the notifier the actions call (`notify.ts`). Also adds the help-call schemas both push and the UI use.

**Files:**
- Modify: `package.json`, `package-lock.json` (`web-push` 3.6.7, `@types/web-push` 3.6.4)
- Modify: `.env.example`
- Create: `scripts/add-push-env.mjs`
- Create: `src/lib/help/schemas.ts`
- Create: `src/lib/push/config.ts`, `src/lib/push/messages.ts`, `src/lib/push/schemas.ts`, `src/lib/push/send.ts`, `src/lib/push/notify.ts`
- Test: `tests/unit/help-schemas.test.ts`, `tests/unit/push-config.test.ts`, `tests/unit/push-messages.test.ts`, `tests/unit/push-schemas.test.ts`, `tests/unit/push-send.test.ts`, `tests/unit/push-notify.test.ts`

**Interfaces:**
- Consumes: RPCs `push_recipients(p_restaurant_id, p_audience)`, `order_push_context(p_order_id)` (Task 3); `createAdminClient()` (`src/lib/supabase/admin.ts`), `fail()` (`src/lib/actions.ts`), `ORDER_STATUSES` (`src/lib/orders/schemas.ts`).
- Produces:
  - `src/lib/help/schemas.ts`: `HELP_TYPES`, `type HelpType = 'waiter' | 'bill' | 'water'`, `HELP_STATUSES`, `type HelpStatus`, `STAFF_HELP_LABEL: Record<HelpType, string>` (`Needs a waiter` / `Wants the bill` / `Wants water`), `helpTypeSchema`, `customerCallSchema` → `type CustomerCall = { id; type; status; createdAt; claimedAt: string | null; doneAt: string | null }`, `helpCallResultSchema` → `type HelpCallResult = { call: CustomerCall; duplicate: boolean; restaurantId: string; tableLabel: string }`, `staffCallSchema` → `type StaffCall = { id; tableLabel; type; status; createdAt; claimedAt; claimedBy; claimedByName; escalatedAt; escalationCount }`, `parseStaffCalls(data: unknown): StaffCall[]`.
  - `src/lib/push/config.ts` (server-only): `type PushConfig = { publicKey; privateKey; subject }`, `pushConfig(): PushConfig | null`, `MIN_CRON_SECRET_LENGTH = 32`, `cronSecret(): string | null`, `bearerMatches(header: string | null, secret: string): boolean`.
  - `src/lib/push/messages.ts`: `type PushMessage = { title: string; body: string; tag: string; url: string }`, `type PushAudience = 'floor' | 'waiters'`, `PUSH_AUDIENCE = { helpCall: 'floor', escalation: 'floor', orderReady: 'waiters', pendingOrder: 'waiters' }`, `helpCallMessage({ callId, tableLabel, type })`, `escalationMessage({ callId, tableLabel, type, escalationCount })`, `orderReadyMessage({ orderId, tableLabel, roundNo })`, `pendingOrderMessage({ orderId, tableLabel, roundNo })` — all return `PushMessage`.
  - `src/lib/push/schemas.ts`: `pushRecipientSchema` → `type PushRecipient = { id; endpoint; p256dh; auth }`, `recipientsSchema`, `orderPushContextSchema` (nullable) → `type OrderPushContext = { orderId; restaurantId; roundNo; status; tableLabel }`, `escalationSchema` → `type Escalation = { callId; restaurantId; tableLabel; type; escalationCount; createdAt; recipients: PushRecipient[] }`, `escalationsSchema`, `MAX_ENDPOINT_LENGTH = 1000`, `browserSubscriptionSchema` → `type BrowserSubscription = { endpoint: string; keys: { p256dh: string; auth: string } }`.
  - `src/lib/push/send.ts` (server-only): `type SendResult = { sent: number; pruned: number; failed: number }`, `sendPush(recipients: PushRecipient[], message: PushMessage): Promise<SendResult>` — never throws.
  - `src/lib/push/notify.ts` (server-only): `type HelpCallPush = { restaurantId: string; callId: string; tableLabel: string; type: HelpType }`, `notifyHelpCall(call: HelpCallPush): Promise<void>`, `notifyOrderReady(orderId: string): Promise<void>`, `notifyPendingOrder(orderId: string): Promise<void>` — never throw; do nothing without VAPID settings.
  - `.env.local` (git-ignored) gains `NEXT_PUBLIC_VAPID_PUBLIC_KEY`, `VAPID_PRIVATE_KEY`, `VAPID_SUBJECT`, `CRON_SECRET`.

- [ ] **Step 1: Install web-push (pinned)**

```bash
npm install --save-exact web-push@3.6.7
npm install -D --save-exact @types/web-push@3.6.4
```

Expected: `package.json` lists `"web-push": "3.6.7"` under `dependencies` and `"@types/web-push": "3.6.4"` under `devDependencies`; `ls node_modules/.bin/web-push` prints the path (the CLI Step 4 uses).

- [ ] **Step 2: Add the variable names to `.env.example`**

Append to `.env.example`:

```
# Web Push (VAPID). Generate local values with: node scripts/add-push-env.mjs
NEXT_PUBLIC_VAPID_PUBLIC_KEY=
# Server-only. Never prefix with NEXT_PUBLIC_.
VAPID_PRIVATE_KEY=
# Server-only. Contact for push services: mailto:you@your-domain or https://your-domain
VAPID_SUBJECT=
# Server-only. Bearer secret for /api/push/escalations (sent by pg_net); at least 32 characters.
CRON_SECRET=
```

- [ ] **Step 3: Write the key generator**

`scripts/add-push-env.mjs`:

```js
// Adds Web Push settings to the git-ignored .env.local: a VAPID key pair from the web-push CLI, the VAPID
// subject and a CRON_SECRET for /api/push/escalations. Prints variable names only, never values.
// Usage: node scripts/add-push-env.mjs   (leaves variables that already have a value alone)
import { execFileSync } from 'node:child_process'
import { randomBytes } from 'node:crypto'
import { existsSync, readFileSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

const root = join(dirname(fileURLToPath(import.meta.url)), '..')
const file = join(root, '.env.local')
if (!existsSync(file)) {
  console.error('add-push-env: .env.local not found (copy .env.example first)')
  process.exit(1)
}

let text = readFileSync(file, 'utf8')
const hasValue = (name) => new RegExp(`^${name}=\\S+`, 'm').test(text)
const values = {}

// The two keys belong together: regenerate both if either is missing.
if (!hasValue('NEXT_PUBLIC_VAPID_PUBLIC_KEY') || !hasValue('VAPID_PRIVATE_KEY')) {
  const output = execFileSync('npx', ['--no-install', 'web-push', 'generate-vapid-keys', '--json'], {
    cwd: root,
    encoding: 'utf8',
    stdio: ['ignore', 'pipe', 'inherit'],
  })
  const keys = JSON.parse(output)
  values.NEXT_PUBLIC_VAPID_PUBLIC_KEY = keys.publicKey
  values.VAPID_PRIVATE_KEY = keys.privateKey
}
if (!hasValue('VAPID_SUBJECT')) values.VAPID_SUBJECT = 'mailto:push@servdeck.app'
if (!hasValue('CRON_SECRET')) values.CRON_SECRET = randomBytes(32).toString('hex')

const names = Object.keys(values)
if (names.length === 0) {
  console.log('add-push-env: push settings already present; nothing changed')
  process.exit(0)
}
// Remove any existing (empty or stale) line for the names being written, then append them.
for (const name of names) text = text.replace(new RegExp(`^${name}=.*(\\r?\\n|$)`, 'm'), '')
if (text.length > 0 && !text.endsWith('\n')) text += '\n'
text += names.map((name) => `${name}=${values[name]}`).join('\n') + '\n'
writeFileSync(file, text)
console.log(`add-push-env: wrote ${names.join(', ')} to .env.local`)
```

- [ ] **Step 4: Generate the dev keys (controller step; prints names only)**

```bash
node scripts/add-push-env.mjs
grep -c '^VAPID_PRIVATE_KEY=.' .env.local
grep -c '^CRON_SECRET=.' .env.local
git status --short .env.local
```

Expected: `add-push-env: wrote NEXT_PUBLIC_VAPID_PUBLIC_KEY, VAPID_PRIVATE_KEY, VAPID_SUBJECT, CRON_SECRET to .env.local`; both `grep -c` print `1`; `git status` prints nothing (`.env.local` is ignored). Never `cat` or `grep` the values. Restart `npm run dev` if it is running, so the server and the browser bundle pick up the keys.

- [ ] **Step 5: Write the failing tests**

`tests/unit/help-schemas.test.ts`:

```ts
import { describe, it, expect } from 'vitest'
import {
  HELP_TYPES,
  STAFF_HELP_LABEL,
  customerCallSchema,
  helpCallResultSchema,
  parseStaffCalls,
} from '@/lib/help/schemas'

const call = {
  id: 'c1',
  type: 'bill',
  status: 'open',
  createdAt: '2026-11-29T10:00:00.123456+00:00',
  claimedAt: null,
  doneAt: null,
}

const staffCall = {
  ...call,
  tableLabel: 'T5',
  claimedBy: null,
  claimedByName: null,
  escalatedAt: '2026-11-29T10:02:00+00:00',
  escalationCount: 1,
}

describe('help call schemas', () => {
  it('reads a customer call', () => {
    expect(customerCallSchema.parse(call)).toEqual(call)
  })

  it('refuses a call type the app does not know', () => {
    expect(customerCallSchema.safeParse({ ...call, type: 'coffee' }).success).toBe(false)
  })

  it('reads what call_help() returns', () => {
    const result = helpCallResultSchema.parse({ call, duplicate: false, restaurantId: 'r1', tableLabel: 'T5' })
    expect(result.call.type).toBe('bill')
    expect(result.duplicate).toBe(false)
  })

  it('reads the staff calls list', () => {
    expect(parseStaffCalls([staffCall])[0]).toMatchObject({ tableLabel: 'T5', escalationCount: 1 })
  })

  it('throws when the staff calls list is malformed', () => {
    expect(() => parseStaffCalls(null)).toThrow()
    expect(() => parseStaffCalls([{ ...staffCall, escalationCount: -1 }])).toThrow()
  })

  it('has staff wording for every type', () => {
    expect(Object.keys(STAFF_HELP_LABEL).sort()).toEqual([...HELP_TYPES].sort())
  })
})
```

`tests/unit/push-config.test.ts`:

```ts
import { describe, it, expect, vi, afterEach } from 'vitest'

vi.mock('server-only', () => ({}))

import { bearerMatches, cronSecret, pushConfig } from '@/lib/push/config'

const SECRET = 'c'.repeat(64)

function stubVapid() {
  vi.stubEnv('NEXT_PUBLIC_VAPID_PUBLIC_KEY', 'public-key')
  vi.stubEnv('VAPID_PRIVATE_KEY', 'private-key')
  vi.stubEnv('VAPID_SUBJECT', 'mailto:push@servdeck.app')
}

afterEach(() => {
  vi.unstubAllEnvs()
})

describe('pushConfig', () => {
  it('reads the VAPID keys and subject', () => {
    stubVapid()
    expect(pushConfig()).toEqual({
      publicKey: 'public-key',
      privateKey: 'private-key',
      subject: 'mailto:push@servdeck.app',
    })
  })

  it.each(['NEXT_PUBLIC_VAPID_PUBLIC_KEY', 'VAPID_PRIVATE_KEY', 'VAPID_SUBJECT'])('is null without %s', (name) => {
    stubVapid()
    vi.stubEnv(name, '')
    expect(pushConfig()).toBeNull()
  })
})

describe('cronSecret', () => {
  it('needs at least 32 characters', () => {
    vi.stubEnv('CRON_SECRET', 'short')
    expect(cronSecret()).toBeNull()
    vi.stubEnv('CRON_SECRET', SECRET)
    expect(cronSecret()).toBe(SECRET)
  })
})

describe('bearerMatches', () => {
  it('accepts exactly "Bearer <secret>"', () => {
    expect(bearerMatches(`Bearer ${SECRET}`, SECRET)).toBe(true)
  })

  it.each([null, '', SECRET, `Basic ${SECRET}`, `Bearer ${SECRET}x`, `Bearer ${'d'.repeat(64)}`, 'Bearer '])(
    'refuses %j',
    (header) => {
      expect(bearerMatches(header, SECRET)).toBe(false)
    },
  )
})
```

`tests/unit/push-messages.test.ts`:

```ts
import { describe, it, expect } from 'vitest'
import {
  PUSH_AUDIENCE,
  escalationMessage,
  helpCallMessage,
  orderReadyMessage,
  pendingOrderMessage,
} from '@/lib/push/messages'

describe('push audiences', () => {
  it('sends help calls and escalations to the floor, order news to waiters on shift', () => {
    expect(PUSH_AUDIENCE).toEqual({ helpCall: 'floor', escalation: 'floor', orderReady: 'waiters', pendingOrder: 'waiters' })
  })
})

describe('push messages', () => {
  it('names the table and the request for a help call', () => {
    expect(helpCallMessage({ callId: 'c1', tableLabel: 'T5', type: 'bill' })).toEqual({
      title: 'Table T5: Wants the bill',
      body: 'Tap to open the calls list.',
      tag: 'help-c1',
      url: '/app/live',
    })
  })

  it.each([
    [1, 'nobody has taken it for 2 min'],
    [3, 'nobody has taken it for 6 min'],
  ])('says how long an escalated call has waited (escalation %i)', (count, text) => {
    const message = escalationMessage({ callId: 'c1', tableLabel: 'T5', type: 'waiter', escalationCount: count })
    expect(message.title).toBe('Still waiting: Table T5')
    expect(message.body).toBe(`Needs a waiter · ${text}`)
  })

  it('replaces the help-call notification when it escalates', () => {
    expect(escalationMessage({ callId: 'c1', tableLabel: 'T5', type: 'water', escalationCount: 1 }).tag).toBe(
      helpCallMessage({ callId: 'c1', tableLabel: 'T5', type: 'water' }).tag,
    )
  })

  it('tells waiters a round is ready', () => {
    expect(orderReadyMessage({ orderId: 'o1', tableLabel: 'Patio 2', roundNo: 3 })).toEqual({
      title: 'Ready: Table Patio 2',
      body: 'Round 3 is ready to serve.',
      tag: 'order-o1',
      url: '/app/live',
    })
  })

  it('asks waiters to confirm a new table, under the tag the ready push later reuses', () => {
    const pending = pendingOrderMessage({ orderId: 'o1', tableLabel: 'T2', roundNo: 1 })
    expect(pending).toEqual({
      title: 'New table: T2',
      body: 'Round 1 is waiting for your confirmation.',
      tag: 'order-o1',
      url: '/app/live',
    })
    expect(pending.tag).toBe(orderReadyMessage({ orderId: 'o1', tableLabel: 'T2', roundNo: 1 }).tag)
  })
})
```

`tests/unit/push-schemas.test.ts`:

```ts
import { describe, it, expect } from 'vitest'
import {
  browserSubscriptionSchema,
  escalationsSchema,
  orderPushContextSchema,
  recipientsSchema,
} from '@/lib/push/schemas'

const recipient = { id: 's1', endpoint: 'https://push.example.com/s1', p256dh: 'p', auth: 'a' }

describe('browserSubscriptionSchema', () => {
  it('keeps the endpoint and keys of PushSubscription.toJSON()', () => {
    expect(
      browserSubscriptionSchema.parse({
        endpoint: 'https://fcm.googleapis.com/fcm/send/abc',
        expirationTime: null,
        keys: { p256dh: 'BPk', auth: 'xyz' },
      }),
    ).toEqual({ endpoint: 'https://fcm.googleapis.com/fcm/send/abc', keys: { p256dh: 'BPk', auth: 'xyz' } })
  })

  it.each([
    ['a plain-http endpoint', { endpoint: 'http://push.example.com/x', keys: { p256dh: 'p', auth: 'a' } }],
    ['missing keys', { endpoint: 'https://push.example.com/x' }],
    ['an empty key', { endpoint: 'https://push.example.com/x', keys: { p256dh: '', auth: 'a' } }],
    ['an endpoint over 1000 characters', { endpoint: `https://push.example.com/${'x'.repeat(1000)}`, keys: { p256dh: 'p', auth: 'a' } }],
    ['a string', 'https://push.example.com/x'],
  ])('refuses %s', (_label, input) => {
    expect(browserSubscriptionSchema.safeParse(input).success).toBe(false)
  })
})

describe('recipientsSchema', () => {
  it('reads push_recipients()', () => {
    expect(recipientsSchema.parse([recipient])).toEqual([recipient])
  })

  it('refuses a recipient without keys', () => {
    expect(recipientsSchema.safeParse([{ id: 's1', endpoint: 'https://push.example.com/s1' }]).success).toBe(false)
  })
})

describe('orderPushContextSchema', () => {
  it('reads order_push_context()', () => {
    const context = { orderId: 'o1', restaurantId: 'r1', roundNo: 2, status: 'ready', tableLabel: 'T3' }
    expect(orderPushContextSchema.parse(context)).toEqual(context)
  })

  it('accepts null for an unknown order', () => {
    expect(orderPushContextSchema.parse(null)).toBeNull()
  })
})

describe('escalationsSchema', () => {
  const escalation = {
    callId: 'c1',
    restaurantId: 'r1',
    tableLabel: 'T1',
    type: 'waiter',
    escalationCount: 2,
    createdAt: '2026-11-29T10:00:00+00:00',
    recipients: [recipient],
  }

  it('reads take_escalations()', () => {
    expect(escalationsSchema.parse([escalation])[0].recipients).toEqual([recipient])
  })

  it('refuses an escalation that never escalated', () => {
    expect(escalationsSchema.safeParse([{ ...escalation, escalationCount: 0 }]).success).toBe(false)
  })
})
```

`tests/unit/push-send.test.ts`:

```ts
import { describe, it, expect, vi, beforeEach } from 'vitest'

type SendCall = { subscription: { endpoint: string; keys: unknown }; payload: string; options: unknown }

const state = vi.hoisted(() => ({
  config: null as unknown,
  sendCalls: [] as SendCall[],
  /** endpoint → what sendNotification throws (missing = delivered) */
  failures: new Map<string, unknown>(),
  deleted: [] as string[][],
  updated: [] as { values: Record<string, unknown>; ids: string[] }[],
}))

vi.mock('server-only', () => ({}))
vi.mock('web-push', () => ({
  default: {
    sendNotification: async (subscription: SendCall['subscription'], payload: string, options: unknown) => {
      state.sendCalls.push({ subscription, payload, options })
      const failure = state.failures.get(subscription.endpoint)
      if (failure) throw failure
      return { statusCode: 201, body: '', headers: {} }
    },
  },
}))
vi.mock('@/lib/push/config', () => ({ pushConfig: () => state.config }))
vi.mock('@/lib/supabase/admin', () => ({
  createAdminClient: () => ({
    from: () => ({
      delete: () => ({
        in: async (_column: string, ids: string[]) => {
          state.deleted.push(ids)
          return { error: null }
        },
      }),
      update: (values: Record<string, unknown>) => ({
        in: async (_column: string, ids: string[]) => {
          state.updated.push({ values, ids })
          return { error: null }
        },
      }),
    }),
  }),
}))

import { sendPush } from '@/lib/push/send'

const CONFIG = { publicKey: 'public-key', privateKey: 'private-key', subject: 'mailto:push@servdeck.app' }
const message = { title: 'Table T1: Needs a waiter', body: 'Tap to open the calls list.', tag: 'help-c1', url: '/app/live' }
const recipient = (id: string) => ({ id, endpoint: `https://push.example.com/${id}`, p256dh: `p-${id}`, auth: `a-${id}` })

beforeEach(() => {
  state.config = CONFIG
  state.sendCalls = []
  state.failures = new Map()
  state.deleted = []
  state.updated = []
  vi.spyOn(console, 'error').mockImplementation(() => {})
})

describe('sendPush', () => {
  it('sends the message to every subscription with the VAPID details', async () => {
    const result = await sendPush([recipient('s1'), recipient('s2')], message)
    expect(result).toEqual({ sent: 2, pruned: 0, failed: 0 })
    expect(state.sendCalls).toHaveLength(2)
    expect(state.sendCalls[0].subscription).toEqual({
      endpoint: 'https://push.example.com/s1',
      keys: { p256dh: 'p-s1', auth: 'a-s1' },
    })
    expect(JSON.parse(state.sendCalls[0].payload)).toEqual(message)
    expect(state.sendCalls[0].options).toMatchObject({
      vapidDetails: { subject: CONFIG.subject, publicKey: CONFIG.publicKey, privateKey: CONFIG.privateKey },
      urgency: 'high',
    })
    expect(state.updated.map((update) => update.ids)).toEqual([['s1', 's2']])
    expect(state.updated[0].values).toHaveProperty('last_success_at')
  })

  it('deletes subscriptions the push service says are gone', async () => {
    state.failures.set('https://push.example.com/s1', { statusCode: 410 })
    state.failures.set('https://push.example.com/s2', { statusCode: 404 })
    const result = await sendPush([recipient('s1'), recipient('s2'), recipient('s3')], message)
    expect(result).toEqual({ sent: 1, pruned: 2, failed: 0 })
    expect(state.deleted).toEqual([['s1', 's2']])
    expect(state.updated.map((update) => update.ids)).toEqual([['s3']])
  })

  it('keeps a subscription after any other failure and logs only the status code', async () => {
    state.failures.set('https://push.example.com/s1', { statusCode: 500 })
    const result = await sendPush([recipient('s1')], message)
    expect(result).toEqual({ sent: 0, pruned: 0, failed: 1 })
    expect(state.deleted).toEqual([])
    expect(console.error).toHaveBeenCalledWith('push send failed', 500)
    expect(JSON.stringify(vi.mocked(console.error).mock.calls)).not.toContain('push.example.com')
  })

  it('sends nothing without VAPID settings', async () => {
    state.config = null
    expect(await sendPush([recipient('s1')], message)).toEqual({ sent: 0, pruned: 0, failed: 0 })
    expect(state.sendCalls).toEqual([])
  })

  it('does nothing for an empty audience', async () => {
    expect(await sendPush([], message)).toEqual({ sent: 0, pruned: 0, failed: 0 })
    expect(state.sendCalls).toEqual([])
    expect(state.updated).toEqual([])
  })
})
```

`tests/unit/push-notify.test.ts`:

```ts
import { describe, it, expect, vi, beforeEach } from 'vitest'
import { helpCallMessage } from '@/lib/push/messages'

const state = vi.hoisted(() => ({
  configured: true,
  rpc: [] as { fn: string; args: Record<string, unknown> }[],
  recipients: [] as unknown,
  context: null as unknown,
  rpcError: null as { message: string } | null,
  sent: [] as { recipients: unknown; message: { title: string } }[],
}))

vi.mock('server-only', () => ({}))
vi.mock('@/lib/push/config', () => ({
  pushConfig: () => (state.configured ? { publicKey: 'p', privateKey: 'k', subject: 'mailto:push@servdeck.app' } : null),
}))
vi.mock('@/lib/push/send', () => ({
  sendPush: async (recipients: unknown, message: { title: string }) => {
    state.sent.push({ recipients, message })
    return { sent: 1, pruned: 0, failed: 0 }
  },
}))
vi.mock('@/lib/supabase/admin', () => ({
  createAdminClient: () => ({
    rpc: async (fn: string, args: Record<string, unknown>) => {
      state.rpc.push({ fn, args })
      if (state.rpcError) return { data: null, error: state.rpcError }
      return { data: fn === 'push_recipients' ? state.recipients : state.context, error: null }
    },
  }),
}))

import { notifyHelpCall, notifyOrderReady, notifyPendingOrder } from '@/lib/push/notify'

const WES = { id: 's1', endpoint: 'https://push.example.com/s1', p256dh: 'p', auth: 'a' }
const ORDER = { orderId: 'o1', restaurantId: 'r1', roundNo: 2, status: 'ready', tableLabel: 'T3' }

beforeEach(() => {
  state.configured = true
  state.rpc = []
  state.recipients = [WES]
  state.context = ORDER
  state.rpcError = null
  state.sent = []
  vi.spyOn(console, 'error').mockImplementation(() => {})
})

describe('notify', () => {
  it('sends a new help call to the floor', async () => {
    await notifyHelpCall({ restaurantId: 'r1', callId: 'c1', tableLabel: 'T1', type: 'waiter' })
    expect(state.rpc).toEqual([{ fn: 'push_recipients', args: { p_restaurant_id: 'r1', p_audience: 'floor' } }])
    expect(state.sent).toEqual([
      { recipients: [WES], message: helpCallMessage({ callId: 'c1', tableLabel: 'T1', type: 'waiter' }) },
    ])
  })

  it('sends a ready order to the waiters on shift', async () => {
    await notifyOrderReady('o1')
    expect(state.rpc).toEqual([
      { fn: 'order_push_context', args: { p_order_id: 'o1' } },
      { fn: 'push_recipients', args: { p_restaurant_id: 'r1', p_audience: 'waiters' } },
    ])
    expect(state.sent[0].message.title).toBe('Ready: Table T3')
  })

  it('skips an order that is no longer ready', async () => {
    state.context = { ...ORDER, status: 'served' }
    await notifyOrderReady('o1')
    expect(state.sent).toEqual([])
  })

  it('asks the waiters on shift to confirm a new table', async () => {
    state.context = { ...ORDER, status: 'pending_confirm', roundNo: 1 }
    await notifyPendingOrder('o1')
    expect(state.rpc[1]).toEqual({ fn: 'push_recipients', args: { p_restaurant_id: 'r1', p_audience: 'waiters' } })
    expect(state.sent[0].message.title).toBe('New table: T3')
  })

  it('does nothing when push is not configured', async () => {
    state.configured = false
    await notifyHelpCall({ restaurantId: 'r1', callId: 'c1', tableLabel: 'T1', type: 'bill' })
    expect(state.rpc).toEqual([])
    expect(state.sent).toEqual([])
  })

  it('logs and swallows a failed lookup', async () => {
    state.rpcError = { message: 'boom' }
    await expect(notifyHelpCall({ restaurantId: 'r1', callId: 'c1', tableLabel: 'T1', type: 'bill' })).resolves.toBeUndefined()
    expect(state.sent).toEqual([])
    expect(console.error).toHaveBeenCalledWith('read push recipients failed', undefined, 'boom')
  })
})
```

- [ ] **Step 6: Run them to verify they fail**

Run: `npm test -- tests/unit/help-schemas.test.ts tests/unit/push-config.test.ts tests/unit/push-messages.test.ts tests/unit/push-schemas.test.ts tests/unit/push-send.test.ts tests/unit/push-notify.test.ts`
Expected: FAIL — `Failed to resolve import "@/lib/help/schemas"` / `"@/lib/push/config"` (and the other new modules).

- [ ] **Step 7: Write the help-call schemas**

`src/lib/help/schemas.ts`:

```ts
import { z } from 'zod'

// Help calls as call_help() / get_tab_by_qr() (customers) and get_active_help_calls() (staff) return them.
// Timestamps are ISO strings from Postgres.

export const HELP_TYPES = ['waiter', 'bill', 'water'] as const
export type HelpType = (typeof HELP_TYPES)[number]

export const HELP_STATUSES = ['open', 'claimed', 'done', 'cancelled'] as const
export type HelpStatus = (typeof HELP_STATUSES)[number]

/** How staff screens and push notifications name each request (staff UI is English). */
export const STAFF_HELP_LABEL: Record<HelpType, string> = {
  waiter: 'Needs a waiter',
  bill: 'Wants the bill',
  water: 'Wants water',
}

export const helpTypeSchema = z.enum(HELP_TYPES)

const timestamp = z.string()

export const customerCallSchema = z.object({
  id: z.string(),
  type: helpTypeSchema,
  status: z.enum(HELP_STATUSES),
  createdAt: timestamp,
  claimedAt: timestamp.nullable(),
  doneAt: timestamp.nullable(),
})

export const helpCallResultSchema = z.object({
  call: customerCallSchema,
  duplicate: z.boolean(),
  restaurantId: z.string(),
  tableLabel: z.string(),
})

export const staffCallSchema = z.object({
  id: z.string(),
  tableLabel: z.string(),
  type: helpTypeSchema,
  status: z.enum(HELP_STATUSES),
  createdAt: timestamp,
  claimedAt: timestamp.nullable(),
  claimedBy: z.string().nullable(),
  claimedByName: z.string().nullable(),
  escalatedAt: timestamp.nullable(),
  escalationCount: z.number().int().min(0),
})

export type CustomerCall = z.infer<typeof customerCallSchema>
export type HelpCallResult = z.infer<typeof helpCallResultSchema>
export type StaffCall = z.infer<typeof staffCallSchema>

/** get_active_help_calls() → calls. Throws on malformed JSON. */
export function parseStaffCalls(data: unknown): StaffCall[] {
  return z.array(staffCallSchema).parse(data)
}
```

- [ ] **Step 8: Write the push settings, messages and schemas**

`src/lib/push/config.ts`:

```ts
import 'server-only'
import { createHash, timingSafeEqual } from 'node:crypto'

// The only module that reads the push secrets. NEXT_PUBLIC_VAPID_PUBLIC_KEY is public (the browser needs it).

export type PushConfig = { publicKey: string; privateKey: string; subject: string }

/** VAPID settings for sending Web Push, or null when push is not configured (then nothing is sent). */
export function pushConfig(): PushConfig | null {
  const publicKey = process.env.NEXT_PUBLIC_VAPID_PUBLIC_KEY
  const privateKey = process.env.VAPID_PRIVATE_KEY
  const subject = process.env.VAPID_SUBJECT
  if (!publicKey || !privateKey || !subject) return null
  return { publicKey, privateKey, subject }
}

export const MIN_CRON_SECRET_LENGTH = 32

/** The bearer secret pg_net sends to /api/push/escalations, or null when it is missing or too short. */
export function cronSecret(): string | null {
  const secret = process.env.CRON_SECRET
  return secret && secret.length >= MIN_CRON_SECRET_LENGTH ? secret : null
}

/** True when the Authorization header is exactly "Bearer <secret>", compared in constant time. */
export function bearerMatches(header: string | null, secret: string): boolean {
  const match = /^Bearer (.+)$/.exec(header ?? '')
  if (!match) return false
  // Hash both sides so the comparison takes the same time whatever was sent.
  const given = createHash('sha256').update(match[1]).digest()
  const expected = createHash('sha256').update(secret).digest()
  return timingSafeEqual(given, expected)
}
```

`src/lib/push/messages.ts`:

```ts
import { STAFF_HELP_LABEL, type HelpType } from '@/lib/help/schemas'

/** What public/sw.js shows. A later message with the same tag replaces the earlier notification. */
export type PushMessage = { title: string; body: string; tag: string; url: string }

/**
 * floor   — waiters on shift, or every manager when no waiter is on shift (push_recipients decides).
 * waiters — waiters on shift only.
 */
export type PushAudience = 'floor' | 'waiters'

export const PUSH_AUDIENCE = {
  helpCall: 'floor',
  escalation: 'floor',
  orderReady: 'waiters',
  pendingOrder: 'waiters',
} as const satisfies Record<string, PushAudience>

const LIVE = '/app/live'

/** Escalations happen every 2 minutes, so the n-th one means the call has waited about 2n minutes. */
const ESCALATION_MINUTES = 2

export function helpCallMessage(call: { callId: string; tableLabel: string; type: HelpType }): PushMessage {
  return {
    title: `Table ${call.tableLabel}: ${STAFF_HELP_LABEL[call.type]}`,
    body: 'Tap to open the calls list.',
    tag: `help-${call.callId}`,
    url: LIVE,
  }
}

export function escalationMessage(call: {
  callId: string
  tableLabel: string
  type: HelpType
  escalationCount: number
}): PushMessage {
  return {
    title: `Still waiting: Table ${call.tableLabel}`,
    body: `${STAFF_HELP_LABEL[call.type]} · nobody has taken it for ${call.escalationCount * ESCALATION_MINUTES} min`,
    tag: `help-${call.callId}`,
    url: LIVE,
  }
}

export function orderReadyMessage(order: { orderId: string; tableLabel: string; roundNo: number }): PushMessage {
  return {
    title: `Ready: Table ${order.tableLabel}`,
    body: `Round ${order.roundNo} is ready to serve.`,
    tag: `order-${order.orderId}`,
    url: LIVE,
  }
}

export function pendingOrderMessage(order: { orderId: string; tableLabel: string; roundNo: number }): PushMessage {
  return {
    title: `New table: ${order.tableLabel}`,
    body: `Round ${order.roundNo} is waiting for your confirmation.`,
    tag: `order-${order.orderId}`,
    url: LIVE,
  }
}
```

`src/lib/push/schemas.ts`:

```ts
import { z } from 'zod'
import { helpTypeSchema } from '@/lib/help/schemas'
import { ORDER_STATUSES } from '@/lib/orders/schemas'

// JSON from push_recipients(), order_push_context(), take_escalations(), and the browser's PushSubscription.

export const pushRecipientSchema = z.object({
  id: z.string(),
  endpoint: z.string(),
  p256dh: z.string(),
  auth: z.string(),
})
export const recipientsSchema = z.array(pushRecipientSchema)

export const orderPushContextSchema = z
  .object({
    orderId: z.string(),
    restaurantId: z.string(),
    roundNo: z.number().int().min(1),
    status: z.enum(ORDER_STATUSES),
    tableLabel: z.string(),
  })
  .nullable()

export const escalationSchema = z.object({
  callId: z.string(),
  restaurantId: z.string(),
  tableLabel: z.string(),
  type: helpTypeSchema,
  escalationCount: z.number().int().min(1),
  createdAt: z.string(),
  recipients: recipientsSchema,
})
export const escalationsSchema = z.array(escalationSchema)

export const MAX_ENDPOINT_LENGTH = 1000

/** PushSubscription.toJSON() from the browser (untrusted). Matches the checks in save_push_subscription(). */
export const browserSubscriptionSchema = z.object({
  endpoint: z
    .string()
    .max(MAX_ENDPOINT_LENGTH)
    .regex(/^https:\/\/\S+$/),
  keys: z.object({
    p256dh: z.string().min(1).max(200),
    auth: z.string().min(1).max(100),
  }),
})

export type PushRecipient = z.infer<typeof pushRecipientSchema>
export type OrderPushContext = NonNullable<z.infer<typeof orderPushContextSchema>>
export type Escalation = z.infer<typeof escalationSchema>
export type BrowserSubscription = z.infer<typeof browserSubscriptionSchema>
```

- [ ] **Step 9: Write the sender and the notifier**

`src/lib/push/send.ts`:

```ts
import 'server-only'
import webpush from 'web-push'
import { fail } from '@/lib/actions'
import { createAdminClient } from '@/lib/supabase/admin'
import { pushConfig } from './config'
import type { PushMessage } from './messages'
import type { PushRecipient } from './schemas'

export type SendResult = { sent: number; pruned: number; failed: number }

/** How long a push service keeps trying to deliver: a call older than this is stale anyway. */
const TTL_SECONDS = 15 * 60

function statusCodeOf(error: unknown): number | null {
  if (typeof error !== 'object' || error === null || !('statusCode' in error)) return null
  return typeof error.statusCode === 'number' ? error.statusCode : null
}

/**
 * Sends one notification to each subscription. Subscriptions the push service reports as gone (404/410) are
 * deleted; delivered ones get last_success_at. Never throws, and never logs an endpoint (they are
 * capability URLs). Without VAPID settings it sends nothing.
 */
export async function sendPush(recipients: PushRecipient[], message: PushMessage): Promise<SendResult> {
  const config = pushConfig()
  if (!config || recipients.length === 0) return { sent: 0, pruned: 0, failed: 0 }

  const payload = JSON.stringify(message)
  const results = await Promise.allSettled(
    recipients.map((recipient) =>
      webpush.sendNotification(
        { endpoint: recipient.endpoint, keys: { p256dh: recipient.p256dh, auth: recipient.auth } },
        payload,
        {
          vapidDetails: { subject: config.subject, publicKey: config.publicKey, privateKey: config.privateKey },
          TTL: TTL_SECONDS,
          urgency: 'high',
        },
      ),
    ),
  )

  const delivered: string[] = []
  const gone: string[] = []
  let failed = 0
  results.forEach((result, index) => {
    const id = recipients[index].id
    if (result.status === 'fulfilled') {
      delivered.push(id)
      return
    }
    const code = statusCodeOf(result.reason)
    if (code === 404 || code === 410) {
      gone.push(id)
    } else {
      failed += 1
      console.error('push send failed', code ?? 'no status')
    }
  })

  const admin = createAdminClient()
  if (gone.length > 0) {
    const { error } = await admin.from('push_subscriptions').delete().in('id', gone)
    if (error) fail('prune push subscriptions', error)
  }
  if (delivered.length > 0) {
    const { error } = await admin
      .from('push_subscriptions')
      .update({ last_success_at: new Date().toISOString() })
      .in('id', delivered)
    if (error) fail('record push delivery', error)
  }
  return { sent: delivered.length, pruned: gone.length, failed }
}
```

`src/lib/push/notify.ts`:

```ts
import 'server-only'
import { fail } from '@/lib/actions'
import type { HelpType } from '@/lib/help/schemas'
import { createAdminClient } from '@/lib/supabase/admin'
import { pushConfig } from './config'
import {
  PUSH_AUDIENCE,
  helpCallMessage,
  orderReadyMessage,
  pendingOrderMessage,
  type PushAudience,
  type PushMessage,
} from './messages'
import { orderPushContextSchema, recipientsSchema, type OrderPushContext } from './schemas'
import { sendPush } from './send'

// Who hears about what. Call these from after() so no response waits for a push service.

export type HelpCallPush = { restaurantId: string; callId: string; tableLabel: string; type: HelpType }

async function sendToAudience(restaurantId: string, audience: PushAudience, message: PushMessage): Promise<void> {
  const { data, error } = await createAdminClient().rpc('push_recipients', {
    p_restaurant_id: restaurantId,
    p_audience: audience,
  })
  if (error) {
    fail('read push recipients', error)
    return
  }
  const recipients = recipientsSchema.safeParse(data)
  if (!recipients.success) {
    fail('parse push recipients', { message: recipients.error.message })
    return
  }
  await sendPush(recipients.data, message)
}

async function orderContext(orderId: string): Promise<OrderPushContext | null> {
  const { data, error } = await createAdminClient().rpc('order_push_context', { p_order_id: orderId })
  if (error) {
    fail('read order for push', error)
    return null
  }
  const parsed = orderPushContextSchema.safeParse(data)
  if (!parsed.success) {
    fail('parse order for push', { message: parsed.error.message })
    return null
  }
  return parsed.data
}

/** A failed push is logged, never thrown. Nothing happens when push is not configured. */
async function quietly(context: string, task: () => Promise<void>): Promise<void> {
  if (!pushConfig()) return
  try {
    await task()
  } catch (error) {
    fail(context, error instanceof Error ? error : { message: String(error) })
  }
}

export function notifyHelpCall(call: HelpCallPush): Promise<void> {
  return quietly('push help call', () => sendToAudience(call.restaurantId, PUSH_AUDIENCE.helpCall, helpCallMessage(call)))
}

export function notifyOrderReady(orderId: string): Promise<void> {
  return quietly('push order ready', async () => {
    const order = await orderContext(orderId)
    if (order?.status !== 'ready') return
    await sendToAudience(order.restaurantId, PUSH_AUDIENCE.orderReady, orderReadyMessage(order))
  })
}

export function notifyPendingOrder(orderId: string): Promise<void> {
  return quietly('push new table', async () => {
    const order = await orderContext(orderId)
    if (order?.status !== 'pending_confirm') return
    await sendToAudience(order.restaurantId, PUSH_AUDIENCE.pendingOrder, pendingOrderMessage(order))
  })
}
```

- [ ] **Step 10: Run the tests, lint and type-check**

Run: `npm test`
Expected: PASS — 30 files, 368 tests (319 + help-schemas 6, push-config 13, push-messages 7, push-schemas 12, push-send 5, push-notify 6).

Run: `npm run lint && npx tsc --noEmit`
Expected: no errors.

- [ ] **Step 11: Commit**

```bash
git add package.json package-lock.json .env.example scripts/add-push-env.mjs src/lib/help/schemas.ts src/lib/push tests/unit/help-schemas.test.ts tests/unit/push-config.test.ts tests/unit/push-messages.test.ts tests/unit/push-schemas.test.ts tests/unit/push-send.test.ts tests/unit/push-notify.test.ts
git commit -m "feat: add the web push sender, messages, audiences and VAPID settings" -m "Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
```

---
### Task 5: `callHelp` and the customer-side read path

Adds the anon `callHelp` server action, caps the QR code in every anon action, reads the tab's help calls in the customer snapshot, lets `fetchTab` tell "code no longer works" apart from "read failed", and adds the staff error messages the next tasks need. Also lands the order-schema negative tests the roadmap asked for.

**Files:**
- Modify: `src/lib/actions.ts` (+ `MAX_QR_CODE_LENGTH`, `parseQrCode`)
- Create: `src/lib/help/errors.ts`
- Modify: `src/lib/orders/schemas.ts` (`customerTabSchema` + `calls`)
- Modify: `src/lib/orders/errors.ts` (`FetchTabResult` reason; help, push and close messages)
- Modify: `src/app/t/[qrCode]/order-actions.ts` (`parseQrCode`, `fetchTab` reason)
- Create: `src/app/t/[qrCode]/help-actions.ts`
- Test: `tests/unit/call-help.test.ts` (new); `tests/unit/actions.test.ts`, `tests/unit/order-schemas.test.ts`, `tests/unit/order-errors.test.ts`, `tests/unit/place-order.test.ts`, `tests/unit/order-status.test.ts` (one fixture gains `calls: []`)

**Interfaces:**
- Consumes: `call_help(p_code, p_type)` and the extended `get_tab_by_qr` (Task 2); `helpCallResultSchema`, `helpTypeSchema`, `customerCallSchema`, `type CustomerCall` (Task 4); `notifyHelpCall(call: HelpCallPush)` (Task 4); `createAdminClient()`, `fail()`, `loadTab()` (Plan 3).
- Produces:
  - `src/lib/actions.ts`: `MAX_QR_CODE_LENGTH = 64`, `parseQrCode(value: unknown): string | null`.
  - `src/lib/help/errors.ts`: `type CallHelpError = 'invalid' | 'inactive' | 'too_soon' | 'rate_limited' | 'failed'`, `type CallHelpResult = { ok: true; call: CustomerCall } | { ok: false; error: CallHelpError }`, `callHelpRpcFailure(error: { message: string }): CallHelpError | null`.
  - `src/lib/orders/schemas.ts`: `CustomerTab` gains `calls: CustomerCall[]` (defaults to `[]` when the key is missing).
  - `src/lib/orders/errors.ts`: `type FetchTabResult = { ok: true; snapshot: TabSnapshot } | { ok: false; reason: 'inactive' | 'failed' }`; `staffOrderError()` also explains `call_not_found`, `call_not_open`, `call_not_claimed`, `call_not_yours`, `call_finished`, `tab_nothing_to_pay`, `tab_has_payable_orders`, `invalid_on_shift`, `invalid_subscription`.
  - `src/app/t/[qrCode]/help-actions.ts` (`'use server'`): `callHelp(qrCode: unknown, type: unknown): Promise<CallHelpResult>` — pushes a new (non-duplicate) call with `after(() => notifyHelpCall(…))`.
  - `placeOrder` and `fetchTab` refuse a `qrCode` that is not a string of 1–64 characters before any query.

- [ ] **Step 1: Write the failing tests**

`tests/unit/call-help.test.ts`:

```ts
import { describe, it, expect, vi, beforeEach } from 'vitest'

type DbError = { code?: string; message: string }

const state = vi.hoisted(() => ({
  data: null as unknown,
  error: null as DbError | null,
  rpc: [] as { fn: string; args: Record<string, unknown> }[],
  after: [] as (() => unknown)[],
  pushed: [] as unknown[],
}))

vi.mock('next/server', () => ({
  after: (task: () => unknown) => {
    state.after.push(task)
  },
}))
vi.mock('@/lib/supabase/admin', () => ({
  createAdminClient: () => ({
    rpc: async (fn: string, args: Record<string, unknown>) => {
      state.rpc.push({ fn, args })
      return { data: state.data, error: state.error }
    },
  }),
}))
vi.mock('@/lib/push/notify', () => ({
  notifyHelpCall: async (call: unknown) => {
    state.pushed.push(call)
  },
}))

import { callHelp } from '@/app/t/[qrCode]/help-actions'

const CODE = 'aaaaaaaaaaaaaaaaaaaaaaaaaaaa1001'
const CALL = {
  id: 'c1',
  type: 'water',
  status: 'open',
  createdAt: '2026-11-29T10:00:00+00:00',
  claimedAt: null,
  doneAt: null,
}

beforeEach(() => {
  state.data = { call: CALL, duplicate: false, restaurantId: 'r1', tableLabel: 'T1' }
  state.error = null
  state.rpc = []
  state.after = []
  state.pushed = []
  vi.spyOn(console, 'error').mockImplementation(() => {})
})

describe('callHelp', () => {
  it('records the call with the service role and returns it', async () => {
    expect(await callHelp(CODE, 'water')).toEqual({ ok: true, call: CALL })
    expect(state.rpc).toEqual([{ fn: 'call_help', args: { p_code: CODE, p_type: 'water' } }])
  })

  it('pushes a new call to the floor once the response has gone out', async () => {
    await callHelp(CODE, 'water')
    expect(state.pushed).toEqual([])
    expect(state.after).toHaveLength(1)
    await state.after[0]()
    expect(state.pushed).toEqual([{ restaurantId: 'r1', callId: 'c1', tableLabel: 'T1', type: 'water' }])
  })

  it('does not push again for a repeated tap', async () => {
    state.data = { call: CALL, duplicate: true, restaurantId: 'r1', tableLabel: 'T1' }
    expect(await callHelp(CODE, 'water')).toEqual({ ok: true, call: CALL })
    expect(state.after).toEqual([])
  })

  it.each([
    ['help_too_soon', 'too_soon'],
    ['help_rate_limited', 'rate_limited'],
    ['table_inactive', 'inactive'],
    ['invalid_type', 'invalid'],
  ])('turns %s into %s', async (message, error) => {
    state.error = { code: 'P0001', message }
    expect(await callHelp(CODE, 'water')).toEqual({ ok: false, error })
    expect(console.error).not.toHaveBeenCalled()
  })

  it('refuses an unknown type without calling the database', async () => {
    expect(await callHelp(CODE, 'coffee')).toEqual({ ok: false, error: 'invalid' })
    expect(state.rpc).toEqual([])
  })

  it('treats an over-long code as inactive without calling the database', async () => {
    expect(await callHelp('a'.repeat(65), 'water')).toEqual({ ok: false, error: 'inactive' })
    expect(state.rpc).toEqual([])
  })

  it('hides unexpected database errors', async () => {
    state.error = { code: 'XX000', message: 'connection reset' }
    expect(await callHelp(CODE, 'water')).toEqual({ ok: false, error: 'failed' })
    expect(console.error).toHaveBeenCalledWith('call help failed', 'XX000', 'connection reset')
  })

  it('hides a malformed reply', async () => {
    state.data = { call: { id: 'c1' }, duplicate: false }
    expect(await callHelp(CODE, 'water')).toEqual({ ok: false, error: 'failed' })
  })
})
```

In `tests/unit/actions.test.ts`, change the import to `import { GENERIC_ERROR, fail, parseId, parseQrCode } from '@/lib/actions'` and append:

```ts
describe('parseQrCode', () => {
  it('accepts a code of up to 64 characters', () => {
    expect(parseQrCode('aaaaaaaaaaaaaaaaaaaaaaaaaaaa1001')).toBe('aaaaaaaaaaaaaaaaaaaaaaaaaaaa1001')
    expect(parseQrCode('x'.repeat(64))).toBe('x'.repeat(64))
  })

  it.each(['', 'x'.repeat(65), 42, null, undefined])('refuses %j', (value) => {
    expect(parseQrCode(value)).toBeNull()
  })
})
```

In `tests/unit/order-schemas.test.ts`, change the import to `import { etaSchema, parseOpenTabs, parseTabSnapshot, placedOrderSchema, rejectReasonSchema } from '@/lib/orders/schemas'` and append:

```ts
describe('tab help calls', () => {
  it("reads the tab's help calls", () => {
    const snapshot = parseTabSnapshot({
      now: 'x',
      tab: {
        id: 't1',
        openedAt: 'x',
        orders: [],
        calls: [{ id: 'c1', type: 'water', status: 'claimed', createdAt: 'x', claimedAt: 'x', doneAt: null }],
      },
    })
    expect(snapshot?.tab?.calls[0].status).toBe('claimed')
  })

  it('treats a tab without a calls list as having none', () => {
    expect(parseTabSnapshot({ now: 'x', tab: { id: 't1', openedAt: 'x', orders: [] } })?.tab?.calls).toEqual([])
  })

  it('throws on a call status the app does not know', () => {
    const calls = [{ id: 'c1', type: 'water', status: 'lost', createdAt: 'x', claimedAt: null, doneAt: null }]
    expect(() => parseTabSnapshot({ now: 'x', tab: { id: 't1', openedAt: 'x', orders: [], calls } })).toThrow()
  })
})

describe('order JSON the app refuses', () => {
  it.each([
    ['a negative total', { ...order, total: -1 }],
    ['a fractional total', { ...order, total: 1.5 }],
    ['round 0', { ...order, roundNo: 0 }],
    ['a line with quantity 0', { ...order, items: [{ ...order.items[0], qty: 0 }] }],
    ['a line without a name', { ...order, items: [{ ...order.items[0], nameEn: undefined }] }],
    ['an order without lines', { ...order, items: undefined }],
  ])('refuses %s', (_label, bad) => {
    expect(() => parseTabSnapshot({ now: 'x', tab: { id: 't1', openedAt: 'x', orders: [bad] } })).toThrow()
  })

  it('refuses a placed-order reply without the duplicate flag', () => {
    expect(placedOrderSchema.safeParse({ orderId: 'o1', status: 'placed' }).success).toBe(false)
  })

  it('refuses an open tab without its table label', () => {
    expect(() => parseOpenTabs([{ id: 't1', openedAt: 'x', orders: [order] }])).toThrow()
  })
})
```

In `tests/unit/order-errors.test.ts`, append:

```ts
describe('staffOrderError for help calls, push and closing', () => {
  it.each([
    'call_not_found',
    'call_not_open',
    'call_not_claimed',
    'call_not_yours',
    'call_finished',
    'tab_nothing_to_pay',
    'tab_has_payable_orders',
    'invalid_on_shift',
    'invalid_subscription',
  ])('explains %s', (message) => {
    const text = staffOrderError({ code: 'P0001', message })
    expect(text).toEqual(expect.any(String))
    expect(text).not.toBe(message)
  })
})
```

In `tests/unit/place-order.test.ts`, inside `describe('placeOrder', …)` add:

```ts
  it('treats an over-long code as inactive without placing anything', async () => {
    expect(await placeOrder('a'.repeat(65), REQUEST, [{ itemId: 'lassi', optionIds: [], qty: 1, note: '' }])).toEqual({
      ok: false,
      error: 'inactive',
    })
    expect(state.placeCalls).toEqual([])
  })
```

and replace the `describe('fetchTab', …)` block with:

```ts
describe('fetchTab', () => {
  it('returns the snapshot', async () => {
    state.tab = { now: '2026-01-01T00:00:00Z', tab: null }
    expect(await fetchTab(CODE)).toEqual({ ok: true, snapshot: { now: '2026-01-01T00:00:00Z', tab: null } })
  })

  it('reports an unknown or disabled code as inactive', async () => {
    state.tab = null
    expect(await fetchTab(CODE)).toEqual({ ok: false, reason: 'inactive' })
  })

  it('reports an over-long code as inactive', async () => {
    expect(await fetchTab('a'.repeat(65))).toEqual({ ok: false, reason: 'inactive' })
  })

  it('hides a failed read', async () => {
    state.tabError = { message: 'boom' }
    expect(await fetchTab(CODE)).toEqual({ ok: false, reason: 'failed' })
    expect(console.error).toHaveBeenCalled()
  })
})
```

In `tests/unit/order-status.test.ts`, the tab fixture becomes (the type now has `calls`):

```ts
  const tab = (id: string): TabSnapshot['tab'] => ({ id, openedAt: '2026-11-28T10:00:00.000Z', orders: [order()], calls: [] })
```

- [ ] **Step 2: Run them to verify they fail**

Run: `npm test`
Expected: FAIL — `call-help.test.ts` cannot resolve `@/app/t/[qrCode]/help-actions`; `parseQrCode is not a function`; the fetchTab tests receive `{ ok: false }` without a reason; the `calls` tests get `undefined`; the nine `staffOrderError` cases get `null`. `npx tsc --noEmit` reports `Object literal may only specify known properties, and 'calls' does not exist` in `order-status.test.ts`.

- [ ] **Step 3: Add `parseQrCode`**

Append to `src/lib/actions.ts`:

```ts
/** Real codes are 32 hex characters; anon actions never look up anything longer than this. */
export const MAX_QR_CODE_LENGTH = 64

/** A QR code reaching an anon server action (untrusted): a string of 1–64 characters, or null. */
export function parseQrCode(value: unknown): string | null {
  return typeof value === 'string' && value.length > 0 && value.length <= MAX_QR_CODE_LENGTH ? value : null
}
```

- [ ] **Step 4: Read the calls in the customer tab and extend the error maps**

In `src/lib/orders/schemas.ts`, add the import and replace `customerTabSchema`:

```ts
import { customerCallSchema } from '@/lib/help/schemas'
```

```ts
export const customerTabSchema = z.object({
  id: z.string(),
  openedAt: timestamp,
  orders: z.array(tabOrderSchema),
  // Open and claimed help calls, plus calls done in the last 2 minutes (get_tab_by_qr). Missing = none.
  calls: z.array(customerCallSchema).default([]),
})
```

In `src/lib/orders/errors.ts`, replace the `FetchTabResult` line with:

```ts
/** inactive: the code no longer works (table disabled, code regenerated, restaurant suspended); failed: the read failed. */
export type FetchTabResult = { ok: true; snapshot: TabSnapshot } | { ok: false; reason: 'inactive' | 'failed' }
```

and replace `STAFF_ERRORS` with:

```ts
// The staff RPCs raise these messages.
const STAFF_ERRORS: Record<string, string> = {
  order_not_found: 'Order not found. It may have been removed.',
  tab_not_found: 'Table not found. It may already be closed.',
  item_not_found: 'Dish not found. It may have been deleted.',
  not_allowed: "Your role can't do that.",
  wrong_status: 'Someone already updated this order. The board now shows its latest state.',
  tab_not_open: 'This table is already closed.',
  tab_has_active_orders: 'Serve or reject every order before closing the table.',
  tab_nothing_to_pay: 'Nothing to pay at this table. Use "Close without payment".',
  tab_has_payable_orders: 'This table has orders to pay. Use "Mark paid & close table".',
  invalid_eta: 'Wait time must be 1–180 whole minutes',
  invalid_reason: 'Enter a reason of up to 140 characters',
  invalid_availability: 'Choose sold out or back in stock',
  call_not_found: 'Call not found. It may already be finished.',
  call_not_open: 'Someone is already on this call.',
  call_not_claimed: 'Tap "I\'m on it" before marking the call done.',
  call_not_yours: 'Only the waiter on this call or a manager can mark it done.',
  call_finished: 'This call is already finished.',
  invalid_on_shift: 'Choose on shift or off shift.',
  invalid_subscription: "This phone's notification settings could not be saved. Try again.",
}
```

Create `src/lib/help/errors.ts`:

```ts
import type { CustomerCall } from './schemas'

export type CallHelpError = 'invalid' | 'inactive' | 'too_soon' | 'rate_limited' | 'failed'

export type CallHelpResult = { ok: true; call: CustomerCall } | { ok: false; error: CallHelpError }

// call_help() raises these messages (see 20261129000110_help_call_rpcs.sql).
const CALL_HELP_ERRORS: Record<string, CallHelpError> = {
  invalid_type: 'invalid',
  table_inactive: 'inactive',
  help_too_soon: 'too_soon',
  help_rate_limited: 'rate_limited',
}

/** call_help()'s refusals → what the customer is told. Null for anything unexpected (log it). */
export function callHelpRpcFailure(error: { message: string }): CallHelpError | null {
  return Object.hasOwn(CALL_HELP_ERRORS, error.message) ? CALL_HELP_ERRORS[error.message] : null
}
```

- [ ] **Step 5: Cap the code in the ordering actions and report why a tab read failed**

Replace `src/app/t/[qrCode]/order-actions.ts` with:

```ts
'use server'

import { createClient } from '@/lib/supabase/server'
import { createAdminClient } from '@/lib/supabase/admin'
import { fail, parseId, parseQrCode } from '@/lib/actions'
import { customerMenuSchema } from '@/lib/menu/parse'
import { buildOrder } from '@/lib/orders/build'
import { placeOrderRpcFailure, type FetchTabResult, type PlaceOrderResult } from '@/lib/orders/errors'
import { placedOrderSchema } from '@/lib/orders/schemas'
import { loadTab } from './load'

/**
 * Places the cart as an order for the table behind qrCode. Every price comes from the menu read here,
 * never from the browser: place_order() is executable by the service role only, so this action is the
 * one place that decides what an order costs. The same requestId always returns the same order: a retry
 * after a lost response gets the existing order even if the menu has changed or ordering was paused since,
 * because place_order() looks the request up before it checks anything else (see existingOrderId).
 */
export async function placeOrder(qrCode: string, requestId: string, lines: unknown): Promise<PlaceOrderResult> {
  const code = parseQrCode(qrCode)
  if (!code) return { ok: false, error: 'inactive' }
  const id = parseId(requestId)
  if (!id) return { ok: false, error: 'invalid' }

  const supabase = await createClient()
  const { data, error } = await supabase.rpc('get_menu_by_qr', { p_code: code })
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
  const built = menu.restaurant.orderingPaused ? null : buildOrder(menu, lines)
  if (built && !built.ok && built.reason === 'invalid') return { ok: false, error: 'invalid' }
  if (!built || !built.ok) {
    // Nothing orderable now. A retry of an order that already went through still succeeds.
    const existing = await existingOrderId(code, id)
    if (existing) return { ok: true, orderId: existing }
    if (!built) return { ok: false, error: 'paused' }
    return { ok: false, error: 'lines', problems: built.reason === 'lines' ? built.problems : [] }
  }

  const { data: placed, error: placeError } = await createAdminClient().rpc('place_order', {
    p_code: code,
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

/**
 * The order a retried request already placed, if any. place_order() with no lines returns the existing order
 * for a known request id (duplicate) and otherwise refuses (invalid_lines, ordering_paused, ...), which
 * places nothing. Null for anything but a duplicate.
 */
async function existingOrderId(qrCode: string, requestId: string): Promise<string | null> {
  const { data, error } = await createAdminClient().rpc('place_order', {
    p_code: qrCode,
    p_request_id: requestId,
    p_lines: [],
  })
  if (error) return null
  const result = placedOrderSchema.safeParse(data)
  return result.success && result.data.duplicate ? result.data.orderId : null
}

/** The customer's tab, polled by My table and the Help button. Says whether the code stopped working or the read failed. */
export async function fetchTab(qrCode: string): Promise<FetchTabResult> {
  const code = parseQrCode(qrCode)
  if (!code) return { ok: false, reason: 'inactive' }
  try {
    const snapshot = await loadTab(code)
    return snapshot ? { ok: true, snapshot } : { ok: false, reason: 'inactive' }
  } catch (error) {
    fail('read tab', error instanceof Error ? error : { message: String(error) })
    return { ok: false, reason: 'failed' }
  }
}
```

- [ ] **Step 6: Write `callHelp`**

`src/app/t/[qrCode]/help-actions.ts`:

```ts
'use server'

import { after } from 'next/server'
import { createAdminClient } from '@/lib/supabase/admin'
import { fail, parseQrCode } from '@/lib/actions'
import { callHelpRpcFailure, type CallHelpResult } from '@/lib/help/errors'
import { helpCallResultSchema, helpTypeSchema } from '@/lib/help/schemas'
import { notifyHelpCall } from '@/lib/push/notify'

/**
 * A customer's "Call waiter / Bring the bill / Water" at the table behind qrCode. call_help() is executable by
 * the service role only; it opens the tab if needed, applies the cooldown, and returns the call already open
 * for a repeated tap. Waiters on shift (or the managers) get a push once the response has gone out.
 */
export async function callHelp(qrCode: unknown, type: unknown): Promise<CallHelpResult> {
  const code = parseQrCode(qrCode)
  if (!code) return { ok: false, error: 'inactive' }
  const helpType = helpTypeSchema.safeParse(type)
  if (!helpType.success) return { ok: false, error: 'invalid' }

  const { data, error } = await createAdminClient().rpc('call_help', { p_code: code, p_type: helpType.data })
  if (error) {
    const failure = callHelpRpcFailure(error)
    if (failure) return { ok: false, error: failure }
    fail('call help', error)
    return { ok: false, error: 'failed' }
  }
  const result = helpCallResultSchema.safeParse(data)
  if (!result.success) {
    fail('read help call', { message: result.error.message })
    return { ok: false, error: 'failed' }
  }
  const { call, duplicate, restaurantId, tableLabel } = result.data
  if (!duplicate) {
    after(() => notifyHelpCall({ restaurantId, callId: call.id, tableLabel, type: call.type }))
  }
  return { ok: true, call }
}
```

- [ ] **Step 7: Run the tests, lint and type-check**

Run: `npm test`
Expected: PASS — 31 files, 407 tests (368 + call-help 11, actions 6, order-schemas 11, order-errors 9, place-order 2).

Run: `npm run lint && npx tsc --noEmit`
Expected: no errors. (`tab-view.tsx` still compiles: it only reads `result.ok`; Task 6 rewrites it.)

- [ ] **Step 8: Commit**

```bash
git add src/lib/actions.ts src/lib/help/errors.ts src/lib/orders/schemas.ts src/lib/orders/errors.ts "src/app/t/[qrCode]/order-actions.ts" "src/app/t/[qrCode]/help-actions.ts" tests/unit/call-help.test.ts tests/unit/actions.test.ts tests/unit/order-schemas.test.ts tests/unit/order-errors.test.ts tests/unit/place-order.test.ts tests/unit/order-status.test.ts
git commit -m "feat: add the callHelp action, cap QR codes in anon actions and read help calls with the tab" -m "Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
```

---
### Task 6: Customer Help button, My table announcements, inactive notice and polling backoff

Puts a bilingual floating **Help** button on the menu and My table pages (a native `<dialog>` with Call waiter / Bring the bill / Water) and a persistent live region that reads "Waiter notified" → "On the way" and clears when the call is done. Moves My table's polling into a shared hook that polls fast only while something is in progress, stops and shows the inactive notice when the code stops working, and announces each round's new status.

**Files:**
- Create: `src/lib/help/status.ts`
- Modify: `src/lib/orders/status.ts` (+ `StatusChange`, `statusChanges`, `BUSY_POLL_MS`, `IDLE_POLL_MS`, `nextPollDelay`)
- Modify: `src/lib/i18n.ts` (help and announcement strings)
- Create: `src/app/t/[qrCode]/use-tab-polling.ts`, `src/app/t/[qrCode]/help-button.tsx`, `src/app/t/[qrCode]/menu-help.tsx`
- Modify: `src/app/t/[qrCode]/page.tsx`, `src/app/t/[qrCode]/table/page.tsx`, `src/app/t/[qrCode]/table/tab-view.tsx`
- Modify: `e2e/helpers.ts` (+ `callHelp`)
- Create: `e2e/help-calls.spec.ts`
- Modify: `e2e/live-tables.spec.ts` (bill-settled wait 15 s → 30 s: a settled tab is polled every 20 s)
- Test: `tests/unit/help-status.test.ts` (new), `tests/unit/order-status.test.ts`

**Interfaces:**
- Consumes: `callHelp(qrCode, type): Promise<CallHelpResult>` (Task 5), `fetchTab(qrCode): Promise<FetchTabResult>` with `reason` (Task 5), `CustomerTab.calls` (Task 5), `type CustomerCall`, `HELP_TYPES` (Task 4), `useModalDialog(onClose, opener, options?)` (Plan 3), `applySnapshot`, `ACTIVE_STATUSES`, `type TabViewState` (Plan 3), `loadTab` (Plan 3).
- Produces:
  - `src/lib/help/status.ts`: `isActiveCall(call: Pick<CustomerCall, 'status'>): boolean`, `activeCalls(calls: CustomerCall[]): CustomerCall[]` (open + claimed, oldest first), `mergeCalls(polled: CustomerCall[], sent: CustomerCall[]): CustomerCall[]`.
  - `src/lib/orders/status.ts`: `type StatusChange = { roundNo: number; status: OrderStatus }`, `statusChanges(prev, next): StatusChange[]`, `BUSY_POLL_MS = 5000`, `IDLE_POLL_MS = 20_000`, `nextPollDelay(snapshot: TabSnapshot, pendingCalls: number, idleMs: number | null): number | null`.
  - `useTabPolling(qrCode: string, initial: TabSnapshot, { idleMs }: { idleMs: number | null }): TabPolling` with `TabPolling = { view: TabViewState; calls: CustomerCall[]; failed: boolean; inactive: boolean; changes: StatusChange[]; addSentCall: (call: CustomerCall) => void }`.
  - `HelpButton({ qrCode, lang, calls, onSent })`, `MenuHelp({ qrCode, lang, initial })`.
  - Accessible names: button **Help** (বাংলা: **সাহায্য**), dialog **How can we help?**, choices **Call waiter** / **Bring the bill** / **Water**, live region `role="status"` named **Help requests** with lines like `Call waiter: Waiter notified`, My table announcer `role="status"` named **Order updates**.
  - e2e helper `callHelp(page: Page, choice: 'Call waiter' | 'Bring the bill' | 'Water'): Promise<void>`.

- [ ] **Step 1: Write the failing unit tests**

`tests/unit/help-status.test.ts`:

```ts
import { describe, it, expect } from 'vitest'
import type { CustomerCall } from '@/lib/help/schemas'
import { activeCalls, mergeCalls } from '@/lib/help/status'

function call(id: string, status: CustomerCall['status'], createdAt = '2026-11-29T10:00:00.000Z'): CustomerCall {
  return { id, type: 'waiter', status, createdAt, claimedAt: null, doneAt: null }
}

describe('activeCalls', () => {
  it('keeps open and claimed calls, oldest first', () => {
    const calls = [
      call('c3', 'claimed', '2026-11-29T10:02:00.000Z'),
      call('c1', 'done'),
      call('c2', 'open', '2026-11-29T10:01:00.000Z'),
      call('c4', 'cancelled'),
    ]
    expect(activeCalls(calls).map((c) => c.id)).toEqual(['c2', 'c3'])
  })

  it('is empty when nothing is in progress', () => {
    expect(activeCalls([call('c1', 'done')])).toEqual([])
  })
})

describe('mergeCalls', () => {
  it('shows a call this page just sent until a poll returns it', () => {
    expect(mergeCalls([], [call('c1', 'open')])).toEqual([call('c1', 'open')])
  })

  it('prefers the polled copy of a call', () => {
    expect(mergeCalls([call('c1', 'claimed')], [call('c1', 'open')])).toEqual([call('c1', 'claimed')])
  })
})
```

In `tests/unit/order-status.test.ts`, add `BUSY_POLL_MS`, `IDLE_POLL_MS`, `nextPollDelay` and `statusChanges` to the import from `@/lib/orders/status`, then append:

```ts
describe('statusChanges', () => {
  it('lists the rounds whose status changed', () => {
    const prev = [order({ id: 'o1', roundNo: 1, status: 'placed' }), order({ id: 'o2', roundNo: 2, status: 'accepted' })]
    const next = [order({ id: 'o1', roundNo: 1, status: 'accepted' }), order({ id: 'o2', roundNo: 2, status: 'accepted' })]
    expect(statusChanges(prev, next)).toEqual([{ roundNo: 1, status: 'accepted' }])
  })

  it('does not announce a round that just appeared', () => {
    expect(statusChanges([], [order({ id: 'o1', roundNo: 1, status: 'placed' })])).toEqual([])
  })
})

describe('nextPollDelay', () => {
  const helpCall = (status: 'open' | 'claimed' | 'done') => ({
    id: 'c1',
    type: 'waiter' as const,
    status,
    createdAt: '2026-11-29T10:00:00.000Z',
    claimedAt: null,
    doneAt: null,
  })
  const snap = (orders: TabOrder[], calls: ReturnType<typeof helpCall>[] = []): TabSnapshot => ({
    now: '2026-11-29T10:00:00.000Z',
    tab: { id: 't1', openedAt: '2026-11-29T10:00:00.000Z', orders, calls },
  })
  const noTab: TabSnapshot = { now: '2026-11-29T10:00:00.000Z', tab: null }

  it.each<[string, TabSnapshot, number, number | null, number | null]>([
    ['an order in progress', snap([order({ status: 'accepted' })]), 0, IDLE_POLL_MS, BUSY_POLL_MS],
    ['an open help call', snap([order({ status: 'served' })], [helpCall('open')]), 0, IDLE_POLL_MS, BUSY_POLL_MS],
    ['a call the page just sent', noTab, 1, null, BUSY_POLL_MS],
    ['everything settled', snap([order({ status: 'served' })], [helpCall('done')]), 0, IDLE_POLL_MS, IDLE_POLL_MS],
    ['nothing to follow on the menu page', noTab, 0, null, null],
  ])('%s', (_label, snapshot, pending, idleMs, expected) => {
    expect(nextPollDelay(snapshot, pending, idleMs)).toBe(expected)
  })
})
```

- [ ] **Step 2: Run them to verify they fail**

Run: `npm test -- tests/unit/help-status.test.ts tests/unit/order-status.test.ts`
Expected: FAIL — `Failed to resolve import "@/lib/help/status"`; `statusChanges is not a function`.

- [ ] **Step 3: Write the helpers**

`src/lib/help/status.ts`:

```ts
import type { CustomerCall, HelpStatus } from './schemas'

const ACTIVE: readonly HelpStatus[] = ['open', 'claimed']

/** Still waiting for, or getting, a waiter. */
export function isActiveCall(call: Pick<CustomerCall, 'status'>): boolean {
  return ACTIVE.includes(call.status)
}

function timeOf(iso: string): number {
  const ms = Date.parse(iso)
  return Number.isFinite(ms) ? ms : Infinity
}

/** Oldest first; an unparseable time sorts last; ties by id, so the order never flickers. */
export function oldestFirst<T extends { id: string; createdAt: string }>(a: T, b: T): number {
  const x = timeOf(a.createdAt)
  const y = timeOf(b.createdAt)
  if (x !== y) return x < y ? -1 : 1
  return a.id < b.id ? -1 : a.id > b.id ? 1 : 0
}

/** The calls a customer is still waiting on (open or claimed), oldest first. */
export function activeCalls(calls: CustomerCall[]): CustomerCall[] {
  return calls.filter(isActiveCall).sort(oldestFirst)
}

/** Polled calls plus calls this page just sent that no poll has returned yet. The polled copy wins. */
export function mergeCalls(polled: CustomerCall[], sent: CustomerCall[]): CustomerCall[] {
  const known = new Set(polled.map((call) => call.id))
  return [...polled, ...sent.filter((call) => !known.has(call.id))]
}
```

Append to `src/lib/orders/status.ts` (and add `import { isActiveCall } from '@/lib/help/status'` at the top):

```ts
/** A round whose status changed between two polls (announced to screen readers on My table). */
export type StatusChange = { roundNo: number; status: OrderStatus }

/** Rounds of `next` whose status differs from the same round in `prev`. A round that just appeared is not a change. */
export function statusChanges(
  prev: Pick<TabOrder, 'id' | 'status'>[],
  next: Pick<TabOrder, 'id' | 'roundNo' | 'status'>[],
): StatusChange[] {
  const before = new Map(prev.map((order) => [order.id, order.status]))
  return next
    .filter((order) => before.has(order.id) && before.get(order.id) !== order.status)
    .map(({ roundNo, status }) => ({ roundNo, status }))
}

/** Customer polling: fast while an order or a help call is in progress, slower once everything is settled. */
export const BUSY_POLL_MS = 5000
export const IDLE_POLL_MS = 20_000

/**
 * Milliseconds until the next poll of the customer's tab, or null for "don't poll". Busy while an order is in
 * progress, a help call is open or claimed, or a call this page just sent has not come back from a poll yet;
 * otherwise idleMs (null on the menu page, which only polls for help calls).
 */
export function nextPollDelay(snapshot: TabSnapshot, pendingCalls: number, idleMs: number | null): number | null {
  const tab = snapshot.tab
  const busy =
    pendingCalls > 0 ||
    (tab !== null &&
      (tab.orders.some((order) => ACTIVE_STATUSES.includes(order.status)) || tab.calls.some(isActiveCall)))
  return busy ? BUSY_POLL_MS : idleMs
}
```

- [ ] **Step 4: Run the unit tests**

Run: `npm test -- tests/unit/help-status.test.ts tests/unit/order-status.test.ts`
Expected: PASS (help-status 4, order-status 7 more than before).

- [ ] **Step 5: Add the customer strings**

In `src/lib/i18n.ts`, add to `Dictionary` (after `refreshFailed: string`):

```ts
  // Help
  help: string
  helpTitle: string
  helpWaiter: string
  helpBill: string
  helpWater: string
  helpNotified: string
  helpOnTheWay: string
  helpRequests: string
  helpTooSoon: string
  helpRateLimited: string
  helpInactive: string
  helpFailed: string
  // My table announcements
  orderUpdates: string
  roundNowStatus: (n: number, status: string) => string
  notAccepted: string
```

add to `en` (after `refreshFailed`):

```ts
  help: 'Help',
  helpTitle: 'How can we help?',
  helpWaiter: 'Call waiter',
  helpBill: 'Bring the bill',
  helpWater: 'Water',
  helpNotified: 'Waiter notified',
  helpOnTheWay: 'On the way',
  helpRequests: 'Help requests',
  helpTooSoon: 'Please wait a moment before calling again.',
  helpRateLimited: "You've called several times. A staff member will be with you soon.",
  helpInactive: "This table can't call for help right now. Please ask a staff member.",
  helpFailed: "Couldn't send. Check your connection and try again.",
  orderUpdates: 'Order updates',
  roundNowStatus: (n, status) => `Round ${n}: ${status}`,
  notAccepted: 'Not accepted',
```

and to `bn` (after `refreshFailed`):

```ts
  help: 'সাহায্য',
  helpTitle: 'কীভাবে সাহায্য করতে পারি?',
  helpWaiter: 'ওয়েটার ডাকুন',
  helpBill: 'বিল আনুন',
  helpWater: 'পানি',
  helpNotified: 'ওয়েটারকে জানানো হয়েছে',
  helpOnTheWay: 'আসছেন',
  helpRequests: 'সাহায্যের অনুরোধ',
  helpTooSoon: 'আবার ডাকার আগে একটু অপেক্ষা করুন।',
  helpRateLimited: 'আপনি কয়েকবার ডেকেছেন। একজন কর্মী শিগগিরই আসছেন।',
  helpInactive: 'এই টেবিল থেকে এখন সাহায্য চাওয়া যাচ্ছে না। একজন কর্মীকে বলুন।',
  helpFailed: 'পাঠানো যায়নি। ইন্টারনেট সংযোগ দেখে আবার চেষ্টা করুন।',
  orderUpdates: 'অর্ডারের আপডেট',
  roundNowStatus: (n, status) => `রাউন্ড ${n}: ${status}`,
  notAccepted: 'গ্রহণ করা হয়নি',
```

- [ ] **Step 6: Write the shared polling hook**

`src/app/t/[qrCode]/use-tab-polling.ts`:

```ts
'use client'

import { useEffect, useRef, useState } from 'react'
import type { CustomerCall } from '@/lib/help/schemas'
import { mergeCalls } from '@/lib/help/status'
import type { TabSnapshot } from '@/lib/orders/schemas'
import { applySnapshot, nextPollDelay, statusChanges, type StatusChange, type TabViewState } from '@/lib/orders/status'
import { fetchTab } from './order-actions'

export type TabPolling = {
  view: TabViewState
  /** The tab's help calls, plus calls this page just sent that no poll has returned yet. */
  calls: CustomerCall[]
  failed: boolean
  /** The code stopped working (table disabled, code regenerated, restaurant suspended). Polling has stopped. */
  inactive: boolean
  /** Rounds whose status changed in the latest poll, for the screen-reader announcement. */
  changes: StatusChange[]
  /** Shows a call the customer just made right away and polls for its progress. */
  addSentCall: (call: CustomerCall) => void
}

/**
 * Polls the customer's tab: every 5 s while an order or a help call is in progress, otherwise every idleMs
 * (null = not until the customer calls for help), right away when the page becomes visible again, and never
 * while it is hidden. A poll that started before a call was sent is ignored, so the call never flickers away.
 */
export function useTabPolling(qrCode: string, initial: TabSnapshot, { idleMs }: { idleMs: number | null }): TabPolling {
  const [view, setView] = useState<TabViewState>({ snapshot: initial, offsetMs: 0, settled: false })
  const [sent, setSent] = useState<CustomerCall[]>([])
  const [failed, setFailed] = useState(false)
  const [inactive, setInactive] = useState(false)
  const [changes, setChanges] = useState<StatusChange[]>([])

  const initialRef = useRef(initial)
  const pendingSent = useRef(0)
  const pollNow = useRef<() => void>(() => {})

  useEffect(() => {
    let cancelled = false
    let stopped = false
    let inFlight = false
    let queued = false
    let latestSeq = 0
    let timer: ReturnType<typeof setTimeout> | undefined
    let snapshot = initialRef.current

    // Seed the server-clock offset from the page's own snapshot (after render, from a timer).
    const seed = setTimeout(() => {
      if (!cancelled) setView((prev) => ({ ...prev, offsetMs: applySnapshot(prev, initialRef.current, Date.now()).offsetMs }))
    }, 0)

    function schedule() {
      clearTimeout(timer)
      const delay = nextPollDelay(snapshot, pendingSent.current, idleMs)
      if (delay !== null) timer = setTimeout(() => void poll(), delay)
    }

    async function poll() {
      if (cancelled || stopped) return
      clearTimeout(timer)
      if (document.visibilityState === 'hidden') return // polled again when the page becomes visible
      if (inFlight) {
        queued = true
        return
      }
      inFlight = true
      const seq = ++latestSeq
      try {
        const result = await fetchTab(qrCode)
        if (cancelled || seq !== latestSeq) return
        if (result.ok) {
          const receivedAt = Date.now()
          const found = statusChanges(snapshot.tab?.orders ?? [], result.snapshot.tab?.orders ?? [])
          snapshot = result.snapshot
          pendingSent.current = 0
          setView((prev) => applySnapshot(prev, result.snapshot, receivedAt))
          setSent([])
          if (found.length > 0) setChanges(found)
          setFailed(false)
        } else if (result.reason === 'inactive') {
          stopped = true
          setInactive(true)
        } else {
          setFailed(true)
        }
      } catch {
        if (!cancelled && seq === latestSeq) setFailed(true)
      } finally {
        inFlight = false
        if (!cancelled && !stopped) {
          if (queued) {
            queued = false
            void poll()
          } else {
            schedule()
          }
        }
      }
    }

    pollNow.current = () => {
      latestSeq += 1 // a poll already on its way may predate the call: ignore its answer
      void poll()
    }

    // Right away (this also measures the server clock), unless there is nothing to follow yet.
    if (idleMs !== null || nextPollDelay(snapshot, 0, null) !== null) void poll()

    const onVisible = () => {
      if (document.visibilityState !== 'visible') return
      if (idleMs !== null || nextPollDelay(snapshot, pendingSent.current, null) !== null) void poll()
    }
    document.addEventListener('visibilitychange', onVisible)
    return () => {
      cancelled = true
      clearTimeout(seed)
      clearTimeout(timer)
      document.removeEventListener('visibilitychange', onVisible)
    }
  }, [qrCode, idleMs])

  function addSentCall(call: CustomerCall) {
    pendingSent.current += 1
    setSent((prev) => [...prev.filter((c) => c.id !== call.id), call])
    pollNow.current()
  }

  return { view, calls: mergeCalls(view.snapshot.tab?.calls ?? [], sent), failed, inactive, changes, addSentCall }
}
```

- [ ] **Step 7: Write the Help button**

`src/app/t/[qrCode]/help-button.tsx`:

```tsx
'use client'

import { useState } from 'react'
import { dictionaries, type Dictionary, type Lang } from '@/lib/i18n'
import type { CallHelpError } from '@/lib/help/errors'
import { HELP_TYPES, type CustomerCall, type HelpType } from '@/lib/help/schemas'
import { activeCalls } from '@/lib/help/status'
import { callHelp } from './help-actions'
import { useModalDialog } from './use-modal-dialog'

type Props = {
  qrCode: string
  lang: Lang
  /** The tab's calls, including ones this page just sent. */
  calls: CustomerCall[]
  /** A call went through (new or already open): show it and poll. */
  onSent: (call: CustomerCall) => void
}

function typeText(t: Dictionary, type: HelpType): string {
  switch (type) {
    case 'waiter':
      return t.helpWaiter
    case 'bill':
      return t.helpBill
    case 'water':
      return t.helpWater
  }
}

function errorText(t: Dictionary, error: CallHelpError | 'network'): string {
  switch (error) {
    case 'too_soon':
      return t.helpTooSoon
    case 'rate_limited':
      return t.helpRateLimited
    case 'inactive':
      return t.helpInactive
    case 'invalid':
    case 'failed':
    case 'network':
      return t.helpFailed
  }
}

/** The floating Help button, its three choices, and a live region that follows each call. */
export function HelpButton({ qrCode, lang, calls, onSent }: Props) {
  const t = dictionaries[lang]
  const [open, setOpen] = useState(false)
  // iOS Safari does not focus buttons on tap, so remember what opened the dialog explicitly.
  const [opener, setOpener] = useState<HTMLElement | null>(null)
  const active = activeCalls(calls)

  return (
    <>
      <div className="pointer-events-none fixed inset-x-0 bottom-24 z-20 mx-auto flex max-w-2xl flex-col items-end gap-2 px-4">
        {/* A live region must exist before its text changes to be announced, so it is always rendered. */}
        <div role="status" aria-label={t.helpRequests} className="flex flex-col items-end gap-1">
          {active.map((call) => (
            <p key={call.id} className="rounded-full bg-sky-800 px-3 py-1 text-sm text-white shadow">
              {typeText(t, call.type)}: {call.status === 'claimed' ? t.helpOnTheWay : t.helpNotified}
            </p>
          ))}
        </div>
        <button
          type="button"
          className="btn pointer-events-auto rounded-full shadow-lg"
          onClick={(event) => {
            setOpener(event.currentTarget)
            setOpen(true)
          }}
        >
          {t.help}
        </button>
      </div>
      {open && (
        <HelpDialog qrCode={qrCode} lang={lang} opener={opener} onClose={() => setOpen(false)} onSent={onSent} />
      )}
    </>
  )
}

type DialogProps = {
  qrCode: string
  lang: Lang
  opener: HTMLElement | null
  onClose: () => void
  onSent: (call: CustomerCall) => void
}

function HelpDialog({ qrCode, lang, opener, onClose, onSent }: DialogProps) {
  const t = dictionaries[lang]
  const modal = useModalDialog(onClose, opener)
  const [sending, setSending] = useState<HelpType | null>(null)
  const [error, setError] = useState<CallHelpError | 'network' | null>(null)

  async function send(type: HelpType) {
    setSending(type)
    setError(null)
    let result: Awaited<ReturnType<typeof callHelp>>
    try {
      result = await callHelp(qrCode, type)
    } catch {
      setSending(null)
      setError('network')
      return
    }
    if (result.ok) {
      onSent(result.call)
      onClose()
      return
    }
    setSending(null)
    setError(result.error)
  }

  return (
    <dialog
      {...modal}
      aria-labelledby="help-title"
      className="fixed inset-0 z-30 m-0 h-full max-h-none w-full max-w-none hidden items-end justify-center bg-black/40 p-0 backdrop:bg-transparent open:flex sm:items-center"
    >
      <div className="w-full max-w-lg rounded-t-2xl bg-background p-4 text-foreground sm:rounded-2xl">
        <div className="flex items-start gap-3">
          <h2 id="help-title" className="flex-1 text-xl font-semibold">{t.helpTitle}</h2>
          <button type="button" onClick={onClose} aria-label={t.close} className="px-2 text-2xl leading-none">
            ×
          </button>
        </div>
        <div className="mt-4 grid gap-2">
          {HELP_TYPES.map((type) => (
            <button
              key={type}
              type="button"
              disabled={sending !== null}
              onClick={() => void send(type)}
              className="btn justify-center py-3 text-base"
            >
              {typeText(t, type)}
            </button>
          ))}
        </div>
        {error && (
          <p role="alert" className="mt-3 text-sm text-red-700">
            {errorText(t, error)}
          </p>
        )}
      </div>
    </dialog>
  )
}
```

`src/app/t/[qrCode]/menu-help.tsx`:

```tsx
'use client'

import type { Lang } from '@/lib/i18n'
import type { TabSnapshot } from '@/lib/orders/schemas'
import { HelpButton } from './help-button'
import { useTabPolling } from './use-tab-polling'

/** Help on the menu page. Polls the tab only while a call is open or claimed (My table polls on its own). */
export function MenuHelp({ qrCode, lang, initial }: { qrCode: string; lang: Lang; initial: TabSnapshot }) {
  const polling = useTabPolling(qrCode, initial, { idleMs: null })
  if (polling.inactive) return null
  return <HelpButton qrCode={qrCode} lang={lang} calls={polling.calls} onSent={polling.addSentCall} />
}
```

- [ ] **Step 8: Put Help on both pages; announce rounds; show the inactive notice**

Replace `src/app/t/[qrCode]/page.tsx` with:

```tsx
import type { Metadata } from 'next'
import { Notice } from '@/components/notice'
import { dictionaries } from '@/lib/i18n'
import { getLang } from '@/lib/i18n-server'
import { CustomerHeader } from './customer-header'
import { MenuView } from './menu-view'
import { MenuHelp } from './menu-help'
import { loadCustomerMenu, loadTab } from './load'

// Table pages are reached by scanning a QR code; they must never show up in search results.
export const metadata: Metadata = {
  title: 'Menu',
  robots: { index: false, follow: false },
}

export default async function CustomerTablePage({ params }: { params: Promise<{ qrCode: string }> }) {
  const { qrCode } = await params
  const lang = await getLang()
  const t = dictionaries[lang]
  const [loaded, snapshot] = await Promise.all([loadCustomerMenu(qrCode, lang), loadTab(qrCode)])
  if (loaded.kind === 'notice') return <Notice title={loaded.title} body={loaded.body} lang={lang} />

  const { menu } = loaded
  return (
    <main lang={lang} className="mx-auto max-w-2xl pb-40">
      <CustomerHeader menu={menu} lang={lang} link={{ href: `/t/${qrCode}/table`, label: t.myTable }} />
      {menu.restaurant.orderingPaused && (
        <p role="status" className="mx-4 rounded-md bg-amber-50 p-3 text-sm text-amber-900">
          {t.pausedBanner}
        </p>
      )}
      <MenuView menu={menu} lang={lang} qrCode={qrCode} />
      {snapshot && <MenuHelp qrCode={qrCode} lang={lang} initial={snapshot} />}
    </main>
  )
}
```

In `src/app/t/[qrCode]/table/page.tsx`, change `<main lang={lang} className="mx-auto max-w-2xl pb-10">` to `<main lang={lang} className="mx-auto max-w-2xl pb-40">` (room for the floating Help button).

Replace `src/app/t/[qrCode]/table/tab-view.tsx` with:

```tsx
'use client'

import Link from 'next/link'
import { dictionaries, localized, type Dictionary, type Lang } from '@/lib/i18n'
import { formatTaka } from '@/lib/money'
import type { OrderStatus, TabOrder, TabSnapshot } from '@/lib/orders/schemas'
import { IDLE_POLL_MS, PROGRESS_STEPS, formatCountdown, progressIndex, remainingMs, tabTotal } from '@/lib/orders/status'
import { useNow } from '@/lib/use-now'
import { HelpButton } from '../help-button'
import { useTabPolling } from '../use-tab-polling'

type Props = { qrCode: string; lang: Lang; initial: TabSnapshot }

/** The customer's words for an order's status, as announced when a round changes. */
function statusText(t: Dictionary, status: OrderStatus): string {
  switch (status) {
    case 'pending_confirm':
      return t.waitingForConfirm
    case 'placed':
      return t.stepPlaced
    case 'accepted':
      return t.stepPreparing
    case 'ready':
      return t.stepReady
    case 'served':
      return t.stepServed
    case 'rejected':
      return t.notAccepted
  }
}

/** Every round of this table's tab, kept current by polling (every 5 s while anything is in progress). */
export function TabView({ qrCode, lang, initial }: Props) {
  const t = dictionaries[lang]
  const { view, calls, failed, inactive, changes, addSentCall } = useTabPolling(qrCode, initial, { idleMs: IDLE_POLL_MS })
  const now = useNow(1000)
  const tab = view.snapshot.tab
  const serverNow = now === null ? null : now + view.offsetMs

  if (inactive) {
    return (
      <section aria-labelledby="my-table-heading" className="space-y-4 px-4">
        <h2 id="my-table-heading" className="text-xl font-semibold">{t.myTable}</h2>
        <div role="alert" className="rounded-md bg-amber-50 p-3 text-amber-900">
          <p className="font-semibold">{t.codeInactive}</p>
          <p>{t.askStaff}</p>
        </div>
      </section>
    )
  }

  return (
    <section aria-labelledby="my-table-heading" className="space-y-4 px-4">
      <h2 id="my-table-heading" className="text-xl font-semibold">{t.myTable}</h2>
      {/* Always rendered so screen readers announce each round's new status. */}
      <p role="status" aria-label={t.orderUpdates} className="sr-only">
        {changes.map((change) => t.roundNowStatus(change.roundNo, statusText(t, change.status))).join('. ')}
      </p>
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
      <HelpButton qrCode={qrCode} lang={lang} calls={calls} onSent={addSentCall} />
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

- [ ] **Step 9: Run unit tests, lint and type-check**

Run: `npm test && npm run lint && npx tsc --noEmit`
Expected: PASS — 32 files, 418 tests (407 + help-status 4, order-status 7); no lint or type errors (`i18n.test.ts` checks the new Bangla strings automatically).

- [ ] **Step 10: Write the e2e test**

Append to `e2e/helpers.ts`:

```ts
/** On a customer page: Help → one of the three choices; waits for the dialog to close (the call went through). */
export async function callHelp(page: Page, choice: 'Call waiter' | 'Bring the bill' | 'Water') {
  await page.getByRole('button', { name: 'Help', exact: true }).click()
  const dialog = page.getByRole('dialog', { name: 'How can we help?' })
  await dialog.getByRole('button', { name: choice, exact: true }).click()
  await expect(dialog).toHaveCount(0)
}
```

`e2e/help-calls.spec.ts`:

```ts
import { test, expect, type BrowserContext, type Page } from '@playwright/test'
import { callHelp, setUpOrderingRestaurant } from './helpers'

// One restaurant for the whole file (sign-ups are rate limited); each test uses its own table.
test.describe.configure({ mode: 'serial' })
test.setTimeout(120_000)

let managerContext: BrowserContext
let manager: Page
let tables: string[]

test.beforeAll(async ({ browser }) => {
  test.setTimeout(240_000)
  managerContext = await browser.newContext()
  manager = await managerContext.newPage()
  tables = await setUpOrderingRestaurant(manager, 'Help Cafe', 3)
})

test.afterAll(async () => {
  await managerContext.close()
})

test('a customer calls for help from the menu; another call within 20 seconds is refused', async ({ page }) => {
  await page.goto(tables[1])
  await callHelp(page, 'Bring the bill')
  const status = page.getByRole('status', { name: 'Help requests' })
  await expect(status).toHaveText('Bring the bill: Waiter notified')

  await page.getByRole('button', { name: 'Help', exact: true }).click()
  const dialog = page.getByRole('dialog', { name: 'How can we help?' })
  await dialog.getByRole('button', { name: 'Water', exact: true }).click()
  await expect(dialog.getByRole('alert')).toHaveText('Please wait a moment before calling again.')
  await dialog.getByRole('button', { name: 'Close' }).click()
  await expect(dialog).toHaveCount(0)

  // Asking for the bill again is not a new call: it gets the one already open.
  await callHelp(page, 'Bring the bill')
  await expect(status).toHaveText('Bring the bill: Waiter notified')

  // My table has the same button and shows the same call on a tab with no orders.
  await page.goto(`${tables[1]}/table`)
  await expect(page.getByRole('status', { name: 'Help requests' })).toHaveText('Bring the bill: Waiter notified')
  await expect(page.getByText('No orders yet.')).toBeVisible()
})
```

In `e2e/live-tables.spec.ts`, a served (settled) tab is now polled every 20 s, so change

```ts
  await expect(page.getByText('Your bill is settled. Thank you!')).toBeVisible({ timeout: 15_000 })
```

to

```ts
  await expect(page.getByText('Your bill is settled. Thank you!')).toBeVisible({ timeout: 30_000 })
```

- [ ] **Step 11: Run the customer-facing e2e specs**

Run: `npm run test:e2e -- e2e/help-calls.spec.ts e2e/customer-menu.spec.ts e2e/checkout.spec.ts e2e/kitchen.spec.ts e2e/live-tables.spec.ts --workers=1`
Expected: 18 passed (help-calls 1, customer-menu 7, checkout 3, kitchen 4, live-tables 3).

- [ ] **Step 12: Commit**

```bash
git add src/lib/help/status.ts src/lib/orders/status.ts src/lib/i18n.ts "src/app/t/[qrCode]" tests/unit/help-status.test.ts tests/unit/order-status.test.ts e2e/helpers.ts e2e/help-calls.spec.ts e2e/live-tables.spec.ts
git commit -m "feat: add the customer Help button with live status, round announcements and polling backoff" -m "Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
```

---
### Task 7: Waiter calls panel, on-shift toggle, shared chime and live-update fixes

Adds a live **Calls** panel at the top of `/app/live` ("I'm on it", "Done", table, request, age, an **Escalated** badge), the waiter's **On shift** switch in the staff header, and moves the kitchen chime into a shared hook that survives browsers without Web Audio. `LiveUpdates` learns `help_calls` and `menu_items` (inserts and updates only) and shows `CLOSED` as "Reconnecting…".

**Files:**
- Modify: `src/lib/help/status.ts` (+ `sortStaffCalls`, `callChimeKeys`)
- Create: `src/lib/help/load.ts`
- Modify: `src/lib/auth/staff.ts` (`CurrentStaff.onShift`)
- Create: `src/app/app/help/actions.ts`
- Create: `src/app/app/use-chime.ts`, `src/app/app/chime-button.tsx`; Delete: `src/app/app/kitchen/use-order-chime.ts`
- Modify: `src/app/app/kitchen/kitchen-board.tsx`, `src/app/app/kitchen/page.tsx`
- Modify: `src/app/app/live-updates.tsx`
- Create: `src/app/app/live/help-calls-panel.tsx`; Modify: `src/app/app/live/page.tsx`
- Create: `src/app/app/on-shift-toggle.tsx`; Modify: `src/app/app/layout.tsx`, `src/app/app/page.tsx`
- Test: `tests/unit/help-status.test.ts`, `tests/unit/help-actions.test.ts` (new)
- Modify: `e2e/help-calls.spec.ts`

**Interfaces:**
- Consumes: `claim_help_call`, `complete_help_call`, `set_my_on_shift`, `get_active_help_calls` (Task 2); `parseStaffCalls`, `type StaffCall`, `STAFF_HELP_LABEL` (Task 4); `oldestFirst` (Task 6); `staffOrderError` messages (Task 5); `OrderActionButton({ action, label, className? })`, `newArrivals`, `elapsedMinutes`, `useNow` (Plan 3).
- Produces:
  - `sortStaffCalls(calls: StaffCall[]): StaffCall[]` (open before claimed; escalated first; oldest first), `callChimeKeys(calls: StaffCall[]): string[]` (`<id>:<escalationCount>` of open calls).
  - `loadActiveCalls(supabase, restaurantId): Promise<StaffCall[]>`.
  - `CurrentStaff.onShift: boolean`.
  - Server actions (`src/app/app/help/actions.ts`): `claimHelpCall(callId: string, _prev: FormState, _form: FormData): Promise<FormState>`, `completeHelpCall(callId, _prev, _form): Promise<FormState>`, `setOnShift(onShift: boolean, _prev: FormState, _form: FormData): Promise<FormState>`.
  - `useArrivalChime(keys: string[]): Chime` with `type Chime = { enabled: boolean; unavailable: boolean; toggle: () => void }`; `ChimeButton({ chime })`.
  - `type LiveTable = 'orders' | 'table_sessions' | 'help_calls' | 'menu_items'`.
  - `HelpCallsPanel({ calls, staffId, isManager, onShift })`: region **Help calls**, heading `Calls (n)`, one article per call named `Table <label>: <STAFF_HELP_LABEL>` with buttons **I'm on it** / **Done**, texts `You are on it` / `<name> is on it`, badge **Escalated**.
  - `OnShiftToggle({ onShift })`: header button **On shift** with `aria-pressed`.

- [ ] **Step 1: Write the failing unit tests**

Append to `tests/unit/help-status.test.ts` (and add `callChimeKeys`, `sortStaffCalls` to its `@/lib/help/status` import, plus `import type { StaffCall } from '@/lib/help/schemas'`):

```ts
function staffCall(id: string, status: 'open' | 'claimed', minute: number, escalationCount = 0): StaffCall {
  return {
    id,
    tableLabel: 'T1',
    type: 'waiter',
    status,
    createdAt: `2026-11-29T10:${String(minute).padStart(2, '0')}:00.000Z`,
    claimedAt: status === 'claimed' ? '2026-11-29T10:10:00.000Z' : null,
    claimedBy: status === 'claimed' ? 's1' : null,
    claimedByName: status === 'claimed' ? 'Wasi' : null,
    escalatedAt: escalationCount > 0 ? '2026-11-29T10:12:00.000Z' : null,
    escalationCount,
  }
}

describe('sortStaffCalls', () => {
  it('puts escalated open calls first, then other open calls, then claimed ones, oldest first', () => {
    const calls = [
      staffCall('claimed-old', 'claimed', 0),
      staffCall('open-new', 'open', 5),
      staffCall('open-old', 'open', 1),
      staffCall('escalated', 'open', 3, 1),
    ]
    expect(sortStaffCalls(calls).map((c) => c.id)).toEqual(['escalated', 'open-old', 'open-new', 'claimed-old'])
  })
})

describe('callChimeKeys', () => {
  it('changes for a new open call and for every escalation, not for claimed calls', () => {
    expect(
      callChimeKeys([staffCall('c1', 'open', 0), staffCall('c2', 'open', 1, 2), staffCall('c3', 'claimed', 2)]),
    ).toEqual(['c1:0', 'c2:2'])
  })
})
```

`tests/unit/help-actions.test.ts`:

```ts
import { describe, it, expect, vi, beforeEach } from 'vitest'

const state = vi.hoisted(() => ({
  rpc: [] as { fn: string; args: Record<string, unknown> }[],
  error: null as { code?: string; message: string } | null,
  revalidated: [] as string[],
  roles: [] as unknown[],
}))

vi.mock('next/cache', () => ({
  revalidatePath: (path: string) => {
    state.revalidated.push(path)
  },
}))
vi.mock('@/lib/auth/staff', () => ({
  requireStaff: async (roles?: unknown) => {
    state.roles.push(roles)
    return { staffId: 's1', restaurantId: 'r1', role: 'waiter' }
  },
}))
vi.mock('@/lib/supabase/server', () => ({
  createClient: async () => ({
    rpc: async (fn: string, args: Record<string, unknown>) => {
      state.rpc.push({ fn, args })
      return { data: null, error: state.error }
    },
  }),
}))

import { claimHelpCall, completeHelpCall, setOnShift } from '@/app/app/help/actions'

const CALL = '0d3f8a52-6b1e-4c1a-9f3e-2b8c5d7e9a10'
const form = new FormData()

beforeEach(() => {
  state.rpc = []
  state.error = null
  state.revalidated = []
  state.roles = []
  vi.spyOn(console, 'error').mockImplementation(() => {})
})

describe('help call actions', () => {
  it('lets a waiter or manager take a call and refreshes the screens that list calls', async () => {
    expect(await claimHelpCall(CALL, {}, form)).toEqual({})
    expect(state.roles).toEqual([['waiter', 'manager']])
    expect(state.rpc).toEqual([{ fn: 'claim_help_call', args: { p_call_id: CALL } }])
    expect(state.revalidated).toEqual(['/app/live', '/app/overview'])
  })

  it('says when someone else took the call first', async () => {
    state.error = { code: 'P0001', message: 'call_not_open' }
    expect(await claimHelpCall(CALL, {}, form)).toEqual({ error: 'Someone is already on this call.' })
  })

  it('refuses a malformed id without calling the database', async () => {
    expect(await claimHelpCall('nope', {}, form)).toEqual({ error: 'Call not found. It may already be finished.' })
    expect(state.rpc).toEqual([])
  })

  it('marks a call done', async () => {
    expect(await completeHelpCall(CALL, {}, form)).toEqual({})
    expect(state.rpc).toEqual([{ fn: 'complete_help_call', args: { p_call_id: CALL } }])
  })

  it('switches the signed-in staff member on shift', async () => {
    expect(await setOnShift(true, {}, form)).toEqual({})
    expect(state.rpc).toEqual([{ fn: 'set_my_on_shift', args: { p_on_shift: true } }])
    expect(state.revalidated).toEqual(['/app'])
  })

  it('refuses anything but on or off', async () => {
    expect(await setOnShift('yes' as unknown as boolean, {}, form)).toEqual({ error: 'Choose on shift or off shift.' })
    expect(state.rpc).toEqual([])
  })
})
```

- [ ] **Step 2: Run them to verify they fail**

Run: `npm test -- tests/unit/help-status.test.ts tests/unit/help-actions.test.ts`
Expected: FAIL — `sortStaffCalls is not a function`; cannot resolve `@/app/app/help/actions`.

- [ ] **Step 3: Write the helpers, loader and actions**

Append to `src/lib/help/status.ts` (and change its import to `import type { CustomerCall, HelpStatus, StaffCall } from './schemas'`):

```ts
/** Staff list order: open calls first (escalated ones before the rest), then claimed ones; oldest first. */
export function sortStaffCalls(calls: StaffCall[]): StaffCall[] {
  const rank = (call: StaffCall) => (call.status === 'open' ? 0 : 1)
  return [...calls].sort(
    (a, b) => rank(a) - rank(b) || b.escalationCount - a.escalationCount || oldestFirst(a, b),
  )
}

/** Keys that are new whenever a call needs attention: a new open call, or another escalation of one. */
export function callChimeKeys(calls: StaffCall[]): string[] {
  return calls.filter((call) => call.status === 'open').map((call) => `${call.id}:${call.escalationCount}`)
}
```

`src/lib/help/load.ts`:

```ts
import type { createClient } from '@/lib/supabase/server'
import { parseStaffCalls, type StaffCall } from './schemas'

type Client = Awaited<ReturnType<typeof createClient>>

/** A restaurant's open and claimed help calls, read with the staff member's own session (RLS decides). */
export async function loadActiveCalls(supabase: Client, restaurantId: string): Promise<StaffCall[]> {
  const { data, error } = await supabase.rpc('get_active_help_calls', { p_restaurant_id: restaurantId })
  if (error) throw error
  return parseStaffCalls(data)
}
```

`src/app/app/help/actions.ts`:

```ts
'use server'

import { revalidatePath } from 'next/cache'
import { requireStaff } from '@/lib/auth/staff'
import { createClient } from '@/lib/supabase/server'
import { fail, parseId } from '@/lib/actions'
import type { FormState } from '@/lib/forms'
import { staffOrderError } from '@/lib/orders/errors'

const CALL_NOT_FOUND = 'Call not found. It may already be finished.'

type RpcCall = PromiseLike<{ error: { code?: string; message: string } | null }>

/** Runs one help-call RPC and re-renders the screens that list calls (the current one in this response). */
async function run(context: string, call: RpcCall): Promise<FormState> {
  const { error } = await call
  revalidatePath('/app/live')
  revalidatePath('/app/overview')
  if (error) return { error: staffOrderError(error) ?? fail(context, error) }
  return {}
}

// useActionState passes (prev, formData) after the bound arguments; both are unused here
/* eslint-disable-next-line @typescript-eslint/no-unused-vars */
export async function claimHelpCall(callId: string, _prev: FormState, _form: FormData): Promise<FormState> {
  await requireStaff(['waiter', 'manager'])
  const id = parseId(callId)
  if (!id) return { error: CALL_NOT_FOUND }
  const supabase = await createClient()
  return run('claim help call', supabase.rpc('claim_help_call', { p_call_id: id }))
}

/* eslint-disable-next-line @typescript-eslint/no-unused-vars */
export async function completeHelpCall(callId: string, _prev: FormState, _form: FormData): Promise<FormState> {
  await requireStaff(['waiter', 'manager'])
  const id = parseId(callId)
  if (!id) return { error: CALL_NOT_FOUND }
  const supabase = await createClient()
  return run('complete help call', supabase.rpc('complete_help_call', { p_call_id: id }))
}

/* eslint-disable-next-line @typescript-eslint/no-unused-vars */
export async function setOnShift(onShift: boolean, _prev: FormState, _form: FormData): Promise<FormState> {
  await requireStaff()
  if (typeof onShift !== 'boolean') return { error: 'Choose on shift or off shift.' }
  const supabase = await createClient()
  const { error } = await supabase.rpc('set_my_on_shift', { p_on_shift: onShift })
  if (error) return { error: staffOrderError(error) ?? fail('set on shift', error) }
  revalidatePath('/app', 'layout')
  return {}
}
```

In `src/lib/auth/staff.ts`, add `onShift: boolean` to `CurrentStaff` (after `mustChangePassword: boolean`), add `on_shift` to the `loadStaffRow` select:

```ts
    .select('id, name, role, active, must_change_password, on_shift, restaurant_id, restaurants(name, logo_path)')
```

and return it from `getCurrentStaff` (after `mustChangePassword: row.must_change_password,`):

```ts
    onShift: row.on_shift,
```

- [ ] **Step 4: Run the unit tests**

Run: `npm test -- tests/unit/help-status.test.ts tests/unit/help-actions.test.ts tests/unit/require-staff.test.ts`
Expected: PASS.

- [ ] **Step 5: Share the chime and harden it**

`src/app/app/use-chime.ts`:

```ts
import { useEffect, useRef, useState } from 'react'
import { newArrivals } from '@/lib/orders/status'

type AudioContextConstructor = new () => AudioContext

/** A new AudioContext, or null where Web Audio is missing or refuses to start (older iOS Safari only has webkitAudioContext). */
function createAudioContext(): AudioContext | null {
  try {
    const scope = window as typeof window & { webkitAudioContext?: AudioContextConstructor }
    const Context: AudioContextConstructor | undefined = scope.AudioContext ?? scope.webkitAudioContext
    return Context ? new Context() : null
  } catch {
    return null
  }
}

/** A short two-note chime. If the browser refuses to play it, the screen still shows what arrived. */
function chime(context: AudioContext) {
  try {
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
  } catch {
    // A closed or suspended context: no sound this time.
  }
}

export type Chime = { enabled: boolean; unavailable: boolean; toggle: () => void }

/**
 * Chimes when a key appears that was not there before (a new order id, a new call, another escalation).
 * Browsers only allow audio after a user gesture, so sound starts off and "Enable sound" creates the
 * AudioContext (and plays one chime to confirm it works).
 */
export function useArrivalChime(keys: string[]): Chime {
  const [enabled, setEnabled] = useState(false)
  const [unavailable, setUnavailable] = useState(false)
  const audio = useRef<AudioContext | null>(null)
  const seen = useRef<Set<string> | null>(null)
  const joined = keys.join(' ')

  useEffect(() => {
    const current = joined ? joined.split(' ') : []
    const fresh = newArrivals(seen.current, current)
    seen.current = new Set([...(seen.current ?? []), ...current])
    if (fresh.length > 0 && enabled && audio.current) chime(audio.current)
  }, [joined, enabled])

  function toggle() {
    if (!enabled) {
      audio.current ??= createAudioContext()
      if (!audio.current) {
        setUnavailable(true)
        return
      }
      void audio.current.resume().catch(() => undefined)
      chime(audio.current)
    }
    setEnabled(!enabled)
  }

  return { enabled, unavailable, toggle }
}
```

`src/app/app/chime-button.tsx`:

```tsx
'use client'

import type { Chime } from './use-chime'

export function ChimeButton({ chime }: { chime: Chime }) {
  if (chime.unavailable) {
    return <p className="text-sm text-neutral-600">Sound isn&apos;t available in this browser.</p>
  }
  return (
    <button type="button" aria-pressed={chime.enabled} onClick={chime.toggle} className="btn-secondary">
      {chime.enabled ? 'Sound on' : 'Enable sound'}
    </button>
  )
}
```

Delete the kitchen's own copy: `git rm src/app/app/kitchen/use-order-chime.ts`.

In `src/app/app/kitchen/kitchen-board.tsx`, replace `import { useOrderChime } from './use-order-chime'` with:

```tsx
import { ChimeButton } from '../chime-button'
import { useArrivalChime } from '../use-chime'
```

and replace the first lines of `KitchenBoard`'s body and its sound button:

```tsx
export function KitchenBoard({ columns, defaultEta }: Props) {
  const now = useNow(15_000)
  const chime = useArrivalChime(columns.new.map((ticket) => ticket.id))

  return (
    <div className="space-y-4">
      <ChimeButton chime={chime} />
```

(the rest of the component is unchanged).

In `src/app/app/kitchen/page.tsx`, the kitchen also follows dishes changed from the menu page:

```tsx
        <LiveUpdates restaurantId={staff.restaurantId} tables={['orders', 'menu_items']} />
```

- [ ] **Step 6: Teach `LiveUpdates` the new tables and the CLOSED state**

Replace `src/app/app/live-updates.tsx` with:

```tsx
'use client'

import { useRouter } from 'next/navigation'
import { useEffect, useState } from 'react'
import { createBrowserSupabase } from '@/lib/supabase/browser'

export type LiveTable = 'orders' | 'table_sessions' | 'help_calls' | 'menu_items'

type Status = 'connecting' | 'live' | 'offline'

const LABEL: Record<Status, string> = { connecting: 'Connecting…', live: 'Live', offline: 'Reconnecting…' }
const FALLBACK_MS = 30_000

// menu_items rows are hard-deleted (deleteDish), and Realtime filters DELETE events neither by RLS nor by
// column, so for dishes only inserts and updates are subscribed. The other tables are never hard-deleted.
const INSERTS_AND_UPDATES_ONLY: ReadonlySet<LiveTable> = new Set(['menu_items'])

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
    let cancelled = false
    let pending: ReturnType<typeof setTimeout> | undefined
    // A new order writes several rows at once: refresh once for the burst. Every trigger goes through here.
    const refresh = () => {
      if (cancelled) return
      clearTimeout(pending)
      pending = setTimeout(() => {
        if (!cancelled) router.refresh()
      }, 250)
    }

    // A topic of its own per mount, so a fast remount never reuses a channel that is still leaving.
    const topic = `staff-live:${restaurantId}:${watched}:${Math.random().toString(36).slice(2)}`
    const channel = supabase.channel(topic, {
      config: { postgres_changes_options: { wait: true } },
    })
    for (const table of watched.split(',') as LiveTable[]) {
      const filter = `restaurant_id=eq.${restaurantId}`
      if (INSERTS_AND_UPDATES_ONLY.has(table)) {
        channel.on('postgres_changes', { event: 'INSERT', schema: 'public', table, filter }, refresh)
        channel.on('postgres_changes', { event: 'UPDATE', schema: 'public', table, filter }, refresh)
      } else {
        channel.on('postgres_changes', { event: '*', schema: 'public', table, filter }, refresh)
      }
    }
    channel.subscribe((state) => {
      if (cancelled) return
      if (state === 'SUBSCRIBED') {
        setStatus('live')
        refresh() // catch up on anything that changed while (re)connecting
      } else {
        setStatus('offline') // CHANNEL_ERROR, TIMED_OUT and CLOSED all mean the client is trying again
      }
    })

    // Fallbacks for a socket that drops silently: on focus and every 30 s.
    const onVisible = () => {
      if (document.visibilityState === 'visible') refresh()
    }
    document.addEventListener('visibilitychange', onVisible)
    const interval = setInterval(onVisible, FALLBACK_MS)

    return () => {
      cancelled = true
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

- [ ] **Step 7: Build the calls panel and put it on live tables**

`src/app/app/live/help-calls-panel.tsx`:

```tsx
'use client'

import { STAFF_HELP_LABEL, type StaffCall } from '@/lib/help/schemas'
import { callChimeKeys, sortStaffCalls } from '@/lib/help/status'
import { elapsedMinutes } from '@/lib/orders/status'
import { useNow } from '@/lib/use-now'
import { ChimeButton } from '../chime-button'
import { claimHelpCall, completeHelpCall } from '../help/actions'
import { OrderActionButton } from '../orders/order-action-button'
import { useArrivalChime } from '../use-chime'

type Props = { calls: StaffCall[]; staffId: string; isManager: boolean; onShift: boolean }

/** Customers' help calls, live: "I'm on it" takes one (the first tap wins), "Done" finishes it. */
export function HelpCallsPanel({ calls, staffId, isManager, onShift }: Props) {
  const now = useNow(15_000)
  const chime = useArrivalChime(callChimeKeys(calls))
  const sorted = sortStaffCalls(calls)

  return (
    <section aria-label="Help calls" className="space-y-3 rounded-lg border p-4">
      <div className="flex flex-wrap items-center gap-3">
        <h2 className="text-lg font-semibold">Calls ({calls.length})</h2>
        <ChimeButton chime={chime} />
      </div>
      {!isManager && !onShift && (
        <p className="text-sm text-amber-900">
          You are off shift: calls still show here, but your phone won&apos;t get notifications.
        </p>
      )}
      {sorted.length === 0 ? (
        <p className="text-sm text-neutral-600">No one is calling right now.</p>
      ) : (
        <ul className="grid gap-3 md:grid-cols-2">
          {sorted.map((call) => (
            <li key={call.id}>
              <CallCard call={call} now={now} mine={call.claimedBy === staffId} isManager={isManager} />
            </li>
          ))}
        </ul>
      )}
    </section>
  )
}

type CallCardProps = { call: StaffCall; now: number | null; mine: boolean; isManager: boolean }

function CallCard({ call, now, mine, isManager }: CallCardProps) {
  const label = `Table ${call.tableLabel}: ${STAFF_HELP_LABEL[call.type]}`
  const escalated = call.status === 'open' && call.escalationCount > 0
  // complete_help_call(): the waiter on the call or a manager; an untaken call only by a manager.
  const canFinish = call.status === 'claimed' ? mine || isManager : isManager
  const ring = escalated
    ? 'border-red-500 ring-2 ring-red-300'
    : call.status === 'open'
      ? 'border-amber-500 ring-2 ring-amber-300'
      : ''

  return (
    <article aria-label={label} className={`space-y-2 rounded-lg border p-3 ${ring}`}>
      <header className="flex flex-wrap items-baseline gap-2">
        <h3 className="font-semibold">{label}</h3>
        {escalated && (
          <span className="rounded-full bg-red-100 px-2 py-0.5 text-sm font-medium text-red-800">Escalated</span>
        )}
        {now !== null && <p className="ml-auto text-sm text-neutral-600">{elapsedMinutes(call.createdAt, now)} min ago</p>}
      </header>
      {call.status === 'claimed' && (
        <p className="text-sm">{mine ? 'You are on it' : `${call.claimedByName ?? 'Someone'} is on it`}</p>
      )}
      <div className="flex flex-wrap items-start gap-2">
        {call.status === 'open' && <OrderActionButton action={claimHelpCall.bind(null, call.id)} label="I'm on it" />}
        {canFinish && (
          <OrderActionButton action={completeHelpCall.bind(null, call.id)} label="Done" className="btn-secondary" />
        )}
      </div>
    </article>
  )
}
```

Replace `src/app/app/live/page.tsx` with:

```tsx
import { requireStaff } from '@/lib/auth/staff'
import { createClient } from '@/lib/supabase/server'
import { loadActiveCalls } from '@/lib/help/load'
import { loadOpenTabs } from '@/lib/orders/load'
import { LiveUpdates } from '../live-updates'
import { HelpCallsPanel } from './help-calls-panel'
import { TabCard } from './tab-card'

export default async function LiveTablesPage() {
  const staff = await requireStaff(['waiter', 'manager'])
  const supabase = await createClient()
  const [tabs, calls] = await Promise.all([
    loadOpenTabs(supabase, staff.restaurantId),
    loadActiveCalls(supabase, staff.restaurantId),
  ])
  // New tables waiting for confirmation first; otherwise in the order they opened (sort is stable).
  const waits = (tab: (typeof tabs)[number]) => tab.orders.some((order) => order.status === 'pending_confirm')
  const sorted = [...tabs].sort((a, b) => Number(waits(b)) - Number(waits(a)))

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center gap-3">
        <h1 className="text-xl font-semibold">Live tables</h1>
        <LiveUpdates restaurantId={staff.restaurantId} tables={['orders', 'table_sessions', 'help_calls']} />
      </div>
      <HelpCallsPanel
        calls={calls}
        staffId={staff.staffId}
        isManager={staff.role === 'manager'}
        onShift={staff.onShift}
      />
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

- [ ] **Step 8: Add the on-shift switch to the staff header**

`src/app/app/on-shift-toggle.tsx`:

```tsx
'use client'

import { useActionState } from 'react'
import { FormMessage } from '@/components/form-message'
import type { FormState } from '@/lib/forms'
import { setOnShift } from './help/actions'

/** A waiter's own switch. Waiters on shift get push notifications for help calls and ready orders. */
export function OnShiftToggle({ onShift }: { onShift: boolean }) {
  const [state, action, pending] = useActionState<FormState, FormData>(setOnShift.bind(null, !onShift), {})
  return (
    <form action={action} className="flex items-center gap-2">
      <button
        aria-pressed={onShift}
        disabled={pending}
        className={`rounded-full px-3 py-1 text-sm ${onShift ? 'bg-green-700 text-white' : 'border border-neutral-300'}`}
      >
        <span aria-hidden>{onShift ? '● ' : '○ '}</span>
        On shift
      </button>
      <FormMessage state={state} />
    </form>
  )
}
```

In `src/app/app/layout.tsx`, add `import { OnShiftToggle } from './on-shift-toggle'` and, right after the `<span className="ml-auto text-sm text-neutral-600">{staff.name} · {staff.role}</span>` line, add:

```tsx
        {staff.role === 'waiter' && <OnShiftToggle onShift={staff.onShift} />}
```

In `src/app/app/page.tsx`, replace the waiter branch's paragraph with:

```tsx
        <p className="text-neutral-600">
          Answer help calls, confirm new tables, serve ready orders and close paid tables from live tables. Switch
          <strong> On shift</strong> on at the top to get call alerts on your phone.
        </p>
```

- [ ] **Step 9: Run unit tests, lint and type-check**

Run: `npm test && npm run lint && npx tsc --noEmit`
Expected: PASS — 33 files, 426 tests (418 + help-status 2, help-actions 6); no lint or type errors.

- [ ] **Step 10: Extend the e2e spec with the waiter**

Replace `e2e/help-calls.spec.ts` with:

```ts
import { test, expect, type BrowserContext, type Page } from '@playwright/test'
import { callHelp, openLiveScreen, openStaffSession, setUpOrderingRestaurant } from './helpers'

// One restaurant with a waiter login for the whole file (sign-ups are rate limited); one table per test.
test.describe.configure({ mode: 'serial' })
// Tests drive the customer, the waiter and the manager in separate browsers through Realtime and polling.
test.setTimeout(120_000)

let managerContext: BrowserContext
let manager: Page
let waiterContext: BrowserContext
let waiter: Page
let tables: string[]

test.beforeAll(async ({ browser }) => {
  test.setTimeout(240_000)
  managerContext = await browser.newContext()
  manager = await managerContext.newPage()
  tables = await setUpOrderingRestaurant(manager, 'Help Cafe', 3)
  ;({ context: waiterContext, page: waiter } = await openStaffSession(browser, manager, 'Wasi Waiter', 'waiter'))
})

test.afterAll(async () => {
  await waiterContext.close()
  await managerContext.close()
})

test('a customer calls for help from the menu; another call within 20 seconds is refused', async ({ page }) => {
  await page.goto(tables[1])
  await callHelp(page, 'Bring the bill')
  const status = page.getByRole('status', { name: 'Help requests' })
  await expect(status).toHaveText('Bring the bill: Waiter notified')

  await page.getByRole('button', { name: 'Help', exact: true }).click()
  const dialog = page.getByRole('dialog', { name: 'How can we help?' })
  await dialog.getByRole('button', { name: 'Water', exact: true }).click()
  await expect(dialog.getByRole('alert')).toHaveText('Please wait a moment before calling again.')
  await dialog.getByRole('button', { name: 'Close' }).click()
  await expect(dialog).toHaveCount(0)

  // Asking for the bill again is not a new call: it gets the one already open.
  await callHelp(page, 'Bring the bill')
  await expect(status).toHaveText('Bring the bill: Waiter notified')

  // My table has the same button and shows the same call on a tab with no orders.
  await page.goto(`${tables[1]}/table`)
  await expect(page.getByRole('status', { name: 'Help requests' })).toHaveText('Bring the bill: Waiter notified')
  await expect(page.getByText('No orders yet.')).toBeVisible()
})

test('a waiter goes on shift from the header', async () => {
  await waiter.goto('/app/live')
  const shift = waiter.getByRole('banner').getByRole('button', { name: 'On shift', exact: true })
  const calls = waiter.getByRole('region', { name: 'Help calls' })
  await expect(shift).toHaveAttribute('aria-pressed', 'false')
  await expect(calls).toContainText('You are off shift')

  await shift.click()
  await expect(shift).toHaveAttribute('aria-pressed', 'true')
  await waiter.reload()
  await expect(shift).toHaveAttribute('aria-pressed', 'true')
  await expect(calls).not.toContainText('You are off shift')

  // Only waiters have the switch.
  await manager.goto('/app/live')
  await expect(manager.getByRole('banner').getByRole('button', { name: 'On shift' })).toHaveCount(0)
})

test('a customer calls a waiter; the waiter takes the call and finishes it', async ({ page }) => {
  await openLiveScreen(waiter, '/app/live')
  await page.goto(tables[0])
  await callHelp(page, 'Call waiter')
  const status = page.getByRole('status', { name: 'Help requests' })
  await expect(status).toHaveText('Call waiter: Waiter notified')

  // Pushed by Realtime: no reload, well inside the 30 s fallback refresh.
  const call = waiter.getByRole('region', { name: 'Help calls' }).getByRole('article', { name: 'Table T1: Needs a waiter' })
  await expect(call).toBeVisible({ timeout: 15_000 })
  await call.getByRole('button', { name: "I'm on it" }).click()
  await expect(call).toContainText('You are on it')
  await expect(status).toHaveText('Call waiter: On the way', { timeout: 15_000 })

  // The manager sees who took it.
  await openLiveScreen(manager, '/app/live')
  await expect(manager.getByRole('article', { name: 'Table T1: Needs a waiter' })).toContainText('Wasi Waiter is on it')

  await call.getByRole('button', { name: 'Done', exact: true }).click()
  await expect(call).toHaveCount(0)
  await expect(status).toHaveText('', { timeout: 15_000 })
})
```

- [ ] **Step 11: Run the staff-side e2e specs**

Run: `npm run test:e2e -- e2e/help-calls.spec.ts e2e/kitchen.spec.ts e2e/live-tables.spec.ts e2e/staff.spec.ts --workers=1`
Expected: 14 passed (help-calls 3, kitchen 4, live-tables 3, staff 4).

- [ ] **Step 12: Commit**

```bash
git add src/lib/help/status.ts src/lib/help/load.ts src/lib/auth/staff.ts src/app/app tests/unit/help-status.test.ts tests/unit/help-actions.test.ts e2e/help-calls.spec.ts
git commit -m "feat: add the waiter calls panel with claim and done, the on-shift switch and a shared chime" -m "Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
```

---
### Task 8: Installable staff app — manifest, icons, service worker and "Enable notifications"

Makes `/app` installable (manifest, icons, Apple web-app tags), adds the service worker that shows pushes and opens `/app/live` when one is tapped, and a first-login **Phone setup** card on `/app/live` that explains installing (with the iOS 16.4+ home-screen rule) and subscribes this phone through the service worker, saving the subscription with a server action.

**Files:**
- Create: `scripts/make-icons.mjs`, `public/icon.svg`, `public/icon-192.png`, `public/icon-512.png` (generated)
- Create: `src/app/manifest.ts`, `public/sw.js`
- Modify: `next.config.ts` (`headers()` for `/sw.js`)
- Modify: `src/app/app/layout.tsx` (Apple web-app metadata)
- Create: `src/lib/push/keys.ts`, `src/app/app/push/actions.ts`, `src/app/app/live/push-setup.tsx`
- Modify: `src/app/app/live/page.tsx`
- Test: `tests/unit/push-keys.test.ts`, `tests/unit/push-actions.test.ts` (new)
- Modify: `e2e/help-calls.spec.ts` (one more test)

**Interfaces:**
- Consumes: `save_push_subscription`, `delete_push_subscription` (Task 3); `browserSubscriptionSchema`, `MAX_ENDPOINT_LENGTH` (Task 4); `staffOrderError` (Task 5); `NEXT_PUBLIC_VAPID_PUBLIC_KEY` (Task 4, `.env.local`); push payload `{ title, body, tag, url }` (Task 4 `PushMessage`).
- Produces:
  - `urlBase64ToUint8Array(base64: string): Uint8Array<ArrayBuffer>`.
  - Server actions `savePushSubscription(subscription: unknown): Promise<FormState>` (message `Notifications are on for this phone.`) and `deletePushSubscription(endpoint: unknown): Promise<FormState>` (message `Notifications are off for this phone.`).
  - `PushSetup()` client component: region **Phone setup**, button **Enable notifications** / **Turn off notifications**.
  - `/manifest.webmanifest` (`name: 'Servdeck'`, `start_url: '/app'`, `display: 'standalone'`), `/sw.js` (served `Cache-Control: no-cache, no-store, must-revalidate`), `/icon.svg`, `/icon-192.png`, `/icon-512.png`.

- [ ] **Step 1: Write the failing unit tests**

`tests/unit/push-keys.test.ts`:

```ts
import { describe, it, expect } from 'vitest'
import { urlBase64ToUint8Array } from '@/lib/push/keys'

describe('urlBase64ToUint8Array', () => {
  it('decodes URL-safe base64 without padding', () => {
    expect(Array.from(urlBase64ToUint8Array('-_8'))).toEqual([0xfb, 0xff])
  })

  it('turns a VAPID public key into its 65 bytes', () => {
    const bytes = Uint8Array.from({ length: 65 }, (_, i) => i)
    const key = Buffer.from(bytes).toString('base64url')
    expect(Array.from(urlBase64ToUint8Array(key))).toEqual(Array.from(bytes))
  })
})
```

`tests/unit/push-actions.test.ts`:

```ts
import { describe, it, expect, vi, beforeEach } from 'vitest'

const state = vi.hoisted(() => ({
  rpc: [] as { fn: string; args: Record<string, unknown> }[],
  error: null as { code?: string; message: string } | null,
  revalidated: [] as string[],
}))

vi.mock('next/cache', () => ({
  revalidatePath: (path: string) => {
    state.revalidated.push(path)
  },
}))
vi.mock('@/lib/auth/staff', () => ({
  requireStaff: async () => ({ staffId: 's1', restaurantId: 'r1', role: 'waiter' }),
}))
vi.mock('@/lib/supabase/server', () => ({
  createClient: async () => ({
    rpc: async (fn: string, args: Record<string, unknown>) => {
      state.rpc.push({ fn, args })
      return { data: null, error: state.error }
    },
  }),
}))

import { deletePushSubscription, savePushSubscription } from '@/app/app/push/actions'

const SUBSCRIPTION = {
  endpoint: 'https://fcm.googleapis.com/fcm/send/abc',
  expirationTime: null,
  keys: { p256dh: 'BPk', auth: 'xyz' },
}

beforeEach(() => {
  state.rpc = []
  state.error = null
  state.revalidated = []
  vi.spyOn(console, 'error').mockImplementation(() => {})
})

describe('push subscription actions', () => {
  it("saves this browser's subscription for the signed-in staff member", async () => {
    expect(await savePushSubscription(SUBSCRIPTION)).toEqual({ message: 'Notifications are on for this phone.' })
    expect(state.rpc).toEqual([
      {
        fn: 'save_push_subscription',
        args: { p_endpoint: SUBSCRIPTION.endpoint, p_p256dh: 'BPk', p_auth: 'xyz' },
      },
    ])
    expect(state.revalidated).toEqual(['/app/staff', '/app/overview'])
  })

  it('refuses a malformed subscription without calling the database', async () => {
    expect(await savePushSubscription({ endpoint: 'http://push.example.com/x' })).toEqual({
      error: 'This browser sent notification settings Servdeck cannot use.',
    })
    expect(state.rpc).toEqual([])
  })

  it('explains a refusal from the database', async () => {
    state.error = { code: '22023', message: 'invalid_subscription' }
    expect(await savePushSubscription(SUBSCRIPTION)).toEqual({
      error: "This phone's notification settings could not be saved. Try again.",
    })
  })

  it("forgets this browser's subscription", async () => {
    expect(await deletePushSubscription(SUBSCRIPTION.endpoint)).toEqual({ message: 'Notifications are off for this phone.' })
    expect(state.rpc).toEqual([{ fn: 'delete_push_subscription', args: { p_endpoint: SUBSCRIPTION.endpoint } }])
  })

  it('ignores an endpoint that is not a string', async () => {
    expect(await deletePushSubscription(42)).toEqual({
      error: 'This browser sent notification settings Servdeck cannot use.',
    })
    expect(state.rpc).toEqual([])
  })
})
```

- [ ] **Step 2: Run them to verify they fail**

Run: `npm test -- tests/unit/push-keys.test.ts tests/unit/push-actions.test.ts`
Expected: FAIL — cannot resolve `@/lib/push/keys` and `@/app/app/push/actions`.

- [ ] **Step 3: Write the key helper and the subscription actions**

`src/lib/push/keys.ts`:

```ts
/** A VAPID public key as web-push prints it (URL-safe base64, no padding) → the bytes PushManager.subscribe() takes. */
export function urlBase64ToUint8Array(base64: string): Uint8Array<ArrayBuffer> {
  const padded = base64 + '='.repeat((4 - (base64.length % 4)) % 4)
  const raw = atob(padded.replace(/-/g, '+').replace(/_/g, '/'))
  const bytes = new Uint8Array(new ArrayBuffer(raw.length))
  for (let i = 0; i < raw.length; i++) bytes[i] = raw.charCodeAt(i)
  return bytes
}
```

`src/app/app/push/actions.ts`:

```ts
'use server'

import { revalidatePath } from 'next/cache'
import { requireStaff } from '@/lib/auth/staff'
import { createClient } from '@/lib/supabase/server'
import { fail } from '@/lib/actions'
import type { FormState } from '@/lib/forms'
import { staffOrderError } from '@/lib/orders/errors'
import { MAX_ENDPOINT_LENGTH, browserSubscriptionSchema } from '@/lib/push/schemas'

const BAD_SUBSCRIPTION = 'This browser sent notification settings Servdeck cannot use.'

/** Stores this browser's push subscription for the signed-in staff member (their own row only). */
export async function savePushSubscription(subscription: unknown): Promise<FormState> {
  await requireStaff()
  const parsed = browserSubscriptionSchema.safeParse(subscription)
  if (!parsed.success) return { error: BAD_SUBSCRIPTION }
  const supabase = await createClient()
  const { error } = await supabase.rpc('save_push_subscription', {
    p_endpoint: parsed.data.endpoint,
    p_p256dh: parsed.data.keys.p256dh,
    p_auth: parsed.data.keys.auth,
  })
  if (error) return { error: staffOrderError(error) ?? fail('save push subscription', error) }
  revalidatePath('/app/staff')
  revalidatePath('/app/overview')
  return { message: 'Notifications are on for this phone.' }
}

/** Forgets this browser's push subscription (only if it is the signed-in staff member's). */
export async function deletePushSubscription(endpoint: unknown): Promise<FormState> {
  await requireStaff()
  if (typeof endpoint !== 'string' || endpoint.length === 0 || endpoint.length > MAX_ENDPOINT_LENGTH) {
    return { error: BAD_SUBSCRIPTION }
  }
  const supabase = await createClient()
  const { error } = await supabase.rpc('delete_push_subscription', { p_endpoint: endpoint })
  if (error) return { error: staffOrderError(error) ?? fail('delete push subscription', error) }
  revalidatePath('/app/staff')
  revalidatePath('/app/overview')
  return { message: 'Notifications are off for this phone.' }
}
```

- [ ] **Step 4: Run the unit tests**

Run: `npm test -- tests/unit/push-keys.test.ts tests/unit/push-actions.test.ts`
Expected: PASS (2 + 5).

- [ ] **Step 5: Draw the icons**

`scripts/make-icons.mjs`:

```js
// Draws the Servdeck app icons — a white service bell on a dark square — as public/icon.svg and as
// dependency-free PNGs (public/icon-192.png, public/icon-512.png). The bell stays inside the middle 80%,
// so the 512 px icon also works as a maskable icon. Run: node scripts/make-icons.mjs
import { writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { deflateSync } from 'node:zlib'

const root = join(dirname(fileURLToPath(import.meta.url)), '..')
const DARK = [0x17, 0x17, 0x17]
const WHITE = [0xff, 0xff, 0xff]

// The bell in a 100 × 100 box; the SVG and the PNGs use the same numbers.
const DOME = { cx: 50, cy: 58, r: 26 }
const BASE = { x: 18, y: 61, width: 64, height: 6 }
const KNOB = { cx: 50, cy: 28, r: 4.5 }

const SVG = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100">
  <rect width="100" height="100" fill="#171717"/>
  <path d="M${DOME.cx - DOME.r} ${DOME.cy} A${DOME.r} ${DOME.r} 0 0 1 ${DOME.cx + DOME.r} ${DOME.cy} Z" fill="#ffffff"/>
  <rect x="${BASE.x}" y="${BASE.y}" width="${BASE.width}" height="${BASE.height}" fill="#ffffff"/>
  <circle cx="${KNOB.cx}" cy="${KNOB.cy}" r="${KNOB.r}" fill="#ffffff"/>
</svg>
`

function isBell(x, y) {
  const inDome = y <= DOME.cy && (x - DOME.cx) ** 2 + (y - DOME.cy) ** 2 <= DOME.r ** 2
  const inBase = x >= BASE.x && x <= BASE.x + BASE.width && y >= BASE.y && y <= BASE.y + BASE.height
  const inKnob = (x - KNOB.cx) ** 2 + (y - KNOB.cy) ** 2 <= KNOB.r ** 2
  return inDome || inBase || inKnob
}

const CRC_TABLE = Array.from({ length: 256 }, (_, n) => {
  let c = n
  for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1
  return c >>> 0
})

function crc32(bytes) {
  let c = 0xffffffff
  for (const byte of bytes) c = CRC_TABLE[(c ^ byte) & 0xff] ^ (c >>> 8)
  return (c ^ 0xffffffff) >>> 0
}

function chunk(type, data) {
  const length = Buffer.alloc(4)
  length.writeUInt32BE(data.length)
  const body = Buffer.concat([Buffer.from(type, 'ascii'), data])
  const crc = Buffer.alloc(4)
  crc.writeUInt32BE(crc32(body))
  return Buffer.concat([length, body, crc])
}

/** An 8-bit RGB PNG of size × size pixels, sampling the bell at each pixel's centre. */
function png(size) {
  const stride = size * 3 + 1
  const raw = Buffer.alloc(stride * size)
  for (let row = 0; row < size; row++) {
    raw[row * stride] = 0 // filter type: none
    for (let col = 0; col < size; col++) {
      const [r, g, b] = isBell(((col + 0.5) / size) * 100, ((row + 0.5) / size) * 100) ? WHITE : DARK
      const at = row * stride + 1 + col * 3
      raw[at] = r
      raw[at + 1] = g
      raw[at + 2] = b
    }
  }
  const header = Buffer.alloc(13) // compression, filter and interlace stay 0
  header.writeUInt32BE(size, 0)
  header.writeUInt32BE(size, 4)
  header[8] = 8 // bit depth
  header[9] = 2 // colour type: RGB
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk('IHDR', header),
    chunk('IDAT', deflateSync(raw)),
    chunk('IEND', Buffer.alloc(0)),
  ])
}

writeFileSync(join(root, 'public', 'icon.svg'), SVG)
for (const size of [192, 512]) writeFileSync(join(root, 'public', `icon-${size}.png`), png(size))
console.log('make-icons: wrote public/icon.svg, public/icon-192.png, public/icon-512.png')
```

Run:

```bash
node scripts/make-icons.mjs
file public/icon-192.png public/icon-512.png
```

Expected: `make-icons: wrote …`; `file` reports `PNG image data, 192 x 192, 8-bit/color RGB, non-interlaced` and `PNG image data, 512 x 512, 8-bit/color RGB, non-interlaced`. Open `public/icon-512.png` once to check it shows a white bell on a dark square.

- [ ] **Step 6: Add the manifest, the service worker and its headers**

`src/app/manifest.ts`:

```ts
import type { MetadataRoute } from 'next'

/** The staff app installs to the home screen; on iPhone that is required for Web Push (iOS 16.4+). */
export default function manifest(): MetadataRoute.Manifest {
  return {
    name: 'Servdeck',
    short_name: 'Servdeck',
    description: 'Servdeck staff app: kitchen board, live tables and help calls.',
    id: '/app',
    start_url: '/app',
    scope: '/',
    display: 'standalone',
    background_color: '#ffffff',
    theme_color: '#171717',
    icons: [
      { src: '/icon.svg', sizes: 'any', type: 'image/svg+xml' },
      { src: '/icon-192.png', sizes: '192x192', type: 'image/png' },
      { src: '/icon-512.png', sizes: '512x512', type: 'image/png' },
      { src: '/icon-512.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' },
    ],
  }
}
```

`public/sw.js`:

```js
// Servdeck staff service worker: shows Web Push notifications and opens live tables when one is tapped.
// It has no fetch handler, so it never caches or serves pages.

self.addEventListener('install', () => {
  self.skipWaiting()
})

self.addEventListener('activate', (event) => {
  event.waitUntil(self.clients.claim())
})

// Payload: { title, body, tag, url } (src/lib/push/messages.ts). A later push with the same tag replaces the
// earlier notification, so an escalation updates its call's notification instead of stacking another one.
self.addEventListener('push', (event) => {
  let data = {}
  try {
    data = event.data ? event.data.json() : {}
  } catch {
    data = {}
  }
  const title = typeof data.title === 'string' && data.title ? data.title : 'Servdeck'
  const tag = typeof data.tag === 'string' && data.tag ? data.tag : undefined
  const url = typeof data.url === 'string' && data.url.startsWith('/app') ? data.url : '/app/live'
  event.waitUntil(
    self.registration.showNotification(title, {
      body: typeof data.body === 'string' ? data.body : '',
      tag,
      renotify: Boolean(tag), // a replaced notification alerts again
      icon: '/icon-192.png',
      badge: '/icon-192.png',
      data: { url },
    }),
  )
})

self.addEventListener('notificationclick', (event) => {
  event.notification.close()
  const path =
    event.notification.data && typeof event.notification.data.url === 'string' ? event.notification.data.url : '/app/live'
  const target = new URL(path, self.location.origin)
  event.waitUntil(
    (async () => {
      const windows = await self.clients.matchAll({ type: 'window', includeUncontrolled: true })
      for (const client of windows) {
        const url = new URL(client.url)
        if (url.origin === target.origin && url.pathname.startsWith('/app')) {
          await client.focus()
          if (url.pathname !== target.pathname && 'navigate' in client) {
            await client.navigate(target.href).catch(() => undefined)
          }
          return
        }
      }
      await self.clients.openWindow(target.href)
    })(),
  )
})
```

In `next.config.ts`, add to `nextConfig` (after `experimental`):

```ts
  async headers() {
    return [
      {
        // The service worker must never be served from a cache, or phones keep running an old one.
        source: '/sw.js',
        headers: [
          { key: 'Content-Type', value: 'application/javascript; charset=utf-8' },
          { key: 'Cache-Control', value: 'no-cache, no-store, must-revalidate' },
          { key: 'Content-Security-Policy', value: "default-src 'self'; script-src 'self'" },
        ],
      },
    ]
  },
```

In `src/app/app/layout.tsx`, add `import type { Metadata } from 'next'` and, above the component:

```tsx
// "Add to Home Screen" on iPhone opens the staff app full screen with its own icon.
export const metadata: Metadata = {
  appleWebApp: { capable: true, title: 'Servdeck', statusBarStyle: 'default' },
  icons: { apple: '/icon-192.png' },
}
```

- [ ] **Step 7: Write the Phone setup card**

`src/app/app/live/push-setup.tsx`:

```tsx
'use client'

import { useEffect, useState, useSyncExternalStore } from 'react'
import { urlBase64ToUint8Array } from '@/lib/push/keys'
import { deletePushSubscription, savePushSubscription } from '../push/actions'

type Device = 'installed' | 'ios' | 'other'
type Support = 'unsupported' | NotificationPermission
type Status = 'checking' | 'off' | 'on' | 'working' | 'blocked' | 'error'

const PUBLIC_KEY = process.env.NEXT_PUBLIC_VAPID_PUBLIC_KEY ?? ''
const nothingToWatch = () => () => {}

function readDevice(): Device {
  const standalone =
    window.matchMedia('(display-mode: standalone)').matches ||
    (navigator as Navigator & { standalone?: boolean }).standalone === true
  if (standalone) return 'installed'
  return /iPad|iPhone|iPod/.test(navigator.userAgent) ? 'ios' : 'other'
}

function readSupport(): Support {
  if (!('serviceWorker' in navigator) || !('PushManager' in window) || !('Notification' in window)) return 'unsupported'
  return Notification.permission
}

/**
 * First-login hint on live tables: install Servdeck to the home screen and turn on notifications for this
 * phone. Without push, the calls list and its sound still work while this page is open.
 */
export function PushSetup() {
  // Browser-only facts: null on the server and during hydration.
  const device = useSyncExternalStore(nothingToWatch, readDevice, () => null)
  const support = useSyncExternalStore(nothingToWatch, readSupport, () => null)
  const [status, setStatus] = useState<Status>('checking')

  useEffect(() => {
    if (support === null || support === 'unsupported' || !PUBLIC_KEY) return
    let cancelled = false
    navigator.serviceWorker
      .register('/sw.js', { scope: '/', updateViaCache: 'none' })
      .then((registration) => registration.pushManager.getSubscription())
      .then((subscription) => {
        if (!cancelled) setStatus(subscription ? 'on' : 'off')
      })
      .catch(() => {
        if (!cancelled) setStatus('error')
      })
    return () => {
      cancelled = true
    }
  }, [support])

  async function enable() {
    setStatus('working')
    try {
      const permission = await Notification.requestPermission()
      if (permission !== 'granted') {
        setStatus('blocked')
        return
      }
      const registration = await navigator.serviceWorker.ready
      const subscription = await registration.pushManager.subscribe({
        userVisibleOnly: true,
        applicationServerKey: urlBase64ToUint8Array(PUBLIC_KEY),
      })
      const saved = await savePushSubscription(subscription.toJSON())
      if (saved.error) {
        await subscription.unsubscribe().catch(() => false)
        setStatus('error')
        return
      }
      setStatus('on')
    } catch {
      setStatus('error')
    }
  }

  async function disable() {
    setStatus('working')
    try {
      const registration = await navigator.serviceWorker.ready
      const subscription = await registration.pushManager.getSubscription()
      if (subscription) {
        await deletePushSubscription(subscription.endpoint)
        await subscription.unsubscribe()
      }
      setStatus('off')
    } catch {
      setStatus('error')
    }
  }

  if (device === null || support === null) return null

  const blocked = status === 'blocked' || support === 'denied'
  return (
    <section
      aria-label="Phone setup"
      className="space-y-2 rounded-lg border border-sky-300 bg-sky-50 p-4 text-sm text-sky-950"
    >
      <h2 className="font-semibold">Get call alerts on this phone</h2>
      {device === 'ios' && (
        <p>
          Add Servdeck to your home screen: in Safari tap Share, then <strong>Add to Home Screen</strong>, and open
          it from the new icon. iPhones show notifications only for apps on the home screen (iOS 16.4 or later).
        </p>
      )}
      {device === 'other' && (
        <p>
          Add Servdeck to your home screen: open the browser menu and choose <strong>Install app</strong> or{' '}
          <strong>Add to Home screen</strong>.
        </p>
      )}
      {!PUBLIC_KEY ? (
        <p>Notifications are not set up on this server yet.</p>
      ) : support === 'unsupported' ? (
        <p>
          {device === 'ios'
            ? 'Open Servdeck from its home-screen icon to turn on notifications.'
            : "This browser can't show notifications. Keep this page open to hear new calls."}
        </p>
      ) : status === 'on' ? (
        <div className="flex flex-wrap items-center gap-3">
          <p>Notifications are on for this phone.</p>
          <button type="button" onClick={() => void disable()} className="btn-secondary">
            Turn off notifications
          </button>
        </div>
      ) : blocked ? (
        <p>Notifications are blocked for this site. Allow them in the browser&apos;s site settings, then reload.</p>
      ) : (
        <button
          type="button"
          onClick={() => void enable()}
          disabled={status === 'checking' || status === 'working'}
          className="btn"
        >
          Enable notifications
        </button>
      )}
      {status === 'error' && (
        <p role="alert" className="text-red-700">
          Couldn&apos;t change notifications. Try again.
        </p>
      )}
    </section>
  )
}
```

In `src/app/app/live/page.tsx`, add `import { PushSetup } from './push-setup'` and render `<PushSetup />` right above `<HelpCallsPanel … />`.

- [ ] **Step 8: Run unit tests, lint and type-check**

Run: `npm test && npm run lint && npx tsc --noEmit`
Expected: PASS — 35 files, 433 tests (426 + push-keys 2, push-actions 5); no lint or type errors (`public/sw.js` is linted as browser JavaScript).

- [ ] **Step 9: Add the e2e test**

Append to `e2e/help-calls.spec.ts`:

```ts
test('waiters see how to install the app and turn on notifications; the app files are served', async () => {
  await waiter.goto('/app/live')
  const setup = waiter.getByRole('region', { name: 'Phone setup' })
  await expect(setup).toContainText('Add Servdeck to your home screen')
  // Enabled once the service worker is registered and no subscription exists yet. Not clicked: e2e never
  // grants notification permission or talks to a real push service.
  await expect(setup.getByRole('button', { name: 'Enable notifications' })).toBeEnabled()

  const manifest = await waiter.request.get('/manifest.webmanifest')
  expect(manifest.ok()).toBe(true)
  expect(await manifest.json()).toMatchObject({ name: 'Servdeck', start_url: '/app', display: 'standalone' })
  const worker = await waiter.request.get('/sw.js')
  expect(worker.headers()['cache-control']).toContain('no-cache')
  expect(await worker.text()).toContain("addEventListener('push'")
  const icon = await waiter.request.get('/icon-192.png')
  expect(icon.headers()['content-type']).toBe('image/png')
})
```

- [ ] **Step 10: Run the spec**

Make sure the dev server was restarted after Task 4 Step 4 (the browser bundle needs `NEXT_PUBLIC_VAPID_PUBLIC_KEY`).

Run: `npm run test:e2e -- e2e/help-calls.spec.ts --workers=1`
Expected: 4 passed.

- [ ] **Step 11: Commit**

```bash
git add scripts/make-icons.mjs public/icon.svg public/icon-192.png public/icon-512.png public/sw.js src/app/manifest.ts next.config.ts src/app/app/layout.tsx src/lib/push/keys.ts src/app/app/push/actions.ts src/app/app/live/push-setup.tsx src/app/app/live/page.tsx tests/unit/push-keys.test.ts tests/unit/push-actions.test.ts e2e/help-calls.spec.ts
git commit -m "feat: make the staff app installable and let waiters turn on push notifications" -m "Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
```

---
### Task 9: Two-minute escalation — pg_cron, pg_net, Vault and the push route

> **Approval:** this task enables the `pg_cron` and `pg_net` extensions on the hosted dev project. Confirm with the user before Step 5.

A call nobody took within 2 minutes escalates, and escalates again every 2 minutes while it stays open (for at most an hour). `pg_cron` runs `run_help_call_escalation()` every minute; it marks escalations in the database (staff screens show **Escalated** through Realtime) and, when Vault holds the app's URL and bearer secret, POSTs to `/api/push/escalations` through `pg_net`. The route checks the secret in constant time, atomically takes the escalations nobody has pushed (`take_escalations`) and pushes them to the floor.

**Files:**
- Create: `supabase/migrations/20261129000130_help_escalation.sql`
- Create: `supabase/tests/help_escalation.test.sql`
- Create: `src/app/api/push/escalations/route.ts`
- Create: `scripts/set-cron-target.mjs`
- Modify: `package.json` (`"cron:target"` script), `README.md` (Escalation section)
- Modify: `src/lib/supabase/database.types.ts` (regenerated)
- Test: `tests/unit/escalations-route.test.ts` (new)

**Interfaces:**
- Consumes: `help_calls` (Task 1), `push_recipients(uuid, text)` (Task 3), `cronSecret()`, `pushConfig()`, `bearerMatches()`, `escalationMessage()`, `escalationsSchema`, `sendPush()` (Task 4), `createAdminClient()`, `fail()`.
- Produces:
  - `public.escalate_help_calls() returns int` — internal (no `EXECUTE` for `public`, `anon`, `authenticated`, `service_role`): sets `escalated_at = now()` and `escalation_count + 1` on open calls of active restaurants whose last escalation (or creation) is ≥ 2 minutes ago and that were created within the last hour; returns how many.
  - `public.run_help_call_escalation() returns void` — internal; the cron job's body.
  - `public.take_escalations() returns jsonb` — service role only; `[{ "callId", "restaurantId", "tableLabel", "type", "escalationCount", "createdAt", "recipients": <push_recipients(restaurant, 'floor')> }]`; sets `escalation_pushed_at = escalated_at` on what it returns; concurrent callers never get the same escalation (`FOR UPDATE SKIP LOCKED` plus a re-checked condition).
  - Cron job `servdeck-escalate-help-calls`, schedule `* * * * *`.
  - Vault secret names `servdeck_app_url`, `servdeck_cron_secret`.
  - `POST /api/push/escalations` → `503 { error: 'not_configured' }` without push settings or `CRON_SECRET`, `401 { error: 'unauthorized' }` for a wrong bearer, `500 { error: 'failed' }` on a database error, else `200 { calls: number, sent: number }`.
  - `npm run cron:target -- https://<host>` / `npm run cron:target -- --clear`.

- [ ] **Step 1: Write the failing pgTAP file**

`supabase/tests/help_escalation.test.sql`:

```sql
begin;
create extension if not exists pgtap with schema extensions;
select plan(19);

-- Fixtures (run as postgres, which bypasses RLS)
insert into auth.users (id, email) values
  ('80000000-0000-0000-0000-0000000000a1', 'escalate-ema@example.com'),
  ('80000000-0000-0000-0000-0000000000a2', 'escalate-wes@example.com');

insert into public.restaurants (id, name, slug, status) values
  ('8a8a8a8a-0000-0000-0000-000000000001', 'Esc Alpha', 'escalate-alpha-test', 'active'),
  ('8b8b8b8b-0000-0000-0000-000000000002', 'Esc Beta', 'escalate-beta-test', 'suspended');

insert into public.staff (id, restaurant_id, user_id, name, role, phone, is_owner, on_shift) values
  ('8c000000-0000-0000-0000-0000000000a1', '8a8a8a8a-0000-0000-0000-000000000001', '80000000-0000-0000-0000-0000000000a1', 'Esc Ema', 'manager', null, true, false),
  ('8c000000-0000-0000-0000-0000000000a2', '8a8a8a8a-0000-0000-0000-000000000001', '80000000-0000-0000-0000-0000000000a2', 'Esc Wes', 'waiter', '+8801799980002', false, true);

insert into public.tables (id, restaurant_id, label, qr_code) values
  ('8d000000-0000-0000-0000-000000000001', '8a8a8a8a-0000-0000-0000-000000000001', 'A1', 'aaaaaaaaaaaaaaaaaaaaaaaaaaaa9001'),
  ('8d000000-0000-0000-0000-000000000002', '8a8a8a8a-0000-0000-0000-000000000001', 'A2', 'aaaaaaaaaaaaaaaaaaaaaaaaaaaa9002'),
  ('8d000000-0000-0000-0000-000000000003', '8a8a8a8a-0000-0000-0000-000000000001', 'A3', 'aaaaaaaaaaaaaaaaaaaaaaaaaaaa9003'),
  ('8d000000-0000-0000-0000-000000000004', '8b8b8b8b-0000-0000-0000-000000000002', 'B1', 'bbbbbbbbbbbbbbbbbbbbbbbbbbbb9001');

insert into public.table_sessions (id, restaurant_id, table_id) values
  ('8e000000-0000-0000-0000-000000000001', '8a8a8a8a-0000-0000-0000-000000000001', '8d000000-0000-0000-0000-000000000001'),
  ('8e000000-0000-0000-0000-000000000002', '8a8a8a8a-0000-0000-0000-000000000001', '8d000000-0000-0000-0000-000000000002'),
  ('8e000000-0000-0000-0000-000000000003', '8a8a8a8a-0000-0000-0000-000000000001', '8d000000-0000-0000-0000-000000000003'),
  ('8e000000-0000-0000-0000-000000000004', '8b8b8b8b-0000-0000-0000-000000000002', '8d000000-0000-0000-0000-000000000004');

-- c1 open 3 min · c2 open 1 min · c3 claimed 5 min · c4 open 5 min (suspended restaurant) · c5 open 61 min
insert into public.help_calls (id, restaurant_id, session_id, table_id, type, status, created_at, claimed_by, claimed_at) values
  ('8f000000-0000-0000-0000-000000000001', '8a8a8a8a-0000-0000-0000-000000000001', '8e000000-0000-0000-0000-000000000001',
   '8d000000-0000-0000-0000-000000000001', 'waiter', 'open', now() - interval '3 minutes', null, null),
  ('8f000000-0000-0000-0000-000000000002', '8a8a8a8a-0000-0000-0000-000000000001', '8e000000-0000-0000-0000-000000000002',
   '8d000000-0000-0000-0000-000000000002', 'bill', 'open', now() - interval '1 minute', null, null),
  ('8f000000-0000-0000-0000-000000000003', '8a8a8a8a-0000-0000-0000-000000000001', '8e000000-0000-0000-0000-000000000002',
   '8d000000-0000-0000-0000-000000000002', 'water', 'claimed', now() - interval '5 minutes',
   '8c000000-0000-0000-0000-0000000000a2', now() - interval '4 minutes'),
  ('8f000000-0000-0000-0000-000000000004', '8b8b8b8b-0000-0000-0000-000000000002', '8e000000-0000-0000-0000-000000000004',
   '8d000000-0000-0000-0000-000000000004', 'waiter', 'open', now() - interval '5 minutes', null, null),
  ('8f000000-0000-0000-0000-000000000005', '8a8a8a8a-0000-0000-0000-000000000001', '8e000000-0000-0000-0000-000000000003',
   '8d000000-0000-0000-0000-000000000003', 'waiter', 'open', now() - interval '61 minutes', null, null);

insert into public.push_subscriptions (restaurant_id, staff_id, endpoint, p256dh, auth) values
  ('8a8a8a8a-0000-0000-0000-000000000001', '8c000000-0000-0000-0000-0000000000a2', 'https://push.example.com/escalate-wes', 'p-wes', 'a-wes');

-- Scheduling and privileges
select ok(
  exists (select 1 from cron.job
          where jobname = 'servdeck-escalate-help-calls' and schedule = '* * * * *'
            and command like '%public.run_help_call_escalation()%'),
  'pg_cron runs the escalation every minute');
select ok(
  not has_function_privilege('anon', 'public.escalate_help_calls()', 'execute')
    and not has_function_privilege('authenticated', 'public.escalate_help_calls()', 'execute')
    and not has_function_privilege('service_role', 'public.escalate_help_calls()', 'execute')
    and not has_function_privilege('authenticated', 'public.run_help_call_escalation()', 'execute')
    and not has_function_privilege('service_role', 'public.run_help_call_escalation()', 'execute')
    and has_function_privilege('service_role', 'public.take_escalations()', 'execute')
    and not has_function_privilege('authenticated', 'public.take_escalations()', 'execute')
    and not has_function_privilege('anon', 'public.take_escalations()', 'execute'),
  'escalation runs inside the database; only the server takes escalations to push');

-- Escalating
select is(public.escalate_help_calls(), 1, 'one call has waited 2 minutes');
select is(
  (select escalation_count || ':' || (escalated_at = now()) from public.help_calls where id = '8f000000-0000-0000-0000-000000000001'),
  '1:true', 'it is escalated now, for the first time');
select is(
  (select string_agg(escalation_count::text, ',' order by id) from public.help_calls
   where id in ('8f000000-0000-0000-0000-000000000002', '8f000000-0000-0000-0000-000000000003',
                '8f000000-0000-0000-0000-000000000004', '8f000000-0000-0000-0000-000000000005')),
  '0,0,0,0', 'newer, claimed, suspended-restaurant and hour-old calls are left alone');
select is(public.escalate_help_calls(), 0, 'running again right away escalates nothing');
update public.help_calls set escalated_at = now() - interval '2 minutes' where id = '8f000000-0000-0000-0000-000000000001';
select is(public.escalate_help_calls(), 1, 'an open call escalates again 2 minutes after its last escalation');
select is(
  (select escalation_count from public.help_calls where id = '8f000000-0000-0000-0000-000000000001'),
  2, 'and counts it');

-- Taking escalations to push (service role, as /api/push/escalations does)
set local request.jwt.claims to '{"role":"service_role"}';
set local role service_role;
do $$
begin
  perform set_config('test.taken', public.take_escalations()::text, true);
end
$$;
reset role;
select is(jsonb_array_length(current_setting('test.taken')::jsonb), 1, 'the route takes the escalated call');
select is(
  (current_setting('test.taken')::jsonb #>> '{0,tableLabel}') || ':' || (current_setting('test.taken')::jsonb #>> '{0,escalationCount}')
    || ':' || (current_setting('test.taken')::jsonb #>> '{0,type}'),
  'A1:2:waiter', 'with its table, how often it escalated and what was asked for');
select is(
  current_setting('test.taken')::jsonb #>> '{0,recipients,0,endpoint}',
  'https://push.example.com/escalate-wes', 'and the waiters on shift to push');
select ok(
  (select escalation_pushed_at = escalated_at from public.help_calls where id = '8f000000-0000-0000-0000-000000000001'),
  'that escalation is marked as pushed');
set local role service_role;
select is(public.take_escalations(), '[]'::jsonb, 'each escalation is pushed once');
reset role;

update public.help_calls set escalated_at = now() - interval '2 minutes' where id = '8f000000-0000-0000-0000-000000000001';
do $$
begin
  perform public.escalate_help_calls();
end
$$;
set local role service_role;
select is(jsonb_array_length(public.take_escalations()), 1, 'a later escalation of the same call is pushed again');
reset role;

update public.help_calls set created_at = now() - interval '3 minutes' where id = '8f000000-0000-0000-0000-000000000002';
do $$
begin
  perform public.escalate_help_calls();
end
$$;
update public.help_calls set status = 'claimed', claimed_by = '8c000000-0000-0000-0000-0000000000a2', claimed_at = now()
  where id = '8f000000-0000-0000-0000-000000000002';
set local role service_role;
select is(public.take_escalations(), '[]'::jsonb, 'a call someone took in the meantime is not pushed');
reset role;
select ok(
  pg_get_functiondef('public.take_escalations()'::regprocedure) ~* 'for update skip locked',
  'concurrent takers skip rows another one is taking');

update public.help_calls set escalated_at = now() - interval '2 minutes' where id = '8f000000-0000-0000-0000-000000000001';
select lives_ok(
  $$ select public.run_help_call_escalation() $$,
  'the cron job runs (it posts to the app only when Vault holds its URL and secret; this transaction rolls back)');

set local request.jwt.claims to '{"role":"anon"}';
set local role anon;
select throws_ok(
  $$ select public.take_escalations() $$,
  '42501', null,
  'anon cannot take escalations');
reset role;
set local role authenticated;
set local request.jwt.claims to '{"sub":"80000000-0000-0000-0000-0000000000a2","role":"authenticated"}';
select throws_ok(
  $$ select public.escalate_help_calls() $$,
  '42501', null,
  'staff cannot escalate calls themselves');
reset role;

select * from finish();
rollback;
```

- [ ] **Step 2: Write the failing route test**

`tests/unit/escalations-route.test.ts`:

```ts
import { describe, it, expect, vi, beforeEach } from 'vitest'

const SECRET = 'c'.repeat(64)

const state = vi.hoisted(() => ({
  secret: null as string | null,
  configured: true,
  data: [] as unknown,
  error: null as { code?: string; message: string } | null,
  rpc: [] as string[],
  sent: [] as { recipients: unknown[]; message: { title: string; tag: string } }[],
}))

vi.mock('server-only', () => ({}))
vi.mock('@/lib/push/config', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/lib/push/config')>()),
  cronSecret: () => state.secret,
  pushConfig: () => (state.configured ? { publicKey: 'p', privateKey: 'k', subject: 'mailto:push@servdeck.app' } : null),
}))
vi.mock('@/lib/supabase/admin', () => ({
  createAdminClient: () => ({
    rpc: async (fn: string) => {
      state.rpc.push(fn)
      return { data: state.data, error: state.error }
    },
  }),
}))
vi.mock('@/lib/push/send', () => ({
  sendPush: async (recipients: unknown[], message: { title: string; tag: string }) => {
    state.sent.push({ recipients, message })
    return { sent: recipients.length, pruned: 0, failed: 0 }
  },
}))

import { POST } from '@/app/api/push/escalations/route'

const ESCALATION = {
  callId: 'c1',
  restaurantId: 'r1',
  tableLabel: 'T1',
  type: 'waiter',
  escalationCount: 2,
  createdAt: '2026-11-29T10:00:00+00:00',
  recipients: [{ id: 's1', endpoint: 'https://push.example.com/s1', p256dh: 'p', auth: 'a' }],
}

function request(authorization?: string): Request {
  return new Request('http://localhost:3000/api/push/escalations', {
    method: 'POST',
    headers: authorization ? { authorization } : {},
  })
}

beforeEach(() => {
  state.secret = SECRET
  state.configured = true
  state.data = [ESCALATION]
  state.error = null
  state.rpc = []
  state.sent = []
  vi.spyOn(console, 'error').mockImplementation(() => {})
})

describe('POST /api/push/escalations', () => {
  it('is unavailable until push and the cron secret are configured', async () => {
    state.secret = null
    const response = await POST(request(`Bearer ${SECRET}`))
    expect(response.status).toBe(503)
    expect(state.rpc).toEqual([])
  })

  it('refuses a request without the bearer secret', async () => {
    expect((await POST(request())).status).toBe(401)
    expect(state.rpc).toEqual([])
  })

  it('refuses a wrong bearer secret', async () => {
    expect((await POST(request('Bearer not-the-secret'))).status).toBe(401)
    expect(state.rpc).toEqual([])
  })

  it('takes the escalations and pushes each one to its recipients', async () => {
    const response = await POST(request(`Bearer ${SECRET}`))
    expect(response.status).toBe(200)
    expect(await response.json()).toEqual({ calls: 1, sent: 1 })
    expect(state.rpc).toEqual(['take_escalations'])
    expect(state.sent[0].recipients).toEqual(ESCALATION.recipients)
    expect(state.sent[0].message).toMatchObject({ title: 'Still waiting: Table T1', tag: 'help-c1' })
  })

  it('reports a failed take as a server error', async () => {
    state.error = { code: 'XX000', message: 'boom' }
    expect((await POST(request(`Bearer ${SECRET}`))).status).toBe(500)
    expect(console.error).toHaveBeenCalledWith('take escalations failed', 'XX000', 'boom')
  })

  it('reports a malformed reply as a server error', async () => {
    state.data = [{ callId: 'c1' }]
    expect((await POST(request(`Bearer ${SECRET}`))).status).toBe(500)
    expect(state.sent).toEqual([])
  })
})
```

- [ ] **Step 3: Run both to verify they fail**

Run: `npm test -- tests/unit/escalations-route.test.ts`
Expected: FAIL — cannot resolve `@/app/api/push/escalations/route`.

Run: `npm run test:db`
Expected: `help_escalation.test.sql` reports `ERROR … relation "cron.job" does not exist` (or `function public.escalate_help_calls() does not exist`); the other eight files pass; `RESULT: FAIL`.

- [ ] **Step 4: Write the migration**

`supabase/migrations/20261129000130_help_escalation.sql`:

```sql
-- Servdeck Plan 4: a help call nobody took within 2 minutes escalates, then again every 2 minutes (for at most
-- an hour: a call open that long was abandoned). pg_cron runs run_help_call_escalation() every minute. It marks
-- escalations in the database (staff screens show them through Realtime) and, when Vault holds the app's URL and
-- bearer secret, asks the app to push them (pg_net → POST <app>/api/push/escalations). Postgres cannot sign Web
-- Push messages itself, so the app sends them.
--
-- Hosted Supabase behaviour this relies on (Supabase docs: Cron, pg_net, Vault): pg_cron is created in
-- pg_catalog with its tables in schema "cron" and jobs run as the role that scheduled them; pg_net is created
-- in schema "extensions" and provides net.http_post(url, body, params, headers, timeout_milliseconds), which
-- queues the request and sends it after the transaction commits; Vault (supabase_vault) is enabled on every
-- project and vault.decrypted_secrets is readable by the postgres role.
create extension if not exists pg_cron with schema pg_catalog;
grant usage on schema cron to postgres;
grant all privileges on all tables in schema cron to postgres;
create extension if not exists pg_net with schema extensions;

-- Internal: escalate every open call that has waited 2 minutes since it was made or last escalated.
create function public.escalate_help_calls()
returns int
language plpgsql security definer set search_path = '' as $$
declare
  v_count int;
begin
  update public.help_calls c
  set escalated_at = now(), escalation_count = c.escalation_count + 1
  where c.status = 'open'
    and coalesce(c.escalated_at, c.created_at) <= now() - interval '2 minutes'
    and c.created_at > now() - interval '1 hour'
    and exists (select 1 from public.restaurants r where r.id = c.restaurant_id and r.status = 'active');
  get diagnostics v_count = row_count;
  return v_count;
end
$$;

-- Internal: the cron job. Escalates, then asks the app to push whatever has not been pushed yet. Without the
-- Vault secrets (dev: hosted Supabase cannot reach localhost) calls still escalate; they just aren't re-pushed.
-- If the app does not answer, the next minute's run asks again until take_escalations() has taken them.
create function public.run_help_call_escalation()
returns void
language plpgsql security definer set search_path = '' as $$
declare
  v_url text;
  v_secret text;
begin
  perform public.escalate_help_calls();
  if not exists (
    select 1 from public.help_calls c
    where c.status = 'open' and c.escalated_at > coalesce(c.escalation_pushed_at, '-infinity'::timestamptz)
  ) then
    return;
  end if;
  select s.decrypted_secret into v_url from vault.decrypted_secrets s where s.name = 'servdeck_app_url';
  select s.decrypted_secret into v_secret from vault.decrypted_secrets s where s.name = 'servdeck_cron_secret';
  if v_url is null or v_secret is null then
    return;
  end if;
  perform net.http_post(
    url := rtrim(v_url, '/') || '/api/push/escalations',
    body := '{}'::jsonb,
    headers := jsonb_build_object('Content-Type', 'application/json', 'Authorization', 'Bearer ' || v_secret),
    timeout_milliseconds := 5000
  );
end
$$;

revoke execute on function
  public.escalate_help_calls(),
  public.run_help_call_escalation()
from public, anon, authenticated, service_role;

-- Server only (/api/push/escalations): the escalations nobody has pushed yet, with who to push them to. Marks
-- them pushed in the same statement; concurrent callers skip rows another caller is taking, and the condition is
-- re-checked on the locked row, so an escalation is never returned twice.
create function public.take_escalations()
returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_result jsonb;
begin
  with taken as (
    update public.help_calls c
    set escalation_pushed_at = c.escalated_at
    where c.id in (
      select p.id from public.help_calls p
      where p.status = 'open' and p.escalated_at > coalesce(p.escalation_pushed_at, '-infinity'::timestamptz)
      for update skip locked
    )
      and c.status = 'open'
      and c.escalated_at > coalesce(c.escalation_pushed_at, '-infinity'::timestamptz)
    returning c.id, c.restaurant_id, c.table_id, c.type, c.escalation_count, c.created_at
  )
  select coalesce(jsonb_agg(jsonb_build_object(
    'callId', k.id,
    'restaurantId', k.restaurant_id,
    'tableLabel', t.label,
    'type', k.type,
    'escalationCount', k.escalation_count,
    'createdAt', k.created_at,
    'recipients', public.push_recipients(k.restaurant_id, 'floor')
  ) order by k.created_at, k.id), '[]'::jsonb)
  into v_result
  from taken k
  join public.tables t on t.id = k.table_id;
  return v_result;
end
$$;
revoke execute on function public.take_escalations() from public, anon, authenticated;
grant execute on function public.take_escalations() to service_role;

-- Every minute. cron.schedule() with a job name replaces an existing job of that name.
select cron.schedule('servdeck-escalate-help-calls', '* * * * *', 'select public.run_help_call_escalation()');
```

- [ ] **Step 5: Apply it (after the user approves enabling pg_cron and pg_net) and run the database tests**

Run: `npm run db:push`
Expected: `Applying migration 20261129000130_help_escalation.sql...` then `Finished supabase db push.` If the hosted project refuses `create extension` or the `grant … schema cron` lines, enable **pg_cron** and **pg_net** in Dashboard → Database → Extensions (same approval), delete those three lines from this **unapplied** migration, and push again.

Run: `npm run test:db`
Expected: `foundation_rls` 56, `help_calls_rls` 29, `help_calls_rpc` 65, `help_escalation` 19, `menu_rls` 45, `ordering_rls` 27, `ordering_rpc` 83, `ordering_rpc_extra` 21, `push_rpc` 37 — `RESULT: PASS` (382 assertions).

Regenerate the types:

```bash
npm run db:types
npx prettier --write src/lib/supabase/database.types.ts
```

Expected: `take_escalations: { Args: Record<PropertyKey, never>; Returns: Json }` appears (the two internal functions appear too; nothing in the app calls them).

- [ ] **Step 6: Write the route handler**

`src/app/api/push/escalations/route.ts`:

```ts
import { fail } from '@/lib/actions'
import { bearerMatches, cronSecret, pushConfig } from '@/lib/push/config'
import { escalationMessage } from '@/lib/push/messages'
import { escalationsSchema } from '@/lib/push/schemas'
import { sendPush } from '@/lib/push/send'
import { createAdminClient } from '@/lib/supabase/admin'

/**
 * Called by the database (pg_cron → pg_net) when help calls have escalated. Takes the escalations nobody has
 * pushed yet — atomically, so two requests never push the same one — and pushes each to the floor.
 */
export async function POST(request: Request): Promise<Response> {
  const secret = cronSecret()
  if (!secret || !pushConfig()) return Response.json({ error: 'not_configured' }, { status: 503 })
  if (!bearerMatches(request.headers.get('authorization'), secret)) {
    return Response.json({ error: 'unauthorized' }, { status: 401 })
  }

  const { data, error } = await createAdminClient().rpc('take_escalations')
  if (error) {
    fail('take escalations', error)
    return Response.json({ error: 'failed' }, { status: 500 })
  }
  const escalations = escalationsSchema.safeParse(data)
  if (!escalations.success) {
    fail('parse escalations', { message: escalations.error.message })
    return Response.json({ error: 'failed' }, { status: 500 })
  }

  let sent = 0
  for (const escalation of escalations.data) {
    const result = await sendPush(escalation.recipients, escalationMessage(escalation))
    sent += result.sent
  }
  return Response.json({ calls: escalations.data.length, sent })
}
```

- [ ] **Step 7: Run the unit tests, lint and type-check**

Run: `npm test && npm run lint && npx tsc --noEmit`
Expected: PASS — 36 files, 439 tests (433 + escalations-route 6); no lint or type errors.

- [ ] **Step 8: Write the Vault script for production**

`scripts/set-cron-target.mjs`:

```js
// Points the help-call escalation job at the app: stores the app's origin and CRON_SECRET in Supabase Vault,
// where public.run_help_call_escalation() reads them, or removes both. Never prints the secret.
//   npm run cron:target -- https://servdeck.example.com   set (the job then POSTs to /api/push/escalations)
//   npm run cron:target -- --clear                        remove (calls still escalate, without pushes)
// SUPABASE_DB_URL and CRON_SECRET come from the environment if set, otherwise from .env.local — so for
// production run it with the production values in the environment.
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import pg from 'pg'

const root = join(dirname(fileURLToPath(import.meta.url)), '..')
process.chdir(root)
try {
  process.loadEnvFile('.env.local') // never overrides variables already set in the environment
} catch {
  // no .env.local: everything must come from the environment
}

const arg = process.argv[2] ?? ''
const clear = arg === '--clear'
let origin = ''
if (!clear) {
  try {
    const url = new URL(arg)
    if (url.protocol !== 'https:') throw new Error('not https')
    origin = url.origin
  } catch {
    console.error('usage: npm run cron:target -- https://<app host>   |   npm run cron:target -- --clear')
    process.exit(1)
  }
}
const dbUrl = process.env.SUPABASE_DB_URL
if (!dbUrl) {
  console.error('set-cron-target: SUPABASE_DB_URL is not set')
  process.exit(1)
}
const secret = process.env.CRON_SECRET ?? ''
if (!clear && secret.length < 32) {
  console.error('set-cron-target: CRON_SECRET must be set and at least 32 characters')
  process.exit(1)
}

// Dev pooler certificate chain is not in Node's trust store.
const client = new pg.Client({ connectionString: dbUrl, ssl: { rejectUnauthorized: false } })

async function upsertSecret(name, value) {
  const { rows } = await client.query('select id from vault.secrets where name = $1', [name])
  if (rows.length > 0) await client.query('select vault.update_secret($1, $2)', [rows[0].id, value])
  else await client.query('select vault.create_secret($1, $2)', [value, name])
}

try {
  await client.connect()
  await client.query('begin')
  if (clear) {
    await client.query("delete from vault.secrets where name in ('servdeck_app_url', 'servdeck_cron_secret')")
    console.log('set-cron-target: cleared; calls still escalate but nothing is pushed for them')
  } else {
    await upsertSecret('servdeck_app_url', origin)
    await upsertSecret('servdeck_cron_secret', secret)
    console.log(`set-cron-target: escalations are pushed through ${origin}/api/push/escalations`)
  }
  await client.query('commit')
} catch (err) {
  await client.query('rollback').catch(() => {})
  console.error(`set-cron-target: ${err.message} (code ${err.code ?? 'n/a'})`)
  process.exitCode = 1
} finally {
  await client.end().catch(() => {})
}
```

In `package.json` `scripts`, add after `"db:push"`:

```json
    "cron:target": "node scripts/set-cron-target.mjs"
```

Run (prints usage, touches nothing): `npm run cron:target`
Expected: `usage: npm run cron:target -- https://<app host>   |   npm run cron:target -- --clear` and exit code 1. Do **not** run it with a URL against the dev project (the hosted database cannot reach `localhost`).

- [ ] **Step 9: Document escalation**

Append to `README.md`:

````markdown
## Help-call escalation

- `npm run db:push` enables `pg_cron` and `pg_net` and schedules the job `servdeck-escalate-help-calls` (every minute). It runs `public.run_help_call_escalation()`: a call still open 2 minutes after it was made (or after its last escalation) escalates again, for at most an hour. Staff screens show it as **Escalated** through Realtime.
- To re-push escalated calls, the job POSTs to `<app>/api/push/escalations` with `Authorization: Bearer <CRON_SECRET>`, using two Supabase Vault secrets, `servdeck_app_url` and `servdeck_cron_secret`. Without them (the dev setup: hosted Supabase cannot reach `localhost`) calls still escalate, they just aren't re-pushed.
- Production: set `CRON_SECRET` (32+ characters, the same value) on the host and in Vault:

  ```bash
  SUPABASE_DB_URL='<production session pooler URL>' CRON_SECRET='<production secret>' npm run cron:target -- https://<your app host>
  ```

  `npm run cron:target -- --clear` removes both secrets. The script never prints the secret.
- The route answers `503` until `CRON_SECRET` and the VAPID keys are set, `401` for a wrong bearer secret, and otherwise takes each pending escalation once (`take_escalations()`, safe under concurrent calls) and pushes it to the floor.
````

- [ ] **Step 10: Commit**

```bash
git add supabase/migrations/20261129000130_help_escalation.sql supabase/tests/help_escalation.test.sql src/app/api/push/escalations/route.ts scripts/set-cron-target.mjs package.json README.md src/lib/supabase/database.types.ts tests/unit/escalations-route.test.ts
git commit -m "feat: escalate unclaimed help calls every 2 minutes with pg_cron and push them through the app" -m "Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
```

---
### Task 10: Push on ready orders and new tables; log the retry probe's surprises

Waiters on shift get "Ready: Table T3 — Round 2 is ready to serve." when the kitchen marks an order ready (sent from `markOrderReady` after the RPC succeeded, never from a trigger), and "New table: T2 — Round 1 is waiting for your confirmation." when a new tab's first order waits for confirmation (from `placeOrder`). Both run in `after()`. `placeOrder`'s retry probe now logs `request_conflict` and unexpected errors instead of swallowing them.

**Files:**
- Modify: `src/app/t/[qrCode]/order-actions.ts`
- Modify: `src/app/app/orders/actions.ts`
- Test: `tests/unit/place-order.test.ts`, `tests/unit/order-push.test.ts` (new)

**Interfaces:**
- Consumes: `notifyOrderReady(orderId: string)`, `notifyPendingOrder(orderId: string)` (Task 4); `after` from `next/server`; `placedOrderSchema` (`{ orderId, status, duplicate }`, Plan 3); `parseQrCode` (Task 5).
- Produces: `placeOrder` schedules `notifyPendingOrder(orderId)` for a new (non-duplicate) `pending_confirm` order; `markOrderReady` schedules `notifyOrderReady(orderId)` when `mark_order_ready` succeeded; the retry probe logs `order retry probe failed` for anything but `invalid_lines`, `ordering_paused` and `table_inactive`.

- [ ] **Step 1: Write the failing tests**

In `tests/unit/place-order.test.ts`, add two fields to the `state` object in `vi.hoisted`:

```ts
  after: [] as (() => unknown)[],
  pushed: [] as string[],
```

add these mocks below the existing `vi.mock` calls:

```ts
vi.mock('next/server', () => ({
  after: (task: () => unknown) => {
    state.after.push(task)
  },
}))

vi.mock('@/lib/push/notify', () => ({
  notifyPendingOrder: async (orderId: string) => {
    state.pushed.push(orderId)
  },
}))
```

reset them in `beforeEach`:

```ts
  state.after = []
  state.pushed = []
```

and add inside `describe('placeOrder', …)`:

```ts
  it('asks the waiters on shift to confirm a new table once the response has gone out', async () => {
    state.placed = { orderId: ORDER, status: 'pending_confirm', duplicate: false }
    expect(await placeOrder(CODE, REQUEST, [{ itemId: 'lassi', optionIds: [], qty: 1, note: '' }])).toEqual({
      ok: true,
      orderId: ORDER,
    })
    expect(state.pushed).toEqual([])
    expect(state.after).toHaveLength(1)
    await state.after[0]()
    expect(state.pushed).toEqual([ORDER])
  })

  it('does not push a placed order or a retried one', async () => {
    await placeOrder(CODE, REQUEST, [{ itemId: 'lassi', optionIds: [], qty: 1, note: '' }])
    state.placed = { orderId: ORDER, status: 'pending_confirm', duplicate: true }
    await placeOrder(CODE, REQUEST, [{ itemId: 'lassi', optionIds: [], qty: 1, note: '' }])
    expect(state.after).toEqual([])
  })

  it('logs a request id already used at another table during the retry probe', async () => {
    state.probeError = { code: 'P0001', message: 'request_conflict' }
    const result = await placeOrder(CODE, REQUEST, [{ itemId: 'fish', optionIds: [], qty: 1, note: '' }])
    expect(result).toMatchObject({ ok: false, error: 'lines' })
    expect(console.error).toHaveBeenCalledWith('order retry probe failed', 'P0001', 'request_conflict')
  })

  it('logs an unexpected retry-probe failure, not the usual refusals', async () => {
    await placeOrder(CODE, REQUEST, [{ itemId: 'fish', optionIds: [], qty: 1, note: '' }])
    expect(console.error).not.toHaveBeenCalled()
    state.probeError = { code: 'XX000', message: 'connection reset' }
    await placeOrder(CODE, REQUEST, [{ itemId: 'fish', optionIds: [], qty: 1, note: '' }])
    expect(console.error).toHaveBeenCalledWith('order retry probe failed', 'XX000', 'connection reset')
  })
```

`tests/unit/order-push.test.ts`:

```ts
import { describe, it, expect, vi, beforeEach } from 'vitest'

const state = vi.hoisted(() => ({
  error: null as { code?: string; message: string } | null,
  after: [] as (() => unknown)[],
  pushed: [] as string[],
}))

vi.mock('next/server', () => ({
  after: (task: () => unknown) => {
    state.after.push(task)
  },
}))
vi.mock('next/cache', () => ({ revalidatePath: () => {} }))
vi.mock('@/lib/auth/staff', () => ({
  requireStaff: async () => ({ staffId: 's1', restaurantId: 'r1', role: 'kitchen' }),
}))
vi.mock('@/lib/supabase/server', () => ({
  createClient: async () => ({ rpc: async () => ({ data: null, error: state.error }) }),
}))
vi.mock('@/lib/push/notify', () => ({
  notifyOrderReady: async (orderId: string) => {
    state.pushed.push(orderId)
  },
}))

import { markOrderReady } from '@/app/app/orders/actions'

const ORDER = '0d3f8a52-6b1e-4c1a-9f3e-2b8c5d7e9a10'

beforeEach(() => {
  state.error = null
  state.after = []
  state.pushed = []
  vi.spyOn(console, 'error').mockImplementation(() => {})
})

describe('markOrderReady', () => {
  it('tells the waiters on shift once the order is ready', async () => {
    expect(await markOrderReady(ORDER, {}, new FormData())).toEqual({})
    expect(state.after).toHaveLength(1)
    await state.after[0]()
    expect(state.pushed).toEqual([ORDER])
  })

  it('sends nothing when the order could not be marked ready', async () => {
    state.error = { code: 'P0001', message: 'wrong_status' }
    expect(await markOrderReady(ORDER, {}, new FormData())).toEqual({
      error: 'Someone already updated this order. The board now shows its latest state.',
    })
    expect(state.after).toEqual([])
  })
})
```

- [ ] **Step 2: Run them to verify they fail**

Run: `npm test -- tests/unit/place-order.test.ts tests/unit/order-push.test.ts`
Expected: FAIL — no `after` task is scheduled; the probe errors are not logged.

- [ ] **Step 3: Push new tables from `placeOrder` and log the probe**

Replace `src/app/t/[qrCode]/order-actions.ts` with:

```ts
'use server'

import { after } from 'next/server'
import { createClient } from '@/lib/supabase/server'
import { createAdminClient } from '@/lib/supabase/admin'
import { fail, parseId, parseQrCode } from '@/lib/actions'
import { customerMenuSchema } from '@/lib/menu/parse'
import { buildOrder } from '@/lib/orders/build'
import { placeOrderRpcFailure, type FetchTabResult, type PlaceOrderResult } from '@/lib/orders/errors'
import { placedOrderSchema } from '@/lib/orders/schemas'
import { notifyPendingOrder } from '@/lib/push/notify'
import { loadTab } from './load'

/** What the retry probe (no lines) normally hears for a request that never placed an order. */
const PROBE_REFUSALS = new Set(['invalid_lines', 'ordering_paused', 'table_inactive'])

/**
 * Places the cart as an order for the table behind qrCode. Every price comes from the menu read here,
 * never from the browser: place_order() is executable by the service role only, so this action is the
 * one place that decides what an order costs. The same requestId always returns the same order: a retry
 * after a lost response gets the existing order even if the menu has changed or ordering was paused since,
 * because place_order() looks the request up before it checks anything else (see existingOrderId).
 * A new table's first order waiting for confirmation is pushed to the waiters on shift after the response.
 */
export async function placeOrder(qrCode: string, requestId: string, lines: unknown): Promise<PlaceOrderResult> {
  const code = parseQrCode(qrCode)
  if (!code) return { ok: false, error: 'inactive' }
  const id = parseId(requestId)
  if (!id) return { ok: false, error: 'invalid' }

  const supabase = await createClient()
  const { data, error } = await supabase.rpc('get_menu_by_qr', { p_code: code })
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
  const built = menu.restaurant.orderingPaused ? null : buildOrder(menu, lines)
  if (built && !built.ok && built.reason === 'invalid') return { ok: false, error: 'invalid' }
  if (!built || !built.ok) {
    // Nothing orderable now. A retry of an order that already went through still succeeds.
    const existing = await existingOrderId(code, id)
    if (existing) return { ok: true, orderId: existing }
    if (!built) return { ok: false, error: 'paused' }
    return { ok: false, error: 'lines', problems: built.reason === 'lines' ? built.problems : [] }
  }

  const { data: placed, error: placeError } = await createAdminClient().rpc('place_order', {
    p_code: code,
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
  const { orderId, status, duplicate } = result.data
  if (status === 'pending_confirm' && !duplicate) after(() => notifyPendingOrder(orderId))
  return { ok: true, orderId }
}

/**
 * The order a retried request already placed, if any. place_order() with no lines returns the existing order
 * for a known request id (duplicate) and otherwise refuses (invalid_lines, ordering_paused, ...), which
 * places nothing. Null for anything but a duplicate; request_conflict and unexpected errors are logged.
 */
async function existingOrderId(qrCode: string, requestId: string): Promise<string | null> {
  const { data, error } = await createAdminClient().rpc('place_order', {
    p_code: qrCode,
    p_request_id: requestId,
    p_lines: [],
  })
  if (error) {
    if (!PROBE_REFUSALS.has(error.message)) fail('order retry probe', error)
    return null
  }
  const result = placedOrderSchema.safeParse(data)
  if (!result.success) {
    fail('read order retry probe', { message: result.error.message })
    return null
  }
  return result.data.duplicate ? result.data.orderId : null
}

/** The customer's tab, polled by My table and the Help button. Says whether the code stopped working or the read failed. */
export async function fetchTab(qrCode: string): Promise<FetchTabResult> {
  const code = parseQrCode(qrCode)
  if (!code) return { ok: false, reason: 'inactive' }
  try {
    const snapshot = await loadTab(code)
    return snapshot ? { ok: true, snapshot } : { ok: false, reason: 'inactive' }
  } catch (error) {
    fail('read tab', error instanceof Error ? error : { message: String(error) })
    return { ok: false, reason: 'failed' }
  }
}
```

- [ ] **Step 4: Push "order ready" from `markOrderReady`**

In `src/app/app/orders/actions.ts`, add the imports:

```ts
import { after } from 'next/server'
import { notifyOrderReady } from '@/lib/push/notify'
```

and replace `markOrderReady` with:

```ts
/* eslint-disable-next-line @typescript-eslint/no-unused-vars */
export async function markOrderReady(orderId: string, _prev: FormState, _form: FormData): Promise<FormState> {
  await requireStaff(['kitchen', 'manager'])
  const id = parseId(orderId)
  if (!id) return { error: ORDER_NOT_FOUND }
  const supabase = await createClient()
  const state = await transition('mark order ready', supabase.rpc('mark_order_ready', { p_order_id: id }))
  // Sent from here once the RPC succeeded (never from a trigger), after the response has gone out.
  if (!state.error) after(() => notifyOrderReady(id))
  return state
}
```

- [ ] **Step 5: Run the tests, lint and type-check**

Run: `npm test && npm run lint && npx tsc --noEmit`
Expected: PASS — 37 files, 445 tests (439 + place-order 4, order-push 2); no lint or type errors.

- [ ] **Step 6: Re-run the ordering e2e specs**

Run: `npm run test:e2e -- e2e/checkout.spec.ts e2e/kitchen.spec.ts e2e/live-tables.spec.ts --workers=1`
Expected: 10 passed (checkout 3, kitchen 4, live-tables 3). The pushes find no subscriptions in these restaurants and send nothing.

- [ ] **Step 7: Commit**

```bash
git add "src/app/t/[qrCode]/order-actions.ts" src/app/app/orders/actions.ts tests/unit/place-order.test.ts tests/unit/order-push.test.ts
git commit -m "feat: push ready orders and new tables to waiters on shift; log retry-probe failures" -m "Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
```

---
### Task 11: Manager overview, "Close without payment" and push status on the Staff screen

Adds `/app/overview` for managers (today's orders, revenue in ৳, paid and unpaid closes, open tables, open calls with escalated ones flagged, kitchen columns, and each waiter's shift and push status), a **Close without payment** button for tabs with nothing to pay, and Shift and Push columns on the Staff screen.

**Files:**
- Create: `src/lib/overview/schemas.ts`, `src/lib/overview/load.ts`, `src/lib/push/status.ts`
- Modify: `src/lib/orders/status.ts` (+ `hasPayableOrders`)
- Modify: `src/app/app/orders/actions.ts` (+ `closeTabUnpaid`; refresh the overview)
- Modify: `src/app/app/live/tab-card.tsx`
- Create: `src/app/app/overview/page.tsx`, `src/app/app/overview/call-age.tsx`
- Modify: `src/app/app/layout.tsx` (Overview link)
- Modify: `src/app/app/staff/page.tsx`, `src/app/app/staff/staff-row.tsx`
- Modify: `e2e/helpers.ts` (`openLiveScreen` accepts `/app/overview`), `e2e/live-tables.spec.ts` (all-rejected tab closes without payment)
- Create: `e2e/overview.spec.ts`
- Test: `tests/unit/overview.test.ts` (new), `tests/unit/order-status.test.ts`

**Interfaces:**
- Consumes: `get_today_overview(p_restaurant_id)`, `close_session_unpaid(p_session_id)` (Tasks 2–3); `staffCallSchema`, `STAFF_HELP_LABEL` (Task 4); `sortStaffCalls` (Task 7); `loadOpenTabs`, `kitchenColumns`, `tabTotal`, `canCloseTab`, `transition()` (Plan 3).
- Produces:
  - `overviewSchema`, `type Overview = { dayStart; ordersToday; revenueToday; paidTabsToday; unpaidTabsToday; openTabs; calls: StaffCall[]; staff: OverviewStaff[] }`, `type OverviewStaff = { id; name; role; onShift; pushDevices; lastPushAt }`, `parseOverview(data: unknown): Overview`, `loadTodayOverview(supabase, restaurantId): Promise<Overview>`.
  - `pushStatusLabel(devices: number): string` — `Not enabled` / `On (1 phone)` / `On (n phones)`.
  - `hasPayableOrders(orders: Pick<TabOrder, 'status'>[]): boolean`.
  - `closeTabUnpaid(sessionId: string, _prev: FormState, _form: FormData): Promise<FormState>`.
  - `/app/overview` (manager only): stat groups named **Orders today**, **Revenue today**, **Paid tables today**, **Closed without payment**, **Open tables**, **Open calls** (each a `role="group"` with the value in a `<dd>`), call list items named `Table <label>: <request>`, table **Waiters and managers** with Shift and Push columns.
  - Banner link **Overview** for managers; live-table button **Close without payment** (instead of **Mark paid & close table**) when nothing is payable.

- [ ] **Step 1: Write the failing unit tests**

`tests/unit/overview.test.ts`:

```ts
import { describe, it, expect } from 'vitest'
import { parseOverview } from '@/lib/overview/schemas'
import { pushStatusLabel } from '@/lib/push/status'

const overview = {
  dayStart: '2026-11-28T18:00:00+00:00',
  ordersToday: 2,
  revenueToday: 12000,
  paidTabsToday: 1,
  unpaidTabsToday: 1,
  openTabs: 1,
  calls: [
    {
      id: 'c1',
      tableLabel: 'T1',
      type: 'waiter',
      status: 'open',
      createdAt: '2026-11-29T10:00:00+00:00',
      claimedAt: null,
      claimedBy: null,
      claimedByName: null,
      escalatedAt: '2026-11-29T10:02:00+00:00',
      escalationCount: 1,
    },
  ],
  staff: [{ id: 's1', name: 'Wasi', role: 'waiter', onShift: true, pushDevices: 1, lastPushAt: null }],
}

describe('parseOverview', () => {
  it('reads get_today_overview()', () => {
    const parsed = parseOverview(overview)
    expect(parsed.revenueToday).toBe(12000)
    expect(parsed.calls[0].escalationCount).toBe(1)
    expect(parsed.staff[0]).toMatchObject({ name: 'Wasi', onShift: true, pushDevices: 1 })
  })

  it('refuses revenue that is not whole poisha', () => {
    expect(() => parseOverview({ ...overview, revenueToday: 1.5 })).toThrow()
  })
})

describe('pushStatusLabel', () => {
  it.each([
    [0, 'Not enabled'],
    [1, 'On (1 phone)'],
    [3, 'On (3 phones)'],
  ])('%i → %s', (devices, label) => {
    expect(pushStatusLabel(devices)).toBe(label)
  })
})
```

In `tests/unit/order-status.test.ts`, add `hasPayableOrders` to the `@/lib/orders/status` import and append:

```ts
describe('hasPayableOrders', () => {
  it('is true while any round is not rejected', () => {
    expect(hasPayableOrders([order({ status: 'rejected' }), order({ status: 'served' })])).toBe(true)
    expect(hasPayableOrders([order({ status: 'rejected' })])).toBe(false)
    expect(hasPayableOrders([])).toBe(false)
  })
})
```

- [ ] **Step 2: Run them to verify they fail**

Run: `npm test -- tests/unit/overview.test.ts tests/unit/order-status.test.ts`
Expected: FAIL — cannot resolve `@/lib/overview/schemas`; `hasPayableOrders is not a function`.

- [ ] **Step 3: Write the overview schema, loader and labels**

`src/lib/overview/schemas.ts`:

```ts
import { z } from 'zod'
import { staffCallSchema } from '@/lib/help/schemas'

// get_today_overview(): "today" starts at midnight Asia/Dhaka. Money is integer poisha.

const count = z.number().int().min(0)

export const overviewStaffSchema = z.object({
  id: z.string(),
  name: z.string(),
  role: z.enum(['manager', 'kitchen', 'waiter']),
  onShift: z.boolean(),
  pushDevices: count,
  lastPushAt: z.string().nullable(),
})

export const overviewSchema = z.object({
  dayStart: z.string(),
  ordersToday: count,
  revenueToday: count,
  paidTabsToday: count,
  unpaidTabsToday: count,
  openTabs: count,
  calls: z.array(staffCallSchema),
  staff: z.array(overviewStaffSchema),
})

export type Overview = z.infer<typeof overviewSchema>
export type OverviewStaff = z.infer<typeof overviewStaffSchema>

/** Throws on malformed JSON. */
export function parseOverview(data: unknown): Overview {
  return overviewSchema.parse(data)
}
```

`src/lib/overview/load.ts`:

```ts
import type { createClient } from '@/lib/supabase/server'
import { parseOverview, type Overview } from './schemas'

type Client = Awaited<ReturnType<typeof createClient>>

/** Today's numbers for a restaurant, read with the manager's own session (RLS decides). */
export async function loadTodayOverview(supabase: Client, restaurantId: string): Promise<Overview> {
  const { data, error } = await supabase.rpc('get_today_overview', { p_restaurant_id: restaurantId })
  if (error) throw error
  return parseOverview(data)
}
```

`src/lib/push/status.ts`:

```ts
/** Push status on staff lists: how many phones get this person's notifications. */
export function pushStatusLabel(devices: number): string {
  if (devices <= 0) return 'Not enabled'
  return devices === 1 ? 'On (1 phone)' : `On (${devices} phones)`
}
```

Append to `src/lib/orders/status.ts`:

```ts
/** Something on the tab is to be paid for: any round that was not rejected. */
export function hasPayableOrders(orders: Pick<TabOrder, 'status'>[]): boolean {
  return orders.some((order) => order.status !== 'rejected')
}
```

- [ ] **Step 4: Run the unit tests**

Run: `npm test -- tests/unit/overview.test.ts tests/unit/order-status.test.ts`
Expected: PASS.

- [ ] **Step 5: Close without payment**

In `src/app/app/orders/actions.ts`, make `transition()` refresh the overview too:

```ts
async function transition(context: string, call: RpcCall, values?: FormValues): Promise<FormState> {
  const { error } = await call
  revalidatePath('/app/kitchen')
  revalidatePath('/app/live')
  revalidatePath('/app/overview')
  if (error) return { error: staffOrderError(error) ?? fail(context, error), values }
  return {}
}
```

and append:

```ts
/* eslint-disable-next-line @typescript-eslint/no-unused-vars */
export async function closeTabUnpaid(sessionId: string, _prev: FormState, _form: FormData): Promise<FormState> {
  await requireStaff(['waiter', 'manager'])
  const id = parseId(sessionId)
  if (!id) return { error: TAB_NOT_FOUND }
  const supabase = await createClient()
  return transition('close tab without payment', supabase.rpc('close_session_unpaid', { p_session_id: id }))
}
```

Replace the `TabCard` component in `src/app/app/live/tab-card.tsx` (keep `RoundRow` as it is) and its imports with:

```tsx
'use client'

import { useActionState } from 'react'
import { ConfirmSubmit } from '@/components/confirm-submit'
import { FormMessage } from '@/components/form-message'
import type { FormState } from '@/lib/forms'
import { formatTaka } from '@/lib/money'
import type { OpenTab, TabOrder } from '@/lib/orders/schemas'
import { STAFF_STATUS_LABEL, canCloseTab, hasPayableOrders, tabTotal } from '@/lib/orders/status'
import { closeTab, closeTabUnpaid, confirmOrder, markOrderServed } from '../orders/actions'
import { OrderActionButton } from '../orders/order-action-button'
import { OrderLines } from '../orders/order-lines'
import { RejectOrderForm } from '../orders/reject-order-form'

/**
 * One open table: its rounds, what needs doing, the bill, and either "Mark paid & close table" or — when
 * nothing on it is to be paid (no orders, or every order rejected) — "Close without payment".
 */
export function TabCard({ tab }: { tab: OpenTab }) {
  const [paidState, paidAction, closingPaid] = useActionState<FormState, FormData>(closeTab.bind(null, tab.id), {})
  const [unpaidState, unpaidAction, closingUnpaid] = useActionState<FormState, FormData>(
    closeTabUnpaid.bind(null, tab.id),
    {},
  )
  const total = tabTotal(tab.orders)
  const closable = canCloseTab(tab.orders)
  const payable = hasPayableOrders(tab.orders)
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
      {tab.orders.length === 0 && <p className="text-sm text-neutral-600">No orders yet.</p>}
      {tab.orders.map((order) => (
        <RoundRow key={order.id} order={order} />
      ))}
      {payable ? (
        <form action={paidAction}>
          <ConfirmSubmit
            message={`Mark Table ${tab.tableLabel} paid (${formatTaka(total)}) and close it?`}
            disabled={!closable || closingPaid}
            className="btn"
          >
            Mark paid & close table
          </ConfirmSubmit>
        </form>
      ) : (
        <form action={unpaidAction}>
          <ConfirmSubmit
            message={`Close Table ${tab.tableLabel} without payment? Nothing on it is to be paid for.`}
            disabled={closingUnpaid}
            className="btn-secondary"
          >
            Close without payment
          </ConfirmSubmit>
        </form>
      )}
      {payable && !closable && (
        <p className="text-sm text-neutral-600">Serve or reject every order before closing the table.</p>
      )}
      <FormMessage state={payable ? paidState : unpaidState} />
    </section>
  )
}
```

- [ ] **Step 6: Build the overview page**

`src/app/app/overview/call-age.tsx`:

```tsx
'use client'

import { elapsedMinutes } from '@/lib/orders/status'
import { useNow } from '@/lib/use-now'

/** "3 min ago", ticking; nothing on the server. */
export function CallAge({ since }: { since: string }) {
  const now = useNow(15_000)
  return now === null ? null : <>{elapsedMinutes(since, now)} min ago</>
}
```

`src/app/app/overview/page.tsx`:

```tsx
import Link from 'next/link'
import { requireStaff } from '@/lib/auth/staff'
import { createClient } from '@/lib/supabase/server'
import { STAFF_HELP_LABEL } from '@/lib/help/schemas'
import { sortStaffCalls } from '@/lib/help/status'
import { formatTaka } from '@/lib/money'
import { loadOpenTabs } from '@/lib/orders/load'
import { kitchenColumns, tabTotal } from '@/lib/orders/status'
import { loadTodayOverview } from '@/lib/overview/load'
import { pushStatusLabel } from '@/lib/push/status'
import { LiveUpdates } from '../live-updates'
import { CallAge } from './call-age'

export default async function OverviewPage() {
  const staff = await requireStaff(['manager'])
  const supabase = await createClient()
  const [overview, tabs] = await Promise.all([
    loadTodayOverview(supabase, staff.restaurantId),
    loadOpenTabs(supabase, staff.restaurantId),
  ])
  const columns = kitchenColumns(tabs)
  const calls = sortStaffCalls(overview.calls)
  const escalated = calls.filter((call) => call.status === 'open' && call.escalationCount > 0).length

  return (
    <div className="max-w-5xl space-y-8">
      <div className="flex flex-wrap items-center gap-3">
        <h1 className="text-xl font-semibold">Overview</h1>
        <LiveUpdates restaurantId={staff.restaurantId} tables={['orders', 'table_sessions', 'help_calls']} />
      </div>

      <section aria-labelledby="today-heading" className="space-y-3">
        <h2 id="today-heading" className="text-lg font-semibold">Today</h2>
        <dl className="grid grid-cols-2 gap-3 md:grid-cols-3">
          <Stat label="Orders today" value={String(overview.ordersToday)} />
          <Stat label="Revenue today" value={formatTaka(overview.revenueToday)} />
          <Stat label="Paid tables today" value={String(overview.paidTabsToday)} />
          <Stat label="Closed without payment" value={String(overview.unpaidTabsToday)} />
          <Stat label="Open tables" value={String(overview.openTabs)} />
          <Stat
            label="Open calls"
            value={escalated > 0 ? `${calls.length} (${escalated} escalated)` : String(calls.length)}
          />
        </dl>
        <p className="text-sm text-neutral-600">
          Since midnight, Bangladesh time. Revenue counts tables marked paid; rejected orders and tables closed
          without payment are left out.
        </p>
      </section>

      <section aria-labelledby="calls-heading" className="space-y-3">
        <div className="flex flex-wrap items-baseline gap-3">
          <h2 id="calls-heading" className="text-lg font-semibold">Help calls</h2>
          <Link href="/app/live" className="text-sm underline">
            Go to live tables
          </Link>
        </div>
        {calls.length === 0 ? (
          <p className="text-neutral-600">No one is calling right now.</p>
        ) : (
          <ul className="divide-y rounded-lg border">
            {calls.map((call) => {
              const label = `Table ${call.tableLabel}: ${STAFF_HELP_LABEL[call.type]}`
              const isEscalated = call.status === 'open' && call.escalationCount > 0
              return (
                <li key={call.id} aria-label={label} className="flex flex-wrap items-baseline gap-3 px-3 py-2">
                  <span className="font-medium">{label}</span>
                  {isEscalated && (
                    <span className="rounded-full bg-red-100 px-2 py-0.5 text-sm font-medium text-red-800">
                      Escalated
                    </span>
                  )}
                  <span className="text-sm text-neutral-600">
                    {call.status === 'claimed' ? `${call.claimedByName ?? 'Someone'} is on it` : 'Waiting'}
                  </span>
                  <span className="ml-auto text-sm text-neutral-600">
                    <CallAge since={call.createdAt} />
                  </span>
                </li>
              )
            })}
          </ul>
        )}
      </section>

      <section aria-labelledby="kitchen-heading" className="space-y-2">
        <div className="flex flex-wrap items-baseline gap-3">
          <h2 id="kitchen-heading" className="text-lg font-semibold">Kitchen</h2>
          <Link href="/app/kitchen" className="text-sm underline">
            Go to the kitchen board
          </Link>
        </div>
        <p>
          {columns.new.length} new · {columns.preparing.length} preparing · {columns.ready.length} ready to serve
        </p>
      </section>

      <section aria-labelledby="tables-heading" className="space-y-2">
        <h2 id="tables-heading" className="text-lg font-semibold">Open tables</h2>
        {tabs.length === 0 ? (
          <p className="text-neutral-600">No open tables right now.</p>
        ) : (
          <ul className="divide-y rounded-lg border">
            {tabs.map((tab) => (
              <li key={tab.id} className="flex flex-wrap items-baseline gap-3 px-3 py-2">
                <span className="font-medium">Table {tab.tableLabel}</span>
                <span className="text-sm text-neutral-600">
                  {tab.orders.length} {tab.orders.length === 1 ? 'round' : 'rounds'}
                </span>
                <span className="ml-auto">{formatTaka(tabTotal(tab.orders))}</span>
              </li>
            ))}
          </ul>
        )}
      </section>

      <section aria-labelledby="team-heading" className="space-y-2">
        <h2 id="team-heading" className="text-lg font-semibold">Waiters and managers</h2>
        <table aria-labelledby="team-heading" className="w-full text-left text-sm">
          <thead>
            <tr className="border-b">
              <th className="py-2 pr-4">Name</th>
              <th className="py-2 pr-4">Role</th>
              <th className="py-2 pr-4">Shift</th>
              <th className="py-2">Push</th>
            </tr>
          </thead>
          <tbody>
            {overview.staff.map((member) => (
              <tr key={member.id} className="border-b">
                <td className="py-2 pr-4">{member.name}</td>
                <td className="py-2 pr-4 capitalize">{member.role}</td>
                <td className="py-2 pr-4">{member.role === 'waiter' ? (member.onShift ? 'On shift' : 'Off shift') : '—'}</td>
                <td className="py-2">{pushStatusLabel(member.pushDevices)}</td>
              </tr>
            ))}
          </tbody>
        </table>
        <p className="text-sm text-neutral-600">
          Without push, waiters still see calls and hear the sound while live tables is open on their phone.
        </p>
      </section>
    </div>
  )
}

function Stat({ label, value }: { label: string; value: string }) {
  return (
    <div role="group" aria-label={label} className="rounded-lg border p-3">
      <dt className="text-sm text-neutral-600">{label}</dt>
      <dd className="text-2xl font-semibold">{value}</dd>
    </div>
  )
}
```

In `src/app/app/layout.tsx`, add the Overview link right after `<Link href="/app">Home</Link>`:

```tsx
          {isManager && <Link href="/app/overview">Overview</Link>}
```

- [ ] **Step 7: Show shift and push status on the Staff screen**

Replace `src/app/app/staff/page.tsx` with:

```tsx
import { requireStaff } from '@/lib/auth/staff'
import { createClient } from '@/lib/supabase/server'
import { CreateStaffForm } from './create-staff-form'
import { StaffRow } from './staff-row'

export default async function StaffPage() {
  const me = await requireStaff(['manager'])
  const supabase = await createClient()
  const [team, push] = await Promise.all([
    supabase
      .from('staff')
      .select('id, name, role, phone, active, must_change_password, is_owner, on_shift')
      .eq('restaurant_id', me.restaurantId)
      .order('created_at'),
    // Managers may read who has push (staff_id), never the endpoints or keys.
    supabase.from('push_subscriptions').select('staff_id').eq('restaurant_id', me.restaurantId),
  ])
  if (team.error) throw team.error
  if (push.error) throw push.error
  const devices = new Map<string, number>()
  for (const row of push.data) devices.set(row.staff_id, (devices.get(row.staff_id) ?? 0) + 1)

  return (
    <section className="max-w-5xl space-y-8">
      <div>
        <h1 className="text-xl font-semibold">Staff accounts</h1>
        <p className="mb-4 mt-1 text-sm text-neutral-600">
          Staff can&apos;t sign up on their own. Create an account here, then give them their mobile number and
          temporary password. They choose their own password at first login.
        </p>
        <CreateStaffForm />
      </div>
      <table className="w-full text-left text-sm">
        <thead>
          <tr className="border-b">
            <th className="py-2 pr-4">Name</th>
            <th className="py-2 pr-4">Login</th>
            <th className="py-2 pr-4">Role</th>
            <th className="py-2 pr-4">Status</th>
            <th className="py-2 pr-4">Shift</th>
            <th className="py-2 pr-4">Push</th>
            <th className="py-2" />
          </tr>
        </thead>
        <tbody>
          {team.data.map((member) => (
            <StaffRow
              key={member.id}
              member={member}
              isMe={member.id === me.staffId}
              pushDevices={devices.get(member.id) ?? 0}
            />
          ))}
        </tbody>
      </table>
    </section>
  )
}
```

In `src/app/app/staff/staff-row.tsx`, add `on_shift: boolean` to `StaffRowData`, add `import { pushStatusLabel } from '@/lib/push/status'`, change the signature to

```tsx
export function StaffRow({ member, isMe, pushDevices }: { member: StaffRowData; isMe: boolean; pushDevices: number }) {
```

and insert two cells after the Status cell (`<td className="py-2 pr-4">{statusOf(member)}</td>`):

```tsx
      <td className="py-2 pr-4">{member.role === 'waiter' ? (member.on_shift ? 'On shift' : 'Off shift') : '—'}</td>
      <td className="py-2 pr-4">{pushStatusLabel(pushDevices)}</td>
```

- [ ] **Step 8: Run unit tests, lint and type-check**

Run: `npm test && npm run lint && npx tsc --noEmit`
Expected: PASS — 38 files, 451 tests (445 + overview 5, order-status 1); no lint or type errors.

- [ ] **Step 9: Write the e2e tests**

In `e2e/helpers.ts`, widen `openLiveScreen`:

```ts
export async function openLiveScreen(page: Page, path: '/app/kitchen' | '/app/live' | '/app/overview') {
```

In `e2e/live-tables.spec.ts`, replace the last test with:

```ts
test('a table cannot be closed while an order is unfinished; an all-rejected table closes without payment', async ({ page }) => {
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
  await expect(card.getByRole('button', { name: 'Mark paid & close table' })).toHaveCount(0)
  waiter.once('dialog', (dialog) => dialog.accept())
  await card.getByRole('button', { name: 'Close without payment' }).click()
  await expect(waiter.getByRole('region', { name: 'Table T3', exact: true })).toHaveCount(0)
})
```

`e2e/overview.spec.ts`:

```ts
import { test, expect, type BrowserContext, type Page } from '@playwright/test'
import { callHelp, createStaff, openLiveScreen, orderDishes, setUpOrderingRestaurant } from './helpers'

// One restaurant for the whole file; the manager works the kitchen and the floor herself.
test.describe.configure({ mode: 'serial' })
test.setTimeout(120_000)

let managerContext: BrowserContext
let manager: Page
let tables: string[]

const stat = (name: string) => manager.getByRole('group', { name, exact: true }).getByRole('definition')

test.beforeAll(async ({ browser }) => {
  test.setTimeout(240_000)
  managerContext = await browser.newContext()
  manager = await managerContext.newPage()
  tables = await setUpOrderingRestaurant(manager, 'Overview Cafe', 2)
  await createStaff(manager, 'Wasi Waiter', 'waiter')
})

test.afterAll(async () => {
  await managerContext.close()
})

test("today's numbers count a paid table and leave out a table closed without payment", async ({ page }) => {
  await manager.goto('/app')
  await manager.getByRole('banner').getByRole('link', { name: 'Overview', exact: true }).click()
  await expect(manager).toHaveURL(/\/app\/overview$/)
  await expect(stat('Orders today')).toHaveText('0')
  await expect(stat('Revenue today')).toHaveText('৳ 0')

  // A paid table: order, cook, serve, mark paid.
  await openLiveScreen(manager, '/app/kitchen')
  await orderDishes(page, tables[0], ['Mango Lassi'])
  const fresh = manager.getByRole('region', { name: 'New orders' }).getByRole('article', { name: 'Table T1, round 1' })
  await expect(fresh).toBeVisible({ timeout: 15_000 })
  await fresh.getByRole('button', { name: 'Accept', exact: true }).click()
  await manager
    .getByRole('region', { name: 'Preparing' })
    .getByRole('article', { name: 'Table T1, round 1' })
    .getByRole('button', { name: 'Mark ready' })
    .click()
  await manager
    .getByRole('region', { name: 'Ready', exact: true })
    .getByRole('article', { name: 'Table T1, round 1' })
    .getByRole('button', { name: 'Mark served' })
    .click()
  await expect(manager.getByRole('article', { name: 'Table T1, round 1' })).toHaveCount(0)
  await manager.goto('/app/live')
  manager.once('dialog', (dialog) => dialog.accept())
  await manager.getByRole('region', { name: 'Table T1', exact: true }).getByRole('button', { name: 'Mark paid & close table' }).click()
  await expect(manager.getByRole('region', { name: 'Table T1', exact: true })).toHaveCount(0)

  await openLiveScreen(manager, '/app/overview')
  await expect(stat('Orders today')).toHaveText('1')
  await expect(stat('Revenue today')).toHaveText('৳ 120')
  await expect(stat('Paid tables today')).toHaveText('1')
  await expect(stat('Closed without payment')).toHaveText('0')

  // A help call opens a tab with no orders at T2: it shows up live, then closes without payment.
  await page.goto(tables[1])
  await callHelp(page, 'Water')
  await expect(stat('Open tables')).toHaveText('1', { timeout: 15_000 })
  await expect(stat('Open calls')).toHaveText('1')
  await expect(manager.getByRole('listitem', { name: 'Table T2: Wants water' })).toContainText('Waiting')

  await manager.goto('/app/live')
  const card = manager.getByRole('region', { name: 'Table T2', exact: true })
  await expect(card).toContainText('No orders yet.')
  await expect(card.getByRole('button', { name: 'Mark paid & close table' })).toHaveCount(0)
  manager.once('dialog', (dialog) => dialog.accept())
  await card.getByRole('button', { name: 'Close without payment' }).click()
  await expect(card).toHaveCount(0)
  // Closing the tab cancelled the call: the customer's note clears.
  await expect(page.getByRole('status', { name: 'Help requests' })).toHaveText('', { timeout: 15_000 })

  await manager.goto('/app/overview')
  await expect(stat('Closed without payment')).toHaveText('1')
  await expect(stat('Paid tables today')).toHaveText('1')
  await expect(stat('Revenue today')).toHaveText('৳ 120')
  await expect(stat('Open tables')).toHaveText('0')
  await expect(stat('Open calls')).toHaveText('0')
})

test("the Staff screen and the overview show each waiter's shift and push status", async () => {
  await manager.goto('/app/staff')
  const row = manager.getByRole('row', { name: /Wasi Waiter/ })
  await expect(row).toContainText('Off shift')
  await expect(row).toContainText('Not enabled')

  await manager.goto('/app/overview')
  const team = manager.getByRole('table', { name: 'Waiters and managers' })
  await expect(team.getByRole('row', { name: /Wasi Waiter/ })).toContainText('Off shift')
  await expect(team.getByRole('row', { name: /Wasi Waiter/ })).toContainText('Not enabled')
  await expect(team.getByRole('row', { name: /Maya Manager/ })).toContainText('Not enabled')
})
```

- [ ] **Step 10: Run the e2e specs**

Run: `npm run test:e2e -- e2e/overview.spec.ts e2e/live-tables.spec.ts e2e/staff.spec.ts --workers=1`
Expected: 9 passed (overview 2, live-tables 3, staff 4).

- [ ] **Step 11: Commit**

```bash
git add src/lib/overview src/lib/push/status.ts src/lib/orders/status.ts src/app/app/orders/actions.ts src/app/app/live/tab-card.tsx src/app/app/overview src/app/app/layout.tsx src/app/app/staff tests/unit/overview.test.ts tests/unit/order-status.test.ts e2e/helpers.ts e2e/live-tables.spec.ts e2e/overview.spec.ts
git commit -m "feat: add the manager overview, close without payment, and push status on the Staff screen" -m "Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
```

---
### Task 12: UX pass — visible action results, honest labels, "Needs options", steadier dialogs

Every server action that used to fail silently now returns `FormState` and shows its result (table enable/disable and new code, dish availability / move / delete, category move, staff deactivate, logo remove). Buttons whose accessible name did not contain their visible text now start with it. Dishes customers can't order because a required option group is short of options are flagged **Needs options** (using the customer rule, `isOrderable`). The page keeps its scrollbar gutter when a dialog locks scrolling, and a drag that ends on the cart's backdrop no longer closes the cart.

**Files:**
- Create: `src/lib/menu/manager.ts`
- Modify: `src/app/app/tables/actions.ts`, `src/app/app/tables/table-row.tsx`
- Modify: `src/app/app/menu/actions.ts`, `src/app/app/menu/category-section.tsx`, `src/app/app/menu/page.tsx`
- Modify: `src/app/app/staff/actions.ts`, `src/app/app/staff/staff-row.tsx`
- Modify: `src/app/app/settings/actions.ts`, `src/app/app/settings/logo-form.tsx`
- Modify: `src/app/globals.css`, `src/app/t/[qrCode]/use-modal-dialog.ts`
- Modify: `e2e/checkout.spec.ts`, `e2e/customer-menu.spec.ts`, `e2e/menu.spec.ts` (new button names)
- Create: `e2e/ux-pass.spec.ts`
- Test: `tests/unit/menu-manager.test.ts` (new)

**Interfaces:**
- Consumes: `isOrderable(item: MenuItem)` (Plan 2), `FormState`, `FormMessage`, `ConfirmSubmit`, `useActionState` pattern, `TabView` inactive notice (Task 6), `pushStatusLabel` and the Shift/Push cells (Task 11).
- Produces:
  - `type ManagerDishGroup = { minSelect: number; maxSelect: number; optionCount: number }`, `type ManagerDish = { id: string; name_en: string; price: number; available: boolean; groups: ManagerDishGroup[] }`, `needsOptions(dish: ManagerDish): boolean`.
  - Actions now `(…bound args, _prev: FormState, _form: FormData) => Promise<FormState>`: `setTableActive(tableId, active, …)`, `regenerateQrCode(tableId, …)` (message `New code made for <label>. Print its new QR card: the old one no longer works.`), `moveCategory(categoryId, direction, …)`, `setDishAvailable(itemId, available, …)`, `moveDish(itemId, direction, …)`, `deleteDish(itemId, …)`, `setStaffActive(staffId, active, …)` (message `<name> can no longer log in.` / `<name> can log in again.`), `removeLogo(_prev, _form)` (message `Logo removed`).
  - Button names: `Mark unavailable: <dish>` / `Mark available: <dish>`, `Move up: <dish>` / `Move down: <dish>` (visible **Move up** / **Move down**).
  - `useModalDialog` also returns `onPointerDown`; the backdrop closes a dialog only when the press started on it.

- [ ] **Step 1: Write the failing unit test**

`tests/unit/menu-manager.test.ts`:

```ts
import { describe, it, expect } from 'vitest'
import { needsOptions, type ManagerDish } from '@/lib/menu/manager'

function dish(groups: ManagerDish['groups'], available = true): ManagerDish {
  return { id: 'd1', name_en: 'Combo Platter', price: 30000, available, groups }
}

describe('needsOptions', () => {
  it.each<[string, ManagerDish, boolean]>([
    ['a dish without option groups', dish([]), false],
    ['a required group with no options', dish([{ minSelect: 1, maxSelect: 1, optionCount: 0 }]), true],
    ['a required group with enough options', dish([{ minSelect: 1, maxSelect: 1, optionCount: 2 }]), false],
    ['an unavailable dish (it is sold out, not misconfigured)', dish([{ minSelect: 1, maxSelect: 1, optionCount: 0 }], false), false],
  ])('%s → %s', (_label, input, expected) => {
    expect(needsOptions(input)).toBe(expected)
  })
})
```

- [ ] **Step 2: Run it to verify it fails**

Run: `npm test -- tests/unit/menu-manager.test.ts`
Expected: FAIL — cannot resolve `@/lib/menu/manager`.

- [ ] **Step 3: Write `needsOptions`**

`src/lib/menu/manager.ts`:

```ts
import { isOrderable } from './pricing'
import type { MenuItem } from './types'

/** An option group as the manager's menu list knows it: its rules and how many options it has. */
export type ManagerDishGroup = { minSelect: number; maxSelect: number; optionCount: number }
export type ManagerDish = { id: string; name_en: string; price: number; available: boolean; groups: ManagerDishGroup[] }

/**
 * True for an available dish customers still can't order: a required option group has fewer options than it
 * asks for. Uses the customer menu's own rule (isOrderable), so the two screens always agree.
 */
export function needsOptions(dish: ManagerDish): boolean {
  if (!dish.available) return false
  const item: MenuItem = {
    id: dish.id,
    nameEn: dish.name_en,
    nameBn: '',
    descriptionEn: '',
    descriptionBn: '',
    price: dish.price,
    photoPath: null,
    available: true,
    groups: dish.groups.map((group, index) => ({
      id: `group-${index}`,
      nameEn: '',
      nameBn: '',
      minSelect: group.minSelect,
      maxSelect: group.maxSelect,
      options: Array.from({ length: group.optionCount }, (_, n) => ({
        id: `option-${index}-${n}`,
        nameEn: '',
        nameBn: '',
        priceDelta: 0,
      })),
    })),
  }
  return !isOrderable(item)
}
```

Run: `npm test -- tests/unit/menu-manager.test.ts`
Expected: PASS (4).

- [ ] **Step 4: Tables — show what toggling and new codes did**

In `src/app/app/tables/actions.ts`, replace `setTableActive` and `regenerateQrCode` with:

```ts
// useActionState passes (prev, formData) after the bound arguments; both are unused here
/* eslint-disable-next-line @typescript-eslint/no-unused-vars */
export async function setTableActive(tableId: string, active: boolean, _prev: FormState, _form: FormData): Promise<FormState> {
  const staff = await requireStaff(['manager'])
  const id = parseId(tableId)
  if (!id || typeof active !== 'boolean') return { error: 'Table not found' }
  const supabase = await createClient()
  const { data, error } = await supabase
    .from('tables')
    .update({ active })
    .eq('id', id)
    .eq('restaurant_id', staff.restaurantId)
    .select('id')
  if (error) return { error: fail('set table active', error) }
  if (data.length === 0) return { error: 'Table not found' }
  revalidatePath('/app/tables')
  return {}
}

/* eslint-disable-next-line @typescript-eslint/no-unused-vars */
export async function regenerateQrCode(tableId: string, _prev: FormState, _form: FormData): Promise<FormState> {
  const staff = await requireStaff(['manager'])
  const id = parseId(tableId)
  if (!id) return { error: 'Table not found' }
  const supabase = await createClient()
  const { data, error } = await supabase
    .from('tables')
    .update({ qr_code: newQrCode() })
    .eq('id', id)
    .eq('restaurant_id', staff.restaurantId)
    .select('label')
  if (error) return { error: fail('regenerate QR code', error) }
  if (data.length === 0) return { error: 'Table not found' }
  revalidatePath('/app/tables')
  return { message: `New code made for ${data[0].label}. Print its new QR card: the old one no longer works.` }
}
```

Replace `src/app/app/tables/table-row.tsx` with:

```tsx
'use client'

import Link from 'next/link'
import { useActionState } from 'react'
import { renameTable, setTableActive, regenerateQrCode } from './actions'
import { ConfirmSubmit } from '@/components/confirm-submit'
import { FormMessage } from '@/components/form-message'
import type { FormState } from '@/lib/forms'

export type TableRowData = { id: string; label: string; qr_code: string; active: boolean }

export function TableRow({ table }: { table: TableRowData }) {
  const [state, renameAction, pending] = useActionState<FormState, FormData>(renameTable.bind(null, table.id), {})
  const [toggleState, toggleAction, toggling] = useActionState<FormState, FormData>(
    setTableActive.bind(null, table.id, !table.active),
    {},
  )
  const [codeState, codeAction, regenerating] = useActionState<FormState, FormData>(
    regenerateQrCode.bind(null, table.id),
    {},
  )
  const toggleLabel = table.active ? 'Disable' : 'Enable'

  return (
    <tr className="border-b align-top">
      <td className="py-2 pr-4">
        <form action={renameAction} className="flex gap-2">
          <input
            name="label"
            defaultValue={table.label}
            aria-label={`Label for ${table.label}`}
            className="w-32 rounded-md border border-neutral-300 px-2 py-1"
          />
          <button disabled={pending} className="btn-secondary">Rename</button>
        </form>
        <FormMessage state={state} />
      </td>
      <td className="py-2 pr-4">{table.active ? 'Active' : 'Disabled'}</td>
      <td className="py-2 pr-4">
        <Link
          href={`/t/${table.qr_code}`}
          target="_blank"
          aria-label={`Open ${table.label} customer page`}
          className="underline"
        >
          Open
        </Link>
      </td>
      <td className="py-2">
        <div className="flex gap-2">
          <form action={toggleAction}>
            <button disabled={toggling} className="btn-secondary" aria-label={`${toggleLabel} ${table.label}`}>
              {toggleLabel}
            </button>
          </form>
          <form action={codeAction}>
            <ConfirmSubmit
              message={`Make a new QR code for ${table.label}? The old printed code will stop working.`}
              disabled={regenerating}
              className="btn-secondary"
              aria-label={`New code for ${table.label}`}
            >
              New code
            </ConfirmSubmit>
          </form>
        </div>
        {/* Outside the forms: e2e reads the add-tables form's status with page.locator('form'). */}
        <FormMessage state={toggleState} />
        <FormMessage state={codeState} />
      </td>
    </tr>
  )
}
```

- [ ] **Step 5: Menu — results, honest labels and "Needs options"**

In `src/app/app/menu/actions.ts`, add below `const CATEGORY_NOT_FOUND = 'Category not found'`:

```ts
const DISH_NOT_FOUND = 'Dish not found. It may have been deleted.'
```

and replace `moveCategory`, `setDishAvailable`, `moveDish` and `deleteDish` with:

```ts
// useActionState passes (prev, formData) after the bound arguments; both are unused here
/* eslint-disable-next-line @typescript-eslint/no-unused-vars */
export async function moveCategory(categoryId: string, direction: Direction, _prev: FormState, _form: FormData): Promise<FormState> {
  const staff = await requireStaff(['manager'])
  const id = parseId(categoryId)
  if (!id || !isDirection(direction)) return { error: CATEGORY_NOT_FOUND }

  const supabase = await createClient()
  const { data, error } = await supabase
    .from('menu_categories')
    .select('id')
    .eq('restaurant_id', staff.restaurantId)
    .order('sort')
    .order('created_at')
    .order('id')
  if (error) return { error: fail('read categories', error) }
  const order = moveInOrder(data.map((row) => row.id), id, direction)
  if (!order) return {} // already first or last

  // Rewrite sort as 0..n-1 so the order stays clean however rows were created.
  const results = await Promise.all(
    order.map((rowId, sort) =>
      supabase.from('menu_categories').update({ sort }).eq('id', rowId).eq('restaurant_id', staff.restaurantId),
    ),
  )
  const failed = results.find((result) => result.error)?.error
  if (failed) return { error: fail('reorder categories', failed) }
  revalidatePath(MENU)
  return {}
}
```

```ts
/* eslint-disable-next-line @typescript-eslint/no-unused-vars */
export async function setDishAvailable(itemId: string, available: boolean, _prev: FormState, _form: FormData): Promise<FormState> {
  const staff = await requireStaff(['manager'])
  const id = parseId(itemId)
  if (!id || typeof available !== 'boolean') return { error: DISH_NOT_FOUND }
  const supabase = await createClient()
  const { data, error } = await supabase
    .from('menu_items')
    .update({ available })
    .eq('id', id)
    .eq('restaurant_id', staff.restaurantId)
    .select('id')
  if (error) return { error: fail('set dish availability', error) }
  if (data.length === 0) return { error: DISH_NOT_FOUND }
  revalidatePath(MENU)
  return {}
}

/* eslint-disable-next-line @typescript-eslint/no-unused-vars */
export async function moveDish(itemId: string, direction: Direction, _prev: FormState, _form: FormData): Promise<FormState> {
  const staff = await requireStaff(['manager'])
  const id = parseId(itemId)
  if (!id || !isDirection(direction)) return { error: DISH_NOT_FOUND }

  const supabase = await createClient()
  const { data: dish, error: dishError } = await supabase
    .from('menu_items')
    .select('category_id')
    .eq('id', id)
    .eq('restaurant_id', staff.restaurantId)
    .maybeSingle()
  if (dishError) return { error: fail('read dish', dishError) }
  if (!dish) return { error: DISH_NOT_FOUND }

  const { data: siblings, error } = await supabase
    .from('menu_items')
    .select('id')
    .eq('restaurant_id', staff.restaurantId)
    .eq('category_id', dish.category_id)
    .order('sort')
    .order('created_at')
    .order('id')
  if (error) return { error: fail('read dishes', error) }
  const order = moveInOrder(siblings.map((row) => row.id), id, direction)
  if (!order) return {} // already first or last

  const results = await Promise.all(
    order.map((rowId, sort) =>
      supabase.from('menu_items').update({ sort }).eq('id', rowId).eq('restaurant_id', staff.restaurantId),
    ),
  )
  const failed = results.find((result) => result.error)?.error
  if (failed) return { error: fail('reorder dishes', failed) }
  revalidatePath(MENU)
  return {}
}

/* eslint-disable-next-line @typescript-eslint/no-unused-vars */
export async function deleteDish(itemId: string, _prev: FormState, _form: FormData): Promise<FormState> {
  const staff = await requireStaff(['manager'])
  const id = parseId(itemId)
  if (!id) return { error: DISH_NOT_FOUND }
  const supabase = await createClient()
  // Option groups and options go with it (on delete cascade); the photo object is deleted after.
  const { data, error } = await supabase
    .from('menu_items')
    .delete()
    .eq('id', id)
    .eq('restaurant_id', staff.restaurantId)
    .select('photo_path')
  if (error) return { error: fail('delete dish', error) }
  if (data.length === 0) return { error: DISH_NOT_FOUND }
  const photo = data[0].photo_path
  if (photo) await removeImage(supabase, photo)
  revalidatePath(MENU)
  return {}
}
```

Replace `src/app/app/menu/category-section.tsx` with:

```tsx
'use client'

import Link from 'next/link'
import { useActionState } from 'react'
import { deleteCategory, deleteDish, moveCategory, moveDish, setDishAvailable, updateCategory } from './actions'
import { Field } from '@/components/field'
import { ConfirmSubmit } from '@/components/confirm-submit'
import { FormMessage } from '@/components/form-message'
import { formKey, type FormState } from '@/lib/forms'
import { formatTaka } from '@/lib/money'

export type CategoryData = { id: string; name_en: string; name_bn: string }
export type DishRowData = {
  id: string
  category_id: string
  name_en: string
  price: number
  available: boolean
  /** Available, yet customers can't order it: a required option group is short of options. */
  needsOptions: boolean
}

type Props = { category: CategoryData; dishes: DishRowData[]; isFirst: boolean; isLast: boolean }

export function CategorySection({ category, dishes, isFirst, isLast }: Props) {
  const [saveState, saveAction, saving] = useActionState<FormState, FormData>(
    updateCategory.bind(null, category.id),
    {},
  )
  const [deleteState, deleteAction, deleting] = useActionState<FormState, FormData>(
    deleteCategory.bind(null, category.id),
    {},
  )
  const [upState, upAction, movingUp] = useActionState<FormState, FormData>(
    moveCategory.bind(null, category.id, 'up'),
    {},
  )
  const [downState, downAction, movingDown] = useActionState<FormState, FormData>(
    moveCategory.bind(null, category.id, 'down'),
    {},
  )
  const v = saveState.values
  const initial = { nameEn: category.name_en, nameBn: category.name_bn }

  return (
    <section aria-label={`Category ${category.name_en}`} className="space-y-3 rounded-lg border p-4">
      <div className="flex flex-wrap items-center gap-2">
        <h2 className="mr-auto text-lg font-semibold">{category.name_en}</h2>
        <form action={upAction}>
          <button disabled={isFirst || movingUp} className="btn-secondary">Move up</button>
        </form>
        <form action={downAction}>
          <button disabled={isLast || movingDown} className="btn-secondary">Move down</button>
        </form>
        <form action={deleteAction}>
          <ConfirmSubmit message={`Delete the ${category.name_en} category?`} disabled={deleting} className="btn-secondary">
            Delete category
          </ConfirmSubmit>
        </form>
      </div>
      <FormMessage state={upState} />
      <FormMessage state={downState} />
      <FormMessage state={deleteState} />

      <form key={formKey(saveState, initial)} action={saveAction} className="flex flex-wrap items-end gap-3">
        <Field
          label="Name in English"
          name="nameEn"
          defaultValue={v?.nameEn ?? initial.nameEn}
          required
          className="w-48 rounded-md border border-neutral-300 px-3 py-2"
        />
        <Field
          label="Name in Bangla (optional)"
          name="nameBn"
          lang="bn"
          defaultValue={v?.nameBn ?? initial.nameBn}
          className="w-48 rounded-md border border-neutral-300 px-3 py-2"
        />
        <button disabled={saving} className="btn-secondary">Save category</button>
      </form>
      <FormMessage state={saveState} />

      {dishes.length === 0 ? (
        <p className="text-sm text-neutral-600">No dishes in this category yet.</p>
      ) : (
        <table className="w-full text-left text-sm">
          <thead>
            <tr className="border-b">
              <th className="py-2 pr-4">Dish</th>
              <th className="py-2 pr-4">Price</th>
              <th className="py-2 pr-4">Today</th>
              <th className="py-2">Actions</th>
            </tr>
          </thead>
          <tbody>
            {dishes.map((dish, index) => (
              <DishRow key={dish.id} dish={dish} isFirst={index === 0} isLast={index === dishes.length - 1} />
            ))}
          </tbody>
        </table>
      )}
    </section>
  )
}

function DishRow({ dish, isFirst, isLast }: { dish: DishRowData; isFirst: boolean; isLast: boolean }) {
  const [availability, availabilityAction, togglingAvailability] = useActionState<FormState, FormData>(
    setDishAvailable.bind(null, dish.id, !dish.available),
    {},
  )
  const [up, upAction, movingUp] = useActionState<FormState, FormData>(moveDish.bind(null, dish.id, 'up'), {})
  const [down, downAction, movingDown] = useActionState<FormState, FormData>(moveDish.bind(null, dish.id, 'down'), {})
  const [removal, removeAction, removing] = useActionState<FormState, FormData>(deleteDish.bind(null, dish.id), {})
  const name = dish.name_en
  const availabilityLabel = dish.available ? 'Mark unavailable' : 'Mark available'

  return (
    <tr className="border-b align-top">
      <th scope="row" className="py-2 pr-4 font-medium">{name}</th>
      <td className="whitespace-nowrap py-2 pr-4">{formatTaka(dish.price)}</td>
      <td className="py-2 pr-4">
        {dish.available ? 'Available today' : 'Unavailable today'}
        {dish.needsOptions && (
          <span
            className="mt-1 block w-fit rounded-full bg-amber-100 px-2 py-0.5 text-xs font-medium text-amber-900"
            title="A required option group has fewer options than it asks for, so customers can't order this dish."
          >
            Needs options
          </span>
        )}
      </td>
      <td className="py-2">
        <div className="flex flex-wrap gap-2">
          <Link href={`/app/menu/items/${dish.id}`} aria-label={`Edit ${name}`} className="btn-secondary">
            Edit
          </Link>
          <form action={availabilityAction}>
            <button disabled={togglingAvailability} className="btn-secondary" aria-label={`${availabilityLabel}: ${name}`}>
              {availabilityLabel}
            </button>
          </form>
          <form action={upAction}>
            <button disabled={isFirst || movingUp} className="btn-secondary" aria-label={`Move up: ${name}`}>
              Move up
            </button>
          </form>
          <form action={downAction}>
            <button disabled={isLast || movingDown} className="btn-secondary" aria-label={`Move down: ${name}`}>
              Move down
            </button>
          </form>
          <form action={removeAction}>
            <ConfirmSubmit
              message={`Delete ${name}? Its options will be deleted too.`}
              disabled={removing}
              className="btn-secondary"
              aria-label={`Delete ${name}`}
            >
              Delete
            </ConfirmSubmit>
          </form>
        </div>
        <FormMessage state={availability} />
        <FormMessage state={up} />
        <FormMessage state={down} />
        <FormMessage state={removal} />
      </td>
    </tr>
  )
}
```

Replace `src/app/app/menu/page.tsx` with:

```tsx
import { requireStaff } from '@/lib/auth/staff'
import { createClient } from '@/lib/supabase/server'
import { needsOptions, type ManagerDishGroup } from '@/lib/menu/manager'
import { AddCategoryForm } from './add-category-form'
import { AddDishForm } from './add-dish-form'
import { CategorySection } from './category-section'

export default async function MenuPage() {
  const staff = await requireStaff(['manager'])
  const supabase = await createClient()
  const [categories, dishes, groups, options] = await Promise.all([
    supabase
      .from('menu_categories')
      .select('id, name_en, name_bn')
      .eq('restaurant_id', staff.restaurantId)
      .order('sort')
      .order('created_at')
      .order('id'),
    supabase
      .from('menu_items')
      .select('id, category_id, name_en, price, available')
      .eq('restaurant_id', staff.restaurantId)
      .order('sort')
      .order('created_at')
      .order('id'),
    supabase.from('option_groups').select('id, item_id, min_select, max_select').eq('restaurant_id', staff.restaurantId),
    supabase.from('options').select('group_id').eq('restaurant_id', staff.restaurantId),
  ])
  if (categories.error) throw categories.error
  if (dishes.error) throw dishes.error
  if (groups.error) throw groups.error
  if (options.error) throw options.error

  // "Needs options" uses the customer menu's rule: each group's rules against how many options it has.
  const optionCounts = new Map<string, number>()
  for (const option of options.data) optionCounts.set(option.group_id, (optionCounts.get(option.group_id) ?? 0) + 1)
  const groupsByDish = new Map<string, ManagerDishGroup[]>()
  for (const group of groups.data) {
    const list = groupsByDish.get(group.item_id) ?? []
    list.push({ minSelect: group.min_select, maxSelect: group.max_select, optionCount: optionCounts.get(group.id) ?? 0 })
    groupsByDish.set(group.item_id, list)
  }
  const rows = dishes.data.map((dish) => ({
    ...dish,
    needsOptions: needsOptions({ ...dish, groups: groupsByDish.get(dish.id) ?? [] }),
  }))

  return (
    <section className="max-w-4xl space-y-8">
      <div>
        <h1 className="text-xl font-semibold">Menu</h1>
        <p className="mt-1 text-sm text-neutral-600">
          Customers see categories and dishes in this order. Add a Bangla name to show it when a customer switches
          to বাংলা.
        </p>
      </div>
      <div className="grid gap-6 lg:grid-cols-2">
        <AddCategoryForm />
        {categories.data.length > 0 ? (
          <AddDishForm categories={categories.data} />
        ) : (
          <p className="text-neutral-600">Add a category first, then add dishes to it.</p>
        )}
      </div>
      {categories.data.map((category, index) => (
        <CategorySection
          key={category.id}
          category={category}
          dishes={rows.filter((dish) => dish.category_id === category.id)}
          isFirst={index === 0}
          isLast={index === categories.data.length - 1}
        />
      ))}
    </section>
  )
}
```

- [ ] **Step 6: Staff — say who was deactivated**

In `src/app/app/staff/actions.ts`, replace `setStaffActive` with:

```ts
// useActionState passes (prev, formData) after the bound arguments; both are unused here
/* eslint-disable-next-line @typescript-eslint/no-unused-vars */
export async function setStaffActive(staffId: string, active: boolean, _prev: FormState, _form: FormData): Promise<FormState> {
  const manager = await requireStaff(['manager'])
  const id = parseId(staffId)
  if (!id || typeof active !== 'boolean') return { error: 'Staff member not found' }
  if (id === manager.staffId) return { error: "You can't deactivate your own account" }
  const supabase = await createClient()
  const { data: member, error: readError } = await supabase
    .from('staff')
    .select('id, name, is_owner')
    .eq('id', id)
    .eq('restaurant_id', manager.restaurantId)
    .maybeSingle()
  if (readError) return { error: fail('read staff', readError) }
  if (!member) return { error: 'Staff member not found' }
  // The owner can't be deactivated (also enforced by a DB trigger).
  if (member.is_owner) return { error: "The restaurant owner can't be deactivated" }
  const { error } = await supabase
    .from('staff')
    .update({ active })
    .eq('id', id)
    .eq('restaurant_id', manager.restaurantId)
  if (error) return { error: fail('update staff', error) }
  revalidatePath('/app/staff')
  return { message: active ? `${member.name} can log in again.` : `${member.name} can no longer log in.` }
}
```

Replace `src/app/app/staff/staff-row.tsx` with:

```tsx
'use client'

import { useActionState } from 'react'
import { resetStaffPassword, setStaffActive, type ResetState } from './actions'
import { ConfirmSubmit } from '@/components/confirm-submit'
import { FormMessage } from '@/components/form-message'
import type { FormState } from '@/lib/forms'
import { formatBdMobile } from '@/lib/phone'
import { pushStatusLabel } from '@/lib/push/status'
import type { StaffRole } from '@/lib/auth/staff'

export type StaffRowData = {
  id: string
  name: string
  role: StaffRole
  phone: string | null
  active: boolean
  must_change_password: boolean
  is_owner: boolean
  on_shift: boolean
}

function statusOf(member: StaffRowData): string {
  if (!member.active) return 'Deactivated'
  if (member.must_change_password) return 'Waiting for first login'
  return 'Active'
}

type Props = { member: StaffRowData; isMe: boolean; pushDevices: number }

export function StaffRow({ member, isMe, pushDevices }: Props) {
  const [state, resetAction, pending] = useActionState<ResetState, FormData>(
    resetStaffPassword.bind(null, member.id),
    {},
  )
  const [activeState, activeAction, toggling] = useActionState<FormState, FormData>(
    setStaffActive.bind(null, member.id, !member.active),
    {},
  )
  const toggle = member.active ? 'Deactivate' : 'Reactivate'

  return (
    <tr className="border-b align-top">
      <td className="py-2 pr-4">{member.name}{isMe && ' (you)'}</td>
      <td className="py-2 pr-4">{member.phone ? formatBdMobile(member.phone) : 'Email login'}</td>
      <td className="py-2 pr-4 capitalize">{member.role}{member.is_owner && ' · Owner'}</td>
      <td className="py-2 pr-4">{statusOf(member)}</td>
      <td className="py-2 pr-4">{member.role === 'waiter' ? (member.on_shift ? 'On shift' : 'Off shift') : '—'}</td>
      <td className="py-2 pr-4">{pushStatusLabel(pushDevices)}</td>
      <td className="py-2">
        {!isMe && !member.is_owner && (
          <div className="flex flex-wrap gap-2">
            {member.phone && (
              <form action={resetAction}>
                <ConfirmSubmit
                  message={`Reset ${member.name}'s password? Their current password will stop working.`}
                  disabled={pending}
                  className="btn-secondary"
                  aria-label={`Reset password for ${member.name}`}
                >
                  Reset password
                </ConfirmSubmit>
              </form>
            )}
            <form action={activeAction}>
              <button disabled={toggling} className="btn-secondary" aria-label={`${toggle} ${member.name}`}>
                {toggle}
              </button>
            </form>
          </div>
        )}
        <FormMessage state={state} />
        <FormMessage state={activeState} />
        {state.tempPassword && (
          <input
            readOnly
            value={state.tempPassword}
            aria-label={`New temporary password for ${member.name}`}
            onFocus={(event) => event.currentTarget.select()}
            className="mt-1 w-40 rounded-md border border-neutral-300 bg-neutral-50 px-2 py-1 font-mono text-sm"
          />
        )}
      </td>
    </tr>
  )
}
```

- [ ] **Step 7: Logo — confirm the removal**

In `src/app/app/settings/actions.ts`, replace `removeLogo` with:

```ts
// useActionState passes (prev, formData); both are unused here
/* eslint-disable-next-line @typescript-eslint/no-unused-vars */
export async function removeLogo(_prev: FormState, _form: FormData): Promise<FormState> {
  const staff = await requireStaff(['manager'])
  const supabase = await createClient()
  const { data: restaurant, error: readError } = await supabase
    .from('restaurants')
    .select('logo_path')
    .eq('id', staff.restaurantId)
    .single()
  if (readError) return { error: fail('read restaurant', readError) }
  if (!restaurant.logo_path) return { message: 'Logo removed' } // already gone (another tab removed it)

  const { error } = await supabase.from('restaurants').update({ logo_path: null }).eq('id', staff.restaurantId)
  if (error) return { error: fail('clear logo', error) }
  await removeImage(supabase, restaurant.logo_path)
  revalidatePath('/app', 'layout')
  return { message: 'Logo removed' }
}
```

Replace `src/app/app/settings/logo-form.tsx` with:

```tsx
'use client'

import Image from 'next/image'
import { useActionState } from 'react'
import { removeLogo, uploadLogo } from './actions'
import { Field } from '@/components/field'
import { ConfirmSubmit } from '@/components/confirm-submit'
import { FormMessage } from '@/components/form-message'
import { useImageSizeGuard } from '@/components/use-image-size-guard'
import type { FormState } from '@/lib/forms'

export function LogoForm({ restaurantName, logoUrl }: { restaurantName: string; logoUrl: string | null }) {
  const [state, formAction, pending] = useActionState<FormState, FormData>(uploadLogo, {})
  const [removeState, removeAction, removing] = useActionState<FormState, FormData>(removeLogo, {})
  const guard = useImageSizeGuard()
  return (
    <div className="space-y-3">
      {logoUrl ? (
        <Image
          src={logoUrl}
          alt={`${restaurantName} logo`}
          width={96}
          height={96}
          className="h-24 w-24 rounded-md border object-contain"
        />
      ) : (
        <p className="text-sm text-neutral-600">No logo yet.</p>
      )}
      <form action={formAction} onSubmit={guard.onSubmit} className="flex flex-wrap items-end gap-3">
        <Field label="Logo image" name="logo" type="file" accept="image/jpeg,image/png,image/webp" className="text-sm" {...guard.inputProps} />
        <button disabled={pending} className="btn">Upload logo</button>
      </form>
      <p className="text-sm text-neutral-600">JPEG, PNG or WebP, up to 4 MB. A square logo looks best.</p>
      <FormMessage state={guard.error ? { error: guard.error } : state} />
      {logoUrl && (
        <form action={removeAction}>
          <ConfirmSubmit message="Remove the logo?" disabled={removing} className="btn-secondary">
            Remove logo
          </ConfirmSubmit>
        </form>
      )}
      {/* Outside the form above, which disappears once the logo is gone. */}
      <FormMessage state={removeState} />
    </div>
  )
}
```

- [ ] **Step 8: Customer polish — steady gutter, drag-release on the backdrop**

Append to `src/app/globals.css`:

```css
html {
  /* Keep the layout still when a modal dialog locks page scrolling and the scrollbar disappears. */
  scrollbar-gutter: stable;
}
```

Replace `src/app/t/[qrCode]/use-modal-dialog.ts` with:

```ts
import { useEffect, useRef, type MouseEvent, type PointerEvent, type SyntheticEvent } from 'react'

type Options = {
  /** Close when the backdrop is clicked. Off for sheets where a stray tap would throw away choices. */
  closeOnBackdrop?: boolean
}

/**
 * Drives a native <dialog> as a modal: showModal() gives focus containment and an inert background,
 * the page behind stops scrolling, Escape (and backdrop clicks unless turned off) call onClose, and focus
 * returns to the opener (passed in, because iOS Safari does not focus buttons on tap) when it unmounts.
 * A press that starts inside the dialog and is released on the backdrop (a drag, a text selection) does not
 * count as a backdrop click.
 */
export function useModalDialog(
  onClose: () => void,
  opener: HTMLElement | null,
  { closeOnBackdrop = true }: Options = {},
) {
  const ref = useRef<HTMLDialogElement>(null)
  const pressStartedOnBackdrop = useRef(false)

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
    onPointerDown: (event: PointerEvent<HTMLDialogElement>) => {
      pressStartedOnBackdrop.current = event.target === event.currentTarget
    },
    // The dialog element fills the screen as the backdrop; a click that started and ended on it closes.
    onClick: (event: MouseEvent<HTMLDialogElement>) => {
      const startedOnBackdrop = pressStartedOnBackdrop.current
      pressStartedOnBackdrop.current = false
      if (closeOnBackdrop && startedOnBackdrop && event.target === event.currentTarget) onClose()
    },
  }
}
```

- [ ] **Step 9: Run unit tests, lint and type-check**

Run: `npm test && npm run lint && npx tsc --noEmit`
Expected: PASS — 39 files, 455 tests (451 + menu-manager 4); no lint or type errors.

- [ ] **Step 10: Update the e2e button names and write the UX-pass spec**

The dish buttons' names now start with their visible text. Update the existing specs:

```bash
perl -pi -e "s/'Mark (Fish Curry|Mango Lassi) unavailable'/'Mark unavailable: \$1'/g; s/'Mark (Fish Curry|Mango Lassi) available'/'Mark available: \$1'/g; s/'Move Beef Tehari up'/'Move up: Beef Tehari'/g" e2e/checkout.spec.ts e2e/customer-menu.spec.ts e2e/menu.spec.ts
grep -c "Mark unavailable: \|Mark available: \|Move up: Beef Tehari" e2e/checkout.spec.ts e2e/customer-menu.spec.ts e2e/menu.spec.ts
```

Expected: `e2e/checkout.spec.ts:4`, `e2e/customer-menu.spec.ts:6`, `e2e/menu.spec.ts:3`.

`e2e/ux-pass.spec.ts`:

```ts
import { test, expect, type BrowserContext, type Page } from '@playwright/test'
import { TINY_PNG, addDish, addOptionGroup, createStaff, orderDishes, setUpOrderingRestaurant } from './helpers'

// One restaurant for the whole file (sign-ups are rate limited).
test.describe.configure({ mode: 'serial' })
test.setTimeout(120_000)

let managerContext: BrowserContext
let manager: Page
let tables: string[]

test.beforeAll(async ({ browser }) => {
  test.setTimeout(240_000)
  managerContext = await browser.newContext()
  manager = await managerContext.newPage()
  tables = await setUpOrderingRestaurant(manager, 'Polish Cafe', 2)
})

test.afterAll(async () => {
  await managerContext.close()
})

test('table, staff and logo actions say what they did', async () => {
  await manager.goto('/app/tables')
  manager.once('dialog', (dialog) => dialog.accept())
  await manager.getByRole('button', { name: 'New code for T2' }).click()
  const row = manager.getByRole('row').filter({ has: manager.getByLabel('Label for T2', { exact: true }) })
  await expect(row.getByRole('status')).toHaveText(
    'New code made for T2. Print its new QR card: the old one no longer works.',
  )

  await createStaff(manager, 'Dina Kitchen', 'kitchen')
  await manager.getByRole('button', { name: 'Deactivate Dina Kitchen' }).click()
  const staffRow = manager.getByRole('row', { name: /Dina Kitchen/ })
  await expect(staffRow.getByRole('status')).toHaveText('Dina Kitchen can no longer log in.')
  await expect(staffRow.getByRole('button', { name: 'Reactivate Dina Kitchen' })).toBeVisible()

  await manager.goto('/app/settings')
  const logo = manager.getByRole('region', { name: 'Logo', exact: true })
  await logo.getByLabel('Logo image').setInputFiles({ name: 'logo.png', mimeType: 'image/png', buffer: TINY_PNG })
  await logo.getByRole('button', { name: 'Upload logo' }).click()
  await expect(logo.getByRole('status')).toHaveText('Logo saved')
  manager.once('dialog', (dialog) => dialog.accept())
  await logo.getByRole('button', { name: 'Remove logo' }).click()
  await expect(logo.getByRole('status').filter({ hasText: 'Logo removed' })).toBeVisible()
  await expect(logo.getByText('No logo yet.')).toBeVisible()
})

test('a dish whose required option group has no options is flagged "Needs options"', async () => {
  await addDish(manager, { category: 'Mains', nameEn: 'Combo Platter', price: '300' })
  await manager.getByRole('link', { name: 'Edit Combo Platter' }).click()
  await addOptionGroup(manager, { nameEn: 'Choice', min: 1, max: 1 })

  await manager.goto('/app/menu')
  const mains = manager.getByRole('region', { name: 'Category Mains', exact: true })
  await expect(mains.getByRole('row', { name: /Combo Platter/ })).toContainText('Needs options')
  await expect(mains.getByRole('row', { name: /Chicken Biryani/ })).not.toContainText('Needs options')
  // Accessible names start with the visible text.
  await expect(mains.getByRole('button', { name: 'Mark unavailable: Combo Platter', exact: true })).toBeVisible()
  await expect(mains.getByRole('button', { name: 'Move up: Combo Platter', exact: true })).toBeVisible()
})

test('My table shows the inactive notice when the table is disabled mid-visit', async ({ page }) => {
  await orderDishes(page, tables[0], ['Mango Lassi'])
  await manager.goto('/app/tables')
  await manager.getByRole('button', { name: 'Disable T1' }).click()
  await expect(manager.getByRole('button', { name: 'Enable T1' })).toBeVisible()
  try {
    await expect(page.getByRole('alert').filter({ hasText: 'This code is no longer active' })).toBeVisible({
      timeout: 15_000,
    })
    await expect(page.getByText('Please ask a staff member for help.')).toBeVisible()
    await expect(page.getByText("Couldn't refresh. Trying again…")).toHaveCount(0)
  } finally {
    await manager.getByRole('button', { name: 'Enable T1' }).click()
    await expect(manager.getByRole('button', { name: 'Disable T1' })).toBeVisible()
  }
})

test('a drag released on the backdrop keeps the cart open; a click on the backdrop closes it', async ({ page }) => {
  await page.goto(tables[1])
  await page.getByRole('button', { name: 'Add Mango Lassi', exact: true }).click()
  const sheet = page.getByRole('dialog', { name: 'Mango Lassi' })
  await sheet.getByRole('button', { name: /^Add to cart/ }).click()
  await expect(sheet).toHaveCount(0)

  await page.getByRole('button', { name: /^View cart/ }).click()
  const cart = page.getByRole('dialog', { name: 'Your cart' })
  const heading = await cart.getByRole('heading', { name: 'Your cart' }).boundingBox()
  if (!heading) throw new Error('the cart heading has no box')
  // Press inside the panel, release on the backdrop (top-left corner).
  await page.mouse.move(heading.x + 5, heading.y + heading.height / 2)
  await page.mouse.down()
  await page.mouse.move(5, 5, { steps: 5 })
  await page.mouse.up()
  await expect(cart).toBeVisible()

  await page.mouse.click(5, 5)
  await expect(cart).toHaveCount(0)
})
```

- [ ] **Step 11: Run the affected e2e specs**

Run: `npm run test:e2e -- e2e/ux-pass.spec.ts e2e/menu.spec.ts e2e/checkout.spec.ts e2e/customer-menu.spec.ts e2e/tables.spec.ts e2e/staff.spec.ts e2e/settings.spec.ts e2e/qr-print.spec.ts --workers=1`
Expected: 34 passed (ux-pass 4, menu 6, checkout 3, customer-menu 7, tables 6, staff 4, settings 3, qr-print 1).

- [ ] **Step 12: Commit**

```bash
git add src/lib/menu/manager.ts src/app/app/tables src/app/app/menu/actions.ts src/app/app/menu/category-section.tsx src/app/app/menu/page.tsx src/app/app/staff src/app/app/settings src/app/globals.css "src/app/t/[qrCode]/use-modal-dialog.ts" tests/unit/menu-manager.test.ts e2e/checkout.spec.ts e2e/customer-menu.spec.ts e2e/menu.spec.ts e2e/ux-pass.spec.ts
git commit -m "fix: show the result of every manager action, align button names, flag dishes that need options" -m "Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
```

---
### Task 13: Docs and full verification

**Files:**
- Modify: `README.md` (Help calls & push, PWA, Scripts table, Ordering polling note)

- [ ] **Step 1: Document help calls, push and the installable app**

In `README.md`, in the **Ordering** section, replace

```markdown
Customers' My table page polls every 5 seconds.
```

with

```markdown
Customers' My table page polls every 5 seconds while an order or help call is in progress and every 20 seconds once everything on the tab is settled.
```

Add these rows to the **Scripts** table:

```markdown
| `npm run cron:target -- https://<host>` | Store the app URL and `CRON_SECRET` in Supabase Vault so escalated help calls are re-pushed (`-- --clear` removes them). See "Help-call escalation" |
| `node scripts/add-push-env.mjs` | Generate VAPID keys (web-push CLI) and a `CRON_SECRET` into `.env.local`; prints names only |
| `node scripts/make-icons.mjs` | Redraw the app icons in `public/` |
```

and append:

```markdown
## Help calls and push notifications

- Customers tap **Help** (menu and My table) → Call waiter / Bring the bill / Water. The `callHelp` server action calls `call_help` with the **service role**; it opens the table's tab if needed (a tab may have no orders), returns the call already open for a repeated tap, and refuses a call within 20 seconds of the previous one or a 7th call in 10 minutes. Help calls work while ordering is paused.
- Waiters see calls live on **Live tables** (with sound after **Enable sound**), take one with **I'm on it** (the first tap wins) and finish it with **Done**; managers can finish any call. Closing a tab cancels its open calls. `help_calls` are read-only for staff (RLS) and never deleted.
- Web Push uses VAPID keys: `NEXT_PUBLIC_VAPID_PUBLIC_KEY` (public), `VAPID_PRIVATE_KEY` and `VAPID_SUBJECT` (server-only, read only in `src/lib/push/config.ts`). Run `node scripts/add-push-env.mjs` once for local values; set your own in production (`VAPID_SUBJECT` = `mailto:` or `https:` contact). Without them nothing is pushed and everything else still works.
- Who gets a push: new help calls and escalations go to active **waiters on shift**, or to every active **manager** when no waiter is on shift; "order ready" and "new table to confirm" go to waiters on shift only. Waiters switch **On shift** in the header; managers see each waiter's shift and push status on **Staff** and **Overview**.
- Push subscriptions are saved per phone through `save_push_subscription` (own rows only). Endpoints and keys are read only by the server; subscriptions a push service reports as gone (404/410) are deleted.

## Installing the staff app (PWA)

- `/manifest.webmanifest` and `public/sw.js` make `/app` installable. Waiters open **Live tables**, follow **Phone setup** to add Servdeck to the home screen, then tap **Enable notifications**.
- iPhone: notifications only work for the home-screen app (iOS 16.4 or later), opened from its icon.
- Push needs HTTPS. Locally, `npm run dev -- --experimental-https` serves `https://localhost:3000` for a desktop test; phones need a deployed HTTPS URL.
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
- Unit: 39 files, 455 tests PASS.
- pgTAP: `foundation_rls.test.sql` 56, `help_calls_rls.test.sql` 29, `help_calls_rpc.test.sql` 65, `help_escalation.test.sql` 19, `menu_rls.test.sql` 45, `ordering_rls.test.sql` 27, `ordering_rpc.test.sql` 83, `ordering_rpc_extra.test.sql` 21, `push_rpc.test.sql` 37 — `RESULT: PASS` (382).
- Playwright: 51 passed across 13 specs (auth 4, qr-print 1, settings 3, staff 4, tables 6, menu 6, customer-menu 7, checkout 3, kitchen 4, live-tables 3, help-calls 4, overview 2, ux-pass 4).

- [ ] **Step 3: Lint, type-check and build**

```bash
npm run lint
npx tsc --noEmit
npm run build
```

Expected: no errors; the build lists `/app/overview`, `/app/live`, `/api/push/escalations`, `/t/[qrCode]` and `/t/[qrCode]/table` as dynamic (`ƒ`) and `/manifest.webmanifest` as static.

- [ ] **Step 4: Confirm secrets and the service role stay where they belong**

Run: `grep -rln "SUPABASE_SECRET_KEY\|createAdminClient" src`
Expected: exactly `src/lib/supabase/admin.ts`, `src/app/app/staff/actions.ts`, `src/app/t/[qrCode]/order-actions.ts`, `src/app/t/[qrCode]/help-actions.ts`, `src/lib/push/notify.ts`, `src/lib/push/send.ts`, `src/app/api/push/escalations/route.ts`.

Run: `grep -rln "VAPID_PRIVATE_KEY\|VAPID_SUBJECT\|CRON_SECRET" src`
Expected: exactly `src/lib/push/config.ts`.

Run: `grep -rn "from('help_calls')\|from('orders')\|from('order_items')\|from('table_sessions')" src`
Expected: no output (these are read through RPCs and written only by definer RPCs).

Run: `grep -rn "Promise<void>" src/app/app/tables src/app/app/menu/actions.ts src/app/app/staff src/app/app/settings`
Expected: no output (every action those screens call returns `FormState`).

Run: `git status --short`
Expected: no `.env.local` and no untracked generated files.

- [ ] **Step 5: Manual smoke test (desktop push over HTTPS, then a phone)**

1. Stop the dev server, run `npm run dev -- --experimental-https`, sign in as a waiter in Chrome at `https://localhost:3000/app/live`, switch **On shift**, tap **Enable notifications** and allow them. In a second browser profile open one of the restaurant's table pages and tap **Help → Call waiter**. Expected: an OS notification "Table T1: Needs a waiter" within a few seconds; clicking it focuses Live tables; the call is in the Calls panel with a chime (after **Enable sound**).
2. Place an order at that table, accept and mark it ready from the kitchen. Expected: "Ready: Table T1 — Round 1 is ready to serve."
3. Call for water and leave it for 2+ minutes. Expected: the card turns red with **Escalated** within a minute or so (no re-push in dev: Vault has no app URL); the manager overview shows "Open calls 1 (1 escalated)".
4. Switch **On shift** off and call again. Expected: no notification for the waiter; a manager who enabled notifications gets it instead.
5. On an iPhone (iOS 16.4+) with a deployed HTTPS preview: open `/app/live`, Share → Add to Home Screen, open from the icon, Enable notifications, repeat step 1.
6. Production only, after deploying with `CRON_SECRET` and the VAPID keys set: run the `cron:target` command from "Help-call escalation" with the production values, leave a call open for 2+ minutes and expect "Still waiting: Table …".

Restart `npm run dev` without `--experimental-https` afterwards (the e2e suite uses `http://localhost:3000`).

- [ ] **Step 6: Commit**

```bash
git add README.md
git commit -m "docs: document help calls, push notifications, escalation setup and installing the staff app" -m "Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
```

If any check in Steps 2–5 needed a fix, commit it separately:

```bash
git add -A
git commit -m "chore: plan 4 verification fixes" -m "Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
```

---

## Self-Review

**Spec coverage**

| Spec | Where |
|---|---|
| §2 Staff platform: web app, waiters install it as a PWA for push | Task 8 (manifest, icons, service worker, Phone setup, Apple web-app tags) |
| §2 Help-call routing: all on-shift waiters notified, first "I'm on it" claims | Task 3 `push_recipients('floor')`, Task 4 `notifyHelpCall`, Task 2 `claim_help_call` (first wins), Task 7 panel |
| §3 `callHelp` with cooldown + Web Push to on-shift waiters | Task 2 `call_help` (cooldown, rate limit, idempotency), Task 5 `callHelp` + `after()` |
| §3 `sendPush` (VAPID, prune expired) | Task 4 `sendPush` (404/410 pruned, `last_success_at`) |
| §3 abuse protection: rate limits per session for help calls | Task 2 (20 s, 6 per 10 min, one active per type) |
| §4 `help_calls`, `push_subscriptions`, `staff.on_shift` | Task 1 tables, Task 2 `set_my_on_shift`, Task 3 subscription RPCs |
| §5.1 step 6 floating Help, three choices, "Waiter notified" → "On the way", cooldown | Task 6 (`HelpButton`, persistent live region, cooldown message), Task 5 action |
| §5.3 install + notifications prompt on first login; On shift toggle | Task 8 Phone setup on `/app/live`, Task 7 header toggle |
| §5.3 calls list (table, type, age), push + sound, I'm on it / Done | Task 7 panel + chime, Task 4/5 push |
| §5.3 ready orders: push when ready; Served | Task 10 `markOrderReady` → `notifyOrderReady` (Served exists since Plan 3) |
| §5.3 confirm new table / tables list | Plan 3; Task 10 adds the "new table" push |
| §5.4 live overview + today's order count and revenue (sum of paid tabs) | Task 3 `get_today_overview` (Asia/Dhaka), Task 11 `/app/overview` |
| §5.4 Staff: see who has push enabled | Task 11 Shift and Push columns |
| §6 call unclaimed 2 minutes → re-push; flagged on manager overview | Task 9 cron + route, Task 7 / Task 11 Escalated badge and count |
| §6 push blocked / not installed → in-app list with sound; manager sees status | Task 7 panel + chime, Task 8 blocked/unsupported texts, Task 11 status |
| §6 spam calls | Task 2 limits |
| §8 RLS tests: other restaurants can't read or write | Tasks 1–3, 9 pgTAP (cross-restaurant assertions in every file) |

**Roadmap carry-forward → Plan 4**

| Item | Where |
|---|---|
| UX pass on silent void actions (table toggle/regenerate, dish availability/move/delete, staff deactivate, logo remove) | Task 12 (plus category move); the dish editor's `removeDishPhoto`, `deleteOptionGroup`, `deleteOption` are not on the list and stay as they are |
| Visible-text vs aria-label mismatches | Task 12 (`Mark unavailable: X`, `Move up: X`) + Global Constraints rule |
| "Needs options" via `isOrderable` | Task 12 `needsOptions` |
| Shared join-or-open-tab helper; help call doesn't set `confirmed_at` | Task 2 `join_or_open_tab` (+ pgTAP "unconfirmed tab", pending_confirm after a help-call tab) |
| `help_calls` like ordering: composite FK, SELECT-only RLS, definer RPCs, revokes, Realtime, `LiveUpdates`, no hard deletes | Task 1, Task 2, Task 7 |
| Persistent live region for "Waiter notified → On the way"; per-round announcements on My table | Task 6 |
| Inactive notice instead of "Couldn't refresh"; back off polling when everything is settled | Task 5 (`reason`), Task 6 (hook), Task 12 e2e |
| Chime reuse with try/catch + `webkitAudioContext`; `CLOSED` → "Reconnecting…" | Task 7 |
| "Order ready" push from `markOrderReady` after the RPC (not a trigger) | Task 10 |
| Overview "today" in Asia/Dhaka; indexes `table_sessions (restaurant_id, closed_at) where closed`, `orders (restaurant_id, placed_at)`; Close without payment | Task 1 indexes, Task 3 RPC, Task 2 + Task 11 close without payment |
| `confirm_order` locks the tab before the order; table → tab → order everywhere | Task 2 |
| Cap `qrCode` (64) in anon actions | Task 5 `parseQrCode` in `placeOrder`, `fetchTab`, `callHelp` |
| Log `request_conflict` and unexpected errors from the retry probe | Task 10 |
| pgTAP: cross-restaurant reject/ready/served, inactive staff, inactive table/suspended restaurant, 51 lines, eta 0, reason > 140, closed tab excluded from `get_tab_by_qr` | Task 3 `ordering_rpc_extra.test.sql` |
| Order-schema negative tests | Task 5 |
| Kitchen `LiveUpdates` watches `menu_items` | Task 1 publication, Task 7 (inserts/updates only) |
| `scrollbar-gutter: stable`; cart drag-release on backdrop | Task 12 |

**Decisions given for this plan** — 1 `help_calls` columns and access (Task 1–2) · 2 shared helper, re-created `place_order`/`confirm_order`, empty tab safe for `close_session`, `get_open_tabs`, My table and the kitchen (Task 2 pgTAP, Task 6 "No orders yet.", Task 11 card) · 3 `callHelp` + `call_help` checks, cooldown errors, `after()` push (Tasks 2, 5) · 4 customer Help on menu and My table, `<dialog>` via `useModalDialog`, live region, `get_tab_by_qr` calls, polling while active (Task 6) · 5 `claim_help_call`, `complete_help_call`, `set_my_on_shift` (Task 2) · 6 Calls panel, toggle, chime, `LiveUpdates` (Task 7), first-login hint (Task 8) · 7 `web-push`, `push_subscriptions` + RLS + RPCs, `send.ts` with mocks, targets, service worker, manifest + generated icons (Tasks 1, 3, 4, 8, 10) · 8 escalation via `pg_cron` + `pg_net` + Vault, constant-time bearer, `take_escalations`, `set-cron-target.mjs`, README, pgTAP with back-dated rows, route unit tests (Task 9) · 9 overview, indexes, Close without payment (`paid = false`), Staff push status (Tasks 1, 3, 11) · 10 UX pass (Task 12) · 11 tests (every task; e2e uses separate contexts, one sign-up per spec file, no real push, no permission grants).

**Placeholder scan** — every step has complete code or an exact command with its expected output; no "TBD"/"similar to"; functions referenced across tasks are defined in an earlier task (see each task's Interfaces).

**Type consistency** — `CustomerCall`/`StaffCall`/`HelpType` (Task 4) are used unchanged by Tasks 5–11; `FetchTabResult.reason` (Task 5) is what `useTabPolling` (Task 6) reads; `PushRecipient`, `PushMessage`, `PUSH_AUDIENCE` (Task 4) match `push_recipients` JSON (Task 3) and `take_escalations` JSON (Task 9); `StaffCall` matches both `get_active_help_calls` and the overview's `calls`; RPC argument names (`p_code`, `p_type`, `p_call_id`, `p_on_shift`, `p_endpoint`, `p_p256dh`, `p_auth`, `p_restaurant_id`, `p_audience`, `p_order_id`, `p_session_id`) are the same in SQL, generated types and callers; `CurrentStaff.onShift` (Task 7) feeds the toggle and the panel.
