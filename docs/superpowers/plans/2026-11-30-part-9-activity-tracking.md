# Activity Tracking Implementation Plan (Part 9, built after Part 8)

> **For agentic workers:** Implement task-by-task, verifying each migration with pgTAP and each TS/UI change with Vitest, `tsc`, `eslint`, and Playwright.

**Goal:** Give Servdeck admins full operational accountability and product usage visibility without any third-party analytics: who changed which record (`activity_log` via transactional DB triggers + server-action logging for auth/prints/exports), where staff and guests go and what they tap (`usage_events` batched to `/api/usage`, rolled up nightly into `usage_daily`), feeding Admin Activity, Record History, People, Usage, and Part 8's "Use of the app" stats, plus login disclosure and Terms & Privacy documentation.

**Architecture:**
- `public.activity_log` (retained 2 years) is written transactionally by `after insert/update/delete` triggers across `orders`, `bills`, `bill_payments`, `table_sessions`, `help_calls`, `menu_items`, `menu_categories`, `tables`, `staff`, and `restaurants`, plus a `service_role`-only `public.record_activity(...)` helper for auth, print, and export events.
- `public.usage_events` (retained 180 days) is ingested through `POST /api/usage` via `public.ingest_usage_events(...)` with strict per-visit batch caps, input/PII stripping, and auth/guest verification (never storing guest names, phone numbers, or IPs).
- `public.usage_daily` stores permanent Asia/Dhaka daily rollups populated idempotently by `public.rollup_and_prune_activity()` on a nightly `pg_cron` schedule (`15 20 * * *`, 02:15 Dhaka time).
- `public.app_use_summary(uuid, date, date)` is replaced (keeping all Part 8 keys) to include Part 9 metrics (`staffSignIns`, `guestVisits`, `guestOrders`, `prints`, `printFailures`, `errors`, `topScreens`, `lastActivityAt`).
- A dependency-free `<ActivityTracker />` client script (< 2 kB on guest pages) batches `page_view`, `tap`, `print`, `error`, and `slow` events every 10 s and on `visibilitychange` (`hidden`) / `pagehide` via `navigator.sendBeacon`.

---

### Task 1: Activity & Usage Tables, Triggers, Rollup Job, and `activity.test.sql`

**Files:**
- Create: `supabase/migrations/20261206000100_activity_tracking.sql`, `supabase/tests/activity.test.sql`

### Task 2: Admin Read RPCs, `app_use_summary` Extension Point, and `activity_rpcs.test.sql`

**Files:**
- Create: `supabase/migrations/20261206000110_activity_rpcs.sql`, `supabase/tests/activity_rpcs.test.sql`
- Run: `npm run db:push && npm run db:types && npx prettier --write src/lib/supabase/database.types.ts && npm run test:db`

### Task 3: Device Parser, Server Activity Logger, Lightweight Client Tracker, `/api/usage`, and Print/Auth Hooks

**Files:**
- Create: `src/lib/activity/device.ts`, `src/lib/activity/tracker.ts`, `src/lib/activity/log.ts`, `src/app/api/usage/route.ts`, `src/components/activity-tracker.tsx`, `tests/unit/activity-tracker.test.ts`
- Modify: `src/app/login/actions.ts`, `src/app/app/actions.ts`, `src/app/app/layout.tsx`, `src/app/t/[qrCode]/page.tsx`, `src/app/p/[code]/page.tsx`, `src/app/app/bills/use-in-page-print.tsx`, `src/app/app/bills/bluetooth-print.tsx`, `src/app/app/kitchen/use-ticket-printer.tsx`, `src/app/admin/(panel)/restaurants/export/route.ts`, `tests/unit/staff-no-english.test.ts`

### Task 4: Admin Activity, Usage, People, Record History UI & Part 8 "Use of the app" Integration

**Files:**
- Create: `src/lib/activity/schemas.ts`, `src/lib/activity/format.ts`, `src/app/admin/(panel)/activity/page.tsx`, `src/app/admin/(panel)/restaurants/[id]/activity/page.tsx`, `src/app/admin/(panel)/restaurants/[id]/usage/page.tsx`, `src/app/admin/(panel)/restaurants/[id]/people/page.tsx`, `src/app/admin/(panel)/restaurants/[id]/people/[staffId]/page.tsx`, `src/app/admin/(panel)/restaurants/[id]/history/[type]/[targetId]/page.tsx`
- Modify: `src/lib/admin/load.ts`, `src/lib/admin/subscription-schemas.ts`, `src/lib/admin/app-use.ts`, `src/app/admin/(panel)/admin-nav.tsx`, `src/app/admin/(panel)/restaurants/[id]/restaurant-tabs.tsx`

### Task 5: Disclosures (`/terms`, Login Notice), Playwright `e2e/activity.spec.ts`, and Full Verification

**Files:**
- Create: `src/app/terms/page.tsx`, `e2e/activity.spec.ts`
- Modify: `src/lib/i18n/staff/en/auth.ts`, `src/lib/i18n/staff/bn/auth.ts`, `src/app/login/login-form.tsx`, `src/app/signup/signup-form.tsx`, `src/app/page.tsx`
- Verify: `npm run test:db`, `npx vitest run`, `npx next typegen && npx tsc --noEmit -p .`, `npx eslint src tests e2e`, `npx playwright test e2e/activity.spec.ts --workers=1`.
