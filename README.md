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
| `npm run admin:add -- <email> <owner\|support>` | Make an account a platform admin (creates it if needed) and print a one-time link to choose a password; `-- --remove <email>` removes the role. Refuses a pending restaurant sign-up or an account that is restaurant staff, never removes or demotes the last owner, and writes an audit entry. Prints no keys — but the link signs its holder in once, so never share it |
| `node scripts/add-push-env.mjs` | Generate VAPID keys (web-push CLI) and a `CRON_SECRET` into `.env.local`; prints names only |
| `node scripts/make-icons.mjs` | Redraw the app icons in `public/` |

## Design

The look is "Slate & Emerald": ink and slate for structure, emerald for actions and success. Tokens, components and the logo rules are in `docs/design/servdeck-design-system.md`; logo files are in `docs/design/logo/` and Stitch screen exports in `docs/design/stitch/`.

## Phones on your network (development)

QR codes on the Tables page are built from the address you opened the app on, so open `http://<your-computer's-LAN-IP>:3000` (not `localhost`) and a phone on the same Wi-Fi can scan them. `allowedDevOrigins` in `next.config.ts` permits private-network origins (`192.168.*.*`, `10.*.*.*`, `172.*.*.*`, `*.local`) to reach the dev server. In production QR codes use `NEXT_PUBLIC_SITE_URL`.

## Menu images

`npm run db:push` creates the public Storage bucket `menu-images` (JPEG, PNG or WebP, 4 MB max). Dish photos and logos are uploaded by server actions with the manager's own session; storage policies only let a manager write under their restaurant's folder (`<restaurant_id>/items/…`, `<restaurant_id>/logo/…`). `next.config.ts` lets `next/image` load from `<NEXT_PUBLIC_SUPABASE_URL>/storage/v1/object/public/menu-images/**`, so restart the dev server after changing that URL.

## Ordering

- Every order gets a per-restaurant sequential number (`#1`, `#2`, …) from `order_counters`, assigned by a trigger in the same transaction as the insert and shown on the kitchen board, the customer's status page and the admin restaurant detail. Numbers never repeat within a restaurant.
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

## Staff screens in Bangla

Every staff screen, message and push notification is available in English and Bangla (`src/lib/i18n/staff/`, one
English and one Bangla file per area; the Bangla files are typed against the English ones). Each staff member picks
their language from **Language** at the top (saved to their account); "Restaurant default" follows **Settings →
Staff screens default to**. The login, sign-up and password pages have their own English / বাংলা switch, remembered
on that phone. Numbers use English digits. The customer menu and the admin panel are unchanged.

Adding a text: put it in the area's English file and its Bangla twin (`tsc` fails if one is missing). Server
messages stay English in the actions and are translated where they are shown (`src/lib/i18n/staff/messages.ts`);
`tests/unit/staff-messages.test.ts` fails when a message has no Bangla, and `tests/unit/staff-no-english.test.ts`
fails when a staff screen has English written into it. Have a native speaker review the Bangla files before launch.

## The bill

- **Settings → Bill & tax** (managers): VAT on or off with a rate (0.01–30 %), either "Menu prices include VAT" or "VAT added on top"; a service charge with its own rate; and the details printed on every bill (address, phone, BIN, footer message). With VAT off and no service charge a bill is just the sum of the orders.
- **Settings → Payment methods**: cash is on to begin with, every other method (card, bKash, Nagad, Rocket, Upay, Bangla QR) is off until you add it, and at least one stays on. Phone methods take the account number and type, and an optional QR image shown to the waiter.
- **Take payment** (Live tables): the bill panel opens once every order is served or rejected. Managers can give a whole-bill discount (% or ৳) with a required reason. Payments can be split across methods; phone methods need a transaction ID (unique per restaurant and method, case-insensitive); cash takes "Amount received" and shows the change. **Pay & close** recomputes the bill on the server, gives it the next bill number (#1, #2, …) and closes the table; a double tap makes one bill. Managers can also **Close without payment** on a served table (a walk-out) with a reason; waiters cannot.
- **Guests** see Subtotal, Discount, Service charge, VAT and Total on My table (or "Total so far" when none of them applies).
- **Printing**: **Print bill** opens the browser's print dialog right on the Live tables screen (no new tab), with only the receipt on the page, at the paper width saved under **Printer on this device** (58 or 80 mm, default 80); before payment it is marked NOT PAID. On Chrome for Android, pair a Bluetooth receipt printer once under **Printer on this device**, then **Print via Bluetooth** prints in one tap (ESC/POS). Testing with a real printer is the owner's step; it has only been checked against the printer bytes in unit tests.
- The formula, in integer poisha with half-up rounding: subtotal − discount = base; service = base × service rate; VAT on top = (base + service) × VAT rate, or VAT included = total × rate ÷ (1 + rate); total = base + service (+ VAT on top). The same maths runs in TypeScript (`src/lib/bill/compute.ts`) and SQL (`public.bill_figures`).
- Existing and new databases need `npm run db:push` for migrations `20261203000100`–`20261203000130` before the bill works in production.

## QR code styles

Tables → **QR design** (managers): code style (square, rounded, round-dot or joined dots; square, rounded or round
corner eyes; dot, eye and background colours; the restaurant logo in the middle), card template (Classic, Tent,
Sticker, Minimal, Banner), card text (Scan to order in English, Bangla or both, or your own headline; two lines of
your own text; show or hide name, logo, table label and link) and ready palettes. Dark-on-light at 4:1 contrast or
more is required. The design is `restaurants.qr_style` (checked by `src/lib/qr/style.ts`, saved through
`save_qr_style`) and applies to every table and the takeaway QR.

The code and the card are drawn as SVG by `src/lib/qr/render.ts` and `card.ts` (from the `qrcode` package's
module matrix); unit tests decode every style back to the URL with jsQR. A logo raises error correction to H and
covers at most 20 % of the code. "Powered by Servdeck" stays unless the restaurant's plan allows removing it
(`qr_branding_removable`, part 8).

Print: Tables → Print QR codes, A4 with 1, 2, 4 or 6 cards a page or 50/70/90 mm stickers, printed from that page.
Download: a table's ⋯ menu → Download PNG (300 dpi) or SVG.

## Waiter orders, takeaway & kitchen tickets

- **Waiter-entered table orders**: on **Live tables**, every active table (including **Free tables**) has **Take order**. Waiters and managers pick dishes with options and notes; `place_staff_order` computes prices on the server from dish/option IDs and sends rounds straight to the kitchen (with `placed_by` recorded). Guests scanning that table later join the same open tab.
- **Takeaway (parcels)**: **New takeaway** on Live tables or a guest scan of the restaurant's **Takeaway QR** (`/p/<code>`, printed with table QR cards and regenerable on **Tables**) opens a `kind = 'takeaway'` session numbered per Asia/Dhaka day (`P1`, `P2`, …). Guests track their parcel at `/p/<code>/<token>`. A parcel can be paid before or after it is marked ready and closes once paid and **Handed over**; unpaid parcels older than 12 hours are closed automatically by the `servdeck-close-stale-parcels` `pg_cron` job (`close_stale_parcels()`).
- **Kitchen tickets**: every ticket on `/app/kitchen` has **Print ticket** for on-demand reprints. Turning on **This device prints kitchen tickets** makes that browser claim and print each new or preparing order (last 30 minutes, oldest first) exactly once across all stations via `claim_kitchen_ticket`.
  - **Bluetooth station (recommended on Android)**: pair the receipt printer once in **Printer on this device**.
  - **Silent browser printing on a PC**: start Chrome with `--kiosk-printing` (`google-chrome --kiosk-printing https://your-host/app/kitchen`) after selecting your receipt printer as the system default so kitchen tickets print without confirmation dialogs.

## Installing the staff app (PWA)

- `/manifest.webmanifest` and `public/sw.js` make `/app` installable. Waiters open **Live tables**, follow **Phone setup** to add Servdeck to the home screen, then tap **Enable notifications**. App icons are drawn by `node scripts/make-icons.mjs`.
- iPhone: notifications only work for the home-screen app (iOS 16.4 or later), opened from its icon.
- Push needs HTTPS. Locally, `npm run dev -- --experimental-https` serves `https://localhost:3000` for a desktop test; phones need a deployed HTTPS URL.

## Platform admin

- `/admin` is for the Servdeck team only. Admins are created from the command line (`npm run admin:add`), never in the app, and an admin account must not also be restaurant staff. Roles: **owner** (everything) and **support** (read everything, send owner password resets, reset staff passwords, add notes). The database enforces the same split.
- Login: email + password at `/admin/login`. The authenticator step (a 6-digit code, Supabase MFA TOTP, `aal2`) is controlled by the server-only setting `ADMIN_REQUIRE_2FA`: **off by default** (unset or anything but `true`), where the password alone opens `/admin`; **set it to `true` in production**, where every admin must enter a code and the first login walks through setup at `/admin/enroll`. With it off, an admin who has already set up an authenticator is still asked for the code, and anyone can opt in through the "Set up two-step login" link in the admin header. A revoked or deleted session stops working at once (the admin gate checks that the token's session still exists). Sessions end 12 hours after the password sign-in; **Log out everywhere** ends every session of the account. TOTP must be on in the Supabase dashboard (Authentication → Multi-Factor; on by default).
- Lockout: 5 failed passwords or codes for an email within 15 minutes (or 20 from one IP) lock admin sign-in for that email for 15 minutes. Anyone who knows an admin's email can trigger this; it is an accepted trade-off. Failed logins are also written to the audit log (capped per address so a flood cannot bury real entries).
- `npm run admin:add` prints a one-time link to `/auth/recovery` for choosing a password. It refuses a pending restaurant sign-up, refuses an account that is restaurant staff, and will not remove or demote the last owner. Each change is audited.
- Every admin read and write runs on the server with the service role, through `admin_*` RPCs that only the service role may call; each write checks the admin's role in Postgres and writes `admin_audit_log`, which nobody can edit or delete (insert-only, triggers refuse even the table owner).
- Account actions (restaurant detail page): suspend/reactivate (staff are sent to `/suspended` and every staff RPC and policy refuses them; customers see "temporarily unavailable"; no pushes), close/reopen, delete permanently (closed accounts only, after typing the name: photos, staff logins, then the restaurant), edit profile, change owner email (a password-reset link goes to the new address as its confirmation), owner password-reset email, staff password reset / deactivate / reactivate, release a mobile number (deletes that deactivated login), sign out all users, plan and limits, AI-import and ordering-lock switches, internal notes. Every action asks for a reason.
- **Create restaurant** (owner admins, Restaurants page): makes a client's restaurant and its owner's login, also while sign-ups are closed. Nothing is emailed: the page shows the login details and a temporary password once, and the owner must choose their own password at the first login. The free trial starts that day.
- **Manage account** (owner admins; active restaurants only) opens a client's staff app with everything its owner can do. It is a separate session of the owner's login in its own cookie (`sd-admin-access`), so the admin stays signed in to `/admin`. A banner on every staff page says whose account it is. Access ends with **Back to admin**, when the admin logs out, when they open another account, or after 4 hours. Each start and end is in the audit log, and the activity log shows the admin's email, not the owner's name, on every change made inside. The admin cannot change the owner's password or turn on notifications there, and usage stats ignore the visit. Bills and orders still store the owner's staff record as the person who closed or placed them. Opening an account cancels a password-reset email the owner has not used yet. Code: `src/lib/admin/access.ts` and migration `20261211000100`.
- Settings: **sign-ups** open/closed (closed: `/signup` says so and the database refuses new restaurants), the **announcement banner** shown at the top of every staff page, the Free-plan default limits for new restaurants, the admins list with authenticator status, and the **orphan-file sweep**.
- Password-reset emails use Supabase's mailer and land on `/auth/recovery`. The built-in mailer only delivers to the project team's addresses, a few per hour: set up custom SMTP before real owners need it, and add `https://<your domain>/auth/recovery` to Authentication → URL Configuration → Redirect URLs in production.

## Plans, limits and storage

- Each restaurant has a plan label (Free / Pro / Custom) and limits: active tables, active staff, dishes, photo storage (MB) and AI imports per month (used once AI menu import exists). New restaurants copy the defaults from admin Settings. Triggers enforce table, staff and dish limits however rows are added; managers see one sentence explaining the limit.
- Uploads go only to `<restaurant>/items/<uuid>.<ext>` and `<restaurant>/logo/<uuid>.<ext>` in `menu-images`, by an active manager, while the restaurant's folder is under its storage limit (checked under a per-restaurant lock, so parallel uploads cannot both pass: the folder can end up over its limit by at most the one 4 MB image that crossed it). Each restaurant may upload at most 30 photos per 10 minutes.
- The orphan-file sweep (admin Settings → Remove orphan files) deletes stored images that no dish or logo references and that are older than one day. It removes files only, never rows.
- Deleting a dish removes its row with a real `DELETE`. `menu_items` is in the Realtime publication for the kitchen, and Realtime DELETE events are not filtered by RLS, so a subscriber can learn that *some* dish id was deleted. That reveals nothing useful (a random id), so dishes are not soft-deleted; `LiveUpdates` listens to inserts and updates only.

## AI menu import

- Managers open **Menu → Import from photo** (always on the Menu page, and linked from **Add dish**; the import page says when AI import is off or the monthly limit is used up), choose 1–5 photos of the printed menu and check them as thumbnails (remove or add pages) before **Read my menu**. Big phone photos are shrunk in the browser first (JPEG, long edge 2576 px), so they fit the 4 MB limit. The browser sends them one per request (Vercel caps a request at 4.5 MB, Amplify at 6 MB) to the private `menu-imports` bucket at `<restaurant>/imports/<uuid>.<ext>`, then lands on a progress page that checks the import every 3 seconds. Import photos don't count toward the menu-photo storage limit.
- The server reads the photos after the response (`after()`; the import page sets `maxDuration = 300`) with the service role: `claim_menu_import` → the AI provider → `finish_menu_import`. Photos are shrunk on the server first (JPEG, long edge at most 2576 px) and deleted as soon as reading finishes; the review screen doesn't need them.
- The review screen edits one draft in the browser: English and Bangla names and descriptions (text the AI wrote itself is marked "Auto-translated"), prices, sizes and extras. A price the AI couldn't read is left empty and flagged; one it was unsure of is filled in and flagged; both must be fixed or confirmed ("Price is right") before **Add to menu**. Each dish can also get a photo here: it stays in the browser until then. **Add to menu** is one database call (`apply_menu_import`) that checks every line again with the manual menu forms' limits and the plan's dish limit, adds everything in one transaction, refuses to run twice and returns the new dishes' ids; the browser then uploads each chosen photo to its dish (a photo that fails is reported, and can be added from the dish's Edit page).
- Limits: the platform switch, each restaurant's own switch and its monthly limit (calendar month, Asia/Dhaka) are checked in the database. Failures that never reached the AI (busy, timed out, not set up, photos missing) don't count. One import runs at a time per restaurant, and one stuck for 10 minutes is marked as timed out.

### AI provider settings (admin)

- **Admin → Settings → AI menu import** (owner admins only; support admins see whether a key is saved) is one form: the platform on/off switch (**off by default**), provider (Anthropic, OpenAI, Google Gemini, NVIDIA NIM, OpenRouter, xAI Grok, Custom OpenAI-compatible), API key, model, base URL (under Advanced) and one reason for the audit log. **Save AI settings** saves it all (the key only when one is typed; leave the field empty to keep the saved key). **Test connection** tries what is on the form, saved or not. **Remove key** removes the saved key.
- Picking a provider and pasting a key lists that provider's models (Anthropic's models API, or `GET /models` on the others; free, no tokens) in the **Model** picker. Models that can't read images are left out where the provider says so (Anthropic, OpenRouter); embedding, speech and image-generation models are left out everywhere. **Type a model name** is there for a model the list doesn't have, or when listing fails.
- The key is stored encrypted in Supabase Vault. It is never sent back to the browser, logged or written to the audit log (only its last 4 characters, hidden from support admins). A key only works with the provider and host it was saved for: after switching provider, save a key for the new one.
- Anthropic uses `claude-opus-5-5` by default (structured output, effort `high`, the server-side refusal fallback, 20 000 max tokens, a 270-second timeout, no retries). The others go through the OpenAI-compatible `/chat/completions` API with JSON mode; type a model that accepts images.
- Custom base URLs must be https. In production, private, loopback, link-local and cloud-metadata addresses are refused, checked again when the connection opens, and redirects are not followed.
- Local development: `ANTHROPIC_API_KEY` in `.env.local` is used only when no key is saved in the panel and the provider is Anthropic. `SERVDECK_FAKE_AI=1` (ignored in production) makes the reader return a sample menu, the model picker a sample list and **Test connection** answer in test mode, instead of calling any provider. Playwright starts the dev server with it; if you reuse a running dev server for e2e, start it with `SERVDECK_FAKE_AI=1 npm run dev`. The `menu-import` and `admin-ai-settings` specs both change the platform switch (and restore it), so don't run them at the same time.
- Hosting: one AI request may take up to 270 seconds, so the host must allow the import page's 300-second `maxDuration` (Vercel with Fluid compute does). AWS Amplify cuts a slow response off sooner but finishes the work behind it, so there the site reads the menu in a request to itself: `src/lib/ai/start-import.ts`.

## Production checklist

Use a NEW production project; never point production at the dev project or reuse its data.

- Hosting: Vercel Pro, or AWS Amplify ([docs/hosting-amplify.md](docs/hosting-amplify.md)), in the same region as the Supabase Pro project.
- Environment on the host (names only, never commit values): `NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY`, `SUPABASE_SECRET_KEY`, `STAFF_LOGIN_EMAIL_DOMAIN`, `NEXT_PUBLIC_SITE_URL` (the public https URL; QR codes are built from it), `NEXT_PUBLIC_VAPID_PUBLIC_KEY`, `VAPID_PRIVATE_KEY`, `VAPID_SUBJECT`, `CRON_SECRET`.
- Run `npm run db:push` against the production database, then `npm run cron:target -- https://<your app host>` so escalations are re-pushed (see "Help-call escalation").
- AI menu import: add the provider key in **Admin → Settings → AI menu import** (stored in Vault), click **Test connection**, then turn the switch on. Never set `SERVDECK_FAKE_AI` in production. Check the host allows a 300-second function duration.
- Custom SMTP in Supabase Auth, so password-reset and recovery emails reach real owners.
- Staff login domain: owned by you, null MX record, and never changed (see "Staff login domain").
- Authentication → URL Configuration: Site URL set to the production URL, and the Redirect URLs include `https://<your domain>/auth/recovery`.
- Authentication → Multi-Factor: TOTP enabled. Keep "Confirm email" and the password requirements as your sign-up flow expects.
- Create the first admin with `npm run admin:add -- <email> owner` (with the production environment), open the printed link privately, choose a password and set up the authenticator at `/admin/enroll` (and set `ADMIN_REQUIRE_2FA=true`).
