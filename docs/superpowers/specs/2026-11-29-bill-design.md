# The bill: VAT, service charge, discounts, payments and printing (Bangladesh launch, part 2 of 7)

Today a waiter closes a table with "Mark paid & close" (or "Close without payment"): no tax, no discount, no record
of how the guest paid, nothing to print. This part turns the table's tab into a proper bill. Built after part 1, so
every new screen and printed text exists in English and Bangla.

## 1. Settings (managers)
**Settings → Bill & tax**
| Setting | Values | Default |
|---|---|---|
| VAT | off / on, rate 0.01–30 % (two decimals) | off |
| VAT mode | "Menu prices include VAT" / "VAT added on top" | added on top |
| Service charge | off / on, rate 0.01–30 % | off |
| Bill details | address, phone, VAT registration number (BIN), footer line (each optional, short) | empty |

**Settings → Payment methods**
| Method | Settings | Default |
|---|---|---|
| Cash | on/off | **on** |
| Card machine (restaurant's own terminal) | on/off | off |
| bKash, Nagad, Rocket, Upay | on/off, account number, account type (personal / merchant / agent), optional QR image | off |
| Bangla QR | on/off, QR image | off |

At least one method stays on. Part 5 adds an "online gateway" section to bKash, Nagad and cards here
(see `2026-11-29-payments-research.md`). QR images go in the restaurant's `menu-images` folder (`payments/`), within
the plan's storage limit.

## 2. How the bill adds up (one function, used everywhere)
`src/lib/bill/compute.ts` (pure, unit-tested) and the same rules in the database when a bill is paid:
1. **Subtotal** = sum of the tab's orders that weren't rejected (the "Total so far" guests already see), in poisha.
   **Pay & close** needs every order served or rejected, as closing a table does today.
2. **Discount** = fixed ৳ amount, or % of the subtotal; never more than the subtotal.
3. **Service charge** = rate × (subtotal − discount).
4. **VAT added on top** = rate × (subtotal − discount + service charge); **total** = subtotal − discount + service
   charge + VAT. **VAT included** = total × rate / (100 + rate), shown as "includes VAT ৳x"; total = subtotal −
   discount + service charge.
5. Each step rounds half-up to a whole poisha. The screen, the guest's phone, the printout and reports all show these
   numbers.
6. Rates are stored in basis points (5 % = 500) and every step uses integer maths:
   `roundDiv(n, d) = floor((2n + d) / (2d))`.

When the bill is paid, the database stores the figures and rates used (`bills` row), so later setting changes never
alter an old bill.

## 3. Data
- `bills`: one per paid tab: `restaurant_id`, `session_id` (unique), `bill_no` (running number per restaurant,
  starting at 1, assigned at payment), subtotal, discount (amount, kind, value, reason, `discounted_by` staff),
  service charge (rate, amount), VAT (rate, mode, amount), total, `paid_at`, `closed_by`.
- `bill_payments`: `bill_id`, method (`cash`, `card`, `bkash`, `nagad`, `rocket`, `upay`, `bangla_qr`), amount,
  optional `trx_id` (unique per restaurant and method), cash `received` and `change`, `recorded_by`.
- Restaurant settings columns for §1; payment method settings in `restaurant_payment_methods`.
- `table_sessions.paid` stays for compatibility and is set when a bill is paid.
- RLS: staff read their restaurant's bills; all writes go through `security definer` RPCs
  (`set_bill_discount` — managers only; `pay_bill` — managers and waiters; settings saves — managers).

## 4. Paying a table (staff)
- On a live table, **Take payment** opens the bill: lines, subtotal, discount, service charge, VAT, total.
- Managers see **Add discount** (% or ৳, reason required); it can be changed or removed until the bill is paid.
- Staff add payments: method (only those turned on), amount (prefilled with what is left), transaction ID for phone
  methods (optional), cash "amount received" showing the change.
- **Pay & close** is enabled only when payments equal the total. `pay_bill` checks the sum again, assigns the bill
  number, stores the figures, marks the tab paid and closes it, in one transaction. A repeated tap returns the same
  bill. "Close without payment" stays for walk-outs (no bill number).
- A transaction ID already used by this restaurant is refused ("This bKash transaction ID was used on bill #41").

## 5. The guest's phone
"My table" shows subtotal, discount, service charge, VAT and total (or "includes VAT"), in the guest's language,
updating as the tab changes. Paying from the phone is part 5.

## 6. Printing
- **Print bill** on the bill screen, before payment (a pro-forma, marked "Not paid") and after (with bill number and
  payments). Contents: logo and name, address, phone, BIN, table, bill number, date and time, staff name, lines with
  sizes and extras, the breakdown, payments with change, footer.
- **Browser print (every device):** printed from the screen the staff member is on (no new tab): the receipt, sized
  for the 58 or 80 mm paper saved on that device (`@page` size and margins), is the only thing on paper, printed with
  the device's own printer setup.
- **One-tap Bluetooth (Android Chrome):** **Settings → Printer on this device** pairs a Bluetooth thermal printer
  (Web Bluetooth, ESC/POS) and saves it and the paper width on that phone only. Print then goes straight to the
  printer. The whole receipt is drawn on a canvas and sent as one raster image (cheap printers have neither Bangla
  nor "৳"). If Bluetooth is unavailable or the printer is off, Servdeck says so and offers browser print.
- The printing module (`src/lib/print/`) is shared: part 3's kitchen tickets use the same layouts and transports.

## 7. Errors and edge cases
- Payments that don't add up: Pay & close stays disabled; the database refuses too.
- A new round placed while the bill is open: the bill screen updates; payments already entered stay, and the
  remaining amount changes.
- A discount larger than the subtotal is refused.
- Two staff paying the same table: the first wins; the second sees "Already paid as bill #12".
- Bluetooth write failures: a clear message and the browser-print fallback; nothing is marked as printed.

## 8. Not in this part
Splitting one bill between guests, reopening or editing a paid bill, refunds, per-dish discounts, guest payment
from the phone (part 5), sales reports (part 6).

## 9. Testing
- Unit: `compute` for VAT off/on, included/on top, service charge, % and ৳ discounts, rounding, against hand-checked
  examples; ESC/POS byte output for a sample bill (the whole receipt as one raster image) with a fake Bluetooth device; receipt
  layout at 58 and 80 mm.
- Database (pgTAP): `pay_bill` refuses short or excess payments, duplicate transaction IDs and second payment of a
  tab; assigns running bill numbers; stores rates and amounts; discounts are managers-only; settings saves are
  managers-only and suspension-aware.
- Browser (Playwright): a manager adds a 10 % discount with VAT 5 % on top and 10 % service charge, takes ৳500 cash
  plus the rest by bKash with a transaction ID, closes the table and opens the printable bill; the guest's My table
  shows the same breakdown; a waiter cannot add a discount.
- A real Bluetooth printer is the owner's manual check.
