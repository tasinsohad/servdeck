# Servdeck v1 — Build Roadmap

Spec: `docs/superpowers/specs/2026-11-26-servdeck-design.md`

The spec covers six subsystems. Each gets its own implementation plan, written **when the previous plan has landed**, so it builds on the real code rather than guesses. Every plan ends with working, tested software.

| # | Plan | Delivers | Depends on |
|---|---|---|---|
| 1 | **Foundation** — `2026-11-26-plan-1-foundation.md` | Next.js + Supabase project, schema + RLS for restaurants/staff/tables, manager signup/login, staff app shell with roles, settings (wait time, confirm-first-order, pause ordering), tables + QR codes + printable QR sheet, customer table landing page, manager-created staff accounts (mobile-number login, temporary password, forced change at first login, reset, deactivate) | — |
| 2 | **Menu** | Storage bucket, restaurant logo, categories / items / option groups (EN + BN), availability toggles, reorder; customer menu at `/t/{code}` with EN/বাংলা toggle, dish sheet with options + note, local cart | 1 |
| 3 | **Ordering loop** | `table_sessions`, `orders`, `order_items`; `placeOrder` (server price recompute, idempotent `request_id`, rate limits, sold-out rejection, `pending_confirm`); kitchen board (realtime, accept with ETA ±5, reject, ready, served); customer status page with countdown; "My table" page; mark paid & close tab | 2 |
| 4 | **Waiters & help calls** | `help_calls`, PWA manifest + service worker, Web Push (VAPID), on-shift toggle, claim / done, 2-minute escalation (Supabase `pg_cron`), push on order ready, confirm-new-table queue, waiter tables list, manager live overview (today's orders + revenue) | 3 |
| 5 | **AI menu import** | `menu_imports`, photo upload, Claude vision extraction to structured JSON (EN + BN), flagged unreadable prices, review/edit screen, apply to menu | 2 |
| 6 | **Platform admin** | `/admin` area for `platform_admins`, server-only service-role queries, restaurant list/detail, suspend/reactivate (blocks staff login + customer pages), manager password-reset email, release a mobile number held by a deactivated account, overview stats, audit log | 1 (best after 4) |

Plans 5 and 6 are independent of each other and of Plan 4, so they can be built in parallel once their dependencies land.
