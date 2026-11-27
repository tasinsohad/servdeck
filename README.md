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
6. `npm run dev` — http://localhost:3000. The manager dashboard is `/app`.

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
| `npm run cron:target -- https://<host>` | Store the app URL and `CRON_SECRET` in Supabase Vault so escalated help calls are re-pushed (`-- --clear` removes them). See "Help-call escalation" |
| `node scripts/add-push-env.mjs` | Generate VAPID keys (web-push CLI) and a `CRON_SECRET` into `.env.local`; prints names only |
| `node scripts/make-icons.mjs` | Redraw the app icons in `public/` |

## Design

The look is "Slate & Emerald": ink and slate for structure, emerald for actions and success. Tokens, components and the logo rules are in `docs/design/servdeck-design-system.md`; logo files are in `docs/design/logo/` and Stitch screen exports in `docs/design/stitch/`.

## Phones on your network (development)

QR codes on the Tables page are built from the address you opened the app on, so open `http://<your-computer's-LAN-IP>:3000` (not `localhost`) and a phone on the same Wi-Fi can scan them. `allowedDevOrigins` in `next.config.ts` permits private-network origins (`192.168.*.*`, `10.*.*.*`, `172.*.*.*`, `*.local`) to reach the dev server. In production QR codes use `NEXT_PUBLIC_SITE_URL`.

## Menu images

`npm run db:push` creates the public Storage bucket `menu-images` (JPEG, PNG or WebP, 4 MB max). Dish photos and logos are uploaded by server actions with the manager's own session; storage policies only let a manager write under their restaurant's folder (`<restaurant_id>/items/…`, `<restaurant_id>/logo/…`). `next.config.ts` lets `next/image` load from `<NEXT_PUBLIC_SUPABASE_URL>/storage/v1/object/public/menu-images/**`, so restart the dev server after changing that URL.

## Ordering

- Customers place orders through the `placeOrder` server action. It reads the menu with `get_menu_by_qr`, prices every line in TypeScript (`src/lib/orders/build.ts`) and calls `place_order` with the **service role** (`createAdminClient()`), the only role allowed to execute it. Client-sent prices are never read.
- `place_order` locks the table, opens the table's tab if none is open, returns the same order for a repeated `request_id`, and refuses more than 5 orders per tab in 10 minutes or two orders within 15 seconds.
- Staff change orders only through role-checked RPCs (`accept_order`, `reject_order`, `mark_order_ready`, `mark_order_served`, `confirm_order`, `close_session`, `set_dish_available`); `orders`, `order_items` and `table_sessions` are read-only for signed-in staff and invisible to anon.
- `npm run db:push` adds `orders` and `table_sessions` to the `supabase_realtime` publication; the kitchen board and live tables subscribe to them (RLS decides who receives what) and re-render from the server. Customers' My table page polls every 5 seconds while an order or help call is in progress and every 20 seconds once everything on the tab is settled.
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

## Help calls and push notifications

- Customers tap **Help** (menu and My table) → Call waiter / Bring the bill / Water. The `callHelp` server action calls `call_help` with the **service role**; it opens the table's tab if needed (a tab may have no orders), returns the call already open for a repeated tap, and refuses a call within 20 seconds of the previous one or a 7th call in 10 minutes. Help calls work while ordering is paused.
- Waiters see calls live on **Live tables** (with sound after **Enable sound**), take one with **I'm on it** (the first tap wins) and finish it with **Done**; managers can finish any call. Closing a tab cancels its open calls. `help_calls` are read-only for staff (RLS) and never deleted.
- Web Push uses VAPID keys: `NEXT_PUBLIC_VAPID_PUBLIC_KEY` (public), `VAPID_PRIVATE_KEY` and `VAPID_SUBJECT` (server-only, read only in `src/lib/push/config.ts`). Run `node scripts/add-push-env.mjs` once for local values; set your own in production (`VAPID_SUBJECT` = `mailto:` or `https:` contact). Without them nothing is pushed and everything else still works.
- Who gets a push: new help calls and escalations go to active **waiters on shift**, or to every active **manager** when no waiter is on shift; "order ready" and "new table to confirm" go to waiters on shift only. Waiters switch **On shift** in the header; managers see each waiter's shift and push status on **Staff** and **Overview**.
- Push subscriptions are saved per phone through `save_push_subscription` (own rows only). Endpoints and keys are read only by the server; subscriptions a push service reports as gone (404/410) are deleted.

## Installing the staff app (PWA)

- `/manifest.webmanifest` and `public/sw.js` make `/app` installable. Waiters open **Live tables**, follow **Phone setup** to add Servdeck to the home screen, then tap **Enable notifications**. App icons are drawn by `node scripts/make-icons.mjs`.
- iPhone: notifications only work for the home-screen app (iOS 16.4 or later), opened from its icon.
- Push needs HTTPS. Locally, `npm run dev -- --experimental-https` serves `https://localhost:3000` for a desktop test; phones need a deployed HTTPS URL.
