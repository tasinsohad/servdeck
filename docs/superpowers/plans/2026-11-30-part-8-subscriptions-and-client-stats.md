# Subscriptions and Client Stats Implementation Plan (part 8, built after part 3)

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** The owner sells Servdeck by hand: plan presets with prices and limits, trials that start at sign-up, plans assigned for a period, extensions, end-now, recorded and corrected payments, expiry banners for staff and an order pause the database enforces, plus each restaurant's sales and use of the app in the admin panel.

**Architecture:** Two new tables (`subscription_periods`, `subscription_payments`) and a `plan_presets` table, written only through owner-only, audited, service-role `admin_*` RPCs. A trigger keeps a copy of the latest period's end date and kind on `restaurants` (`subscription_ends_on`, `subscription_kind`), so the state is a pure function of that date and today (Asia/Dhaka) — the same function in SQL (`public.subscription_phase`) and TypeScript (`subscriptionPhase`), no scheduled job. The pause is a `before insert` trigger on `orders` (and on takeaway tabs), so `place_order` and every part 3 order RPC are covered whatever their names. Sales figures are generic SQL functions (`sales_summary`, `sales_daily`, `sales_monthly`) that part 6 will reuse; the admin screens reach them through service-role wrappers.

**Tech Stack:** Next.js 16 App Router (server components, server actions), React 19, TypeScript, Tailwind v4, Supabase Postgres (RLS, `security definer` RPCs, `btree_gist` exclusion constraint), zod, Vitest, pgTAP, Playwright.

**Spec:** `docs/superpowers/specs/2026-11-30-subscriptions-and-client-stats-design.md`. Decisions made while planning (Task 1 writes them into the spec under "Planning decisions"):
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

## Global Constraints

- Money is integer **poisha** (`bigint` in SQL, `number` in TS); display with `formatTaka` (`src/lib/money.ts`), parse typed taka with `parseTaka(input, MAX_SUBSCRIPTION_PRICE)`. Monthly prices 1–100,000,000 poisha (৳ 1,000,000).
- Days are **Asia/Dhaka calendar days**: `'YYYY-MM-DD'` strings in TS, `date` in SQL, today = `public.dhaka_today()` / `dhakaToday()`. Dhaka is UTC+6 all year. A period runs to the end of `ends_on`.
- Phase rules (identical in SQL and TS): ending soon when `ends_on − today ≤ 7`; grace for 3 days after `ends_on`; paused from `ends_on + 4`; no period = `none` (takes orders).
- Trial length default **14 days** (1–90, Admin → Settings → Plans). Existing restaurants get a **30-day complimentary** period starting on the release day.
- Plans: `restaurant_plan` gains `trial`, `starter`, `standard`; `free` stays for old rows only and is never offered. Periods never overlap (exclusion constraint + `period_overlap`).
- Admin panel: English only. Admins reach data only through `security definer` `admin_*` RPCs that only `service_role` may execute, from server-only modules after `requireAdmin()` / `adminFor(action)`. Subscription and plan writes are **owner-admin only** (`admin_actor(p_admin_id, true)` in SQL, `adminFor('manage_subscription' | 'set_plans')` in TS); support admins see everything read-only. Every write calls `public.write_admin_audit(...)` with before and after in the same transaction.
- New tables: RLS on, `revoke all ... from public, anon, authenticated, service_role` (no direct reads or writes by anyone; the admin RPCs are the only way in). Managers read their own restaurant's subscription only through `public.get_my_subscription(p_restaurant_id)` (`acting_staff_id(..., ['manager'])`).
- `restaurants` SELECT for `authenticated` is column-level (20261130000110): `subscription_ends_on`, `subscription_kind` and `qr_branding_removable` get `grant select (...) to authenticated`; staff get no UPDATE on them.
- An admin suspension or closure still wins: those restaurants are refused before any subscription check.
- Staff texts in English and Bangla: new dictionary area `subscription` in `src/lib/i18n/staff/{en,bn}/subscription.ts` (Bangla typed against English, polite আপনি, English digits); every new `.tsx` under `src/app/app` goes in `GUARDED` (`tests/unit/staff-no-english.test.ts`); server components use `staffText(staff.lang)`. Guest pages must not import staff dictionaries.
- Bangla terms: Subscription সাবস্ক্রিপশন · Trial ট্রায়াল · Plan প্ল্যান · Ends on শেষ হবে · Paid পরিশোধিত · Complimentary বিনামূল্যে · Payments পেমেন্ট · Renew নবায়ন · Cash নগদ.
- SQL style: `security definer set search_path = ''`, fully qualified names, errors `raise exception '<code>' using errcode = ...` (P0001 business rules, 22023 bad input, P0002 not found, 42501 permission). Never edit an applied migration (anything up to part 3's `20261204…`); this part's migrations are `20261205000100` onward. Before any `create or replace` of an existing function, open its latest definition (`grep -n "function public.<name>" supabase/migrations/*.sql`) and copy it exactly apart from the stated change.
- Next.js 16: page props `params` and `searchParams` are Promises (as in the existing admin pages); read `node_modules/next/dist/docs/` before using any Next API not already used in `src/app/admin`.
- Code style: single quotes, no semicolons (some older admin files use double quotes; keep each file's own style when editing it); Prettier only on `src/lib/supabase/database.types.ts`.
- Commits path-limited: `git add <paths> && git commit -m "<msg>" -m "Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>" -- <paths>`. Never `git add -A`, `git stash`, `git reset`, `git restore`.
- Only Task 2 runs `npm run db:push` then `npm run db:types` (then Prettier on `database.types.ts`).
- e2e: always `--workers=1`; a dev server already runs on :3000 with `SERVDECK_FAKE_AI=1` (never kill it); realtime specs flake (re-run a failing one alone before calling it real); never run `menu-import` and `admin-ai-settings` specs together; no test calls a real AI or payment provider; never touch the real owner admin account tasin@corevibeai.com (specs seed their own admins with `seedPlatformAdmin`).
- Baselines that must keep passing: unit 1602 plus whatever part 3 added (vitest), pgTAP all PASS, `npx tsc --noEmit -p .` and `npx eslint src tests e2e` clean, e2e green.
- Part 9 fills the "Use of the app" extension point; part 10 only reads `restaurants.qr_branding_removable`; part 6 reuses `sales_summary`, `sales_daily`, `sales_monthly`. This part builds none of their features.

## File Structure

| File | Responsibility |
|---|---|
| `src/lib/subscription/state.ts` | Dhaka days, `subscriptionPhase`, `pausesOn`, `periodEnd`, `addMonths` (pure; mirrors SQL) |
| `src/lib/subscription/plans.ts` | Plan, kind and payment-method lists, `assignDefaults` |
| `src/lib/subscription/schemas.ts` | zod for `get_my_subscription` (staff side) |
| `supabase/migrations/20261205000100_plan_enum.sql` | `restaurant_plan` gains `trial`, `starter`, `standard` (own file: new enum values can't be used in the same transaction) |
| `supabase/migrations/20261205000110_subscriptions.sql` | presets, periods, payments, restaurant columns + grants, sync trigger, phase functions, pause triggers, sign-up trial, release backfill, settings without defaults |
| `supabase/migrations/20261205000120_subscription_rpcs.sql` | admin write/read RPCs, manager RPC, guest menu wrapper, limits RPC plan check |
| `supabase/migrations/20261205000130_sales_stats.sql` | `sales_summary`, `sales_daily`, `sales_monthly`, `app_use_summary`, `admin_restaurant_stats`, `admin_compare_restaurants` |
| `supabase/migrations/20261205000140_admin_lists_and_overview.sql` | `admin_list_restaurants` (state columns, filters, sort), `admin_overview` and `admin_restaurant_detail` wrappers |
| `supabase/tests/subscriptions.test.sql`, `supabase/tests/sales_stats.test.sql` | pgTAP |
| `src/lib/admin/subscription-schemas.ts`, `subscription-format.ts`, `subscription-forms.ts`, `stats-range.ts`, `app-use.ts`, `compare.ts` | Admin parsing, labels, forms, stats period, Part 9 extension point, compare sorting |
| `src/app/admin/(panel)/settings/plans/page.tsx`, `actions.ts` | Admin → Settings → Plans |
| `src/app/admin/(panel)/restaurants/[id]/restaurant-tabs.tsx` | Overview · Subscription · Stats tabs |
| `src/app/admin/(panel)/restaurants/[id]/subscription/page.tsx`, `actions.ts`, `assign-plan-form.tsx` | Subscription screen |
| `src/app/admin/(panel)/restaurants/[id]/stats/page.tsx`, `daily-chart.tsx`, `app-use-section.tsx` | Client stats |
| `src/app/admin/(panel)/restaurants/compare/page.tsx` | All restaurants → Compare |
| `src/app/app/subscription-banner.tsx`, `src/app/app/settings/subscription/page.tsx` | Staff banners, Settings → Subscription |
| `src/lib/i18n/staff/{en,bn}/subscription.ts` | Staff texts |
| `e2e/subscriptions.spec.ts` | End to end |

---

### Task 1: Subscription dates and plan lists

**Files:**
- Create: `src/lib/subscription/state.ts`, `src/lib/subscription/plans.ts`, `tests/unit/subscription-state.test.ts`, `tests/unit/subscription-plans.test.ts`
- Modify: `docs/superpowers/specs/2026-11-30-subscriptions-and-client-stats-design.md` (append "## 10. Planning decisions" with the twelve decisions above, verbatim)

**Interfaces:**
- Produces (`src/lib/subscription/state.ts`):
  - `SUBSCRIPTION_PHASES = ['active', 'ending_soon', 'grace', 'paused', 'none'] as const`, `type SubscriptionPhase`
  - `ENDING_SOON_DAYS = 7`, `GRACE_DAYS = 3`
  - `isIsoDay(value: string): boolean`, `dhakaToday(now?: Date): string`, `addDays(day: string, days: number): string`, `daysBetween(from: string, to: string): number` (to − from), `addMonths(day: string, months: number): string`, `periodEnd(startsOn: string, months: number): string`
  - `subscriptionPhase(endsOn: string | null, today: string): SubscriptionPhase`, `pausesOn(endsOn: string): string`, `takesOrders(phase: SubscriptionPhase): boolean`
- Produces (`src/lib/subscription/plans.ts`):
  - `SUBSCRIPTION_KINDS`, `type SubscriptionKind` (`'trial' | 'paid' | 'complimentary'`)
  - `PRESET_PLANS = ['trial', 'starter', 'standard', 'pro', 'custom'] as const`, `type PresetPlan`
  - `ASSIGNABLE_PLANS = ['starter', 'standard', 'pro', 'custom'] as const`, `type AssignablePlan`
  - `ASSIGN_KINDS = ['paid', 'complimentary'] as const`, `PLAN_LENGTHS = [1, 3, 6, 12] as const`
  - `SUBSCRIPTION_PAYMENT_METHODS = ['cash', 'bkash', 'nagad', 'rocket', 'bank_transfer', 'card', 'other'] as const`, `type SubscriptionPaymentMethod`
  - `MAX_SUBSCRIPTION_PRICE = 100_000_000`, `MAX_TRIAL_DAYS = 90`
  - `paymentAmountFor(monthlyPrice: number | null, months: number): number | null`
  - `assignDefaults(presets: { plan: PresetPlan; monthlyPrice: number | null }[], plan: AssignablePlan, months: number): { monthlyPrice: number | null; paymentAmount: number | null }`

- [ ] **Step 1: Write the failing tests**

`tests/unit/subscription-state.test.ts`:

```ts
import { describe, it, expect } from 'vitest'
import {
  addDays,
  addMonths,
  daysBetween,
  dhakaToday,
  isIsoDay,
  pausesOn,
  periodEnd,
  subscriptionPhase,
  takesOrders,
} from '@/lib/subscription/state'

describe('Dhaka days', () => {
  it('turns over at midnight in Dhaka (18:00 UTC)', () => {
    expect(dhakaToday(new Date('2026-12-11T17:59:59Z'))).toBe('2026-12-11')
    expect(dhakaToday(new Date('2026-12-11T18:00:00Z'))).toBe('2026-12-12')
  })

  it('adds days and months like Postgres', () => {
    expect(addDays('2026-12-31', 1)).toBe('2027-01-01')
    expect(addDays('2026-12-01', -1)).toBe('2026-11-30')
    expect(daysBetween('2026-12-30', '2027-01-02')).toBe(3)
    expect(addMonths('2026-01-31', 1)).toBe('2026-02-28')
    expect(addMonths('2027-11-30', 3)).toBe('2028-02-29')
    expect(addMonths('2026-12-15', 12)).toBe('2027-12-15')
  })

  it('ends a period of N months the day before the same date N months later', () => {
    expect(periodEnd('2026-12-05', 1)).toBe('2027-01-04')
    expect(periodEnd('2026-12-01', 12)).toBe('2027-11-30')
  })

  it('accepts only real calendar days', () => {
    expect(isIsoDay('2026-12-05')).toBe(true)
    expect(isIsoDay('2026-02-30')).toBe(false)
    expect(isIsoDay('5 Dec')).toBe(false)
  })
})

describe('subscriptionPhase (period ends 12 Dec 2026)', () => {
  const END = '2026-12-12'
  it.each([
    ['2026-12-04', 'active'],
    ['2026-12-05', 'ending_soon'],
    ['2026-12-12', 'ending_soon'],
    ['2026-12-13', 'grace'],
    ['2026-12-15', 'grace'],
    ['2026-12-16', 'paused'],
    ['2027-03-01', 'paused'],
  ])('on %s it is %s', (today, phase) => {
    expect(subscriptionPhase(END, today)).toBe(phase)
  })

  it('has no phase without a period', () => {
    expect(subscriptionPhase(null, '2026-12-12')).toBe('none')
  })

  it('pauses at midnight Dhaka time, not UTC', () => {
    expect(subscriptionPhase(END, dhakaToday(new Date('2026-12-15T17:59:59Z')))).toBe('grace')
    expect(subscriptionPhase(END, dhakaToday(new Date('2026-12-15T18:00:00Z')))).toBe('paused')
  })

  it('names the day ordering stops and which phases take orders', () => {
    expect(pausesOn(END)).toBe('2026-12-16')
    expect(takesOrders('grace')).toBe(true)
    expect(takesOrders('none')).toBe(true)
    expect(takesOrders('paused')).toBe(false)
  })
})
```

`tests/unit/subscription-plans.test.ts`:

```ts
import { describe, it, expect } from 'vitest'
import { ASSIGNABLE_PLANS, assignDefaults, paymentAmountFor, PRESET_PLANS } from '@/lib/subscription/plans'

const PRESETS = [
  { plan: 'trial' as const, monthlyPrice: null },
  { plan: 'starter' as const, monthlyPrice: 99900 },
  { plan: 'standard' as const, monthlyPrice: 199900 },
  { plan: 'pro' as const, monthlyPrice: 349900 },
  { plan: 'custom' as const, monthlyPrice: null },
]

describe('plans', () => {
  it('lists presets in order and never offers Trial or Free for assignment', () => {
    expect(PRESET_PLANS).toEqual(['trial', 'starter', 'standard', 'pro', 'custom'])
    expect(ASSIGNABLE_PLANS).toEqual(['starter', 'standard', 'pro', 'custom'])
  })

  it('prefills the monthly price from the preset and the payment for the whole length', () => {
    expect(assignDefaults(PRESETS, 'standard', 3)).toEqual({ monthlyPrice: 199900, paymentAmount: 599700 })
    expect(assignDefaults(PRESETS, 'custom', 1)).toEqual({ monthlyPrice: null, paymentAmount: null })
    expect(paymentAmountFor(99900, 12)).toBe(1198800)
  })
})
```

- [ ] **Step 2: Run them to see them fail**

Run: `npx vitest run tests/unit/subscription-state.test.ts tests/unit/subscription-plans.test.ts`
Expected: FAIL: cannot find module `@/lib/subscription/state`.

- [ ] **Step 3: Write the code**

`src/lib/subscription/state.ts`:

```ts
// Subscription dates. Every day is an Asia/Dhaka calendar day written 'YYYY-MM-DD' (Dhaka is UTC+6 all year).
// Mirrors public.dhaka_today() and public.subscription_phase() (supabase/migrations/20261205000110_subscriptions.sql).

export const SUBSCRIPTION_PHASES = ['active', 'ending_soon', 'grace', 'paused', 'none'] as const
export type SubscriptionPhase = (typeof SUBSCRIPTION_PHASES)[number]

/** Managers are warned from this many days before the last day (ends_on − today ≤ 7). */
export const ENDING_SOON_DAYS = 7
/** Days after ends_on that everything still works, with a red banner. */
export const GRACE_DAYS = 3

const ISO_DAY = /^\d{4}-\d{2}-\d{2}$/
const DAY_MS = 86_400_000

export function isIsoDay(value: string): boolean {
  if (!ISO_DAY.test(value)) return false
  const date = new Date(`${value}T00:00:00Z`)
  return !Number.isNaN(date.getTime()) && date.toISOString().slice(0, 10) === value
}

/** Today in Dhaka. */
export function dhakaToday(now: Date = new Date()): string {
  return new Date(now.getTime() + 6 * 3_600_000).toISOString().slice(0, 10)
}

export function addDays(day: string, days: number): string {
  return new Date(Date.parse(`${day}T00:00:00Z`) + days * DAY_MS).toISOString().slice(0, 10)
}

/** to − from, in days. */
export function daysBetween(from: string, to: string): number {
  return Math.round((Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / DAY_MS)
}

/** Calendar months later, clamped to the month's last day, as Postgres does (31 Jan + 1 month = 28 Feb). */
export function addMonths(day: string, months: number): string {
  const [y, m, d] = day.split('-').map(Number)
  const index = y * 12 + (m - 1) + months
  const year = Math.floor(index / 12)
  const month = index - year * 12
  const last = new Date(Date.UTC(year, month + 1, 0)).getUTCDate()
  return new Date(Date.UTC(year, month, Math.min(d, last))).toISOString().slice(0, 10)
}

/** The last day of a period of `months` months starting on `startsOn` (SQL: (starts_on + n months) − 1 day). */
export function periodEnd(startsOn: string, months: number): string {
  return addDays(addMonths(startsOn, months), -1)
}

export function subscriptionPhase(endsOn: string | null, today: string): SubscriptionPhase {
  if (!endsOn) return 'none'
  const left = daysBetween(today, endsOn)
  if (left < -GRACE_DAYS) return 'paused'
  if (left < 0) return 'grace'
  if (left <= ENDING_SOON_DAYS) return 'ending_soon'
  return 'active'
}

/** The first day orders are refused. */
export function pausesOn(endsOn: string): string {
  return addDays(endsOn, GRACE_DAYS + 1)
}

export function takesOrders(phase: SubscriptionPhase): boolean {
  return phase !== 'paused'
}
```

`src/lib/subscription/plans.ts`:

```ts
// Plans, period kinds and payment methods of Servdeck subscriptions (enums in 20261205000100/000110).

export const SUBSCRIPTION_KINDS = ['trial', 'paid', 'complimentary'] as const
export type SubscriptionKind = (typeof SUBSCRIPTION_KINDS)[number]

/** Plans with a preset in Admin → Settings → Plans. 'free' exists only on old rows. */
export const PRESET_PLANS = ['trial', 'starter', 'standard', 'pro', 'custom'] as const
export type PresetPlan = (typeof PRESET_PLANS)[number]

export const ASSIGNABLE_PLANS = ['starter', 'standard', 'pro', 'custom'] as const
export type AssignablePlan = (typeof ASSIGNABLE_PLANS)[number]

export const ASSIGN_KINDS = ['paid', 'complimentary'] as const
export type AssignKind = (typeof ASSIGN_KINDS)[number]

export const PLAN_LENGTHS = [1, 3, 6, 12] as const

export const SUBSCRIPTION_PAYMENT_METHODS = ['cash', 'bkash', 'nagad', 'rocket', 'bank_transfer', 'card', 'other'] as const
export type SubscriptionPaymentMethod = (typeof SUBSCRIPTION_PAYMENT_METHODS)[number]

/** ৳ 1,000,000 a month, in poisha: the most a plan or a payment can be. */
export const MAX_SUBSCRIPTION_PRICE = 100_000_000
export const MAX_TRIAL_DAYS = 90

export function paymentAmountFor(monthlyPrice: number | null, months: number): number | null {
  return monthlyPrice === null ? null : monthlyPrice * months
}

/** What the Assign plan form starts with: the preset's monthly price and a payment for the whole length. */
export function assignDefaults(
  presets: { plan: PresetPlan; monthlyPrice: number | null }[],
  plan: AssignablePlan,
  months: number,
): { monthlyPrice: number | null; paymentAmount: number | null } {
  const monthlyPrice = presets.find((preset) => preset.plan === plan)?.monthlyPrice ?? null
  return { monthlyPrice, paymentAmount: paymentAmountFor(monthlyPrice, months) }
}
```

Append the decisions to the spec as `## 10. Planning decisions` (numbered list, the twelve items from this plan's header).

- [ ] **Step 4: Run them to see them pass**

Run: `npx vitest run tests/unit/subscription-state.test.ts tests/unit/subscription-plans.test.ts && npx tsc --noEmit -p .`
Expected: PASS (16 tests), no `tsc` output.

- [ ] **Step 5: Commit**

```bash
git add src/lib/subscription/state.ts src/lib/subscription/plans.ts tests/unit/subscription-state.test.ts tests/unit/subscription-plans.test.ts docs/superpowers/specs/2026-11-30-subscriptions-and-client-stats-design.md
git commit -m "feat: subscription dates and plan lists (Dhaka days, phases, presets)" -m "Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>" -- src/lib/subscription/state.ts src/lib/subscription/plans.ts tests/unit/subscription-state.test.ts tests/unit/subscription-plans.test.ts docs/superpowers/specs/2026-11-30-subscriptions-and-client-stats-design.md
```

---
### Task 2: Database: plans, periods, payments, the pause, sales functions and the admin RPCs

**Files:**
- Create: `supabase/migrations/20261205000100_plan_enum.sql`, `supabase/migrations/20261205000110_subscriptions.sql`, `supabase/migrations/20261205000120_subscription_rpcs.sql`, `supabase/migrations/20261205000130_sales_stats.sql`, `supabase/migrations/20261205000140_admin_lists_and_overview.sql`, `supabase/tests/subscriptions.test.sql`, `supabase/tests/sales_stats.test.sql`
- Modify: `supabase/tests/admin_schema.test.sql`, `supabase/tests/admin_read_rpc.test.sql`, `supabase/tests/admin_write_rpc.test.sql` (fixtures and calls that relied on the dropped defaults, the old settings signature, the old list signature, or tabs paid without a bill), `src/lib/supabase/database.types.ts` (generated); to keep `tsc` green after the settings RPC lost its limit parameters: `src/app/admin/(panel)/settings/actions.ts`, `src/app/admin/(panel)/settings/page.tsx`, `src/lib/admin/forms.ts`, `src/lib/admin/schemas.ts`, `src/lib/admin/format.ts`, `src/lib/admin/errors.ts`, `e2e/admin-helpers.ts`, `tests/unit/admin-settings-actions.test.ts`, `tests/unit/admin-forms.test.ts`, `tests/unit/admin-schemas.test.ts`

**Interfaces:**
- Consumes: `public.admin_actor`, `public.admin_check_reason`, `public.write_admin_audit` (20261130000110), `public.acting_staff_id` (20261130000120), `public.ai_imports_this_month` (20261201000200), `public.admin_overview_base` / `public.admin_restaurant_detail_base` (20261201000220), `public.bills` / `public.bill_payments` (20261203000100), part 3's `table_sessions.kind` (`'table' | 'takeaway'`).
- Produces (all `security definer`, `search_path = ''`; "service role" = revoked from `public, anon, authenticated`, granted to `service_role`; "internal" = revoked from all four):
  - Enum values `restaurant_plan`: `trial`, `starter`, `standard`. Enums `public.subscription_kind` (`trial`, `paid`, `complimentary`), `public.subscription_payment_method` (`cash`, `bkash`, `nagad`, `rocket`, `bank_transfer`, `card`, `other`).
  - Tables `public.plan_presets`, `public.subscription_periods`, `public.subscription_payments` (no grants). `platform_settings` gains `trial_days`, `renew_phone`, `renew_whatsapp`, `renew_bkash`, loses `default_max_tables`, `default_max_staff`, `default_max_dishes`, `default_storage_mb`, `default_ai_imports_per_month`.
  - `restaurants.subscription_ends_on date`, `restaurants.subscription_kind public.subscription_kind`, `restaurants.qr_branding_removable boolean` (select granted to `authenticated`).
  - Internal: `public.dhaka_today() returns date`, `public.subscription_phase(p_ends_on date, p_today date) returns text`, `public.subscription_allows_orders(p_restaurant_id uuid) returns boolean`, `public.apply_plan_preset(uuid, public.restaurant_plan) returns void`, `public.subscription_period_json(public.subscription_periods) returns jsonb`, `public.subscription_payment_insert(p_restaurant_id uuid, p_period_id uuid, p_payment jsonb, p_admin_id uuid) returns uuid`, `public.sales_summary(p_restaurant_id uuid, p_from date, p_to date) returns jsonb`, `public.sales_daily(p_restaurant_id uuid, p_from date, p_to date) returns jsonb`, `public.sales_monthly(p_restaurant_id uuid, p_until date, p_months int) returns jsonb`, `public.app_use_summary(p_restaurant_id uuid, p_from date, p_to date) returns jsonb`.
  - Service role, owner only (raise `owner_only` for support admins): `admin_start_trial(p_admin_id uuid, p_restaurant_id uuid, p_days int, p_note text default null, p_ip inet default null) returns uuid`; `admin_assign_plan(p_admin_id uuid, p_restaurant_id uuid, p_plan text, p_kind text, p_starts_on date, p_months int default null, p_ends_on date default null, p_monthly_price bigint default null, p_note text default null, p_payment jsonb default null, p_ip inet default null) returns uuid` (`p_payment` = `{amount, method, reference?, paidOn?, note?}`); `admin_extend_subscription(p_admin_id uuid, p_restaurant_id uuid, p_reason text, p_days int default null, p_months int default null, p_ends_on date default null, p_ip inet default null) returns date`; `admin_end_subscription(p_admin_id uuid, p_restaurant_id uuid, p_reason text, p_ip inet default null) returns void`; `admin_record_subscription_payment(p_admin_id uuid, p_period_id uuid, p_amount bigint, p_method text, p_reference text default null, p_paid_on date default null, p_note text default null, p_ip inet default null) returns uuid`; `admin_correct_subscription_payment(p_admin_id uuid, p_payment_id uuid, p_amount bigint, p_method text, p_reason text, p_reference text default null, p_ip inet default null) returns void`; `admin_set_plan_preset(p_admin_id uuid, p_plan text, p_max_tables int, p_max_staff int, p_max_dishes int, p_storage_mb int, p_ai_imports_per_month int, p_qr_branding_removable boolean, p_reason text, p_monthly_price bigint default null, p_ip inet default null) returns void`; `admin_set_subscription_settings(p_admin_id uuid, p_trial_days int, p_renew_phone text, p_renew_whatsapp text, p_renew_bkash text, p_reason text, p_ip inet default null) returns void`; `admin_update_settings(p_admin_id uuid, p_signups_open boolean, p_banner_enabled boolean, p_banner_text_en text, p_reason text, p_ip inet default null) returns void` (replaces the 11-argument one).
  - Service role, any admin (reads): `admin_get_plans() returns jsonb` → `{presets: [{plan, monthlyPrice, maxTables, maxStaff, maxDishes, storageMb, aiImportsPerMonth, qrBrandingRemovable, updatedAt}], trialDays, renewPhone, renewWhatsapp, renewBkash}`; `admin_restaurant_subscription(p_restaurant_id uuid) returns jsonb` → `{restaurantId, name, status, plan, kind, endsOn, today, phase, qrBrandingRemovable, limits: {maxTables, maxStaff, maxDishes, storageMb, aiImportsPerMonth}, periods: [{id, kind, plan, startsOn, endsOn, monthlyPrice, note, createdAt, createdBy, paid}], payments: [{id, periodId, amount, method, reference, paidOn, note, recordedBy, createdAt}]}` or null; `admin_restaurant_stats(p_restaurant_id uuid, p_from date, p_to date) returns jsonb` → `{restaurantId, name, from, to, sales, daily, monthly, use}` or null; `admin_compare_restaurants(p_from date, p_to date) returns jsonb` → `[{id, name, status, plan, kind, endsOn, phase, revenue, bills, orders, activeDays, lastActivityAt, quiet}]`; `admin_list_restaurants(p_search, p_phone, p_status, p_plan, p_sort, p_page, p_page_size, p_subscription text default null)` (rows gain `kind`, `endsOn`, `phase`; sort `ends`; `revenue30d` from bills); `admin_overview()` gains `today.bills`, `last30Days.bills` (gmv from bills) and `subscriptions: {byPhase: {active, endingSoon, grace, paused, none, trial}, mrr, collectedThisMonth, collectedLastMonth, trialsEndingThisWeek: [{restaurantId, name, endsOn}], needsRenewal: [{restaurantId, name, phase, endsOn}]}`; `admin_restaurant_detail()` gains `subscription: {kind, endsOn, phase, qrBrandingRemovable}` and `today.revenue` from bills; `admin_get_settings()` loses `defaults`.
  - Shapes: `sales` = `{revenue, bills, averageBill, orders, itemsSold, discounts, serviceCharge, vat, unpaidClosed, byKind: {table: {revenue, bills}, takeaway: {revenue, bills}}, byMethod: [{method, amount, payments}]}`; `daily` = `[{day, revenue, bills, orders}]` (every day of the range); `monthly` = `[{month: 'YYYY-MM', revenue, bills, orders}]` (12 months ending with the range's last month); `use` = `{daysActive, helpCalls, avgReceiveSeconds | null, aiImports, activeStaff, lastOrderAt | null}`.
  - `authenticated` (managers of that restaurant): `get_my_subscription(p_restaurant_id uuid) returns jsonb` → `{plan, kind, endsOn, today, phase, periods: [{id, kind, plan, startsOn, endsOn, monthlyPrice}], payments: [{id, periodId, amount, method, reference, paidOn}], contact: {phone, whatsapp, bkash}}` (null contact fields when not set).
  - `anon`, `authenticated`: `get_menu_by_qr(p_code text)` unchanged shape; `restaurant.orderingPaused` is also true while the subscription is paused.
  - Errors: `invalid_days`, `invalid_subscription_note`, `invalid_plan`, `invalid_kind`, `invalid_price`, `invalid_length`, `invalid_start`, `invalid_payment`, `invalid_trial_days`, `invalid_contact`, `invalid_branding`, `invalid_range`, `invalid_subscription_filter` (22023); `period_overlap`, `no_period`, `no_current_period`, `later_period_exists` (P0001); `period_not_found`, `payment_not_found`, `restaurant_not_found` (P0002); `ordering_paused` with detail `subscription` (P0001) from the pause triggers.

- [ ] **Step 1: Write the subscriptions pgTAP test**

`supabase/tests/subscriptions.test.sql`:

```sql
begin;
create extension if not exists pgtap with schema extensions;
select plan(59);

create function pg_temp.err_of(p_sql text) returns text
language plpgsql as $$
declare
  v_state text;
  v_message text;
  v_detail text;
begin
  execute p_sql;
  return 'ok';
exception when others then
  get stacked diagnostics v_state = returned_sqlstate, v_message = message_text, v_detail = pg_exception_detail;
  return v_state || ':' || v_message || ':' || coalesce(v_detail, '');
end
$$;

-- Known presets and trial length for this run (the dev database is shared with e2e runs).
update public.platform_settings set trial_days = 14 where id;
update public.plan_presets set max_tables = 7, storage_mb = 50, qr_branding_removable = false where plan = 'trial';
update public.plan_presets
set monthly_price = 199900, max_tables = 30, max_staff = 15, max_dishes = 300, storage_mb = 250,
    ai_imports_per_month = 2, qr_branding_removable = false
where plan = 'standard';
update public.plan_presets set monthly_price = 349900, max_tables = 1000, qr_branding_removable = true where plan = 'pro';

create temp table ids (k text primary key, id uuid);
create temp table days (k text primary key, d date);
insert into days values ('today', public.dhaka_today());

-- Fixtures: A (Alpha) gets plans and payments; B (Beta) expires; C restarts a trial.
insert into auth.users (id, email) values
  ('f8000000-0000-0000-0000-0000000000a1', 'p8sub-olive@example.com'),
  ('f8000000-0000-0000-0000-0000000000a2', 'p8sub-sami@example.com'),
  ('f8000000-0000-0000-0000-0000000000b1', 'p8sub-mona@example.com'),
  ('f8000000-0000-0000-0000-0000000000b2', 'p8sub-wasi@example.com'),
  ('f8000000-0000-0000-0000-0000000000c1', 'p8sub-bari@example.com');
insert into public.platform_admins (user_id, role) values
  ('f8000000-0000-0000-0000-0000000000a1', 'owner'),
  ('f8000000-0000-0000-0000-0000000000a2', 'support');
insert into public.restaurants (id, name, slug) values
  ('f8f8f8f8-0000-0000-0000-000000000001', 'P8 Sub Alpha', 'p8sub-alpha-test'),
  ('f8f8f8f8-0000-0000-0000-000000000002', 'P8 Sub Beta', 'p8sub-beta-test'),
  ('f8f8f8f8-0000-0000-0000-000000000003', 'P8 Sub Gamma', 'p8sub-gamma-test');
insert into public.staff (restaurant_id, user_id, name, role, phone, is_owner) values
  ('f8f8f8f8-0000-0000-0000-000000000001', 'f8000000-0000-0000-0000-0000000000b1', 'Sub Mona', 'manager', null, true),
  ('f8f8f8f8-0000-0000-0000-000000000001', 'f8000000-0000-0000-0000-0000000000b2', 'Sub Wasi', 'waiter', '+8801977180002', false),
  ('f8f8f8f8-0000-0000-0000-000000000002', 'f8000000-0000-0000-0000-0000000000c1', 'Sub Bari', 'manager', null, true);
insert into public.tables (id, restaurant_id, label, qr_code) values
  ('f8400000-0000-0000-0000-000000000002', 'f8f8f8f8-0000-0000-0000-000000000002', 'B1', 'f8f8f8f8f8f8f8f8f8f8f8f8f8f80002');
insert into public.menu_categories (id, restaurant_id, name_en) values
  ('f8500000-0000-0000-0000-000000000002', 'f8f8f8f8-0000-0000-0000-000000000002', 'Drinks');
insert into public.menu_items (id, restaurant_id, category_id, name_en, price) values
  ('f8600000-0000-0000-0000-000000000002', 'f8f8f8f8-0000-0000-0000-000000000002', 'f8500000-0000-0000-0000-000000000002', 'Mango Lassi', 12000);

-- 1. Sign-up, release backfill, phases and privileges
select is(
  (select plan::text || ':' || max_tables || ':' || storage_mb from public.restaurants where id = 'f8f8f8f8-0000-0000-0000-000000000001'),
  'trial:7:50', 'a new restaurant starts on Trial with the Trial preset');
select is(
  (select kind::text || ':' || starts_on || ':' || ends_on from public.subscription_periods
   where restaurant_id = 'f8f8f8f8-0000-0000-0000-000000000001'),
  'trial:' || (select d from days) || ':' || ((select d from days) + 13), 'sign-up starts a 14-day trial from today');
select is(
  (select subscription_kind::text || ':' || subscription_ends_on from public.restaurants where id = 'f8f8f8f8-0000-0000-0000-000000000001'),
  'trial:' || ((select d from days) + 13), 'the restaurant row carries the latest period');
select ok(
  not exists (select 1 from public.restaurants r
              where not exists (select 1 from public.subscription_periods p where p.restaurant_id = r.id)),
  'every restaurant has a period (release backfill and sign-up trials)');
select is(
  array[
    public.subscription_phase('2026-12-12', '2026-12-04'), public.subscription_phase('2026-12-12', '2026-12-05'),
    public.subscription_phase('2026-12-12', '2026-12-12'), public.subscription_phase('2026-12-12', '2026-12-13'),
    public.subscription_phase('2026-12-12', '2026-12-15'), public.subscription_phase('2026-12-12', '2026-12-16'),
    public.subscription_phase(null, '2026-12-16')],
  array['active', 'ending_soon', 'ending_soon', 'grace', 'grace', 'paused', 'none'],
  'phases: ending soon within 7 days, 3 days of grace, then paused (same as subscriptionPhase in TS)');
select ok(
  not has_table_privilege('anon', 'public.subscription_periods', 'select')
    and not has_table_privilege('authenticated', 'public.subscription_periods', 'select, insert, update, delete')
    and not has_table_privilege('service_role', 'public.subscription_periods', 'select, insert, update, delete')
    and not has_table_privilege('authenticated', 'public.subscription_payments', 'select, insert, update, delete')
    and not has_table_privilege('service_role', 'public.subscription_payments', 'select, insert, update, delete')
    and not has_table_privilege('authenticated', 'public.plan_presets', 'select, insert, update, delete')
    and not has_table_privilege('service_role', 'public.plan_presets', 'select, insert, update, delete'),
  'nobody reads or writes subscription tables directly');
select ok(
  has_column_privilege('authenticated', 'public.restaurants', 'subscription_ends_on', 'select')
    and has_column_privilege('authenticated', 'public.restaurants', 'subscription_kind', 'select')
    and has_column_privilege('authenticated', 'public.restaurants', 'qr_branding_removable', 'select')
    and not has_column_privilege('authenticated', 'public.restaurants', 'subscription_ends_on', 'update')
    and not has_column_privilege('authenticated', 'public.restaurants', 'qr_branding_removable', 'update'),
  'staff read the subscription columns and qr_branding_removable, and cannot change them');
select ok(
  has_function_privilege('service_role', 'public.admin_assign_plan(uuid, uuid, text, text, date, int, date, bigint, text, jsonb, inet)', 'execute')
    and not has_function_privilege('authenticated', 'public.admin_assign_plan(uuid, uuid, text, text, date, int, date, bigint, text, jsonb, inet)', 'execute')
    and not has_function_privilege('authenticated', 'public.admin_restaurant_subscription(uuid)', 'execute')
    and not has_function_privilege('authenticated', 'public.subscription_allows_orders(uuid)', 'execute')
    and has_function_privilege('authenticated', 'public.get_my_subscription(uuid)', 'execute')
    and not has_function_privilege('anon', 'public.get_my_subscription(uuid)', 'execute'),
  'admin RPCs are for the server only; managers have one read RPC');

-- 2. Owner-only writes; support admins read
select is(pg_temp.err_of($$ select public.admin_start_trial('f8000000-0000-0000-0000-0000000000a2', 'f8f8f8f8-0000-0000-0000-000000000003', 30) $$),
  '42501:owner_only:', 'support cannot start a trial');
select is(pg_temp.err_of($$ select public.admin_assign_plan('f8000000-0000-0000-0000-0000000000a2', 'f8f8f8f8-0000-0000-0000-000000000001',
  'standard', 'paid', public.dhaka_today(), 1, null, 199900) $$),
  '42501:owner_only:', 'support cannot assign a plan');
select is(pg_temp.err_of($$ select public.admin_extend_subscription('f8000000-0000-0000-0000-0000000000a2', 'f8f8f8f8-0000-0000-0000-000000000001',
  'Support trying', 15) $$),
  '42501:owner_only:', 'support cannot extend');
select is(pg_temp.err_of($$ select public.admin_end_subscription('f8000000-0000-0000-0000-0000000000a2', 'f8f8f8f8-0000-0000-0000-000000000001', 'Support trying') $$),
  '42501:owner_only:', 'support cannot end a period');
select is(pg_temp.err_of($$ select public.admin_set_plan_preset('f8000000-0000-0000-0000-0000000000a2', 'starter', 10, 5, 150, 100, 0, false, 'Support trying', 109900) $$),
  '42501:owner_only:', 'support cannot change presets');
select is(public.admin_restaurant_subscription('f8f8f8f8-0000-0000-0000-000000000001')->>'phase', 'active',
  'the subscription read works for any admin (the server checks requireAdmin)');

-- 3. Assign a plan (A): Standard, paid, from today, 1 month, with a bKash payment
select is(pg_temp.err_of($$ select public.admin_assign_plan('f8000000-0000-0000-0000-0000000000a1', 'f8f8f8f8-0000-0000-0000-000000000001',
  'trial', 'paid', public.dhaka_today(), 1, null, 199900) $$), '22023:invalid_plan:', 'Trial is not assigned as a plan');
select is(pg_temp.err_of($$ select public.admin_assign_plan('f8000000-0000-0000-0000-0000000000a1', 'f8f8f8f8-0000-0000-0000-000000000001',
  'standard', 'paid', public.dhaka_today(), 1, null, null) $$), '22023:invalid_price:', 'a paid period needs a monthly price');
select is(pg_temp.err_of($$ select public.admin_assign_plan('f8000000-0000-0000-0000-0000000000a1', 'f8f8f8f8-0000-0000-0000-000000000001',
  'standard', 'paid', public.dhaka_today() + 1, 1, null, 199900) $$), '22023:invalid_start:',
  'a plan starts today or the day after the current period ends');
select is(pg_temp.err_of($$ select public.admin_assign_plan('f8000000-0000-0000-0000-0000000000a1', 'f8f8f8f8-0000-0000-0000-000000000001',
  'standard', 'paid', public.dhaka_today(), 2, null, 199900) $$), '22023:invalid_length:', 'lengths are 1, 3, 6 or 12 months');
insert into ids select 'standard', public.admin_assign_plan('f8000000-0000-0000-0000-0000000000a1',
  'f8f8f8f8-0000-0000-0000-000000000001', 'standard', 'paid', public.dhaka_today(), 1, null, 199900, 'Paid at the counter',
  '{"amount": 199900, "method": "bkash", "reference": "TRX8A1"}'::jsonb);
select is((select count(*)::int from public.subscription_periods where restaurant_id = 'f8f8f8f8-0000-0000-0000-000000000001'), 1,
  'the trial that started today (no payments) is replaced');
select is(
  (select kind::text || ':' || plan || ':' || starts_on || ':' || ends_on || ':' || monthly_price from public.subscription_periods
   where id = (select id from ids where k = 'standard')),
  'paid:standard:' || (select d from days) || ':' || (((select d from days) + interval '1 month')::date - 1) || ':199900',
  'one month of Standard from today');
select is(
  (select plan::text || ':' || max_tables || ':' || max_dishes || ':' || qr_branding_removable from public.restaurants
   where id = 'f8f8f8f8-0000-0000-0000-000000000001'),
  'standard:30:300:false', 'assigning a plan applies its preset');
select is(
  (select amount || ':' || method || ':' || reference || ':' || paid_on from public.subscription_payments
   where period_id = (select id from ids where k = 'standard')),
  '199900:bkash:TRX8A1:' || (select d from days), 'the payment is recorded in the same step');
select is(
  (select after->>'plan' from public.admin_audit_log
   where action = 'subscription_plan_assigned' and restaurant_id = 'f8f8f8f8-0000-0000-0000-000000000001'),
  'standard', 'assigning is audited');

-- 4. Periods never overlap; the latest period decides
select throws_ok($$ insert into public.subscription_periods (restaurant_id, kind, plan, starts_on, ends_on)
  values ('f8f8f8f8-0000-0000-0000-000000000001', 'complimentary', 'pro', public.dhaka_today(), public.dhaka_today()) $$,
  '23P01', null, 'the database refuses overlapping periods');
insert into ids select 'pro', public.admin_assign_plan('f8000000-0000-0000-0000-0000000000a1',
  'f8f8f8f8-0000-0000-0000-000000000001', 'pro', 'complimentary',
  (select ends_on + 1 from public.subscription_periods where id = (select id from ids where k = 'standard')), 1, null, 999);
select is(
  (select subscription_kind::text || ':' || plan || ':' || qr_branding_removable || ':' || (monthly_price is null)
   from public.restaurants r join public.subscription_periods p on p.id = (select id from ids where k = 'pro')
   where r.id = 'f8f8f8f8-0000-0000-0000-000000000001'),
  'complimentary:pro:true:true', 'a booked next period: latest kind on the row, Pro preset applied, no price when complimentary');
select is(pg_temp.err_of($$ select public.admin_end_subscription('f8000000-0000-0000-0000-0000000000a1',
  'f8f8f8f8-0000-0000-0000-000000000001', 'Closing down') $$), 'P0001:later_period_exists:',
  'End now refuses while a later period is booked');
select is(pg_temp.err_of($$ select public.admin_start_trial('f8000000-0000-0000-0000-0000000000a1',
  'f8f8f8f8-0000-0000-0000-000000000001', 30) $$), 'P0001:period_overlap:', 'no trial over a paid period');

-- 5. Extend
select is(pg_temp.err_of($$ select public.admin_extend_subscription('f8000000-0000-0000-0000-0000000000a1',
  'f8f8f8f8-0000-0000-0000-000000000001', '', 15) $$), '22023:invalid_reason:', 'extending needs a reason');
select is(pg_temp.err_of($$ select public.admin_extend_subscription('f8000000-0000-0000-0000-0000000000a1',
  'f8f8f8f8-0000-0000-0000-000000000001', 'Both', 15, 1) $$), '22023:invalid_length:', 'days, months or a date: one of them');
create temp table pro_end as select ends_on as d from public.subscription_periods where id = (select id from ids where k = 'pro');
select is(
  public.admin_extend_subscription('f8000000-0000-0000-0000-0000000000a1', 'f8f8f8f8-0000-0000-0000-000000000001',
    'Goodwill after an outage', 15),
  (select d + 15 from pro_end), 'extending a running period adds to the end of the latest period');

-- 6. B expires: grace still orders, a pause refuses, an extension covers the gap from today
update public.subscription_periods set starts_on = public.dhaka_today() - 30, ends_on = public.dhaka_today() - 2
where restaurant_id = 'f8f8f8f8-0000-0000-0000-000000000002';
select is(public.subscription_allows_orders('f8f8f8f8-0000-0000-0000-000000000002'), true, 'grace still takes orders');
select is(
  public.place_order('f8f8f8f8f8f8f8f8f8f8f8f8f8f80002', 'f8700000-0000-0000-0000-000000000001',
    '[{"itemId":"f8600000-0000-0000-0000-000000000002","nameEn":"Mango Lassi","nameBn":"","unitPrice":12000,"qty":1,"note":"","options":[]}]')->>'duplicate',
  'false', 'place_order works in grace');
update public.subscription_periods set ends_on = public.dhaka_today() - 4
where restaurant_id = 'f8f8f8f8-0000-0000-0000-000000000002';
-- Move the grace order back an hour so place_order's 15-second rate limit doesn't answer first.
update public.orders set placed_at = now() - interval '1 hour' where request_id = 'f8700000-0000-0000-0000-000000000001';
select is(public.subscription_allows_orders('f8f8f8f8-0000-0000-0000-000000000002'), false, 'four days after the end ordering pauses');
select is(
  pg_temp.err_of($$ select public.place_order('f8f8f8f8f8f8f8f8f8f8f8f8f8f80002', 'f8700000-0000-0000-0000-000000000002',
    '[{"itemId":"f8600000-0000-0000-0000-000000000002","nameEn":"Mango Lassi","nameBn":"","unitPrice":12000,"qty":1,"note":"","options":[]}]') $$),
  'P0001:ordering_paused:subscription', 'place_order is refused while paused');
select is(
  public.place_order('f8f8f8f8f8f8f8f8f8f8f8f8f8f80002', 'f8700000-0000-0000-0000-000000000001', '[]'::jsonb)->>'duplicate',
  'true', 'a retry of an order placed before the pause still gets its order back');
select is(public.get_menu_by_qr('f8f8f8f8f8f8f8f8f8f8f8f8f8f80002')->'restaurant'->>'orderingPaused', 'true',
  'guests see ordering paused on the menu');
select ok(
  exists (select 1 from pg_trigger where tgname = 'orders_subscription_pause' and tgrelid = 'public.orders'::regclass)
    and exists (select 1 from pg_trigger where tgname = 'table_sessions_subscription_pause' and tgrelid = 'public.table_sessions'::regclass),
  'every order RPC (place_order, part 3''s place_staff_order and takeaway) goes through the pause triggers');
-- PART3_ORDER_RPCS: one assertion per part 3 order RPC is added here in Step 2.
update public.restaurants set status = 'suspended' where id = 'f8f8f8f8-0000-0000-0000-000000000002';
select is(
  pg_temp.err_of($$ select public.place_order('f8f8f8f8f8f8f8f8f8f8f8f8f8f80002', 'f8700000-0000-0000-0000-000000000003', '[]'::jsonb) $$),
  'P0001:table_inactive:', 'a suspension still wins over the subscription');
update public.restaurants set status = 'active' where id = 'f8f8f8f8-0000-0000-0000-000000000002';
select is(
  public.admin_extend_subscription('f8000000-0000-0000-0000-0000000000a1', 'f8f8f8f8-0000-0000-0000-000000000002',
    'Paid late in cash', 15),
  public.dhaka_today() + 14, 'extending after the end covers the gap from today (15 days = today + 14)');
select is(public.subscription_allows_orders('f8f8f8f8-0000-0000-0000-000000000002'), true, 'the extension lifts the pause at once');
select lives_ok($$ select public.admin_end_subscription('f8000000-0000-0000-0000-0000000000a1',
  'f8f8f8f8-0000-0000-0000-000000000002', 'Owner asked to stop') $$, 'End now');
select is((select subscription_ends_on from public.restaurants where id = 'f8f8f8f8-0000-0000-0000-000000000002'),
  public.dhaka_today(), 'End now ends the period today');

-- 7. Payments
insert into ids select 'cash', public.admin_record_subscription_payment('f8000000-0000-0000-0000-0000000000a1',
  (select id from ids where k = 'standard'), 5000, 'cash', null, null, 'Top-up');
select is(pg_temp.err_of($$ select public.admin_record_subscription_payment('f8000000-0000-0000-0000-0000000000a1',
  (select id from ids where k = 'standard'), 5000, 'cheque', null, null, null) $$), '22023:invalid_payment:', 'unknown method refused');
select is(pg_temp.err_of($$ select public.admin_correct_subscription_payment('f8000000-0000-0000-0000-0000000000a1',
  (select id from ids where k = 'cash'), 6000, 'cash', '') $$), '22023:invalid_reason:', 'a correction needs a reason');
select lives_ok($$ select public.admin_correct_subscription_payment('f8000000-0000-0000-0000-0000000000a1',
  (select id from ids where k = 'cash'), 6000, 'bank_transfer', 'Typed the wrong amount', 'BRAC-778') $$, 'correct a payment');
select is(
  (select l.before->>'amount' || '>' || (l.after->>'amount') || ':' || (l.after->>'method') from public.admin_audit_log l
   where l.action = 'subscription_payment_corrected' and l.restaurant_id = 'f8f8f8f8-0000-0000-0000-000000000001'),
  '5000>6000:bank_transfer', 'the correction is audited with before and after');

-- 8. Trials: restart a running trial (C)
select lives_ok($$ select public.admin_start_trial('f8000000-0000-0000-0000-0000000000a1',
  'f8f8f8f8-0000-0000-0000-000000000003', 30, 'Needs more time to set up') $$, 'start a 30-day trial');
select is(
  (select count(*) || ':' || max(ends_on) from public.subscription_periods where restaurant_id = 'f8f8f8f8-0000-0000-0000-000000000003'),
  '1:' || (public.dhaka_today() + 29), 'the running sign-up trial restarts instead of a second period');

-- 9. Presets and subscription settings
select is(pg_temp.err_of($$ select public.admin_set_plan_preset('f8000000-0000-0000-0000-0000000000a1', 'standard', 30, 15, 300, 250, 2, false, 'No price') $$),
  '22023:invalid_price:', 'Standard needs a price');
select lives_ok($$ select public.admin_set_plan_preset('f8000000-0000-0000-0000-0000000000a1', 'starter', 12, 5, 150, 100, 0, false, 'New price list', 109900) $$,
  'an owner admin changes a preset');
select is(
  (select monthly_price || ':' || max_tables from public.plan_presets where plan = 'starter')
    || ':' || (select count(*) from public.admin_audit_log where action = 'plan_preset_updated' and target_label = 'starter'),
  '109900:12:1', 'the preset changes and the change is audited');
select is(pg_temp.err_of($$ select public.admin_set_subscription_settings('f8000000-0000-0000-0000-0000000000a1', 0, '', '', '', 'Shorter') $$),
  '22023:invalid_trial_days:', 'trial length is 1–90 days');
select lives_ok($$ select public.admin_set_subscription_settings('f8000000-0000-0000-0000-0000000000a1', 21,
  '+880 1711-000000', '+8801711000000', '01711000000', 'Three-week trials') $$, 'change the trial length and contacts');
insert into public.restaurants (id, name, slug) values ('f8f8f8f8-0000-0000-0000-000000000004', 'P8 Sub Delta', 'p8sub-delta-test');
select is((select subscription_ends_on from public.restaurants where id = 'f8f8f8f8-0000-0000-0000-000000000004'),
  public.dhaka_today() + 20, 'the next sign-up gets the new trial length');
select hasnt_column('public', 'platform_settings', 'default_max_tables', 'new-restaurant limits live in the Trial preset');

-- 10. Managers read only their own restaurant
set local role authenticated;
set local request.jwt.claims to '{"sub":"f8000000-0000-0000-0000-0000000000b1","role":"authenticated"}';
select is(
  (select (s->>'plan') || ':' || jsonb_array_length(s->'periods') || ':' || jsonb_array_length(s->'payments') || ':' || (s->'contact'->>'bkash')
   from (select public.get_my_subscription('f8f8f8f8-0000-0000-0000-000000000001') as s) x),
  'pro:2:2:01711000000', 'a manager reads their plan, periods, payments and how to renew');
select is(pg_temp.err_of($$ select public.get_my_subscription('f8f8f8f8-0000-0000-0000-000000000002') $$),
  '42501:not_allowed:', 'not another restaurant''s');
set local request.jwt.claims to '{"sub":"f8000000-0000-0000-0000-0000000000b2","role":"authenticated"}';
select is(pg_temp.err_of($$ select public.get_my_subscription('f8f8f8f8-0000-0000-0000-000000000001') $$),
  '42501:not_allowed:', 'waiters do not read it');
reset role;

-- 11. Every write is audited
select is(
  array(select distinct action from public.admin_audit_log
        where restaurant_id in ('f8f8f8f8-0000-0000-0000-000000000001', 'f8f8f8f8-0000-0000-0000-000000000002',
                                'f8f8f8f8-0000-0000-0000-000000000003') and action like 'subscription%' order by 1),
  array['subscription_ended', 'subscription_extended', 'subscription_payment_corrected', 'subscription_payment_recorded',
        'subscription_plan_assigned', 'subscription_trial_started'],
  'every subscription change writes the audit log');

select * from finish();
rollback;
```

(`pro_end` keeps the end from before the call: an expected-value subquery in the same statement as the call could see the new end.)

Run `grep -c "^select is\|^select ok\|^select lives_ok\|^select throws_ok\|^select hasnt_column" supabase/tests/subscriptions.test.sql` and make `plan(N)` match before running.

- [ ] **Step 2: Name part 3's order RPCs in the test**

List part 3's functions: `grep -hn "create \(or replace \)\?function public\." supabase/migrations/20261204*.sql`. For `public.place_staff_order` and each function that inserts into `public.orders` or opens a takeaway tab (`grep -ln "insert into public.orders\|'takeaway'" supabase/migrations/20261204*.sql`), add at the `PART3_ORDER_RPCS` comment one assertion while B is paused, copying a successful call from part 3's own pgTAP file (same arguments, B's ids, a new request id, run as B's manager `f8000000-0000-0000-0000-0000000000c1` with `set local role authenticated` and the jwt claims, then `reset role`):

```sql
select is(pg_temp.err_of($$ <part 3's successful call with B's ids> $$), 'P0001:ordering_paused:subscription',
  '<function name> is refused while paused');
```

Raise `plan(N)` by the number of assertions added. If part 3 put B's waiter-order prerequisites in fixtures (e.g. a takeaway counter code), add those rows for B in the fixtures block above.

- [ ] **Step 3: Write the sales pgTAP test**

`supabase/tests/sales_stats.test.sql`:

```sql
begin;
create extension if not exists pgtap with schema extensions;
select plan(16);

create function pg_temp.err_of(p_sql text) returns text
language plpgsql as $$
declare
  v_state text;
  v_message text;
begin
  execute p_sql;
  return 'ok';
exception when others then
  get stacked diagnostics v_state = returned_sqlstate, v_message = message_text;
  return v_state || ':' || v_message;
end
$$;

-- One restaurant (S) with: today a bill of ৳ 1,039.50 (discount 100, service 90, VAT 49.50; cash 500 + bKash 539.50),
-- yesterday a bill of ৳ 200, 40 days ago a bill of ৳ 50; today 2 orders (3 items) and 1 rejected order (5 items);
-- today a tab closed without payment and a help call received after 90 seconds. Q has no orders at all.
create temp table t (k text primary key, ts timestamptz);
insert into t values
  ('today', (public.dhaka_today()::timestamp at time zone 'Asia/Dhaka') + interval '10 hours'),
  ('yesterday', ((public.dhaka_today() - 1)::timestamp at time zone 'Asia/Dhaka') + interval '20 hours'),
  ('old', ((public.dhaka_today() - 40)::timestamp at time zone 'Asia/Dhaka') + interval '12 hours');

insert into auth.users (id, email) values ('f9000000-0000-0000-0000-0000000000a1', 'p8sales-mona@example.com');
insert into public.restaurants (id, name, slug) values
  ('f9f9f9f9-0000-0000-0000-000000000001', 'P8 Sales Shop', 'p8sales-shop-test'),
  ('f9f9f9f9-0000-0000-0000-000000000002', 'P8 Sales Quiet', 'p8sales-quiet-test');
insert into public.staff (restaurant_id, user_id, name, role, phone, is_owner) values
  ('f9f9f9f9-0000-0000-0000-000000000001', 'f9000000-0000-0000-0000-0000000000a1', 'Sales Mona', 'manager', null, true);
insert into public.tables (id, restaurant_id, label, qr_code) values
  ('f9400000-0000-0000-0000-000000000001', 'f9f9f9f9-0000-0000-0000-000000000001', 'S1', 'f9f9f9f9f9f9f9f9f9f9f9f9f9f90001');
insert into public.menu_categories (id, restaurant_id, name_en) values
  ('f9500000-0000-0000-0000-000000000001', 'f9f9f9f9-0000-0000-0000-000000000001', 'Mains');
insert into public.menu_items (id, restaurant_id, category_id, name_en, price) values
  ('f9600000-0000-0000-0000-000000000001', 'f9f9f9f9-0000-0000-0000-000000000001', 'f9500000-0000-0000-0000-000000000001', 'Biryani', 25000);
insert into public.table_sessions (id, restaurant_id, table_id, status, opened_at, closed_at, paid) values
  ('f9700000-0000-0000-0000-000000000001', 'f9f9f9f9-0000-0000-0000-000000000001', 'f9400000-0000-0000-0000-000000000001', 'closed', (select ts from t where k = 'today'), (select ts from t where k = 'today'), true),
  ('f9700000-0000-0000-0000-000000000002', 'f9f9f9f9-0000-0000-0000-000000000001', 'f9400000-0000-0000-0000-000000000001', 'closed', (select ts from t where k = 'yesterday'), (select ts from t where k = 'yesterday'), true),
  ('f9700000-0000-0000-0000-000000000003', 'f9f9f9f9-0000-0000-0000-000000000001', 'f9400000-0000-0000-0000-000000000001', 'closed', (select ts from t where k = 'old'), (select ts from t where k = 'old'), true),
  ('f9700000-0000-0000-0000-000000000004', 'f9f9f9f9-0000-0000-0000-000000000001', 'f9400000-0000-0000-0000-000000000001', 'closed', (select ts from t where k = 'today'), (select ts from t where k = 'today'), false),
  ('f9700000-0000-0000-0000-000000000005', 'f9f9f9f9-0000-0000-0000-000000000001', 'f9400000-0000-0000-0000-000000000001', 'open', (select ts from t where k = 'today'), null, false);
insert into public.orders (id, restaurant_id, session_id, round_no, request_id, status, reject_reason, order_no, placed_at) values
  ('f9800000-0000-0000-0000-000000000001', 'f9f9f9f9-0000-0000-0000-000000000001', 'f9700000-0000-0000-0000-000000000001', 1, 'f9810000-0000-0000-0000-000000000001', 'served', null, 900001, (select ts from t where k = 'today')),
  ('f9800000-0000-0000-0000-000000000002', 'f9f9f9f9-0000-0000-0000-000000000001', 'f9700000-0000-0000-0000-000000000001', 2, 'f9810000-0000-0000-0000-000000000002', 'served', null, 900002, (select ts from t where k = 'today')),
  ('f9800000-0000-0000-0000-000000000003', 'f9f9f9f9-0000-0000-0000-000000000001', 'f9700000-0000-0000-0000-000000000001', 3, 'f9810000-0000-0000-0000-000000000003', 'rejected', 'Out of rice', 900003, (select ts from t where k = 'today'));
insert into public.order_items (restaurant_id, order_id, item_id, name_snapshot_en, unit_price_snapshot, qty) values
  ('f9f9f9f9-0000-0000-0000-000000000001', 'f9800000-0000-0000-0000-000000000001', 'f9600000-0000-0000-0000-000000000001', 'Biryani', 25000, 2),
  ('f9f9f9f9-0000-0000-0000-000000000001', 'f9800000-0000-0000-0000-000000000002', 'f9600000-0000-0000-0000-000000000001', 'Biryani', 25000, 1),
  ('f9f9f9f9-0000-0000-0000-000000000001', 'f9800000-0000-0000-0000-000000000003', 'f9600000-0000-0000-0000-000000000001', 'Biryani', 25000, 5);
insert into public.bills (id, restaurant_id, session_id, request_id, bill_no, subtotal, discount_amount, service_amount, vat_amount, total, paid_at) values
  ('f9900000-0000-0000-0000-000000000001', 'f9f9f9f9-0000-0000-0000-000000000001', 'f9700000-0000-0000-0000-000000000001', 'f9910000-0000-0000-0000-000000000001', 1, 100000, 10000, 9000, 4950, 103950, (select ts from t where k = 'today')),
  ('f9900000-0000-0000-0000-000000000002', 'f9f9f9f9-0000-0000-0000-000000000001', 'f9700000-0000-0000-0000-000000000002', 'f9910000-0000-0000-0000-000000000002', 2, 20000, 0, 0, 0, 20000, (select ts from t where k = 'yesterday')),
  ('f9900000-0000-0000-0000-000000000003', 'f9f9f9f9-0000-0000-0000-000000000001', 'f9700000-0000-0000-0000-000000000003', 'f9910000-0000-0000-0000-000000000003', 3, 5000, 0, 0, 0, 5000, (select ts from t where k = 'old'));
insert into public.bill_payments (bill_id, restaurant_id, method, amount, position) values
  ('f9900000-0000-0000-0000-000000000001', 'f9f9f9f9-0000-0000-0000-000000000001', 'cash', 50000, 0),
  ('f9900000-0000-0000-0000-000000000001', 'f9f9f9f9-0000-0000-0000-000000000001', 'bkash', 53950, 1),
  ('f9900000-0000-0000-0000-000000000002', 'f9f9f9f9-0000-0000-0000-000000000001', 'cash', 20000, 0);
insert into public.help_calls (restaurant_id, session_id, table_id, type, status, created_at, claimed_at) values
  ('f9f9f9f9-0000-0000-0000-000000000001', 'f9700000-0000-0000-0000-000000000005', 'f9400000-0000-0000-0000-000000000001', 'waiter', 'claimed',
   (select ts from t where k = 'today'), (select ts from t where k = 'today') + interval '90 seconds');

-- sales_summary: today
select is(
  (select concat_ws(':', s->>'revenue', s->>'bills', s->>'averageBill', s->>'orders', s->>'itemsSold', s->>'discounts',
     s->>'serviceCharge', s->>'vat', s->>'unpaidClosed')
   from (select public.sales_summary('f9f9f9f9-0000-0000-0000-000000000001', public.dhaka_today(), public.dhaka_today()) as s) x),
  '103950:1:103950:2:3:10000:9000:4950:1',
  'today: revenue, bills, average, orders and items (rejected left out), discount, service, VAT, closed without payment');
select is(
  public.sales_summary('f9f9f9f9-0000-0000-0000-000000000001', public.dhaka_today(), public.dhaka_today())->'byMethod',
  '[{"amount": 53950, "method": "bkash", "payments": 1}, {"amount": 50000, "method": "cash", "payments": 1}]'::jsonb,
  'split by payment method');
select is(
  public.sales_summary('f9f9f9f9-0000-0000-0000-000000000001', public.dhaka_today(), public.dhaka_today())->'byKind',
  '{"table": {"bills": 1, "revenue": 103950}, "takeaway": {"bills": 0, "revenue": 0}}'::jsonb,
  'split by table and takeaway');
select is(
  (select (s->>'revenue') || ':' || (s->>'bills') || ':' || (s->>'averageBill')
   from (select public.sales_summary('f9f9f9f9-0000-0000-0000-000000000001', public.dhaka_today() - 1, public.dhaka_today()) as s) x),
  '123950:2:61975', 'two days: the average rounds to the poisha');
select is(
  public.sales_summary('f9f9f9f9-0000-0000-0000-000000000002', public.dhaka_today() - 30, public.dhaka_today())->>'revenue',
  '0', 'a restaurant with nothing sold has zeros');

-- daily and monthly
select is(
  public.sales_daily('f9f9f9f9-0000-0000-0000-000000000001', public.dhaka_today() - 2, public.dhaka_today()),
  jsonb_build_array(
    jsonb_build_object('day', public.dhaka_today() - 2, 'revenue', 0, 'bills', 0, 'orders', 0),
    jsonb_build_object('day', public.dhaka_today() - 1, 'revenue', 20000, 'bills', 1, 'orders', 0),
    jsonb_build_object('day', public.dhaka_today(), 'revenue', 103950, 'bills', 1, 'orders', 2)),
  'every day of the range, empty days as zeros');
select is(
  (select jsonb_array_length(m) || ':' || (m->11->>'month') || ':' || (select sum((e->>'revenue')::bigint) from jsonb_array_elements(m) e)
   from (select public.sales_monthly('f9f9f9f9-0000-0000-0000-000000000001', public.dhaka_today(), 12) as m) x),
  '12:' || to_char(public.dhaka_today(), 'YYYY-MM') || ':128950', 'twelve months, the last one this month, every bill counted once');

-- use of the app
select is(
  (select concat_ws(':', u->>'daysActive', u->>'helpCalls', u->>'avgReceiveSeconds', u->>'aiImports', u->>'activeStaff')
   from (select public.app_use_summary('f9f9f9f9-0000-0000-0000-000000000001', public.dhaka_today() - 1, public.dhaka_today()) as u) x),
  '2:1:90:0:1', 'days with an order or a bill, help calls and the average time to receive them, AI imports, staff');

-- admin wrappers
select is(pg_temp.err_of($$ select public.admin_restaurant_stats('f9f9f9f9-0000-0000-0000-000000000001', public.dhaka_today() - 366, public.dhaka_today()) $$),
  '22023:invalid_range', 'at most 366 days');
select is(pg_temp.err_of($$ select public.admin_restaurant_stats('f9f9f9f9-0000-0000-0000-000000000001', public.dhaka_today(), public.dhaka_today() - 1) $$),
  '22023:invalid_range', 'the end is on or after the start');
select is(
  (select (s->'sales'->>'revenue') || ':' || jsonb_array_length(s->'daily') || ':' || jsonb_array_length(s->'monthly') || ':' || (s->'use'->>'helpCalls')
   from (select public.admin_restaurant_stats('f9f9f9f9-0000-0000-0000-000000000001', public.dhaka_today() - 365, public.dhaka_today()) as s) x),
  '128950:366:12:1', 'the stats RPC: sales, every day, 12 months and use, for a 366-day range');
select ok(public.admin_restaurant_stats('f9f9f9f9-0000-0000-0000-0000000000ff', public.dhaka_today(), public.dhaka_today()) is null,
  'an unknown restaurant has no stats');
select is(
  (select (r->>'revenue') || ':' || (r->>'orders') || ':' || (r->>'activeDays') || ':' || (r->>'quiet')
   from jsonb_array_elements(public.admin_compare_restaurants(public.dhaka_today() - 6, public.dhaka_today())) r
   where r->>'id' = 'f9f9f9f9-0000-0000-0000-000000000001')
  || '|' ||
  (select r->>'quiet' from jsonb_array_elements(public.admin_compare_restaurants(public.dhaka_today() - 6, public.dhaka_today())) r
   where r->>'id' = 'f9f9f9f9-0000-0000-0000-000000000002'),
  '123950:2:2:false|true', 'compare: one row per restaurant, quiet when no orders in 7 days');
select is(public.admin_restaurant_detail('f9f9f9f9-0000-0000-0000-000000000001')->'today'->>'revenue', '103950',
  'the restaurant detail''s paid today is the bill total');
select ok((public.admin_overview()->'today'->>'bills')::int >= 1 and (public.admin_overview()->'today'->>'gmv')::bigint >= 103950,
  'the overview''s paid today comes from bills');
select ok(
  not has_function_privilege('authenticated', 'public.sales_summary(uuid, date, date)', 'execute')
    and not has_function_privilege('service_role', 'public.sales_summary(uuid, date, date)', 'execute')
    and has_function_privilege('service_role', 'public.admin_restaurant_stats(uuid, date, date)', 'execute')
    and not has_function_privilege('authenticated', 'public.admin_compare_restaurants(date, date)', 'execute'),
  'sales functions are internal; their admin wrappers are for the server only');

select * from finish();
rollback;
```

- [ ] **Step 4: Run both to see them fail**

Run: `npm run test:db 2>&1 | grep -A3 "subscriptions.test\|sales_stats.test"`
Expected: FAIL (`plan_presets` / `dhaka_today` do not exist).

- [ ] **Step 5: Write `20261205000100_plan_enum.sql`**

```sql
-- Part 8: new plans. In a file of their own: a new enum value cannot be used in the transaction that adds it.
alter type public.restaurant_plan add value if not exists 'trial';
alter type public.restaurant_plan add value if not exists 'starter';
alter type public.restaurant_plan add value if not exists 'standard';
```

- [ ] **Step 6: Write `20261205000110_subscriptions.sql`**

```sql
-- Part 8: subscriptions. Plan presets, periods and payments, the restaurant's copy of its latest period, the
-- state functions (mirrored by src/lib/subscription/state.ts), the order pause, a trial at sign-up, 30 free days
-- for every restaurant that exists at release, and the platform defaults moving into the Trial preset.

create extension if not exists btree_gist with schema extensions;

create type public.subscription_kind as enum ('trial', 'paid', 'complimentary');
create type public.subscription_payment_method as enum ('cash', 'bkash', 'nagad', 'rocket', 'bank_transfer', 'card', 'other');

-- 1. Days and phases (Asia/Dhaka). Ending soon: ends_on − today ≤ 7. Grace: 3 days after. Paused after that.
create function public.dhaka_today() returns date
language sql stable set search_path = '' as $$
  select (now() at time zone 'Asia/Dhaka')::date
$$;

create function public.subscription_phase(p_ends_on date, p_today date) returns text
language sql immutable set search_path = '' as $$
  select case
    when p_ends_on is null then 'none'
    when p_today > p_ends_on + 3 then 'paused'
    when p_today > p_ends_on then 'grace'
    when p_ends_on - p_today <= 7 then 'ending_soon'
    else 'active'
  end
$$;

-- 2. Plan presets: what assigning a plan applies. 'free' is for old rows only and has no preset.
create table public.plan_presets (
  plan public.restaurant_plan primary key check (plan <> 'free'),
  monthly_price bigint check (monthly_price between 1 and 100000000),
  max_tables int not null check (max_tables between 1 and 1000),
  max_staff int not null check (max_staff between 1 and 500),
  max_dishes int not null check (max_dishes between 1 and 5000),
  storage_mb int not null check (storage_mb between 1 and 100000),
  ai_imports_per_month int not null check (ai_imports_per_month between 0 and 1000),
  -- Part 10: whether "Powered by Servdeck" may be removed from QR cards.
  qr_branding_removable boolean not null default false,
  updated_at timestamptz not null default now(),
  constraint plan_presets_price check (
    case plan when 'trial' then monthly_price is null when 'custom' then true else monthly_price is not null end)
);
alter table public.plan_presets enable row level security;
revoke all on public.plan_presets from public, anon, authenticated, service_role;

-- The Trial preset takes over the platform's "default limits for new restaurants".
insert into public.plan_presets (plan, monthly_price, max_tables, max_staff, max_dishes, storage_mb, ai_imports_per_month,
  qr_branding_removable)
select 'trial', null, s.default_max_tables, s.default_max_staff, s.default_max_dishes, s.default_storage_mb,
  s.default_ai_imports_per_month, false
from public.platform_settings s where s.id;
insert into public.plan_presets (plan, monthly_price, max_tables, max_staff, max_dishes, storage_mb, ai_imports_per_month,
  qr_branding_removable)
values
  ('starter', 99900, 10, 5, 150, 100, 0, false),
  ('standard', 199900, 30, 15, 300, 250, 2, false),
  ('pro', 349900, 1000, 100, 2000, 1000, 10, true),
  ('custom', null, 1000, 100, 2000, 1000, 10, true);

alter table public.platform_settings
  add column trial_days int not null default 14 check (trial_days between 1 and 90),
  add column renew_phone text not null default '' check (renew_phone ~ '^[0-9+ -]{0,40}$'),
  add column renew_whatsapp text not null default '' check (renew_whatsapp ~ '^[0-9+ -]{0,40}$'),
  add column renew_bkash text not null default '' check (renew_bkash ~ '^[0-9+ -]{0,40}$');

-- 3. The restaurant: its latest period (kept by the trigger below) and the QR branding switch.
alter table public.restaurants
  alter column plan set default 'trial',
  add column subscription_ends_on date,
  add column subscription_kind public.subscription_kind,
  add column qr_branding_removable boolean not null default false;
-- Restaurant SELECT for staff is column-level (20261130000110). No UPDATE: only admin RPCs and triggers write these.
grant select (subscription_ends_on, subscription_kind, qr_branding_removable) on public.restaurants to authenticated;

-- 4. Periods and payments. A period runs from the start of starts_on to the end of ends_on (Dhaka days).
create table public.subscription_periods (
  id uuid primary key default gen_random_uuid(),
  restaurant_id uuid not null references public.restaurants(id) on delete cascade,
  kind public.subscription_kind not null,
  plan public.restaurant_plan not null,
  starts_on date not null,
  ends_on date not null,
  monthly_price bigint,
  note text check (char_length(note) <= 500),
  created_by uuid, -- the admin's user id; null for sign-up trials and the release period. No foreign key (as the audit log).
  created_at timestamptz not null default now(),
  unique (id, restaurant_id),
  constraint subscription_periods_dates check (ends_on >= starts_on),
  constraint subscription_periods_price check (
    (kind = 'paid') = (monthly_price is not null) and (monthly_price is null or monthly_price between 1 and 100000000)),
  constraint subscription_periods_no_overlap
    exclude using gist (restaurant_id with =, daterange(starts_on, ends_on, '[]') with &&)
);
create index subscription_periods_restaurant_idx on public.subscription_periods (restaurant_id, ends_on desc);

create table public.subscription_payments (
  id uuid primary key default gen_random_uuid(),
  restaurant_id uuid not null references public.restaurants(id) on delete cascade,
  period_id uuid not null,
  amount bigint not null check (amount between 1 and 1000000000),
  method public.subscription_payment_method not null,
  reference text check (reference ~ '^[A-Za-z0-9 ./_-]{1,60}$'),
  paid_on date not null,
  note text check (char_length(note) <= 500),
  recorded_by uuid,
  created_at timestamptz not null default now(),
  -- The RPCs never delete a period that has payments; the cascade is for deleting the whole restaurant.
  foreign key (period_id, restaurant_id) references public.subscription_periods (id, restaurant_id) on delete cascade
);
create index subscription_payments_restaurant_idx on public.subscription_payments (restaurant_id, paid_on desc);
create index subscription_payments_paid_on_idx on public.subscription_payments (paid_on);

alter table public.subscription_periods enable row level security;
alter table public.subscription_payments enable row level security;
revoke all on public.subscription_periods, public.subscription_payments from public, anon, authenticated, service_role;

-- 5. Keep the restaurant's copy of its latest period.
create function public.sync_restaurant_subscription() returns trigger
language plpgsql security definer set search_path = '' as $$
declare
  v_restaurant_id uuid;
begin
  if tg_op = 'DELETE' then
    v_restaurant_id := old.restaurant_id;
  else
    v_restaurant_id := new.restaurant_id;
  end if;
  update public.restaurants r
  set subscription_ends_on = (select max(p.ends_on) from public.subscription_periods p where p.restaurant_id = v_restaurant_id),
      subscription_kind = (select p.kind from public.subscription_periods p where p.restaurant_id = v_restaurant_id
                           order by p.ends_on desc limit 1)
  where r.id = v_restaurant_id;
  return null;
end
$$;
create trigger subscription_periods_sync after insert or update or delete on public.subscription_periods
  for each row execute function public.sync_restaurant_subscription();

-- 6. The pause. A restaurant with no period takes orders.
create function public.subscription_allows_orders(p_restaurant_id uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select coalesce((
    select public.subscription_phase(r.subscription_ends_on, public.dhaka_today()) <> 'paused'
    from public.restaurants r where r.id = p_restaurant_id
  ), true)
$$;

-- Every new order (guest place_order, part 3's place_staff_order and takeaway RPCs) and every new takeaway tab is
-- refused while paused. ordering_paused is what the guest and staff screens already explain; the detail says why.
create function public.refuse_orders_when_paused() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if not public.subscription_allows_orders(new.restaurant_id) then
    raise exception 'ordering_paused' using errcode = 'P0001', detail = 'subscription';
  end if;
  return new;
end
$$;
create trigger orders_subscription_pause before insert on public.orders
  for each row execute function public.refuse_orders_when_paused();
create trigger table_sessions_subscription_pause before insert on public.table_sessions
  for each row when (new.kind = 'takeaway') execute function public.refuse_orders_when_paused();

-- 7. New restaurants: the Trial preset's limits (before insert, replacing the platform defaults) and a trial period.
create or replace function public.apply_default_limits() returns trigger
language plpgsql security definer set search_path = '' as $$
declare
  v public.plan_presets;
begin
  select * into v from public.plan_presets where plan = 'trial';
  if found then
    new.plan := 'trial';
    new.max_tables := v.max_tables;
    new.max_staff := v.max_staff;
    new.max_dishes := v.max_dishes;
    new.storage_mb := v.storage_mb;
    new.ai_imports_per_month := v.ai_imports_per_month;
    new.qr_branding_removable := v.qr_branding_removable;
  end if;
  return new;
end
$$;

create function public.start_signup_trial() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  insert into public.subscription_periods (restaurant_id, kind, plan, starts_on, ends_on)
  select new.id, 'trial', 'trial', public.dhaka_today(), public.dhaka_today() + s.trial_days - 1
  from public.platform_settings s where s.id;
  return null;
end
$$;
create trigger restaurants_start_trial after insert on public.restaurants
  for each row execute function public.start_signup_trial();

-- 8. Release: every restaurant that exists now gets 30 free days from today, so nothing pauses on day one.
insert into public.subscription_periods (restaurant_id, kind, plan, starts_on, ends_on, note)
select r.id, 'complimentary', r.plan, public.dhaka_today(), public.dhaka_today() + 29,
  'Release: 30 days free while subscriptions start'
from public.restaurants r;

revoke execute on function
  public.dhaka_today(),
  public.subscription_phase(date, date),
  public.subscription_allows_orders(uuid),
  public.sync_restaurant_subscription(),
  public.refuse_orders_when_paused(),
  public.start_signup_trial()
from public, anon, authenticated, service_role;

-- 9. Platform settings without the defaults (now the Trial preset). Same bodies as 20261201000230 (read) and
--    20261201000215 (write) apart from the defaults.
create or replace function public.admin_get_settings()
returns jsonb
language sql stable security definer set search_path = '' as $$
  select jsonb_build_object(
    'signupsOpen', s.signups_open,
    'bannerEnabled', s.banner_enabled,
    'bannerTextEn', s.banner_text_en,
    'updatedAt', s.updated_at,
    'ai', (
      select jsonb_build_object(
        'enabled', a.enabled, 'provider', a.provider, 'model', a.model, 'baseUrl', a.base_url,
        'keySaved', a.key_secret_id is not null, 'keyLast4', a.key_last4,
        'keyProvider', a.key_provider, 'keyMismatch', public.ai_key_mismatch(a),
        'updatedAt', a.updated_at)
      from public.ai_settings a where a.id))
  from public.platform_settings s
  where s.id
$$;

drop function public.admin_update_settings(uuid, boolean, boolean, text, int, int, int, int, int, text, inet);
create function public.admin_update_settings(
  p_admin_id uuid, p_signups_open boolean, p_banner_enabled boolean, p_banner_text_en text, p_reason text,
  p_ip inet default null
) returns void
language plpgsql security definer set search_path = '' as $$
declare
  v_admin public.platform_admins;
  v_reason text;
  v_text text := btrim(coalesce(p_banner_text_en, ''));
  v_before jsonb;
begin
  v_admin := public.admin_actor(p_admin_id, true);
  v_reason := public.admin_check_reason(p_reason);
  if p_signups_open is null or p_banner_enabled is null then
    raise exception 'invalid_settings' using errcode = '22023';
  end if;
  if char_length(v_text) > 280 or (p_banner_enabled and v_text = '') then
    raise exception 'invalid_banner' using errcode = '22023';
  end if;
  perform 1 from public.platform_settings where id for update;
  v_before := public.admin_get_settings() - 'updatedAt' - 'ai';
  update public.platform_settings
  set signups_open = p_signups_open, banner_enabled = p_banner_enabled, banner_text_en = v_text, updated_at = now()
  where id;
  perform public.write_admin_audit(v_admin, 'settings_updated', null, null, null, v_reason, v_before,
    public.admin_get_settings() - 'updatedAt' - 'ai', p_ip);
end
$$;
revoke execute on function public.admin_update_settings(uuid, boolean, boolean, text, text, inet) from public, anon, authenticated;
grant execute on function public.admin_update_settings(uuid, boolean, boolean, text, text, inet) to service_role;

alter table public.platform_settings
  drop column default_max_tables,
  drop column default_max_staff,
  drop column default_max_dishes,
  drop column default_storage_mb,
  drop column default_ai_imports_per_month;
```

Before writing section 9, run `grep -n "default_max_tables\|default_ai_imports" supabase/migrations/*.sql` and confirm that, after this file, nothing but the replaced functions referenced those columns. Also confirm part 3's column is `table_sessions.kind` with the value `'takeaway'` (`grep -n "kind" supabase/migrations/20261204*.sql`); if part 3 named it differently, use its name in the trigger's `when` and in `sales_summary`.

- [ ] **Step 7: Write `20261205000120_subscription_rpcs.sql`**

```sql
-- Part 8: what admins and managers do with subscriptions. Admin RPCs follow 20261130000150: the acting admin's
-- id, admin_actor() for the role (owner only for writes), validation, the change and admin_audit_log in one
-- transaction. Every write locks the restaurant row first, so two admins take turns.

-- Internal helpers --------------------------------------------------------------------------------------------
create function public.subscription_period_json(p public.subscription_periods) returns jsonb
language sql stable set search_path = '' as $$
  select jsonb_build_object('id', p.id, 'kind', p.kind, 'plan', p.plan, 'startsOn', p.starts_on, 'endsOn', p.ends_on,
    'monthlyPrice', p.monthly_price, 'note', p.note)
$$;

-- Applies a preset: the plan, the five limits and the QR branding switch. Overrides made later stay until the next
-- plan change.
create function public.apply_plan_preset(p_restaurant_id uuid, p_plan public.restaurant_plan) returns void
language plpgsql security definer set search_path = '' as $$
declare
  v public.plan_presets;
begin
  select * into v from public.plan_presets where plan = p_plan;
  if not found then
    raise exception 'invalid_plan' using errcode = '22023';
  end if;
  update public.restaurants
  set plan = p_plan, max_tables = v.max_tables, max_staff = v.max_staff, max_dishes = v.max_dishes,
      storage_mb = v.storage_mb, ai_imports_per_month = v.ai_imports_per_month,
      qr_branding_removable = v.qr_branding_removable
  where id = p_restaurant_id;
end
$$;

-- One payment, validated: {amount, method, reference?, paidOn?, note?}. paidOn defaults to today; never in the future.
create function public.subscription_payment_insert(p_restaurant_id uuid, p_period_id uuid, p_payment jsonb, p_admin_id uuid)
returns uuid
language plpgsql security definer set search_path = '' as $$
declare
  v_amount bigint;
  v_paid_on date;
  v_method text := p_payment->>'method';
  v_reference text := nullif(btrim(coalesce(p_payment->>'reference', '')), '');
  v_note text := nullif(btrim(coalesce(p_payment->>'note', '')), '');
  v_id uuid;
begin
  begin
    v_amount := (p_payment->>'amount')::bigint;
    v_paid_on := coalesce((p_payment->>'paidOn')::date, public.dhaka_today());
  exception when others then
    raise exception 'invalid_payment' using errcode = '22023';
  end;
  if v_amount is null or v_amount not between 1 and 1000000000
     or v_method is null or v_method not in ('cash', 'bkash', 'nagad', 'rocket', 'bank_transfer', 'card', 'other')
     or (v_reference is not null and v_reference !~ '^[A-Za-z0-9 ./_-]{1,60}$')
     or v_paid_on > public.dhaka_today() or v_paid_on < date '2026-01-01'
     or char_length(coalesce(v_note, '')) > 500 then
    raise exception 'invalid_payment' using errcode = '22023';
  end if;
  insert into public.subscription_payments (restaurant_id, period_id, amount, method, reference, paid_on, note, recorded_by)
  values (p_restaurant_id, p_period_id, v_amount, v_method::public.subscription_payment_method, v_reference, v_paid_on,
    v_note, p_admin_id)
  returning id into v_id;
  return v_id;
end
$$;

revoke execute on function
  public.subscription_period_json(public.subscription_periods),
  public.apply_plan_preset(uuid, public.restaurant_plan),
  public.subscription_payment_insert(uuid, uuid, jsonb, uuid)
from public, anon, authenticated, service_role;

-- Owner: start a trial of N days from today. A trial running today restarts (its end moves); a paid or
-- complimentary period that ends today or later, or anything booked after today, refuses it.
create function public.admin_start_trial(
  p_admin_id uuid, p_restaurant_id uuid, p_days int, p_note text default null, p_ip inet default null
) returns uuid
language plpgsql security definer set search_path = '' as $$
declare
  v_admin public.platform_admins;
  v_today date := public.dhaka_today();
  v_note text := nullif(btrim(coalesce(p_note, '')), '');
  v_current public.subscription_periods;
  v_before jsonb;
  v_id uuid;
begin
  v_admin := public.admin_actor(p_admin_id, true);
  if p_days is null or p_days not between 1 and 90 then
    raise exception 'invalid_days' using errcode = '22023';
  end if;
  if char_length(coalesce(v_note, '')) > 500 then
    raise exception 'invalid_subscription_note' using errcode = '22023';
  end if;
  perform 1 from public.restaurants r where r.id = p_restaurant_id for update;
  if not found then
    raise exception 'restaurant_not_found' using errcode = 'P0002';
  end if;
  if exists (
    select 1 from public.subscription_periods p
    where p.restaurant_id = p_restaurant_id and p.ends_on >= v_today and (p.kind <> 'trial' or p.starts_on > v_today)
  ) then
    raise exception 'period_overlap' using errcode = 'P0001';
  end if;
  select * into v_current from public.subscription_periods p
  where p.restaurant_id = p_restaurant_id and p.starts_on <= v_today and p.ends_on >= v_today;
  if v_current.id is not null then
    v_before := public.subscription_period_json(v_current);
    update public.subscription_periods set ends_on = v_today + p_days - 1, note = coalesce(v_note, note)
    where id = v_current.id
    returning id into v_id;
  else
    insert into public.subscription_periods (restaurant_id, kind, plan, starts_on, ends_on, note, created_by)
    values (p_restaurant_id, 'trial', 'trial', v_today, v_today + p_days - 1, v_note, v_admin.user_id)
    returning id into v_id;
  end if;
  perform public.apply_plan_preset(p_restaurant_id, 'trial');
  perform public.write_admin_audit(v_admin, 'subscription_trial_started', p_restaurant_id, null, null, null, v_before,
    (select public.subscription_period_json(p) from public.subscription_periods p where p.id = v_id), p_ip);
  return v_id;
end
$$;

-- Owner: assign a plan for 1, 3, 6 or 12 months (or to an end date), starting today or the day after the last
-- period ends, optionally with a payment. Starting today cuts the period covering today to end yesterday, or
-- removes it when it started today and has no payments.
create function public.admin_assign_plan(
  p_admin_id uuid, p_restaurant_id uuid, p_plan text, p_kind text, p_starts_on date, p_months int default null,
  p_ends_on date default null, p_monthly_price bigint default null, p_note text default null, p_payment jsonb default null,
  p_ip inet default null
) returns uuid
language plpgsql security definer set search_path = '' as $$
declare
  v_admin public.platform_admins;
  v_today date := public.dhaka_today();
  v_note text := nullif(btrim(coalesce(p_note, '')), '');
  v_price bigint;
  v_last_end date;
  v_ends date;
  v_current public.subscription_periods;
  v_replaced jsonb;
  v_id uuid;
  v_payment_id uuid;
begin
  v_admin := public.admin_actor(p_admin_id, true);
  if p_plan is null or p_plan not in ('starter', 'standard', 'pro', 'custom') then
    raise exception 'invalid_plan' using errcode = '22023';
  end if;
  if p_kind is null or p_kind not in ('paid', 'complimentary') then
    raise exception 'invalid_kind' using errcode = '22023';
  end if;
  if p_kind = 'paid' then
    if p_monthly_price is null or p_monthly_price not between 1 and 100000000 then
      raise exception 'invalid_price' using errcode = '22023';
    end if;
    v_price := p_monthly_price;
  end if;
  if char_length(coalesce(v_note, '')) > 500 then
    raise exception 'invalid_subscription_note' using errcode = '22023';
  end if;
  if (p_months is null) = (p_ends_on is null) or (p_months is not null and p_months not in (1, 3, 6, 12)) then
    raise exception 'invalid_length' using errcode = '22023';
  end if;
  if p_payment is not null and (p_kind <> 'paid' or jsonb_typeof(p_payment) <> 'object') then
    raise exception 'invalid_payment' using errcode = '22023';
  end if;
  perform 1 from public.restaurants r where r.id = p_restaurant_id for update;
  if not found then
    raise exception 'restaurant_not_found' using errcode = 'P0002';
  end if;
  select max(p.ends_on) into v_last_end from public.subscription_periods p where p.restaurant_id = p_restaurant_id;
  if p_starts_on is null
     or not (p_starts_on = v_today or (v_last_end is not null and v_last_end >= v_today and p_starts_on = v_last_end + 1)) then
    raise exception 'invalid_start' using errcode = '22023';
  end if;
  v_ends := case when p_months is not null then (p_starts_on + make_interval(months => p_months))::date - 1 else p_ends_on end;
  if v_ends < p_starts_on or v_ends > p_starts_on + 1830 then
    raise exception 'invalid_length' using errcode = '22023';
  end if;
  if p_starts_on = v_today then
    select * into v_current from public.subscription_periods p
    where p.restaurant_id = p_restaurant_id and p.starts_on <= v_today and p.ends_on >= v_today;
    if v_current.id is not null then
      v_replaced := public.subscription_period_json(v_current);
      if v_current.starts_on < v_today then
        update public.subscription_periods set ends_on = v_today - 1 where id = v_current.id;
      elsif exists (select 1 from public.subscription_payments x where x.period_id = v_current.id) then
        raise exception 'period_overlap' using errcode = 'P0001';
      else
        delete from public.subscription_periods where id = v_current.id;
      end if;
    end if;
  end if;
  begin
    insert into public.subscription_periods (restaurant_id, kind, plan, starts_on, ends_on, monthly_price, note, created_by)
    values (p_restaurant_id, p_kind::public.subscription_kind, p_plan::public.restaurant_plan, p_starts_on, v_ends, v_price,
      v_note, v_admin.user_id)
    returning id into v_id;
  exception when exclusion_violation then
    raise exception 'period_overlap' using errcode = 'P0001';
  end;
  if p_payment is not null then
    v_payment_id := public.subscription_payment_insert(p_restaurant_id, v_id, p_payment, v_admin.user_id);
  end if;
  perform public.apply_plan_preset(p_restaurant_id, p_plan::public.restaurant_plan);
  perform public.write_admin_audit(v_admin, 'subscription_plan_assigned', p_restaurant_id, null, null, null,
    jsonb_build_object('replaced', v_replaced),
    (select public.subscription_period_json(p) from public.subscription_periods p where p.id = v_id)
      || jsonb_build_object('payment', (
        select jsonb_build_object('amount', x.amount, 'method', x.method, 'reference', x.reference)
        from public.subscription_payments x where x.id = v_payment_id)),
    p_ip);
  return v_id;
end
$$;

-- Owner: extend the latest period by days or months, or to a new end date, at any time. When it has already
-- ended, the extension counts from today (the gap is covered). Returns the new end.
create function public.admin_extend_subscription(
  p_admin_id uuid, p_restaurant_id uuid, p_reason text, p_days int default null, p_months int default null,
  p_ends_on date default null, p_ip inet default null
) returns date
language plpgsql security definer set search_path = '' as $$
declare
  v_admin public.platform_admins;
  v_reason text;
  v_today date := public.dhaka_today();
  v_latest public.subscription_periods;
  v_base date;
  v_new date;
begin
  v_admin := public.admin_actor(p_admin_id, true);
  v_reason := public.admin_check_reason(p_reason);
  if num_nonnulls(p_days, p_months, p_ends_on) <> 1
     or (p_days is not null and p_days not between 1 and 366)
     or (p_months is not null and p_months not between 1 and 12) then
    raise exception 'invalid_length' using errcode = '22023';
  end if;
  perform 1 from public.restaurants r where r.id = p_restaurant_id for update;
  if not found then
    raise exception 'restaurant_not_found' using errcode = 'P0002';
  end if;
  select * into v_latest from public.subscription_periods p
  where p.restaurant_id = p_restaurant_id order by p.ends_on desc limit 1;
  if v_latest.id is null then
    raise exception 'no_period' using errcode = 'P0001';
  end if;
  v_base := greatest(v_latest.ends_on, v_today - 1);
  v_new := case
    when p_days is not null then v_base + p_days
    when p_months is not null then (v_base + make_interval(months => p_months))::date
    else p_ends_on
  end;
  if v_new <= v_latest.ends_on or v_new < v_today or v_new > v_today + 1830 then
    raise exception 'invalid_length' using errcode = '22023';
  end if;
  update public.subscription_periods set ends_on = v_new where id = v_latest.id;
  perform public.write_admin_audit(v_admin, 'subscription_extended', p_restaurant_id, null, null, v_reason,
    public.subscription_period_json(v_latest),
    (select public.subscription_period_json(p) from public.subscription_periods p where p.id = v_latest.id), p_ip);
  return v_new;
end
$$;

-- Owner: the period covering today ends today; the expiry rules then apply. Refused while a later period is booked.
create function public.admin_end_subscription(
  p_admin_id uuid, p_restaurant_id uuid, p_reason text, p_ip inet default null
) returns void
language plpgsql security definer set search_path = '' as $$
declare
  v_admin public.platform_admins;
  v_reason text;
  v_today date := public.dhaka_today();
  v_current public.subscription_periods;
begin
  v_admin := public.admin_actor(p_admin_id, true);
  v_reason := public.admin_check_reason(p_reason);
  perform 1 from public.restaurants r where r.id = p_restaurant_id for update;
  if not found then
    raise exception 'restaurant_not_found' using errcode = 'P0002';
  end if;
  select * into v_current from public.subscription_periods p
  where p.restaurant_id = p_restaurant_id and p.starts_on <= v_today and p.ends_on >= v_today;
  if v_current.id is null then
    raise exception 'no_current_period' using errcode = 'P0001';
  end if;
  if exists (select 1 from public.subscription_periods p where p.restaurant_id = p_restaurant_id and p.starts_on > v_today) then
    raise exception 'later_period_exists' using errcode = 'P0001';
  end if;
  update public.subscription_periods set ends_on = v_today where id = v_current.id;
  perform public.write_admin_audit(v_admin, 'subscription_ended', p_restaurant_id, null, null, v_reason,
    public.subscription_period_json(v_current),
    (select public.subscription_period_json(p) from public.subscription_periods p where p.id = v_current.id), p_ip);
end
$$;

-- Owner: record a payment against a period.
create function public.admin_record_subscription_payment(
  p_admin_id uuid, p_period_id uuid, p_amount bigint, p_method text, p_reference text default null,
  p_paid_on date default null, p_note text default null, p_ip inet default null
) returns uuid
language plpgsql security definer set search_path = '' as $$
declare
  v_admin public.platform_admins;
  v_restaurant_id uuid;
  v_id uuid;
begin
  v_admin := public.admin_actor(p_admin_id, true);
  select p.restaurant_id into v_restaurant_id from public.subscription_periods p where p.id = p_period_id;
  if v_restaurant_id is null then
    raise exception 'period_not_found' using errcode = 'P0002';
  end if;
  perform 1 from public.restaurants r where r.id = v_restaurant_id for update;
  v_id := public.subscription_payment_insert(v_restaurant_id, p_period_id,
    jsonb_build_object('amount', p_amount, 'method', p_method, 'reference', p_reference, 'paidOn', p_paid_on, 'note', p_note),
    v_admin.user_id);
  perform public.write_admin_audit(v_admin, 'subscription_payment_recorded', v_restaurant_id, null, null, null, null,
    (select jsonb_build_object('paymentId', x.id, 'periodId', x.period_id, 'amount', x.amount, 'method', x.method,
       'reference', x.reference, 'paidOn', x.paid_on)
     from public.subscription_payments x where x.id = v_id), p_ip);
  return v_id;
end
$$;

-- Owner: correct a payment's amount, method and reference (a reason is required).
create function public.admin_correct_subscription_payment(
  p_admin_id uuid, p_payment_id uuid, p_amount bigint, p_method text, p_reason text, p_reference text default null,
  p_ip inet default null
) returns void
language plpgsql security definer set search_path = '' as $$
declare
  v_admin public.platform_admins;
  v_reason text;
  v_old public.subscription_payments;
  v_reference text := nullif(btrim(coalesce(p_reference, '')), '');
begin
  v_admin := public.admin_actor(p_admin_id, true);
  v_reason := public.admin_check_reason(p_reason);
  select * into v_old from public.subscription_payments where id = p_payment_id for update;
  if not found then
    raise exception 'payment_not_found' using errcode = 'P0002';
  end if;
  if p_amount is null or p_amount not between 1 and 1000000000
     or p_method is null or p_method not in ('cash', 'bkash', 'nagad', 'rocket', 'bank_transfer', 'card', 'other')
     or (v_reference is not null and v_reference !~ '^[A-Za-z0-9 ./_-]{1,60}$') then
    raise exception 'invalid_payment' using errcode = '22023';
  end if;
  update public.subscription_payments
  set amount = p_amount, method = p_method::public.subscription_payment_method, reference = v_reference
  where id = p_payment_id;
  perform public.write_admin_audit(v_admin, 'subscription_payment_corrected', v_old.restaurant_id, null, null, v_reason,
    jsonb_build_object('paymentId', v_old.id, 'amount', v_old.amount, 'method', v_old.method, 'reference', v_old.reference),
    jsonb_build_object('paymentId', v_old.id, 'amount', p_amount, 'method', p_method, 'reference', v_reference), p_ip);
end
$$;

-- Owner: one plan's preset. Restaurants already on the plan keep their limits until a plan is next assigned.
create function public.admin_set_plan_preset(
  p_admin_id uuid, p_plan text, p_max_tables int, p_max_staff int, p_max_dishes int, p_storage_mb int,
  p_ai_imports_per_month int, p_qr_branding_removable boolean, p_reason text, p_monthly_price bigint default null,
  p_ip inet default null
) returns void
language plpgsql security definer set search_path = '' as $$
declare
  v_admin public.platform_admins;
  v_reason text;
  v_before jsonb;
  v_price bigint := p_monthly_price;
begin
  v_admin := public.admin_actor(p_admin_id, true);
  v_reason := public.admin_check_reason(p_reason);
  if p_plan is null or p_plan not in ('trial', 'starter', 'standard', 'pro', 'custom') then
    raise exception 'invalid_plan' using errcode = '22023';
  end if;
  if p_plan = 'trial' then
    v_price := null;
  elsif (v_price is null and p_plan <> 'custom') or (v_price is not null and v_price not between 1 and 100000000) then
    raise exception 'invalid_price' using errcode = '22023';
  end if;
  if coalesce(p_max_tables, 0) not between 1 and 1000 or coalesce(p_max_staff, 0) not between 1 and 500
     or coalesce(p_max_dishes, 0) not between 1 and 5000 or coalesce(p_storage_mb, 0) not between 1 and 100000
     or coalesce(p_ai_imports_per_month, -1) not between 0 and 1000 then
    raise exception 'invalid_limits' using errcode = '22023';
  end if;
  if p_qr_branding_removable is null then
    raise exception 'invalid_branding' using errcode = '22023';
  end if;
  select jsonb_build_object('monthlyPrice', p.monthly_price, 'maxTables', p.max_tables, 'maxStaff', p.max_staff,
    'maxDishes', p.max_dishes, 'storageMb', p.storage_mb, 'aiImportsPerMonth', p.ai_imports_per_month,
    'qrBrandingRemovable', p.qr_branding_removable)
  into v_before
  from public.plan_presets p where p.plan = p_plan::public.restaurant_plan for update;
  update public.plan_presets
  set monthly_price = v_price, max_tables = p_max_tables, max_staff = p_max_staff, max_dishes = p_max_dishes,
      storage_mb = p_storage_mb, ai_imports_per_month = p_ai_imports_per_month,
      qr_branding_removable = p_qr_branding_removable, updated_at = now()
  where plan = p_plan::public.restaurant_plan;
  perform public.write_admin_audit(v_admin, 'plan_preset_updated', null, null, p_plan, v_reason, v_before,
    jsonb_build_object('monthlyPrice', v_price, 'maxTables', p_max_tables, 'maxStaff', p_max_staff,
      'maxDishes', p_max_dishes, 'storageMb', p_storage_mb, 'aiImportsPerMonth', p_ai_imports_per_month,
      'qrBrandingRemovable', p_qr_branding_removable), p_ip);
end
$$;

-- Owner: trial length for new sign-ups and how restaurants reach Servdeck to renew.
create function public.admin_set_subscription_settings(
  p_admin_id uuid, p_trial_days int, p_renew_phone text, p_renew_whatsapp text, p_renew_bkash text, p_reason text,
  p_ip inet default null
) returns void
language plpgsql security definer set search_path = '' as $$
declare
  v_admin public.platform_admins;
  v_reason text;
  v_phone text := btrim(coalesce(p_renew_phone, ''));
  v_whatsapp text := btrim(coalesce(p_renew_whatsapp, ''));
  v_bkash text := btrim(coalesce(p_renew_bkash, ''));
  v_before jsonb;
begin
  v_admin := public.admin_actor(p_admin_id, true);
  v_reason := public.admin_check_reason(p_reason);
  if p_trial_days is null or p_trial_days not between 1 and 90 then
    raise exception 'invalid_trial_days' using errcode = '22023';
  end if;
  if v_phone !~ '^[0-9+ -]{0,40}$' or v_whatsapp !~ '^[0-9+ -]{0,40}$' or v_bkash !~ '^[0-9+ -]{0,40}$' then
    raise exception 'invalid_contact' using errcode = '22023';
  end if;
  select jsonb_build_object('trialDays', s.trial_days, 'renewPhone', s.renew_phone, 'renewWhatsapp', s.renew_whatsapp,
    'renewBkash', s.renew_bkash)
  into v_before
  from public.platform_settings s where s.id for update;
  update public.platform_settings
  set trial_days = p_trial_days, renew_phone = v_phone, renew_whatsapp = v_whatsapp, renew_bkash = v_bkash, updated_at = now()
  where id;
  perform public.write_admin_audit(v_admin, 'subscription_settings_updated', null, null, null, v_reason, v_before,
    jsonb_build_object('trialDays', p_trial_days, 'renewPhone', v_phone, 'renewWhatsapp', v_whatsapp, 'renewBkash', v_bkash),
    p_ip);
end
$$;

-- Reads ------------------------------------------------------------------------------------------------------
create function public.admin_get_plans() returns jsonb
language sql stable security definer set search_path = '' as $$
  select jsonb_build_object(
    'presets', (
      select jsonb_agg(jsonb_build_object(
        'plan', p.plan, 'monthlyPrice', p.monthly_price, 'maxTables', p.max_tables, 'maxStaff', p.max_staff,
        'maxDishes', p.max_dishes, 'storageMb', p.storage_mb, 'aiImportsPerMonth', p.ai_imports_per_month,
        'qrBrandingRemovable', p.qr_branding_removable, 'updatedAt', p.updated_at)
        order by array_position(array['trial', 'starter', 'standard', 'pro', 'custom'], p.plan::text))
      from public.plan_presets p),
    'trialDays', s.trial_days,
    'renewPhone', s.renew_phone,
    'renewWhatsapp', s.renew_whatsapp,
    'renewBkash', s.renew_bkash)
  from public.platform_settings s
  where s.id
$$;

create function public.admin_restaurant_subscription(p_restaurant_id uuid) returns jsonb
language sql stable security definer set search_path = '' as $$
  select jsonb_build_object(
    'restaurantId', r.id, 'name', r.name, 'status', r.status, 'plan', r.plan, 'kind', r.subscription_kind,
    'endsOn', r.subscription_ends_on, 'today', t.today,
    'phase', public.subscription_phase(r.subscription_ends_on, t.today),
    'qrBrandingRemovable', r.qr_branding_removable,
    'limits', jsonb_build_object('maxTables', r.max_tables, 'maxStaff', r.max_staff, 'maxDishes', r.max_dishes,
      'storageMb', r.storage_mb, 'aiImportsPerMonth', r.ai_imports_per_month),
    'periods', coalesce((
      select jsonb_agg(public.subscription_period_json(p) || jsonb_build_object(
        'createdAt', p.created_at, 'createdBy', u.email,
        'paid', coalesce((select sum(x.amount) from public.subscription_payments x where x.period_id = p.id), 0))
        order by p.starts_on desc)
      from public.subscription_periods p
      left join auth.users u on u.id = p.created_by
      where p.restaurant_id = r.id), '[]'::jsonb),
    'payments', coalesce((
      select jsonb_agg(jsonb_build_object(
        'id', x.id, 'periodId', x.period_id, 'amount', x.amount, 'method', x.method, 'reference', x.reference,
        'paidOn', x.paid_on, 'note', x.note, 'recordedBy', u.email, 'createdAt', x.created_at)
        order by x.paid_on desc, x.created_at desc)
      from public.subscription_payments x
      left join auth.users u on u.id = x.recorded_by
      where x.restaurant_id = r.id), '[]'::jsonb))
  from public.restaurants r
  cross join (select public.dhaka_today() as today) t
  where r.id = p_restaurant_id
$$;

-- Managers: their own restaurant's plan, periods and payments (no admin notes), and how to renew.
create function public.get_my_subscription(p_restaurant_id uuid) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
begin
  perform public.acting_staff_id(p_restaurant_id, array['manager']::public.staff_role[]);
  return (
    select jsonb_build_object(
      'plan', r.plan, 'kind', r.subscription_kind, 'endsOn', r.subscription_ends_on, 'today', t.today,
      'phase', public.subscription_phase(r.subscription_ends_on, t.today),
      'periods', coalesce((
        select jsonb_agg(jsonb_build_object('id', p.id, 'kind', p.kind, 'plan', p.plan, 'startsOn', p.starts_on,
          'endsOn', p.ends_on, 'monthlyPrice', p.monthly_price) order by p.starts_on desc)
        from public.subscription_periods p where p.restaurant_id = r.id), '[]'::jsonb),
      'payments', coalesce((
        select jsonb_agg(jsonb_build_object('id', x.id, 'periodId', x.period_id, 'amount', x.amount, 'method', x.method,
          'reference', x.reference, 'paidOn', x.paid_on) order by x.paid_on desc, x.created_at desc)
        from public.subscription_payments x where x.restaurant_id = r.id), '[]'::jsonb),
      'contact', (
        select jsonb_build_object('phone', nullif(s.renew_phone, ''), 'whatsapp', nullif(s.renew_whatsapp, ''),
          'bkash', nullif(s.renew_bkash, ''))
        from public.platform_settings s where s.id))
    from public.restaurants r
    cross join (select public.dhaka_today() as today) t
    where r.id = p_restaurant_id);
end
$$;
revoke execute on function public.get_my_subscription(uuid) from public, anon;
grant execute on function public.get_my_subscription(uuid) to authenticated;

-- Guests: the menu says ordering is paused while the subscription is paused. The function is kept under a new name
-- and wrapped (as 20261201000220 does), so its body is not copied here.
alter function public.get_menu_by_qr(text) rename to get_menu_by_qr_base;
revoke execute on function public.get_menu_by_qr_base(text) from public, anon, authenticated, service_role;
create function public.get_menu_by_qr(p_code text) returns jsonb
language sql stable security definer set search_path = '' as $$
  select case
    when x.m is null then null
    when public.subscription_allows_orders((x.m->'restaurant'->>'id')::uuid) then x.m
    else jsonb_set(x.m, '{restaurant,orderingPaused}', 'true'::jsonb)
  end
  from (select public.get_menu_by_qr_base(p_code) as m) x
$$;
revoke execute on function public.get_menu_by_qr(text) from public;
grant execute on function public.get_menu_by_qr(text) to anon, authenticated;

-- "Limit overrides" keep working with the new plans. Same body as 20261130000150 apart from the plan list.
create or replace function public.admin_set_restaurant_limits(
  p_admin_id uuid, p_restaurant_id uuid, p_plan text, p_max_tables int, p_max_staff int, p_max_dishes int,
  p_storage_mb int, p_ai_imports_per_month int, p_reason text, p_ip inet default null
) returns void
language plpgsql security definer set search_path = '' as $$
declare
  v_admin public.platform_admins;
  v_reason text;
  v_before jsonb;
begin
  v_admin := public.admin_actor(p_admin_id, true);
  v_reason := public.admin_check_reason(p_reason);
  if p_plan is null or p_plan not in ('trial', 'starter', 'standard', 'pro', 'custom', 'free') then
    raise exception 'invalid_plan' using errcode = '22023';
  end if;
  if coalesce(p_max_tables, 0) not between 1 and 1000 or coalesce(p_max_staff, 0) not between 1 and 500
     or coalesce(p_max_dishes, 0) not between 1 and 5000 or coalesce(p_storage_mb, 0) not between 1 and 100000
     or coalesce(p_ai_imports_per_month, -1) not between 0 and 1000 then
    raise exception 'invalid_limits' using errcode = '22023';
  end if;
  select jsonb_build_object('plan', r.plan, 'maxTables', r.max_tables, 'maxStaff', r.max_staff,
    'maxDishes', r.max_dishes, 'storageMb', r.storage_mb, 'aiImportsPerMonth', r.ai_imports_per_month)
  into v_before
  from public.restaurants r where r.id = p_restaurant_id for update;
  if v_before is null then
    raise exception 'restaurant_not_found' using errcode = 'P0002';
  end if;
  update public.restaurants
  set plan = p_plan::public.restaurant_plan, max_tables = p_max_tables, max_staff = p_max_staff,
      max_dishes = p_max_dishes, storage_mb = p_storage_mb, ai_imports_per_month = p_ai_imports_per_month
  where id = p_restaurant_id;
  perform public.write_admin_audit(v_admin, 'restaurant_limits_updated', p_restaurant_id, null, null, v_reason, v_before,
    jsonb_build_object('plan', p_plan, 'maxTables', p_max_tables, 'maxStaff', p_max_staff, 'maxDishes', p_max_dishes,
      'storageMb', p_storage_mb, 'aiImportsPerMonth', p_ai_imports_per_month), p_ip);
end
$$;

revoke execute on function
  public.admin_start_trial(uuid, uuid, int, text, inet),
  public.admin_assign_plan(uuid, uuid, text, text, date, int, date, bigint, text, jsonb, inet),
  public.admin_extend_subscription(uuid, uuid, text, int, int, date, inet),
  public.admin_end_subscription(uuid, uuid, text, inet),
  public.admin_record_subscription_payment(uuid, uuid, bigint, text, text, date, text, inet),
  public.admin_correct_subscription_payment(uuid, uuid, bigint, text, text, text, inet),
  public.admin_set_plan_preset(uuid, text, int, int, int, int, int, boolean, text, bigint, inet),
  public.admin_set_subscription_settings(uuid, int, text, text, text, text, inet),
  public.admin_get_plans(),
  public.admin_restaurant_subscription(uuid)
from public, anon, authenticated;
grant execute on function
  public.admin_start_trial(uuid, uuid, int, text, inet),
  public.admin_assign_plan(uuid, uuid, text, text, date, int, date, bigint, text, jsonb, inet),
  public.admin_extend_subscription(uuid, uuid, text, int, int, date, inet),
  public.admin_end_subscription(uuid, uuid, text, inet),
  public.admin_record_subscription_payment(uuid, uuid, bigint, text, text, date, text, inet),
  public.admin_correct_subscription_payment(uuid, uuid, bigint, text, text, text, inet),
  public.admin_set_plan_preset(uuid, text, int, int, int, int, int, boolean, text, bigint, inet),
  public.admin_set_subscription_settings(uuid, int, text, text, text, text, inet),
  public.admin_get_plans(),
  public.admin_restaurant_subscription(uuid)
to service_role;
```

Before the `alter function ... rename`, check whether part 3 replaced `get_menu_by_qr` or added another guest menu read for the counter QR (`grep -n "function public.get_.*menu\|orderingPaused" supabase/migrations/20261204*.sql`). For each other guest read that returns `restaurant.orderingPaused` (or `orderingPaused` at the top level), wrap it the same way under `<name>_base` with the same argument list, the restaurant id taken from where that function returns it, and the same grants as its latest definition.

- [ ] **Step 8: Write `20261205000130_sales_stats.sql`**

```sql
-- Part 8: sales figures for one restaurant and a Dhaka date range (both days included), shared with part 6's
-- manager reports. Revenue is bill totals by paid_at; orders and items by placed_at (rejected left out). Internal:
-- part 8 reaches them through the admin wrappers below; part 6 will wrap them for managers.

create function public.sales_summary(p_restaurant_id uuid, p_from date, p_to date) returns jsonb
language sql stable security definer set search_path = '' as $$
  with bounds as (
    select p_from::timestamp at time zone 'Asia/Dhaka' as t0, (p_to + 1)::timestamp at time zone 'Asia/Dhaka' as t1
  ),
  b as (
    select x.id, x.total, x.discount_amount, x.service_amount, x.vat_amount, coalesce(s.kind::text, 'table') as tab_kind
    from public.bills x
    join public.table_sessions s on s.id = x.session_id
    cross join bounds
    where x.restaurant_id = p_restaurant_id and x.paid_at >= bounds.t0 and x.paid_at < bounds.t1
  ),
  o as (
    select o.id
    from public.orders o cross join bounds
    where o.restaurant_id = p_restaurant_id and o.placed_at >= bounds.t0 and o.placed_at < bounds.t1 and o.status <> 'rejected'
  )
  select jsonb_build_object(
    'revenue', coalesce((select sum(b.total) from b), 0),
    'bills', (select count(*) from b),
    'averageBill', (select case when count(*) = 0 then 0 else round(sum(b.total)::numeric / count(*))::bigint end from b),
    'orders', (select count(*) from o),
    'itemsSold', coalesce((select sum(i.qty) from public.order_items i join o on o.id = i.order_id), 0),
    'discounts', coalesce((select sum(b.discount_amount) from b), 0),
    'serviceCharge', coalesce((select sum(b.service_amount) from b), 0),
    'vat', coalesce((select sum(b.vat_amount) from b), 0),
    'unpaidClosed', (
      select count(*) from public.table_sessions s cross join bounds
      where s.restaurant_id = p_restaurant_id and s.status = 'closed' and not s.paid
        and s.closed_at >= bounds.t0 and s.closed_at < bounds.t1),
    'byKind', jsonb_build_object(
      'table', jsonb_build_object('revenue', coalesce((select sum(b.total) from b where b.tab_kind = 'table'), 0),
        'bills', (select count(*) from b where b.tab_kind = 'table')),
      'takeaway', jsonb_build_object('revenue', coalesce((select sum(b.total) from b where b.tab_kind = 'takeaway'), 0),
        'bills', (select count(*) from b where b.tab_kind = 'takeaway'))),
    'byMethod', coalesce((
      select jsonb_agg(jsonb_build_object('method', m.method, 'amount', m.amount, 'payments', m.n) order by m.amount desc, m.method)
      from (
        select p.method, sum(p.amount) as amount, count(*) as n
        from public.bill_payments p join b on b.id = p.bill_id
        group by p.method
      ) m), '[]'::jsonb)
  )
$$;

-- Every day of the range, with zeros on empty days.
create function public.sales_daily(p_restaurant_id uuid, p_from date, p_to date) returns jsonb
language sql stable security definer set search_path = '' as $$
  select coalesce(jsonb_agg(jsonb_build_object(
    'day', d.day, 'revenue', coalesce(b.revenue, 0), 'bills', coalesce(b.bills, 0), 'orders', coalesce(o.orders, 0))
    order by d.day), '[]'::jsonb)
  from (select p_from + g as day from generate_series(0, p_to - p_from) g) d
  left join (
    select (x.paid_at at time zone 'Asia/Dhaka')::date as day, sum(x.total) as revenue, count(*) as bills
    from public.bills x
    where x.restaurant_id = p_restaurant_id
      and x.paid_at >= p_from::timestamp at time zone 'Asia/Dhaka'
      and x.paid_at < (p_to + 1)::timestamp at time zone 'Asia/Dhaka'
    group by 1
  ) b on b.day = d.day
  left join (
    select (x.placed_at at time zone 'Asia/Dhaka')::date as day, count(*) as orders
    from public.orders x
    where x.restaurant_id = p_restaurant_id and x.status <> 'rejected'
      and x.placed_at >= p_from::timestamp at time zone 'Asia/Dhaka'
      and x.placed_at < (p_to + 1)::timestamp at time zone 'Asia/Dhaka'
    group by 1
  ) o on o.day = d.day
$$;

-- p_months calendar months ending with p_until's month ('YYYY-MM'), oldest first.
create function public.sales_monthly(p_restaurant_id uuid, p_until date, p_months int) returns jsonb
language sql stable security definer set search_path = '' as $$
  with s as (
    select date_trunc('month', p_until::timestamp)::date as m0, greatest(coalesce(p_months, 12), 1) as n
  ),
  months as (
    select (s.m0 - make_interval(months => g))::date as month from s, generate_series(0, s.n - 1) g
  ),
  bounds as (
    select (select min(month) from months)::timestamp at time zone 'Asia/Dhaka' as t0,
      (p_until + 1)::timestamp at time zone 'Asia/Dhaka' as t1
  )
  select coalesce(jsonb_agg(jsonb_build_object(
    'month', to_char(m.month, 'YYYY-MM'), 'revenue', coalesce(b.revenue, 0), 'bills', coalesce(b.bills, 0),
    'orders', coalesce(o.orders, 0)) order by m.month), '[]'::jsonb)
  from months m
  left join (
    select date_trunc('month', x.paid_at at time zone 'Asia/Dhaka')::date as month, sum(x.total) as revenue, count(*) as bills
    from public.bills x cross join bounds
    where x.restaurant_id = p_restaurant_id and x.paid_at >= bounds.t0 and x.paid_at < bounds.t1
    group by 1
  ) b on b.month = m.month
  left join (
    select date_trunc('month', x.placed_at at time zone 'Asia/Dhaka')::date as month, count(*) as orders
    from public.orders x cross join bounds
    where x.restaurant_id = p_restaurant_id and x.status <> 'rejected' and x.placed_at >= bounds.t0 and x.placed_at < bounds.t1
    group by 1
  ) o on o.month = m.month
$$;

-- "Use of the app" from the data that exists before part 9. PART 9 EXTENSION POINT: part 9 replaces this function
-- (same signature) and adds its keys (active staff per day, sign-ins, guest visits, prints, features used, last
-- activity); keep every key below.
create function public.app_use_summary(p_restaurant_id uuid, p_from date, p_to date) returns jsonb
language sql stable security definer set search_path = '' as $$
  with bounds as (
    select p_from::timestamp at time zone 'Asia/Dhaka' as t0, (p_to + 1)::timestamp at time zone 'Asia/Dhaka' as t1
  ),
  calls as (
    select c.created_at, c.claimed_at
    from public.help_calls c cross join bounds
    where c.restaurant_id = p_restaurant_id and c.created_at >= bounds.t0 and c.created_at < bounds.t1
  )
  select jsonb_build_object(
    'daysActive', (
      select count(*) from (
        select (o.placed_at at time zone 'Asia/Dhaka')::date
        from public.orders o cross join bounds
        where o.restaurant_id = p_restaurant_id and o.placed_at >= bounds.t0 and o.placed_at < bounds.t1
        union
        select (x.paid_at at time zone 'Asia/Dhaka')::date
        from public.bills x cross join bounds
        where x.restaurant_id = p_restaurant_id and x.paid_at >= bounds.t0 and x.paid_at < bounds.t1
      ) d),
    'helpCalls', (select count(*) from calls),
    'avgReceiveSeconds', (
      select round(avg(extract(epoch from (c.claimed_at - c.created_at))))::int from calls c where c.claimed_at is not null),
    'aiImports', (
      select count(*) from public.menu_imports m cross join bounds
      where m.restaurant_id = p_restaurant_id and m.created_at >= bounds.t0 and m.created_at < bounds.t1
        and (m.status <> 'failed' or m.input_tokens is not null)),
    'activeStaff', (select count(*) from public.staff s where s.restaurant_id = p_restaurant_id and s.active),
    'lastOrderAt', (select max(o.placed_at) from public.orders o where o.restaurant_id = p_restaurant_id)
  )
$$;

revoke execute on function
  public.sales_summary(uuid, date, date),
  public.sales_daily(uuid, date, date),
  public.sales_monthly(uuid, date, int),
  public.app_use_summary(uuid, date, date)
from public, anon, authenticated, service_role;

-- Admin: one restaurant's stats for a range of at most 366 days. Null for an unknown restaurant.
create function public.admin_restaurant_stats(p_restaurant_id uuid, p_from date, p_to date) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
begin
  if p_from is null or p_to is null or p_to < p_from or p_to - p_from > 365 then
    raise exception 'invalid_range' using errcode = '22023';
  end if;
  return (
    select jsonb_build_object(
      'restaurantId', r.id, 'name', r.name, 'from', p_from, 'to', p_to,
      'sales', public.sales_summary(r.id, p_from, p_to),
      'daily', public.sales_daily(r.id, p_from, p_to),
      'monthly', public.sales_monthly(r.id, p_to, 12),
      'use', public.app_use_summary(r.id, p_from, p_to))
    from public.restaurants r
    where r.id = p_restaurant_id);
end
$$;

-- Admin: every restaurant that is not closed, side by side. quiet = active and no order in the last 7 days.
create function public.admin_compare_restaurants(p_from date, p_to date) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare
  v_t0 timestamptz;
  v_t1 timestamptz;
  v_today date := public.dhaka_today();
begin
  if p_from is null or p_to is null or p_to < p_from or p_to - p_from > 365 then
    raise exception 'invalid_range' using errcode = '22023';
  end if;
  v_t0 := p_from::timestamp at time zone 'Asia/Dhaka';
  v_t1 := (p_to + 1)::timestamp at time zone 'Asia/Dhaka';
  return coalesce((
    select jsonb_agg(jsonb_build_object(
      'id', r.id, 'name', r.name, 'status', r.status, 'plan', r.plan, 'kind', r.subscription_kind,
      'endsOn', r.subscription_ends_on, 'phase', public.subscription_phase(r.subscription_ends_on, v_today),
      'revenue', coalesce(b.revenue, 0), 'bills', coalesce(b.bills, 0), 'orders', coalesce(o.orders, 0),
      'activeDays', coalesce(d.days, 0),
      'lastActivityAt', greatest(r.created_at, l.last_order),
      'quiet', r.status = 'active' and (l.last_order is null or l.last_order < now() - interval '7 days')
    ) order by lower(r.name), r.id)
    from public.restaurants r
    left join (
      select x.restaurant_id, sum(x.total) as revenue, count(*) as bills
      from public.bills x where x.paid_at >= v_t0 and x.paid_at < v_t1 group by 1
    ) b on b.restaurant_id = r.id
    left join (
      select x.restaurant_id, count(*) as orders
      from public.orders x where x.placed_at >= v_t0 and x.placed_at < v_t1 and x.status <> 'rejected' group by 1
    ) o on o.restaurant_id = r.id
    left join (
      select u.restaurant_id, count(distinct u.day) as days
      from (
        select x.restaurant_id, (x.placed_at at time zone 'Asia/Dhaka')::date as day
        from public.orders x where x.placed_at >= v_t0 and x.placed_at < v_t1
        union all
        select x.restaurant_id, (x.paid_at at time zone 'Asia/Dhaka')::date
        from public.bills x where x.paid_at >= v_t0 and x.paid_at < v_t1
      ) u
      group by 1
    ) d on d.restaurant_id = r.id
    left join (
      select x.restaurant_id, max(x.placed_at) as last_order from public.orders x group by 1
    ) l on l.restaurant_id = r.id
    where r.status <> 'closed'
  ), '[]'::jsonb);
end
$$;

revoke execute on function
  public.admin_restaurant_stats(uuid, date, date),
  public.admin_compare_restaurants(date, date)
from public, anon, authenticated;
grant execute on function
  public.admin_restaurant_stats(uuid, date, date),
  public.admin_compare_restaurants(date, date)
to service_role;
```

Note for the reviewer: `bill_payments.amount` is each payment's share of the bill (cash change is stored separately), so `byMethod` adds up to `revenue`.

- [ ] **Step 9: Write `20261205000140_admin_lists_and_overview.sql`**

```sql
-- Part 8: the restaurant list shows the subscription (state, end date; filters; sort by end date) and counts revenue
-- from bills; the overview's money comes from bills and gains a subscriptions section; the restaurant detail's
-- "Paid today" comes from bills. p_subscription is added LAST so existing positional calls keep working.

drop function public.admin_list_restaurants(text, text, text, text, text, int, int);
create function public.admin_list_restaurants(
  p_search text default null, p_phone text default null, p_status text default null, p_plan text default null,
  p_sort text default 'signup', p_page int default 1, p_page_size int default 25, p_subscription text default null
) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare
  v_sort text := coalesce(p_sort, 'signup');
  v_page int := greatest(coalesce(p_page, 1), 1);
  v_size int := least(greatest(coalesce(p_page_size, 25), 1), 5000);
  v_pattern text;
  v_today date := public.dhaka_today();
begin
  if v_sort not in ('signup', 'activity', 'orders', 'name', 'ends') then
    raise exception 'invalid_sort' using errcode = '22023';
  end if;
  if p_status is not null and p_status not in ('active', 'suspended', 'closed') then
    raise exception 'invalid_status' using errcode = '22023';
  end if;
  if p_plan is not null and p_plan not in ('trial', 'starter', 'standard', 'pro', 'custom', 'free') then
    raise exception 'invalid_plan' using errcode = '22023';
  end if;
  if p_subscription is not null and p_subscription not in ('trial', 'ending', 'grace', 'paused', 'paid') then
    raise exception 'invalid_subscription_filter' using errcode = '22023';
  end if;
  if nullif(btrim(coalesce(p_search, '')), '') is not null then
    -- % and _ typed in the search are literal characters, not wildcards.
    v_pattern := '%' || replace(replace(replace(btrim(p_search), '\', '\\'), '%', '\%'), '_', '\_') || '%';
  end if;

  return (
    with base as (
      select r.id, r.name, r.slug, r.status, r.plan, r.created_at, r.subscription_ends_on, r.subscription_kind,
        public.subscription_phase(r.subscription_ends_on, v_today) as phase,
        o.name as owner_name, u.email as owner_email
      from public.restaurants r
      left join public.staff o on o.restaurant_id = r.id and o.is_owner
      left join auth.users u on u.id = o.user_id
      where (p_status is null or r.status::text = p_status)
        and (p_plan is null or r.plan::text = p_plan)
        and (v_pattern is null
             or r.name ilike v_pattern
             or u.email ilike v_pattern
             or (p_phone is not null
                 and exists (select 1 from public.staff p where p.restaurant_id = r.id and p.phone = p_phone)))
    ),
    matched as (
      select b.* from base b
      where p_subscription is null
         or (p_subscription = 'trial' and b.subscription_kind = 'trial' and b.phase in ('active', 'ending_soon'))
         or (p_subscription = 'paid' and b.subscription_kind = 'paid' and b.phase in ('active', 'ending_soon'))
         or (p_subscription = 'ending' and b.phase = 'ending_soon')
         or (p_subscription = 'grace' and b.phase = 'grace')
         or (p_subscription = 'paused' and b.phase = 'paused')
    ),
    keyed as (
      select m.*,
        case when v_sort = 'name' then lower(m.name) end as k_name,
        case when v_sort = 'signup' then m.created_at end as k_signup,
        case when v_sort = 'activity' then greatest(m.created_at,
          (select max(x.placed_at) from public.orders x where x.restaurant_id = m.id)) end as k_activity,
        case when v_sort = 'orders' then (
          select count(*) from public.orders x
          where x.restaurant_id = m.id and x.placed_at >= now() - interval '7 days' and x.status <> 'rejected') end as k_orders,
        case when v_sort = 'ends' then m.subscription_ends_on end as k_ends
      from matched m
    ),
    ranked as (
      select k.*, row_number() over (
        order by k.k_name, k.k_signup desc, k.k_activity desc nulls last, k.k_orders desc, k.k_ends asc nulls last,
          k.created_at desc, k.id
      ) as ord
      from keyed k
    )
    select jsonb_build_object(
      'total', (select count(*) from matched),
      'page', v_page,
      'pageSize', v_size,
      'rows', coalesce((
        select jsonb_agg(jsonb_build_object(
          'id', p.id, 'name', p.name, 'slug', p.slug, 'status', p.status, 'plan', p.plan, 'createdAt', p.created_at,
          'ownerName', p.owner_name, 'ownerEmail', p.owner_email,
          'kind', p.subscription_kind, 'endsOn', p.subscription_ends_on, 'phase', p.phase,
          'tables', (select count(*) from public.tables t where t.restaurant_id = p.id and t.active),
          'staff', (select count(*) from public.staff s where s.restaurant_id = p.id and s.active),
          'orders7d', (select count(*) from public.orders x
                       where x.restaurant_id = p.id and x.placed_at >= now() - interval '7 days' and x.status <> 'rejected'),
          'revenue30d', (select coalesce(sum(x.total), 0) from public.bills x
                         where x.restaurant_id = p.id and x.paid_at >= now() - interval '30 days'),
          'lastActivityAt', greatest(p.created_at,
                              (select max(x.placed_at) from public.orders x where x.restaurant_id = p.id))
        ) order by p.ord)
        from ranked p
        where p.ord > (v_page - 1) * v_size and p.ord <= v_page * v_size
      ), '[]'::jsonb)
    )
  );
end
$$;
revoke execute on function public.admin_list_restaurants(text, text, text, text, text, int, int, text) from public, anon, authenticated;
grant execute on function public.admin_list_restaurants(text, text, text, text, text, int, int, text) to service_role;

-- Overview: same base (20261130000140, wrapped by 20261201000220), with money from bills and the subscriptions
-- section. MRR = monthly prices of paid periods covering today at restaurants that are not closed.
create or replace function public.admin_overview() returns jsonb
language sql stable security definer set search_path = '' as $$
  with t as (select public.dhaka_today() as today),
  bounds as (
    select t.today::timestamp at time zone 'Asia/Dhaka' as day_start,
      (t.today - 29)::timestamp at time zone 'Asia/Dhaka' as month_start,
      date_trunc('month', t.today::timestamp)::date as m0
    from t
  ),
  bl as (select x.total, x.paid_at from public.bills x cross join bounds where x.paid_at >= bounds.month_start),
  subs as (
    select r.id, r.name, r.status, r.subscription_kind as kind, r.subscription_ends_on as ends_on,
      public.subscription_phase(r.subscription_ends_on, t.today) as phase
    from public.restaurants r cross join t
    where r.status = 'active'
  )
  select x.o || jsonb_build_object(
    'today', (x.o->'today') || jsonb_build_object(
      'gmv', (select coalesce(sum(bl.total), 0) from bl where bl.paid_at >= bounds.day_start),
      'bills', (select count(*) from bl where bl.paid_at >= bounds.day_start)),
    'last30Days', (x.o->'last30Days') || jsonb_build_object(
      'gmv', (select coalesce(sum(bl.total), 0) from bl),
      'bills', (select count(*) from bl)),
    'aiImportsThisMonth', public.ai_imports_this_month(null),
    'subscriptions', jsonb_build_object(
      'byPhase', (select jsonb_build_object(
        'active', count(*) filter (where s.phase = 'active'),
        'endingSoon', count(*) filter (where s.phase = 'ending_soon'),
        'grace', count(*) filter (where s.phase = 'grace'),
        'paused', count(*) filter (where s.phase = 'paused'),
        'none', count(*) filter (where s.phase = 'none'),
        'trial', count(*) filter (where s.kind = 'trial' and s.phase in ('active', 'ending_soon'))) from subs s),
      'mrr', (select coalesce(sum(p.monthly_price), 0) from public.subscription_periods p
              join public.restaurants r on r.id = p.restaurant_id cross join t
              where r.status <> 'closed' and p.kind = 'paid' and p.starts_on <= t.today and p.ends_on >= t.today),
      'collectedThisMonth', (select coalesce(sum(p.amount), 0) from public.subscription_payments p where p.paid_on >= bounds.m0),
      'collectedLastMonth', (select coalesce(sum(p.amount), 0) from public.subscription_payments p
                             where p.paid_on >= (bounds.m0 - interval '1 month')::date and p.paid_on < bounds.m0),
      'trialsEndingThisWeek', coalesce((
        select jsonb_agg(jsonb_build_object('restaurantId', s.id, 'name', s.name, 'endsOn', s.ends_on) order by s.ends_on, s.name)
        from subs s cross join t
        where s.kind = 'trial' and s.ends_on between t.today and t.today + 6), '[]'::jsonb),
      'needsRenewal', coalesce((
        select jsonb_agg(jsonb_build_object('restaurantId', s.id, 'name', s.name, 'phase', s.phase, 'endsOn', s.ends_on)
          order by s.ends_on, s.name)
        from (select * from subs where phase in ('grace', 'paused') order by ends_on limit 25) s), '[]'::jsonb)))
  from (select public.admin_overview_base() as o) x
  cross join bounds
$$;

-- Restaurant detail: "Paid today" from bills, and the subscription summary for the header.
create or replace function public.admin_restaurant_detail(p_restaurant_id uuid) returns jsonb
language sql stable security definer set search_path = '' as $$
  select x.d || jsonb_build_object(
    'aiImportsThisMonth', public.ai_imports_this_month(p_restaurant_id),
    'today', (x.d->'today') || jsonb_build_object('revenue',
      (public.sales_summary(p_restaurant_id, public.dhaka_today(), public.dhaka_today())->'revenue')),
    'subscription', (
      select jsonb_build_object('kind', r.subscription_kind, 'endsOn', r.subscription_ends_on,
        'phase', public.subscription_phase(r.subscription_ends_on, public.dhaka_today()),
        'qrBrandingRemovable', r.qr_branding_removable)
      from public.restaurants r where r.id = p_restaurant_id))
  from (select public.admin_restaurant_detail_base(p_restaurant_id) as d) x
  where x.d is not null
$$;
```

(`create or replace` keeps the grants of `admin_overview()` and `admin_restaurant_detail(uuid)` from 20261201000220.)

- [ ] **Step 10: Update the existing pgTAP files**

`supabase/tests/admin_schema.test.sql` — the known-settings block and the first assertion:

```sql
-- Known settings for this run (the dev database is shared with e2e runs).
update public.platform_settings set signups_open = true, banner_enabled = false, banner_text_en = '';
update public.plan_presets set max_tables = 7, storage_mb = 50 where plan = 'trial';
```

```sql
select is(
  (select plan::text || ':' || max_tables || ':' || storage_mb from public.restaurants
   where id = 'a6a6a6a6-0000-0000-0000-000000000001'),
  'trial:7:50', 'a new restaurant starts on Trial with the Trial preset limits');
```

`supabase/tests/admin_read_rpc.test.sql`:
- line 6 becomes `update public.plan_presets set max_tables = 30 where plan = 'trial';`
- after the `orders` fixture insert, add the bill the paid tab would now have:

```sql
insert into public.bills (restaurant_id, session_id, request_id, bill_no, subtotal, total) values
  ('d6d6d6d6-0000-0000-0000-000000000001', 'd6e00000-0000-0000-0000-000000000001', 'd6f00000-0000-0000-0000-0000000000b1', 1, 25000, 25000);
```

- both privilege checks name the new list signature: `'public.admin_list_restaurants(text, text, text, text, text, int, int, text)'`.

`supabase/tests/admin_write_rpc.test.sql`:
- the support call (line ~73): `public.admin_update_settings('e6000000-0000-0000-0000-0000000000a2', false, false, '', 'Support trying')`
- the banner check: `public.admin_update_settings('e6000000-0000-0000-0000-0000000000a1', true, true, '   ', 'Announce maintenance')`
- the "default limits stay in range" assertion becomes `select hasnt_column('public', 'platform_settings', 'default_storage_mb', 'defaults for new restaurants are the Trial preset now');` (same plan count)
- the owner change: `public.admin_update_settings('e6000000-0000-0000-0000-0000000000a1', false, true, 'Maintenance tonight at 11 pm', 'Spam sign-ups this morning')`
- the result check:

```sql
select is(
  public.get_public_settings(),
  '{"signupsOpen": false, "banner": "Maintenance tonight at 11 pm"}'::jsonb,
  'sign-ups close and the banner shows');
```

- the privilege check names `'public.admin_update_settings(uuid, boolean, boolean, text, text, inet)'`.

- [ ] **Step 11: Apply, regenerate types and run the database tests**

```bash
npm run db:push
npm run db:types
npx prettier --write src/lib/supabase/database.types.ts
npm run test:db 2>&1 | tail -5
```

Expected: `RESULT: PASS`. If another existing pgTAP file fails because it expected Free-plan defaults or counted paid tabs without bills, fix that file's fixtures the same way as above (set the Trial preset; add the bill) — never change the migrations to suit an old fixture.

- [ ] **Step 12: Keep the app compiling after the settings change**

`src/lib/admin/schemas.ts`: `PLANS` becomes `["trial", "starter", "standard", "pro", "custom", "free"] as const` and `platformSettingsSchema` drops `defaults: limitsSchema,` (keep `limitsSchema`; the detail schema uses it). In the same file, `restaurantRowSchema` gains:

```ts
  kind: z.enum(["trial", "paid", "complimentary"]).nullable(),
  endsOn: z.string().nullable(),
  phase: z.enum(["active", "ending_soon", "grace", "paused", "none"]),
```

and `totalsSchema` gains `bills: count,`; `restaurantDetailSchema` gains:

```ts
  subscription: z.object({
    kind: z.enum(["trial", "paid", "complimentary"]).nullable(),
    endsOn: z.string().nullable(),
    phase: z.enum(["active", "ending_soon", "grace", "paused", "none"]),
    qrBrandingRemovable: z.boolean(),
  }),
```

`src/lib/admin/format.ts`: `PLAN_LABEL` becomes `{ trial: 'Trial', starter: 'Starter', standard: 'Standard', pro: 'Pro', custom: 'Custom', free: 'Free (old)' }`.

`src/lib/admin/errors.ts`: `invalid_plan: 'Choose a plan.'`.

`src/lib/admin/forms.ts`: `settingsFormSchema` loses `...limits,` (the `limits` object stays for `limitsFormSchema`).

`src/app/admin/(panel)/settings/actions.ts` — `updatePlatformSettings` parses without `...limitFields(form)` and calls:

```ts
  const { error } = await createAdminClient().rpc('admin_update_settings', {
    p_admin_id: gate.admin.userId,
    p_signups_open: s.signupsOpen,
    p_banner_enabled: s.bannerEnabled,
    p_banner_text_en: s.bannerTextEn,
    p_reason: s.reason,
    p_ip: await requestIp(),
  })
```

(drop `limitFields` from its import; its doc comment becomes "Owner admins: the sign-ups switch and the staff banner.").

`src/app/admin/(panel)/settings/page.tsx`: remove `LIMIT_FIELDS`, the "Default limits for new restaurants (Free plan)" fieldset and the `Field` import if unused; the section description becomes "Sign-ups and the staff announcement banner. Limits for new restaurants are the Trial plan's, under Plans." and add, after the section header text, `<Link href="/admin/settings/plans" className="text-sm font-medium text-brand hover:underline">Plans and prices</Link>` (import `Link` from `next/link`).

`e2e/admin-helpers.ts` — `restorePlatformSettings` no longer reads defaults:

```ts
/** Reopens sign-ups and turns the banner off (runs in afterAll of settings specs). */
export async function restorePlatformSettings(owner: SeededAdmin) {
  const { error } = await serviceClient().rpc('admin_update_settings', {
    p_admin_id: owner.userId,
    p_signups_open: true,
    p_banner_enabled: false,
    p_banner_text_en: '',
    p_reason: 'e2e cleanup',
  })
  if (error) throw error
}
```

Unit tests: in `tests/unit/admin-settings-actions.test.ts` remove the five limit fields from `FIELDS`, rename the test to `'closes sign-ups and saves the banner'` and drop the five `p_default_*` keys from the expected call; in `tests/unit/admin-forms.test.ts` remove the five limit keys from the settings `base`; in `tests/unit/admin-schemas.test.ts` remove the two `defaults: {...}` properties and add `bills: 0` to every totals object and `kind: null, endsOn: null, phase: 'none'` to every restaurant row and `subscription: { kind: null, endsOn: null, phase: 'none', qrBrandingRemovable: false }` to every detail object those tests parse (run the file to find them).

In `src/app/admin/(panel)/page.tsx` the `TotalsCard` average becomes `['Average bill', formatTaka(averageOrder(totals.gmv, totals.bills))]` (Task 5 adds the rest of the overview).

- [ ] **Step 13: Run everything that could have moved**

```bash
npx tsc --noEmit -p .
npx vitest run
npx eslint src tests e2e
```

Expected: no `tsc` output; all unit tests pass; eslint clean.

- [ ] **Step 14: Commit**

```bash
git add supabase/migrations/20261205000100_plan_enum.sql supabase/migrations/20261205000110_subscriptions.sql supabase/migrations/20261205000120_subscription_rpcs.sql supabase/migrations/20261205000130_sales_stats.sql supabase/migrations/20261205000140_admin_lists_and_overview.sql supabase/tests/subscriptions.test.sql supabase/tests/sales_stats.test.sql supabase/tests/admin_schema.test.sql supabase/tests/admin_read_rpc.test.sql supabase/tests/admin_write_rpc.test.sql src/lib/supabase/database.types.ts src/lib/admin/schemas.ts src/lib/admin/format.ts src/lib/admin/errors.ts src/lib/admin/forms.ts "src/app/admin/(panel)/settings/actions.ts" "src/app/admin/(panel)/settings/page.tsx" "src/app/admin/(panel)/page.tsx" e2e/admin-helpers.ts tests/unit/admin-settings-actions.test.ts tests/unit/admin-forms.test.ts tests/unit/admin-schemas.test.ts
git commit -m "feat: subscriptions in the database: plan presets, periods, payments, the order pause and sales functions" -m "Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>" -- supabase/migrations/20261205000100_plan_enum.sql supabase/migrations/20261205000110_subscriptions.sql supabase/migrations/20261205000120_subscription_rpcs.sql supabase/migrations/20261205000130_sales_stats.sql supabase/migrations/20261205000140_admin_lists_and_overview.sql supabase/tests/subscriptions.test.sql supabase/tests/sales_stats.test.sql supabase/tests/admin_schema.test.sql supabase/tests/admin_read_rpc.test.sql supabase/tests/admin_write_rpc.test.sql src/lib/supabase/database.types.ts src/lib/admin/schemas.ts src/lib/admin/format.ts src/lib/admin/errors.ts src/lib/admin/forms.ts "src/app/admin/(panel)/settings/actions.ts" "src/app/admin/(panel)/settings/page.tsx" "src/app/admin/(panel)/page.tsx" e2e/admin-helpers.ts tests/unit/admin-settings-actions.test.ts tests/unit/admin-forms.test.ts tests/unit/admin-schemas.test.ts
```

---
### Task 3: Admin subscription helpers, loaders, permissions & Admin → Settings → Plans

**Files:**
- Modify: `src/lib/admin/permissions.ts`, `src/lib/admin/errors.ts`, `src/lib/admin/format.ts`, `src/lib/admin/schemas.ts`, `src/lib/admin/load.ts`
- Create: `src/lib/admin/subscription-schemas.ts`, `src/lib/admin/subscription-format.ts`, `src/lib/admin/subscription-forms.ts`, `src/lib/admin/stats-range.ts`, `src/lib/admin/app-use.ts`, `src/lib/admin/compare.ts`, `src/app/admin/(panel)/settings/plans/actions.ts`, `src/app/admin/(panel)/settings/plans/page.tsx`, `tests/unit/subscription-forms.test.ts`, `tests/unit/stats-range.test.ts`

1. Add owner-only permissions `'set_plans'` and `'manage_subscription'` to `ADMIN_ACTIONS`.
2. Add RPC error messages and audit action labels for all subscription/plan/payment actions.
3. Add zod schemas matching `admin_get_plans`, `admin_restaurant_subscription`, `admin_restaurant_stats`, `admin_compare_restaurants`, and `overviewSchema.subscriptions`.
4. Add `subscription-forms.ts` (`planPresetFormSchema`, `subscriptionSettingsFormSchema`, `startTrialFormSchema`, `assignPlanFormSchema`, `extendSubscriptionFormSchema`, `recordPaymentFormSchema`, `correctPaymentFormSchema`), `stats-range.ts`, `app-use.ts` (Part 9 extension point), and `compare.ts`.
5. Build `/admin/settings/plans` with owner-only forms for Trial length + renewal contact and each preset (`trial`, `starter`, `standard`, `pro`, `custom`), read-only for support admins.

---
### Task 4: Admin Restaurant Subscription, Stats, Compare, List filters & Overview

**Files:**
- Create: `src/app/admin/(panel)/restaurants/[id]/restaurant-tabs.tsx`, `src/app/admin/(panel)/restaurants/[id]/subscription/actions.ts`, `src/app/admin/(panel)/restaurants/[id]/subscription/assign-plan-form.tsx`, `src/app/admin/(panel)/restaurants/[id]/subscription/page.tsx`, `src/app/admin/(panel)/restaurants/[id]/stats/daily-chart.tsx`, `src/app/admin/(panel)/restaurants/[id]/stats/app-use-section.tsx`, `src/app/admin/(panel)/restaurants/[id]/stats/page.tsx`, `src/app/admin/(panel)/restaurants/compare/page.tsx`
- Modify: `src/lib/admin/query.ts`, `src/app/admin/(panel)/restaurants/[id]/page.tsx`, `src/app/admin/(panel)/restaurants/page.tsx`, `src/app/admin/(panel)/restaurants/export/route.ts`, `src/app/admin/(panel)/page.tsx`

1. Add `RestaurantTabs` (`Overview · Subscription · Stats`) to restaurant detail subpages.
2. Build `/admin/restaurants/[id]/subscription`: live state & limits card, Start trial, Assign plan (`AssignPlanForm` prefilling price & total with optional instant payment), Extend, End now, Periods list + Record payment, Payments list + inline Correct payment.
3. Build `/admin/restaurants/[id]/stats`: period preset picker + custom dates (up to 366 days), sales totals + by kind + by payment method, daily chart + table, 12-month history, `AppUseSection`.
4. Build `/admin/restaurants/compare`: sortable comparison table with `Quiet` indicator for 7+ inactive days.
5. Update `/admin/restaurants` + CSV export + `admin_overview` page with subscription filters, sort by `ends`, MRR/collections, trials ending this week, and needs renewal.

---
### Task 5: Staff subscription banners & Settings → Subscription

**Files:**
- Create: `src/lib/subscription/schemas.ts`, `src/lib/i18n/staff/en/subscription.ts`, `src/lib/i18n/staff/bn/subscription.ts`, `src/app/app/subscription-banner.tsx`, `src/app/app/settings/subscription/page.tsx`
- Modify: `src/lib/auth/staff.ts`, `src/lib/i18n/staff/en/index.ts`, `src/lib/i18n/staff/bn/index.ts`, `src/app/app/layout.tsx`, `src/app/app/settings/page.tsx`, `tests/unit/staff-no-english.test.ts`

1. Load `subscription_ends_on, subscription_kind` in `loadStaffRow()` so `StaffLayout` knows the phase on every render with zero extra round-trip.
2. Add bilingual `subscription` dictionary (`en` & `bn`) and `SubscriptionBanner`: yellow warning for managers on `ending_soon`; red warning for all staff on `grace` and `paused`.
3. Add `/app/settings/subscription` (manager-only read-only view calling `get_my_subscription`) and link from `/app/settings`.
4. Register all new `.tsx` files in `GUARDED`.

---
### Task 6: Subscriptions & stats E2E + README

**Files:**
- Create: `e2e/subscriptions.spec.ts`
- Verify: `vitest`, `test:db`, `tsc`, `eslint`, and Playwright `e2e/subscriptions.spec.ts`.

End-to-end test covering trial start, paid plan assignment with bKash payment, extension, grace/paused staff banner + guest menu pause + order refusal + extension lifting the pause, daily revenue in stats, and compare page.
