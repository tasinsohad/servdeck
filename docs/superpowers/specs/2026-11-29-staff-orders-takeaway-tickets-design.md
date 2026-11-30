# Waiter orders, takeaway and kitchen tickets (Bangladesh launch, part 3 of 7)

Today only guests place orders (by scanning a table's QR), and the kitchen works from a screen. Some guests won't
scan, phone and walk-in takeaway is common, and most kitchens work from paper tickets. Builds on part 1 (Bangla) and
part 2 (the bill and the shared printing module).

## 1. Waiter-entered table orders
- On **Live tables**, every table has **Take order**, including tables with no open tab (it opens one).
- The **staff menu picker** shows the menu with both names, sizes, extras, notes and the same choice rules as the
  guest menu (shared validation), and a cart. Sold-out dishes are shown but can't be added.
- **Place order** goes straight to the kitchen: no "confirm first order" step, because staff placed it.
- The order records `placed_by` (the staff member); guest orders keep it empty. Guests who scan that table later join
  the same tab, and everything ends up on one bill.
- Managers and waiters can take orders; kitchen staff can't.
- Server side: a `place_staff_order` RPC reusing the guest order building and checks (prices from the menu, never the
  browser; idempotent request id; plan and pause rules).

## 2. Takeaway (parcel) orders
- **Tab kinds:** `table_sessions` gains `kind` (`table` / `takeaway`). A takeaway tab has no table, a `parcel_no`
  (running per restaurant per Asia/Dhaka day, starting at 1), `customer_name` (required), `customer_phone` and
  `pickup_at` (optional).
- **Staff:** **New takeaway** (Live tables) asks for name, optional phone and pickup time, then opens the staff menu
  picker. Labels everywhere: "Parcel #7 · Rahim".
- **Counter QR:** the Tables page gets one **Takeaway QR** per restaurant (printable like table QRs; can be
  regenerated). Each scan starts a **new** takeaway tab (never shared). The guest enters a name (phone optional),
  orders from the normal guest menu, and lands on a status page: "Parcel #7 — preparing, ready in about 12 min",
  then "Ready — collect at the counter". The status page is tied to that browser, like My table.
- **Kitchen:** takeaway orders appear on the board like table orders, labelled with the parcel, and marked
  TAKEAWAY.
- **Live tables:** a **Takeaway** list (ready parcels first) with **Take payment** (part 2's bill) and
  **Handed over**, which closes the parcel. A parcel can be paid before or after it is ready; it closes once paid and
  handed over (or "Close without payment" for a no-show).
- Abuse guard: a counter-QR takeaway needs a name, is limited per browser like table orders, and an unpaid parcel not
  collected within 12 hours is closed as unpaid automatically.

## 3. Kitchen tickets
- **Printer station mode:** on the kitchen page, **This device prints kitchen tickets** (saved on that device), with
  the printer chosen through part 2's printing settings (Bluetooth on Android, or browser print).
- A station prints each order **as it appears in New orders**. Each order prints **once** across all stations: the
  station claims it first (`claim_kitchen_ticket(order_id, device_id)` sets `orders.ticket_printed_at` and returns
  whether this device should print). A station that was offline prints what it missed, oldest first, when it
  reconnects (orders from the last 30 minutes only).
- **Print ticket** on every order on the kitchen board, for reprints (not claimed, always prints).
- **Ticket:** large table or parcel label, "TAKEAWAY" banner when it applies, order number, round, time, who placed
  it (guest or staff name), and each line as quantity × dish with sizes, extras and note. Dish names follow the
  station's language (Bangla name when there is one, else English); Bangla prints as an image on Bluetooth printers.
- Silent browser printing on a PC needs Chrome's kiosk-printing mode; the README explains the setup. On phones
  without it, browser print shows the print dialog each time, so Bluetooth is the recommended station on Android.

## 4. Errors and edge cases
- Ordering paused or a dish sold out: the staff picker refuses like the guest menu, with the same messages.
- A takeaway QR scanned while the restaurant is closed or paused: the same notice as tables.
- Station printer off: the ticket stays claimed but the station shows "Couldn't print ticket #12 — Print again"; the
  kitchen board's Print ticket still works.

## 5. Testing
- Unit: the staff cart and validation (shared with the guest cart); ticket layout at 58 and 80 mm; parcel labels.
- Database (pgTAP): `place_staff_order` permissions (managers and waiters, not kitchen), menu prices, idempotency,
  pause and sold-out refusals; parcel numbers reset each Dhaka day; one open takeaway tab per counter-QR scan;
  `claim_kitchen_ticket` lets exactly one device print an order; the 12-hour unpaid-parcel close.
- Browser (Playwright): a waiter takes an order for an empty table and the kitchen sees it with the waiter's name; a
  guest then scans the table and joins the same tab; a staff takeaway goes kitchen → ready → take payment → handed
  over; a counter-QR guest gets a parcel number and a status page that turns to Ready; a printer-station device gets
  each new order once (fake printer).

## 6. Decisions made while planning
1. Staff-order prices are computed in the database from dish and option ids (`place_staff_order` runs with the staff
   member's own session); the app checks the cart with the guest menu's rules first, for the same per-line messages.
2. A parcel can be paid while it is in the kitchen; it closes once paid and handed over. A paid parcel takes no more
   orders and its rounds can't be rejected, so its bill always matches what was made.
3. Short label `P7` where one code fits (tiles, overview, push); "Parcel #7 · Rahim" everywhere else.
4. Counter QR limits per browser (an http-only cookie): a new parcel at most every 30 seconds, at most 3 open; per
   restaurant at most 30 counter parcels in 10 minutes. Counter orders follow "Confirm first order".
5. A counter parcel is one order; ordering more means scanning again. Staff can add rounds to an unpaid parcel.
6. Stations print orders in New or Preparing, placed in the last 30 minutes, not printed yet, oldest first. Orders
   waiting for confirmation print once confirmed.
7. "Close without payment" on a parcel with something to pay is manager-only with a reason and cancels rounds still in
   the kitchen. The 12-hour close counts from opening and never touches a paid parcel.
8. Pickup time is a clock time today (Asia/Dhaka); the customer phone is optional, 6–20 digits, spaces, + or -.
