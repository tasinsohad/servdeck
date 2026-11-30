# Subscriptions and client stats (admin panel, part 8; built right after part 3)

Today a restaurant has a plan (`free`, `pro`, `custom`) with limits, and an admin can suspend it, but nothing says
when a trial or a paid month ends, and the admin panel shows only today's orders for each restaurant. This part lets
the owner sell Servdeck by hand (cash, bKash, bank): start trials, assign plans for a period, extend any of them at
any time, record what was paid, and see each restaurant's sales and use of the app.

## 1. Plans
| Plan | Price (default, per month) | Meant for |
|---|---|---|
| Trial | free | new restaurants, 14 days by default |
| Starter | ৳999 | 1 outlet, up to ~10 tables |
| Standard | ৳1,999 | up to ~30 tables, waiter orders, takeaway, kitchen tickets, reports |
| Pro | ৳3,499 | unlimited tables, online payments, AI menu import, priority support |
| Custom | set per restaurant | special deals |

- **Admin → Settings → Plans** (owner admins): each plan's default monthly price and its limits (tables, staff,
  dishes, storage, AI imports a month, whether the "Powered by Servdeck" line on QR cards can be removed, part 10),
  and the trial length (default 14 days).
- Assigning a plan applies its limits to the restaurant; the existing per-restaurant limit overrides still work and
  are kept until the next plan change.
- The `restaurant_plan` enum gains `trial`, `starter` and `standard`; `free` stays for old rows only.

## 2. Subscription periods
- `subscription_periods`: `restaurant_id`, `kind` (`trial` / `paid` / `complimentary`), `plan`, `starts_on`, `ends_on`
  (dates, Asia/Dhaka; the period runs to the end of `ends_on`), `monthly_price` (poisha, null for trial and
  complimentary), `note`, `created_by` (admin), `created_at`. Periods may follow each other or be extended; they never
  overlap.
- `subscription_payments`: `restaurant_id`, `period_id`, `amount` (poisha), `method` (cash / bKash / Nagad / Rocket /
  bank transfer / card / other), `reference` (optional, e.g. a bKash TrxID), `paid_on`, `note`, `recorded_by`.
- A new sign-up starts a trial automatically (trial length from Settings → Plans). On release, restaurants that already
  exist get a 30-day complimentary period from the release date, so nothing pauses on day one.
- Both tables: RLS on, no client writes; admins reach them through service-role RPCs after `requireAdmin()` (the
  existing admin pattern). Managers read their own restaurant's periods and payments through one RPC.

## 3. What an admin can do (Admin → Restaurants → a restaurant → Subscription)
Owner admins only; support admins see everything read-only.
- **Start trial** (N days from today).
- **Assign plan:** plan, start date (today or the day after the current period ends), length (1, 3, 6 or 12 months,
  or an end date), monthly price (prefilled from the plan), and optionally **record a payment** in the same step.
- **Extend:** add days or months, or choose a new end date, for a trial or a paid period, at any time, even after it
  has ended (the gap is then covered from today). A reason is required.
- **Record payment** against a period; **correct** a payment (amount, method, reference) with a reason.
- **End now** (reason required): the period ends today; the expiry rules below then apply.
- Every change writes the admin audit log with before and after, as admin actions already do.

## 4. When a period ends
The restaurant's state comes from today's date and the latest `ends_on`; no scheduled job is needed.
| State | When | What happens |
|---|---|---|
| Active / Trial | inside a period | normal |
| Ending soon | 7 days or less left | managers see a yellow banner: "Your trial ends on 12 Dec. Contact Servdeck to continue." |
| Grace | up to 3 days after the end | every staff screen shows a red banner; everything still works |
| Paused | more than 3 days after the end | guests can open the menu but cannot order ("Not taking orders right now"); waiter orders and takeaway (part 3) are refused; staff can still close open tables, take payment, print and see reports |

- The database enforces the pause: `place_order` and the part 3 order RPCs check `subscription_allows_orders(rid)`.
- Extending or assigning a plan lifts the pause at once.
- An admin suspension (existing) still wins over everything.
- Banners and messages exist in English and Bangla (part 1).

## 5. The restaurant's side
**Settings → Subscription** (managers, read-only): plan, state, end date and days left, past periods and payments,
and how to renew: the owner's phone/WhatsApp and bKash number, set in **Admin → Settings → Plans**.

## 6. Admin lists and overview
- **Restaurants list:** plan, state and end date columns; filters Trial, Ending in 7 days, Grace, Paused, Paid;
  sort by end date.
- **Overview:** restaurants by state; monthly recurring revenue (sum of the monthly price of active paid periods);
  money collected this month and last month (payments); trials ending this week; restaurants in grace or paused.
- The overview's "paid today" uses bill totals (part 2), not order sums.

## 7. Client stats (Admin → Restaurants → a restaurant → Stats)
Any admin. Period: Today, Last 7 days, Last 30 days, This month, Last month, or a custom range up to 366 days
(Asia/Dhaka days).
- **Sales:** revenue (paid bill totals), number of bills, average bill, orders, items sold, discounts, service charge,
  VAT, tables closed without payment; split by table vs takeaway and by payment method.
- **Over time:** daily revenue and orders (chart and table); the last 12 months by month.
- **Use of the app** (from part 9's tracking): days active, active staff per day, staff sign-ins, guest visits and how
  many ordered (scanned → viewed menu → ordered), help calls and average time to receive them, prints, AI imports,
  which features were used (discounts, Bluetooth printing, waiter orders, takeaway, …), last activity.
- **All restaurants → Compare:** one sortable table: revenue, orders, bills, active days, last activity, plan, state;
  a "quiet" flag for restaurants with no orders in 7 days (at risk of leaving).
- Sales figures come from SQL functions shared with part 6's reports (part 8 writes them; part 6 reuses them), called
  here through service-role admin RPCs.

## 8. Not in this part
Automatic billing or card charging of restaurants, invoices as PDF, self-service upgrades by managers, coupons.

## 9. Testing
- Unit: state from dates (ending soon, grace, paused, boundaries at midnight Asia/Dhaka); plan presets applied.
- Database (pgTAP): owner-only writes; support read-only; periods never overlap; extend after expiry starts from
  today; `subscription_allows_orders` false only when paused; `place_order` refused when paused, allowed in grace;
  sign-up starts a trial; every write is audited; managers read only their own restaurant.
- Browser (Playwright): an admin starts a trial, assigns Standard for 1 month with a bKash payment, extends by 15 days;
  a restaurant past grace shows the pause to a guest and the banner to staff, then an extension lifts it; the stats
  page shows the day's revenue after a paid bill.

## 10. Planning decisions
1. **State comes from the latest period.** `restaurants.subscription_ends_on` = the latest `ends_on`, `restaurants.subscription_kind` = that period's kind; a trigger on `subscription_periods` keeps both. A booked paid period after a trial therefore shows as Paid.
2. **Phases:** `active` (more than 7 days left), `ending_soon` (`ends_on − today` 0–7), `grace` (1–3 days after `ends_on`), `paused` (from `ends_on + 4`), `none` (no period). The spec's "Active / Trial" row is `active` or `ending_soon` with kind `trial`.
3. **The pause is two triggers**, `orders` before insert and `table_sessions` before insert when `kind = 'takeaway'` (part 3's column). They raise `ordering_paused` with detail `subscription`, which every existing guest and staff mapping already turns into "ordering is paused". The guest menu (`get_menu_by_qr`) reports `orderingPaused: true` while paused, so guests see the existing paused banner ("Ordering is paused right now. You can still browse the menu.") instead of a new "Not taking orders right now" text: same meaning, already translated.
4. **Assigning a plan applies its preset at once** (plan, the five limits, `qr_branding_removable`), even when the period starts after the current one. Overrides made later with "Limit overrides" stay until the next plan change.
5. **"Start today" replaces the current period:** the period covering today is cut to end yesterday, or removed if it started today and has no payments (otherwise `period_overlap`). **Start trial** on a restaurant whose current period is a trial restarts that trial (`ends_on = today + N − 1`); it is refused when a paid or complimentary period ends today or later.
6. **End now** refuses when a later period is already booked (`later_period_exists`).
7. **New restaurants take the Trial preset**: the platform "Default limits for new restaurants" move into `plan_presets` (`trial`) and the five `platform_settings.default_*` columns are dropped; `admin_update_settings` loses those parameters.
8. **Preset values seeded** (the spec gives prices and table counts only): Trial (no price; the current platform defaults; branding fixed), Starter ৳ 999 (10 tables, 5 staff, 150 dishes, 100 MB, 0 AI imports), Standard ৳ 1,999 (30, 15, 300, 250 MB, 2), Pro ৳ 3,499 (1000, 100, 2000, 1000 MB, 10, branding removable), Custom (no default price; Pro's limits, branding removable). Waiter orders, takeaway, reports and online payments are not switched by plan in this part: only the listed limits are.
9. **Revenue is bill totals** (`bills.total`, by `paid_at`). Tabs closed as paid before part 2 had no bill and are not counted. The admin overview's "Paid revenue" uses bills and its average becomes "Average bill".
10. **Days active** = Dhaka days with an order placed or a bill paid. "Use of the app" shows only what existing data supports; Part 9 adds rows through `appUseRows()` and the `app_use_summary` SQL function (the extension point).
11. **Reasons:** required for Extend, End now, Correct payment, plan presets and subscription settings (as for every existing admin change); Start trial, Assign plan and Record payment take an optional note instead (the period or payment keeps it). All of them are audited with before and after.
12. **Part 3 names:** the spec names `place_staff_order`; the takeaway RPCs are covered by the triggers whatever they are called. Task 2 lists them from part 3's migrations and adds one pgTAP refusal per RPC.
