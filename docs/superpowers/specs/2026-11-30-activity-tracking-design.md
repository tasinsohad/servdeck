# Activity tracking (admin panel, part 9; built after part 8)

The owner wants to know who does what in Servdeck: which staff member accepted, discounted, took payment or changed
the menu, and how each restaurant and each person uses the app (pages, taps, features). Admin actions already go to
the admin audit log; this part covers restaurants, staff and guests. Everything is stored in Servdeck's own database;
no outside analytics service.

## 1. Two kinds of records
**Action log: who changed what.** One row per change to a record, written by the database in the same transaction
as the change, so no path can skip it:
- `activity_log`: `restaurant_id`, `at`, `actor` (`staff` / `guest` / `admin` / `system`), `staff_id` with name and
  role snapshots, `action` (e.g. `order.accept`, `order.reject`, `order.served`, `bill.discount`, `bill.pay`,
  `table.close_walkout`, `menu.dish.update`, `menu.dish.sold_out`, `settings.update`, `staff.invite`,
  `staff.deactivate`, `help_call.receive`), `target_type`, `target_id`, `target_label` snapshot ("Order #12 · Table
  T3"), `details` (jsonb: changed fields before → after, amounts, reasons; never passwords, keys or full phone
  numbers), `device` (phone / tablet / computer and browser, from the user agent).
- Written by triggers on the tables that matter (orders, bills, bill payments, table sessions, dishes, categories,
  tables, staff, restaurant settings, help calls), which read the actor from `auth.uid()` and the staff row; guest
  writes (placing orders, help calls) record `guest` with the table.
- Events that change no row (sign-in, sign-out, failed sign-in, printing, report downloads) are logged by the server
  action that handles them.

**Usage events: where people go and what they tap.**
- A small tracker on staff screens and guest pages records **page views** and **taps on buttons and links**, with
  the element's name: its `data-track` name where one is set (e.g. `live.take_payment`), otherwise its visible label
  cut to 60 characters. It never records typed text, form values, passwords, transaction IDs or phone numbers.
- Also recorded: the app opened or brought back, prints (browser or Bluetooth, success or failure), errors shown to
  the user, slow screens (load time over 5 s).
- `usage_events`: `restaurant_id`, `at`, `visit_id` (one per app session), `staff_id` and role (staff) or an anonymous
  guest visit id tied to the table session (guests have no names), `kind` (`page_view` / `tap` / `print` / `error` /
  `slow`), `name`, `path`, `props` (small jsonb), `device`.
- Batched on the device and sent every 10 seconds and when the page is hidden (`sendBeacon`), to one route that checks
  the session, caps the batch size and rate per visit, and drops anything malformed. Losing a batch never affects the
  app.
- On guest pages the tracker stays under 2 kB (part 7's page-weight budgets apply).

## 2. Keeping it small
- Usage events are kept 180 days; a nightly job (the existing cron) rolls them up into `usage_daily` (restaurant,
  day, staff or guests, kind, name, count) which is kept for good. The action log is kept 2 years.
- Indexes on (restaurant, at) and (staff, at); a busy restaurant writes a few thousand events a day, well inside the
  database plan (see the cost estimate given to the owner on 29 Nov 2026).

## 3. What the admin sees
- **Admin → Restaurants → a restaurant → Activity:** a timeline of the action log, newest first, filtered by person,
  action, record and date range; each row opens its details (before → after).
- **Record history:** from an order, bill, dish or staff member, its whole trail ("placed by guest at T3 19:02,
  accepted by Kona 19:03, ready 19:15, served by Wasi 19:18, paid ৳370 cash by Wasi, bill #41").
- **People:** each staff member's page: first and last seen, devices, days active, sign-ins, their actions, the
  screens they use most and the buttons they tap most.
- **Usage:** per restaurant, screens by visits, top taps, feature use by day, guest funnel (scanned → viewed menu →
  added to cart → ordered), prints and print failures, errors.
- **Admin → Activity:** the same timeline across all restaurants, searchable by restaurant, person and action.
- Feeds part 8's "Use of the app" stats.
- Read through service-role admin RPCs; any admin may view it.

## 4. Telling people
- The Terms and privacy page say that Servdeck records actions and app use on restaurant accounts for support,
  security and improving the product, what is kept and for how long.
- Staff see one line under the sign-in form: "Servdeck records what is done on this account."
- Guests: no names, no phone numbers, no IP addresses stored.
- Bangladesh's data-protection rules should be checked with a lawyer before launch; this design keeps personal data to
  staff names and device types.

## 5. Not in this part
Screen recordings, click heatmaps by position, a manager-facing activity page (possible later from the same log),
exporting the logs.

## 6. Testing
- Unit: the tracker's batching, size caps and its refusal to read input values; label trimming; user-agent → device.
- Database (pgTAP): each tracked change writes one row with the right actor, action, target and before/after; a
  rolled-back change writes nothing; staff and guests cannot read or write either table; the roll-up counts match;
  retention deletes only old rows.
- Browser (Playwright): a waiter accepts and serves an order and takes payment; the admin's Activity tab shows the
  three actions under the waiter's name and the order's history shows its trail; a page view and a tap appear in Usage.
