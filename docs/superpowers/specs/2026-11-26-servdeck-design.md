# Servdeck — QR Table Ordering for Restaurants (v1 Design)

**Date:** 2026-11-26
**Status:** Approved in brainstorming, pending spec review

## 1. Summary

Servdeck is a multi-restaurant web platform. A restaurant signs up, adds its tables and menu, and prints one QR code per table. Diners scan the code, browse the menu in English or Bangla, order from their phone, follow a live status and countdown timer, and call a waiter with one tap. Kitchen staff work orders from a live board; waiters get push alerts on their phones; managers set everything up. The Servdeck operator manages all restaurant accounts from an admin panel.

**Launch market:** Bangladesh — prices in BDT (৳), UI and menu in English + Bangla.

## 2. Decisions

| Topic | Decision |
|---|---|
| Restaurant roles | Manager, Kitchen, Waiter — separate logins in one restaurant account |
| Staff accounts | Created only by a manager, like Google Admin: name, role, Bangladeshi mobile number and a temporary password. No self-signup or invite links. Staff must set their own password at first login; managers can reset passwords and deactivate accounts |
| Platform role | Platform admin (Servdeck operator) — separate `/admin` area |
| Payment | No online payment in v1. Bill settled at counter/waiter; staff mark the table paid |
| Order timer | Restaurant sets a default average wait (e.g. 20 min). Kitchen can adjust ±5 min when accepting. Countdown starts at acceptance |
| Table visit | One open tab per table. Everyone who scans joins it; multiple ordering rounds; closes when staff mark it paid |
| Staff platform | Web app for everyone. Waiters install it to the phone home screen (PWA) for push notifications |
| Help-call routing | All on-shift waiters notified; first to tap "I'm on it" claims it |
| Restaurant billing | None in v1 (free while piloting) |
| Signup | Self-serve, live immediately; admin can suspend afterwards |
| Menu items | Name, description (EN + BN), price, photo, available toggle, option groups with price deltas, per-item customer note |
| Menu import | Manager uploads photo(s) of the printed menu; AI extracts a draft the manager reviews before it goes live |
| Stack | Next.js (TypeScript, App Router) + Supabase (Postgres, Auth, Realtime, Storage) + Web Push + Claude vision API |

## 3. Architecture

One Next.js application, deployed on Vercel, with four areas:

| Area | Route | Users | Auth |
|---|---|---|---|
| Customer menu | `/t/{qrCode}` | Diners | None (anonymous session cookie) |
| Staff app | `/app/...` | Manager, Kitchen, Waiter | Supabase Auth — restaurant owner: email + password; manager-created accounts: mobile number + password |
| Platform admin | `/admin/...` | Servdeck operator | Supabase Auth + `platform_admins` membership |
| Public site | `/`, `/signup`, `/login` | Restaurant owners | Signup creates restaurant + manager |

**Supabase**
- **Postgres** — every restaurant-owned row carries `restaurant_id`. Row Level Security (RLS) restricts staff to their own restaurant. Platform admins get read access across restaurants through dedicated server-side queries using the service role, never from the browser.
- **Auth** — the restaurant owner signs up with email + password and becomes its first manager. Every other staff account (kitchen, waiter, extra managers) is **created by a manager** from the Staff screen with a Bangladeshi mobile number and a temporary password; there is no staff self-signup. Behind the scenes each such account is a Supabase Auth user with a derived login email `<8801XXXXXXXXX>@<STAFF_LOGIN_EMAIL_DOMAIN>`, created already confirmed through the server-only admin API, so no SMS provider or verification message is needed. The login form accepts either an email or a mobile number and converts a number to its derived email. Accounts created this way must set a new password at first login; managers can reset a staff password (which forces another change) and deactivate accounts.
- **Realtime** — kitchen board, waiter screens and customer status pages subscribe to changes on `orders` and `help_calls` for their restaurant/session.
- **Storage** — dish photos, logos, menu-import images.

**Server-side logic (Next.js server actions / route handlers)**
- `placeOrder` — recalculates every price from the database (never trusts client prices), validates required options and item availability, enforces rate limits, and is idempotent via a client-generated request ID.
- `callHelp` — creates a help call (with cooldown) and sends Web Push to all on-shift waiters.
- `importMenu` — sends uploaded menu images to the Claude vision API (latest Claude model), receives structured JSON (categories, items, prices, option groups, EN + BN text), stores it as a draft.
- `sendPush` — Web Push (VAPID) to stored subscriptions; prunes expired ones.
- `createStaffAccount` / `resetStaffPassword` — verify the caller is a manager of the restaurant, then use the Supabase admin API (service-role key, server-only module) to create the auth user or set a new temporary password.
- Admin actions — suspend/reactivate, send manager password reset, edit restaurant; each writes an audit log entry.

**Customer identity** — no account. The first scan of a table with no open session opens a new `table_session`; later scans join it. The device stores a signed cookie linking it to the session so it can see the tab and its orders.

**QR codes** encode `https://<domain>/t/{qrCode}` where `qrCode` is a random, unguessable string (not the table number). The manager can regenerate a table's code, which invalidates the old printout.

**Abuse protection**
- Kitchen can reject any order with a reason.
- Server-side rate limits per table session (orders and help calls).
- Optional restaurant setting `confirm_first_order`: the first order of a new tab shows to waiters as "New table — confirm" before reaching the kitchen.

## 4. Data Model

```
platform_admins   user_id
restaurants       id, name, slug, logo_path, currency ('BDT'),
                  default_wait_minutes (int, default 20),
                  confirm_first_order (bool, default false),
                  ordering_paused (bool), status (active|suspended),
                  created_at
staff             id, restaurant_id, user_id, name, role (manager|kitchen|waiter),
                  phone (E.164, unique, null for the email-signup owner),
                  must_change_password (bool), active (bool), on_shift (bool)
tables            id, restaurant_id, label ('T5', 'Patio 2'), qr_code (unique random),
                  active (bool)

menu_categories   id, restaurant_id, name_en, name_bn, sort
menu_items        id, restaurant_id, category_id, name_en, name_bn,
                  description_en, description_bn, price (BDT, integer poisha),
                  photo_path, available (bool), sort
option_groups     id, item_id, name_en, name_bn, min_select, max_select, sort
options           id, group_id, name_en, name_bn, price_delta, sort

table_sessions    id, restaurant_id, table_id, status (open|closed),
                  opened_at, closed_at, paid (bool), closed_by (staff_id)
orders            id, restaurant_id, session_id, round_no, request_id (unique),
                  status (pending_confirm|placed|accepted|ready|served|rejected),
                  placed_at, accepted_at, eta_minutes, ready_at, served_at,
                  reject_reason
order_items       id, order_id, item_id, name_snapshot_en, name_snapshot_bn,
                  unit_price_snapshot, qty, note, options_snapshot (json)
help_calls        id, restaurant_id, session_id, type (waiter|bill|water),
                  status (open|claimed|done), claimed_by, created_at,
                  claimed_at, escalated_at
push_subscriptions id, staff_id, endpoint, p256dh, auth, created_at

menu_imports      id, restaurant_id, image_paths (text[]), status
                  (processing|ready|failed|applied), draft (json), error,
                  created_at
admin_audit_log   id, admin_user_id, action, restaurant_id, details (json),
                  created_at
```

**Rules**
- Order status flow: `placed → accepted → ready → served`, or `placed → rejected`. With `confirm_first_order`, the first order of a session starts at `pending_confirm`, and a waiter confirms it to `placed`.
- Snapshots in `order_items` mean later menu edits never change past orders or bills.
- Table bill = sum over non-rejected orders in the session of `(unit_price_snapshot + option deltas) × qty`.
- Marking a session paid sets `paid = true`, `status = closed`. The next scan opens a new session. A table has at most one open session (enforced by a partial unique index).
- Money is stored as integers (poisha) to avoid rounding errors; displayed as ৳.
- Suspended restaurants: customer pages show "temporarily unavailable"; staff logins are blocked; data is kept.

## 5. Screens and Flows

### 5.1 Customer (phone browser, no login)
1. **Scan → Menu.** Header with restaurant name, logo, table label. EN / বাংলা toggle (defaults to the phone's language). Category tabs; dish cards with photo, name, price. Unavailable dishes greyed out and not addable.
2. **Dish sheet.** Option groups (required groups enforced), quantity, note field ("no onions"), live price. Add to cart.
3. **Cart → Place order.** Shows line items, total in ৳. Cart persists in local storage.
4. **Order status page.** Step bar: Placed → Preparing → Ready → Served. After the kitchen accepts, a countdown from `eta_minutes` appears. If it passes zero, it shows "Taking a little longer…" (never negative). Rejected orders show the reason.
5. **My table.** All rounds in this tab with live statuses, running bill total, "Order more".
6. **Help button (floating, every page).** One tap opens three choices: Call waiter / Bring the bill / Water. After sending: "Waiter notified" → "On the way" when claimed. Cooldown prevents spamming.
7. **Paused or inactive states.** Ordering paused → menu viewable, ordering disabled with a message. Inactive/regenerated code → "This code is no longer active, please ask staff."

### 5.2 Kitchen (tablet, landscape)
- Live board with columns **New / Preparing / Ready**. Sound + highlight on new orders.
- Ticket: table label, round, items with options and notes, elapsed time.
- New ticket actions: **Accept** (ETA pre-filled with restaurant default, ±5 buttons) or **Reject** (pick or type a reason).
- Preparing ticket → **Ready**. Ready ticket → **Served** (also doable by waiters).

### 5.3 Waiter (phone PWA)
- On first login: prompt to install to home screen and enable notifications. "On shift" toggle.
- **Calls list:** open help calls (table, type, age). Push + sound on new calls. **I'm on it** claims a call and removes it from other waiters' lists; **Done** completes it.
- **Ready orders:** push when an order is ready; tap **Served**.
- **Confirm new table** (only if `confirm_first_order` is on).
- **Tables:** open tabs with running totals; **Mark paid & close table**.

### 5.4 Manager (any device)
- **Onboarding wizard:** restaurant name + logo → default wait time → tables (bulk add e.g. 12) → menu (manual or import) → add staff accounts.
- **Menu editor:** categories, dishes, option groups, availability toggles, drag to reorder, EN + BN fields.
- **Import from photo:** upload one or more photos → processing → review screen listing extracted categories/items/options with editable fields; prices the AI could not read are flagged, not guessed. Manager accepts/edits/deletes items, then saves; nothing goes live without this step.
- **Tables & QR:** add/rename/disable tables; download a printable PDF (one card per table: restaurant name, table label, QR, "Scan to order / অর্ডার করতে স্ক্যান করুন"); regenerate a table's code.
- **Staff (like Google Admin):** create an account (name, role, mobile number, temporary password shown once to hand over), reset a staff member's password, deactivate / reactivate, see who has push enabled. Staff cannot create their own accounts.
- **First login (staff):** an account with a temporary password sees only a "Set your password" screen until they choose a new one.
- **Settings:** default wait time, confirm-first-order, pause ordering.
- **Live overview:** kitchen and waiter views combined, plus today's order count and revenue (sum of paid tabs).

### 5.5 Platform Admin (`/admin`)
- **Overview:** total restaurants, active today, orders today, AI menu imports this month.
- **Restaurants list:** search/filter by name and status; columns for status, signup date, tables, staff count, orders last 7 days, last activity.
- **Restaurant detail:** profile, staff list, tables, read-only menu and recent orders.
- **Actions:** suspend / reactivate (with reason), send the manager a password-reset email, release a mobile number held by a deactivated account at another restaurant, edit restaurant name/details.
- **Audit log:** every admin action with who, what, when.
- Platform admins are added directly in the database (no self-signup).

## 6. Edge Cases and Error Handling

| Case | Handling |
|---|---|
| Flaky connection while ordering | Cart saved locally; `request_id` makes retries idempotent; realtime clients reconnect and refetch current state |
| Item sold out while in cart | Server rejects that item with a clear message; customer removes and resubmits |
| Price tampering | Server recalculates from DB; client prices ignored |
| Help call unclaimed for 2 minutes | Re-push to all on-shift waiters; flagged on manager overview |
| Waiter has push blocked / not installed | In-app live list with sound still works while open; manager sees push status per waiter |
| AI import fails or misreads | Draft always editable; unreadable prices flagged; failure shows "try a clearer photo" |
| Restaurant suspended | Customer pages show unavailable; staff login blocked; data retained |
| Manager adds a mobile number that already has an account | Refused with "This number already has a Servdeck account" (one account per number; a platform admin can release it) |
| Staff forgets their password | Manager resets it from the Staff screen and hands over the new temporary password |
| Second open session on same table | Prevented by unique index; scans join the existing open session |
| Spam orders / calls | Rate limits per session; kitchen reject; optional first-order confirmation |

## 7. Out of Scope for v1

Online payments, restaurant subscription billing, inventory/stock, analytics beyond today's totals, multiple branches per account, delivery/takeaway, native mobile apps, printing tickets to kitchen printers.

## 8. Testing

- **Unit:** price calculation (options, quantities, poisha), order status transitions, session open/close rules, rate limiting.
- **Database / RLS:** automated tests proving restaurant A cannot read or write restaurant B's data, customers can only see their own session, and only platform admins reach admin queries.
- **End-to-end (Playwright):** full service loop — manager signs up, sets up tables + menu and creates kitchen/waiter accounts (staff log in by mobile number and set their own password) → customer scans, orders, calls help → kitchen accepts (timer shown) → ready → served → waiter claims call and closes tab. Plus admin suspends a restaurant and the customer page shows unavailable.
- **AI import:** Claude call mocked in automated tests; manual check against a set of real sample menu photos (English, Bangla, mixed).
