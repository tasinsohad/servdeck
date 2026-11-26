# Servdeck v1 — Build Roadmap

Spec: `docs/superpowers/specs/2026-11-26-servdeck-design.md`

The spec covers six subsystems. Each gets its own implementation plan, written **when the previous plan has landed**, so it builds on the real code rather than guesses. Every plan ends with working, tested software.

| # | Plan | Delivers | Depends on |
|---|---|---|---|
| 1 | **Foundation** — `2026-11-26-plan-1-foundation.md` (done) | Next.js + Supabase project, schema + RLS for restaurants/staff/tables, manager signup/login, staff app shell with roles, settings (wait time, confirm-first-order, pause ordering), tables + QR codes + printable QR sheet, customer table landing page, manager-created staff accounts (mobile-number login, temporary password, forced change at first login, reset, deactivate) | — |
| 2 | **Menu** — `2026-11-26-plan-2-menu.md` (done) | Storage bucket, restaurant logo, categories / items / option groups (EN + BN), availability toggles, reorder; customer menu at `/t/{code}` with EN/বাংলা toggle, dish sheet with options + note, local cart | 1 |
| 3 | **Ordering loop** — `2026-11-28-plan-3-ordering.md` | `table_sessions`, `orders`, `order_items`; `placeOrder` (server price recompute, idempotent `request_id`, rate limits, sold-out rejection, `pending_confirm`); kitchen board (realtime, accept with ETA ±5, reject, ready, served); customer status page with countdown; "My table" page; mark paid & close tab | 2 |
| 4 | **Waiters & help calls** | `help_calls`, PWA manifest + service worker, Web Push (VAPID), on-shift toggle, claim / done, 2-minute escalation (Supabase `pg_cron`), push on order ready, manager live overview (today's orders + revenue). (The confirm-new-table queue and waiter tables list moved into Plan 3's `/app/live`; Plan 4 adds push notifications to them.) | 3 |
| 5 | **AI menu import** | `menu_imports`, photo upload, Claude vision extraction to structured JSON (EN + BN), flagged unreadable prices, review/edit screen, apply to menu | 2 |
| 6 | **Platform admin** | `/admin` area for `platform_admins`, server-only service-role queries, restaurant list/detail, suspend/reactivate (blocks staff login + customer pages), manager password-reset email, release a mobile number held by a deactivated account, overview stats, audit log | 1 (best after 4) |

Plans 5 and 6 are independent of each other and of Plan 4, so they can be built in parallel once their dependencies land.

## Carry-forward constraints (from Plan 2's final review)

Put these in the Global Constraints of the plan named.

**Plan 3 (Ordering loop)**
- `order_items.item_id` must not block deleting a dish: use `on delete set null` (order lines already snapshot name, price and options), never the default NO ACTION — `deleteDish` is a void action and would otherwise fail silently.
- `placeOrder` must **reject** with a per-line reason (dish unavailable / gone, option invalid, `isOrderable` false), not silently drop lines like the client's `reconcileCart`. Reuse `validateSelection` (always before `unitPrice`), `lineTotal`, `isOrderable` and `cleanNote` from `src/lib/menu/*` and `src/lib/money.ts`; merge or tolerate duplicate cart lines.
- Parse `get_menu_by_qr` JSON with a zod schema wherever pricing depends on it (the customer page currently casts it).
- Order totals and line amounts: `bigint` poisha (worst case `unitPrice × qty` exceeds int4).
- Server-side note length is counted in code points (Postgres `char_length`), matching `cleanNote`.
- First migration also folds in: strict photo/logo path CHECKs (`^<rid>/(items|logo)/<uuid>.(jpg|png|webp)$`) and `restaurant_id` indexes on `option_groups`/`options`.
- Customer flow polish deferred to Plan 3: bilingual `error.tsx` on `/t/[qrCode]`, sold-out card styling without `opacity-50`, clearing the "Added to cart" status, no scroll lock / backdrop-discard on the dish sheet, Bangla dish-sheet e2e, focus fallback when the cart empties while the cart panel is open, skip option groups that have no options in the dish sheet.

**Plan 4 (Waiters & help calls)** — UX pass on void server actions that fail silently (table toggle/regenerate, dish availability/move/delete, staff deactivate, logo remove) and visible-text vs aria-label mismatches; flag dishes customers can't order ("Needs options", via `isOrderable`) in the manager's menu list.

**Plan 6 (Platform admin)**
- "Release a mobile number held by a deactivated account" conflicts with the `keep_staff_logins` trigger (staff login emails can't change in place): implement release by deleting the auth user (service role), or add an explicit service-role bypass to the trigger.
- Storage hygiene for open signup: per-restaurant object quota, an orphan-object sweep, and restricting uploads to `items/` and `logo/` subfolders.
