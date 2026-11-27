# Servdeck

QR table ordering for restaurants. Design: `docs/superpowers/specs/2026-11-26-servdeck-design.md`.

## Setup

Servdeck develops against a hosted Supabase project. Docker is not required. Requires Node 20+.

1. Create a Supabase project used only for development.
2. `cp .env.example .env.local` and fill in the values from the dashboard:
   - `NEXT_PUBLIC_SUPABASE_URL`: Project Settings → Data API → Project URL
   - `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY` / `SUPABASE_SECRET_KEY`: Project Settings → API Keys → Publishable key / Secret key
   - `SUPABASE_DB_URL`: Connect → Session pooler connection string (URL-encode special characters in the password)
3. In Authentication, turn OFF "Confirm email", raise the sign-up/sign-in rate limit to about 1000, and set Site URL to `http://localhost:3000`.
   - Keep the project's password requirements at the default (no required digits or symbols): generated temporary staff passwords don't guarantee every character class.
4. `npm install`, then `npx playwright install chromium` (needed for the e2e suite)
5. `npm run db:push` — applies the migrations in `supabase/migrations` to the dev project.
6. `npm run dev` — http://localhost:3000

## Staff login domain

Staff sign in with their mobile number, which maps to a hidden login email `8801XXXXXXXXX@<STAFF_LOGIN_EMAIL_DOMAIN>`.

- `STAFF_LOGIN_EMAIL_DOMAIN` must be a domain you own, configured with a null MX record (RFC 7505) so it can never receive mail.
- Set it once and never change it: changing it locks out every existing staff account.
- Logins of the shape `8801XXXXXXXXX@…` are reserved for staff accounts; public sign-up with such an email is rejected.

## End-to-end tests

`NEXT_PUBLIC_SITE_URL` must be `http://localhost:3000` when running `npm run test:e2e`.

## Scripts

| Script | What it does |
|---|---|
| `npm run dev` | Next.js dev server |
| `npm test` | Unit tests (Vitest) |
| `npm run test:db` | Database / RLS tests (pgTAP) against the hosted dev database. Every `supabase/tests/*.test.sql` must start with `begin;` and end with `rollback;` — the runner refuses anything else |
| `npm run test:e2e` | End-to-end tests (Playwright) — needs the dev server's Supabase project configured |
| `npm run db:push` | Apply migrations to the hosted dev database |
| `npm run db:types` | Regenerate `src/lib/supabase/database.types.ts` from the hosted dev database |

## Menu images

`npm run db:push` creates the public Storage bucket `menu-images` (JPEG, PNG or WebP, 4 MB max). Dish photos and logos are uploaded by server actions with the manager's own session; storage policies only let a manager write under their restaurant's folder (`<restaurant_id>/items/…`, `<restaurant_id>/logo/…`). `next.config.ts` lets `next/image` load from `<NEXT_PUBLIC_SUPABASE_URL>/storage/v1/object/public/menu-images/**`, so restart the dev server after changing that URL.

## Ordering

- Customers place orders through the `placeOrder` server action. It reads the menu with `get_menu_by_qr`, prices every line in TypeScript (`src/lib/orders/build.ts`) and calls `place_order` with the **service role** (`createAdminClient()`), the only role allowed to execute it. Client-sent prices are never read.
- `place_order` locks the table, opens the table's tab if none is open, returns the same order for a repeated `request_id`, and refuses more than 5 orders per tab in 10 minutes or two orders within 15 seconds.
- Staff change orders only through role-checked RPCs (`accept_order`, `reject_order`, `mark_order_ready`, `mark_order_served`, `confirm_order`, `close_session`, `set_dish_available`); `orders`, `order_items` and `table_sessions` are read-only for signed-in staff and invisible to anon.
- `npm run db:push` adds `orders` and `table_sessions` to the `supabase_realtime` publication; the kitchen board and live tables subscribe to them (RLS decides who receives what) and re-render from the server. Customers' My table page polls every 5 seconds.
- Anyone holding a table's QR code sees that table's open tab (the printed code is the secret); regenerate a table's code if a printout leaks.

## Help-call escalation

- `npm run db:push` enables `pg_cron` and `pg_net` and schedules the job `servdeck-escalate-help-calls` (every minute). It runs `public.run_help_call_escalation()`: a call still open 2 minutes after it was made (or after its last escalation) escalates again, for at most an hour. Staff screens show it as **Escalated** through Realtime.
- To re-push escalated calls, the job POSTs to `<app>/api/push/escalations` with `Authorization: Bearer <CRON_SECRET>`, using two Supabase Vault secrets, `servdeck_app_url` and `servdeck_cron_secret`. Without them (the dev setup: hosted Supabase cannot reach `localhost`) calls still escalate, they just aren't re-pushed.
- Production: set `CRON_SECRET` (32+ characters, the same value) on the host and in Vault:

  ```bash
  SUPABASE_DB_URL='<production session pooler URL>' CRON_SECRET='<production secret>' npm run cron:target -- https://<your app host>
  ```

  `npm run cron:target -- --clear` removes both secrets. The script never prints the secret.
- The route answers `503` until `CRON_SECRET` and the VAPID keys are set, `401` for a wrong bearer secret, and otherwise takes each pending escalation once (`take_escalations()`, safe under concurrent calls) and pushes it to the floor.
