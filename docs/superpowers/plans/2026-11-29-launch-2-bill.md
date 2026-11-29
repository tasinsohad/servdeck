# The Bill Implementation Plan (Bangladesh launch, part 2 of 7)

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** A table's tab becomes a proper bill: VAT and service charge from the restaurant's settings, manager discounts, split payments recorded by method (with transaction IDs and cash change), running bill numbers, the breakdown on the guest's phone, and printing to browser or Bluetooth receipt printers.

**Architecture:** One integer-only bill formula in TypeScript (`src/lib/bill/compute.ts`) mirrored in SQL (`public.bill_figures`), checked against the same hand-worked examples in unit and pgTAP tests. The database owns the truth: `pay_bill` recomputes the figures, checks the payments add up, assigns the bill number and closes the tab in one transaction; screens only preview. Printing builds one receipt model (`src/lib/print/receipt.ts`) that a print page renders as HTML for the browser and a canvas renders to a raster image sent as ESC/POS over Web Bluetooth; part 3's kitchen tickets reuse both.

**Tech Stack:** Next.js 16 App Router (server actions, server components), React 19, TypeScript, Supabase Postgres (RLS, `security definer` RPCs, Storage), Vitest, pgTAP, Playwright, Web Bluetooth (`@types/web-bluetooth`).

**Spec:** `docs/superpowers/specs/2026-11-29-bill-design.md`. Decisions made while planning (Task 1 writes them into the spec):
1. **Subtotal counts every non-rejected order** (the same "Total so far" guests see today), and **Pay & close needs every order served or rejected** (today's `close_session` rule). This replaces the spec's "accepted, preparing, ready, served" wording, which would show guests a different total from the one they already see.
2. **Bluetooth receipts print as one raster image** (the whole receipt drawn on a canvas), not text plus images: every line with a price has "৳", which cheap printers can't print either, so mixed text/image saves little and doubles the code.
3. **Rates are stored in basis points** (5 % = 500, 7.5 % = 750) and all maths is integer, so TypeScript and SQL round identically.

## Global Constraints

- Money is integer **poisha** everywhere (`bigint` in SQL, `number` in TS); never floats for money. Display with `formatTaka` (`src/lib/money.ts`): `৳ 250` / `৳ 250.50`, English digits in both languages.
- Rates: VAT and service charge 0.01–30 % → stored as basis points **1–3000**; percent discounts 0.01–100 % → **1–10000** bp.
- Rounding: half-up to a whole poisha with integer maths only: `roundDiv(n, d) = floor((2n + d) / (2d))` for n ≥ 0, d > 0 (TS and SQL).
- Bill formula (identical in TS and SQL): subtotal = Σ totals of non-rejected orders; discount = percent ? `roundDiv(subtotal × bp, 10000)` : `min(amount, subtotal)`; base = subtotal − discount; service = enabled ? `roundDiv(base × serviceBp, 10000)` : 0; VAT on top: vat = `roundDiv((base + service) × vatBp, 10000)`, total = base + service + vat; VAT included: total = base + service, vat = `roundDiv(total × vatBp, 10000 + vatBp)`; VAT off: vat = 0, total = base + service.
- Payment methods (enum, in this order): `cash`, `card`, `bkash`, `nagad`, `rocket`, `upay`, `bangla_qr`. Cash is on by default, all others off; at least one stays on. Transaction IDs only for `bkash`, `nagad`, `rocket`, `upay`, `bangla_qr`.
- Discounts: managers only, whole bill, % or ৳, reason 3–140 characters required.
- A transaction ID is unique per restaurant and method (case-insensitive).
- Staff texts in English and Bangla (part 1's system): every new staff screen file goes in `GUARDED` (`tests/unit/staff-no-english.test.ts`; the completeness test there fails otherwise); every new English server message gets a Bangla entry in `src/lib/i18n/staff/messages.ts` (`tests/unit/staff-messages.test.ts` fails otherwise); English digits; glossary below. Guest texts go in the customer dictionary in `src/lib/i18n.ts` (both languages).
- Bangla terms for this part (add to the glossary use): Subtotal সাবটোটাল · Discount ছাড় · Service charge সার্ভিস চার্জ · VAT ভ্যাট · Total মোট · Includes VAT ভ্যাটসহ · Take payment পেমেন্ট নিন · Pay & close পরিশোধ করে বন্ধ করুন · Cash নগদ · Card কার্ড · Received পাওয়া গেছে · Change ফেরত · Remaining বাকি · Bill number বিল নম্বর · Not paid অপরিশোধিত · Paid পরিশোধিত · Print প্রিন্ট করুন · Transaction ID ট্রানজ্যাকশন আইডি · Payment methods পেমেন্ট পদ্ধতি.
- Security: restaurant SELECT for `authenticated` is **column-level** (migration 20261130000110): every new `restaurants` column staff read needs `grant select (col)`, and every column managers write needs `grant update (col)`. Writes to bills, payments, discounts and payment methods only through `security definer` RPCs that call `public.acting_staff_id(...)` (suspension-aware). Never trust amounts from the browser: `pay_bill` recomputes.
- The customer menu stays fast: guest pages must not import staff dictionaries or `src/components/staff-text.tsx`.
- Code style: single quotes, no semicolons; Prettier only on `src/lib/supabase/database.types.ts`. Commits path-limited: `git add <paths> && git commit -m "<msg>" -m "Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>" -- <paths>`. Never `git add -A`.
- Only the database task runs `npm run db:push` / `npm run db:types`; never edit an applied migration (anything up to `20261202000110`).
- Baselines that must keep passing: unit 1408, pgTAP all PASS, tsc/eslint clean, e2e all pass (`--workers=1`; the kitchen/overview/help-calls realtime specs flake occasionally: re-run a failing spec alone).

## File Structure

| File | Responsibility |
|---|---|
| `src/lib/bill/compute.ts` | `roundDiv`, `computeBill` (pure), types `BillTerms`, `Discount`, `BillFigures` |
| `src/lib/bill/schemas.ts` | zod schemas for bill RPC results and the settings / discount / payment forms |
| `src/lib/bill/payments.ts` | `PAYMENT_METHODS`, `TRX_METHODS`, `remaining()`, `changeFor()`, `paymentsSchema` |
| `supabase/migrations/20261203000100_bill.sql` | settings columns + grants, payment methods, session discount, bills, payments, counter, `round_div`, `bill_figures`, RPCs, storage `payments/` folder |
| `supabase/tests/bill.test.sql` | pgTAP for all of the above (including the same hand-worked examples as the unit tests) |
| `src/app/app/settings/bill-settings-form.tsx`, `payment-methods.tsx`, `actions.ts` | Settings → Bill & tax and Payment methods |
| `src/app/app/live/bill-panel.tsx`, `src/app/app/bills/actions.ts` | Take payment: preview, discount, payments, Pay & close |
| `src/app/t/[qrCode]/table/bill-breakdown.tsx` | Guest breakdown on My table |
| `src/lib/print/receipt.ts` | Receipt model (`ReceiptDoc`) and `billReceipt()` builder |
| `src/app/app/bills/[sessionId]/print/page.tsx`, `receipt-view.tsx` | Browser print page (58/80 mm) |
| `src/lib/print/raster.ts`, `escpos.ts`, `bluetooth.ts`, `printer-settings.ts` | Canvas → bitmap → ESC/POS; Web Bluetooth transport; per-device settings |
| `src/app/app/printer/page.tsx`, `printer-setup.tsx` | "Printer on this device" |
| `src/lib/i18n/staff/{en,bn}/bill.ts` | Staff texts for this part |
| `e2e/bill.spec.ts` | End to end |

---

### Task 1: The bill formula

**Files:**
- Create: `src/lib/bill/compute.ts`, `tests/unit/bill-compute.test.ts`
- Modify: `docs/superpowers/specs/2026-11-29-bill-design.md` (the three planning decisions)

**Interfaces:**
- Produces:
  - `roundDiv(n: number, d: number): number`
  - `type Discount = { kind: 'percent'; bp: number } | { kind: 'amount'; poisha: number }`
  - `type BillTerms = { vatBp: number; vatInclusive: boolean; serviceBp: number }` (0 = off)
  - `type BillFigures = { subtotal: number; discount: number; service: number; vat: number; total: number }`
  - `computeBill(subtotal: number, terms: BillTerms, discount: Discount | null): BillFigures`
  - `subtotalOf(orders: { status: string; total: number }[]): number` (non-rejected)

- [ ] **Step 1: Write the failing tests (hand-worked examples; Task 2's pgTAP uses the same numbers)**

`tests/unit/bill-compute.test.ts`:

```ts
import { describe, it, expect } from 'vitest'
import { computeBill, roundDiv, subtotalOf } from '@/lib/bill/compute'

const OFF = { vatBp: 0, vatInclusive: false, serviceBp: 0 }

describe('roundDiv', () => {
  it('rounds half up with integers only', () => {
    expect(roundDiv(5, 2)).toBe(3) // 2.5 → 3
    expect(roundDiv(7, 2)).toBe(4) // 3.5 → 4
    expect(roundDiv(1, 3)).toBe(0) // 0.333 → 0
    expect(roundDiv(2, 3)).toBe(1) // 0.667 → 1
    expect(roundDiv(0, 7)).toBe(0)
  })
})

describe('subtotalOf', () => {
  it('adds every non-rejected order', () => {
    expect(
      subtotalOf([
        { status: 'served', total: 25000 },
        { status: 'placed', total: 12000 },
        { status: 'rejected', total: 9900 },
      ]),
    ).toBe(37000)
  })
})

// Hand-worked examples. Amounts in poisha (৳ 1 = 100).
describe('computeBill', () => {
  it('A: nothing switched on → total = subtotal', () => {
    expect(computeBill(37000, OFF, null)).toEqual({ subtotal: 37000, discount: 0, service: 0, vat: 0, total: 37000 })
  })

  it('B: 10 % discount, 10 % service, 5 % VAT on top', () => {
    // ৳ 1,000.00 → discount ৳ 100 → base ৳ 900 → service ৳ 90 → VAT 5 % of ৳ 990 = ৳ 49.50 → total ৳ 1,039.50
    expect(computeBill(100000, { vatBp: 500, vatInclusive: false, serviceBp: 1000 }, { kind: 'percent', bp: 1000 })).toEqual({
      subtotal: 100000,
      discount: 10000,
      service: 9000,
      vat: 4950,
      total: 103950,
    })
  })

  it('C: VAT 15 % included, no service', () => {
    // ৳ 1,150.00 total includes VAT = 115000 × 1500 / 11500 = 15000 → ৳ 150
    expect(computeBill(115000, { vatBp: 1500, vatInclusive: true, serviceBp: 0 }, null)).toEqual({
      subtotal: 115000,
      discount: 0,
      service: 0,
      vat: 15000,
      total: 115000,
    })
  })

  it('D: rounding half up on odd poisha (7.5 % VAT on ৳ 3.33)', () => {
    // 333 × 750 / 10000 = 24.975 → 25
    expect(computeBill(333, { vatBp: 750, vatInclusive: false, serviceBp: 0 }, null)).toEqual({
      subtotal: 333,
      discount: 0,
      service: 0,
      vat: 25,
      total: 358,
    })
  })

  it('E: a ৳ discount never exceeds the subtotal', () => {
    expect(computeBill(5000, OFF, { kind: 'amount', poisha: 8000 })).toEqual({
      subtotal: 5000,
      discount: 5000,
      service: 0,
      vat: 0,
      total: 0,
    })
  })

  it('F: ৳ 50 discount with 10 % service and 7.5 % VAT included', () => {
    // ৳ 450 − ৳ 50 = ৳ 400 → service ৳ 40 → total ৳ 440; VAT included = 44000 × 750 / 10750 = 3069.77 → 3070
    expect(
      computeBill(45000, { vatBp: 750, vatInclusive: true, serviceBp: 1000 }, { kind: 'amount', poisha: 5000 }),
    ).toEqual({ subtotal: 45000, discount: 5000, service: 4000, vat: 3070, total: 44000 })
  })

  it('G: 100 % discount leaves nothing to charge', () => {
    expect(computeBill(12345, { vatBp: 500, vatInclusive: false, serviceBp: 1000 }, { kind: 'percent', bp: 10000 }).total).toBe(0)
  })
})
```

- [ ] **Step 2: Run them to see them fail**

Run: `npx vitest run tests/unit/bill-compute.test.ts`
Expected: FAIL: cannot find module `@/lib/bill/compute`.

- [ ] **Step 3: Write the formula**

`src/lib/bill/compute.ts`:

```ts
// The bill formula. Integer poisha and basis points only, so this and public.bill_figures (SQL) round the same way.
// Order: subtotal → discount → service charge on what is left → VAT on top of that, or VAT already included.

/** n / d rounded half up, for n ≥ 0 and d > 0, without floating point. */
export function roundDiv(n: number, d: number): number {
  return Math.floor((2 * n + d) / (2 * d))
}

export type Discount = { kind: 'percent'; bp: number } | { kind: 'amount'; poisha: number }

/** Rates in basis points (5 % = 500); 0 means off. */
export type BillTerms = { vatBp: number; vatInclusive: boolean; serviceBp: number }

export type BillFigures = { subtotal: number; discount: number; service: number; vat: number; total: number }

/** Every order that wasn't rejected counts (the guest's "Total so far"). */
export function subtotalOf(orders: { status: string; total: number }[]): number {
  return orders.filter((order) => order.status !== 'rejected').reduce((sum, order) => sum + order.total, 0)
}

export function computeBill(subtotal: number, terms: BillTerms, discount: Discount | null): BillFigures {
  const off = !discount
    ? 0
    : discount.kind === 'percent'
      ? roundDiv(subtotal * discount.bp, 10000)
      : Math.min(discount.poisha, subtotal)
  const base = subtotal - off
  const service = terms.serviceBp > 0 ? roundDiv(base * terms.serviceBp, 10000) : 0
  if (terms.vatBp <= 0) return { subtotal, discount: off, service, vat: 0, total: base + service }
  if (terms.vatInclusive) {
    const total = base + service
    return { subtotal, discount: off, service, vat: roundDiv(total * terms.vatBp, 10000 + terms.vatBp), total }
  }
  const vat = roundDiv((base + service) * terms.vatBp, 10000)
  return { subtotal, discount: off, service, vat, total: base + service + vat }
}
```

- [ ] **Step 4: Run the tests**

Run: `npx vitest run tests/unit/bill-compute.test.ts && npx tsc --noEmit -p .`
Expected: PASS (8 tests), no `tsc` output.

- [ ] **Step 5: Write the planning decisions into the spec**

In `docs/superpowers/specs/2026-11-29-bill-design.md`:
- §2 step 1 becomes: "**Subtotal** = sum of the tab's orders that weren't rejected (the 'Total so far' guests already see), in poisha. **Pay & close** needs every order served or rejected, as closing a table does today."
- §2: add "Rates are stored in basis points (5 % = 500) and every step uses integer maths: `roundDiv(n, d) = floor((2n + d) / (2d))`."
- §6 "One-tap Bluetooth": replace "Latin text prints as text; Bangla text is drawn into an image" with "The whole receipt is drawn on a canvas and sent as one raster image (cheap printers have neither Bangla nor '৳')."

- [ ] **Step 6: Commit**

```bash
git add src/lib/bill/compute.ts tests/unit/bill-compute.test.ts docs/superpowers/specs/2026-11-29-bill-design.md
git commit -m "feat: the bill formula (integer poisha, basis points, half-up rounding)" -m "Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>" -- src/lib/bill/compute.ts tests/unit/bill-compute.test.ts docs/superpowers/specs/2026-11-29-bill-design.md
```

---

### Task 2: Database: settings, payment methods, discounts, bills, payments and their RPCs

**Files:**
- Create: `supabase/migrations/20261203000100_bill.sql`, `supabase/tests/bill.test.sql`
- Modify: `src/lib/supabase/database.types.ts` (generated)

**Interfaces:**
- Consumes: Task 1's formula (the SQL mirrors it); `public.acting_staff_id(restaurant_id, roles[])`, `public.manages_storage_folder(name)`, `public.storage_used_bytes(restaurant_id)` (existing).
- Produces (all `security definer`, `search_path = ''`):
  - Columns on `public.restaurants`: `vat_enabled boolean`, `vat_rate_bp int`, `vat_inclusive boolean`, `service_enabled boolean`, `service_rate_bp int`, `bill_address text`, `bill_phone text`, `bill_bin text`, `bill_footer text` (select + update granted to `authenticated`; managers save them with a normal update through the existing "manager updates restaurant" policy).
  - Enum `public.payment_method`; table `public.restaurant_payment_methods`; function `public.payment_methods_of(p_restaurant_id uuid) returns jsonb` (all 7 methods in order with defaults filled in: `[{method, enabled, accountNumber, accountType, qrPath}]`).
  - `public.save_payment_method(p_restaurant_id uuid, p_method text, p_enabled boolean, p_account_number text, p_account_type text, p_qr_path text) returns void` (managers).
  - Columns on `public.table_sessions`: `discount_kind text`, `discount_value bigint`, `discount_reason text`, `discount_by uuid`.
  - `public.set_bill_discount(p_session_id uuid, p_kind text, p_value bigint, p_reason text) returns jsonb` (managers; `p_kind` null clears; returns the new preview).
  - `public.get_bill_preview(p_session_id uuid) returns jsonb` (waiters, managers): `{ subtotal, discount, service, vat, total, terms: {vatBp, vatInclusive, serviceBp}, discountTerms: {kind, value, reason} | null, payable: boolean, methods: payment_methods_of(...) }`. `payable` = no active orders and subtotal > 0.
  - `public.pay_bill(p_session_id uuid, p_request_id uuid, p_payments jsonb) returns jsonb` (waiters, managers): `{ billId, billNo, total }`. `p_payments` = `[{ method, amount, trxId?, received? }]`.
  - `public.get_bill_by_qr(p_code text) returns jsonb` (anon + authenticated): the open tab's `{ subtotal, discount, service, vat, total, vatBp, vatInclusive, serviceBp }` or null.
  - `public.get_bill_for_print(p_session_id uuid) returns jsonb` (waiters, managers, kitchen): `{ restaurant: {name, logoPath, address, phone, bin, footer}, tableLabel, staffName, openedAt, paid: {billNo, paidAt, payments:[{method, amount, trxId, received, change}]} | null, figures: {...same as preview figures and terms...}, lines: [{qty, nameEn, nameBn, options:[{nameEn, nameBn}], lineTotal}] }`.
  - Errors (`raise exception '<code>'`): `tab_not_found` (P0002), `tab_not_open`, `tab_has_active_orders`, `tab_nothing_to_pay`, `already_paid` (detail = bill number), `payments_dont_match` (detail = total poisha), `payment_method_off`, `invalid_payment`, `trx_used` (detail = bill number), `discount_too_large`, `invalid_discount`, `invalid_payment_method`, `last_payment_method`.

- [ ] **Step 1: Write the pgTAP test**

`supabase/tests/bill.test.sql` must start with `begin;`, end with `rollback;`, and follow the fixture and acting-user patterns of `supabase/tests/menu_import_apply.test.sql` (copy how it inserts `auth.users`, `restaurants`, `staff`, tables, sessions and orders, and how it sets `request.jwt.claims`). Cover, with one assertion each (plan count accordingly):

1. Restaurant defaults: VAT off, service off, rates 0; `authenticated` has SELECT and UPDATE on each new restaurants column (`has_column_privilege`).
2. `payment_methods_of` for a restaurant with no rows returns 7 methods in the Global Constraints order, only cash enabled.
3. `save_payment_method`: a manager turns on bKash with number `01712345678`, type `merchant`; a waiter is refused (42501); turning off cash when it is the only method on is refused (`last_payment_method`); a `qr_path` outside `<restaurant>/payments/` is refused (`invalid_payment_method`).
4. The formula, same numbers as Task 1 (set the restaurant's terms and the session's orders/discount for each, call `get_bill_preview`, compare `subtotal,discount,service,vat,total`): examples B (100000, 10 % disc, 10 % service, 5 % on top → 10000, 9000, 4950, 103950), C (115000, 15 % included → vat 15000, total 115000), D (333, 7.5 % on top → vat 25, total 358), F (45000, ৳ 50 disc, 10 % service, 7.5 % included → 5000, 4000, 3070, 44000).
5. `set_bill_discount`: waiter refused; manager sets 10 %; amount larger than subtotal refused (`discount_too_large`); reason shorter than 3 refused (`invalid_discount`); `p_kind` null clears.
6. `pay_bill`: refused while an order is `ready` (`tab_has_active_orders`); payments short of the total refused (`payments_dont_match`); a method that is off refused (`payment_method_off`); a transaction ID on `cash` refused (`invalid_payment`); split ৳ 500 cash (received ৳ 600 → change ৳ 100) + rest by bKash with `TRX123` succeeds → bill number 1, session closed and `paid`, help calls cancelled; calling again with the **same** request id returns the same bill; a different request id raises `already_paid` with detail `1`; a second tab paid with bKash `trx123` (any case) raises `trx_used`; the next bill gets number 2; bills from another restaurant start at 1.
7. The stored bill keeps the rates and amounts used: changing the restaurant's VAT afterwards does not change the bill row.
8. `get_bill_by_qr` returns the open tab's figures for the table's QR code, null for a table with no open tab; `anon` can execute it.
9. Storage: `can_upload_menu_image('<rid>/payments/<uuid>.png')` is true for that restaurant's manager; `admin_orphan_objects` does not list a payments QR image referenced by `restaurant_payment_methods.qr_path` (insert a fake `storage.objects` row older than a day, as `supabase/tests/` storage tests do; if no such test exists, assert on the function body instead with a comment why).

- [ ] **Step 2: Run it to see it fail**

Run: `npm run test:db 2>&1 | grep -A3 "bill.test"`
Expected: FAIL (`payment_methods_of` / columns do not exist).

- [ ] **Step 3: Write the migration**

`supabase/migrations/20261203000100_bill.sql`. Write each part below; follow the existing RPC style (`security definer set search_path = ''`, `revoke execute ... from public, anon` then `grant execute ... to authenticated`, error codes as listed).

```sql
-- Launch part 2: the bill. VAT and service charge per restaurant, manager discounts on a tab, payment methods,
-- bills with running numbers and split payments. The formula mirrors src/lib/bill/compute.ts exactly (integer
-- poisha, basis points, half-up rounding); supabase/tests/bill.test.sql checks the same hand-worked examples.

-- 1. Bill settings on the restaurant ------------------------------------------------------------------------
alter table public.restaurants
  add column vat_enabled boolean not null default false,
  add column vat_rate_bp int not null default 0 check (vat_rate_bp between 0 and 3000),
  add column vat_inclusive boolean not null default false,
  add column service_enabled boolean not null default false,
  add column service_rate_bp int not null default 0 check (service_rate_bp between 0 and 3000),
  add column bill_address text not null default '' check (char_length(bill_address) <= 160),
  add column bill_phone text not null default '' check (char_length(bill_phone) <= 40),
  add column bill_bin text not null default '' check (char_length(bill_bin) <= 40),
  add column bill_footer text not null default '' check (char_length(bill_footer) <= 120),
  add constraint restaurants_vat_rate_when_on check (not vat_enabled or vat_rate_bp > 0),
  add constraint restaurants_service_rate_when_on check (not service_enabled or service_rate_bp > 0);
-- Restaurant SELECT/UPDATE for staff is column-level (20261130000110, 20261126000100).
grant select (vat_enabled, vat_rate_bp, vat_inclusive, service_enabled, service_rate_bp,
  bill_address, bill_phone, bill_bin, bill_footer) on public.restaurants to authenticated;
grant update (vat_enabled, vat_rate_bp, vat_inclusive, service_enabled, service_rate_bp,
  bill_address, bill_phone, bill_bin, bill_footer) on public.restaurants to authenticated;

-- 2. Payment methods -----------------------------------------------------------------------------------------
create type public.payment_method as enum ('cash', 'card', 'bkash', 'nagad', 'rocket', 'upay', 'bangla_qr');

create table public.restaurant_payment_methods (
  restaurant_id uuid not null references public.restaurants(id) on delete cascade,
  method public.payment_method not null,
  enabled boolean not null default false,
  account_number text not null default '' check (account_number ~ '^[0-9+ -]{0,20}$'),
  account_type text check (account_type in ('personal', 'merchant', 'agent')),
  qr_path text check (char_length(qr_path) <= 200),
  primary key (restaurant_id, method)
);
alter table public.restaurant_payment_methods enable row level security;
create policy "staff read payment methods" on public.restaurant_payment_methods
  for select to authenticated using (public.is_staff_of(restaurant_id));
revoke insert, update, delete on public.restaurant_payment_methods from anon, authenticated;
grant select on public.restaurant_payment_methods to authenticated;
```

Then write, in the same file:

- `public.payment_methods_of(p_restaurant_id uuid) returns jsonb` (`stable`, revoked from `public, anon, authenticated`; called only by other definer functions): one object per enum value in enum order, `coalesce`-ing the row (cash defaults to `enabled = true` when it has no row; others `false`).
- `public.save_payment_method(...)`: validate `p_method` against the enum (`invalid_payment_method`), `p_account_type` in the three values or null, `p_qr_path` null or matching `'^' || p_restaurant_id || '/payments/[0-9a-f-]{36}\.(jpg|png|webp)$'` (`invalid_payment_method`); `perform public.acting_staff_id(p_restaurant_id, array['manager']::public.staff_role[])`; upsert the row; then if no method is enabled (counting cash's default) raise `last_payment_method` (the whole statement rolls back).
- Session discount columns:

```sql
alter table public.table_sessions
  add column discount_kind text check (discount_kind in ('percent', 'amount')),
  add column discount_value bigint check (discount_value > 0),
  add column discount_reason text check (char_length(discount_reason) between 3 and 140),
  add column discount_by uuid references public.staff(id) on delete set null,
  add constraint table_sessions_discount_complete check (
    (discount_kind is null) = (discount_value is null) and (discount_kind is null) = (discount_reason is null)
  ),
  add constraint table_sessions_discount_percent check (discount_kind <> 'percent' or discount_value <= 10000);
```

  (`table_sessions` has a table-wide SELECT grant for `authenticated`, so staff can read these columns; staff have no UPDATE on it: writes go through `set_bill_discount`.)

- `public.round_div(n bigint, d bigint) returns bigint language sql immutable` = `(2 * n + d) / (2 * d)` (integer division floors for non-negative values), revoked from `public, anon, authenticated`.
- `public.bill_figures(p_session_id uuid) returns jsonb` (`stable`, revoked from `public, anon, authenticated`): reads the session's restaurant terms (`vat_enabled`/`vat_rate_bp`/`vat_inclusive`, `service_enabled`/`service_rate_bp`; a disabled one counts as 0 bp) and discount, sums non-rejected orders, and applies the Global Constraints formula with `round_div`. Returns `{subtotal, discount, service, vat, total, vatBp, vatInclusive, serviceBp, discountKind, discountValue, discountReason}`.
- Bills and payments:

```sql
create table public.bill_counters (
  restaurant_id uuid primary key references public.restaurants(id) on delete cascade,
  last_no bigint not null default 0 check (last_no >= 0)
);
alter table public.bill_counters enable row level security;
revoke all on public.bill_counters from public, anon, authenticated, service_role;

create table public.bills (
  id uuid primary key default gen_random_uuid(),
  restaurant_id uuid not null references public.restaurants(id) on delete cascade,
  session_id uuid not null unique,
  request_id uuid not null unique,
  bill_no bigint not null check (bill_no > 0),
  subtotal bigint not null check (subtotal >= 0),
  discount_kind text check (discount_kind in ('percent', 'amount')),
  discount_value bigint,
  discount_amount bigint not null default 0 check (discount_amount >= 0),
  discount_reason text,
  discount_by uuid references public.staff(id) on delete set null,
  service_rate_bp int not null default 0,
  service_amount bigint not null default 0 check (service_amount >= 0),
  vat_rate_bp int not null default 0,
  vat_inclusive boolean not null default false,
  vat_amount bigint not null default 0 check (vat_amount >= 0),
  total bigint not null check (total >= 0),
  paid_at timestamptz not null default now(),
  closed_by uuid references public.staff(id) on delete set null,
  unique (id, restaurant_id),
  unique (restaurant_id, bill_no),
  foreign key (session_id, restaurant_id) references public.table_sessions (id, restaurant_id) on delete cascade
);
create index bills_restaurant_paid_idx on public.bills (restaurant_id, paid_at);

create table public.bill_payments (
  id uuid primary key default gen_random_uuid(),
  bill_id uuid not null,
  restaurant_id uuid not null,
  method public.payment_method not null,
  amount bigint not null check (amount > 0),
  trx_id text check (trx_id ~ '^[A-Za-z0-9-]{4,40}$'),
  received bigint check (received > 0),
  change bigint check (change >= 0),
  recorded_by uuid references public.staff(id) on delete set null,
  created_at timestamptz not null default now(),
  foreign key (bill_id, restaurant_id) references public.bills (id, restaurant_id) on delete cascade,
  constraint bill_payments_cash_fields check ((method = 'cash') or (received is null and change is null)),
  constraint bill_payments_trx_methods check (trx_id is null or method in ('bkash', 'nagad', 'rocket', 'upay', 'bangla_qr'))
);
create unique index bill_payments_trx_unique on public.bill_payments (restaurant_id, method, upper(trx_id))
  where trx_id is not null;

alter table public.bills enable row level security;
alter table public.bill_payments enable row level security;
create policy "staff read bills" on public.bills for select to authenticated using (public.is_staff_of(restaurant_id));
create policy "staff read bill payments" on public.bill_payments
  for select to authenticated using (public.is_staff_of(restaurant_id));
revoke insert, update, delete on public.bills, public.bill_payments from anon, authenticated;
grant select on public.bills, public.bill_payments to authenticated;
```

- `public.get_bill_preview(p_session_id)`: find the session (`tab_not_found`), `acting_staff_id(..., ['waiter','manager'])`, return `bill_figures` merged with `terms`, `discountTerms`, `payable` and `methods` (shape in Interfaces).
- `public.set_bill_discount(p_session_id, p_kind, p_value, p_reason)`: lock the session `for update`; managers only; session open (`tab_not_open`); `p_kind` null → clear the four columns; else validate kind/value/reason (`invalid_discount`: percent 1–10000 bp, amount > 0, reason trimmed 3–140), and for `amount` refuse a value above the current subtotal (`discount_too_large`); set the columns and `discount_by` = acting staff; return `get_bill_preview(p_session_id)`.
- `public.pay_bill(p_session_id, p_request_id, p_payments)`:
  1. If a bill with `request_id = p_request_id` exists for a session of the caller's restaurant, return it (`{billId, billNo, total}`) — repeated taps.
  2. Lock the session `for update`; `tab_not_found`; `acting_staff_id(..., ['waiter','manager'])`.
  3. If the session is closed and has a bill → `already_paid` with `detail = bill_no::text`; closed without bill → `tab_not_open`.
  4. Active orders (`pending_confirm`, `placed`, `accepted`, `ready`) → `tab_has_active_orders`; no non-rejected order → `tab_nothing_to_pay`.
  5. `bill_figures`. Validate `p_payments`: a JSON array of 1–10 objects; each `method` in the enum and enabled in `payment_methods_of` (`payment_method_off`), `amount` integer > 0, `trxId` only for the trx methods and matching the check pattern, `received` only for cash and ≥ `amount` (`invalid_payment`); Σ amount = total (`payments_dont_match`, `detail = total::text`). When the total is 0 (a 100 % discount) the array must be empty; otherwise it holds 1–10 payments.
  6. `insert into bill_counters ... on conflict (restaurant_id) do update set last_no = bill_counters.last_no + 1 returning last_no` → bill number.
  7. Insert the bill (copying figures, rates, discount terms and `discount_by`), then the payments (`change = received - amount` for cash with `received`); catch `unique_violation` on `bill_payments_trx_unique` and raise `trx_used` with the earlier bill's number as detail.
  8. Close the session (`status = 'closed', paid = true, closed_at = now(), closed_by = staff`) and cancel its open/claimed help calls (same statements as `close_session` in `20261129000110_help_call_rpcs.sql`).
  9. Return `{billId, billNo, total}`.
- `public.get_bill_by_qr(p_code)`: like the table lookup in `get_tab_by_qr` (see `20261129000110_help_call_rpcs.sql`): active table of an active restaurant, its open session → `bill_figures` without the discount reason; null otherwise. `grant execute ... to anon, authenticated`.
- `public.get_bill_for_print(p_session_id)`: staff of the restaurant (any role) via `acting_staff_id(..., ['waiter','manager','kitchen'])`; the shape in Interfaces; lines from `order_items` of non-rejected orders in order/sort order with `options_snapshot` names.
- Storage: replace `public.can_upload_menu_image` with the same body as `20261130000160_storage_hygiene.sql` but the folder group `(items|logo|payments)`; replace `public.admin_orphan_objects` with the same body as there plus `and not exists (select 1 from public.restaurant_payment_methods m where m.qr_path = o.name)`. (`create or replace` keeps grants.)

Before writing each `create or replace`, open the latest definition being replaced and copy it exactly apart from the stated change.

- [ ] **Step 4: Apply, regenerate types, run the database tests**

```bash
npm run db:push
npm run db:types
npx prettier --write src/lib/supabase/database.types.ts
npm run test:db 2>&1 | tail -3
npx tsc --noEmit -p .
npx vitest run
```
Expected: `RESULT: PASS` (bill.test all ok), no `tsc` output, unit 1408 + Task 1's tests passing.

- [ ] **Step 5: Commit**

```bash
git add supabase/migrations/20261203000100_bill.sql supabase/tests/bill.test.sql src/lib/supabase/database.types.ts
git commit -m "feat: bills, payments, discounts, payment methods and bill settings in the database" -m "Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>" -- supabase/migrations/20261203000100_bill.sql supabase/tests/bill.test.sql src/lib/supabase/database.types.ts
```

---

### Task 3: Settings → Bill & tax

**Files:**
- Create: `src/lib/bill/schemas.ts`, `src/app/app/settings/bill-settings-form.tsx`, `src/lib/i18n/staff/en/bill.ts`, `src/lib/i18n/staff/bn/bill.ts`, `tests/unit/bill-settings.test.ts`
- Modify: `src/app/app/settings/actions.ts` (`updateBillSettings`), `src/app/app/settings/page.tsx` (new section), `src/lib/app/cached-setup.ts` (`loadCachedRestaurantSettings` selects the new columns), `src/lib/i18n/staff/en/index.ts`, `src/lib/i18n/staff/bn/index.ts`, `src/lib/i18n/staff/messages.ts`, `tests/unit/staff-no-english.test.ts`

**Interfaces:**
- Consumes: restaurant columns (Task 2); `parseTaka` style helpers in `src/lib/money.ts`; part 1's `useT`, `FormMessage`, `staffText`.
- Produces:
  - `parsePercent(input: string): number | null` in `src/lib/bill/schemas.ts`: "5", "7.5", "7.50", "15 %" → basis points (500, 750, 750, 1500); English or Bangla digits; 0.01–30 → 1–3000; anything else null.
  - `billSettingsSchema` (zod) and `parseBillSettingsForm(form: FormData)` → `{ vatEnabled, vatRateBp, vatInclusive, serviceEnabled, serviceRateBp, address, phone, bin, footer }`; a switched-on rate must be given (`'Enter a rate like 5 or 7.5 (up to 30 %)'`).
  - `updateBillSettings(prev: FormState, form: FormData): Promise<FormState>` server action (managers): updates the nine columns, invalidates `STAFF_SETTINGS_TAG`, returns `{ message: 'Bill settings saved' }`.
  - Dictionary area `bill` (staff, English + Bangla) — this task adds the settings keys; later tasks add more.

- [ ] **Step 1: Write the failing tests** — `tests/unit/bill-settings.test.ts`: `parsePercent` cases (`'5'`→500, `'7.5'`→750, `'৭.৫'`→750, `'15 %'`→1500, `'0'`→null, `'31'`→null, `'abc'`→null, `'7.555'`→null); `parseBillSettingsForm` with VAT on and no rate → error message above; VAT off ignores the rate field (stores 0); address longer than 160 → refused (`'Keep the address under 160 characters'`); full valid form → the object above. Mock-free (pure functions).
- [ ] **Step 2: Run to see it fail** — `npx vitest run tests/unit/bill-settings.test.ts` → module not found.
- [ ] **Step 3: Implement** `parsePercent` (reuse the Bangla-digit replacement from `parseTaka`: export a small `toLatinDigits` from `src/lib/money.ts` rather than copying), the schema and parser, the action (mirror `updateSettings` in the same file: `requireStaff(['manager'])`, update, `limitMessage(error) ?? fail(...)`, `invalidateTag(STAFF_SETTINGS_TAG)`, `revalidatePath('/app', 'layout')`), and the form (client; VAT switch, rate field, mode radio "Menu prices include VAT" / "VAT added on top", service switch + rate, the four bill-detail fields with hints). Add the section to the Settings page under Ordering with heading "Bill & tax". Add every new English message (validation and "Bill settings saved") to `messages.ts` with Bangla. Add the new form file to `GUARDED`.
- [ ] **Step 4: Run** — `npx vitest run && npx tsc --noEmit -p . && npx eslint src tests`, then `caffeinate -i npx playwright test e2e/settings.spec.ts --workers=1`. Expected: all pass.
- [ ] **Step 5: Commit** the files above with message `feat: Settings → Bill & tax (VAT, service charge, bill details)`.

---

### Task 4: Settings → Payment methods

**Files:**
- Create: `src/lib/bill/payments.ts`, `src/app/app/settings/payment-methods.tsx`, `tests/unit/bill-payments.test.ts`
- Modify: `src/app/app/settings/actions.ts` (`savePaymentMethod`, `uploadPaymentQr`), `src/app/app/settings/page.tsx`, `src/lib/images.ts` (`ImageKind` gains `'payments'`), `src/lib/i18n/staff/{en,bn}/bill.ts`, `src/lib/i18n/staff/messages.ts`, `tests/unit/staff-no-english.test.ts`

**Interfaces:**
- Consumes: `save_payment_method` (Task 2); the Settings page reads `restaurant_payment_methods` rows directly (staff SELECT policy) and fills in defaults with `withDefaults()` below; `PhotoPicker` (`src/components/photo-picker.tsx`); `uploadImage` (`src/lib/storage.ts`).
- Produces:
  - `PAYMENT_METHODS = ['cash','card','bkash','nagad','rocket','upay','bangla_qr'] as const`, `type PaymentMethod`, `TRX_METHODS: readonly PaymentMethod[]` (the five phone methods), `PHONE_ACCOUNT_METHODS` (`bkash`,`nagad`,`rocket`,`upay`), `type MethodSetting = { method, enabled, accountNumber, accountType: 'personal'|'merchant'|'agent'|null, qrPath: string|null }`, `withDefaults(rows): MethodSetting[]` (7 in order; cash on when missing).
  - `remaining(total: number, amounts: number[]): number` and `changeFor(received: number, amount: number): number` (both ≥ 0).
  - `savePaymentMethod(prev, form)`: fields `method`, `enabled`, `accountNumber`, `accountType`, `qrPath`; calls the RPC; maps `last_payment_method` → `'Keep at least one payment method on'`, `invalid_payment_method` → `'Check the payment method details'`; returns `{ message: 'Payment method saved' }`.
  - `uploadPaymentQr(form)`: manager uploads one image (`photo`) to `<rid>/payments/<uuid>.<ext>` with `uploadImage(..., 'payments', image)`; returns `{ path }` or `{ error }`.
- Dictionary: method names (`bill.methods.cash` … `bangla_qr`: Cash/নগদ, Card machine/কার্ড মেশিন, bKash, Nagad, Rocket, Upay, Bangla QR/বাংলা QR), account types, labels.

- [ ] **Step 1: Write the failing tests** — `tests/unit/bill-payments.test.ts`: `withDefaults([])` gives 7 methods with only cash on; a row for bKash overrides its defaults; `remaining(103950, [50000, 30000])` = 23950 and never negative; `changeFor(60000, 50000)` = 10000, `changeFor(40000, 50000)` = 0.
- [ ] **Step 2: Run to see it fail.**
- [ ] **Step 3: Implement** `payments.ts`, the two actions (validation with zod in `schemas.ts`: account number `^[0-9+ -]{0,20}$`, account type enum or empty → null, method enum), and the Payment methods card on the Settings page: one row per method (name, On/Off switch, and for phone methods the number + type fields, for phone methods and Bangla QR a QR image `PhotoPicker` that uploads with `uploadPaymentQr` then saves the path), each row its own small form with Save. Show the QR thumbnail when saved (`publicImageUrl`). New messages → `messages.ts`; new files → `GUARDED`.
- [ ] **Step 4: Run** unit, tsc, eslint, `e2e/settings.spec.ts`. Expected: pass.
- [ ] **Step 5: Commit** with message `feat: Settings → Payment methods (cash on; card, bKash, Nagad, Rocket, Upay, Bangla QR off until added)`.

---

### Task 5: Take payment on Live tables

**Files:**
- Create: `src/app/app/live/bill-panel.tsx`, `src/app/app/bills/actions.ts`, `tests/unit/bill-actions.test.ts`
- Modify: `src/app/app/live/tab-card.tsx` (replace "Mark paid & close table" with "Take payment"), `src/app/app/orders/actions.ts` (remove `closeTab` once unused; keep `closeTabUnpaid`), `src/lib/bill/schemas.ts` (preview/pay result schemas), `src/lib/i18n/staff/{en,bn}/bill.ts`, `src/lib/i18n/staff/{en,bn}/live.ts` (remove the old button text), `src/lib/i18n/staff/messages.ts`, `tests/unit/staff-no-english.test.ts`, `e2e/live-tables.spec.ts`, `e2e/overview.spec.ts` (they use "Mark paid & close")

**Interfaces:**
- Consumes: `get_bill_preview`, `set_bill_discount`, `pay_bill` (Task 2); `computeBill` (Task 1, for the live preview while typing a discount); `remaining`, `changeFor`, `TRX_METHODS` (Task 4).
- Produces:
  - `loadBill(sessionId: string): Promise<{ ok: true; preview: BillPreview } | { ok: false; error: string }>`
  - `setDiscount(sessionId: string, prev: FormState, form: FormData): Promise<FormState & { preview?: BillPreview }>` (managers)
  - `payBill(sessionId: string, input: { requestId: string; payments: { method: PaymentMethod; amount: number; trxId?: string; received?: number }[] }): Promise<{ ok: true; billNo: number; total: number } | { ok: false; error: string }>`
  - `type BillPreview` (zod-parsed `get_bill_preview` result) in `src/lib/bill/schemas.ts`.
  - Error words: `tab_has_active_orders` → existing message; `payments_dont_match` → `'Payments must add up to ${formatTaka(total)}'` (pattern in `messages.ts`); `already_paid` → `'Already paid as bill #${n}'`; `trx_used` → `'This transaction ID was used on bill #${n}'`; `payment_method_off` → `'That payment method is turned off'`; `discount_too_large` → `'The discount is larger than the bill'`; `invalid_discount` → `'Enter a discount and a reason'`.

- [ ] **Step 1: Write the failing tests** — `tests/unit/bill-actions.test.ts` (mock `@/lib/auth/staff`, `@/lib/supabase/server` the way `tests/unit/menu-import-actions.test.ts` does): `payBill` passes `p_request_id` and the payments array through unchanged; maps each error code above to its message; refuses an empty or malformed input without calling the RPC; `setDiscount` for a waiter returns the manager-only message without calling the RPC; parses percent input ("10") to 1000 bp and taka input ("50") to 5000 poisha.
- [ ] **Step 2: Run to see it fail.**
- [ ] **Step 3: Implement** the actions and `BillPanel` (client): a slide-over opened by **Take payment** on a tab card (waiters and managers). It loads the preview, lists the tab's lines (from the tab the card already has), shows Subtotal / Discount (with reason) / Service charge / VAT (or "Includes VAT ৳x") / **Total**. Managers see **Add discount** (% or ৳ toggle, value, reason) → `setDiscount`. Payments editor: rows of method (only enabled methods) + amount (first row prefilled with the remaining amount) + transaction ID (phone methods) + "Amount received" for cash showing **Change**; **Add payment** adds a row prefilled with what is left; "Remaining ৳x" shown live. **Pay & close** is enabled only when `remaining === 0`; it sends a request id created once per panel opening (`crypto.randomUUID()`), so a double tap returns the same bill. On success the panel shows "Paid · Bill #12" with **Print bill** (Task 7 adds the link target) and **Done**. "Close without payment" stays on the card for walk-outs. The panel and the guest view refresh when a new round arrives (re-load the preview when the tab's orders change).
- [ ] **Step 3b: Messages that name the old button** — `src/lib/i18n/staff/messages.ts` (and the English messages in `src/lib/orders/errors.ts` / `src/app/app/orders/actions.ts`) mention "Mark paid & close" ("পরিশোধ হয়েছে, টেবিল বন্ধ করুন"). Reword them to name **Take payment** / **Pay & close** ("পেমেন্ট নিন" / "পরিশোধ করে বন্ধ করুন") in both languages, so messages match the new buttons.
- [ ] **Step 4: Update e2e** `live-tables.spec.ts` and `overview.spec.ts`: replace "Mark paid & close table" + confirm with Take payment → Pay & close (one cash payment for the total). Run `npx vitest run`, tsc, eslint, then `caffeinate -i npx playwright test e2e/live-tables.spec.ts e2e/overview.spec.ts e2e/checkout.spec.ts --workers=1`. Expected: pass.
- [ ] **Step 5: Commit** with message `feat: Take payment: bill breakdown, manager discounts, split payments, Pay & close`.

---

### Task 6: The bill on the guest's phone

**Files:**
- Create: `src/app/t/[qrCode]/table/bill-breakdown.tsx`, `tests/unit/bill-guest.test.ts`
- Modify: `src/app/t/[qrCode]/load.ts` (`loadTab` also loads `get_bill_by_qr`), `src/lib/orders/schemas.ts` (`tabSnapshotSchema` gains `bill`, nullable), `src/app/t/[qrCode]/table/tab-view.tsx` (replace "Total so far: ৳x" with the breakdown), `src/lib/i18n.ts` (customer dictionary keys in both languages)

**Interfaces:**
- Consumes: `get_bill_by_qr` (Task 2).
- Produces: `TabSnapshot.bill: { subtotal; discount; service; vat; total; vatBp; vatInclusive; serviceBp } | null`.

- [ ] **Step 1: Write the failing tests** — `tests/unit/bill-guest.test.ts`: `parseTabSnapshot` accepts a snapshot with `bill: null` and with a full bill; rejects a bill with a non-integer amount. Render `BillBreakdown` with `renderToString` for: nothing switched on (one line "Total so far: ৳ 370", exactly as today — the existing e2e checks this text), and VAT on top + service + discount (lines Subtotal, Discount, Service charge 10 %, VAT 5 %, Total), and VAT included ("Includes VAT ৳x"), in English and Bangla.
- [ ] **Step 2: Run to see it fail.**
- [ ] **Step 3: Implement**: the customer dictionary keys (`subtotal`, `discount`, `serviceCharge(rate)`, `vat(rate)`, `includesVat(amount)`, `total`), rates shown as "10 %", "7.5 %" (bp → text helper in `src/lib/bill/compute.ts`: `formatRate(bp)`); the breakdown component (guest side: must not import staff dictionaries or `staff-text`); `loadTab` loads both RPCs in parallel. When nothing is switched on and there is no discount, keep the single line "Total so far: ৳ x".
- [ ] **Step 4: Run** unit, tsc, eslint, `caffeinate -i npx playwright test e2e/checkout.spec.ts e2e/customer-menu.spec.ts --workers=1`. Expected: pass.
- [ ] **Step 5: Commit** with message `feat: guests see the bill breakdown (discount, service charge, VAT) on My table`.

---

### Task 7: Receipt model and browser printing

**Files:**
- Create: `src/lib/print/receipt.ts`, `src/app/app/bills/[sessionId]/print/page.tsx`, `src/app/app/bills/[sessionId]/print/receipt-view.tsx`, `src/app/app/bills/[sessionId]/print/loading.tsx`, `tests/unit/receipt.test.ts`
- Modify: `src/app/app/live/bill-panel.tsx` (Print bill → the print page), `src/app/app/live/tab-card.tsx` (Print bill before payment), `src/lib/i18n/staff/{en,bn}/bill.ts`, `tests/unit/staff-no-english.test.ts`

**Interfaces:**
- Consumes: `get_bill_for_print` (Task 2), `staffText`, `formatTaka`, `localized`, `staffDateFormat`.
- Produces:
  - `type ReceiptLine = { kind: 'text'; text: string; align?: 'left' | 'center' | 'right'; bold?: boolean; size?: 'normal' | 'large' } | { kind: 'row'; left: string; right: string; bold?: boolean } | { kind: 'divider' } | { kind: 'gap' }`
  - `type ReceiptDoc = { lines: ReceiptLine[]; logoUrl?: string | null }`
  - `billReceipt(data: BillForPrint, lang: Lang): ReceiptDoc` (pure; `BillForPrint` = zod-parsed `get_bill_for_print`, schema in `src/lib/bill/schemas.ts`).
  - `PAPER = { 58: { dots: 384, chars: 32 }, 80: { dots: 576, chars: 48 } } as const`
  - Route `/app/bills/[sessionId]/print?w=58|80` (default 80), any staff role.

- [ ] **Step 1: Write the failing tests** — `tests/unit/receipt.test.ts`: for a paid sample (`BillForPrint` fixture: restaurant with address/phone/BIN/footer, table T4, 2 lines with sizes, 10 % discount with reason, service, VAT on top, split cash + bKash with change) `billReceipt(sample, 'en')` contains, in order: name (large, centred), address, phone, "BIN: …", divider, "Table T4", "Bill #12", date/time, staff name, divider, each line as row `"2 × Kacchi Biryani"` / `"৳ 700"` followed by its options, divider, rows Subtotal / Discount (10 %) / Service charge (10 %) / VAT (5 %) / **Total**, divider, payment rows ("Cash ৳ 500 · Received ৳ 600 · Change ৳ 100", "bKash ৳ 539.50 · TrxID TRX123"), footer. For an unpaid sample the second line under the header is "NOT PAID" (bold, centred) and there is no bill number. Bangla (`'bn'`) uses Bangla labels and dish names, English digits.
- [ ] **Step 2: Run to see it fail.**
- [ ] **Step 3: Implement** `receipt.ts`; the print page (server: `requireStaff()`, call the RPC, `billReceipt`, render `ReceiptView`); `ReceiptView` renders the lines in a monospace-free receipt layout at the chosen width with `@page { size: <58|80>mm auto; margin: 0 }`, a width switch (58 / 80 mm) hidden when printing, and a **Print** button calling `window.print()`; it opens with `?autoprint=1` to print once on load. Wire **Print bill** in the bill panel (after payment) and on the tab card (before payment, shows NOT PAID).
- [ ] **Step 4: Run** unit, tsc, eslint, and add to `e2e/live-tables.spec.ts` (or the new `e2e/bill.spec.ts` in Task 9) a check that the print page shows "Bill #" and the total; run it.
- [ ] **Step 5: Commit** with message `feat: printable bills for receipt printers (58 / 80 mm, browser print)`.

---

### Task 8: One-tap Bluetooth printing on Android

**Files:**
- Create: `src/lib/print/raster.ts`, `src/lib/print/escpos.ts`, `src/lib/print/bluetooth.ts`, `src/lib/print/printer-settings.ts`, `src/lib/print/draw.ts`, `src/app/app/printer/page.tsx`, `src/app/app/printer/printer-setup.tsx`, `src/app/app/printer/loading.tsx`, `tests/unit/escpos.test.ts`, `tests/unit/printer-settings.test.ts`
- Modify: `package.json` (devDependency `@types/web-bluetooth`), `tsconfig.json` (types if needed), `src/app/app/bills/[sessionId]/print/receipt-view.tsx` (Bluetooth button), `src/app/app/live/bill-panel.tsx` (Print via Bluetooth when a printer is set), `src/lib/i18n/staff/{en,bn}/bill.ts`, `src/lib/i18n/staff/{en,bn}/nav.ts` (if a nav link is added), `tests/unit/staff-no-english.test.ts`

**Interfaces:**
- Consumes: `ReceiptDoc`, `PAPER` (Task 7).
- Produces:
  - `toMonochrome(rgba: Uint8ClampedArray, width: number, height: number, threshold = 160): Uint8Array` — 1 bit per pixel, rows padded to whole bytes, MSB = leftmost, 1 = black.
  - `escposRaster(bits: Uint8Array, widthDots: number, height: number, stripe = 24): Uint8Array` — `ESC @` (init), then for each stripe `GS v 0 m xL xH yL yH d1…dk` (`0x1d 0x76 0x30 0x00`, x = bytes per row, y = stripe rows, little-endian), then feed 3 lines (`ESC d 3`) and partial cut (`GS V 1`).
  - `drawReceipt(doc: ReceiptDoc, widthDots: number): HTMLCanvasElement` (browser; system sans-serif, which includes Bangla on Android; sizes for normal/large; rows with left/right alignment and wrapping).
  - `type PrinterSettings = { deviceId: string | null; deviceName: string | null; paper: 58 | 80 }`, `loadPrinterSettings(): PrinterSettings`, `savePrinterSettings(s)` (localStorage key `servdeck:printer`, try/catch, defaults `{ null, null, 80 }`).
  - `bluetoothSupported(): boolean`, `pairPrinter(): Promise<{ id: string; name: string }>` (requestDevice with `acceptAllDevices: true` and optional services `0x18f0`, `'e7810a71-73ae-499d-8c15-faa9aef0c3f2'`, `0xff00`, `0xffe0`), `printBytes(bytes: Uint8Array, deviceId: string | null): Promise<void>` (reconnect via `navigator.bluetooth.getDevices()` when available, else `requestDevice` from the tap; find the first characteristic with `write` or `writeWithoutResponse`; write in 180-byte chunks; disconnect).
  - Route `/app/printer` ("Printer on this device"), any staff role.

- [ ] **Step 1: Write the failing tests** — `tests/unit/escpos.test.ts`: `toMonochrome` on a 10×2 image (first row black, second white) → 2 bytes per row, bits `11111111 11000000` then zeros; `escposRaster` for 16-dot width × 30 rows with stripe 24 → starts `1b 40`, contains two `1d 76 30 00` headers with `xL=2, xH=0` and `yL=24` then `yL=6`, ends with `1b 64 03 1d 56 01`, and the image bytes in between total 2 × 30 = 60. `tests/unit/printer-settings.test.ts`: defaults when storage is empty or throws; round-trip save/load; an invalid stored value falls back to defaults.
- [ ] **Step 2: Run to see them fail.**
- [ ] **Step 3: Implement** the modules; `npm install -D @types/web-bluetooth` (pin the exact installed version in `package.json`). The Printer page: **Pair printer** (shows the chosen name), paper 58 / 80 mm, **Test print** (a short receipt in the staff language), **Forget printer**; a clear note when Web Bluetooth is not supported ("Bluetooth printing works in Chrome on Android. Use browser print on this device."). On the print page and the bill panel, **Print via Bluetooth** appears only when supported and a printer is saved; on any failure it shows "Couldn't reach the printer" with **Print in the browser** instead. Link "Printer on this device" from the print page and the account area. New texts → dictionary; new messages → `messages.ts`; new files → `GUARDED`.
- [ ] **Step 4: Run** unit, tsc, eslint, `npm run build` (Web Bluetooth types must not leak into server code: `bluetooth.ts` and `draw.ts` are only imported by client components).
- [ ] **Step 5: Commit** with message `feat: one-tap Bluetooth receipt printing on Android (ESC/POS raster)`.

---

### Task 9: End to end, README and full verification

**Files:**
- Create: `e2e/bill.spec.ts`
- Modify: `README.md`, `e2e/helpers.ts` (a `takePayment(manager, tableLabel, payments)` helper if useful)

- [ ] **Step 1: Write `e2e/bill.spec.ts`** (serial, one restaurant, reuse `setUpOrderingRestaurant` from `e2e/helpers.ts`):
  1. The manager turns on VAT 5 % on top and service charge 10 % in Settings → Bill & tax, and turns on bKash with a number in Payment methods.
  2. A guest orders two dishes; the kitchen accepts, readies; the waiter marks them served (follow `e2e/kitchen.spec.ts` / `live-tables.spec.ts` flows).
  3. The guest's My table shows Subtotal, Service charge 10 %, VAT 5 % and the Total matching `computeBill` for those prices.
  4. The manager opens Take payment, adds a 10 % discount with a reason, records ৳ 500 cash (received ৳ 600 → change ৳ 100 shown) and the rest by bKash with transaction ID `E2E<random>`, and taps Pay & close → "Bill #1".
  5. The print page shows "Bill #1", the total and the payments.
  6. A second tab paid with the same transaction ID is refused with "This transaction ID was used on bill #1".
  7. A waiter's Take payment has no Add discount.
  Restore nothing (the restaurant is new per run).
- [ ] **Step 2: Run it alone** — `caffeinate -i npx playwright test e2e/bill.spec.ts --workers=1` → pass.
- [ ] **Step 3: README** — a "## The bill" section: Settings → Bill & tax (VAT included/on top, service charge, bill details), Payment methods (cash on; others off until added; QR images), Take payment (discounts by managers, split payments, transaction IDs, change, bill numbers), the guest breakdown, printing (browser 58/80 mm; Bluetooth on Chrome for Android via Printer on this device, test with your printer), and the formula in one line.
- [ ] **Step 4: Full verification** — `npx vitest run`, `npx tsc --noEmit -p .`, `npx eslint`, `npm run test:db 2>&1 | tail -2`, `npm run build 2>&1 | tail -8`, `caffeinate -i npx playwright test --workers=1`. Expected: all pass (re-run a realtime flake alone).
- [ ] **Step 5: Commit** `e2e/bill.spec.ts README.md` (and `e2e/helpers.ts` if changed) with message `test: the bill end to end; docs: the bill`.
