# Servdeck v1 — Build Roadmap

Spec: `docs/superpowers/specs/2026-11-26-servdeck-design.md`

The spec covers six subsystems. Each gets its own implementation plan, written **when the previous plan has landed**, so it builds on the real code rather than guesses. Every plan ends with working, tested software.

| # | Plan | Delivers | Depends on |
|---|---|---|---|
| 1 | **Foundation** — `2026-11-26-plan-1-foundation.md` (done) | Next.js + Supabase project, schema + RLS for restaurants/staff/tables, manager signup/login, staff app shell with roles, settings (wait time, confirm-first-order, pause ordering), tables + QR codes + printable QR sheet, customer table landing page, manager-created staff accounts (mobile-number login, temporary password, forced change at first login, reset, deactivate) | — |
| 2 | **Menu** — `2026-11-26-plan-2-menu.md` (done) | Storage bucket, restaurant logo, categories / items / option groups (EN + BN), availability toggles, reorder; customer menu at `/t/{code}` with EN/বাংলা toggle, dish sheet with options + note, local cart | 1 |
| 3 | **Ordering loop** — `2026-11-28-plan-3-ordering.md` (done) | `table_sessions`, `orders`, `order_items`; `placeOrder` (server price recompute, idempotent `request_id`, rate limits, sold-out rejection, `pending_confirm`); kitchen board (realtime, accept with ETA ±5, reject, ready, served); customer status page with countdown; "My table" page; mark paid & close tab | 2 |
| 4 | **Waiters & help calls** — `2026-11-29-plan-4-waiters.md` (done) | `help_calls`, PWA manifest + service worker, Web Push (VAPID), on-shift toggle, claim / done, 2-minute escalation (Supabase `pg_cron`), push on order ready, manager live overview (today's orders + revenue). (The confirm-new-table queue and waiter tables list moved into Plan 3's `/app/live`; Plan 4 adds push notifications to them.) | 3 |
| 5 | **AI menu import** — `2026-12-01-plan-5-ai-menu-import.md` (done; Addendum A: admin AI provider settings) | `menu_imports`, photo upload, Claude vision extraction to structured JSON (EN + BN), flagged unreadable prices, review/edit screen, apply to menu | 2 |
| 6 | **Platform admin** — `2026-11-30-plan-6-platform-admin.md` (done; controls: `specs/2026-11-27-platform-admin-controls.md`) | `/admin` area for `platform_admins`, server-only service-role queries, restaurant list/detail, suspend/reactivate (blocks staff login + customer pages), manager password-reset email, release a mobile number held by a deactivated account, overview stats, audit log | 1 (best after 4) |

All six plans are done.

## Carry-forward constraints (from the Plan 2 and Plan 3 final reviews)

Put these in the Global Constraints of the plan named.

**Plan 3 (Ordering loop)** — done; all items below landed.
- `order_items.item_id` must not block deleting a dish: use `on delete set null` (order lines already snapshot name, price and options), never the default NO ACTION — `deleteDish` is a void action and would otherwise fail silently.
- `placeOrder` must **reject** with a per-line reason (dish unavailable / gone, option invalid, `isOrderable` false), not silently drop lines like the client's `reconcileCart`. Reuse `validateSelection` (always before `unitPrice`), `lineTotal`, `isOrderable` and `cleanNote` from `src/lib/menu/*` and `src/lib/money.ts`; merge or tolerate duplicate cart lines.
- Parse `get_menu_by_qr` JSON with a zod schema wherever pricing depends on it (the customer page currently casts it).
- Order totals and line amounts: `bigint` poisha (worst case `unitPrice × qty` exceeds int4).
- Server-side note length is counted in code points (Postgres `char_length`), matching `cleanNote`.
- First migration also folds in: strict photo/logo path CHECKs (`^<rid>/(items|logo)/<uuid>.(jpg|png|webp)$`) and `restaurant_id` indexes on `option_groups`/`options`.
- Customer flow polish deferred to Plan 3: bilingual `error.tsx` on `/t/[qrCode]`, sold-out card styling without `opacity-50`, clearing the "Added to cart" status, no scroll lock / backdrop-discard on the dish sheet, Bangla dish-sheet e2e, focus fallback when the cart empties while the cart panel is open, skip option groups that have no options in the dish sheet.

**Plan 4 (Waiters & help calls)** — all items below are in `2026-11-29-plan-4-waiters.md`.
- UX pass on void server actions that fail silently (table toggle/regenerate, dish availability/move/delete, staff deactivate, logo remove) and visible-text vs aria-label mismatches; flag dishes customers can't order ("Needs options", via `isOrderable`) in the manager's menu list.
- Help calls need a tab without an order: extract the "join the open tab or open one" logic from `place_order` into an internal definer helper; a help call must not set `confirmed_at`.
- `help_calls` follows the ordering pattern: composite `(session_id, restaurant_id)` FK, SELECT-only RLS, definer RPCs, explicit revokes for `anon`/`authenticated`, added to `supabase_realtime` and to `LiveUpdates`' tables; **no hard deletes** on any published table (Realtime DELETE events aren't RLS-filtered).
- The "Waiter notified → On the way" text on the customer page needs a persistent live region; add per-round status announcements on My table at the same time. Show the inactive notice (not "Couldn't refresh") when the code is disabled mid-visit; back off My table polling when every order is settled.
- Reuse the kitchen chime for waiter calls, but wrap `AudioContext` creation in try/catch with a `webkitAudioContext` fallback first; show `CLOSED` as "Reconnecting…" in `LiveUpdates`.
- "Order ready" push is sent from the `markOrderReady` server action after the RPC succeeds (not from a DB trigger).
- Manager overview ("today" in Asia/Dhaka): add indexes `table_sessions (restaurant_id, closed_at) where status = 'closed'` and `orders (restaurant_id, placed_at)`; consider "Close without payment" for all-rejected/prank tabs (today they close as paid ৳0).
- `confirm_order` should lock the tab before the order (avoids a rare deadlock when two staff confirm different rounds of one tab at once); keep the lock order table → tab → order everywhere, including the shared "join or open tab" helper.
- Cap `qrCode` length (64) in anon server actions; log `request_conflict` and unexpected errors from the `placeOrder` retry probe; extend RPC pgTAP (cross-restaurant reject/ready/served, inactive staff, inactive table/suspended restaurant, 51 lines, eta 0, reason > 140, closed tab excluded from `get_tab_by_qr`) and order-schema negative tests; kitchen `LiveUpdates` should also watch `menu_items`; customer polish: `scrollbar-gutter: stable`, cart panel drag-release on backdrop.

**Plan 6 (Platform admin)** — done; all items below landed (see 2026-11-30-plan-6-platform-admin.md).
- "Release a mobile number held by a deactivated account" conflicts with the `keep_staff_logins` trigger (staff login emails can't change in place): implement release by deleting the auth user (service role), or add an explicit service-role bypass to the trigger.
- Storage hygiene for open signup: per-restaurant object quota, an orphan-object sweep, and restricting uploads to `items/` and `logo/` subfolders (rewrite the `menu_rls` folder tests to isolate the folder check).
- Suspension must freeze staff actions too: `acting_staff_id`/`is_staff_of` currently ignore `restaurants.status`.
- Index `table_sessions.closed_by` before releasing numbers by deleting auth users (the set-null cascade scans it).

**Plan 5 (AI menu import)** — done; all items below are in `2026-12-01-plan-5-ai-menu-import.md` (import photos use their own private `menu-imports` bucket instead of an `imports/` folder, per its Addendum B).
- Refuse a new import when `restaurants.ai_import_enabled` is false or the restaurant already has `ai_imports_per_month` imports this calendar month (Asia/Dhaka), in the database (like the Plan 6 limit triggers, error `limit_ai_imports` with the limit as detail, worded by `limitMessage()`).
- Fill `aiImportsThisMonth` in `admin_overview()` (currently `null`, shown as "Not available yet") and show imports this month on the admin restaurant detail.
- Import photos go through the same storage rules (`can_upload_menu_image`, quota); use a new `imports/` folder only by extending that function and its pgTAP.

**Later (found while writing Plan 4; not yet assigned)**
- Resolved in Plan 6: `removeDishPhoto`, `deleteOptionGroup` and `deleteOption` return `FormState` and show failures; `menu_items` DELETE events through Realtime are accepted and documented in the README (a random id leaks nothing useful).
