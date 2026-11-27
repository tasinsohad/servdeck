# Servdeck Plan 6: Platform admin — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

> **Approval.** The user approved this whole plan ("build all including my admin and control panel"): seven new migrations on the hosted Supabase **dev** project, pgTAP fixtures there (always rolled back) and e2e data there (throwaway restaurants, staff and two seeded platform admins per admin spec, deleted again in `afterAll`). Two things still need the user's own hands: (1) **check that TOTP is on** in the Supabase dashboard (Authentication → Multi-Factor → "Authenticator app (TOTP)" enabled; it is on by default on hosted projects — Task 7 shows a clear message if it is off), and (2) **create their own admin account** with `npm run admin:add -- <their email> owner` after Task 7 and open the printed link (Task 15, Step 5). For production later: custom SMTP (the built-in mailer only delivers to the project team's addresses, a few per hour) and the production `/auth/recovery` URL in Authentication → URL Configuration.

**Goal:** A separate `/admin` area for Servdeck's own operators — email + password + authenticator-app login (Supabase MFA, `aal2`), `owner` and `support` roles, an overview of the whole business, a searchable restaurant list with CSV export, a restaurant detail page with every account action from the controls spec (suspend/reactivate, close/reopen, delete permanently, edit profile, change owner email, password resets, staff deactivate/reactivate, release a mobile number, sign everyone out, plan and limits, feature switches, internal notes), platform settings (sign-ups switch, staff announcement banner, default limits, admins list, orphan-file sweep) and an insert-only audit log — plus the database rules that make suspension, limits and storage quotas real for restaurants.

**Architecture:** Everything an admin sees or changes goes through **service-role-only `security definer` RPCs** called from server-only modules (`src/lib/admin/*`, `src/app/admin/**/actions.ts`, two CSV route handlers) after `requireAdmin()` / `adminFor(action)` has checked the session (`getClaims()`: `aal2`, a `platform_admins` row, signed in with a password less than 12 hours ago). Every write RPC takes the acting admin's id, re-checks the role in Postgres (`admin_actor`) and writes the insert-only `admin_audit_log` in the same transaction; actions that need Supabase Auth (password emails, email change, deleting logins) call the Auth admin API first and then record through `admin_record`. Restaurant-side rules live in the database: `is_staff_of` / `is_manager_of` / `acting_staff_id` / `manages_storage_folder` require `restaurants.status = 'active'`, insert/reactivate triggers enforce table, staff and dish limits, a storage policy enforces the folder shape and quota, and a trigger keeps an admin's ordering lock. Each admin screen is one RPC (aggregated in SQL, paginated, indexed) rendered by a server component with a `loading.tsx` skeleton.

**Tech Stack:** Next.js 16.4.6 (App Router, route groups, route handlers, `src/proxy.ts`, `cacheComponents` off), React 19.3, TypeScript 5.9, Tailwind CSS v4 (Slate & Emerald restyle), `@supabase/ssr` 0.12.7 + `@supabase/supabase-js` 2.119.2 (Auth MFA TOTP, Auth admin API, Postgres, Storage), Postgres `pg_trgm`, zod 4.6, Vitest 5 (unit), pgTAP via `scripts/run-pgtap.mjs`, Playwright 1.65 (end-to-end). No new npm dependencies.

Spec: `docs/superpowers/specs/2026-11-27-platform-admin-controls.md` (every section; extends §5.5 of `docs/superpowers/specs/2026-11-26-servdeck-design.md`) · Roadmap: `docs/superpowers/plans/2026-11-26-servdeck-roadmap.md` (Plan 6 row, "Carry-forward constraints → Plan 6" and "Later") · Previous plans: `2026-11-26-plan-1-foundation.md`, `2026-11-26-plan-2-menu.md`, `2026-11-28-plan-3-ordering.md`, `2026-11-29-plan-4-waiters.md`. **Start only after Plan 4 is complete** (its Tasks 10–13 change `setTableActive`, `setStaffActive` and other actions this plan edits; the edits below quote Plan 4's finished code). Not in this plan: billing/invoices, impersonation, email campaigns (out of scope in the spec); AI menu import (Plan 5).

## Global Constraints

- Package manager: **npm**. Node ≥ 20 (machine has v24). Read `AGENTS.md`: this Next.js has breaking changes; check `node_modules/next/dist/docs/` before using an API this plan does not already show. Docs this plan relies on: `01-app/03-api-reference/03-file-conventions/route-groups.md` (`(auth)` and `(panel)` folders are left out of the URL; two groups must not resolve to the same path), `03-file-conventions/route.md` (`export async function GET(request: Request)`), `04-functions/redirect.md` (works in server components, server actions and route handlers; call it **outside** `try`), `04-functions/headers.md` (`await headers()`, read-only), `04-functions/not-found.md`, `03-file-conventions/loading.md`, `02-guides/data-security.md` (`import 'server-only'`), plus the Plan 4 list. If `next dev` re-adds its block to `AGENTS.md`, commit that change with the task that produced it.
- **How the project runs (hosted Supabase dev project, no Docker):** `npm run db:push` applies migrations via `scripts/supabase-remote.sh` (user-approved `--yes` for this dev project only). `npm run test:db` runs `scripts/run-pgtap.mjs` over `supabase/tests/*.test.sql`. `npm run db:types` writes `src/lib/supabase/database.types.ts`; always follow it with `npx prettier --write src/lib/supabase/database.types.ts`. `npm test` = Vitest (`tests/unit/**/*.test.ts`; `npx tsc --noEmit` type-checks them too). `npm run test:e2e` = Playwright; needs `NEXT_PUBLIC_SITE_URL=http://localhost:3000` in `.env.local`; always run it with `--workers=1`. Every spec signs up **one** restaurant per file in `beforeAll` and shares it (`test.describe.configure({ mode: 'serial' })`).
- The latest applied migration is Plan 4's `20261129000130_help_escalation.sql`. **Never edit an applied migration.** This plan adds `20261130000100_restaurant_closed_status.sql`, `…000110_platform_admin.sql`, `…000120_suspension_freeze.sql`, `…000130_plan_limits.sql`, `…000140_admin_read_rpcs.sql`, `…000150_admin_write_rpcs.sql` and `…000160_storage_hygiene.sql` (all `202611300001xx_*.sql`). `000100` holds only `alter type … add value 'closed'`: a new enum value cannot be used in the transaction that adds it, and the CLI runs each migration file in its own transaction.
- Every pgTAP file starts with `begin;` and ends with `rollback;` with **no transaction control in between**. "Service role" pgTAP tests set `request.jwt.claims` explicitly (`reset role` does **not** clear the claims). Fixture ids use a prefix per file (`a6…` schema, `b6…` suspension, `c6…` limits, `d6…` read RPCs, `e6…` write RPCs, `f6…` storage); fixture phones are `+88018666…`/`+88018667…`/`+88018668…`/`+88018669…`.
- Supabase grants `EXECUTE` on every new `public` function to `anon`, `authenticated` and `service_role`, and `ALL` on every new table to all three. Every migration revokes explicitly and grants back only what is needed. **Admin RPCs** (`admin_*`) are `security definer`, `set search_path = ''`, executable by `service_role` only, take the acting admin's user id first (`p_admin_id`) and the request IP last (`p_ip inet default null`), and check the role in Postgres through the internal `admin_actor(p_admin_id, p_owner_only)`. Internal helpers (`admin_actor`, `admin_check_reason`, `write_admin_audit`, `admin_action_role`, `restaurant_usage`, `storage_used_bytes`) are revoked from every role, `service_role` included.
- **Admin data access.** All admin reads and writes run server-side with the service role, behind `requireAdmin()` / `checkAdmin()` / `adminFor()`. `SUPABASE_SECRET_KEY` is read only in `src/lib/supabase/admin.ts` (app), `scripts/add-admin.mjs` and `e2e/admin-helpers.ts`. After this plan `createAdminClient()` is called **only** from: `src/app/app/staff/actions.ts`, `src/app/t/[qrCode]/order-actions.ts`, `src/app/t/[qrCode]/help-actions.ts`, `src/lib/push/notify.ts`, `src/lib/push/send.ts`, `src/app/api/push/escalations/route.ts` (Plans 1–4), and `src/lib/admin/auth.ts`, `src/lib/admin/audit.ts`, `src/lib/admin/load.ts`, `src/app/admin/(auth)/login/actions.ts`, `src/app/admin/(panel)/restaurants/[id]/actions.ts`, `src/app/admin/(panel)/settings/actions.ts` (this plan); `src/lib/admin/storage.ts` and `src/lib/staff/accounts.ts` only `import type` it to type the client they are handed. Nothing under `src/lib/admin/` or `src/app/admin/` is imported by a client component except the `'use client'` form files, which import only server actions, `@/components/*` and `@/lib/forms`/`@/lib/admin/format`/`@/lib/admin/permissions` (no secrets, no service role).
- **Admin access rules (one place each):** admin login is `/admin/login` (email + password) → `/admin/login/verify` (6-digit TOTP code) or, with no verified factor, `/admin/enroll`. A panel page needs `aal2`, a `platform_admins` row and a password sign-in less than **12 hours** ago (`amr` timestamp; `src/lib/admin/session.ts`); otherwise `/admin/session-expired` signs out and shows the login with "Your admin session ended after 12 hours." Roles: `owner` may do everything; `support` may read everything and only `send_owner_password_reset`, `reset_staff_password` and `add_note` (`src/lib/admin/permissions.ts`; the same list is enforced in SQL). Admins are created only by `npm run admin:add -- <email> <owner|support>` (`--remove <email>` removes); never in the UI. An admin account is never also restaurant staff.
- **Every admin action** asks for a **reason** (3–500 characters after trimming; notes are their own text), shows a browser confirmation for anything that removes access or data, and writes `admin_audit_log`. **Delete permanently** only works on a **closed** restaurant after typing its exact name. The audit log is insert-only: no role has `SELECT/INSERT/UPDATE/DELETE/TRUNCATE` on it, and triggers refuse `UPDATE`, `DELETE` and `TRUNCATE` even for the table owner (only disabling the triggers as the owner could bypass that; nothing in the app or scripts does). Entries carry `admin_user_id`, `admin_email` and `restaurant_name` as snapshots and have **no foreign keys**, so they survive deleted admins and restaurants. Failed admin logins (`password`, `not_admin`, `totp` stages) are logged too, at most 20 per IP per 10 minutes.
- **Suspension and closing** (`restaurant_status`: `active | suspended | closed`, `status_reason` admin-only): staff of a non-active restaurant are redirected by `requireStaff()` to `/suspended`; `is_staff_of`, `is_manager_of`, `acting_staff_id` (error `restaurant_inactive`) and `manages_storage_folder` refuse them, so RLS reads, writes, uploads and every staff RPC stop; `is_member_of` still lets them read their own restaurant row (name, status) for the `/suspended` page. Customer pages already refuse (`r.status = 'active'` in every customer RPC) and pushes/escalations already skip non-active restaurants. Valid changes: active → suspended, suspended → active, active|suspended → closed, closed → active ("reopen").
- **Limits** (columns on `restaurants`, copied from `platform_settings` defaults on insert): `max_tables` counts **active** tables, `max_staff` counts **active** staff (owner included), `max_dishes` counts all dishes, `storage_mb` caps the restaurant's `menu-images` folder (checked before each upload, so it can be exceeded by at most one 4 MB file), `ai_imports_per_month` and `ai_import_enabled` are stored for Plan 5. Triggers raise `limit_tables | limit_staff | limit_dishes` (`P0001`, `detail` = the limit) on insert and on switching a row back on; the trigger `restaurants_keep_ordering_lock` keeps `ordering_paused` on for managers while `ordering_locked` is set (error `ordering_locked`). Manager-facing text comes only from `limitMessage()` in `src/lib/limits.ts`.
- **Storage:** uploads must be `<restaurant_id>/(items|logo)/<uuid>.(jpg|png|webp)` by an active manager of an active restaurant with room in its quota (`can_upload_menu_image`). The orphan sweep (Settings, owner) removes `menu-images` objects older than a day that no dish or logo references, at most 1000 per run, through the Storage API (direct `DELETE` on `storage.objects` is not allowed on hosted Supabase).
- **Speed:** one RPC per admin screen (no per-row queries from TypeScript), aggregates in SQL, indexes for every filter and sort (`pg_trgm` for name search), 25 restaurants or 50 audit entries per page, CSV exports capped at 5000 rows, a `loading.tsx` skeleton (`Bone`/`LoadingShell` from `src/components/skeleton.tsx`) for every admin route, and no client-side data fetching on admin pages.
- **Server-action pattern (admin):** call `adminFor(action)` first (it redirects a missing/expired session and returns `OWNER_ONLY_MESSAGE` for support); validate ids with `parseId()`; parse fields with the zod schemas in `src/lib/admin/forms.ts`; never return raw `error.message` — map known RPC errors with `adminRpcMessage()` (which also covers `limit_*`), everything else with `fail(context, error)`; forms use `useActionState` and `FormMessage`; failed actions return `values: formValues(form)` except forms with passwords or codes. Restaurant-side actions keep Plan 4's pattern (`requireStaff`, `FormState`, `staffOrderError`, plus `limitMessage`).
- **UI:** follow `.superpowers/sdd/restyle-brief.md` (page header pattern, `.card` sections `p-4 sm:p-6`, table pattern, chips with colour + word, `.btn-action` for the main positive action, `.btn-danger` for destructive ones, `tabular-nums` for numbers and money, icons `aria-hidden` from `src/components/icons.tsx`, no emoji, no gradients). The admin shell copies the staff shell (Ink sidebar on large screens, white header) and adds an amber **Admin** chip next to the logo. Admin pages are desktop-first but must not break at 375 px (tables scroll inside their card). Admin UI and audit text are English.
- **e2e locator conventions:** Next injects a route announcer with `role="alert"`, so always scope `getByRole('alert' | 'status')` to a form/region/dialog. Use `exact: true` whenever an accessible name could substring-match another element. Every admin form has an `aria-label` equal to its submit button's text (e.g. form **Suspend restaurant** with button **Suspend restaurant**); per-staff forms add `: <name>` (**Reset password: Wasi Waiter**). The restaurant's status chip has `data-testid="restaurant-status"`.
- **Money** is integer **poisha** shown with `formatTaka`; sums from Postgres are parsed with `z.number().int()`. Dates on admin screens are shown in **Asia/Dhaka** with `formatDhaka()`; "today" and the 30-day window start at midnight Dhaka time (as in Plan 4's overview).
- **React lint (eslint-plugin-react-hooks 7):** no `Date.now()`/`crypto.*` during render, no synchronous `setState` in an effect body (update state after an `await`), no reading `ref.current` during render.
- **Hosted Supabase behaviour this plan relies on** (say so in code comments where used): `getClaims()` returns `aal` and `amr` with timestamps; `mfa.enroll({ factorType: 'totp' })` returns `totp.qr_code` (SVG, sometimes already a `data:` URL) and `totp.secret`; `mfa.challengeAndVerify` upgrades the cookie session to `aal2`; `auth.updateUser({ password })` returns `insufficient_aal` for a user with a verified factor at `aal1`; `auth.admin.generateLink({ type: 'recovery' })` and the default recovery email both lead through `/auth/v1/verify` to the `redirectTo` URL **with the session in the URL fragment** (implicit flow, because no PKCE verifier exists for admin-initiated links); the `postgres` role can read `auth.users`, `auth.mfa_factors` and `storage.objects` and delete rows from `auth.sessions` (refresh tokens cascade); `getUser()` fails for a JWT whose session row was deleted, while RLS reads with that JWT keep working until it expires (≤ 1 hour); `auth.admin.updateUserById(id, { email, email_confirm: false })` changes the address at once without sending anything (and does not un-confirm an already confirmed user); `service_role` may insert into `storage.objects` (pgTAP fixtures only).
- Commit messages end with a blank line and `Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>` (the commit commands below use a second `-m` for that).
- **Spec deviations (intentional):** (a) **Change owner email** "sends a confirmation to the new address": Supabase's admin API has no call that sends an email-change confirmation (`generateLink('email_change_new')` only returns a link), so the action changes the address and sends a **password-reset email to the new address**, which both proves the address reaches the owner and lets them in. (b) **AI imports** KPIs and the `ai_imports_per_month` limit are stored and shown as "Not available yet" until Plan 5 creates `menu_imports` (added to the roadmap's Plan 5 carry-forward). (c) **Sign out all users** deletes the restaurant's Auth sessions; an access token already issued keeps working for RLS reads until it expires (≤ 1 hour), but the next page load fails `getUser()` and lands on the login page. (d) **Admin session timeout** is enforced in the app (12 hours from the password sign-in) because Supabase's session time-box is a paid project setting. (e) **Unlocking ordering** (admin feature switch off) also resumes ordering; the manager can pause it again in Settings. (f) The **status reason** is admin-only: staff see "suspended"/"closed" and a generic text, never the reason. (g) **Restaurant limits** count active tables and active staff (managers can only deactivate those, not delete them), and all dishes (managers can delete dishes).
- **Test baselines:** Plan 4's plan ends at **455** unit tests (39 files), **382** pgTAP assertions (9 files) and **51** e2e tests (13 specs). At the time of writing (Plan 4 Task 10 in progress) the tree has 454 unit tests in 38 files, 382 pgTAP assertions and 45 e2e tests in 11 specs. Run all three suites before Task 1 and use the real numbers as the baseline; they must keep passing. Only the edits listed in Tasks 2 (`require-staff.test.ts`, `order-errors.test.ts`) and 14 (`menu_rls.test.sql`) touch existing tests, on purpose. This plan adds **+136** unit tests in **+26** files, **+158** pgTAP assertions in **+6** files and **+9** e2e tests in **+3** specs — from Plan 4's stated end: **591** unit tests (65 files), **540** pgTAP assertions (15 files), **60** e2e tests (16 specs).

## File Structure

```
package.json                                     + "admin:add" script
README.md                                        + Platform admin section, Scripts rows, storage/limits notes
docs/superpowers/plans/2026-11-26-servdeck-roadmap.md   Plan 6 row → this file; Plan 5 carry-forward (AI limits/switch); "Later" resolved
scripts/admin-args.mjs                           parses `admin:add` arguments — new
scripts/add-admin.mjs                            creates/links the Auth user, sets the role, prints a recovery link — new
supabase/migrations/
  20261130000100_restaurant_closed_status.sql    restaurant_status + 'closed'
  20261130000110_platform_admin.sql              admin roles, plan/limit/switch columns, column grants, platform_settings,
                                                 get_public_settings, admin_notes, admin_audit_log (insert-only), audit helpers,
                                                 admin_record, admin_record_login, admin_record_failed_login
  20261130000120_suspension_freeze.sql           is_member_of + restaurant policy, status-aware is_staff_of/is_manager_of/
                                                 acting_staff_id/manages_storage_folder, sign-ups switch, closed_by index
  20261130000130_plan_limits.sql                 table/staff/dish limit triggers, ordering lock trigger
  20261130000140_admin_read_rpcs.sql             pg_trgm + indexes, restaurant_usage, admin_overview, admin_list_restaurants,
                                                 admin_audit_entries, admin_restaurant_detail, admin_list_admins, admin_get_settings
  20261130000150_admin_write_rpcs.sql            status, profile, limits, features, notes, staff active/target/password flag,
                                                 sign out, delete (begin/finish), settings
  20261130000160_storage_hygiene.sql             storage_used_bytes, can_upload_menu_image + upload policy, get_storage_usage,
                                                 admin_orphan_objects, photo/logo path indexes
supabase/tests/
  admin_schema.test.sql (30) · suspension.test.sql (18) · limits.test.sql (15) · admin_read_rpc.test.sql (26)
  admin_write_rpc.test.sql (52) · storage_hygiene.test.sql (17) — new
  menu_rls.test.sql                              folder assertions use real file names (still 45)
src/proxy.ts                                     matcher + /admin, /auth, /suspended
src/lib/
  limits.ts                                      limitMessage, storageFullMessage — new
  settings.ts, settings-server.ts                public settings (sign-ups, banner) — new
  auth/staff.ts                                  CurrentStaff.restaurantStatus; requireStaff → /suspended
  auth/recovery.ts, auth/totp.ts                 parseRecoveryHash, safeNext, recoveryUrl; qrImageSrc — new
  staff/accounts.ts                              issueTempPassword (shared by manager and admin) — new
  orders/errors.ts                               + restaurant_inactive
  storage.ts                                     quota pre-check in uploadImage
  admin/permissions.ts, session.ts, ip.ts, forms.ts, errors.ts, schemas.ts, query.ts, csv.ts, chart.ts, format.ts,
        usage.ts — new (pure)
  admin/auth.ts, audit.ts, load.ts, storage.ts   server-only: gate, audit writers, loaders, storage removal — new
src/components/icons.tsx                         + StoreIcon, ShieldIcon, DownloadIcon
src/app/
  suspended/page.tsx                             "This restaurant is suspended/closed" — new
  auth/recovery/page.tsx, recovery-form.tsx, actions.ts   choose a new password from a recovery link — new
  signup/page.tsx (server), signup/signup-form.tsx (client, moved), signup/actions.ts   sign-ups switch
  login/page.tsx                                 hides "Create an account" while sign-ups are closed
  app/layout.tsx, app/announcement-banner.tsx    announcement banner for staff
  app/tables/actions.ts, app/menu/actions.ts, app/staff/actions.ts, app/settings/*   limit and lock messages
  app/menu/items/[id]/actions.ts, photo-form.tsx, option-groups.tsx   roadmap "Later": FormState for the last void actions
  t/[qrCode]/load.ts                             closed restaurants show "temporarily unavailable"
  admin/session-expired/route.ts                 — new
  admin/(auth)/login/{page,login-form,actions}.tsx|ts, login/verify/{page,verify-form}.tsx, enroll/{page,enroll-form,actions}.tsx|ts — new
  admin/(panel)/layout.tsx, admin-nav.tsx, actions.ts, loading.tsx, chips.tsx, admin-action-form.tsx — new
  admin/(panel)/page.tsx, signups-chart.tsx      overview — new
  admin/(panel)/restaurants/page.tsx, loading.tsx, export/route.ts — new
  admin/(panel)/restaurants/[id]/page.tsx, loading.tsx, actions.ts, account-actions.tsx, owner-login.tsx, staff-table.tsx — new
  admin/(panel)/audit/page.tsx, loading.tsx, export/route.ts — new
  admin/(panel)/settings/page.tsx, loading.tsx, actions.ts — new
tests/unit/ (new, 26 files)
  limits, admin-schemas, admin-errors, admin-permissions, admin-session, admin-ip, admin-forms, admin-auth, recovery,
  admin-args, admin-login, admin-format, admin-chart, totp, admin-query, admin-csv, admin-restaurant-actions, admin-storage,
  admin-usage, admin-people-actions, settings, signup, admin-settings-actions, storage-quota, admin-sweep,
  menu-item-actions (.test.ts)
tests/unit/require-staff.test.ts, order-errors.test.ts   + suspended/closed gate, restaurant_inactive
e2e/
  totp.ts                                        RFC 6238 codes (node:crypto, no dependency) — new
  admin-helpers.ts                               seed/remove admins (service role), log in, enrol, restore settings — new
  admin-auth.spec.ts (3) · admin-restaurants.spec.ts (3) · admin-settings.spec.ts (3) — new
```

---
### Task 1: Admin schema — closed status, roles, plans and limits, platform settings, notes and the insert-only audit log

Lands every table and column the admin area needs, with no access for browsers: admin roles, restaurant plan/limit/switch columns (staff may read their limits, never the admin's status reason), the single-row `platform_settings` with a public read RPC, internal notes, and `admin_audit_log` that nobody — not even the table owner — can edit or delete. It also adds the three audit writers the app calls from Auth flows (`admin_record`, `admin_record_login`, `admin_record_failed_login`).

**Files:**
- Create: `supabase/migrations/20261130000100_restaurant_closed_status.sql`
- Create: `supabase/migrations/20261130000110_platform_admin.sql`
- Create: `supabase/tests/admin_schema.test.sql`
- Modify: `src/lib/supabase/database.types.ts` (regenerated)

**Interfaces:**
- Consumes: `public.restaurants`, `public.staff`, `public.platform_admins (user_id)`, `auth.users` (Plan 1).
- Produces:
  - Enum value `restaurant_status 'closed'`; enums `platform_admin_role ('owner','support')`, `restaurant_plan ('free','pro','custom')`.
  - `platform_admins` + `role platform_admin_role not null default 'support'`, `created_at`, `last_login_at`.
  - `restaurants` + `status_reason text` (1–500), `status_changed_at`, `plan restaurant_plan default 'free'`, `max_tables int` (1–1000, default 30), `max_staff` (1–500, 15), `max_dishes` (1–5000, 200), `storage_mb` (1–100000, 100), `ai_imports_per_month` (0–1000, 5), `ai_import_enabled boolean default true`, `ordering_locked boolean default false`; check `restaurants_locked_is_paused (not ordering_locked or ordering_paused)`; trigger `restaurants_default_limits` (new restaurants start on Free with the settings' defaults). `authenticated` may `SELECT` every restaurant column except `status_reason` and `status_changed_at` (anon keeps its table privilege; it still has no policy).
  - `platform_settings (id boolean pk = true, signups_open, banner_enabled, banner_text_en ≤ 280, default_max_tables, default_max_staff, default_max_dishes, default_storage_mb, default_ai_imports_per_month, updated_at)`, check `platform_settings_banner_text` (an enabled banner has text); no privileges for anyone.
  - `get_public_settings() → jsonb { signupsOpen: boolean, banner: string | null }` — `anon`, `authenticated`.
  - `admin_notes (id, restaurant_id → restaurants on delete cascade, admin_user_id, admin_email, body 1–2000, created_at)`; no privileges for anyone.
  - `admin_audit_log (id bigint identity, created_at, admin_user_id, admin_email, admin_role, action ^[a-z_]{3,40}$, restaurant_id, restaurant_name, target_user_id, target_label ≤ 200, reason ≤ 500, before jsonb, after jsonb, ip inet)`; indexes `admin_audit_log_created_idx`, `_restaurant_idx`, `_admin_idx`, `_action_idx`; triggers `admin_audit_log_insert_only` (update/delete) and `admin_audit_log_no_truncate` raising `42501 'admin_audit_log is insert-only'`.
  - Internal (no role may execute): `admin_actor(p_admin_id uuid, p_owner_only boolean) → platform_admins` (raises `42501 not_admin` / `owner_only`), `admin_check_reason(p_reason text) → text` (raises `22023 invalid_reason`), `admin_action_role(p_action text) → 'any' | 'owner' | null`, `write_admin_audit(p_admin platform_admins, p_action, p_restaurant_id, p_target_user_id, p_target_label, p_reason, p_before, p_after, p_ip)`.
  - Service role only: `admin_record(p_admin_id uuid, p_action text, p_restaurant_id uuid default null, p_target_user_id uuid default null, p_target_label text default null, p_reason text default null, p_before jsonb default null, p_after jsonb default null, p_ip inet default null) → void` for `owner_password_reset_sent` (any role), `logout_everywhere` (any role, no reason), `owner_email_changed`, `staff_login_released`, `storage_swept` (owner); `admin_record_login(p_admin_id uuid, p_ip inet default null) → void`; `admin_record_failed_login(p_email text, p_stage text, p_ip inet default null) → boolean` (`p_stage` ∈ `password | not_admin | totp`; false when throttled).

- [ ] **Step 0: Record the baselines**

Run: `npm test 2>&1 | tail -5 && npm run test:db 2>&1 | tail -3 && npm run test:e2e -- --workers=1 2>&1 | tail -5`
Expected: everything passes. Write the three totals down (Plan 4's plan expects 455 unit / 382 pgTAP / 51 e2e); every later "Expected" adds this plan's tests to them.

- [ ] **Step 1: Write the failing pgTAP file**

`supabase/tests/admin_schema.test.sql`:

```sql
begin;
create extension if not exists pgtap with schema extensions;
select plan(30);

-- Fixtures (run as postgres, which owns the tables)
insert into auth.users (id, email) values
  ('a6000000-0000-0000-0000-0000000000a1', 'p6schema-olive@example.com'),
  ('a6000000-0000-0000-0000-0000000000a2', 'p6schema-sami@example.com'),
  ('a6000000-0000-0000-0000-0000000000a3', 'p6schema-manager@example.com');
insert into public.platform_admins (user_id, role) values
  ('a6000000-0000-0000-0000-0000000000a1', 'owner'),
  ('a6000000-0000-0000-0000-0000000000a2', 'support');

-- Known settings for this run (the dev database is shared with e2e runs).
update public.platform_settings
set signups_open = true, banner_enabled = false, banner_text_en = '', default_max_tables = 7, default_storage_mb = 50;

insert into public.restaurants (id, name, slug) values
  ('a6a6a6a6-0000-0000-0000-000000000001', 'P6 Schema Cafe', 'p6schema-cafe-test');
insert into public.staff (restaurant_id, user_id, name, role, phone, is_owner) values
  ('a6a6a6a6-0000-0000-0000-000000000001', 'a6000000-0000-0000-0000-0000000000a3', 'Schema Mona', 'manager', null, true);

-- Plans and limits
select is(
  (select plan::text || ':' || max_tables || ':' || storage_mb from public.restaurants
   where id = 'a6a6a6a6-0000-0000-0000-000000000001'),
  'free:7:50', 'a new restaurant starts on Free with the platform default limits');
select is(
  (select role::text from public.platform_admins where user_id = 'a6000000-0000-0000-0000-0000000000a1'),
  'owner', 'platform admins have a role');

-- Privileges: browsers and even the service role reach admin data only through RPCs
select ok(
  not has_table_privilege('anon', 'public.admin_audit_log', 'select')
    and not has_table_privilege('authenticated', 'public.admin_audit_log', 'select')
    and not has_table_privilege('service_role', 'public.admin_audit_log', 'select'),
  'nobody reads the audit log directly');
select ok(
  not has_table_privilege('anon', 'public.admin_audit_log', 'insert, update, delete, truncate')
    and not has_table_privilege('authenticated', 'public.admin_audit_log', 'insert, update, delete, truncate')
    and not has_table_privilege('service_role', 'public.admin_audit_log', 'insert, update, delete, truncate'),
  'nobody writes the audit log directly: entries come from admin RPCs');
select ok(
  not has_table_privilege('anon', 'public.admin_notes', 'select')
    and not has_table_privilege('authenticated', 'public.admin_notes', 'select, insert, update, delete')
    and not has_table_privilege('service_role', 'public.admin_notes', 'select, insert, update, delete'),
  'internal notes are reachable only through admin RPCs');
select ok(
  not has_table_privilege('anon', 'public.platform_settings', 'select')
    and not has_table_privilege('authenticated', 'public.platform_settings', 'select, insert, update, delete')
    and not has_table_privilege('service_role', 'public.platform_settings', 'select, insert, update, delete'),
  'platform settings change only through admin RPCs');
select ok(
  not has_column_privilege('authenticated', 'public.restaurants', 'status_reason', 'select')
    and not has_column_privilege('authenticated', 'public.restaurants', 'status_changed_at', 'select')
    and has_column_privilege('authenticated', 'public.restaurants', 'max_tables', 'select')
    and has_column_privilege('authenticated', 'public.restaurants', 'ordering_locked', 'select'),
  'staff see their plan and limits but never the admin''s status reason');
select ok(
  not has_column_privilege('authenticated', 'public.restaurants', 'max_tables', 'update')
    and not has_column_privilege('authenticated', 'public.restaurants', 'plan', 'update')
    and not has_column_privilege('authenticated', 'public.restaurants', 'ordering_locked', 'update'),
  'managers cannot change their own plan, limits or the ordering lock');

-- Public settings
set local role anon;
select is(public.get_public_settings(), '{"signupsOpen": true, "banner": null}'::jsonb,
  'anyone can read whether sign-ups are open and the banner');
reset role;
update public.platform_settings set banner_enabled = true, banner_text_en = 'Maintenance tonight';
set local role anon;
select is(public.get_public_settings()->>'banner', 'Maintenance tonight', 'an enabled banner is public');
reset role;
select throws_ok(
  $$ update public.platform_settings set banner_text_en = '  ' $$,
  '23514', null, 'an enabled banner needs text');
select throws_ok(
  $$ insert into public.platform_settings (id) values (true) $$,
  '23505', null, 'there is exactly one settings row');

-- Recording admin actions (the server calls these with the secret key)
set local role service_role;
set local request.jwt.claims to '{"role":"service_role"}';
select lives_ok(
  $$ select public.admin_record('a6000000-0000-0000-0000-0000000000a1', 'owner_email_changed',
       'a6a6a6a6-0000-0000-0000-000000000001', 'a6000000-0000-0000-0000-0000000000a3', 'Schema Mona',
       'Owner lost access to the old inbox', '{"email":"old@example.com"}', '{"email":"new@example.com"}',
       '203.0.113.9') $$,
  'an owner admin records an owner-only action');
select throws_ok(
  $$ select public.admin_record('a6000000-0000-0000-0000-0000000000a2', 'owner_email_changed',
       'a6a6a6a6-0000-0000-0000-000000000001', null, null, 'Trying anyway') $$,
  '42501', 'owner_only', 'a support admin cannot record an owner-only action');
select lives_ok(
  $$ select public.admin_record('a6000000-0000-0000-0000-0000000000a2', 'owner_password_reset_sent',
       'a6a6a6a6-0000-0000-0000-000000000001', 'a6000000-0000-0000-0000-0000000000a3',
       'p6schema-manager@example.com', 'Owner asked by phone') $$,
  'a support admin may send an owner password reset');
select throws_ok(
  $$ select public.admin_record('a6000000-0000-0000-0000-0000000000a3', 'owner_password_reset_sent',
       null, null, null, 'Not an admin') $$,
  '42501', 'not_admin', 'a user who is not a platform admin is refused');
select throws_ok(
  $$ select public.admin_record('a6000000-0000-0000-0000-0000000000a1', 'drop_everything', null, null, null, 'Because') $$,
  '22023', 'invalid_action', 'unknown actions are refused');
select throws_ok(
  $$ select public.admin_record('a6000000-0000-0000-0000-0000000000a1', 'owner_password_reset_sent',
       null, null, null, ' x ') $$,
  '22023', 'invalid_reason', 'every action needs a reason of at least 3 characters');
select lives_ok(
  $$ select public.admin_record_login('a6000000-0000-0000-0000-0000000000a1', '203.0.113.9') $$,
  'a successful admin login is recorded');
select is(public.admin_record_failed_login('Nobody@Example.com', 'password', '198.51.100.7'), true,
  'a failed login is recorded');
reset role;

select is(
  (select admin_email || '|' || admin_role::text || '|' || restaurant_name || '|' || reason || '|'
          || (before->>'email') || '|' || host(ip)
   from public.admin_audit_log
   where action = 'owner_email_changed' and restaurant_id = 'a6a6a6a6-0000-0000-0000-000000000001'),
  'p6schema-olive@example.com|owner|P6 Schema Cafe|Owner lost access to the old inbox|old@example.com|203.0.113.9',
  'entries keep who, which role, the restaurant name, the reason, before/after and the IP');
select ok(
  (select last_login_at is not null from public.platform_admins where user_id = 'a6000000-0000-0000-0000-0000000000a1')
    and exists (select 1 from public.admin_audit_log
                where action = 'login' and admin_user_id = 'a6000000-0000-0000-0000-0000000000a1'),
  'logins set last_login_at and are logged');
select is(
  (select coalesce(admin_user_id::text, 'none') || '|' || admin_email || '|' || (after->>'stage')
   from public.admin_audit_log where action = 'login_failed' and ip = '198.51.100.7'),
  'none|nobody@example.com|password', 'failed logins for unknown emails are logged without an admin id');

-- At most 20 failed logins per address per 10 minutes reach the log
insert into public.admin_audit_log (action, admin_email, ip)
select 'login_failed', 'flood@example.com', '198.51.100.99' from generate_series(1, 20);
set local role service_role;
select is(public.admin_record_failed_login('flood@example.com', 'password', '198.51.100.99'), false,
  'a flood of failed logins from one address stops being logged');
reset role;

-- Insert-only, even for the table owner
select throws_ok(
  $$ update public.admin_audit_log set reason = 'edited' where action = 'login' $$,
  '42501', 'admin_audit_log is insert-only', 'entries cannot be edited, even by the table owner');
select throws_ok(
  $$ delete from public.admin_audit_log where action = 'login' $$,
  '42501', 'admin_audit_log is insert-only', 'entries cannot be deleted, even by the table owner');
select throws_ok(
  $$ truncate public.admin_audit_log $$,
  '42501', 'admin_audit_log is insert-only', 'the log cannot be truncated');
delete from public.restaurants where id = 'a6a6a6a6-0000-0000-0000-000000000001';
select is(
  (select count(*)::int from public.admin_audit_log where restaurant_name = 'P6 Schema Cafe'), 2,
  'entries survive deleting the restaurant they are about');

select ok(
  has_function_privilege('service_role', 'public.admin_record(uuid, text, uuid, uuid, text, text, jsonb, jsonb, inet)', 'execute')
    and not has_function_privilege('authenticated', 'public.admin_record(uuid, text, uuid, uuid, text, text, jsonb, jsonb, inet)', 'execute')
    and not has_function_privilege('anon', 'public.admin_record_failed_login(text, text, inet)', 'execute')
    and not has_function_privilege('authenticated', 'public.admin_record_login(uuid, inet)', 'execute'),
  'only the server records admin actions');
select ok(
  not has_function_privilege('service_role', 'public.admin_actor(uuid, boolean)', 'execute')
    and not has_function_privilege('service_role', 'public.admin_check_reason(text)', 'execute')
    and not has_function_privilege('service_role',
      'public.write_admin_audit(public.platform_admins, text, uuid, uuid, text, text, jsonb, jsonb, inet)', 'execute'),
  'the internal audit helpers cannot be called from outside');

select * from finish();
rollback;
```

- [ ] **Step 2: Run it to make sure it fails**

Run: `npm run test:db`
Expected: `ERROR in admin_schema.test.sql: column "role" of relation "platform_admins" does not exist` and `RESULT: FAIL`; the other nine files still pass.

- [ ] **Step 3: Add the `closed` status (its own migration)**

`supabase/migrations/20261130000100_restaurant_closed_status.sql`:

```sql
-- Servdeck Plan 6: a restaurant can be closed for good (data kept for records) as well as suspended.
-- Alone in its migration: a new enum value cannot be used in the transaction that adds it.
alter type public.restaurant_status add value if not exists 'closed';
```

- [ ] **Step 4: Write the admin schema migration**

`supabase/migrations/20261130000110_platform_admin.sql`:

```sql
-- Servdeck Plan 6: platform admin roles, restaurant plans/limits/switches, platform settings, internal notes and
-- the insert-only admin audit log. Admin screens reach all of it through security-definer RPCs that only the
-- service role may call; the app calls them from server-only modules after requireAdmin().

-- 1. Platform admins: a role, and when they last finished a login with their authenticator code.
create type public.platform_admin_role as enum ('owner', 'support');
alter table public.platform_admins
  add column role public.platform_admin_role not null default 'support',
  add column created_at timestamptz not null default now(),
  add column last_login_at timestamptz;

-- 2. Restaurants: why the status changed (admin-only), the plan, its limits and the admin's switches.
create type public.restaurant_plan as enum ('free', 'pro', 'custom');
alter table public.restaurants
  add column status_reason text check (status_reason is null or char_length(status_reason) between 1 and 500),
  add column status_changed_at timestamptz,
  add column plan public.restaurant_plan not null default 'free',
  add column max_tables int not null default 30 check (max_tables between 1 and 1000),
  add column max_staff int not null default 15 check (max_staff between 1 and 500),
  add column max_dishes int not null default 200 check (max_dishes between 1 and 5000),
  add column storage_mb int not null default 100 check (storage_mb between 1 and 100000),
  add column ai_imports_per_month int not null default 5 check (ai_imports_per_month between 0 and 1000),
  add column ai_import_enabled boolean not null default true,
  -- An admin paused ordering: it stays paused and the manager cannot resume it (trigger in 000130).
  add column ordering_locked boolean not null default false,
  add constraint restaurants_locked_is_paused check (not ordering_locked or ordering_paused);

-- Staff read their restaurant's plan and limits, never the admin's reason. (anon keeps its table privilege:
-- it has no policy on restaurants, and an existing test reads through it.)
revoke select on public.restaurants from authenticated;
grant select (id, name, slug, logo_path, currency, default_wait_minutes, confirm_first_order, ordering_paused, status,
  created_at, plan, max_tables, max_staff, max_dishes, storage_mb, ai_imports_per_month, ai_import_enabled,
  ordering_locked) on public.restaurants to authenticated;

-- 3. Platform settings: one row.
create table public.platform_settings (
  id boolean primary key default true check (id),
  signups_open boolean not null default true,
  banner_enabled boolean not null default false,
  banner_text_en text not null default '' check (char_length(banner_text_en) <= 280),
  default_max_tables int not null default 30 check (default_max_tables between 1 and 1000),
  default_max_staff int not null default 15 check (default_max_staff between 1 and 500),
  default_max_dishes int not null default 200 check (default_max_dishes between 1 and 5000),
  default_storage_mb int not null default 100 check (default_storage_mb between 1 and 100000),
  default_ai_imports_per_month int not null default 5 check (default_ai_imports_per_month between 0 and 1000),
  updated_at timestamptz not null default now(),
  constraint platform_settings_banner_text check (not banner_enabled or char_length(btrim(banner_text_en)) > 0)
);
insert into public.platform_settings (id) values (true);
alter table public.platform_settings enable row level security;
revoke all on public.platform_settings from public, anon, authenticated, service_role;

-- New restaurants start on the Free plan with the platform's default limits.
create function public.apply_default_limits() returns trigger
language plpgsql security definer set search_path = '' as $$
declare
  v public.platform_settings;
begin
  select * into v from public.platform_settings where id;
  if found then
    new.plan := 'free';
    new.max_tables := v.default_max_tables;
    new.max_staff := v.default_max_staff;
    new.max_dishes := v.default_max_dishes;
    new.storage_mb := v.default_storage_mb;
    new.ai_imports_per_month := v.default_ai_imports_per_month;
  end if;
  return new;
end
$$;
revoke execute on function public.apply_default_limits() from public, anon, authenticated, service_role;
create trigger restaurants_default_limits before insert on public.restaurants
  for each row execute function public.apply_default_limits();

-- Sign-up page and staff layout: whether sign-ups are open, and the banner text (null when off).
create function public.get_public_settings() returns jsonb
language sql stable security definer set search_path = '' as $$
  select jsonb_build_object(
    'signupsOpen', s.signups_open,
    'banner', case when s.banner_enabled then s.banner_text_en end
  )
  from public.platform_settings s
  where s.id
$$;
revoke execute on function public.get_public_settings() from public;
grant execute on function public.get_public_settings() to anon, authenticated, service_role;

-- 4. Internal notes on a restaurant (support history). Never shown to the restaurant.
create table public.admin_notes (
  id uuid primary key default gen_random_uuid(),
  restaurant_id uuid not null references public.restaurants(id) on delete cascade,
  admin_user_id uuid, -- no foreign key: a note outlives its author's admin account
  admin_email text not null,
  body text not null check (char_length(body) between 1 and 2000),
  created_at timestamptz not null default now()
);
create index admin_notes_restaurant_idx on public.admin_notes (restaurant_id, created_at desc);
alter table public.admin_notes enable row level security;
revoke all on public.admin_notes from public, anon, authenticated, service_role;

-- 5. The audit log: every admin action and failed admin login. No foreign keys, so entries outlive deleted
--    restaurants and admins; names and emails are snapshots.
create table public.admin_audit_log (
  id bigint generated always as identity primary key,
  created_at timestamptz not null default now(),
  admin_user_id uuid,        -- null for a failed login with an email that is not an admin
  admin_email text,          -- snapshot (or the email typed at a failed login)
  admin_role public.platform_admin_role,
  action text not null check (action ~ '^[a-z_]{3,40}$'),
  restaurant_id uuid,
  restaurant_name text,      -- snapshot
  target_user_id uuid,
  target_label text check (char_length(target_label) <= 200),
  reason text check (char_length(reason) <= 500),
  before jsonb,
  after jsonb,
  ip inet
);
create index admin_audit_log_created_idx on public.admin_audit_log (created_at desc, id desc);
create index admin_audit_log_restaurant_idx on public.admin_audit_log (restaurant_id, created_at desc);
create index admin_audit_log_admin_idx on public.admin_audit_log (admin_user_id, created_at desc);
create index admin_audit_log_action_idx on public.admin_audit_log (action, created_at desc);
alter table public.admin_audit_log enable row level security;
revoke all on public.admin_audit_log from public, anon, authenticated, service_role;

-- Insert-only: nobody edits, deletes or truncates entries. Triggers fire for the table owner too; only an owner
-- who disables them could get around this, and nothing in Servdeck does.
create function public.refuse_audit_change() returns trigger
language plpgsql set search_path = '' as $$
begin
  raise exception 'admin_audit_log is insert-only' using errcode = '42501';
end
$$;
revoke execute on function public.refuse_audit_change() from public, anon, authenticated, service_role;
create trigger admin_audit_log_insert_only before update or delete on public.admin_audit_log
  for each row execute function public.refuse_audit_change();
create trigger admin_audit_log_no_truncate before truncate on public.admin_audit_log
  for each statement execute function public.refuse_audit_change();

-- 6. Internal helpers for the admin RPCs.

-- The acting admin (raises not_admin / owner_only).
create function public.admin_actor(p_admin_id uuid, p_owner_only boolean)
returns public.platform_admins
language plpgsql stable security definer set search_path = '' as $$
declare
  v_admin public.platform_admins;
begin
  select * into v_admin from public.platform_admins where user_id = p_admin_id;
  if not found then
    raise exception 'not_admin' using errcode = '42501';
  end if;
  if p_owner_only and v_admin.role <> 'owner' then
    raise exception 'owner_only' using errcode = '42501';
  end if;
  return v_admin;
end
$$;

-- A reason of 3–500 characters, trimmed.
create function public.admin_check_reason(p_reason text) returns text
language plpgsql immutable set search_path = '' as $$
begin
  if p_reason is null or char_length(btrim(p_reason)) not between 3 and 500 then
    raise exception 'invalid_reason' using errcode = '22023';
  end if;
  return btrim(p_reason);
end
$$;

-- Actions recorded through admin_record() (the Auth-API ones) and who may do them.
create function public.admin_action_role(p_action text) returns text
language sql immutable set search_path = '' as $$
  select case p_action
    when 'owner_password_reset_sent' then 'any'
    when 'logout_everywhere' then 'any'
    when 'owner_email_changed' then 'owner'
    when 'staff_login_released' then 'owner'
    when 'storage_swept' then 'owner'
  end
$$;

create function public.write_admin_audit(
  p_admin public.platform_admins, p_action text, p_restaurant_id uuid, p_target_user_id uuid, p_target_label text,
  p_reason text, p_before jsonb, p_after jsonb, p_ip inet
) returns void
language sql security definer set search_path = '' as $$
  insert into public.admin_audit_log (admin_user_id, admin_email, admin_role, action, restaurant_id, restaurant_name,
    target_user_id, target_label, reason, before, after, ip)
  values ((p_admin).user_id, (select u.email from auth.users u where u.id = (p_admin).user_id), (p_admin).role,
    p_action, p_restaurant_id, (select r.name from public.restaurants r where r.id = p_restaurant_id),
    p_target_user_id, left(p_target_label, 200), p_reason, p_before, p_after, p_ip)
$$;

revoke execute on function
  public.admin_actor(uuid, boolean),
  public.admin_check_reason(text),
  public.admin_action_role(text),
  public.write_admin_audit(public.platform_admins, text, uuid, uuid, text, text, jsonb, jsonb, inet)
from public, anon, authenticated, service_role;

-- 7. Audit writers the server calls around Supabase Auth API calls.

-- After an Auth-API action succeeded (password email, email change, released login, storage sweep, global sign-out).
create function public.admin_record(
  p_admin_id uuid, p_action text, p_restaurant_id uuid default null, p_target_user_id uuid default null,
  p_target_label text default null, p_reason text default null, p_before jsonb default null,
  p_after jsonb default null, p_ip inet default null
) returns void
language plpgsql security definer set search_path = '' as $$
declare
  v_role text := public.admin_action_role(p_action);
  v_admin public.platform_admins;
  v_reason text;
begin
  if v_role is null then
    raise exception 'invalid_action' using errcode = '22023';
  end if;
  v_admin := public.admin_actor(p_admin_id, v_role = 'owner');
  v_reason := case when p_action = 'logout_everywhere' then null else public.admin_check_reason(p_reason) end;
  perform public.write_admin_audit(v_admin, p_action, p_restaurant_id, p_target_user_id, p_target_label, v_reason,
    p_before, p_after, p_ip);
end
$$;

-- After the authenticator code was accepted.
create function public.admin_record_login(p_admin_id uuid, p_ip inet default null) returns void
language plpgsql security definer set search_path = '' as $$
declare
  v_admin public.platform_admins;
begin
  v_admin := public.admin_actor(p_admin_id, false);
  update public.platform_admins set last_login_at = now() where user_id = p_admin_id;
  perform public.write_admin_audit(v_admin, 'login', null, null, null, null, null, null, p_ip);
end
$$;

-- A failed admin login: wrong password, not an admin, or a wrong authenticator code. At most 20 per address per
-- 10 minutes are kept, so a flood cannot bury real entries. Returns whether it was logged.
create function public.admin_record_failed_login(p_email text, p_stage text, p_ip inet default null) returns boolean
language plpgsql security definer set search_path = '' as $$
declare
  v_email text := lower(left(btrim(coalesce(p_email, '')), 200));
  v_admin public.platform_admins;
begin
  if p_stage is null or p_stage not in ('password', 'not_admin', 'totp') then
    raise exception 'invalid_stage' using errcode = '22023';
  end if;
  if p_ip is not null and (
    select count(*) from public.admin_audit_log l
    where l.action = 'login_failed' and l.ip = p_ip and l.created_at > now() - interval '10 minutes'
  ) >= 20 then
    return false;
  end if;
  select a.* into v_admin
  from public.platform_admins a join auth.users u on u.id = a.user_id
  where lower(u.email) = v_email;
  insert into public.admin_audit_log (admin_user_id, admin_email, admin_role, action, after, ip)
  values (v_admin.user_id, nullif(v_email, ''), v_admin.role, 'login_failed', jsonb_build_object('stage', p_stage), p_ip);
  return true;
end
$$;

revoke execute on function
  public.admin_record(uuid, text, uuid, uuid, text, text, jsonb, jsonb, inet),
  public.admin_record_login(uuid, inet),
  public.admin_record_failed_login(text, text, inet)
from public, anon, authenticated;
grant execute on function
  public.admin_record(uuid, text, uuid, uuid, text, text, jsonb, jsonb, inet),
  public.admin_record_login(uuid, inet),
  public.admin_record_failed_login(text, text, inet)
to service_role;
```

- [ ] **Step 5: Apply the migrations and run the tests**

Run: `npm run db:push && npm run test:db`
Expected: both migrations apply; `admin_schema.test.sql` 30/30 and every older file passes — `RESULT: PASS` (baseline + 30).

- [ ] **Step 6: Regenerate the database types**

Run: `npm run db:types && npx prettier --write src/lib/supabase/database.types.ts && npx tsc --noEmit && npm test`
Expected: `restaurant_status: "active" | "suspended" | "closed"`, `platform_admin_role` and `restaurant_plan` appear in the types; type-check and unit tests pass unchanged.

- [ ] **Step 7: Commit**

```bash
git add supabase/migrations/20261130000100_restaurant_closed_status.sql supabase/migrations/20261130000110_platform_admin.sql supabase/tests/admin_schema.test.sql src/lib/supabase/database.types.ts
git commit -m "feat: add admin roles, plan limits, platform settings, internal notes and an insert-only admin audit log" -m "Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
```

---
### Task 2: Suspension freezes staff, the staff gate and the sign-ups switch in the database

Makes a suspended or closed restaurant really stop for its staff (roadmap carry-forward: `acting_staff_id`/`is_staff_of` ignored the status), sends its staff to a `/suspended` page instead of the app, lets the sign-ups switch refuse new restaurants in the database, and adds the `table_sessions.closed_by` index that releasing a number (deleting a staff login) needs.

**Files:**
- Create: `supabase/migrations/20261130000120_suspension_freeze.sql`
- Create: `supabase/tests/suspension.test.sql`
- Modify: `src/lib/auth/staff.ts` (whole file below)
- Create: `src/app/suspended/page.tsx`
- Modify: `src/proxy.ts` (matcher)
- Modify: `src/app/t/[qrCode]/load.ts` (closed restaurants show "temporarily unavailable")
- Modify: `src/lib/orders/errors.ts` (+ `restaurant_inactive`)
- Modify: `src/lib/supabase/database.types.ts` (regenerated)
- Test: `tests/unit/require-staff.test.ts` (extended), `tests/unit/order-errors.test.ts` (one test added)

**Interfaces:**
- Consumes: `platform_settings.signups_open` (Task 1); `signOut()` from `src/app/app/actions.ts` (Plan 1).
- Produces:
  - `is_member_of(r uuid) → boolean` (active staff row, any restaurant status; `authenticated`, `service_role`); restaurant SELECT policy "staff read own restaurant" now uses it.
  - `is_staff_of`, `is_manager_of`, `manages_storage_folder` return false and `acting_staff_id` raises `42501 restaurant_inactive` unless `restaurants.status = 'active'`.
  - `create_restaurant_with_manager` raises `P0001 signups_closed` while `platform_settings.signups_open` is false.
  - Index `table_sessions_closed_by_idx (closed_by)`.
  - `type RestaurantStatus = Database['public']['Enums']['restaurant_status']`; `CurrentStaff.restaurantStatus: RestaurantStatus`; `requireStaff()` redirects staff of a non-active restaurant to `/suspended` (before the password gate and the role check).
  - `/suspended` page: heading **This restaurant is suspended** or **This restaurant's account is closed**, button **Log out**.
  - `staffOrderError({ message: 'restaurant_inactive' })` → `This restaurant's account is suspended. Ask the owner to contact Servdeck support.`

- [ ] **Step 1: Write the failing pgTAP file**

`supabase/tests/suspension.test.sql`:

```sql
begin;
create extension if not exists pgtap with schema extensions;
select plan(18);

-- Fixtures (run as postgres, which bypasses RLS)
insert into auth.users (id, email) values
  ('b6000000-0000-0000-0000-0000000000a1', 'p6freeze-mona@example.com'),
  ('b6000000-0000-0000-0000-0000000000a2', 'p6freeze-wasi@example.com'),
  ('b6000000-0000-0000-0000-0000000000a3', 'p6freeze-ivan@example.com'),
  ('b6000000-0000-0000-0000-0000000000c1', 'p6freeze-newbie@example.com');
insert into public.restaurants (id, name, slug) values
  ('b6b6b6b6-0000-0000-0000-000000000001', 'P6 Freeze Cafe', 'p6freeze-cafe-test');
insert into public.staff (id, restaurant_id, user_id, name, role, phone, is_owner, active) values
  ('b6c00000-0000-0000-0000-0000000000a1', 'b6b6b6b6-0000-0000-0000-000000000001', 'b6000000-0000-0000-0000-0000000000a1', 'Freeze Mona', 'manager', null, true, true),
  ('b6c00000-0000-0000-0000-0000000000a2', 'b6b6b6b6-0000-0000-0000-000000000001', 'b6000000-0000-0000-0000-0000000000a2', 'Freeze Wasi', 'waiter', '+8801866600002', false, true),
  ('b6c00000-0000-0000-0000-0000000000a3', 'b6b6b6b6-0000-0000-0000-000000000001', 'b6000000-0000-0000-0000-0000000000a3', 'Freeze Ivan', 'waiter', '+8801866600003', false, false);
insert into public.tables (id, restaurant_id, label, qr_code) values
  ('b6d00000-0000-0000-0000-000000000001', 'b6b6b6b6-0000-0000-0000-000000000001', 'F1', 'b6b6b6b6b6b6b6b6b6b6b6b6b6b60001');
insert into public.menu_categories (id, restaurant_id, name_en) values
  ('b6e00000-0000-0000-0000-000000000001', 'b6b6b6b6-0000-0000-0000-000000000001', 'Mains');
insert into public.menu_items (id, restaurant_id, category_id, name_en, price) values
  ('b6f00000-0000-0000-0000-000000000001', 'b6b6b6b6-0000-0000-0000-000000000001', 'b6e00000-0000-0000-0000-000000000001', 'Freeze Biryani', 25000);
update public.platform_settings set signups_open = true;

select has_index('public', 'table_sessions', 'table_sessions_closed_by_idx',
  'deleting a staff login finds the tabs they closed by index');

-- Wasi, waiter, while the restaurant is active
set local role authenticated;
set local request.jwt.claims to '{"sub":"b6000000-0000-0000-0000-0000000000a2","role":"authenticated"}';
select ok(public.is_staff_of('b6b6b6b6-0000-0000-0000-000000000001'), 'staff of an active restaurant are staff');
select lives_ok($$ select public.set_my_on_shift(true) $$, 'and can act');
reset role;

update public.restaurants set status = 'suspended' where id = 'b6b6b6b6-0000-0000-0000-000000000001';
set local role authenticated;
select ok(not public.is_staff_of('b6b6b6b6-0000-0000-0000-000000000001'), 'a suspended restaurant has no acting staff');
select throws_ok($$ select public.set_my_on_shift(false) $$,
  '42501', 'restaurant_inactive', 'staff RPCs refuse a suspended restaurant');
select is((select count(*)::int from public.tables), 0, 'its staff read none of its data');
select is((select status::text from public.restaurants where id = 'b6b6b6b6-0000-0000-0000-000000000001'),
  'suspended', 'but they still see their own restaurant''s status (for the suspended page)');

-- Mona, manager
set local request.jwt.claims to '{"sub":"b6000000-0000-0000-0000-0000000000a1","role":"authenticated"}';
select ok(not public.is_manager_of('b6b6b6b6-0000-0000-0000-000000000001'),
  'the manager of a suspended restaurant is not a manager');
select throws_ok(
  $$ insert into public.tables (restaurant_id, label) values ('b6b6b6b6-0000-0000-0000-000000000001', 'F2') $$,
  '42501', null, 'and cannot add tables');
select throws_ok($$ select public.set_dish_available('b6f00000-0000-0000-0000-000000000001', false) $$,
  '42501', 'restaurant_inactive', 'or mark dishes sold out');
select ok(not public.manages_storage_folder('b6b6b6b6-0000-0000-0000-000000000001/items/00000000-0000-0000-0000-000000000001.png'),
  'or upload images');
reset role;

update public.restaurants set status = 'closed' where id = 'b6b6b6b6-0000-0000-0000-000000000001';
set local role authenticated;
select ok(
  not public.is_staff_of('b6b6b6b6-0000-0000-0000-000000000001')
    and not public.is_manager_of('b6b6b6b6-0000-0000-0000-000000000001'),
  'a closed restaurant freezes its staff too');
select ok(public.is_member_of('b6b6b6b6-0000-0000-0000-000000000001'),
  'its active staff are still members, so they see the closed page');
set local request.jwt.claims to '{"sub":"b6000000-0000-0000-0000-0000000000a3","role":"authenticated"}';
select ok(not public.is_member_of('b6b6b6b6-0000-0000-0000-000000000001'), 'deactivated staff are not members');
reset role;

set local request.jwt.claims to '{"role":"anon"}';
set local role anon;
select ok(
  public.get_menu_by_qr('b6b6b6b6b6b6b6b6b6b6b6b6b6b60001') is null
    and (select restaurant_status::text from public.get_table_by_qr('b6b6b6b6b6b6b6b6b6b6b6b6b6b60001')) = 'closed',
  'customers of a closed restaurant get no menu and can be told why');
reset role;

update public.restaurants set status = 'active' where id = 'b6b6b6b6-0000-0000-0000-000000000001';
set local role authenticated;
set local request.jwt.claims to '{"sub":"b6000000-0000-0000-0000-0000000000a2","role":"authenticated"}';
select lives_ok($$ select public.set_my_on_shift(false) $$, 'reactivating restores staff actions');
reset role;

-- Sign-ups switch
update public.platform_settings set signups_open = false;
set local role authenticated;
set local request.jwt.claims to '{"sub":"b6000000-0000-0000-0000-0000000000c1","role":"authenticated"}';
select throws_ok($$ select public.create_restaurant_with_manager('Closed Door', 'closed-door-p6test', 'Nia') $$,
  'P0001', 'signups_closed', 'no new restaurants while sign-ups are closed');
reset role;
update public.platform_settings set signups_open = true;
set local role authenticated;
select lives_ok($$ select public.create_restaurant_with_manager('Open Door', 'open-door-p6test', 'Nia') $$,
  'sign-ups work again once reopened');
reset role;

select * from finish();
rollback;
```

- [ ] **Step 2: Run it to make sure it fails**

Run: `npm run test:db`
Expected: `suspension.test.sql` fails (`table_sessions_closed_by_idx` missing, `is_member_of` does not exist); `RESULT: FAIL`.

- [ ] **Step 3: Write the migration**

`supabase/migrations/20261130000120_suspension_freeze.sql`:

```sql
-- Servdeck Plan 6: a suspended or closed restaurant is frozen for its staff (roadmap carry-forward), the sign-ups
-- switch is enforced in the database, and releasing a number (deleting a staff login) has the index it needs.

-- 1. Members: active staff of a restaurant whatever its status. Used only to read their own restaurant row, so
--    the "suspended" page can say what happened.
create function public.is_member_of(r uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from public.staff s where s.restaurant_id = r and s.user_id = auth.uid() and s.active
  )
$$;
revoke execute on function public.is_member_of(uuid) from public, anon;
grant execute on function public.is_member_of(uuid) to authenticated, service_role;

drop policy "staff read own restaurant" on public.restaurants;
create policy "staff read own restaurant" on public.restaurants
  for select to authenticated using (public.is_member_of(id));

-- 2. Acting staff are active staff of an ACTIVE restaurant. Every staff policy and staff RPC goes through these,
--    so suspending or closing a restaurant stops its staff reading, writing, uploading and acting at once.
--    (create or replace keeps the existing grants.)
create or replace function public.is_staff_of(r uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from public.staff s join public.restaurants x on x.id = s.restaurant_id
    where s.restaurant_id = r and s.user_id = auth.uid() and s.active and x.status = 'active'
  )
$$;

create or replace function public.is_manager_of(r uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from public.staff s join public.restaurants x on x.id = s.restaurant_id
    where s.restaurant_id = r and s.user_id = auth.uid() and s.active and s.role = 'manager' and x.status = 'active'
  )
$$;

create or replace function public.acting_staff_id(p_restaurant_id uuid, p_roles public.staff_role[])
returns uuid
language plpgsql stable security definer set search_path = '' as $$
declare
  v_staff_id uuid;
  v_status public.restaurant_status;
begin
  select s.id, x.status into v_staff_id, v_status
  from public.staff s join public.restaurants x on x.id = s.restaurant_id
  where s.restaurant_id = p_restaurant_id and s.user_id = auth.uid() and s.active and s.role = any (p_roles);
  if v_staff_id is null then
    raise exception 'not_allowed' using errcode = '42501';
  end if;
  if v_status <> 'active' then
    raise exception 'restaurant_inactive' using errcode = '42501';
  end if;
  return v_staff_id;
end
$$;

create or replace function public.manages_storage_folder(p_name text) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from public.staff s join public.restaurants x on x.id = s.restaurant_id
    where s.user_id = auth.uid() and s.active and s.role = 'manager' and x.status = 'active'
      and s.restaurant_id::text = (storage.foldername(p_name))[1]
  )
$$;

-- 3. Sign-ups switch: no new restaurants while an admin has closed sign-ups.
create or replace function public.create_restaurant_with_manager(
  p_restaurant_name text, p_slug text, p_manager_name text
) returns uuid
language plpgsql security definer set search_path = '' as $$
declare
  v_restaurant_id uuid;
begin
  if auth.uid() is null then
    raise exception 'not authenticated';
  end if;
  if not coalesce((select s.signups_open from public.platform_settings s where s.id), true) then
    raise exception 'signups_closed' using errcode = 'P0001';
  end if;
  if exists (select 1 from public.staff where user_id = auth.uid()) then
    raise exception 'user already belongs to a restaurant';
  end if;
  insert into public.restaurants (name, slug)
    values (p_restaurant_name, p_slug)
    returning id into v_restaurant_id;
  insert into public.staff (restaurant_id, user_id, name, role, is_owner)
    values (v_restaurant_id, auth.uid(), p_manager_name, 'manager', true);
  return v_restaurant_id;
end
$$;

-- 4. Releasing a number deletes the staff login; staff rows cascade and table_sessions.closed_by is set to null,
--    which scans closed_by (roadmap carry-forward). help_calls.claimed_by is indexed since Plan 4.
create index table_sessions_closed_by_idx on public.table_sessions (closed_by);
```

- [ ] **Step 4: Apply it and run the database tests**

Run: `npm run db:push && npm run test:db && npm run db:types && npx prettier --write src/lib/supabase/database.types.ts`
Expected: `suspension.test.sql` 18/18; all other files still pass (`foundation_rls`, `menu_rls`, `ordering_*`, `help_*`, `push_rpc` rely on active restaurants and keep passing) — `RESULT: PASS` (baseline + 48).

- [ ] **Step 5: Write the failing unit tests**

In `tests/unit/require-staff.test.ts`, replace the `setUser` helper with:

```ts
function setUser(role: 'manager' | 'waiter', mustChange: boolean, status: 'active' | 'suspended' | 'closed' = 'active') {
  state.user = { id: 'u1', email: 'a@b.co' }
  state.row = {
    id: 's1',
    name: 'Sam',
    role,
    active: true,
    must_change_password: mustChange,
    on_shift: false,
    restaurant_id: 'r1',
    restaurants: { name: 'Cafe', logo_path: null, status },
  }
}
```

and append:

```ts
describe('requireStaff restaurant status gate', () => {
  it('sends staff of a suspended restaurant to /suspended', async () => {
    setUser('manager', false, 'suspended')
    expect(await redirectTarget(requireStaff())).toBe('/suspended')
    expect(await redirectTarget(requireStaff(['manager']))).toBe('/suspended')
  })

  it('sends staff of a closed restaurant to /suspended', async () => {
    setUser('waiter', false, 'closed')
    expect(await redirectTarget(requireStaff(['waiter']))).toBe('/suspended')
  })

  it('checks the status before the password gate', async () => {
    setUser('waiter', true, 'suspended')
    expect(await redirectTarget(requireStaff(undefined, { allowMustChangePassword: true }))).toBe('/suspended')
  })
})
```

In `tests/unit/order-errors.test.ts`, append:

```ts
describe('staffOrderError for a frozen restaurant', () => {
  it('explains restaurant_inactive', () => {
    expect(staffOrderError({ code: '42501', message: 'restaurant_inactive' })).toBe(
      "This restaurant's account is suspended. Ask the owner to contact Servdeck support.",
    )
  })
})
```

- [ ] **Step 6: Run them to make sure they fail**

Run: `npx vitest run tests/unit/require-staff.test.ts tests/unit/order-errors.test.ts`
Expected: the three status-gate tests fail (`expected null to be '/suspended'`) and `restaurant_inactive` returns `null`.

- [ ] **Step 7: Implement the gate**

Replace `src/lib/auth/staff.ts` with:

```ts
import { cache } from 'react'
import { redirect } from 'next/navigation'
import { createClient } from '@/lib/supabase/server'
import { makeRestaurantSlug } from '@/lib/slug'
import { signUpSchema } from '@/lib/validation'
import type { Database } from '@/lib/supabase/database.types'

export type StaffRole = Database['public']['Enums']['staff_role']
export type RestaurantStatus = Database['public']['Enums']['restaurant_status']

export type CurrentStaff = {
  userId: string
  email: string
  staffId: string
  name: string
  role: StaffRole
  restaurantId: string
  restaurantName: string
  restaurantLogoPath: string | null
  /** active, suspended or closed. Only active restaurants get past requireStaff(). */
  restaurantStatus: RestaurantStatus
  mustChangePassword: boolean
  onShift: boolean
}

type Client = Awaited<ReturnType<typeof createClient>>

async function loadStaffRow(supabase: Client, userId: string) {
  const { data, error } = await supabase
    .from('staff')
    .select(
      'id, name, role, active, must_change_password, on_shift, restaurant_id, restaurants(name, logo_path, status)',
    )
    .eq('user_id', userId)
    .maybeSingle()
  if (error) throw error
  return data
}

export const getCurrentStaff = cache(async (): Promise<CurrentStaff | null> => {
  const supabase = await createClient()
  const {
    data: { user },
  } = await supabase.auth.getUser()
  if (!user) return null

  let row = await loadStaffRow(supabase, user.id)

  // A manager who signed up with email confirmation on has no restaurant yet:
  // finish creating it on their first authenticated visit.
  if (!row) {
    const pending = signUpSchema.pick({ restaurantName: true, managerName: true }).safeParse({
      restaurantName: user.user_metadata?.restaurant_name,
      managerName: user.user_metadata?.full_name,
    })
    if (!pending.success) return null
    const { error } = await supabase.rpc('create_restaurant_with_manager', {
      p_restaurant_name: pending.data.restaurantName,
      p_slug: makeRestaurantSlug(pending.data.restaurantName),
      p_manager_name: pending.data.managerName,
    })
    if (error) {
      console.error('create_restaurant_with_manager failed', error.code, error.message)
      return null
    }
    row = await loadStaffRow(supabase, user.id)
    if (!row) return null
  }

  if (!row.active) return null

  return {
    userId: user.id,
    email: user.email ?? '',
    staffId: row.id,
    name: row.name,
    role: row.role,
    restaurantId: row.restaurant_id,
    restaurantName: row.restaurants?.name ?? '',
    restaurantLogoPath: row.restaurants?.logo_path ?? null,
    // The restaurant row is readable by its active members whatever its status (is_member_of); if it is somehow
    // missing, treat the restaurant as not active rather than letting the user in.
    restaurantStatus: row.restaurants?.status ?? 'suspended',
    mustChangePassword: row.must_change_password,
    onShift: row.on_shift,
  }
})

export type RequireStaffOptions = {
  /**
   * Let an account that still has to replace its temporary password through. Only the staff
   * layout (which then shows nothing but the "Set your password" screen) and the /app home page
   * pass this, so the redirect below always lands on that screen and cannot loop.
   */
  allowMustChangePassword?: boolean
}

export async function requireStaff(roles?: StaffRole[], options: RequireStaffOptions = {}): Promise<CurrentStaff> {
  const staff = await getCurrentStaff()
  if (!staff) {
    const supabase = await createClient()
    const {
      data: { user },
    } = await supabase.auth.getUser()
    redirect(user ? '/login?error=no-access' : '/login')
  }
  // A suspended or closed restaurant: nothing in the staff app opens (the database refuses its staff anyway).
  if (staff.restaurantStatus !== 'active') redirect('/suspended')
  // Every other page and server action stays closed until the temporary password is replaced.
  if (staff.mustChangePassword && !options.allowMustChangePassword) redirect('/app')
  if (roles && !roles.includes(staff.role)) redirect('/app')
  return staff
}
```

In `src/lib/orders/errors.ts`, add this entry to `STAFF_ERRORS` (after `not_allowed`):

```ts
  restaurant_inactive: "This restaurant's account is suspended. Ask the owner to contact Servdeck support.",
```

- [ ] **Step 8: Add the `/suspended` page, the proxy route and the closed-restaurant notice**

`src/app/suspended/page.tsx`:

```tsx
import type { Metadata } from 'next'
import { redirect } from 'next/navigation'
import { AuthShell } from '@/components/auth-shell'
import { getCurrentStaff } from '@/lib/auth/staff'
import { signOut } from '@/app/app/actions'

export const metadata: Metadata = { title: 'Restaurant unavailable', robots: { index: false, follow: false } }

/** Where requireStaff() sends staff of a suspended or closed restaurant. Never shows the admin's reason. */
export default async function SuspendedPage() {
  const staff = await getCurrentStaff()
  if (!staff) redirect('/login')
  if (staff.restaurantStatus === 'active') redirect('/app')
  const closed = staff.restaurantStatus === 'closed'
  return (
    <AuthShell
      title={closed ? "This restaurant's account is closed" : 'This restaurant is suspended'}
      subtitle={staff.restaurantName}
    >
      <p className="text-sm text-neutral-600">
        {closed
          ? 'Servdeck is no longer available for this restaurant.'
          : "Servdeck is paused for this restaurant, so staff can't use the app or take orders right now."}{' '}
        The restaurant owner can contact Servdeck support to find out more.
      </p>
      <form action={signOut} className="mt-6">
        <button className="btn-secondary w-full">Log out</button>
      </form>
    </AuthShell>
  )
}
```

In `src/proxy.ts`, replace the matcher with:

```ts
export const config = {
  matcher: ['/app/:path*', '/login', '/signup', '/suspended'],
}
```

In `src/app/t/[qrCode]/load.ts`, replace

```ts
  if (table?.restaurant_status === 'suspended') {
```

with

```ts
  if (table && table.restaurant_status !== 'active') {
```

and the comment above it with `// No menu: tell a suspended or closed restaurant apart from an unknown or disabled code.`

- [ ] **Step 9: Run the tests, type-check and lint**

Run: `npm test && npx tsc --noEmit && npm run lint`
Expected: PASS (baseline + 4 unit tests); no type or lint errors.

- [ ] **Step 10: Commit**

```bash
git add supabase/migrations/20261130000120_suspension_freeze.sql supabase/tests/suspension.test.sql src/lib/supabase/database.types.ts src/lib/auth/staff.ts src/app/suspended/page.tsx src/proxy.ts "src/app/t/[qrCode]/load.ts" src/lib/orders/errors.ts tests/unit/require-staff.test.ts tests/unit/order-errors.test.ts
git commit -m "feat: freeze staff of suspended or closed restaurants and enforce the sign-ups switch in the database" -m "Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
```

---
### Task 3: Plan limits enforced in the database, clear messages for managers, and the ordering lock

Tables, staff and dishes stop at the restaurant's limits no matter which path adds them (manager RLS writes, the service-role staff insert, a batch insert, switching a row back on); managers read one clear sentence instead of a generic error; and an admin's "ordering paused" lock cannot be undone from the manager's Settings.

**Files:**
- Create: `supabase/migrations/20261130000130_plan_limits.sql`
- Create: `supabase/tests/limits.test.sql`
- Create: `src/lib/limits.ts`
- Test: `tests/unit/limits.test.ts`
- Modify: `src/app/app/tables/actions.ts` (`addTables`, `setTableActive`)
- Modify: `src/app/app/menu/actions.ts` (`addDish`)
- Modify: `src/app/app/staff/actions.ts` (`createStaffAccount`, `setStaffActive`)
- Modify: `src/app/app/settings/actions.ts` (`updateSettings`), `src/app/app/settings/page.tsx`, `src/app/app/settings/settings-form.tsx`

**Interfaces:**
- Consumes: `restaurants.max_tables | max_staff | max_dishes | ordering_locked` (Task 1).
- Produces:
  - Triggers `tables_enforce_limit` (before insert or update of `active`), `staff_enforce_limit` (same), `menu_items_enforce_limit` (before insert) raising `P0001` with message `limit_tables | limit_staff | limit_dishes` and `detail` = the limit; trigger `restaurants_keep_ordering_lock` raising `P0001 ordering_locked` when a signed-in user changes `ordering_paused` of a locked restaurant.
  - `src/lib/limits.ts`: `limitMessage(error: { code?: string; message: string; details?: string | null }): string | null`, `ORDERING_LOCKED_MESSAGE`, `storageFullMessage(quotaMb: number): string`.
  - `SettingsForm` takes `orderingLocked: boolean`.

- [ ] **Step 1: Write the failing pgTAP file**

`supabase/tests/limits.test.sql`:

```sql
begin;
create extension if not exists pgtap with schema extensions;
select plan(15);

-- Fixtures (run as postgres, which bypasses RLS)
insert into auth.users (id, email) values
  ('c6000000-0000-0000-0000-0000000000a1', 'p6limit-mona@example.com'),
  ('c6000000-0000-0000-0000-0000000000a2', 'p6limit-wasi@example.com'),
  ('c6000000-0000-0000-0000-0000000000a3', 'p6limit-ivan@example.com');
insert into public.restaurants (id, name, slug) values
  ('c6c6c6c6-0000-0000-0000-000000000001', 'P6 Limit Cafe', 'p6limit-cafe-test');
update public.restaurants set max_tables = 2, max_staff = 2, max_dishes = 1
where id = 'c6c6c6c6-0000-0000-0000-000000000001';
insert into public.staff (restaurant_id, user_id, name, role, phone, is_owner) values
  ('c6c6c6c6-0000-0000-0000-000000000001', 'c6000000-0000-0000-0000-0000000000a1', 'Limit Mona', 'manager', null, true);
insert into public.tables (restaurant_id, label, qr_code) values
  ('c6c6c6c6-0000-0000-0000-000000000001', 'L1', 'c6c6c6c6c6c6c6c6c6c6c6c6c6c60001');
insert into public.menu_categories (id, restaurant_id, name_en) values
  ('c6e00000-0000-0000-0000-000000000001', 'c6c6c6c6-0000-0000-0000-000000000001', 'Mains');

-- The message and detail of an error, for checking what the app turns into a sentence.
create function pg_temp.error_of(p_sql text) returns text language plpgsql as $$
declare
  v_message text;
  v_detail text;
begin
  execute p_sql;
  return 'no error';
exception when others then
  get stacked diagnostics v_message = message_text, v_detail = pg_exception_detail;
  return v_message || ':' || coalesce(v_detail, '');
end
$$;

-- Mona, manager: tables and dishes go through RLS writes
set local role authenticated;
set local request.jwt.claims to '{"sub":"c6000000-0000-0000-0000-0000000000a1","role":"authenticated"}';
select lives_ok(
  $$ insert into public.tables (restaurant_id, label) values ('c6c6c6c6-0000-0000-0000-000000000001', 'L2') $$,
  'a manager adds tables up to the plan limit');
select throws_ok(
  $$ insert into public.tables (restaurant_id, label) values ('c6c6c6c6-0000-0000-0000-000000000001', 'L3') $$,
  'P0001', 'limit_tables', 'one more active table than the plan allows is refused');
select lives_ok(
  $$ update public.tables set active = false
     where restaurant_id = 'c6c6c6c6-0000-0000-0000-000000000001' and label = 'L2' $$,
  'turning a table off frees a place');
select throws_ok(
  $$ insert into public.tables (restaurant_id, label) values
       ('c6c6c6c6-0000-0000-0000-000000000001', 'L3'), ('c6c6c6c6-0000-0000-0000-000000000001', 'L4') $$,
  'P0001', 'limit_tables', 'a batch that would pass the limit is refused as a whole');
select lives_ok(
  $$ insert into public.tables (restaurant_id, label) values ('c6c6c6c6-0000-0000-0000-000000000001', 'L3') $$,
  'the freed place can be used');
select throws_ok(
  $$ update public.tables set active = true
     where restaurant_id = 'c6c6c6c6-0000-0000-0000-000000000001' and label = 'L2' $$,
  'P0001', 'limit_tables', 'switching a table back on counts too');
select lives_ok(
  $$ insert into public.menu_items (restaurant_id, category_id, name_en, price)
     values ('c6c6c6c6-0000-0000-0000-000000000001', 'c6e00000-0000-0000-0000-000000000001', 'Limit Dal', 9000) $$,
  'a manager adds dishes up to the limit');
select throws_ok(
  $$ insert into public.menu_items (restaurant_id, category_id, name_en, price)
     values ('c6c6c6c6-0000-0000-0000-000000000001', 'c6e00000-0000-0000-0000-000000000001', 'Limit Rice', 5000) $$,
  'P0001', 'limit_dishes', 'dishes beyond the limit are refused');
select throws_ok(
  $$ update public.restaurants set max_tables = 100 where id = 'c6c6c6c6-0000-0000-0000-000000000001' $$,
  '42501', null, 'managers cannot raise their own limits');
reset role;

-- Staff accounts are inserted by the server with the secret key (createStaffAccount)
set local role service_role;
set local request.jwt.claims to '{"role":"service_role"}';
select lives_ok(
  $$ insert into public.staff (restaurant_id, user_id, name, role, phone)
     values ('c6c6c6c6-0000-0000-0000-000000000001', 'c6000000-0000-0000-0000-0000000000a2', 'Limit Wasi', 'waiter', '+8801866700002') $$,
  'staff accounts up to the limit are created');
select throws_ok(
  $$ insert into public.staff (restaurant_id, user_id, name, role, phone)
     values ('c6c6c6c6-0000-0000-0000-000000000001', 'c6000000-0000-0000-0000-0000000000a3', 'Limit Ivan', 'waiter', '+8801866700003') $$,
  'P0001', 'limit_staff', 'even the server cannot create staff beyond the limit');
reset role;
select is(
  pg_temp.error_of($$ insert into public.staff (restaurant_id, user_id, name, role, phone)
     values ('c6c6c6c6-0000-0000-0000-000000000001', 'c6000000-0000-0000-0000-0000000000a3', 'Limit Ivan', 'waiter', '+8801866700003') $$),
  'limit_staff:2', 'the error carries the limit for the manager''s message');

-- Ordering lock
update public.restaurants set ordering_paused = true, ordering_locked = true
where id = 'c6c6c6c6-0000-0000-0000-000000000001';
set local role authenticated;
set local request.jwt.claims to '{"sub":"c6000000-0000-0000-0000-0000000000a1","role":"authenticated"}';
select throws_ok(
  $$ update public.restaurants set ordering_paused = false where id = 'c6c6c6c6-0000-0000-0000-000000000001' $$,
  'P0001', 'ordering_locked', 'a manager cannot resume ordering that Servdeck paused');
select lives_ok(
  $$ update public.restaurants set name = 'P6 Limit Cafe Two', ordering_paused = true
     where id = 'c6c6c6c6-0000-0000-0000-000000000001' $$,
  'the rest of Settings still saves');
reset role;
select throws_ok(
  $$ update public.restaurants set ordering_locked = true, ordering_paused = false
     where id = 'c6c6c6c6-0000-0000-0000-000000000001' $$,
  '23514', null, 'a locked restaurant is always paused');

select * from finish();
rollback;
```

- [ ] **Step 2: Run it to make sure it fails**

Run: `npm run test:db`
Expected: `limits.test.sql` fails at the second assertion (`threw no exception`); `RESULT: FAIL`.

- [ ] **Step 3: Write the migration**

`supabase/migrations/20261130000130_plan_limits.sql`:

```sql
-- Servdeck Plan 6: plan limits hold whichever path adds rows (manager RLS writes, the server's staff insert, batch
-- inserts, switching a row back on), and an admin's ordering lock holds against the manager's Settings.
-- Errors: P0001 limit_tables | limit_staff | limit_dishes with detail = the limit (src/lib/limits.ts words them).
-- An advisory lock per restaurant and kind makes concurrent requests take turns, so two cannot both take the last
-- place. Rows inserted earlier in the same statement are visible here, so a batch is counted row by row.

create function public.enforce_table_limit() returns trigger
language plpgsql security definer set search_path = '' as $$
declare
  v_max int;
  v_count int;
begin
  -- Only a row that starts counting: a new active table, or one switched back on.
  if tg_op = 'UPDATE' then
    if old.active or not new.active then
      return new;
    end if;
  elsif not new.active then
    return new;
  end if;
  perform pg_advisory_xact_lock(hashtextextended('servdeck:limit:tables:' || new.restaurant_id::text, 0));
  select r.max_tables into v_max from public.restaurants r where r.id = new.restaurant_id;
  select count(*) into v_count from public.tables t
  where t.restaurant_id = new.restaurant_id and t.active and t.id <> new.id;
  if v_count >= v_max then
    raise exception 'limit_tables' using errcode = 'P0001', detail = v_max::text;
  end if;
  return new;
end
$$;

create function public.enforce_staff_limit() returns trigger
language plpgsql security definer set search_path = '' as $$
declare
  v_max int;
  v_count int;
begin
  if tg_op = 'UPDATE' then
    if old.active or not new.active then
      return new;
    end if;
  elsif not new.active then
    return new;
  end if;
  perform pg_advisory_xact_lock(hashtextextended('servdeck:limit:staff:' || new.restaurant_id::text, 0));
  select r.max_staff into v_max from public.restaurants r where r.id = new.restaurant_id;
  select count(*) into v_count from public.staff s
  where s.restaurant_id = new.restaurant_id and s.active and s.id <> new.id;
  if v_count >= v_max then
    raise exception 'limit_staff' using errcode = 'P0001', detail = v_max::text;
  end if;
  return new;
end
$$;

create function public.enforce_dish_limit() returns trigger
language plpgsql security definer set search_path = '' as $$
declare
  v_max int;
  v_count int;
begin
  perform pg_advisory_xact_lock(hashtextextended('servdeck:limit:dishes:' || new.restaurant_id::text, 0));
  select r.max_dishes into v_max from public.restaurants r where r.id = new.restaurant_id;
  select count(*) into v_count from public.menu_items i where i.restaurant_id = new.restaurant_id;
  if v_count >= v_max then
    raise exception 'limit_dishes' using errcode = 'P0001', detail = v_max::text;
  end if;
  return new;
end
$$;

-- Staff sessions (auth.uid() set) cannot resume ordering an admin locked; admin RPCs run as the service role
-- (no auth.uid()) and change both columns together.
create function public.keep_ordering_lock() returns trigger
language plpgsql set search_path = '' as $$
begin
  if auth.uid() is not null and old.ordering_locked
     and (new.ordering_paused is distinct from old.ordering_paused
          or new.ordering_locked is distinct from old.ordering_locked) then
    raise exception 'ordering_locked' using errcode = 'P0001';
  end if;
  return new;
end
$$;

revoke execute on function
  public.enforce_table_limit(),
  public.enforce_staff_limit(),
  public.enforce_dish_limit(),
  public.keep_ordering_lock()
from public, anon, authenticated, service_role;

create trigger tables_enforce_limit before insert or update of active on public.tables
  for each row execute function public.enforce_table_limit();
create trigger staff_enforce_limit before insert or update of active on public.staff
  for each row execute function public.enforce_staff_limit();
create trigger menu_items_enforce_limit before insert on public.menu_items
  for each row execute function public.enforce_dish_limit();
create trigger restaurants_keep_ordering_lock before update on public.restaurants
  for each row execute function public.keep_ordering_lock();
```

- [ ] **Step 4: Apply it and run the database tests**

Run: `npm run db:push && npm run test:db`
Expected: `limits.test.sql` 15/15; every other file passes (fixtures stay well under the default 30 tables, 15 staff, 200 dishes) — `RESULT: PASS` (baseline + 63).

- [ ] **Step 5: Write the failing unit tests**

`tests/unit/limits.test.ts`:

```ts
import { describe, it, expect } from 'vitest'
import { limitMessage, ORDERING_LOCKED_MESSAGE, storageFullMessage } from '@/lib/limits'

describe('limitMessage', () => {
  it.each([
    [
      'limit_tables',
      'Your plan allows 30 active tables. Turn off a table you no longer use, or contact Servdeck support for more.',
    ],
    [
      'limit_staff',
      'Your plan allows 30 active staff accounts. Deactivate someone who has left, or contact Servdeck support for more.',
    ],
    [
      'limit_dishes',
      'Your plan allows 30 dishes. Delete dishes you no longer serve, or contact Servdeck support for more.',
    ],
  ])('words %s with the limit from the error detail', (message, text) => {
    expect(limitMessage({ code: 'P0001', message, details: '30' })).toBe(text)
  })

  it('uses the singular for a limit of one', () => {
    expect(limitMessage({ code: 'P0001', message: 'limit_tables', details: '1' })).toBe(
      'Your plan allows 1 active table. Turn off a table you no longer use, or contact Servdeck support for more.',
    )
  })

  it('still explains a limit when the detail is missing', () => {
    expect(limitMessage({ code: 'P0001', message: 'limit_dishes', details: null })).toBe(
      'Your plan allows only so many dishes. Delete dishes you no longer serve, or contact Servdeck support for more.',
    )
  })

  it('explains the ordering lock', () => {
    expect(limitMessage({ code: 'P0001', message: 'ordering_locked' })).toBe(ORDERING_LOCKED_MESSAGE)
    expect(ORDERING_LOCKED_MESSAGE).toBe(
      'Servdeck support has paused ordering for this restaurant. Contact support to resume it.',
    )
  })

  it('returns null for anything else, so it gets logged', () => {
    expect(limitMessage({ code: '23505', message: 'duplicate key value violates unique constraint' })).toBeNull()
    expect(limitMessage({ message: 'constructor' })).toBeNull()
  })
})

describe('storageFullMessage', () => {
  it('names the quota', () => {
    expect(storageFullMessage(100)).toBe(
      "Your plan's photo storage (100 MB) is full. Remove photos you no longer use, or contact Servdeck support for more.",
    )
  })
})
```

- [ ] **Step 6: Run them to make sure they fail**

Run: `npx vitest run tests/unit/limits.test.ts`
Expected: FAIL — `Failed to resolve import "@/lib/limits"`.

- [ ] **Step 7: Implement `limitMessage`**

`src/lib/limits.ts`:

```ts
// What managers read when the database refuses something because of the restaurant's plan
// (see 20261130000130_plan_limits.sql and 20261130000160_storage_hygiene.sql).

/** A refusal as Supabase reports it (PostgrestError): the trigger's message, and the limit as its detail. */
type DbError = { code?: string; message: string; details?: string | null }

const LIMITS = {
  limit_tables: { one: 'active table', many: 'active tables', fix: 'Turn off a table you no longer use' },
  limit_staff: { one: 'active staff account', many: 'active staff accounts', fix: 'Deactivate someone who has left' },
  limit_dishes: { one: 'dish', many: 'dishes', fix: 'Delete dishes you no longer serve' },
} as const

export const ORDERING_LOCKED_MESSAGE =
  'Servdeck support has paused ordering for this restaurant. Contact support to resume it.'

/** A plan limit or Servdeck's ordering lock → one sentence for the manager. Null for anything else (log it). */
export function limitMessage(error: DbError): string | null {
  if (error.message === 'ordering_locked') return ORDERING_LOCKED_MESSAGE
  if (!Object.hasOwn(LIMITS, error.message)) return null
  const { one, many, fix } = LIMITS[error.message as keyof typeof LIMITS]
  const limit = Number(error.details)
  const allowed = Number.isInteger(limit) && limit > 0 ? `${limit} ${limit === 1 ? one : many}` : `only so many ${many}`
  return `Your plan allows ${allowed}. ${fix}, or contact Servdeck support for more.`
}

export function storageFullMessage(quotaMb: number): string {
  return `Your plan's photo storage (${quotaMb} MB) is full. Remove photos you no longer use, or contact Servdeck support for more.`
}
```

- [ ] **Step 8: Use it in the manager's actions**

In `src/app/app/tables/actions.ts`, add `import { limitMessage } from '@/lib/limits'` and replace

```ts
  if (error) return { error: fail('insert tables', error) }
```

with

```ts
  if (error) return { error: limitMessage(error) ?? fail('insert tables', error) }
```

and, in `setTableActive` (Plan 4 Task 12's version), replace

```ts
  if (error) return { error: fail('set table active', error) }
```

with

```ts
  if (error) return { error: limitMessage(error) ?? fail('set table active', error) }
```

In `src/app/app/menu/actions.ts`, add `import { limitMessage } from '@/lib/limits'` and, in `addDish`, replace

```ts
    return { error: error.code === '23503' ? 'Pick a category' : fail('insert dish', error), values: formValues(form) }
```

with

```ts
    return {
      error: error.code === '23503' ? 'Pick a category' : (limitMessage(error) ?? fail('insert dish', error)),
      values: formValues(form),
    }
```

In `src/app/app/staff/actions.ts`, add `import { limitMessage } from '@/lib/limits'`; in `createStaffAccount` replace

```ts
    return { error: staffError.code === '23505' ? NUMBER_TAKEN : fail('insert staff', staffError) }
```

with

```ts
    if (staffError.code === '23505') return { error: NUMBER_TAKEN }
    return { error: limitMessage(staffError) ?? fail('insert staff', staffError) }
```

and in `setStaffActive` (Plan 4 Task 12's version) replace

```ts
  if (error) return { error: fail('update staff', error) }
```

with

```ts
  if (error) return { error: limitMessage(error) ?? fail('update staff', error) }
```

In `src/app/app/settings/actions.ts`, add `import { limitMessage } from '@/lib/limits'` and, in `updateSettings`, replace

```ts
  if (error) return { error: fail('update settings', error), values: formValues(form) }
```

with

```ts
  if (error) return { error: limitMessage(error) ?? fail('update settings', error), values: formValues(form) }
```

- [ ] **Step 9: Show the lock in Settings**

In `src/app/app/settings/page.tsx`, change the select to

```ts
    .select('name, logo_path, default_wait_minutes, confirm_first_order, ordering_paused, ordering_locked')
```

and the form to

```tsx
        <SettingsForm
          initial={{
            name: restaurant.name,
            defaultWaitMinutes: restaurant.default_wait_minutes,
            confirmFirstOrder: restaurant.confirm_first_order,
            orderingPaused: restaurant.ordering_paused,
          }}
          orderingLocked={restaurant.ordering_locked}
        />
```

In `src/app/app/settings/settings-form.tsx`, add `import { ORDERING_LOCKED_MESSAGE } from '@/lib/limits'`, change the signature to

```tsx
export function SettingsForm({ initial, orderingLocked }: { initial: Settings; orderingLocked: boolean }) {
```

and replace the "Pause ordering" `<Checkbox … />` with

```tsx
      {orderingLocked ? (
        <div>
          {/* Locked by Servdeck: submit "paused" unchanged so the rest of the form still saves. */}
          <input type="hidden" name="orderingPaused" value="on" />
          <p className="flex items-center gap-2 text-neutral-500">
            <input type="checkbox" checked disabled readOnly aria-hidden />
            <span>Ordering is paused</span>
          </p>
          <p className="mt-1 text-sm text-amber-800">{ORDERING_LOCKED_MESSAGE}</p>
        </div>
      ) : (
        <Checkbox
          label="Pause ordering (menu stays visible)"
          name="orderingPaused"
          defaultChecked={v ? v.orderingPaused === 'on' : initial.orderingPaused}
        />
      )}
```

- [ ] **Step 10: Run the tests, type-check and lint**

Run: `npm test && npx tsc --noEmit && npm run lint`
Expected: PASS (baseline + 12 unit tests); no errors.

- [ ] **Step 11: Commit**

```bash
git add supabase/migrations/20261130000130_plan_limits.sql supabase/tests/limits.test.sql src/lib/limits.ts tests/unit/limits.test.ts src/app/app/tables/actions.ts src/app/app/menu/actions.ts src/app/app/staff/actions.ts src/app/app/settings/actions.ts src/app/app/settings/page.tsx src/app/app/settings/settings-form.tsx
git commit -m "feat: enforce plan limits for tables, staff and dishes in the database and explain them to managers" -m "Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
```

---
### Task 4: Admin read RPCs — one query per screen, with the indexes they need

Builds the read side every admin screen uses: the overview (KPIs, 30-day sign-ups, "needs attention"), the restaurant list (search by name, owner email or staff mobile; filter; sort; paginate), the restaurant detail, the audit log (filters, pages), the admins list and the platform settings. All aggregate in SQL and run as the service role; the TypeScript side parses each result once with zod.

**Files:**
- Create: `supabase/migrations/20261130000140_admin_read_rpcs.sql`
- Create: `supabase/tests/admin_read_rpc.test.sql`
- Create: `src/lib/admin/permissions.ts` (roles; the action list is used from Task 6 on)
- Create: `src/lib/admin/schemas.ts`
- Create: `src/lib/admin/load.ts`
- Modify: `src/lib/supabase/database.types.ts` (regenerated)
- Test: `tests/unit/admin-schemas.test.ts`

**Interfaces:**
- Consumes: Task 1 tables and columns; `orders`, `table_sessions`, `tables`, `staff`, `menu_*`, `help_calls`, `push_subscriptions` (Plans 1–4); `ORDER_STATUSES` from `src/lib/orders/schemas.ts`.
- Produces (SQL, service role only unless noted):
  - Extension `pg_trgm` (schema `extensions`); indexes `restaurants_name_trgm_idx` (gin), `restaurants_created_idx`, `restaurants_status_created_idx`, `orders_placed_idx`, `table_sessions_closed_at_idx` (closed only), `help_calls_created_idx`.
  - Internal: `restaurant_usage(p_restaurant_id uuid) → table (restaurant_id, tables, staff, dishes, storage_bytes)` (active tables and staff, all dishes, bytes in the restaurant's `menu-images` folder; all restaurants when null); `admin_attention() → table (restaurant_id, name, reason, limit_kind, used, max, rank, created_at)`.
  - `admin_overview() → { restaurants: { total, active7d, newThisWeek, suspended, closed }, today: Totals, last30Days: Totals, aiImportsThisMonth: null, signups: [{ day: 'YYYY-MM-DD', count }] (30, oldest first), attention: [{ restaurantId, name, reason, limit, used, max }] (≤ 25) }` with `Totals = { orders, gmv, paidOrders, helpCalls }`.
  - `admin_list_restaurants(p_search text default null, p_phone text default null, p_status text default null, p_plan text default null, p_sort text default 'signup', p_page int default 1, p_page_size int default 25) → { total, page, pageSize, rows: [{ id, name, slug, status, plan, createdAt, ownerName, ownerEmail, tables, staff, orders7d, revenue30d, lastActivityAt }] }`; sorts `signup | activity | orders | name`; errors `22023 invalid_sort | invalid_status | invalid_plan`; page size ≤ 5000.
  - `admin_audit_entries(p_admin_user_id uuid default null, p_action text default null, p_restaurant_id uuid default null, p_from timestamptz default null, p_to timestamptz default null, p_page int default 1, p_page_size int default 50) → { total, page, pageSize, rows: AuditEntry[] }` newest first (`p_from` inclusive, `p_to` exclusive).
  - `admin_restaurant_detail(p_restaurant_id uuid) → RestaurantDetail | null` (profile, status + reason, plan, settings, limits, usage, owner, staff with raw phone, tables, menu summary, today, last 10 orders, last 50 notes, last 20 audit entries).
  - `admin_list_admins() → [{ userId, email, role, createdAt, lastLoginAt, totpVerified }]`; `admin_get_settings() → { signupsOpen, bannerEnabled, bannerTextEn, defaults: Limits, updatedAt }`.
- Produces (TypeScript):
  - `src/lib/admin/permissions.ts`: `ADMIN_ROLES = ['owner','support'] as const`, `type AdminRole`, `ADMIN_ROLE_LABEL: Record<AdminRole, string>` (`Owner admin` / `Support admin`).
  - `src/lib/admin/schemas.ts`: `RESTAURANT_STATUSES`, `type RestaurantStatus`, `PLANS`, `type Plan`, `LIMIT_KINDS`, `type LimitKind`, `ATTENTION_REASONS`; schemas and types `overviewSchema/Overview`, `type Totals`, `type AttentionItem`, `restaurantListSchema/RestaurantList`, `type RestaurantRow`, `restaurantDetailSchema/RestaurantDetail`, `type StaffMember`, `auditEntrySchema/AuditEntry`, `auditPageSchema/AuditPage`, `adminListSchema/AdminEntry[]`, `platformSettingsSchema/PlatformSettings`, `type Limits`.
  - `src/lib/admin/load.ts` (server-only): `loadOverview(): Promise<Overview>`, `loadRestaurantDetail(id: string): Promise<RestaurantDetail | null>`, `loadAdmins(): Promise<AdminEntry[]>`, `loadPlatformSettings(): Promise<PlatformSettings>` (Tasks 9 and 13 add `loadRestaurants` and `loadAuditEntries`).

- [ ] **Step 1: Write the failing pgTAP file**

`supabase/tests/admin_read_rpc.test.sql`:

```sql
begin;
create extension if not exists pgtap with schema extensions;
select plan(26);

-- Fixtures (run as postgres, which bypasses RLS)
update public.platform_settings set default_max_tables = 30;
insert into auth.users (id, email, last_sign_in_at) values
  ('d6000000-0000-0000-0000-0000000000a1', 'p6read-admin@example.com', null),
  ('d6000000-0000-0000-0000-0000000000b1', 'p6read-ola@example.com', now() - interval '1 hour'),
  ('d6000000-0000-0000-0000-0000000000b2', 'p6read-wasi@example.com', null),
  ('d6000000-0000-0000-0000-0000000000c1', 'p6read-bina@example.com', null);
insert into public.platform_admins (user_id, role) values ('d6000000-0000-0000-0000-0000000000a1', 'owner');
insert into public.restaurants (id, name, slug) values
  ('d6d6d6d6-0000-0000-0000-000000000001', 'P6 Read Alpha', 'p6read-alpha-test'),
  ('d6d6d6d6-0000-0000-0000-000000000002', 'P6 Read Beta', 'p6read-beta-test');
update public.restaurants set created_at = now() - interval '2 days' where id = 'd6d6d6d6-0000-0000-0000-000000000001';
update public.restaurants set status = 'suspended', plan = 'pro', status_reason = 'Unpaid test'
where id = 'd6d6d6d6-0000-0000-0000-000000000002';
insert into public.staff (id, restaurant_id, user_id, name, role, phone, is_owner) values
  ('d6c00000-0000-0000-0000-0000000000b1', 'd6d6d6d6-0000-0000-0000-000000000001', 'd6000000-0000-0000-0000-0000000000b1', 'Read Ola', 'manager', null, true),
  ('d6c00000-0000-0000-0000-0000000000b2', 'd6d6d6d6-0000-0000-0000-000000000001', 'd6000000-0000-0000-0000-0000000000b2', 'Read Wasi', 'waiter', '+8801866800002', false),
  ('d6c00000-0000-0000-0000-0000000000c1', 'd6d6d6d6-0000-0000-0000-000000000002', 'd6000000-0000-0000-0000-0000000000c1', 'Read Bina', 'manager', null, true);
insert into public.tables (id, restaurant_id, label, qr_code) values
  ('d6d00000-0000-0000-0000-000000000001', 'd6d6d6d6-0000-0000-0000-000000000001', 'R1', 'd6d6d6d6d6d6d6d6d6d6d6d6d6d60001');
insert into public.table_sessions (id, restaurant_id, table_id, status, closed_at, paid, confirmed_at) values
  ('d6e00000-0000-0000-0000-000000000001', 'd6d6d6d6-0000-0000-0000-000000000001', 'd6d00000-0000-0000-0000-000000000001',
   'closed', now(), true, now());
insert into public.orders (restaurant_id, session_id, round_no, request_id, status, total, reject_reason) values
  ('d6d6d6d6-0000-0000-0000-000000000001', 'd6e00000-0000-0000-0000-000000000001', 1, 'd6f00000-0000-0000-0000-000000000001', 'served', 25000, null),
  ('d6d6d6d6-0000-0000-0000-000000000001', 'd6e00000-0000-0000-0000-000000000001', 2, 'd6f00000-0000-0000-0000-000000000002', 'rejected', 9000, 'Out of rice');
insert into public.admin_notes (restaurant_id, admin_user_id, admin_email, body) values
  ('d6d6d6d6-0000-0000-0000-000000000001', 'd6000000-0000-0000-0000-0000000000a1', 'p6read-admin@example.com', 'Called about QR printing');
insert into public.admin_audit_log (admin_user_id, admin_email, admin_role, action, restaurant_id, restaurant_name, reason, created_at) values
  ('d6000000-0000-0000-0000-0000000000a1', 'p6read-admin@example.com', 'owner', 'restaurant_suspended',
   'd6d6d6d6-0000-0000-0000-000000000001', 'P6 Read Alpha', 'Test suspend', now() - interval '2 minutes'),
  ('d6000000-0000-0000-0000-0000000000a1', 'p6read-admin@example.com', 'owner', 'restaurant_reactivated',
   'd6d6d6d6-0000-0000-0000-000000000001', 'P6 Read Alpha', 'Test reactivate', now() - interval '1 minute');

-- Privileges
select ok(
  has_function_privilege('service_role', 'public.admin_overview()', 'execute')
    and has_function_privilege('service_role', 'public.admin_list_restaurants(text, text, text, text, text, int, int)', 'execute')
    and has_function_privilege('service_role', 'public.admin_restaurant_detail(uuid)', 'execute')
    and has_function_privilege('service_role', 'public.admin_audit_entries(uuid, text, uuid, timestamptz, timestamptz, int, int)', 'execute')
    and has_function_privilege('service_role', 'public.admin_list_admins()', 'execute')
    and has_function_privilege('service_role', 'public.admin_get_settings()', 'execute'),
  'the server reads every admin screen');
select ok(
  not has_function_privilege('authenticated', 'public.admin_overview()', 'execute')
    and not has_function_privilege('anon', 'public.admin_list_restaurants(text, text, text, text, text, int, int)', 'execute')
    and not has_function_privilege('authenticated', 'public.admin_restaurant_detail(uuid)', 'execute')
    and not has_function_privilege('authenticated', 'public.admin_audit_entries(uuid, text, uuid, timestamptz, timestamptz, int, int)', 'execute')
    and not has_function_privilege('authenticated', 'public.admin_list_admins()', 'execute')
    and not has_function_privilege('anon', 'public.admin_get_settings()', 'execute'),
  'browsers cannot read admin screens');
select ok(
  not has_function_privilege('service_role', 'public.restaurant_usage(uuid)', 'execute')
    and not has_function_privilege('service_role', 'public.admin_attention()', 'execute'),
  'the usage and attention helpers are internal');

-- Indexes
select has_index('public', 'orders', 'orders_placed_idx', 'platform-wide order windows use an index');
select has_index('public', 'restaurants', 'restaurants_name_trgm_idx', 'name search uses a trigram index');
select has_index('public', 'table_sessions', 'table_sessions_closed_at_idx', 'platform-wide takings use an index');
select has_index('public', 'help_calls', 'help_calls_created_idx', 'platform-wide help-call counts use an index');

-- Attention (internal; read as postgres)
select ok(
  exists (select 1 from public.admin_attention() a
          where a.restaurant_id = 'd6d6d6d6-0000-0000-0000-000000000001' and a.reason = 'no_menu'),
  'a restaurant with no dishes a day after sign-up needs attention');

set local role service_role;
set local request.jwt.claims to '{"role":"service_role"}';

-- Restaurant list
select is(
  (select (r->>'total') || '|' || (r->'rows'->0->>'name') || '|' || (r->'rows'->0->>'ownerEmail') || '|'
          || (r->'rows'->0->>'tables') || '|' || (r->'rows'->0->>'staff') || '|'
          || (r->'rows'->0->>'orders7d') || '|' || (r->'rows'->0->>'revenue30d')
   from (select public.admin_list_restaurants('P6 Read Alpha') as r) x),
  '1|P6 Read Alpha|p6read-ola@example.com|1|2|1|25000',
  'search by name returns the restaurant with its counts (rejected orders do not count)');
select is(public.admin_list_restaurants('p6read-ola')->'rows'->0->>'name', 'P6 Read Alpha', 'search by owner email');
select is(public.admin_list_restaurants('01866800002', '+8801866800002')->'rows'->0->>'name', 'P6 Read Alpha',
  'search by a staff mobile number');
select is(
  (select (r->'rows'->0->>'name') || ':' || (r->>'total')
   from (select public.admin_list_restaurants('P6 Read', null, 'suspended') as r) x),
  'P6 Read Beta:1', 'filter by status');
select is(public.admin_list_restaurants('P6 Read', null, null, 'pro')->>'total', '1', 'filter by plan');
select is(
  (select (r->>'total') || ':' || jsonb_array_length(r->'rows') || ':' || (r->'rows'->0->>'name')
   from (select public.admin_list_restaurants('P6 Read', null, null, null, 'name', 2, 1) as r) x),
  '2:1:P6 Read Beta', 'pages through the results in the chosen order');
select is(public.admin_list_restaurants('P6 Read%')->>'total', '0', '% and _ in a search are literal characters');
select throws_ok($$ select public.admin_list_restaurants(null, null, null, null, 'popularity') $$,
  '22023', 'invalid_sort', 'only the listed sorts exist');

-- Restaurant detail
select is(
  (select (d->'owner'->>'email') || '|' || jsonb_array_length(d->'staff') || '|' || (d->'staff'->1->>'phone') || '|'
          || (d->'limits'->>'maxTables') || '|' || (d->'usage'->>'tables') || '|' || (d->'usage'->>'dishes')
   from (select public.admin_restaurant_detail('d6d6d6d6-0000-0000-0000-000000000001') as d) x),
  'p6read-ola@example.com|2|+8801866800002|30|1|0', 'detail: owner, staff with numbers, limits and usage');
select is(
  (select jsonb_array_length(d->'recentOrders') || '|' || (d->'today'->>'revenue') || '|' || (d->'notes'->0->>'body')
          || '|' || jsonb_array_length(d->'audit') || '|' || (d->'audit'->0->>'action')
   from (select public.admin_restaurant_detail('d6d6d6d6-0000-0000-0000-000000000001') as d) x),
  '2|25000|Called about QR printing|2|restaurant_reactivated',
  'detail: recent orders, today''s revenue, notes and the newest audit entries first');
select is(public.admin_restaurant_detail('d6d6d6d6-0000-0000-0000-000000000002')->>'statusReason', 'Unpaid test',
  'admins see the status reason');
select ok(public.admin_restaurant_detail('d6d6d6d6-0000-0000-0000-0000000000ff') is null,
  'an unknown restaurant has no detail');

-- Overview
select ok(
  (select jsonb_array_length(o->'signups') = 30
          and (o->'restaurants'->>'total')::int >= 2
          and (o->'restaurants'->>'suspended')::int >= 1
          and (o->'today'->>'gmv')::bigint >= 25000
          and (o->'last30Days'->>'paidOrders')::int >= 1
          and jsonb_array_length(o->'attention') <= 25
   from (select public.admin_overview() as o) x),
  'the overview counts every restaurant, today''s takings, 30 days of sign-ups and at most 25 attention items');

-- Audit log
select is(
  (select (a->>'total') || ':' || (a->'rows'->0->>'action')
   from (select public.admin_audit_entries(null, null, 'd6d6d6d6-0000-0000-0000-000000000001') as a) x),
  '2:restaurant_reactivated', 'the audit log filters by restaurant, newest first');
select is(public.admin_audit_entries('d6000000-0000-0000-0000-0000000000a1', 'restaurant_suspended')->>'total', '1',
  'and by admin and action');
select is(
  public.admin_audit_entries(null, null, 'd6d6d6d6-0000-0000-0000-000000000001', now() + interval '1 day')->>'total', '0',
  'and by date');

-- Admins and settings
select ok(
  exists (select 1 from jsonb_array_elements(public.admin_list_admins()) a
          where a->>'email' = 'p6read-admin@example.com' and a->>'role' = 'owner' and a->>'totpVerified' = 'false'),
  'admins are listed with their role and authenticator status');
select ok(
  public.admin_get_settings() ? 'signupsOpen' and public.admin_get_settings()->'defaults' ? 'maxTables',
  'platform settings are readable by the server');
reset role;

select * from finish();
rollback;
```

- [ ] **Step 2: Run it to make sure it fails**

Run: `npm run test:db`
Expected: `admin_read_rpc.test.sql` errors with `function public.admin_overview() does not exist`; `RESULT: FAIL`.

- [ ] **Step 3: Write the migration**

`supabase/migrations/20261130000140_admin_read_rpcs.sql`:

```sql
-- Servdeck Plan 6: what the admin screens read — one RPC per screen, aggregated in SQL, service role only.
-- Hosted Supabase: the postgres role that owns these definer functions can read auth.users, auth.mfa_factors and
-- storage.objects.

create extension if not exists pg_trgm with schema extensions;

-- Indexes for list filters and sorts and for the platform-wide windows (the per-restaurant ones exist since Plan 4).
create index restaurants_name_trgm_idx on public.restaurants using gin (name extensions.gin_trgm_ops);
create index restaurants_created_idx on public.restaurants (created_at desc);
create index restaurants_status_created_idx on public.restaurants (status, created_at desc);
create index orders_placed_idx on public.orders (placed_at);
create index table_sessions_closed_at_idx on public.table_sessions (closed_at) where status = 'closed';
create index help_calls_created_idx on public.help_calls (created_at);

-- Internal: usage against the limits — active tables, active staff, all dishes, bytes in the restaurant's folder of
-- menu-images. One restaurant, or every restaurant when p_restaurant_id is null (grouped, not per row).
create function public.restaurant_usage(p_restaurant_id uuid)
returns table (restaurant_id uuid, tables bigint, staff bigint, dishes bigint, storage_bytes bigint)
language sql stable security definer set search_path = '' as $$
  select r.id, coalesce(t.n, 0), coalesce(s.n, 0), coalesce(d.n, 0), coalesce(o.bytes, 0)
  from public.restaurants r
  left join (
    select x.restaurant_id, count(*) as n from public.tables x
    where x.active and (p_restaurant_id is null or x.restaurant_id = p_restaurant_id)
    group by x.restaurant_id
  ) t on t.restaurant_id = r.id
  left join (
    select x.restaurant_id, count(*) as n from public.staff x
    where x.active and (p_restaurant_id is null or x.restaurant_id = p_restaurant_id)
    group by x.restaurant_id
  ) s on s.restaurant_id = r.id
  left join (
    select x.restaurant_id, count(*) as n from public.menu_items x
    where p_restaurant_id is null or x.restaurant_id = p_restaurant_id
    group by x.restaurant_id
  ) d on d.restaurant_id = r.id
  left join (
    select split_part(x.name, '/', 1) as folder, sum(coalesce((x.metadata->>'size')::bigint, 0))::bigint as bytes
    from storage.objects x
    where x.bucket_id = 'menu-images' and (p_restaurant_id is null or x.name like p_restaurant_id::text || '/%')
    group by split_part(x.name, '/', 1)
  ) o on o.folder = r.id::text
  where p_restaurant_id is null or r.id = p_restaurant_id
$$;

-- Internal: active restaurants that need an admin. rank: 0 escalated calls waiting, 1 at 80 % of a limit,
-- 2 no dishes a day after sign-up, 3 no tables a day after sign-up.
create function public.admin_attention()
returns table (restaurant_id uuid, name text, reason text, limit_kind text, used bigint, max bigint, rank int,
  created_at timestamptz)
language sql stable security definer set search_path = '' as $$
  with u as (select * from public.restaurant_usage(null))
  select r.id, r.name, 'unanswered_calls'::text, null::text, count(*)::bigint, null::bigint, 0, r.created_at
  from public.restaurants r
  join public.help_calls c on c.restaurant_id = r.id
  where r.status = 'active' and c.status = 'open' and c.escalation_count > 0
  group by r.id, r.name, r.created_at
  union all
  select r.id, r.name, 'near_limit', l.kind, l.used, l.max, 1, r.created_at
  from public.restaurants r
  join u on u.restaurant_id = r.id
  cross join lateral (values
    ('tables', u.tables, r.max_tables::bigint),
    ('staff', u.staff, r.max_staff::bigint),
    ('dishes', u.dishes, r.max_dishes::bigint),
    ('storage', u.storage_bytes, r.storage_mb::bigint * 1048576)
  ) as l (kind, used, max)
  where r.status = 'active' and l.used * 10 >= l.max * 8
  union all
  select r.id, r.name, 'no_menu', null, null, null, 2, r.created_at
  from public.restaurants r
  join u on u.restaurant_id = r.id
  where r.status = 'active' and u.dishes = 0 and r.created_at < now() - interval '1 day'
  union all
  select r.id, r.name, 'no_tables', null, null, null, 3, r.created_at
  from public.restaurants r
  join u on u.restaurant_id = r.id
  where r.status = 'active' and u.tables = 0 and r.created_at < now() - interval '1 day'
$$;

revoke execute on function public.restaurant_usage(uuid), public.admin_attention()
from public, anon, authenticated, service_role;

-- Overview. "Today" and the 30-day window start at midnight Asia/Dhaka (as the manager overview does).
-- gmv = non-rejected order totals of tabs closed as paid; paidOrders = how many orders that is (for the average).
create function public.admin_overview()
returns jsonb
language sql stable security definer set search_path = '' as $$
  with bounds as (
    select
      date_trunc('day', now() at time zone 'Asia/Dhaka') at time zone 'Asia/Dhaka' as today,
      (date_trunc('day', now() at time zone 'Asia/Dhaka') - interval '29 days') at time zone 'Asia/Dhaka' as month_start
  ),
  placed as (
    select o.restaurant_id, o.placed_at
    from public.orders o cross join bounds b
    where o.placed_at >= b.month_start and o.status <> 'rejected'
  ),
  paid as (
    select s.closed_at, o.total
    from public.table_sessions s
    join public.orders o on o.session_id = s.id
    cross join bounds b
    where s.status = 'closed' and s.paid and s.closed_at >= b.month_start and o.status <> 'rejected'
  ),
  calls as (
    select c.created_at from public.help_calls c cross join bounds b where c.created_at >= b.month_start
  )
  select jsonb_build_object(
    'restaurants', (
      select jsonb_build_object(
        'total', count(*),
        'active7d', (
          select count(*) from public.restaurants x
          where x.status = 'active'
            and x.id in (select p.restaurant_id from placed p where p.placed_at >= now() - interval '7 days')),
        'newThisWeek', count(*) filter (where r.created_at >= now() - interval '7 days'),
        'suspended', count(*) filter (where r.status = 'suspended'),
        'closed', count(*) filter (where r.status = 'closed'))
      from public.restaurants r
    ),
    'today', jsonb_build_object(
      'orders', (select count(*) from placed p where p.placed_at >= b.today),
      'gmv', (select coalesce(sum(p.total), 0) from paid p where p.closed_at >= b.today),
      'paidOrders', (select count(*) from paid p where p.closed_at >= b.today),
      'helpCalls', (select count(*) from calls c where c.created_at >= b.today)),
    'last30Days', jsonb_build_object(
      'orders', (select count(*) from placed),
      'gmv', (select coalesce(sum(p.total), 0) from paid p),
      'paidOrders', (select count(*) from paid),
      'helpCalls', (select count(*) from calls)),
    'aiImportsThisMonth', null::int,
    'signups', (
      select jsonb_agg(jsonb_build_object('day', d.day, 'count', coalesce(s.n, 0)) order by d.day)
      from (select (now() at time zone 'Asia/Dhaka')::date - g as day from generate_series(0, 29) g) d
      left join (
        select (r.created_at at time zone 'Asia/Dhaka')::date as day, count(*) as n
        from public.restaurants r
        where r.created_at >= b.month_start
        group by 1
      ) s on s.day = d.day
    ),
    'attention', coalesce((
      select jsonb_agg(jsonb_build_object(
        'restaurantId', a.restaurant_id, 'name', a.name, 'reason', a.reason, 'limit', a.limit_kind,
        'used', a.used, 'max', a.max) order by a.rank, a.created_at desc, a.restaurant_id)
      from (
        select * from public.admin_attention() x order by x.rank, x.created_at desc, x.restaurant_id limit 25
      ) a
    ), '[]'::jsonb)
  )
  from bounds b
$$;

-- Restaurant list: search (name or owner email, or a staff mobile number in p_phone), filter, sort, one page.
-- The sort key is computed for every match (orders and activity need it); the columns only for the page shown.
create function public.admin_list_restaurants(
  p_search text default null, p_phone text default null, p_status text default null, p_plan text default null,
  p_sort text default 'signup', p_page int default 1, p_page_size int default 25
) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare
  v_sort text := coalesce(p_sort, 'signup');
  v_page int := greatest(coalesce(p_page, 1), 1);
  v_size int := least(greatest(coalesce(p_page_size, 25), 1), 5000);
  v_pattern text;
begin
  if v_sort not in ('signup', 'activity', 'orders', 'name') then
    raise exception 'invalid_sort' using errcode = '22023';
  end if;
  if p_status is not null and p_status not in ('active', 'suspended', 'closed') then
    raise exception 'invalid_status' using errcode = '22023';
  end if;
  if p_plan is not null and p_plan not in ('free', 'pro', 'custom') then
    raise exception 'invalid_plan' using errcode = '22023';
  end if;
  if nullif(btrim(coalesce(p_search, '')), '') is not null then
    -- % and _ typed in the search are literal characters, not wildcards.
    v_pattern := '%' || replace(replace(replace(btrim(p_search), '\', '\\'), '%', '\%'), '_', '\_') || '%';
  end if;

  return (
    with matched as (
      select r.id, r.name, r.slug, r.status, r.plan, r.created_at, o.name as owner_name, u.email as owner_email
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
    keyed as (
      select m.*,
        case when v_sort = 'name' then lower(m.name) end as k_name,
        case when v_sort = 'signup' then m.created_at end as k_signup,
        case when v_sort = 'activity' then greatest(m.created_at,
          (select max(x.placed_at) from public.orders x where x.restaurant_id = m.id)) end as k_activity,
        case when v_sort = 'orders' then (
          select count(*) from public.orders x
          where x.restaurant_id = m.id and x.placed_at >= now() - interval '7 days' and x.status <> 'rejected') end as k_orders
      from matched m
    ),
    ranked as (
      select k.*, row_number() over (
        order by k.k_name, k.k_signup desc, k.k_activity desc nulls last, k.k_orders desc, k.created_at desc, k.id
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
          'tables', (select count(*) from public.tables t where t.restaurant_id = p.id and t.active),
          'staff', (select count(*) from public.staff s where s.restaurant_id = p.id and s.active),
          'orders7d', (select count(*) from public.orders x
                       where x.restaurant_id = p.id and x.placed_at >= now() - interval '7 days' and x.status <> 'rejected'),
          'revenue30d', (select coalesce(sum(x.total), 0) from public.table_sessions s
                         join public.orders x on x.session_id = s.id
                         where s.restaurant_id = p.id and s.status = 'closed' and s.paid
                           and s.closed_at >= now() - interval '30 days' and x.status <> 'rejected'),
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

-- Audit log: filters, newest first, one page. Used by the audit screen, its CSV export and the restaurant detail.
create function public.admin_audit_entries(
  p_admin_user_id uuid default null, p_action text default null, p_restaurant_id uuid default null,
  p_from timestamptz default null, p_to timestamptz default null, p_page int default 1, p_page_size int default 50
) returns jsonb
language sql stable security definer set search_path = '' as $$
  with filtered as (
    select l.* from public.admin_audit_log l
    where (p_admin_user_id is null or l.admin_user_id = p_admin_user_id)
      and (p_action is null or l.action = p_action)
      and (p_restaurant_id is null or l.restaurant_id = p_restaurant_id)
      and (p_from is null or l.created_at >= p_from)
      and (p_to is null or l.created_at < p_to)
  ),
  bounds as (
    select greatest(coalesce(p_page, 1), 1) as page, least(greatest(coalesce(p_page_size, 50), 1), 5000) as size
  )
  select jsonb_build_object(
    'total', (select count(*) from filtered),
    'page', b.page,
    'pageSize', b.size,
    'rows', coalesce((
      select jsonb_agg(jsonb_build_object(
        'id', x.id, 'createdAt', x.created_at, 'adminUserId', x.admin_user_id, 'adminEmail', x.admin_email,
        'adminRole', x.admin_role, 'action', x.action, 'restaurantId', x.restaurant_id,
        'restaurantName', x.restaurant_name, 'targetUserId', x.target_user_id, 'targetLabel', x.target_label,
        'reason', x.reason, 'before', x.before, 'after', x.after, 'ip', host(x.ip)
      ) order by x.created_at desc, x.id desc)
      from (
        select f.* from filtered f order by f.created_at desc, f.id desc limit b.size offset (b.page - 1) * b.size
      ) x
    ), '[]'::jsonb)
  )
  from bounds b
$$;

-- Restaurant detail: everything the detail page shows, in one call. Phones are returned whole; the page masks them.
create function public.admin_restaurant_detail(p_restaurant_id uuid)
returns jsonb
language sql stable security definer set search_path = '' as $$
  with day as (
    select date_trunc('day', now() at time zone 'Asia/Dhaka') at time zone 'Asia/Dhaka' as start
  )
  select jsonb_build_object(
    'id', r.id, 'name', r.name, 'slug', r.slug, 'logoPath', r.logo_path, 'createdAt', r.created_at,
    'status', r.status, 'statusReason', r.status_reason, 'statusChangedAt', r.status_changed_at, 'plan', r.plan,
    'settings', jsonb_build_object(
      'defaultWaitMinutes', r.default_wait_minutes, 'confirmFirstOrder', r.confirm_first_order,
      'orderingPaused', r.ordering_paused, 'orderingLocked', r.ordering_locked, 'aiImportEnabled', r.ai_import_enabled),
    'limits', jsonb_build_object(
      'maxTables', r.max_tables, 'maxStaff', r.max_staff, 'maxDishes', r.max_dishes,
      'storageMb', r.storage_mb, 'aiImportsPerMonth', r.ai_imports_per_month),
    'usage', (
      select jsonb_build_object('tables', u.tables, 'staff', u.staff, 'dishes', u.dishes, 'storageBytes', u.storage_bytes)
      from public.restaurant_usage(r.id) u),
    'owner', (
      select jsonb_build_object('staffId', s.id, 'userId', s.user_id, 'name', s.name, 'email', au.email,
        'lastSignInAt', au.last_sign_in_at)
      from public.staff s join auth.users au on au.id = s.user_id
      where s.restaurant_id = r.id and s.is_owner),
    'staff', coalesce((
      select jsonb_agg(jsonb_build_object(
        'id', s.id, 'userId', s.user_id, 'name', s.name, 'role', s.role, 'phone', s.phone, 'active', s.active,
        'isOwner', s.is_owner, 'mustChangePassword', s.must_change_password, 'lastSignInAt', au.last_sign_in_at,
        'pushDevices', (select count(*) from public.push_subscriptions p where p.staff_id = s.id)
      ) order by s.is_owner desc, s.active desc, s.name, s.id)
      from public.staff s join auth.users au on au.id = s.user_id
      where s.restaurant_id = r.id), '[]'::jsonb),
    'tables', jsonb_build_object(
      'total', (select count(*) from public.tables t where t.restaurant_id = r.id),
      'active', (select count(*) from public.tables t where t.restaurant_id = r.id and t.active)),
    'menu', jsonb_build_object(
      'categories', (select count(*) from public.menu_categories c where c.restaurant_id = r.id),
      'dishes', (select count(*) from public.menu_items i where i.restaurant_id = r.id),
      'unavailable', (select count(*) from public.menu_items i where i.restaurant_id = r.id and not i.available),
      'byCategory', coalesce((
        select jsonb_agg(jsonb_build_object(
          'name', c.name_en,
          'dishes', (select count(*) from public.menu_items i where i.category_id = c.id)
        ) order by c.sort, c.created_at, c.id)
        from public.menu_categories c where c.restaurant_id = r.id), '[]'::jsonb)),
    'today', jsonb_build_object(
      'orders', (select count(*) from public.orders o
                 where o.restaurant_id = r.id and o.placed_at >= d.start and o.status <> 'rejected'),
      'revenue', (select coalesce(sum(o.total), 0) from public.table_sessions s
                  join public.orders o on o.session_id = s.id
                  where s.restaurant_id = r.id and s.status = 'closed' and s.paid and s.closed_at >= d.start
                    and o.status <> 'rejected'),
      'openTabs', (select count(*) from public.table_sessions s where s.restaurant_id = r.id and s.status = 'open'),
      'openCalls', (select count(*) from public.help_calls c
                    where c.restaurant_id = r.id and c.status in ('open', 'claimed'))),
    'recentOrders', coalesce((
      select jsonb_agg(jsonb_build_object(
        'id', x.id, 'roundNo', x.round_no, 'status', x.status, 'total', x.total, 'placedAt', x.placed_at,
        'tableLabel', x.label) order by x.placed_at desc, x.id)
      from (
        select o.id, o.round_no, o.status, o.total, o.placed_at, t.label
        from public.orders o
        join public.table_sessions s on s.id = o.session_id
        join public.tables t on t.id = s.table_id
        where o.restaurant_id = r.id
        order by o.placed_at desc, o.id
        limit 10
      ) x), '[]'::jsonb),
    'notes', coalesce((
      select jsonb_agg(jsonb_build_object(
        'id', n.id, 'adminEmail', n.admin_email, 'body', n.body, 'createdAt', n.created_at) order by n.created_at desc, n.id)
      from (
        select * from public.admin_notes n where n.restaurant_id = r.id order by n.created_at desc limit 50
      ) n), '[]'::jsonb),
    'audit', public.admin_audit_entries(null, null, r.id, null, null, 1, 20)->'rows'
  )
  from public.restaurants r
  cross join day d
  where r.id = p_restaurant_id
$$;

-- Settings screen: the admins, with whether they finished authenticator setup.
create function public.admin_list_admins()
returns jsonb
language sql stable security definer set search_path = '' as $$
  select coalesce(jsonb_agg(jsonb_build_object(
    'userId', a.user_id, 'email', u.email, 'role', a.role, 'createdAt', a.created_at, 'lastLoginAt', a.last_login_at,
    'totpVerified', exists (
      select 1 from auth.mfa_factors f
      where f.user_id = a.user_id and f.factor_type = 'totp' and f.status = 'verified')
  ) order by a.role, u.email), '[]'::jsonb)
  from public.platform_admins a
  join auth.users u on u.id = a.user_id
$$;

create function public.admin_get_settings()
returns jsonb
language sql stable security definer set search_path = '' as $$
  select jsonb_build_object(
    'signupsOpen', s.signups_open,
    'bannerEnabled', s.banner_enabled,
    'bannerTextEn', s.banner_text_en,
    'defaults', jsonb_build_object(
      'maxTables', s.default_max_tables, 'maxStaff', s.default_max_staff, 'maxDishes', s.default_max_dishes,
      'storageMb', s.default_storage_mb, 'aiImportsPerMonth', s.default_ai_imports_per_month),
    'updatedAt', s.updated_at)
  from public.platform_settings s
  where s.id
$$;

revoke execute on function
  public.admin_overview(),
  public.admin_list_restaurants(text, text, text, text, text, int, int),
  public.admin_audit_entries(uuid, text, uuid, timestamptz, timestamptz, int, int),
  public.admin_restaurant_detail(uuid),
  public.admin_list_admins(),
  public.admin_get_settings()
from public, anon, authenticated;
grant execute on function
  public.admin_overview(),
  public.admin_list_restaurants(text, text, text, text, text, int, int),
  public.admin_audit_entries(uuid, text, uuid, timestamptz, timestamptz, int, int),
  public.admin_restaurant_detail(uuid),
  public.admin_list_admins(),
  public.admin_get_settings()
to service_role;
```

- [ ] **Step 4: Apply it, run the database tests and regenerate types**

Run: `npm run db:push && npm run test:db && npm run db:types && npx prettier --write src/lib/supabase/database.types.ts`
Expected: `admin_read_rpc.test.sql` 26/26; `RESULT: PASS` (baseline + 89).

- [ ] **Step 5: Write the failing unit tests**

`tests/unit/admin-schemas.test.ts`:

```ts
import { describe, it, expect } from 'vitest'
import {
  adminListSchema,
  auditPageSchema,
  overviewSchema,
  platformSettingsSchema,
  restaurantDetailSchema,
  restaurantListSchema,
} from '@/lib/admin/schemas'

const totals = { orders: 4, gmv: 120000, paidOrders: 3, helpCalls: 2 }
const OVERVIEW = {
  restaurants: { total: 12, active7d: 8, newThisWeek: 2, suspended: 1, closed: 0 },
  today: totals,
  last30Days: { orders: 90, gmv: 3500000, paidOrders: 80, helpCalls: 40 },
  aiImportsThisMonth: null,
  signups: [
    { day: '2026-11-29', count: 1 },
    { day: '2026-11-30', count: 0 },
  ],
  attention: [
    { restaurantId: 'r1', name: 'Dhaka Diner', reason: 'no_menu', limit: null, used: null, max: null },
    { restaurantId: 'r2', name: 'Big Bistro', reason: 'near_limit', limit: 'tables', used: 27, max: 30 },
  ],
}

const ROW = {
  id: 'r1',
  name: 'Dhaka Diner',
  slug: 'dhaka-diner-1a2b3c',
  status: 'active',
  plan: 'free',
  createdAt: '2026-11-20T10:00:00+00:00',
  ownerName: 'Maya',
  ownerEmail: 'maya@example.com',
  tables: 6,
  staff: 3,
  orders7d: 40,
  revenue30d: 1250050,
  lastActivityAt: '2026-11-30T09:00:00+00:00',
}

const AUDIT_ROW = {
  id: 7,
  createdAt: '2026-11-30T09:00:00+00:00',
  adminUserId: 'a1',
  adminEmail: 'olive@example.com',
  adminRole: 'owner',
  action: 'restaurant_suspended',
  restaurantId: 'r1',
  restaurantName: 'Dhaka Diner',
  targetUserId: null,
  targetLabel: null,
  reason: 'Unpaid invoices',
  before: { status: 'active' },
  after: { status: 'suspended' },
  ip: '203.0.113.9',
}

const DETAIL = {
  id: 'r1',
  name: 'Dhaka Diner',
  slug: 'dhaka-diner-1a2b3c',
  logoPath: null,
  createdAt: '2026-11-20T10:00:00+00:00',
  status: 'suspended',
  statusReason: 'Unpaid invoices',
  statusChangedAt: '2026-11-30T09:00:00+00:00',
  plan: 'pro',
  settings: { defaultWaitMinutes: 20, confirmFirstOrder: false, orderingPaused: false, orderingLocked: false, aiImportEnabled: true },
  limits: { maxTables: 30, maxStaff: 15, maxDishes: 200, storageMb: 100, aiImportsPerMonth: 5 },
  usage: { tables: 6, staff: 3, dishes: 42, storageBytes: 5242880 },
  owner: { staffId: 's1', userId: 'u1', name: 'Maya', email: 'maya@example.com', lastSignInAt: null },
  staff: [
    {
      id: 's2',
      userId: 'u2',
      name: 'Wasi Waiter',
      role: 'waiter',
      phone: '+8801712345678',
      active: false,
      isOwner: false,
      mustChangePassword: true,
      lastSignInAt: '2026-11-29T18:00:00+00:00',
      pushDevices: 1,
    },
  ],
  tables: { total: 7, active: 6 },
  menu: { categories: 4, dishes: 42, unavailable: 2, byCategory: [{ name: 'Mains', dishes: 20 }] },
  today: { orders: 5, revenue: 98000, openTabs: 2, openCalls: 1 },
  recentOrders: [
    { id: 'o1', roundNo: 1, status: 'served', total: 25000, placedAt: '2026-11-30T08:00:00+00:00', tableLabel: 'T1' },
  ],
  notes: [{ id: 'n1', adminEmail: 'olive@example.com', body: 'Owner called', createdAt: '2026-11-30T08:30:00+00:00' }],
  audit: [AUDIT_ROW],
}

describe('admin RPC schemas', () => {
  it('reads admin_overview()', () => {
    const overview = overviewSchema.parse(OVERVIEW)
    expect(overview.attention[1]).toMatchObject({ limit: 'tables', used: 27, max: 30 })
    expect(overview.aiImportsThisMonth).toBeNull()
  })

  it('refuses takings that are not whole poisha', () => {
    expect(() => overviewSchema.parse({ ...OVERVIEW, today: { ...totals, gmv: 10.5 } })).toThrow()
  })

  it('reads admin_list_restaurants()', () => {
    const list = restaurantListSchema.parse({ total: 1, page: 1, pageSize: 25, rows: [ROW] })
    expect(list.rows[0].revenue30d).toBe(1250050)
  })

  it('refuses an unknown restaurant status', () => {
    expect(() => restaurantListSchema.parse({ total: 1, page: 1, pageSize: 25, rows: [{ ...ROW, status: 'deleted' }] })).toThrow()
  })

  it('reads admin_restaurant_detail(), with or without an owner account', () => {
    expect(restaurantDetailSchema.parse(DETAIL).staff[0].phone).toBe('+8801712345678')
    expect(restaurantDetailSchema.parse({ ...DETAIL, owner: null }).owner).toBeNull()
  })

  it('reads admin_audit_entries() with empty and filled before/after', () => {
    const page = auditPageSchema.parse({
      total: 2,
      page: 1,
      pageSize: 50,
      rows: [AUDIT_ROW, { ...AUDIT_ROW, id: 8, action: 'login_failed', adminUserId: null, adminRole: null, before: null, after: { stage: 'password' } }],
    })
    expect(page.rows[1].after).toEqual({ stage: 'password' })
  })

  it('reads the admins list and the platform settings', () => {
    expect(
      adminListSchema.parse([
        { userId: 'a1', email: 'olive@example.com', role: 'owner', createdAt: '2026-11-30T00:00:00+00:00', lastLoginAt: null, totpVerified: true },
      ])[0].totpVerified,
    ).toBe(true)
    expect(
      platformSettingsSchema.parse({
        signupsOpen: false,
        bannerEnabled: true,
        bannerTextEn: 'Maintenance tonight',
        defaults: { maxTables: 30, maxStaff: 15, maxDishes: 200, storageMb: 100, aiImportsPerMonth: 5 },
        updatedAt: '2026-11-30T00:00:00+00:00',
      }).signupsOpen,
    ).toBe(false)
  })
})
```

- [ ] **Step 6: Run them to make sure they fail**

Run: `npx vitest run tests/unit/admin-schemas.test.ts`
Expected: FAIL — `Failed to resolve import "@/lib/admin/schemas"`.

- [ ] **Step 7: Implement the roles, schemas and loaders**

`src/lib/admin/permissions.ts`:

```ts
// Platform admin roles. Task 6 adds the actions each role may take; the database enforces the same split.

export const ADMIN_ROLES = ['owner', 'support'] as const
export type AdminRole = (typeof ADMIN_ROLES)[number]

export const ADMIN_ROLE_LABEL: Record<AdminRole, string> = {
  owner: 'Owner admin',
  support: 'Support admin',
}
```

`src/lib/admin/schemas.ts`:

```ts
import { z } from 'zod'
import { ORDER_STATUSES } from '@/lib/orders/schemas'
import { ADMIN_ROLES } from './permissions'

// What the admin RPCs return (20261130000140_admin_read_rpcs.sql). Timestamps are ISO strings; money is integer
// poisha, checked to be whole numbers before formatTaka() sees it.

export const RESTAURANT_STATUSES = ['active', 'suspended', 'closed'] as const
export type RestaurantStatus = (typeof RESTAURANT_STATUSES)[number]
export const PLANS = ['free', 'pro', 'custom'] as const
export type Plan = (typeof PLANS)[number]
export const LIMIT_KINDS = ['tables', 'staff', 'dishes', 'storage'] as const
export type LimitKind = (typeof LIMIT_KINDS)[number]
export const ATTENTION_REASONS = ['unanswered_calls', 'near_limit', 'no_menu', 'no_tables'] as const

const count = z.number().int().nonnegative()
const timestamp = z.string()
const status = z.enum(RESTAURANT_STATUSES)
const plan = z.enum(PLANS)

const totalsSchema = z.object({ orders: count, gmv: count, paidOrders: count, helpCalls: count })
export type Totals = z.infer<typeof totalsSchema>

const attentionSchema = z.object({
  restaurantId: z.string(),
  name: z.string(),
  reason: z.enum(ATTENTION_REASONS),
  limit: z.enum(LIMIT_KINDS).nullable(),
  used: count.nullable(),
  max: count.nullable(),
})
export type AttentionItem = z.infer<typeof attentionSchema>

export const overviewSchema = z.object({
  restaurants: z.object({ total: count, active7d: count, newThisWeek: count, suspended: count, closed: count }),
  today: totalsSchema,
  last30Days: totalsSchema,
  aiImportsThisMonth: count.nullable(),
  signups: z.array(z.object({ day: z.string(), count })),
  attention: z.array(attentionSchema),
})
export type Overview = z.infer<typeof overviewSchema>

const restaurantRowSchema = z.object({
  id: z.string(),
  name: z.string(),
  slug: z.string(),
  status,
  plan,
  createdAt: timestamp,
  ownerName: z.string().nullable(),
  ownerEmail: z.string().nullable(),
  tables: count,
  staff: count,
  orders7d: count,
  revenue30d: count,
  lastActivityAt: timestamp,
})
export type RestaurantRow = z.infer<typeof restaurantRowSchema>

export const restaurantListSchema = z.object({
  total: count,
  page: count,
  pageSize: count,
  rows: z.array(restaurantRowSchema),
})
export type RestaurantList = z.infer<typeof restaurantListSchema>

export const auditEntrySchema = z.object({
  id: count,
  createdAt: timestamp,
  adminUserId: z.string().nullable(),
  adminEmail: z.string().nullable(),
  adminRole: z.enum(ADMIN_ROLES).nullable(),
  action: z.string(),
  restaurantId: z.string().nullable(),
  restaurantName: z.string().nullable(),
  targetUserId: z.string().nullable(),
  targetLabel: z.string().nullable(),
  reason: z.string().nullable(),
  before: z.unknown(),
  after: z.unknown(),
  ip: z.string().nullable(),
})
export type AuditEntry = z.infer<typeof auditEntrySchema>

export const auditPageSchema = z.object({ total: count, page: count, pageSize: count, rows: z.array(auditEntrySchema) })
export type AuditPage = z.infer<typeof auditPageSchema>

const limitsSchema = z.object({
  maxTables: count,
  maxStaff: count,
  maxDishes: count,
  storageMb: count,
  aiImportsPerMonth: count,
})
export type Limits = z.infer<typeof limitsSchema>

const staffMemberSchema = z.object({
  id: z.string(),
  userId: z.string(),
  name: z.string(),
  role: z.enum(['manager', 'kitchen', 'waiter']),
  phone: z.string().nullable(),
  active: z.boolean(),
  isOwner: z.boolean(),
  mustChangePassword: z.boolean(),
  lastSignInAt: timestamp.nullable(),
  pushDevices: count,
})
export type StaffMember = z.infer<typeof staffMemberSchema>

export const restaurantDetailSchema = z.object({
  id: z.string(),
  name: z.string(),
  slug: z.string(),
  logoPath: z.string().nullable(),
  createdAt: timestamp,
  status,
  statusReason: z.string().nullable(),
  statusChangedAt: timestamp.nullable(),
  plan,
  settings: z.object({
    defaultWaitMinutes: count,
    confirmFirstOrder: z.boolean(),
    orderingPaused: z.boolean(),
    orderingLocked: z.boolean(),
    aiImportEnabled: z.boolean(),
  }),
  limits: limitsSchema,
  usage: z.object({ tables: count, staff: count, dishes: count, storageBytes: count }),
  owner: z
    .object({
      staffId: z.string(),
      userId: z.string(),
      name: z.string(),
      email: z.string().nullable(),
      lastSignInAt: timestamp.nullable(),
    })
    .nullable(),
  staff: z.array(staffMemberSchema),
  tables: z.object({ total: count, active: count }),
  menu: z.object({
    categories: count,
    dishes: count,
    unavailable: count,
    byCategory: z.array(z.object({ name: z.string(), dishes: count })),
  }),
  today: z.object({ orders: count, revenue: count, openTabs: count, openCalls: count }),
  recentOrders: z.array(
    z.object({
      id: z.string(),
      roundNo: count,
      status: z.enum(ORDER_STATUSES),
      total: count,
      placedAt: timestamp,
      tableLabel: z.string(),
    }),
  ),
  notes: z.array(z.object({ id: z.string(), adminEmail: z.string(), body: z.string(), createdAt: timestamp })),
  audit: z.array(auditEntrySchema),
})
export type RestaurantDetail = z.infer<typeof restaurantDetailSchema>

export const adminListSchema = z.array(
  z.object({
    userId: z.string(),
    email: z.string().nullable(),
    role: z.enum(ADMIN_ROLES),
    createdAt: timestamp,
    lastLoginAt: timestamp.nullable(),
    totpVerified: z.boolean(),
  }),
)
export type AdminEntry = z.infer<typeof adminListSchema>[number]

export const platformSettingsSchema = z.object({
  signupsOpen: z.boolean(),
  bannerEnabled: z.boolean(),
  bannerTextEn: z.string(),
  defaults: limitsSchema,
  updatedAt: timestamp,
})
export type PlatformSettings = z.infer<typeof platformSettingsSchema>
```

`src/lib/admin/load.ts`:

```ts
import 'server-only'
import { createAdminClient } from '@/lib/supabase/admin'
import {
  adminListSchema,
  overviewSchema,
  platformSettingsSchema,
  restaurantDetailSchema,
  type AdminEntry,
  type Overview,
  type PlatformSettings,
  type RestaurantDetail,
} from './schemas'

// Admin screens read with the service role, one RPC each, only after requireAdmin() has passed.
// A failed read throws: the admin error boundary shows "Something went wrong".

export async function loadOverview(): Promise<Overview> {
  const { data, error } = await createAdminClient().rpc('admin_overview')
  if (error) throw error
  return overviewSchema.parse(data)
}

export async function loadRestaurantDetail(restaurantId: string): Promise<RestaurantDetail | null> {
  const { data, error } = await createAdminClient().rpc('admin_restaurant_detail', { p_restaurant_id: restaurantId })
  if (error) throw error
  return data === null ? null : restaurantDetailSchema.parse(data)
}

export async function loadAdmins(): Promise<AdminEntry[]> {
  const { data, error } = await createAdminClient().rpc('admin_list_admins')
  if (error) throw error
  return adminListSchema.parse(data)
}

export async function loadPlatformSettings(): Promise<PlatformSettings> {
  const { data, error } = await createAdminClient().rpc('admin_get_settings')
  if (error) throw error
  return platformSettingsSchema.parse(data)
}
```

- [ ] **Step 8: Run the tests and type-check**

Run: `npm test && npx tsc --noEmit && npm run lint`
Expected: PASS (baseline + 19 unit tests); no errors.

- [ ] **Step 9: Commit**

```bash
git add supabase/migrations/20261130000140_admin_read_rpcs.sql supabase/tests/admin_read_rpc.test.sql src/lib/supabase/database.types.ts src/lib/admin/permissions.ts src/lib/admin/schemas.ts src/lib/admin/load.ts tests/unit/admin-schemas.test.ts
git commit -m "feat: add the admin read RPCs (overview, restaurant list and detail, audit log, admins, settings) with their indexes" -m "Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
```

---
### Task 5: Admin write RPCs — every account action, role-checked and audited in one transaction

Builds the write side: status changes, profile edit, plan and limits, feature switches, notes, staff deactivate/reactivate, the checks that come before Auth-API work on a staff login (password reset, releasing a number), signing a restaurant's users out, permanent deletion (in two steps around the Auth and Storage work) and platform settings. Each checks the admin's role in Postgres, so a support admin is refused even if the app's own check were skipped. The app-side error wording comes with it.

**Files:**
- Create: `supabase/migrations/20261130000150_admin_write_rpcs.sql`
- Create: `supabase/tests/admin_write_rpc.test.sql`
- Create: `src/lib/admin/errors.ts`
- Modify: `src/lib/supabase/database.types.ts` (regenerated)
- Test: `tests/unit/admin-errors.test.ts`

**Interfaces:**
- Consumes: `admin_actor`, `admin_check_reason`, `write_admin_audit`, `admin_get_settings` (Tasks 1, 4); limit triggers (Task 3); `fail()` from `src/lib/actions.ts`; `limitMessage` (Task 3).
- Produces (all `security definer`, service role only, `p_ip inet default null` last):
  - `admin_set_restaurant_status(p_admin_id uuid, p_restaurant_id uuid, p_status text, p_reason text, p_ip) → void` — owner; actions `restaurant_suspended | restaurant_reactivated | restaurant_closed | restaurant_reopened`; errors `invalid_status`, `status_unchanged`, `restaurant_not_found`; sets `status_reason` (cleared when active) and `status_changed_at`.
  - `admin_update_restaurant_profile(p_admin_id, p_restaurant_id, p_name text, p_slug text, p_owner_name text, p_reason, p_ip) → void` — owner; `invalid_name | invalid_slug | invalid_owner_name | slug_taken (23505)`; action `restaurant_profile_updated`.
  - `admin_set_restaurant_limits(p_admin_id, p_restaurant_id, p_plan text, p_max_tables int, p_max_staff int, p_max_dishes int, p_storage_mb int, p_ai_imports_per_month int, p_reason, p_ip) → void` — owner; `invalid_plan | invalid_limits`; action `restaurant_limits_updated`.
  - `admin_set_restaurant_features(p_admin_id, p_restaurant_id, p_ai_import_enabled boolean, p_ordering_locked boolean, p_reason, p_ip) → void` — owner; locking also pauses ordering, unlocking resumes it; action `restaurant_features_updated`.
  - `admin_add_note(p_admin_id, p_restaurant_id, p_body text, p_ip) → void` — any admin; `invalid_note`; action `note_added`.
  - `admin_set_staff_active(p_admin_id, p_staff_id uuid, p_active boolean, p_reason, p_ip) → void` — owner; `staff_not_found | staff_is_owner | staff_unchanged | invalid_active` (+ `limit_staff` on reactivation); actions `staff_deactivated | staff_reactivated`.
  - `admin_staff_target(p_admin_id, p_staff_id uuid, p_purpose text) → { staffId, userId, restaurantId, name, phone, role }` — `password` (any admin) or `release` (owner, staff must be deactivated); `staff_not_found | staff_is_owner | staff_has_no_phone | staff_still_active | invalid_purpose`.
  - `admin_flag_staff_password_reset(p_admin_id, p_staff_id, p_reason, p_ip) → void` — any admin; sets `must_change_password`; action `staff_password_reset`.
  - `admin_sign_out_restaurant(p_admin_id, p_restaurant_id, p_reason, p_ip) → int` (sessions removed) — owner; action `restaurant_sessions_revoked`.
  - `admin_begin_restaurant_delete(p_admin_id, p_restaurant_id, p_confirm_name text, p_reason, p_ip) → { userIds: uuid[], objects: string[] }` — owner; `restaurant_not_closed | confirm_name_mismatch`; action `restaurant_delete_started`.
  - `admin_finish_restaurant_delete(p_admin_id, p_restaurant_id, p_reason, p_ip) → void` — owner; writes `restaurant_deleted` (name snapshot) and deletes the restaurant (everything cascades).
  - `admin_update_settings(p_admin_id, p_signups_open boolean, p_banner_enabled boolean, p_banner_text_en text, p_default_max_tables int, p_default_max_staff int, p_default_max_dishes int, p_default_storage_mb int, p_default_ai_imports_per_month int, p_reason, p_ip) → void` — owner; `invalid_settings | invalid_banner | invalid_limits`; action `settings_updated`.
  - `src/lib/admin/errors.ts`: `OWNER_ONLY_MESSAGE = 'Only an owner admin can do that.'`, `adminRpcMessage(error): string | null`, `adminRpcFailure(context: string, error): string`.

- [ ] **Step 1: Write the failing pgTAP file**

`supabase/tests/admin_write_rpc.test.sql`:

```sql
begin;
create extension if not exists pgtap with schema extensions;
select plan(52);

-- Fixtures (run as postgres, which bypasses RLS)
insert into auth.users (id, email) values
  ('e6000000-0000-0000-0000-0000000000a1', 'p6write-olive@example.com'),
  ('e6000000-0000-0000-0000-0000000000a2', 'p6write-sami@example.com'),
  ('e6000000-0000-0000-0000-0000000000b1', 'p6write-mona@example.com'),
  ('e6000000-0000-0000-0000-0000000000b2', 'p6write-wasi@example.com'),
  ('e6000000-0000-0000-0000-0000000000b3', 'p6write-ivan@example.com'),
  ('e6000000-0000-0000-0000-0000000000b4', 'p6write-kona@example.com'),
  ('e6000000-0000-0000-0000-0000000000c1', 'p6write-ola@example.com');
insert into public.platform_admins (user_id, role) values
  ('e6000000-0000-0000-0000-0000000000a1', 'owner'),
  ('e6000000-0000-0000-0000-0000000000a2', 'support');
insert into public.restaurants (id, name, slug) values
  ('e6e6e6e6-0000-0000-0000-000000000001', 'P6 Write Cafe', 'p6write-cafe-test'),
  ('e6e6e6e6-0000-0000-0000-000000000002', 'P6 Write Other', 'p6write-other-test');
insert into public.staff (id, restaurant_id, user_id, name, role, phone, is_owner, active) values
  ('e6c00000-0000-0000-0000-0000000000b1', 'e6e6e6e6-0000-0000-0000-000000000001', 'e6000000-0000-0000-0000-0000000000b1', 'Write Mona', 'manager', null, true, true),
  ('e6c00000-0000-0000-0000-0000000000b2', 'e6e6e6e6-0000-0000-0000-000000000001', 'e6000000-0000-0000-0000-0000000000b2', 'Write Wasi', 'waiter', '+8801866900002', false, true),
  ('e6c00000-0000-0000-0000-0000000000b3', 'e6e6e6e6-0000-0000-0000-000000000001', 'e6000000-0000-0000-0000-0000000000b3', 'Write Ivan', 'waiter', '+8801866900003', false, false),
  ('e6c00000-0000-0000-0000-0000000000b4', 'e6e6e6e6-0000-0000-0000-000000000001', 'e6000000-0000-0000-0000-0000000000b4', 'Write Kona', 'waiter', '+8801866900004', false, true),
  ('e6c00000-0000-0000-0000-0000000000c1', 'e6e6e6e6-0000-0000-0000-000000000002', 'e6000000-0000-0000-0000-0000000000c1', 'Write Ola', 'manager', null, true, true);
insert into auth.sessions (id, user_id) values
  ('e6500000-0000-0000-0000-0000000000b1', 'e6000000-0000-0000-0000-0000000000b1'),
  ('e6500000-0000-0000-0000-0000000000b2', 'e6000000-0000-0000-0000-0000000000b2'),
  ('e6500000-0000-0000-0000-0000000000c1', 'e6000000-0000-0000-0000-0000000000c1');
update public.platform_settings set signups_open = true, banner_enabled = false, banner_text_en = '';

set local role service_role;
set local request.jwt.claims to '{"role":"service_role"}';

-- A support admin is refused every owner action, in the database itself
select throws_ok($$ select public.admin_set_restaurant_status('e6000000-0000-0000-0000-0000000000a2',
  'e6e6e6e6-0000-0000-0000-000000000001', 'suspended', 'Support trying') $$,
  '42501', 'owner_only', 'support cannot suspend');
select throws_ok($$ select public.admin_update_restaurant_profile('e6000000-0000-0000-0000-0000000000a2',
  'e6e6e6e6-0000-0000-0000-000000000001', 'New Name', 'new-name-p6', 'Mona', 'Support trying') $$,
  '42501', 'owner_only', 'support cannot edit the profile');
select throws_ok($$ select public.admin_set_restaurant_limits('e6000000-0000-0000-0000-0000000000a2',
  'e6e6e6e6-0000-0000-0000-000000000001', 'pro', 50, 20, 300, 500, 10, 'Support trying') $$,
  '42501', 'owner_only', 'support cannot change limits');
select throws_ok($$ select public.admin_set_restaurant_features('e6000000-0000-0000-0000-0000000000a2',
  'e6e6e6e6-0000-0000-0000-000000000001', false, true, 'Support trying') $$,
  '42501', 'owner_only', 'support cannot change feature switches');
select throws_ok($$ select public.admin_set_staff_active('e6000000-0000-0000-0000-0000000000a2',
  'e6c00000-0000-0000-0000-0000000000b2', false, 'Support trying') $$,
  '42501', 'owner_only', 'support cannot deactivate staff');
select throws_ok($$ select public.admin_sign_out_restaurant('e6000000-0000-0000-0000-0000000000a2',
  'e6e6e6e6-0000-0000-0000-000000000001', 'Support trying') $$,
  '42501', 'owner_only', 'support cannot sign a restaurant out');
select throws_ok($$ select public.admin_begin_restaurant_delete('e6000000-0000-0000-0000-0000000000a2',
  'e6e6e6e6-0000-0000-0000-000000000001', 'P6 Write Cafe', 'Support trying') $$,
  '42501', 'owner_only', 'support cannot delete restaurants');
select throws_ok($$ select public.admin_update_settings('e6000000-0000-0000-0000-0000000000a2',
  false, false, '', 30, 15, 200, 100, 5, 'Support trying') $$,
  '42501', 'owner_only', 'support cannot change platform settings');
select throws_ok($$ select public.admin_staff_target('e6000000-0000-0000-0000-0000000000a2',
  'e6c00000-0000-0000-0000-0000000000b3', 'release') $$,
  '42501', 'owner_only', 'support cannot release a number');

-- What support may do
select lives_ok($$ select public.admin_add_note('e6000000-0000-0000-0000-0000000000a2',
  'e6e6e6e6-0000-0000-0000-000000000001', 'Owner called about printing QR cards') $$,
  'support adds internal notes');
select lives_ok($$ select public.admin_flag_staff_password_reset('e6000000-0000-0000-0000-0000000000a2',
  'e6c00000-0000-0000-0000-0000000000b2', 'Waiter forgot password') $$,
  'support resets a staff password');
reset role;
select ok(
  (select must_change_password from public.staff where id = 'e6c00000-0000-0000-0000-0000000000b2')
    and exists (select 1 from public.admin_audit_log
                where action = 'staff_password_reset' and admin_role = 'support' and target_label = 'Write Wasi'),
  'the reset forces a new password at next login and is logged with the support role');
set local role service_role;

-- Profile
select throws_ok($$ select public.admin_update_restaurant_profile('e6000000-0000-0000-0000-0000000000a1',
  'e6e6e6e6-0000-0000-0000-000000000001', 'P6 Write Cafe', 'Bad Slug', 'Write Mona', 'Fix the address') $$,
  '22023', 'invalid_slug', 'web addresses are lowercase words joined by hyphens');
select throws_ok($$ select public.admin_update_restaurant_profile('e6000000-0000-0000-0000-0000000000a1',
  'e6e6e6e6-0000-0000-0000-000000000001', 'P6 Write Cafe', 'p6write-other-test', 'Write Mona', 'Fix the address') $$,
  '23505', 'slug_taken', 'two restaurants cannot share a web address');
select lives_ok($$ select public.admin_update_restaurant_profile('e6000000-0000-0000-0000-0000000000a1',
  'e6e6e6e6-0000-0000-0000-000000000001', 'P6 Write Cafe Two', 'p6write-two-test', 'Mona Begum', 'Owner renamed the cafe') $$,
  'an owner admin edits the profile');
reset role;
select is(
  (select r.name || '|' || r.slug || '|' || s.name from public.restaurants r
   join public.staff s on s.restaurant_id = r.id and s.is_owner
   where r.id = 'e6e6e6e6-0000-0000-0000-000000000001')
  || '|' || (select before->>'name' from public.admin_audit_log
             where action = 'restaurant_profile_updated' and restaurant_id = 'e6e6e6e6-0000-0000-0000-000000000001'),
  'P6 Write Cafe Two|p6write-two-test|Mona Begum|P6 Write Cafe', 'the profile changes and the old values are logged');
set local role service_role;

-- Plan and limits
select throws_ok($$ select public.admin_set_restaurant_limits('e6000000-0000-0000-0000-0000000000a1',
  'e6e6e6e6-0000-0000-0000-000000000001', 'pro', 0, 20, 300, 500, 10, 'Upgrade to Pro') $$,
  '22023', 'invalid_limits', 'a limit of zero tables is refused');
select lives_ok($$ select public.admin_set_restaurant_limits('e6000000-0000-0000-0000-0000000000a1',
  'e6e6e6e6-0000-0000-0000-000000000001', 'pro', 50, 20, 300, 500, 10, 'Upgrade to Pro') $$,
  'an owner admin sets the plan and limits');
reset role;
select is(
  (select plan || ':' || max_tables || ':' || max_staff || ':' || max_dishes || ':' || storage_mb || ':' || ai_imports_per_month
   from public.restaurants where id = 'e6e6e6e6-0000-0000-0000-000000000001'),
  'pro:50:20:300:500:10', 'the plan and limits are stored');
set local role service_role;

-- Feature switches
select lives_ok($$ select public.admin_set_restaurant_features('e6000000-0000-0000-0000-0000000000a1',
  'e6e6e6e6-0000-0000-0000-000000000001', false, true, 'Spam orders reported') $$,
  'an owner admin locks ordering and turns AI import off');
reset role;
select is(
  (select ordering_locked || ':' || ordering_paused || ':' || ai_import_enabled
   from public.restaurants where id = 'e6e6e6e6-0000-0000-0000-000000000001'),
  'true:true:false', 'locking ordering also pauses it');
set local role service_role;
select lives_ok($$ select public.admin_set_restaurant_features('e6000000-0000-0000-0000-0000000000a1',
  'e6e6e6e6-0000-0000-0000-000000000001', true, false, 'Resolved with the owner') $$,
  'and unlocks it again');
reset role;
select is(
  (select ordering_locked || ':' || ordering_paused || ':' || ai_import_enabled
   from public.restaurants where id = 'e6e6e6e6-0000-0000-0000-000000000001'),
  'false:false:true', 'unlocking ordering resumes it');
set local role service_role;

-- Staff
select throws_ok($$ select public.admin_set_staff_active('e6000000-0000-0000-0000-0000000000a1',
  'e6c00000-0000-0000-0000-0000000000b1', false, 'Owner unreachable') $$,
  'P0001', 'staff_is_owner', 'the owner cannot be deactivated');
select lives_ok($$ select public.admin_set_staff_active('e6000000-0000-0000-0000-0000000000a1',
  'e6c00000-0000-0000-0000-0000000000b2', false, 'Left the restaurant, owner unreachable') $$,
  'an owner admin deactivates a waiter');
select throws_ok($$ select public.admin_set_staff_active('e6000000-0000-0000-0000-0000000000a1',
  'e6c00000-0000-0000-0000-0000000000b2', false, 'Again') $$,
  'P0001', 'staff_unchanged', 'deactivating twice says so');
select throws_ok($$ select public.admin_staff_target('e6000000-0000-0000-0000-0000000000a1',
  'e6c00000-0000-0000-0000-0000000000b1', 'release') $$,
  'P0001', 'staff_is_owner', 'the owner login is never released');
select throws_ok($$ select public.admin_staff_target('e6000000-0000-0000-0000-0000000000a1',
  'e6c00000-0000-0000-0000-0000000000b4', 'release') $$,
  'P0001', 'staff_still_active', 'only a deactivated account''s number can be released');
select is(
  public.admin_staff_target('e6000000-0000-0000-0000-0000000000a1', 'e6c00000-0000-0000-0000-0000000000b3', 'release')->>'userId',
  'e6000000-0000-0000-0000-0000000000b3', 'a deactivated account gives the login to delete');

-- Sign everyone out
select is(public.admin_sign_out_restaurant('e6000000-0000-0000-0000-0000000000a1',
  'e6e6e6e6-0000-0000-0000-000000000001', 'Suspected shared password'), 2,
  'signing a restaurant out removes its users'' sessions');
reset role;
select is(
  (select string_agg(user_id::text, ',') from auth.sessions
   where id in ('e6500000-0000-0000-0000-0000000000b1', 'e6500000-0000-0000-0000-0000000000b2',
                'e6500000-0000-0000-0000-0000000000c1')),
  'e6000000-0000-0000-0000-0000000000c1', 'and only theirs');
set local role service_role;

-- Notes
select throws_ok($$ select public.admin_add_note('e6000000-0000-0000-0000-0000000000a1',
  'e6e6e6e6-0000-0000-0000-000000000001', repeat('x', 2001)) $$,
  '22023', 'invalid_note', 'notes are at most 2000 characters');

-- Status
select throws_ok($$ select public.admin_set_restaurant_status('e6000000-0000-0000-0000-0000000000a1',
  'e6e6e6e6-0000-0000-0000-000000000001', 'suspended', 'no') $$,
  '22023', 'invalid_reason', 'suspending needs a reason');
select lives_ok($$ select public.admin_set_restaurant_status('e6000000-0000-0000-0000-0000000000a1',
  'e6e6e6e6-0000-0000-0000-000000000001', 'suspended', 'Payment overdue') $$,
  'an owner admin suspends a restaurant');
reset role;
select is(
  (select r.status || '|' || r.status_reason || '|' || (r.status_changed_at is not null)::text || '|'
          || (l.before->>'status') || '>' || (l.after->>'status')
   from public.restaurants r
   join public.admin_audit_log l on l.restaurant_id = r.id and l.action = 'restaurant_suspended'
   where r.id = 'e6e6e6e6-0000-0000-0000-000000000001'),
  'suspended|Payment overdue|true|active>suspended', 'the status, the reason and the change are recorded');
set local role service_role;
select throws_ok($$ select public.admin_set_restaurant_status('e6000000-0000-0000-0000-0000000000a1',
  'e6e6e6e6-0000-0000-0000-000000000001', 'suspended', 'Again') $$,
  'P0001', 'status_unchanged', 'suspending twice says so');
select lives_ok($$ select public.admin_set_restaurant_status('e6000000-0000-0000-0000-0000000000a1',
  'e6e6e6e6-0000-0000-0000-000000000001', 'active', 'Paid today') $$,
  'and reactivates it');
reset role;
select is(
  (select status::text || ':' || coalesce(status_reason, 'none') from public.restaurants
   where id = 'e6e6e6e6-0000-0000-0000-000000000001'),
  'active:none', 'reactivating clears the reason');
set local role service_role;

-- Delete permanently: only a closed restaurant, only with its exact name
select throws_ok($$ select public.admin_begin_restaurant_delete('e6000000-0000-0000-0000-0000000000a1',
  'e6e6e6e6-0000-0000-0000-000000000001', 'P6 Write Cafe Two', 'Owner asked to delete') $$,
  'P0001', 'restaurant_not_closed', 'an open restaurant cannot be deleted');
select lives_ok($$ select public.admin_set_restaurant_status('e6000000-0000-0000-0000-0000000000a1',
  'e6e6e6e6-0000-0000-0000-000000000001', 'closed', 'Owner is closing the business') $$,
  'an owner admin closes the account');
select throws_ok($$ select public.admin_set_restaurant_status('e6000000-0000-0000-0000-0000000000a1',
  'e6e6e6e6-0000-0000-0000-000000000001', 'suspended', 'Wrong way round') $$,
  '22023', 'invalid_status', 'a closed account is reopened, not suspended');
select throws_ok($$ select public.admin_begin_restaurant_delete('e6000000-0000-0000-0000-0000000000a1',
  'e6e6e6e6-0000-0000-0000-000000000001', 'P6 Write Cafe', 'Owner asked to delete') $$,
  'P0001', 'confirm_name_mismatch', 'the typed name must match exactly');
select is(
  jsonb_array_length(public.admin_begin_restaurant_delete('e6000000-0000-0000-0000-0000000000a1',
    'e6e6e6e6-0000-0000-0000-000000000001', 'P6 Write Cafe Two', 'Owner asked to delete')->'userIds'),
  4, 'starting the delete returns every staff login to remove');
select lives_ok($$ select public.admin_finish_restaurant_delete('e6000000-0000-0000-0000-0000000000a1',
  'e6e6e6e6-0000-0000-0000-000000000001', 'Owner asked to delete') $$,
  'finishing the delete removes the restaurant');
reset role;
select is(
  (select count(*)::int from public.restaurants where id = 'e6e6e6e6-0000-0000-0000-000000000001')
  || '|' || (select restaurant_name from public.admin_audit_log
             where action = 'restaurant_deleted' and restaurant_id = 'e6e6e6e6-0000-0000-0000-000000000001'),
  '0|P6 Write Cafe Two', 'the restaurant is gone and its audit entry keeps the name');
select is(
  (select count(*)::int from public.admin_audit_log
   where restaurant_id = 'e6e6e6e6-0000-0000-0000-000000000001' and action = 'restaurant_delete_started'),
  1, 'the start of the delete is logged too');
set local role service_role;

-- Platform settings
select throws_ok($$ select public.admin_update_settings('e6000000-0000-0000-0000-0000000000a1',
  true, true, '   ', 30, 15, 200, 100, 5, 'Announce maintenance') $$,
  '22023', 'invalid_banner', 'an enabled banner needs text');
select throws_ok($$ select public.admin_update_settings('e6000000-0000-0000-0000-0000000000a1',
  true, false, '', 30, 15, 200, 100, 1001, 'Change defaults') $$,
  '22023', 'invalid_limits', 'default limits stay in range');
select lives_ok($$ select public.admin_update_settings('e6000000-0000-0000-0000-0000000000a1',
  false, true, 'Maintenance tonight at 11 pm', 25, 10, 150, 80, 3, 'Spam sign-ups this morning') $$,
  'an owner admin changes platform settings');
reset role;
select is(
  public.get_public_settings() || jsonb_build_object('maxTables', public.admin_get_settings()->'defaults'->'maxTables'),
  '{"signupsOpen": false, "banner": "Maintenance tonight at 11 pm", "maxTables": 25}'::jsonb,
  'sign-ups close, the banner shows and new defaults apply');
select is(
  (select (before->>'signupsOpen') || '>' || (after->>'signupsOpen') from public.admin_audit_log
   where action = 'settings_updated' and admin_user_id = 'e6000000-0000-0000-0000-0000000000a1'),
  'true>false', 'the settings change is logged with before and after');

select ok(
  not has_function_privilege('authenticated', 'public.admin_set_restaurant_status(uuid, uuid, text, text, inet)', 'execute')
    and not has_function_privilege('authenticated', 'public.admin_begin_restaurant_delete(uuid, uuid, text, text, inet)', 'execute')
    and not has_function_privilege('anon', 'public.admin_update_settings(uuid, boolean, boolean, text, int, int, int, int, int, text, inet)', 'execute')
    and has_function_privilege('service_role', 'public.admin_finish_restaurant_delete(uuid, uuid, text, inet)', 'execute'),
  'only the server can run admin actions');

select * from finish();
rollback;
```

- [ ] **Step 2: Run it to make sure it fails**

Run: `npm run test:db`
Expected: `admin_write_rpc.test.sql` errors with `function public.admin_set_restaurant_status(…) does not exist`; `RESULT: FAIL`.

- [ ] **Step 3: Write the migration**

`supabase/migrations/20261130000150_admin_write_rpcs.sql`:

```sql
-- Servdeck Plan 6: every change an admin makes. Each RPC takes the acting admin's user id, checks the role in
-- Postgres (admin_actor), validates, changes the data and writes admin_audit_log in the same transaction.
-- Service role only: the app calls them from server actions after adminFor(action).

-- Owner: suspend, reactivate, close or reopen. Closed → suspended is refused (reopen first).
create function public.admin_set_restaurant_status(
  p_admin_id uuid, p_restaurant_id uuid, p_status text, p_reason text, p_ip inet default null
) returns void
language plpgsql security definer set search_path = '' as $$
declare
  v_admin public.platform_admins;
  v_reason text;
  v_old public.restaurant_status;
  v_action text;
begin
  v_admin := public.admin_actor(p_admin_id, true);
  v_reason := public.admin_check_reason(p_reason);
  if p_status is null or p_status not in ('active', 'suspended', 'closed') then
    raise exception 'invalid_status' using errcode = '22023';
  end if;
  select r.status into v_old from public.restaurants r where r.id = p_restaurant_id for update;
  if not found then
    raise exception 'restaurant_not_found' using errcode = 'P0002';
  end if;
  if v_old::text = p_status then
    raise exception 'status_unchanged' using errcode = 'P0001';
  end if;
  v_action := case
    when v_old = 'active' and p_status = 'suspended' then 'restaurant_suspended'
    when v_old = 'suspended' and p_status = 'active' then 'restaurant_reactivated'
    when p_status = 'closed' then 'restaurant_closed'
    when v_old = 'closed' and p_status = 'active' then 'restaurant_reopened'
  end;
  if v_action is null then
    raise exception 'invalid_status' using errcode = '22023';
  end if;
  update public.restaurants
  set status = p_status::public.restaurant_status,
      status_reason = case when p_status = 'active' then null else v_reason end,
      status_changed_at = now()
  where id = p_restaurant_id;
  perform public.write_admin_audit(v_admin, v_action, p_restaurant_id, null, null, v_reason,
    jsonb_build_object('status', v_old), jsonb_build_object('status', p_status), p_ip);
end
$$;

-- Owner: restaurant name, web address (slug) and the owner's display name.
create function public.admin_update_restaurant_profile(
  p_admin_id uuid, p_restaurant_id uuid, p_name text, p_slug text, p_owner_name text, p_reason text,
  p_ip inet default null
) returns void
language plpgsql security definer set search_path = '' as $$
declare
  v_admin public.platform_admins;
  v_reason text;
  v_name text := btrim(coalesce(p_name, ''));
  v_slug text := lower(btrim(coalesce(p_slug, '')));
  v_owner text := btrim(coalesce(p_owner_name, ''));
  v_before jsonb;
begin
  v_admin := public.admin_actor(p_admin_id, true);
  v_reason := public.admin_check_reason(p_reason);
  if char_length(v_name) not between 1 and 120 then
    raise exception 'invalid_name' using errcode = '22023';
  end if;
  if v_slug !~ '^[a-z0-9]+(-[a-z0-9]+)*$' or char_length(v_slug) not between 3 and 60 then
    raise exception 'invalid_slug' using errcode = '22023';
  end if;
  if char_length(v_owner) not between 1 and 80 then
    raise exception 'invalid_owner_name' using errcode = '22023';
  end if;
  select jsonb_build_object('name', r.name, 'slug', r.slug, 'ownerName', o.name) into v_before
  from public.restaurants r
  left join public.staff o on o.restaurant_id = r.id and o.is_owner
  where r.id = p_restaurant_id
  for update of r;
  if v_before is null then
    raise exception 'restaurant_not_found' using errcode = 'P0002';
  end if;
  if exists (select 1 from public.restaurants x where x.slug = v_slug and x.id <> p_restaurant_id) then
    raise exception 'slug_taken' using errcode = '23505';
  end if;
  update public.restaurants set name = v_name, slug = v_slug where id = p_restaurant_id;
  update public.staff set name = v_owner where restaurant_id = p_restaurant_id and is_owner;
  perform public.write_admin_audit(v_admin, 'restaurant_profile_updated', p_restaurant_id, null, null, v_reason,
    v_before, jsonb_build_object('name', v_name, 'slug', v_slug, 'ownerName', v_owner), p_ip);
end
$$;

-- Owner: plan label and limits. Lowering a limit below what is in use keeps existing rows; new ones are refused.
create function public.admin_set_restaurant_limits(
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
  if p_plan is null or p_plan not in ('free', 'pro', 'custom') then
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

-- Owner: AI menu import on/off and Servdeck's ordering lock. Locking pauses ordering; unlocking resumes it.
create function public.admin_set_restaurant_features(
  p_admin_id uuid, p_restaurant_id uuid, p_ai_import_enabled boolean, p_ordering_locked boolean, p_reason text,
  p_ip inet default null
) returns void
language plpgsql security definer set search_path = '' as $$
declare
  v_admin public.platform_admins;
  v_reason text;
  v_before jsonb;
begin
  v_admin := public.admin_actor(p_admin_id, true);
  v_reason := public.admin_check_reason(p_reason);
  if p_ai_import_enabled is null or p_ordering_locked is null then
    raise exception 'invalid_features' using errcode = '22023';
  end if;
  select jsonb_build_object('aiImportEnabled', r.ai_import_enabled, 'orderingLocked', r.ordering_locked,
    'orderingPaused', r.ordering_paused)
  into v_before
  from public.restaurants r where r.id = p_restaurant_id for update;
  if v_before is null then
    raise exception 'restaurant_not_found' using errcode = 'P0002';
  end if;
  update public.restaurants
  set ai_import_enabled = p_ai_import_enabled,
      ordering_locked = p_ordering_locked,
      ordering_paused = case when p_ordering_locked then true when ordering_locked then false else ordering_paused end
  where id = p_restaurant_id;
  perform public.write_admin_audit(v_admin, 'restaurant_features_updated', p_restaurant_id, null, null, v_reason, v_before,
    (select jsonb_build_object('aiImportEnabled', r.ai_import_enabled, 'orderingLocked', r.ordering_locked,
       'orderingPaused', r.ordering_paused) from public.restaurants r where r.id = p_restaurant_id), p_ip);
end
$$;

-- Any admin: an internal note (support history). The note is its own explanation, so no reason is asked.
create function public.admin_add_note(p_admin_id uuid, p_restaurant_id uuid, p_body text, p_ip inet default null)
returns void
language plpgsql security definer set search_path = '' as $$
declare
  v_admin public.platform_admins;
  v_body text := btrim(coalesce(p_body, ''));
  v_id uuid;
begin
  v_admin := public.admin_actor(p_admin_id, false);
  if char_length(v_body) not between 1 and 2000 then
    raise exception 'invalid_note' using errcode = '22023';
  end if;
  if not exists (select 1 from public.restaurants r where r.id = p_restaurant_id) then
    raise exception 'restaurant_not_found' using errcode = 'P0002';
  end if;
  insert into public.admin_notes (restaurant_id, admin_user_id, admin_email, body)
  values (p_restaurant_id, v_admin.user_id,
    coalesce((select u.email from auth.users u where u.id = v_admin.user_id), ''), v_body)
  returning id into v_id;
  perform public.write_admin_audit(v_admin, 'note_added', p_restaurant_id, null, null, null, null,
    jsonb_build_object('noteId', v_id), p_ip);
end
$$;

-- Owner: deactivate or reactivate a staff member (never the owner). Reactivating counts against max_staff.
create function public.admin_set_staff_active(
  p_admin_id uuid, p_staff_id uuid, p_active boolean, p_reason text, p_ip inet default null
) returns void
language plpgsql security definer set search_path = '' as $$
declare
  v_admin public.platform_admins;
  v_reason text;
  v_staff public.staff;
begin
  v_admin := public.admin_actor(p_admin_id, true);
  v_reason := public.admin_check_reason(p_reason);
  if p_active is null then
    raise exception 'invalid_active' using errcode = '22023';
  end if;
  select * into v_staff from public.staff where id = p_staff_id for update;
  if not found then
    raise exception 'staff_not_found' using errcode = 'P0002';
  end if;
  if v_staff.is_owner then
    raise exception 'staff_is_owner' using errcode = 'P0001';
  end if;
  if v_staff.active = p_active then
    raise exception 'staff_unchanged' using errcode = 'P0001';
  end if;
  update public.staff set active = p_active where id = p_staff_id;
  perform public.write_admin_audit(v_admin, case when p_active then 'staff_reactivated' else 'staff_deactivated' end,
    v_staff.restaurant_id, v_staff.user_id, v_staff.name, v_reason,
    jsonb_build_object('active', v_staff.active), jsonb_build_object('active', p_active), p_ip);
end
$$;

-- The checks before Auth-API work on a staff login: 'password' (any admin; staff with a mobile login, not the owner)
-- or 'release' (owner admins; the account must be deactivated first). Returns what the server needs.
create function public.admin_staff_target(p_admin_id uuid, p_staff_id uuid, p_purpose text)
returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare
  v_staff public.staff;
begin
  if p_purpose is null or p_purpose not in ('password', 'release') then
    raise exception 'invalid_purpose' using errcode = '22023';
  end if;
  perform public.admin_actor(p_admin_id, p_purpose = 'release');
  select * into v_staff from public.staff where id = p_staff_id;
  if not found then
    raise exception 'staff_not_found' using errcode = 'P0002';
  end if;
  if v_staff.is_owner then
    raise exception 'staff_is_owner' using errcode = 'P0001';
  end if;
  if v_staff.phone is null then
    raise exception 'staff_has_no_phone' using errcode = 'P0001';
  end if;
  if p_purpose = 'release' and v_staff.active then
    raise exception 'staff_still_active' using errcode = 'P0001';
  end if;
  return jsonb_build_object('staffId', v_staff.id, 'userId', v_staff.user_id, 'restaurantId', v_staff.restaurant_id,
    'name', v_staff.name, 'phone', v_staff.phone, 'role', v_staff.role);
end
$$;

-- Any admin, after the Auth API set a temporary password: force a change at next login, and log it.
create function public.admin_flag_staff_password_reset(
  p_admin_id uuid, p_staff_id uuid, p_reason text, p_ip inet default null
) returns void
language plpgsql security definer set search_path = '' as $$
declare
  v_admin public.platform_admins;
  v_reason text;
  v_target jsonb;
begin
  v_admin := public.admin_actor(p_admin_id, false);
  v_reason := public.admin_check_reason(p_reason);
  v_target := public.admin_staff_target(p_admin_id, p_staff_id, 'password');
  update public.staff set must_change_password = true where id = p_staff_id;
  perform public.write_admin_audit(v_admin, 'staff_password_reset', (v_target->>'restaurantId')::uuid,
    (v_target->>'userId')::uuid, v_target->>'name', v_reason, null, null, p_ip);
end
$$;

-- Owner: sign out every user of a restaurant (owner included). Refresh tokens go with their sessions; an access
-- token already issued keeps working for RLS reads until it expires (≤ 1 hour), but getUser() refuses it.
create function public.admin_sign_out_restaurant(
  p_admin_id uuid, p_restaurant_id uuid, p_reason text, p_ip inet default null
) returns int
language plpgsql security definer set search_path = '' as $$
declare
  v_admin public.platform_admins;
  v_reason text;
  v_count int;
begin
  v_admin := public.admin_actor(p_admin_id, true);
  v_reason := public.admin_check_reason(p_reason);
  if not exists (select 1 from public.restaurants r where r.id = p_restaurant_id) then
    raise exception 'restaurant_not_found' using errcode = 'P0002';
  end if;
  delete from auth.sessions a
  using public.staff s
  where s.restaurant_id = p_restaurant_id and a.user_id = s.user_id;
  get diagnostics v_count = row_count;
  perform public.write_admin_audit(v_admin, 'restaurant_sessions_revoked', p_restaurant_id, null, null, v_reason, null,
    jsonb_build_object('sessions', v_count), p_ip);
  return v_count;
end
$$;

-- Owner, step 1 of a permanent delete: only a closed restaurant, only with its exact name. Logs the start and
-- returns the staff logins and storage files the server must remove before step 2.
create function public.admin_begin_restaurant_delete(
  p_admin_id uuid, p_restaurant_id uuid, p_confirm_name text, p_reason text, p_ip inet default null
) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_admin public.platform_admins;
  v_reason text;
  v_restaurant public.restaurants;
  v_users jsonb;
  v_objects jsonb;
begin
  v_admin := public.admin_actor(p_admin_id, true);
  v_reason := public.admin_check_reason(p_reason);
  select * into v_restaurant from public.restaurants where id = p_restaurant_id for update;
  if not found then
    raise exception 'restaurant_not_found' using errcode = 'P0002';
  end if;
  if v_restaurant.status <> 'closed' then
    raise exception 'restaurant_not_closed' using errcode = 'P0001';
  end if;
  if p_confirm_name is null or btrim(p_confirm_name) <> v_restaurant.name then
    raise exception 'confirm_name_mismatch' using errcode = 'P0001';
  end if;
  v_users := coalesce((
    select jsonb_agg(s.user_id order by s.created_at, s.id) from public.staff s where s.restaurant_id = p_restaurant_id
  ), '[]'::jsonb);
  v_objects := coalesce((
    select jsonb_agg(o.name order by o.name) from storage.objects o
    where o.bucket_id = 'menu-images' and o.name like p_restaurant_id::text || '/%'
  ), '[]'::jsonb);
  perform public.write_admin_audit(v_admin, 'restaurant_delete_started', p_restaurant_id, null, null, v_reason,
    jsonb_build_object('name', v_restaurant.name, 'slug', v_restaurant.slug,
      'staffLogins', jsonb_array_length(v_users), 'files', jsonb_array_length(v_objects)), null, p_ip);
  return jsonb_build_object('userIds', v_users, 'objects', v_objects);
end
$$;

-- Owner, step 2: log the delete (the name is read before it goes) and delete the restaurant; tables, staff rows,
-- menu, tabs, orders, help calls, push subscriptions and notes cascade. Audit entries have no foreign key and stay.
create function public.admin_finish_restaurant_delete(
  p_admin_id uuid, p_restaurant_id uuid, p_reason text, p_ip inet default null
) returns void
language plpgsql security definer set search_path = '' as $$
declare
  v_admin public.platform_admins;
  v_reason text;
  v_restaurant public.restaurants;
begin
  v_admin := public.admin_actor(p_admin_id, true);
  v_reason := public.admin_check_reason(p_reason);
  select * into v_restaurant from public.restaurants where id = p_restaurant_id for update;
  if not found then
    raise exception 'restaurant_not_found' using errcode = 'P0002';
  end if;
  if v_restaurant.status <> 'closed' then
    raise exception 'restaurant_not_closed' using errcode = 'P0001';
  end if;
  perform public.write_admin_audit(v_admin, 'restaurant_deleted', p_restaurant_id, null, null, v_reason,
    jsonb_build_object('name', v_restaurant.name, 'slug', v_restaurant.slug), null, p_ip);
  delete from public.restaurants where id = p_restaurant_id;
end
$$;

-- Owner: sign-ups switch, staff announcement banner and the default limits for new restaurants.
create function public.admin_update_settings(
  p_admin_id uuid, p_signups_open boolean, p_banner_enabled boolean, p_banner_text_en text,
  p_default_max_tables int, p_default_max_staff int, p_default_max_dishes int, p_default_storage_mb int,
  p_default_ai_imports_per_month int, p_reason text, p_ip inet default null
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
  if coalesce(p_default_max_tables, 0) not between 1 and 1000
     or coalesce(p_default_max_staff, 0) not between 1 and 500
     or coalesce(p_default_max_dishes, 0) not between 1 and 5000
     or coalesce(p_default_storage_mb, 0) not between 1 and 100000
     or coalesce(p_default_ai_imports_per_month, -1) not between 0 and 1000 then
    raise exception 'invalid_limits' using errcode = '22023';
  end if;
  v_before := public.admin_get_settings() - 'updatedAt';
  update public.platform_settings
  set signups_open = p_signups_open, banner_enabled = p_banner_enabled, banner_text_en = v_text,
      default_max_tables = p_default_max_tables, default_max_staff = p_default_max_staff,
      default_max_dishes = p_default_max_dishes, default_storage_mb = p_default_storage_mb,
      default_ai_imports_per_month = p_default_ai_imports_per_month, updated_at = now()
  where id;
  perform public.write_admin_audit(v_admin, 'settings_updated', null, null, null, v_reason, v_before,
    public.admin_get_settings() - 'updatedAt', p_ip);
end
$$;

revoke execute on function
  public.admin_set_restaurant_status(uuid, uuid, text, text, inet),
  public.admin_update_restaurant_profile(uuid, uuid, text, text, text, text, inet),
  public.admin_set_restaurant_limits(uuid, uuid, text, int, int, int, int, int, text, inet),
  public.admin_set_restaurant_features(uuid, uuid, boolean, boolean, text, inet),
  public.admin_add_note(uuid, uuid, text, inet),
  public.admin_set_staff_active(uuid, uuid, boolean, text, inet),
  public.admin_staff_target(uuid, uuid, text),
  public.admin_flag_staff_password_reset(uuid, uuid, text, inet),
  public.admin_sign_out_restaurant(uuid, uuid, text, inet),
  public.admin_begin_restaurant_delete(uuid, uuid, text, text, inet),
  public.admin_finish_restaurant_delete(uuid, uuid, text, inet),
  public.admin_update_settings(uuid, boolean, boolean, text, int, int, int, int, int, text, inet)
from public, anon, authenticated;
grant execute on function
  public.admin_set_restaurant_status(uuid, uuid, text, text, inet),
  public.admin_update_restaurant_profile(uuid, uuid, text, text, text, text, inet),
  public.admin_set_restaurant_limits(uuid, uuid, text, int, int, int, int, int, text, inet),
  public.admin_set_restaurant_features(uuid, uuid, boolean, boolean, text, inet),
  public.admin_add_note(uuid, uuid, text, inet),
  public.admin_set_staff_active(uuid, uuid, boolean, text, inet),
  public.admin_staff_target(uuid, uuid, text),
  public.admin_flag_staff_password_reset(uuid, uuid, text, inet),
  public.admin_sign_out_restaurant(uuid, uuid, text, inet),
  public.admin_begin_restaurant_delete(uuid, uuid, text, text, inet),
  public.admin_finish_restaurant_delete(uuid, uuid, text, inet),
  public.admin_update_settings(uuid, boolean, boolean, text, int, int, int, int, int, text, inet)
to service_role;
```

- [ ] **Step 4: Apply it, run the database tests and regenerate types**

Run: `npm run db:push && npm run test:db && npm run db:types && npx prettier --write src/lib/supabase/database.types.ts`
Expected: `admin_write_rpc.test.sql` 52/52; `RESULT: PASS` (baseline + 141).

- [ ] **Step 5: Write the failing unit tests**

`tests/unit/admin-errors.test.ts`:

```ts
import { describe, it, expect, vi, beforeEach } from 'vitest'
import { adminRpcFailure, adminRpcMessage, OWNER_ONLY_MESSAGE } from '@/lib/admin/errors'
import { GENERIC_ERROR } from '@/lib/actions'

beforeEach(() => {
  vi.spyOn(console, 'error').mockImplementation(() => {})
})

describe('adminRpcMessage', () => {
  it.each([
    ['owner_only', OWNER_ONLY_MESSAGE],
    ['slug_taken', 'Another restaurant already uses that web address.'],
    ['confirm_name_mismatch', "That doesn't match the restaurant's name. Type it exactly as shown."],
    ['staff_still_active', 'Deactivate this staff member before releasing their number.'],
  ])('explains %s', (message, text) => {
    expect(adminRpcMessage({ code: 'P0001', message })).toBe(text)
  })

  it('words a plan limit for the admin, not the manager', () => {
    expect(adminRpcMessage({ code: 'P0001', message: 'limit_staff', details: '15' })).toBe(
      "This restaurant's plan allows 15 active staff accounts. Raise its limit first.",
    )
  })

  it('returns null for anything else', () => {
    expect(adminRpcMessage({ code: '42P01', message: 'relation does not exist' })).toBeNull()
  })
})

describe('adminRpcFailure', () => {
  it('logs unexpected errors and shows the generic message', () => {
    expect(adminRpcFailure('admin_overview', { code: 'XX000', message: 'boom' })).toBe(GENERIC_ERROR)
    expect(console.error).toHaveBeenCalledWith('admin_overview failed', 'XX000', 'boom')
  })

  it('passes known errors through without logging them', () => {
    expect(adminRpcFailure('admin_set_restaurant_status', { message: 'status_unchanged' })).toBe(
      'The restaurant already has that status.',
    )
    expect(console.error).not.toHaveBeenCalled()
  })
})
```

- [ ] **Step 6: Run them to make sure they fail**

Run: `npx vitest run tests/unit/admin-errors.test.ts`
Expected: FAIL — `Failed to resolve import "@/lib/admin/errors"`.

- [ ] **Step 7: Implement the error wording**

`src/lib/admin/errors.ts`:

```ts
import { fail } from '@/lib/actions'

// The admin RPCs raise these messages (20261130000110…000160). Anything else is logged and shown generically.

type DbError = { code?: string; message: string; details?: string | null }

export const OWNER_ONLY_MESSAGE = 'Only an owner admin can do that.'

const ADMIN_ERRORS: Record<string, string> = {
  not_admin: 'Your admin access has been removed. Log in again or ask an owner admin.',
  owner_only: OWNER_ONLY_MESSAGE,
  invalid_reason: 'Give a reason of at least 3 characters (up to 500).',
  restaurant_not_found: 'Restaurant not found. It may have been deleted.',
  invalid_status: "That status change isn't possible. Reopen a closed account before suspending it.",
  status_unchanged: 'The restaurant already has that status.',
  invalid_name: 'Restaurant name must be 1–120 characters.',
  invalid_slug: 'Web address: 3–60 lowercase letters or numbers, with single hyphens between words.',
  slug_taken: 'Another restaurant already uses that web address.',
  invalid_owner_name: 'Owner name must be 1–80 characters.',
  invalid_plan: 'Choose Free, Pro or Custom.',
  invalid_limits:
    'Limits must be whole numbers: tables 1–1000, staff 1–500, dishes 1–5000, storage 1–100000 MB, AI imports 0–1000.',
  invalid_features: 'Choose on or off for each switch.',
  invalid_note: 'Notes must be 1–2000 characters.',
  invalid_active: 'Choose deactivate or reactivate.',
  staff_not_found: 'Staff member not found. Their login may already have been released.',
  staff_is_owner: "The restaurant owner's account can't be changed here.",
  staff_unchanged: 'That staff member already has that status.',
  staff_has_no_phone: 'This account signs in with email, not a mobile number.',
  staff_still_active: 'Deactivate this staff member before releasing their number.',
  restaurant_not_closed: 'Close the account before deleting it.',
  confirm_name_mismatch: "That doesn't match the restaurant's name. Type it exactly as shown.",
  invalid_settings: 'Choose on or off for sign-ups and the banner.',
  invalid_banner: 'Write the banner text (up to 280 characters) or turn the banner off.',
}

const LIMIT_NAMES: Record<string, string> = {
  limit_tables: 'active tables',
  limit_staff: 'active staff accounts',
  limit_dishes: 'dishes',
}

/** An admin RPC's refusal → a sentence for the admin. Null for anything unexpected (log it). */
export function adminRpcMessage(error: DbError): string | null {
  if (Object.hasOwn(ADMIN_ERRORS, error.message)) return ADMIN_ERRORS[error.message]
  if (Object.hasOwn(LIMIT_NAMES, error.message)) {
    const limit = Number(error.details)
    const allowed = Number.isInteger(limit) && limit > 0 ? String(limit) : 'no more'
    return `This restaurant's plan allows ${allowed} ${LIMIT_NAMES[error.message]}. Raise its limit first.`
  }
  return null
}

/** adminRpcMessage(), or log the error with fail() and return the generic message. */
export function adminRpcFailure(context: string, error: DbError): string {
  return adminRpcMessage(error) ?? fail(context, error)
}
```

- [ ] **Step 8: Run the tests and type-check**

Run: `npm test && npx tsc --noEmit && npm run lint`
Expected: PASS (baseline + 27 unit tests); no errors.

- [ ] **Step 9: Commit**

```bash
git add supabase/migrations/20261130000150_admin_write_rpcs.sql supabase/tests/admin_write_rpc.test.sql src/lib/supabase/database.types.ts src/lib/admin/errors.ts tests/unit/admin-errors.test.ts
git commit -m "feat: add role-checked, audited admin write RPCs for every account action and platform settings" -m "Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
```

---
### Task 6: Admin gate — roles and actions, the 12-hour session, `requireAdmin`, form rules and audit writers

The server-side core every admin page, action and route uses: who may do what, when a session is too old, the gate that turns a cookie session into an admin (or a redirect), the zod rules for every admin form, the client IP for the log, and the three audit writers. The proxy starts refreshing sessions on `/admin` and `/auth`.

**Files:**
- Modify: `src/lib/admin/permissions.ts` (whole file below)
- Create: `src/lib/admin/session.ts`, `src/lib/admin/ip.ts`, `src/lib/admin/forms.ts`
- Create: `src/lib/admin/auth.ts`, `src/lib/admin/audit.ts` (server-only)
- Modify: `src/proxy.ts` (matcher)
- Test: `tests/unit/admin-permissions.test.ts`, `tests/unit/admin-session.test.ts`, `tests/unit/admin-ip.test.ts`, `tests/unit/admin-forms.test.ts`, `tests/unit/admin-auth.test.ts`

**Interfaces:**
- Consumes: `platform_admins.role` (Task 1); `admin_record`, `admin_record_login`, `admin_record_failed_login` (Task 1); `OWNER_ONLY_MESSAGE`, `adminRpcFailure` (Task 5); `PLANS` (Task 4); `supabase.auth.getClaims()` (`@supabase/supabase-js` 2.119.2).
- Produces:
  - `permissions.ts`: `ADMIN_ROLES`, `type AdminRole`, `ADMIN_ROLE_LABEL`, `ADMIN_ACTIONS` = `change_status | delete_restaurant | edit_profile | change_owner_email | send_owner_password_reset | reset_staff_password | set_staff_active | release_number | sign_out_restaurant | set_limits | set_features | add_note | update_settings | sweep_storage`, `type AdminAction`, `SUPPORT_ACTIONS`, `can(role: AdminRole, action: AdminAction): boolean`, re-exported `OWNER_ONLY_MESSAGE`.
  - `session.ts`: `ADMIN_SESSION_MAX_SECONDS = 43200`, `sessionStartedAt(amr: unknown): number | null` (seconds), `isSessionExpired(startedAt: number | null, nowMs: number): boolean`.
  - `ip.ts`: `clientIpFrom(headers: { get(name: string): string | null }): string | null`.
  - `forms.ts`: `reasonSchema`, `totpCodeSchema`, `adminLoginSchema`, `limitsFormSchema`, `profileFormSchema`, `featuresFormSchema`, `noteFormSchema`, `ownerEmailFormSchema`, `deleteFormSchema`, `settingsFormSchema`, `checkbox(form: FormData, name: string): boolean`, `limitFields(form: FormData)`.
  - `auth.ts` (server-only): `type AdminSession = { userId; email; role: AdminRole; aal: string; startedAt: number | null }`, `getAdminSession(): Promise<AdminSession | null>` (cached per request; any assurance level), `checkAdmin(nowMs?): Promise<{ ok: true; admin } | { ok: false; redirectTo: '/admin/login' | '/admin/login/verify' | '/admin/session-expired' }>`, `requireAdmin(roles?: AdminRole[]): Promise<AdminSession>`, `adminFor(action: AdminAction): Promise<{ ok: true; admin } | { ok: false; error: string }>`, `requestIp(): Promise<string | null>`.
  - `audit.ts` (server-only): `type FailedLoginStage = 'password' | 'not_admin' | 'totp'`, `recordFailedLogin(email, stage, ip): Promise<void>`, `recordLogin(adminId, ip): Promise<void>`, `type RecordedAction`, `recordAdminAction(adminId, action, details: { restaurantId?; targetUserId?; targetLabel?; reason?; before?: Json; after?: Json }, ip): Promise<string | null>` (an error message, or null when written).

- [ ] **Step 1: Write the failing unit tests**

`tests/unit/admin-permissions.test.ts`:

```ts
import { describe, it, expect } from 'vitest'
import { ADMIN_ACTIONS, ADMIN_ROLE_LABEL, can, SUPPORT_ACTIONS } from '@/lib/admin/permissions'

describe('can', () => {
  it('lets owner admins do everything', () => {
    expect(ADMIN_ACTIONS.every((action) => can('owner', action))).toBe(true)
  })

  it('lets support admins read and help, but not change accounts or settings', () => {
    expect(ADMIN_ACTIONS.filter((action) => can('support', action))).toEqual([
      'send_owner_password_reset',
      'reset_staff_password',
      'add_note',
    ])
    expect(SUPPORT_ACTIONS).toHaveLength(3)
  })

  it('names the roles', () => {
    expect(ADMIN_ROLE_LABEL).toEqual({ owner: 'Owner admin', support: 'Support admin' })
  })
})
```

`tests/unit/admin-session.test.ts`:

```ts
import { describe, it, expect } from 'vitest'
import { ADMIN_SESSION_MAX_SECONDS, isSessionExpired, sessionStartedAt } from '@/lib/admin/session'

describe('sessionStartedAt', () => {
  it('uses the password sign-in, not the authenticator code', () => {
    expect(
      sessionStartedAt([
        { method: 'totp', timestamp: 2000 },
        { method: 'password', timestamp: 1000 },
        { method: 'mfa/totp', timestamp: 3000 },
      ]),
    ).toBe(1000)
  })

  it('takes the latest first-factor sign-in (a recovery link counts)', () => {
    expect(
      sessionStartedAt([
        { method: 'password', timestamp: 1000 },
        { method: 'otp', timestamp: 1500 },
      ]),
    ).toBe(1500)
  })

  it('is null when the claims carry no timestamps', () => {
    expect(sessionStartedAt(['password', 'totp'])).toBeNull()
    expect(sessionStartedAt(undefined)).toBeNull()
  })
})

describe('isSessionExpired', () => {
  it('ends a session 12 hours after the password sign-in', () => {
    const start = 1_800_000_000
    expect(ADMIN_SESSION_MAX_SECONDS).toBe(12 * 60 * 60)
    expect(isSessionExpired(start, (start + ADMIN_SESSION_MAX_SECONDS) * 1000)).toBe(false)
    expect(isSessionExpired(start, (start + ADMIN_SESSION_MAX_SECONDS + 1) * 1000)).toBe(true)
    expect(isSessionExpired(null, start * 1000)).toBe(true)
  })
})
```

`tests/unit/admin-ip.test.ts`:

```ts
import { describe, it, expect } from 'vitest'
import { clientIpFrom } from '@/lib/admin/ip'

describe('clientIpFrom', () => {
  it.each([
    [{ 'x-forwarded-for': '203.0.113.5, 10.0.0.1' }, '203.0.113.5'],
    [{ 'x-real-ip': '198.51.100.7' }, '198.51.100.7'],
    [{ 'x-forwarded-for': '2001:db8::1' }, '2001:db8::1'],
    [{ 'x-forwarded-for': 'not-an-ip' }, null],
    [{}, null],
  ])('%j → %s', (headers, ip) => {
    expect(clientIpFrom(new Headers(headers))).toBe(ip)
  })
})
```

`tests/unit/admin-forms.test.ts`:

```ts
import { describe, it, expect } from 'vitest'
import {
  checkbox,
  limitsFormSchema,
  ownerEmailFormSchema,
  profileFormSchema,
  reasonSchema,
  settingsFormSchema,
  totpCodeSchema,
} from '@/lib/admin/forms'

const issue = (result: { success: boolean; error?: { issues: { message: string }[] } }) => result.error?.issues[0]?.message

describe('admin form rules', () => {
  it('asks for a reason of at least 3 characters, trimmed', () => {
    expect(reasonSchema.parse('  Unpaid  ')).toBe('Unpaid')
    expect(issue(reasonSchema.safeParse(' no '))).toBe('Give a reason of at least 3 characters')
  })

  it('accepts only 6-digit authenticator codes', () => {
    expect(totpCodeSchema.parse(' 012345 ')).toBe('012345')
    expect(totpCodeSchema.safeParse('12345').success).toBe(false)
    expect(totpCodeSchema.safeParse('12a456').success).toBe(false)
  })

  it('reads limits typed into number fields and names the field that is out of range', () => {
    const base = { plan: 'pro', maxTables: '50', maxStaff: '20', maxDishes: '300', storageMb: '500', aiImportsPerMonth: '0', reason: 'Upgrade' }
    expect(limitsFormSchema.parse(base)).toMatchObject({ plan: 'pro', maxTables: 50, aiImportsPerMonth: 0 })
    expect(issue(limitsFormSchema.safeParse({ ...base, maxStaff: '501' }))).toBe('Max staff must be 1–500')
  })

  it('lowercases the web address and refuses spaces', () => {
    const base = { name: 'Dhaka Diner', ownerName: 'Maya', reason: 'Renamed' }
    expect(profileFormSchema.parse({ ...base, slug: 'Dhaka-Diner' }).slug).toBe('dhaka-diner')
    expect(profileFormSchema.safeParse({ ...base, slug: 'dhaka diner' }).success).toBe(false)
  })

  it('needs banner text when the banner is on', () => {
    const base = {
      signupsOpen: true,
      bannerEnabled: true,
      bannerTextEn: '  ',
      maxTables: '30',
      maxStaff: '15',
      maxDishes: '200',
      storageMb: '100',
      aiImportsPerMonth: '5',
      reason: 'Maintenance',
    }
    expect(issue(settingsFormSchema.safeParse(base))).toBe('Write the banner text or turn the banner off')
    expect(settingsFormSchema.safeParse({ ...base, bannerEnabled: false }).success).toBe(true)
  })

  it('refuses an owner email shaped like a staff login', () => {
    expect(ownerEmailFormSchema.safeParse({ email: '8801712345678@example.com', reason: 'Lost inbox' }).success).toBe(false)
    expect(ownerEmailFormSchema.parse({ email: 'Maya@Example.com', reason: 'Lost inbox' }).email).toBe('maya@example.com')
  })

  it('reads checkboxes', () => {
    const form = new FormData()
    form.set('signupsOpen', 'on')
    expect(checkbox(form, 'signupsOpen')).toBe(true)
    expect(checkbox(form, 'bannerEnabled')).toBe(false)
  })
})
```

`tests/unit/admin-auth.test.ts`:

```ts
import { describe, it, expect, vi, beforeEach } from 'vitest'

class Redirect extends Error {
  constructor(public url: string) {
    super(`NEXT_REDIRECT ${url}`)
  }
}

const state = vi.hoisted(() => ({
  claims: null as Record<string, unknown> | null,
  adminRow: null as { role: 'owner' | 'support' } | null,
}))

vi.mock('server-only', () => ({}))
vi.mock('next/navigation', () => ({
  redirect: (url: string) => {
    throw new Redirect(url)
  },
}))
vi.mock('next/headers', () => ({
  headers: async () => new Headers({ 'x-forwarded-for': '203.0.113.5' }),
}))
vi.mock('@/lib/supabase/server', () => ({
  createClient: async () => ({
    auth: { getClaims: async () => ({ data: state.claims ? { claims: state.claims } : null, error: null }) },
  }),
}))
vi.mock('@/lib/supabase/admin', () => ({
  createAdminClient: () => ({
    from: () => ({
      select: () => ({ eq: () => ({ maybeSingle: async () => ({ data: state.adminRow, error: null }) }) }),
    }),
  }),
}))

import { adminFor, checkAdmin, requestIp, requireAdmin } from '@/lib/admin/auth'
import { OWNER_ONLY_MESSAGE } from '@/lib/admin/permissions'

function signIn(role: 'owner' | 'support' | null, { aal = 'aal2', hoursAgo = 1 } = {}) {
  const now = Math.floor(Date.now() / 1000)
  state.claims = {
    sub: 'u1',
    email: 'olive@example.com',
    aal,
    amr: [
      { method: 'totp', timestamp: now - 60 },
      { method: 'password', timestamp: now - hoursAgo * 3600 },
    ],
  }
  state.adminRow = role ? { role } : null
}

async function redirectTarget(p: Promise<unknown>) {
  try {
    await p
  } catch (e) {
    if (e instanceof Redirect) return e.url
    throw e
  }
  return null
}

beforeEach(() => {
  state.claims = null
  state.adminRow = null
})

describe('checkAdmin', () => {
  it('sends a signed-out visitor to the admin login', async () => {
    expect(await checkAdmin()).toEqual({ ok: false, redirectTo: '/admin/login' })
  })

  it('treats a signed-in restaurant manager like a stranger', async () => {
    signIn(null)
    expect(await checkAdmin()).toEqual({ ok: false, redirectTo: '/admin/login' })
  })

  it('asks for the authenticator code until the session is aal2', async () => {
    signIn('owner', { aal: 'aal1' })
    expect(await checkAdmin()).toEqual({ ok: false, redirectTo: '/admin/login/verify' })
  })

  it('ends sessions older than 12 hours', async () => {
    signIn('owner', { hoursAgo: 13 })
    expect(await checkAdmin()).toEqual({ ok: false, redirectTo: '/admin/session-expired' })
  })

  it('lets an aal2 admin in, with their role', async () => {
    signIn('owner')
    expect(await checkAdmin()).toMatchObject({ ok: true, admin: { userId: 'u1', email: 'olive@example.com', role: 'owner' } })
  })
})

describe('requireAdmin and adminFor', () => {
  it('redirects instead of returning', async () => {
    signIn('support', { aal: 'aal1' })
    expect(await redirectTarget(requireAdmin())).toBe('/admin/login/verify')
  })

  it('sends a support admin away from an owner-only page', async () => {
    signIn('support')
    expect(await redirectTarget(requireAdmin(['owner']))).toBe('/admin')
  })

  it('refuses owner actions to support admins and allows theirs', async () => {
    signIn('support')
    expect(await adminFor('change_status')).toEqual({ ok: false, error: OWNER_ONLY_MESSAGE })
    expect(await adminFor('add_note')).toMatchObject({ ok: true, admin: { role: 'support' } })
  })

  it('reads the client IP for the audit log', async () => {
    expect(await requestIp()).toBe('203.0.113.5')
  })
})
```

- [ ] **Step 2: Run them to make sure they fail**

Run: `npx vitest run tests/unit/admin-permissions.test.ts tests/unit/admin-session.test.ts tests/unit/admin-ip.test.ts tests/unit/admin-forms.test.ts tests/unit/admin-auth.test.ts`
Expected: FAIL — `ADMIN_ACTIONS` is not exported; `@/lib/admin/session`, `ip`, `forms` and `auth` do not resolve.

- [ ] **Step 3: Write the pure modules**

Replace `src/lib/admin/permissions.ts` with:

```ts
import { OWNER_ONLY_MESSAGE } from './errors'

export { OWNER_ONLY_MESSAGE }

export const ADMIN_ROLES = ['owner', 'support'] as const
export type AdminRole = (typeof ADMIN_ROLES)[number]

export const ADMIN_ROLE_LABEL: Record<AdminRole, string> = {
  owner: 'Owner admin',
  support: 'Support admin',
}

/** Everything an admin can do to an account or the platform (each writes admin_audit_log). */
export const ADMIN_ACTIONS = [
  'change_status',
  'delete_restaurant',
  'edit_profile',
  'change_owner_email',
  'send_owner_password_reset',
  'reset_staff_password',
  'set_staff_active',
  'release_number',
  'sign_out_restaurant',
  'set_limits',
  'set_features',
  'add_note',
  'update_settings',
  'sweep_storage',
] as const
export type AdminAction = (typeof ADMIN_ACTIONS)[number]

/** What support admins may do; everything else is for owner admins. The admin RPCs enforce the same split. */
export const SUPPORT_ACTIONS: readonly AdminAction[] = ['send_owner_password_reset', 'reset_staff_password', 'add_note']

export function can(role: AdminRole, action: AdminAction): boolean {
  return role === 'owner' || SUPPORT_ACTIONS.includes(action)
}
```

`src/lib/admin/session.ts`:

```ts
// Admin sessions end 12 hours after the password sign-in, whatever the refresh token says (Supabase's own
// session time-box is a paid project setting). getClaims() carries `amr` with a timestamp per method.

export const ADMIN_SESSION_MAX_SECONDS = 12 * 60 * 60

/** When the user last proved their first factor (password, recovery link…), in seconds; MFA entries are ignored. */
export function sessionStartedAt(amr: unknown): number | null {
  if (!Array.isArray(amr)) return null
  let latest: number | null = null
  for (const entry of amr) {
    if (typeof entry !== 'object' || entry === null) continue
    const { method, timestamp } = entry as { method?: unknown; timestamp?: unknown }
    if (typeof method !== 'string' || typeof timestamp !== 'number') continue
    if (method === 'totp' || method.startsWith('mfa/')) continue
    if (latest === null || timestamp > latest) latest = timestamp
  }
  return latest
}

/** True when the session began more than 12 hours ago, or when we cannot tell when it began. */
export function isSessionExpired(startedAt: number | null, nowMs: number): boolean {
  return startedAt === null || nowMs / 1000 - startedAt > ADMIN_SESSION_MAX_SECONDS
}
```

`src/lib/admin/ip.ts`:

```ts
import { isIP } from 'node:net'

type HeaderReader = { get(name: string): string | null }

/**
 * The client's address as the host reports it (Vercel: the first x-forwarded-for entry), or null.
 * Only for the audit log and the failed-login throttle — never for an access decision.
 */
export function clientIpFrom(headers: HeaderReader): string | null {
  const forwarded = headers.get('x-forwarded-for')?.split(',')[0]?.trim()
  const candidate = forwarded || headers.get('x-real-ip')?.trim() || ''
  return isIP(candidate) ? candidate : null
}
```

`src/lib/admin/forms.ts`:

```ts
import { z } from 'zod'
import { PLANS } from './schemas'

// The fields of every admin form. Server actions parse with these; the database checks the same ranges again.

export const reasonSchema = z
  .string()
  .trim()
  .min(3, 'Give a reason of at least 3 characters')
  .max(500, 'Keep the reason under 500 characters')

export const totpCodeSchema = z
  .string()
  .trim()
  .regex(/^\d{6}$/, 'Enter the 6-digit code from your authenticator app')

export const adminLoginSchema = z.object({
  email: z.email('Enter your email'),
  password: z.string().min(1, 'Enter your password'),
})

function whole(label: string, min: number, max: number) {
  const range = `${label} must be ${min}–${max}`
  return z.coerce
    .number({ error: `${label} must be a number` })
    .int(`${label} must be a whole number`)
    .min(min, range)
    .max(max, range)
}

const limits = {
  maxTables: whole('Max tables', 1, 1000),
  maxStaff: whole('Max staff', 1, 500),
  maxDishes: whole('Max dishes', 1, 5000),
  storageMb: whole('Storage (MB)', 1, 100000),
  aiImportsPerMonth: whole('AI imports per month', 0, 1000),
}

/** The five limit fields of a form, as text (the schemas coerce them). */
export function limitFields(form: FormData) {
  const text = (name: string) => {
    const value = form.get(name)
    return typeof value === 'string' ? value : ''
  }
  return {
    maxTables: text('maxTables'),
    maxStaff: text('maxStaff'),
    maxDishes: text('maxDishes'),
    storageMb: text('storageMb'),
    aiImportsPerMonth: text('aiImportsPerMonth'),
  }
}

export const limitsFormSchema = z.object({
  plan: z.enum(PLANS, { error: 'Choose a plan' }),
  ...limits,
  reason: reasonSchema,
})

export const profileFormSchema = z.object({
  name: z.string().trim().min(1, 'Restaurant name is required').max(120, 'Restaurant name is too long'),
  slug: z
    .string()
    .trim()
    .toLowerCase()
    .min(3, 'Web address is too short')
    .max(60, 'Web address is too long')
    .regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/, 'Web address: lowercase letters or numbers, with single hyphens between words'),
  ownerName: z.string().trim().min(1, 'Owner name is required').max(80, 'Owner name is too long'),
  reason: reasonSchema,
})

export const featuresFormSchema = z.object({
  aiImportEnabled: z.boolean(),
  orderingLocked: z.boolean(),
  reason: reasonSchema,
})

export const noteFormSchema = z.object({
  body: z.string().trim().min(1, 'Write the note').max(2000, 'Notes must be 2000 characters or fewer'),
})

// Logins shaped like 8801XXXXXXXXX@… are reserved for staff accounts (reserve_staff_logins migration).
export const ownerEmailFormSchema = z.object({
  email: z
    .email('Enter a valid email')
    .transform((value) => value.toLowerCase())
    .refine((value) => !/^8801[3-9][0-9]{8}$/.test(value.split('@')[0]), {
      message: "This email is reserved for staff logins and can't be used",
    }),
  reason: reasonSchema,
})

export const deleteFormSchema = z.object({
  confirmName: z.string().trim().min(1, 'Type the restaurant name to confirm'),
  reason: reasonSchema,
})

export const settingsFormSchema = z
  .object({
    signupsOpen: z.boolean(),
    bannerEnabled: z.boolean(),
    bannerTextEn: z.string().trim().max(280, 'Keep the banner under 280 characters'),
    ...limits,
    reason: reasonSchema,
  })
  .refine((settings) => !settings.bannerEnabled || settings.bannerTextEn.length > 0, {
    message: 'Write the banner text or turn the banner off',
    path: ['bannerTextEn'],
  })

/** A checkbox in a submitted form ("on" when ticked; missing when not). */
export function checkbox(form: FormData, name: string): boolean {
  return form.get(name) === 'on'
}
```

- [ ] **Step 4: Write the gate and the audit writers**

`src/lib/admin/auth.ts`:

```ts
import 'server-only'
import { cache } from 'react'
import { headers } from 'next/headers'
import { redirect } from 'next/navigation'
import { createClient } from '@/lib/supabase/server'
import { createAdminClient } from '@/lib/supabase/admin'
import { clientIpFrom } from './ip'
import { can, OWNER_ONLY_MESSAGE, type AdminAction, type AdminRole } from './permissions'
import { isSessionExpired, sessionStartedAt } from './session'

export type AdminSession = {
  userId: string
  email: string
  role: AdminRole
  /** 'aal1' after the password, 'aal2' after the authenticator code. */
  aal: string
  /** When the password sign-in happened (seconds), from the JWT's amr claim. */
  startedAt: number | null
}

/**
 * The signed-in user if they are a platform admin, at any assurance level (the login, verify and enrol pages
 * need the aal1 case). getClaims() verifies the JWT (locally with asymmetric signing keys, otherwise through
 * the Auth server). Cached for the request.
 */
export const getAdminSession = cache(async (): Promise<AdminSession | null> => {
  const supabase = await createClient()
  const { data } = await supabase.auth.getClaims()
  const claims = data?.claims
  if (!claims?.sub) return null
  const { data: row, error } = await createAdminClient()
    .from('platform_admins')
    .select('role')
    .eq('user_id', claims.sub)
    .maybeSingle()
  if (error) throw error
  if (!row) return null
  return {
    userId: claims.sub,
    email: typeof claims.email === 'string' ? claims.email : '',
    role: row.role,
    aal: typeof claims.aal === 'string' ? claims.aal : 'aal1',
    startedAt: sessionStartedAt(claims.amr),
  }
})

export type AdminGate =
  | { ok: true; admin: AdminSession }
  | { ok: false; redirectTo: '/admin/login' | '/admin/login/verify' | '/admin/session-expired' }

/** The admin gate without redirecting (route handlers answer 404 instead). */
export async function checkAdmin(nowMs: number = Date.now()): Promise<AdminGate> {
  const session = await getAdminSession()
  if (!session) return { ok: false, redirectTo: '/admin/login' }
  if (session.aal !== 'aal2') return { ok: false, redirectTo: '/admin/login/verify' }
  if (isSessionExpired(session.startedAt, nowMs)) return { ok: false, redirectTo: '/admin/session-expired' }
  return { ok: true, admin: session }
}

/** Every admin page and action starts here. With roles, other admins go back to the overview. */
export async function requireAdmin(roles?: AdminRole[]): Promise<AdminSession> {
  const gate = await checkAdmin()
  if (!gate.ok) redirect(gate.redirectTo)
  if (roles && !roles.includes(gate.admin.role)) redirect('/admin')
  return gate.admin
}

/** For server actions: the admin, or the sentence to show when their role may not do this. */
export async function adminFor(
  action: AdminAction,
): Promise<{ ok: true; admin: AdminSession } | { ok: false; error: string }> {
  const admin = await requireAdmin()
  return can(admin.role, action) ? { ok: true, admin } : { ok: false, error: OWNER_ONLY_MESSAGE }
}

export async function requestIp(): Promise<string | null> {
  return clientIpFrom(await headers())
}
```

`src/lib/admin/audit.ts`:

```ts
import 'server-only'
import { createAdminClient } from '@/lib/supabase/admin'
import type { Json } from '@/lib/supabase/database.types'
import { adminRpcFailure } from './errors'

export type FailedLoginStage = 'password' | 'not_admin' | 'totp'

/** A failed admin login (best effort: a logging failure never changes what the visitor sees). */
export async function recordFailedLogin(email: string, stage: FailedLoginStage, ip: string | null): Promise<void> {
  const { error } = await createAdminClient().rpc('admin_record_failed_login', { p_email: email, p_stage: stage, p_ip: ip })
  if (error) console.error('admin_record_failed_login failed', error.code, error.message)
}

/** A finished admin login (authenticator code accepted): sets last_login_at and logs it. */
export async function recordLogin(adminId: string, ip: string | null): Promise<void> {
  const { error } = await createAdminClient().rpc('admin_record_login', { p_admin_id: adminId, p_ip: ip })
  if (error) console.error('admin_record_login failed', error.code, error.message)
}

/** Actions done through the Supabase Auth or Storage API, recorded after they succeeded. */
export type RecordedAction =
  | 'owner_password_reset_sent'
  | 'logout_everywhere'
  | 'owner_email_changed'
  | 'staff_login_released'
  | 'storage_swept'

export type AuditDetails = {
  restaurantId?: string
  targetUserId?: string
  targetLabel?: string
  reason?: string
  before?: Json
  after?: Json
}

/** Writes the audit entry; returns a message for the admin if it could not be written, else null. */
export async function recordAdminAction(
  adminId: string,
  action: RecordedAction,
  details: AuditDetails,
  ip: string | null,
): Promise<string | null> {
  const { error } = await createAdminClient().rpc('admin_record', {
    p_admin_id: adminId,
    p_action: action,
    p_restaurant_id: details.restaurantId,
    p_target_user_id: details.targetUserId,
    p_target_label: details.targetLabel,
    p_reason: details.reason,
    p_before: details.before,
    p_after: details.after,
    p_ip: ip,
  })
  return error ? adminRpcFailure('admin_record', error) : null
}
```

In `src/proxy.ts`, replace the matcher with:

```ts
export const config = {
  matcher: ['/app/:path*', '/login', '/signup', '/suspended', '/admin/:path*', '/auth/:path*'],
}
```

- [ ] **Step 5: Run the tests, type-check and lint**

Run: `npm test && npx tsc --noEmit && npm run lint`
Expected: PASS (baseline + 55 unit tests); no errors. (If `tsc` reports that `p_ip` cannot be `null`, the generated type for `inet` arguments is `unknown` — check `database.types.ts` after Task 5's `db:types`; it accepts `string | null`.)

- [ ] **Step 6: Commit**

```bash
git add src/lib/admin/permissions.ts src/lib/admin/session.ts src/lib/admin/ip.ts src/lib/admin/forms.ts src/lib/admin/auth.ts src/lib/admin/audit.ts src/proxy.ts tests/unit/admin-permissions.test.ts tests/unit/admin-session.test.ts tests/unit/admin-ip.test.ts tests/unit/admin-forms.test.ts tests/unit/admin-auth.test.ts
git commit -m "feat: add the admin gate (aal2, roles, 12-hour sessions), admin form rules and audit writers" -m "Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
```

---
### Task 7: Admin login with an authenticator app, the recovery page and the `admin:add` script

Admins log in at `/admin/login` with email and password, then type a 6-digit code (`/admin/login/verify`); the first time, `/admin/enroll` shows a QR code and setup key and turns two-step login on. Wrong passwords, non-admin accounts and wrong codes are logged. `/auth/recovery` lets anyone who opened a Supabase recovery link (a new admin from the script, or a restaurant owner after an admin's reset email) choose a password — asking for their authenticator code first if Supabase requires it. `npm run admin:add` creates admins from the command line. (The e2e test for this flow is in Task 8, once there is an overview to land on.)

**Files:**
- Create: `src/app/admin/(auth)/login/page.tsx`, `src/app/admin/(auth)/login/login-form.tsx`, `src/app/admin/(auth)/login/actions.ts`
- Create: `src/app/admin/(auth)/login/verify/page.tsx`, `src/app/admin/(auth)/login/verify/verify-form.tsx`
- Create: `src/app/admin/(auth)/enroll/page.tsx`, `src/app/admin/(auth)/enroll/enroll-form.tsx`, `src/app/admin/(auth)/enroll/actions.ts`
- Create: `src/app/admin/session-expired/route.ts`
- Create: `src/app/auth/recovery/page.tsx`, `src/app/auth/recovery/recovery-form.tsx`, `src/app/auth/recovery/actions.ts`
- Create: `src/lib/auth/recovery.ts`, `src/lib/auth/totp.ts`
- Create: `scripts/admin-args.mjs`, `scripts/add-admin.mjs`
- Modify: `package.json` (`"admin:add"` script)
- Test: `tests/unit/recovery.test.ts`, `tests/unit/admin-args.test.ts`, `tests/unit/admin-login.test.ts`

**Interfaces:**
- Consumes: `getAdminSession`, `requestIp` (Task 6); `recordFailedLogin`, `recordLogin` (Task 6); `adminLoginSchema`, `totpCodeSchema` (Task 6); `changePasswordSchema` (`src/lib/validation.ts`); `AuthShell`, `Field`, `FormMessage`; `fail`, `parseId` (`src/lib/actions.ts`).
- Produces:
  - `adminLogIn(_prev: FormState, form: FormData): Promise<FormState>` (form **Admin login**: **Email**, **Password**, button **Log in**; error `Wrong email or password` for a bad password and for a non-admin, who is signed out again), `verifyAdminCode(_prev, form)` (form **Authenticator code**: **6-digit code**, button **Verify**), `adminLogOut(): Promise<void>` (signs out, → `/admin/login`) — all in `src/app/admin/(auth)/login/actions.ts`.
  - `startEnrolment(_prev: EnrolState, _form): Promise<EnrolState>` with `type EnrolState = FormState & { factorId?: string; qrCode?: string; secret?: string }` (form **Set up authenticator**, button **Set up authenticator**), `finishEnrolment(_prev, form)` (form **Confirm authenticator**: read-only **Setup key**, **6-digit code**, button **Turn on two-step login**) — `src/app/admin/(auth)/enroll/actions.ts`.
  - `GET /admin/session-expired` → signs out → `/admin/login?error=expired` ("Your admin session ended after 12 hours. Log in again.").
  - `/auth/recovery?next=/app|/admin` (form **New password**: **New password**, **Confirm new password**, optional **6-digit code**, button **Save password**); `setNewPassword(next: string, prev: RecoveryState, form): Promise<RecoveryState>` with `type RecoveryState = FormState & { needsCode?: boolean }`.
  - `src/lib/auth/recovery.ts`: `parseRecoveryHash(hash: string): { access_token: string; refresh_token: string } | null`, `RECOVERY_TARGETS`, `type RecoveryTarget = '/app' | '/admin'`, `safeNext(next: unknown): RecoveryTarget`, `recoveryUrl(site: string, next: RecoveryTarget): string`.
  - `src/lib/auth/totp.ts`: `qrImageSrc(qrCode: string): string`.
  - `scripts/admin-args.mjs`: `parseAdminArgs(argv: string[])`; `npm run admin:add -- <email> <owner|support>` and `-- --remove <email>`.

- [ ] **Step 1: Write the failing unit tests**

`tests/unit/recovery.test.ts`:

```ts
import { describe, it, expect } from 'vitest'
import { parseRecoveryHash, recoveryUrl, safeNext } from '@/lib/auth/recovery'
import { qrImageSrc } from '@/lib/auth/totp'

describe('parseRecoveryHash', () => {
  it('reads the session Supabase puts in a recovery link', () => {
    expect(parseRecoveryHash('#access_token=aaa&expires_in=3600&refresh_token=rrr&token_type=bearer&type=recovery')).toEqual({
      access_token: 'aaa',
      refresh_token: 'rrr',
    })
  })

  it('ignores fragments without both tokens or of another kind', () => {
    expect(parseRecoveryHash('')).toBeNull()
    expect(parseRecoveryHash('#error=access_denied&error_description=Email+link+is+invalid')).toBeNull()
    expect(parseRecoveryHash('#access_token=a&refresh_token=r&type=signup')).toBeNull()
  })
})

describe('safeNext and recoveryUrl', () => {
  it('only ever goes to the staff app or the admin area', () => {
    expect(safeNext('/admin')).toBe('/admin')
    expect(safeNext('https://evil.example.com')).toBe('/app')
    expect(safeNext(undefined)).toBe('/app')
    expect(recoveryUrl('http://localhost:3000/', '/admin')).toBe('http://localhost:3000/auth/recovery?next=/admin')
  })
})

describe('qrImageSrc', () => {
  it('turns SVG markup into a data URL and keeps data URLs as they are', () => {
    expect(qrImageSrc('<svg a="1"></svg>')).toBe('data:image/svg+xml;utf8,%3Csvg%20a%3D%221%22%3E%3C%2Fsvg%3E')
    expect(qrImageSrc('data:image/svg+xml;utf-8,<svg/>')).toBe('data:image/svg+xml;utf-8,<svg/>')
  })
})
```

`tests/unit/admin-args.test.ts`:

```ts
import { describe, it, expect } from 'vitest'
import { parseAdminArgs } from '../../scripts/admin-args.mjs'

describe('parseAdminArgs', () => {
  it('adds an owner or support admin (email lowercased)', () => {
    expect(parseAdminArgs(['Olive@Example.com', 'owner'])).toEqual({ ok: true, mode: 'add', email: 'olive@example.com', role: 'owner' })
    expect(parseAdminArgs(['sami@example.com', 'support'])).toMatchObject({ ok: true, role: 'support' })
  })

  it('removes an admin', () => {
    expect(parseAdminArgs(['--remove', 'sami@example.com'])).toEqual({ ok: true, mode: 'remove', email: 'sami@example.com' })
  })

  it('refuses a missing or unknown role and a bad email', () => {
    expect(parseAdminArgs(['olive@example.com'])).toMatchObject({ ok: false })
    expect(parseAdminArgs(['olive@example.com', 'admin'])).toMatchObject({ ok: false })
    expect(parseAdminArgs(['not-an-email', 'owner'])).toMatchObject({ ok: false })
  })

  it('refuses a staff login email', () => {
    expect(parseAdminArgs(['8801712345678@staff.servdeck.app', 'owner'])).toEqual({
      ok: false,
      error: 'admin:add: that email is reserved for staff logins',
    })
  })
})
```

`tests/unit/admin-login.test.ts`:

```ts
import { describe, it, expect, vi, beforeEach } from 'vitest'

class Redirect extends Error {
  constructor(public url: string) {
    super(`NEXT_REDIRECT ${url}`)
  }
}

const state = vi.hoisted(() => ({
  signInError: null as { code: string; message: string } | null,
  adminRow: null as { role: string } | null,
  totpFactors: [] as { id: string }[],
  verifyError: null as { code: string; message: string } | null,
  session: null as { userId: string; email: string; role: string; aal: string; startedAt: number } | null,
  signedOut: 0,
  verified: [] as { factorId: string; code: string }[],
  failed: [] as unknown[][],
  logins: [] as unknown[][],
}))

vi.mock('server-only', () => ({}))
vi.mock('next/navigation', () => ({
  redirect: (url: string) => {
    throw new Redirect(url)
  },
}))
vi.mock('@/lib/admin/auth', () => ({
  getAdminSession: async () => state.session,
  requestIp: async () => '203.0.113.5',
}))
vi.mock('@/lib/admin/audit', () => ({
  recordFailedLogin: async (...args: unknown[]) => {
    state.failed.push(args)
  },
  recordLogin: async (...args: unknown[]) => {
    state.logins.push(args)
  },
}))
vi.mock('@/lib/supabase/server', () => ({
  createClient: async () => ({
    auth: {
      signInWithPassword: async () =>
        state.signInError ? { data: { user: null }, error: state.signInError } : { data: { user: { id: 'u1' } }, error: null },
      signOut: async () => {
        state.signedOut++
        return { error: null }
      },
      mfa: {
        listFactors: async () => ({ data: { all: state.totpFactors, totp: state.totpFactors, phone: [] }, error: null }),
        challengeAndVerify: async (params: { factorId: string; code: string }) => {
          state.verified.push(params)
          return { data: null, error: state.verifyError }
        },
      },
    },
  }),
}))
vi.mock('@/lib/supabase/admin', () => ({
  createAdminClient: () => ({
    from: () => ({
      select: () => ({ eq: () => ({ maybeSingle: async () => ({ data: state.adminRow, error: null }) }) }),
    }),
  }),
}))

import { adminLogIn, verifyAdminCode } from '@/app/admin/(auth)/login/actions'

function form(fields: Record<string, string>) {
  const data = new FormData()
  for (const [key, value] of Object.entries(fields)) data.set(key, value)
  return data
}

async function redirectTarget(p: Promise<unknown>) {
  try {
    await p
  } catch (e) {
    if (e instanceof Redirect) return e.url
    throw e
  }
  return null
}

const LOGIN = { email: 'olive@example.com', password: 'correct-horse-42' }

beforeEach(() => {
  state.signInError = null
  state.adminRow = { role: 'owner' }
  state.totpFactors = []
  state.verifyError = null
  state.session = { userId: 'u1', email: 'olive@example.com', role: 'owner', aal: 'aal1', startedAt: 0 }
  state.signedOut = 0
  state.verified = []
  state.failed = []
  state.logins = []
})

describe('adminLogIn', () => {
  it('logs a wrong password and says only that it was wrong', async () => {
    state.signInError = { code: 'invalid_credentials', message: 'Invalid login credentials' }
    expect(await adminLogIn({}, form(LOGIN))).toEqual({ error: 'Wrong email or password' })
    expect(state.failed).toEqual([['olive@example.com', 'password', '203.0.113.5']])
  })

  it('signs a non-admin straight out and answers the same way', async () => {
    state.adminRow = null
    expect(await adminLogIn({}, form(LOGIN))).toEqual({ error: 'Wrong email or password' })
    expect(state.signedOut).toBe(1)
    expect(state.failed).toEqual([['olive@example.com', 'not_admin', '203.0.113.5']])
  })

  it('asks an admin with an authenticator for the code', async () => {
    state.totpFactors = [{ id: 'f1' }]
    expect(await redirectTarget(adminLogIn({}, form(LOGIN)))).toBe('/admin/login/verify')
  })

  it('sends an admin without an authenticator to set one up', async () => {
    expect(await redirectTarget(adminLogIn({}, form(LOGIN)))).toBe('/admin/enroll')
  })
})

describe('verifyAdminCode', () => {
  it('refuses a malformed code without calling Supabase', async () => {
    expect(await verifyAdminCode({}, form({ code: '12ab' }))).toEqual({
      error: 'Enter the 6-digit code from your authenticator app',
    })
    expect(state.verified).toEqual([])
  })

  it('logs a wrong code', async () => {
    state.totpFactors = [{ id: 'f1' }]
    state.verifyError = { code: 'mfa_verification_failed', message: 'Invalid TOTP code entered' }
    expect(await verifyAdminCode({}, form({ code: '123456' }))).toEqual({
      error: "That code didn't work. Wait for the next code in your app and try again.",
    })
    expect(state.failed).toEqual([['olive@example.com', 'totp', '203.0.113.5']])
  })

  it('records the login and opens the overview', async () => {
    state.totpFactors = [{ id: 'f1' }]
    expect(await redirectTarget(verifyAdminCode({}, form({ code: '123456' })))).toBe('/admin')
    expect(state.verified).toEqual([{ factorId: 'f1', code: '123456' }])
    expect(state.logins).toEqual([['u1', '203.0.113.5']])
  })
})
```

- [ ] **Step 2: Run them to make sure they fail**

Run: `npx vitest run tests/unit/recovery.test.ts tests/unit/admin-args.test.ts tests/unit/admin-login.test.ts`
Expected: FAIL — `@/lib/auth/recovery`, `scripts/admin-args.mjs` and `@/app/admin/(auth)/login/actions` do not resolve.

- [ ] **Step 3: Write the helpers and the argument parser**

`src/lib/auth/recovery.ts`:

```ts
// Supabase recovery links (the reset email, and admin:add's generateLink) pass /auth/v1/verify and then open
// redirectTo with the session in the URL fragment: implicit flow, because no PKCE verifier exists for a link
// someone else asked for (hosted behaviour).

export type RecoveryTokens = { access_token: string; refresh_token: string }

/** The session in a recovery link's fragment (#access_token=…&refresh_token=…&type=recovery), or null. */
export function parseRecoveryHash(hash: string): RecoveryTokens | null {
  const params = new URLSearchParams(hash.startsWith('#') ? hash.slice(1) : hash)
  const access = params.get('access_token')
  const refresh = params.get('refresh_token')
  if (!access || !refresh) return null
  const type = params.get('type')
  if (type !== null && type !== 'recovery' && type !== 'magiclink') return null
  return { access_token: access, refresh_token: refresh }
}

export const RECOVERY_TARGETS = ['/app', '/admin'] as const
export type RecoveryTarget = (typeof RECOVERY_TARGETS)[number]

/** Where to go after choosing a password: never anywhere but the staff app or the admin area. */
export function safeNext(next: unknown): RecoveryTarget {
  return next === '/admin' ? '/admin' : '/app'
}

/** The redirectTo for recovery links. Must be under the project's Site URL or in its Redirect URLs. */
export function recoveryUrl(site: string, next: RecoveryTarget): string {
  return `${site.replace(/\/+$/, '')}/auth/recovery?next=${next}`
}
```

`src/lib/auth/totp.ts`:

```ts
/** Supabase returns the enrolment QR code as SVG markup (some versions: already a data: URL). */
export function qrImageSrc(qrCode: string): string {
  return qrCode.startsWith('data:') ? qrCode : `data:image/svg+xml;utf8,${encodeURIComponent(qrCode)}`
}
```

`scripts/admin-args.mjs`:

```js
// Arguments of `npm run admin:add`:
//   npm run admin:add -- <email> <owner|support>
//   npm run admin:add -- --remove <email>

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/
const USAGE = 'usage: npm run admin:add -- <email> <owner|support>   |   npm run admin:add -- --remove <email>'

/**
 * @param {string[]} argv
 * @returns {{ ok: true, mode: 'add', email: string, role: 'owner' | 'support' }
 *   | { ok: true, mode: 'remove', email: string }
 *   | { ok: false, error: string }}
 */
export function parseAdminArgs(argv) {
  if (argv[0] === '--remove') {
    const email = (argv[1] ?? '').trim().toLowerCase()
    return argv.length === 2 && EMAIL.test(email) ? { ok: true, mode: 'remove', email } : { ok: false, error: USAGE }
  }
  const email = (argv[0] ?? '').trim().toLowerCase()
  const role = argv[1]
  if (argv.length !== 2 || !EMAIL.test(email) || (role !== 'owner' && role !== 'support')) {
    return { ok: false, error: USAGE }
  }
  // Logins shaped like 8801XXXXXXXXX@… are reserved for staff accounts.
  if (/^8801[3-9][0-9]{8}@/.test(email)) return { ok: false, error: 'admin:add: that email is reserved for staff logins' }
  return { ok: true, mode: 'add', email, role }
}
```

- [ ] **Step 4: Write the login, verify and enrol actions**

`src/app/admin/(auth)/login/actions.ts`:

```ts
'use server'

import { redirect } from 'next/navigation'
import { createClient } from '@/lib/supabase/server'
import { createAdminClient } from '@/lib/supabase/admin'
import { getAdminSession, requestIp } from '@/lib/admin/auth'
import { recordFailedLogin, recordLogin } from '@/lib/admin/audit'
import { adminLoginSchema, totpCodeSchema } from '@/lib/admin/forms'
import { fail } from '@/lib/actions'
import { firstIssue, type FormState } from '@/lib/forms'

const WRONG_LOGIN = 'Wrong email or password'
const WRONG_CODE = "That code didn't work. Wait for the next code in your app and try again."

/** Step 1: email + password. Only platform admins continue; everyone else gets the same answer as a wrong password. */
export async function adminLogIn(_prev: FormState, form: FormData): Promise<FormState> {
  const parsed = adminLoginSchema.safeParse({ email: form.get('email') ?? '', password: form.get('password') ?? '' })
  if (!parsed.success) return { error: firstIssue(parsed.error) }
  const { email, password } = parsed.data
  const ip = await requestIp()
  const supabase = await createClient()
  const { data, error } = await supabase.auth.signInWithPassword({ email, password })
  if (error || !data.user) {
    await recordFailedLogin(email, 'password', ip)
    return { error: WRONG_LOGIN }
  }
  const { data: admin, error: adminError } = await createAdminClient()
    .from('platform_admins')
    .select('role')
    .eq('user_id', data.user.id)
    .maybeSingle()
  if (adminError) console.error('read platform_admins failed', adminError.code, adminError.message)
  if (adminError || !admin) {
    await supabase.auth.signOut()
    await recordFailedLogin(email, 'not_admin', ip)
    return { error: WRONG_LOGIN }
  }
  const { data: factors } = await supabase.auth.mfa.listFactors()
  redirect(factors && factors.totp.length > 0 ? '/admin/login/verify' : '/admin/enroll')
}

/** Step 2: the 6-digit code. Success upgrades the cookie session to aal2. */
export async function verifyAdminCode(_prev: FormState, form: FormData): Promise<FormState> {
  const session = await getAdminSession()
  if (!session) redirect('/admin/login')
  const code = totpCodeSchema.safeParse(form.get('code') ?? '')
  if (!code.success) return { error: firstIssue(code.error) }
  const supabase = await createClient()
  const { data: factors, error: listError } = await supabase.auth.mfa.listFactors()
  if (listError) return { error: fail('mfa.listFactors', listError) }
  const factor = factors.totp[0]
  if (!factor) redirect('/admin/enroll')
  const ip = await requestIp()
  const { error } = await supabase.auth.mfa.challengeAndVerify({ factorId: factor.id, code: code.data })
  if (error) {
    await recordFailedLogin(session.email, 'totp', ip)
    return { error: WRONG_CODE }
  }
  await recordLogin(session.userId, ip)
  redirect('/admin')
}

export async function adminLogOut(): Promise<void> {
  const supabase = await createClient()
  await supabase.auth.signOut()
  redirect('/admin/login')
}
```

`src/app/admin/(auth)/enroll/actions.ts`:

```ts
'use server'

import { redirect } from 'next/navigation'
import { createClient } from '@/lib/supabase/server'
import { getAdminSession, requestIp } from '@/lib/admin/auth'
import { recordFailedLogin, recordLogin } from '@/lib/admin/audit'
import { totpCodeSchema } from '@/lib/admin/forms'
import { fail, parseId } from '@/lib/actions'
import { firstIssue, type FormState } from '@/lib/forms'

export type EnrolState = FormState & { factorId?: string; qrCode?: string; secret?: string }

const TOTP_OFF =
  'Authenticator apps are turned off for this Supabase project. Turn on TOTP in the dashboard (Authentication → Multi-Factor) and try again.'

/** Creates an (unverified) TOTP factor and returns its QR code and setup key for this admin only. */
// useActionState passes (prev, formData); both are unused here
/* eslint-disable-next-line @typescript-eslint/no-unused-vars */
export async function startEnrolment(_prev: EnrolState, _form: FormData): Promise<EnrolState> {
  const session = await getAdminSession()
  if (!session) redirect('/admin/login')
  const supabase = await createClient()
  const { data: factors, error: listError } = await supabase.auth.mfa.listFactors()
  if (listError) return { error: fail('mfa.listFactors', listError) }
  if (factors.totp.length > 0) redirect('/admin/login/verify')
  // A setup that was started but never confirmed would clash with a new one of the same name: remove it first.
  for (const factor of factors.all) {
    if (factor.factor_type === 'totp' && factor.status === 'unverified') {
      await supabase.auth.mfa.unenroll({ factorId: factor.id })
    }
  }
  const { data, error } = await supabase.auth.mfa.enroll({
    factorType: 'totp',
    friendlyName: 'Servdeck admin',
    issuer: 'Servdeck',
  })
  if (error) return { error: error.code === 'mfa_totp_enroll_not_enabled' ? TOTP_OFF : fail('mfa.enroll', error) }
  return { factorId: data.id, qrCode: data.totp.qr_code, secret: data.totp.secret }
}

/** Confirms the factor with its first code: two-step login is on and this session is aal2. */
export async function finishEnrolment(_prev: FormState, form: FormData): Promise<FormState> {
  const session = await getAdminSession()
  if (!session) redirect('/admin/login')
  const factorId = parseId(form.get('factorId'))
  if (!factorId) return { error: 'Start the setup again.' }
  const code = totpCodeSchema.safeParse(form.get('code') ?? '')
  if (!code.success) return { error: firstIssue(code.error) }
  const supabase = await createClient()
  const ip = await requestIp()
  const { error } = await supabase.auth.mfa.challengeAndVerify({ factorId, code: code.data })
  if (error) {
    await recordFailedLogin(session.email, 'totp', ip)
    return { error: "That code didn't work. Wait for the next code in your app and try again." }
  }
  await recordLogin(session.userId, ip)
  redirect('/admin')
}
```

- [ ] **Step 5: Run the unit tests**

Run: `npx vitest run tests/unit/recovery.test.ts tests/unit/admin-args.test.ts tests/unit/admin-login.test.ts`
Expected: PASS (15 tests).

- [ ] **Step 6: Write the pages**

`src/app/admin/(auth)/login/page.tsx`:

```tsx
import type { Metadata } from 'next'
import Link from 'next/link'
import { redirect } from 'next/navigation'
import { AuthShell } from '@/components/auth-shell'
import { getAdminSession } from '@/lib/admin/auth'
import { AdminLoginForm } from './login-form'

export const metadata: Metadata = { title: 'Servdeck admin', robots: { index: false, follow: false } }

export default async function AdminLoginPage({ searchParams }: { searchParams: Promise<{ error?: string }> }) {
  const { error } = await searchParams
  const session = await getAdminSession()
  if (session?.aal === 'aal2') redirect('/admin')
  return (
    <AuthShell
      title="Servdeck admin"
      subtitle="For the Servdeck team only."
      footer={
        <>
          Restaurant staff?{' '}
          <Link href="/login" className="font-medium text-brand underline-offset-4 hover:underline">
            Log in here
          </Link>
        </>
      }
    >
      {error === 'expired' && (
        <p role="alert" className="mb-4 rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-sm text-amber-900">
          Your admin session ended after 12 hours. Log in again.
        </p>
      )}
      <AdminLoginForm />
    </AuthShell>
  )
}
```

`src/app/admin/(auth)/login/login-form.tsx`:

```tsx
'use client'

import { useActionState } from 'react'
import { adminLogIn } from './actions'
import { Field } from '@/components/field'
import { FormMessage } from '@/components/form-message'
import type { FormState } from '@/lib/forms'

export function AdminLoginForm() {
  const [state, formAction, pending] = useActionState<FormState, FormData>(adminLogIn, {})
  return (
    <form action={formAction} aria-label="Admin login" className="space-y-4">
      <Field label="Email" name="email" type="email" autoComplete="username" required />
      <Field label="Password" name="password" type="password" autoComplete="current-password" required />
      <FormMessage state={state} />
      <button disabled={pending} className="btn w-full">Log in</button>
    </form>
  )
}
```

`src/app/admin/(auth)/login/verify/page.tsx`:

```tsx
import type { Metadata } from 'next'
import { redirect } from 'next/navigation'
import { AuthShell } from '@/components/auth-shell'
import { getAdminSession } from '@/lib/admin/auth'
import { createClient } from '@/lib/supabase/server'
import { adminLogOut } from '../actions'
import { VerifyForm } from './verify-form'

export const metadata: Metadata = { title: 'Enter your code', robots: { index: false, follow: false } }

export default async function VerifyPage() {
  const session = await getAdminSession()
  if (!session) redirect('/admin/login')
  if (session.aal === 'aal2') redirect('/admin')
  const supabase = await createClient()
  const { data } = await supabase.auth.mfa.listFactors()
  if (!data || data.totp.length === 0) redirect('/admin/enroll')
  return (
    <AuthShell
      title="Enter your code"
      subtitle="Open your authenticator app and type the 6-digit code for Servdeck."
      footer={
        <form action={adminLogOut}>
          <button className="font-medium text-brand underline-offset-4 hover:underline">Use a different account</button>
        </form>
      }
    >
      <VerifyForm />
    </AuthShell>
  )
}
```

`src/app/admin/(auth)/login/verify/verify-form.tsx`:

```tsx
'use client'

import { useActionState } from 'react'
import { verifyAdminCode } from '../actions'
import { Field } from '@/components/field'
import { FormMessage } from '@/components/form-message'
import type { FormState } from '@/lib/forms'

export function VerifyForm() {
  const [state, formAction, pending] = useActionState<FormState, FormData>(verifyAdminCode, {})
  return (
    <form action={formAction} aria-label="Authenticator code" className="space-y-4">
      <Field
        label="6-digit code"
        name="code"
        inputMode="numeric"
        autoComplete="one-time-code"
        pattern="[0-9]{6}"
        maxLength={6}
        required
      />
      <FormMessage state={state} />
      <button disabled={pending} className="btn w-full">Verify</button>
    </form>
  )
}
```

`src/app/admin/(auth)/enroll/page.tsx`:

```tsx
import type { Metadata } from 'next'
import { redirect } from 'next/navigation'
import { AuthShell } from '@/components/auth-shell'
import { getAdminSession } from '@/lib/admin/auth'
import { createClient } from '@/lib/supabase/server'
import { EnrollForm } from './enroll-form'

export const metadata: Metadata = { title: 'Turn on two-step login', robots: { index: false, follow: false } }

export default async function EnrollPage() {
  const session = await getAdminSession()
  if (!session) redirect('/admin/login')
  if (session.aal === 'aal2') redirect('/admin')
  const supabase = await createClient()
  const { data } = await supabase.auth.mfa.listFactors()
  if (data && data.totp.length > 0) redirect('/admin/login/verify')
  return (
    <AuthShell
      title="Turn on two-step login"
      subtitle="Servdeck admins sign in with a password and a 6-digit code from an authenticator app, such as Google Authenticator, Microsoft Authenticator or 1Password."
    >
      <EnrollForm />
    </AuthShell>
  )
}
```

`src/app/admin/(auth)/enroll/enroll-form.tsx`:

```tsx
'use client'

import { useActionState } from 'react'
import { finishEnrolment, startEnrolment, type EnrolState } from './actions'
import { Field } from '@/components/field'
import { FormMessage } from '@/components/form-message'
import { qrImageSrc } from '@/lib/auth/totp'
import type { FormState } from '@/lib/forms'

export function EnrollForm() {
  const [setup, startAction, starting] = useActionState<EnrolState, FormData>(startEnrolment, {})
  const [result, finishAction, finishing] = useActionState<FormState, FormData>(finishEnrolment, {})

  if (!setup.factorId || !setup.qrCode || !setup.secret) {
    return (
      <form action={startAction} aria-label="Set up authenticator" className="space-y-4">
        <p className="text-sm text-neutral-600">You do this once. Have the authenticator app on your phone ready.</p>
        <FormMessage state={setup} />
        <button disabled={starting} className="btn w-full">Set up authenticator</button>
      </form>
    )
  }

  return (
    <form action={finishAction} aria-label="Confirm authenticator" className="space-y-4">
      <ol className="list-decimal space-y-1 pl-5 text-sm text-neutral-600">
        <li>In your authenticator app, add an account and scan this code.</li>
        <li>Type the 6-digit code the app shows.</li>
      </ol>
      {/* eslint-disable-next-line @next/next/no-img-element -- a data: URL from Supabase, nothing to optimise */}
      <img
        src={qrImageSrc(setup.qrCode)}
        alt="QR code for your authenticator app"
        width={176}
        height={176}
        className="mx-auto rounded-lg border border-line bg-white p-2"
      />
      <label className="block">
        <span className="mb-1.5 block text-sm font-medium text-neutral-700">Setup key</span>
        <input readOnly value={setup.secret} aria-describedby="setup-key-hint" className="input font-mono text-xs tracking-wider" />
        <span id="setup-key-hint" className="mt-1 block text-xs text-neutral-500">
          Can&apos;t scan? Type this key into the app instead.
        </span>
      </label>
      <input type="hidden" name="factorId" value={setup.factorId} />
      <Field
        label="6-digit code"
        name="code"
        inputMode="numeric"
        autoComplete="one-time-code"
        pattern="[0-9]{6}"
        maxLength={6}
        required
      />
      <FormMessage state={result} />
      <button disabled={finishing} className="btn-action w-full">Turn on two-step login</button>
    </form>
  )
}
```

`src/app/admin/session-expired/route.ts`:

```ts
import { redirect } from 'next/navigation'
import { createClient } from '@/lib/supabase/server'

/** checkAdmin() sends sessions older than 12 hours here: sign out (route handlers can set cookies) and log in again. */
export async function GET() {
  const supabase = await createClient()
  await supabase.auth.signOut()
  redirect('/admin/login?error=expired')
}
```

- [ ] **Step 7: Write the recovery page**

`src/app/auth/recovery/actions.ts`:

```ts
'use server'

import { redirect } from 'next/navigation'
import { createClient } from '@/lib/supabase/server'
import { totpCodeSchema } from '@/lib/admin/forms'
import { safeNext } from '@/lib/auth/recovery'
import { fail } from '@/lib/actions'
import { firstIssue, type FormState } from '@/lib/forms'
import { changePasswordSchema } from '@/lib/validation'

export type RecoveryState = FormState & { needsCode?: boolean }

const EXPIRED = 'This link has expired or was already used. Ask for a new password-reset email.'

/** After a recovery link signed the browser in: set the new password (with the authenticator code if needed). */
export async function setNewPassword(next: string, prev: RecoveryState, form: FormData): Promise<RecoveryState> {
  const target = safeNext(next)
  const needsCode = prev.needsCode === true
  const parsed = changePasswordSchema.safeParse({ password: form.get('password') ?? '', confirm: form.get('confirm') ?? '' })
  if (!parsed.success) return { error: firstIssue(parsed.error), needsCode }

  const supabase = await createClient()
  const {
    data: { user },
  } = await supabase.auth.getUser()
  if (!user) return { error: EXPIRED }

  const rawCode = form.get('code')
  if (typeof rawCode === 'string' && rawCode.trim() !== '') {
    const code = totpCodeSchema.safeParse(rawCode)
    if (!code.success) return { error: firstIssue(code.error), needsCode: true }
    const { data: factors } = await supabase.auth.mfa.listFactors()
    const factor = factors?.totp[0]
    if (factor) {
      const { error } = await supabase.auth.mfa.challengeAndVerify({ factorId: factor.id, code: code.data })
      if (error) return { error: "That code didn't work. Wait for the next code in your app and try again.", needsCode: true }
    }
  }

  // Hosted Supabase: an account with a verified authenticator must be at aal2 to change its password.
  const { error } = await supabase.auth.updateUser({ password: parsed.data.password })
  if (error?.code === 'insufficient_aal') {
    return { error: 'Enter the 6-digit code from your authenticator app to finish.', needsCode: true }
  }
  if (error?.code === 'same_password') return { error: 'Choose a password different from your old one', needsCode }
  if (error?.code === 'weak_password') return { error: 'Choose a longer, harder-to-guess password', needsCode }
  if (error) return { error: fail('updateUser', error), needsCode }
  redirect(target)
}
```

`src/app/auth/recovery/recovery-form.tsx`:

```tsx
'use client'

import { useActionState, useEffect, useState } from 'react'
import { createBrowserClient } from '@supabase/ssr'
import type { Database } from '@/lib/supabase/database.types'
import { Field } from '@/components/field'
import { FormMessage } from '@/components/form-message'
import { parseRecoveryHash, type RecoveryTarget } from '@/lib/auth/recovery'
import { setNewPassword, type RecoveryState } from './actions'

type Status = 'checking' | 'ready' | 'invalid'

/** A client of its own that does not read the URL itself (the shared browser client expects PKCE codes). */
function recoveryClient() {
  return createBrowserClient<Database>(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY!,
    { isSingleton: false, auth: { detectSessionInUrl: false } },
  )
}

export function RecoveryForm({ next }: { next: RecoveryTarget }) {
  const [status, setStatus] = useState<Status>('checking')
  const [state, formAction, pending] = useActionState<RecoveryState, FormData>(setNewPassword.bind(null, next), {})

  useEffect(() => {
    const tokens = parseRecoveryHash(window.location.hash)
    const supabase = recoveryClient()
    let cancelled = false
    async function start() {
      if (tokens) {
        // Store the link's session in the cookies the server reads, then take it out of the address bar.
        const { error } = await supabase.auth.setSession(tokens)
        window.history.replaceState(null, '', `${window.location.pathname}${window.location.search}`)
        if (!cancelled) setStatus(error ? 'invalid' : 'ready')
        return
      }
      const { data } = await supabase.auth.getUser()
      if (!cancelled) setStatus(data.user ? 'ready' : 'invalid')
    }
    void start()
    return () => {
      cancelled = true
    }
  }, [])

  if (status === 'checking') return <p role="status" className="text-sm text-neutral-600">Checking your link…</p>
  if (status === 'invalid') {
    return (
      <p role="alert" className="text-sm text-red-700">
        This link has expired or was already used. Ask for a new password-reset email.
      </p>
    )
  }
  return (
    <form action={formAction} aria-label="New password" className="space-y-4">
      <Field label="New password" name="password" type="password" autoComplete="new-password" required />
      <Field label="Confirm new password" name="confirm" type="password" autoComplete="new-password" required />
      {state.needsCode && (
        <Field label="6-digit code" name="code" inputMode="numeric" autoComplete="one-time-code" maxLength={6} required />
      )}
      <FormMessage state={state} />
      <button disabled={pending} className="btn w-full">Save password</button>
    </form>
  )
}
```

`src/app/auth/recovery/page.tsx`:

```tsx
import type { Metadata } from 'next'
import { AuthShell } from '@/components/auth-shell'
import { safeNext } from '@/lib/auth/recovery'
import { RecoveryForm } from './recovery-form'

export const metadata: Metadata = { title: 'Choose a new password', robots: { index: false, follow: false } }

export default async function RecoveryPage({ searchParams }: { searchParams: Promise<{ next?: string }> }) {
  const { next } = await searchParams
  return (
    <AuthShell title="Choose a new password">
      <RecoveryForm next={safeNext(next)} />
    </AuthShell>
  )
}
```

- [ ] **Step 8: Write the `admin:add` script**

`scripts/add-admin.mjs`:

```js
// Adds or removes a Servdeck platform admin. Admin accounts are never created in the app.
//   npm run admin:add -- you@example.com owner        (or support)
//   npm run admin:add -- --remove you@example.com
// Creates the Supabase Auth user if it does not exist (with a random password nobody sees), records the role in
// platform_admins and prints a one-time link to choose a password; the first admin login then sets up the
// authenticator app. Reads NEXT_PUBLIC_SUPABASE_URL, SUPABASE_SECRET_KEY and NEXT_PUBLIC_SITE_URL from the
// environment or .env.local and never prints them. The printed link signs its holder in once: don't share it.
import { randomBytes } from 'node:crypto'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { createClient } from '@supabase/supabase-js'
import { parseAdminArgs } from './admin-args.mjs'

const root = join(dirname(fileURLToPath(import.meta.url)), '..')
process.chdir(root)
try {
  process.loadEnvFile('.env.local') // never overrides variables already set in the environment
} catch {
  // no .env.local: everything must come from the environment
}

const args = parseAdminArgs(process.argv.slice(2))
if (!args.ok) {
  console.error(args.error)
  process.exit(1)
}
const url = process.env.NEXT_PUBLIC_SUPABASE_URL
const secret = process.env.SUPABASE_SECRET_KEY
const site = (process.env.NEXT_PUBLIC_SITE_URL ?? 'http://localhost:3000').replace(/\/+$/, '')
if (!url || !secret) {
  console.error('admin:add: NEXT_PUBLIC_SUPABASE_URL and SUPABASE_SECRET_KEY must be set')
  process.exit(1)
}
const supabase = createClient(url, secret, { auth: { autoRefreshToken: false, persistSession: false } })

/** The Auth user with this email, or null. The admin API cannot look users up by email, so page through them. */
async function findUser(email) {
  for (let page = 1; ; page++) {
    const { data, error } = await supabase.auth.admin.listUsers({ page, perPage: 1000 })
    if (error) throw error
    const user = data.users.find((u) => u.email?.toLowerCase() === email)
    if (user) return user
    if (data.users.length < 1000) return null
  }
}

async function main() {
  if (args.mode === 'remove') {
    const user = await findUser(args.email)
    if (!user) {
      console.log(`admin:add: ${args.email} has no account; nothing to remove`)
      return
    }
    const { error } = await supabase.from('platform_admins').delete().eq('user_id', user.id)
    if (error) throw error
    console.log(`admin:add: ${args.email} is no longer a platform admin (the login itself still exists)`)
    return
  }

  let user = await findUser(args.email)
  if (!user) {
    const { data, error } = await supabase.auth.admin.createUser({
      email: args.email,
      password: randomBytes(24).toString('base64url'),
      email_confirm: true,
    })
    if (error) throw error
    user = data.user
  }
  const { data: staffRow, error: staffError } = await supabase.from('staff').select('id').eq('user_id', user.id).maybeSingle()
  if (staffError) throw staffError
  if (staffRow) {
    console.error('admin:add: this account belongs to a restaurant; use a separate email for admin work')
    process.exit(1)
  }
  const { error: upsertError } = await supabase
    .from('platform_admins')
    .upsert({ user_id: user.id, role: args.role }, { onConflict: 'user_id' })
  if (upsertError) throw upsertError

  const { data: link, error: linkError } = await supabase.auth.admin.generateLink({
    type: 'recovery',
    email: args.email,
    options: { redirectTo: `${site}/auth/recovery?next=/admin` },
  })
  if (linkError) throw linkError
  console.log(`admin:add: ${args.email} is a platform admin (${args.role}).`)
  console.log('Open this one-time link within the hour to choose a password, then set up your authenticator app.')
  console.log("Don't share it or paste it anywhere: it signs you in.")
  console.log(link.properties.action_link)
}

main().catch((err) => {
  console.error(`admin:add: ${err?.message ?? err}`)
  process.exit(1)
})
```

In `package.json`, add to `"scripts"` (after `"cron:target"`):

```json
    "admin:add": "node scripts/add-admin.mjs"
```

- [ ] **Step 9: Run every unit test, type-check, lint and build**

Run: `npm test && npx tsc --noEmit && npm run lint && npm run build`
Expected: PASS (baseline + 70 unit tests); the build lists `/admin/login`, `/admin/login/verify`, `/admin/enroll`, `/admin/session-expired` and `/auth/recovery` as dynamic (`ƒ`).

- [ ] **Step 10: Manual check of the script and the login (dev)**

1. `npm run admin:add -- p6-manual-check@example.com support` → prints "is a platform admin (support)" and one link (no keys). Open the link in a private window: `/auth/recovery?next=/admin` → choose a password → `/admin` → redirected to `/admin/enroll`.
2. Click **Set up authenticator**, scan the QR code with an authenticator app (or type the setup key), enter the code → `/admin` (a 404 until Task 8 adds the overview — expected here).
3. `npm run admin:add -- --remove p6-manual-check@example.com` → "no longer a platform admin".

- [ ] **Step 11: Commit**

```bash
git add "src/app/admin/(auth)" src/app/admin/session-expired src/app/auth/recovery src/lib/auth/recovery.ts src/lib/auth/totp.ts scripts/admin-args.mjs scripts/add-admin.mjs package.json tests/unit/recovery.test.ts tests/unit/admin-args.test.ts tests/unit/admin-login.test.ts
git commit -m "feat: add admin login with authenticator-app two-step login, a password recovery page and the admin:add script" -m "Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
```

---
### Task 8: Admin shell and the Overview (with a server-rendered sign-ups chart)

The admin area gets its frame — Ink sidebar like the staff app with an amber **Admin** chip, the signed-in admin and role, **Log out** and **Log out everywhere** — plus loading and error states, and its first screen: restaurants KPIs, today's and the last 30 days' orders, paid revenue (GMV), average order and help calls, a 30-day sign-ups bar chart drawn as SVG on the server, and the "Needs attention" list. The login e2e spec lands here, now that a login has somewhere to go.

**Files:**
- Modify: `src/components/icons.tsx` (append `StoreIcon`, `ShieldIcon`, `DownloadIcon` in one block at the end)
- Create: `src/lib/admin/format.ts`, `src/lib/admin/chart.ts`
- Create: `src/app/admin/(panel)/layout.tsx`, `admin-nav.tsx`, `actions.ts`, `chips.tsx`, `loading.tsx`, `error.tsx`
- Create: `src/app/admin/(panel)/page.tsx`, `src/app/admin/(panel)/signups-chart.tsx`
- Create: `e2e/totp.ts`, `e2e/admin-helpers.ts`, `e2e/admin-auth.spec.ts`
- Test: `tests/unit/admin-format.test.ts`, `tests/unit/admin-chart.test.ts`, `tests/unit/totp.test.ts`

**Interfaces:**
- Consumes: `requireAdmin`, `requestIp` (Task 6); `recordAdminAction` (Task 6); `adminLogOut` (Task 7); `loadOverview`, `Overview`, `AttentionItem`, `Totals`, `RestaurantStatus`, `Plan`, `LimitKind` (Task 4); `ADMIN_ROLE_LABEL` (Task 6); `formatTaka`; `Bone`, `LoadingShell`; `ConfirmSubmit`; `signUpManager`, `logIn`, `PASSWORD`, `uniqueEmail` (e2e helpers).
- Produces:
  - `format.ts`: `formatDhaka(iso: string | null, withTime?: boolean): string` (`30 Nov 2026, 14:05` / `30 Nov 2026` / `—`), `formatDay(day: 'YYYY-MM-DD'): string` (`30 Nov`), `maskPhone(e164: string | null): string` (`01712-•••678`), `formatBytes(bytes: number): string`, `averageOrder(gmv: number, paidOrders: number): number`, `attentionText(item: AttentionItem): string`, `ATTENTION_CHIP`, `STATUS_LABEL`, `STATUS_CHIP_CLASS`, `PLAN_LABEL`, `LIMIT_LABEL`, `AUDIT_ACTION_LABEL`, `auditActionLabel(action: string): string`, `describeChange(before: unknown, after: unknown): string`.
  - `chart.ts`: `type Bar = { x; y; width; height; day; count }`, `signupBars(days, width, height, gap?): { bars: Bar[]; max: number }`.
  - `chips.tsx`: `AdminBadge`, `StatusChip({ status })` (with `data-testid="restaurant-status"` when `testId` is set), `PlanChip({ plan })`.
  - Admin layout (requires an admin; nav **Admin** with links **Overview**, **Restaurants**, **Audit log**, **Settings**; header shows `<email> · Owner admin|Support admin`, buttons **Log out everywhere** (confirmation) and **Log out**); `logOutEverywhere(): Promise<void>` (global sign-out, audit `logout_everywhere`).
  - `/admin` — h1 **Overview**; groups **Restaurants**, **Active (ordered in 7 days)**, **New this week**, **Suspended**, **AI menu imports this month**; regions **Today**, **Last 30 days**, **Sign-ups, last 30 days** (an `img` with the total in its name), **Needs attention**.
  - `e2e/totp.ts`: `base32Decode(input)`, `totp(secret, timeMs?, digits?)`. `e2e/admin-helpers.ts`: `type SeededAdmin`, `seedPlatformAdmin(role)`, `removePlatformAdmin(admin)`, `restorePlatformSettings(owner)`, `freshCode(secret)`, `submitAdminLogin(page, admin)`, `logInAndEnrol(page, admin): Promise<string>`, `logInWithCode(page, admin)`, `openRestaurant(page, name)`.

- [ ] **Step 1: Write the failing unit tests**

`tests/unit/admin-format.test.ts`:

```ts
import { describe, it, expect } from 'vitest'
import {
  attentionText,
  auditActionLabel,
  averageOrder,
  describeChange,
  formatBytes,
  formatDay,
  formatDhaka,
  maskPhone,
} from '@/lib/admin/format'

describe('admin formatting', () => {
  it('shows times in Dhaka', () => {
    expect(formatDhaka('2026-11-30T08:05:00Z')).toBe('30 Nov 2026, 14:05')
    expect(formatDhaka('2026-11-30T20:00:00Z', false)).toBe('1 Dec 2026')
    expect(formatDhaka(null)).toBe('—')
    expect(formatDay('2026-11-03')).toBe('3 Nov')
  })

  it('masks staff mobile numbers', () => {
    expect(maskPhone('+8801712345678')).toBe('01712-•••678')
    expect(maskPhone(null)).toBe('—')
  })

  it('shows storage in KB or MB', () => {
    expect(formatBytes(0)).toBe('0 KB')
    expect(formatBytes(1536)).toBe('2 KB')
    expect(formatBytes(5 * 1048576 + 104858)).toBe('5.1 MB')
  })

  it('averages paid orders in whole poisha', () => {
    expect(averageOrder(100000, 3)).toBe(33333)
    expect(averageOrder(0, 0)).toBe(0)
  })

  it.each([
    [{ reason: 'unanswered_calls', limit: null, used: 2, max: null }, '2 escalated help calls waiting'],
    [{ reason: 'near_limit', limit: 'tables', used: 27, max: 30 }, 'Tables: 27 of 30'],
    [{ reason: 'near_limit', limit: 'storage', used: 90 * 1048576, max: 100 * 1048576 }, 'Photo storage: 90.0 MB of 100.0 MB'],
    [{ reason: 'no_menu', limit: null, used: null, max: null }, 'No dishes yet, a day after sign-up'],
  ] as const)('explains %j', (item, text) => {
    expect(attentionText({ restaurantId: 'r1', name: 'Cafe', ...item })).toBe(text)
  })

  it('names audit actions, and falls back to the raw action', () => {
    expect(auditActionLabel('restaurant_suspended')).toBe('Suspended restaurant')
    expect(auditActionLabel('something_new')).toBe('something new')
  })

  it('describes what changed', () => {
    expect(describeChange({ status: 'active', plan: 'free' }, { status: 'suspended', plan: 'free' })).toBe(
      'status: active → suspended',
    )
    expect(describeChange(null, { stage: 'password' })).toBe('stage: password')
    expect(describeChange({ maxTables: 30 }, { maxTables: 50 })).toBe('maxTables: 30 → 50')
  })
})
```

`tests/unit/admin-chart.test.ts`:

```ts
import { describe, it, expect } from 'vitest'
import { signupBars } from '@/lib/admin/chart'

describe('signupBars', () => {
  it('scales bars to the busiest day and spaces them evenly', () => {
    const { bars, max } = signupBars(
      [
        { day: '2026-11-28', count: 0 },
        { day: '2026-11-29', count: 2 },
        { day: '2026-11-30', count: 4 },
      ],
      300,
      100,
    )
    expect(max).toBe(4)
    expect(bars.map((b) => [b.x, b.width, b.height, b.y])).toEqual([
      [0, 98, 0, 100],
      [100, 98, 50, 50],
      [200, 98, 100, 0],
    ])
  })

  it('draws nothing tall for a month without sign-ups', () => {
    const { bars, max } = signupBars([{ day: '2026-11-30', count: 0 }], 30, 100)
    expect(max).toBe(1)
    expect(bars[0].height).toBe(0)
  })

  it('keeps a small day visible', () => {
    const { bars } = signupBars(
      [
        { day: '2026-11-29', count: 1 },
        { day: '2026-11-30', count: 200 },
      ],
      60,
      100,
    )
    expect(bars[0].height).toBe(2)
  })
})
```

`tests/unit/totp.test.ts`:

```ts
import { describe, it, expect } from 'vitest'
import { base32Decode, totp } from '../../e2e/totp'

// RFC 6238 appendix B (SHA-1 secret "12345678901234567890"), last 6 of the 8-digit values.
const SECRET = 'GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ'

describe('totp (e2e helper)', () => {
  it('matches the RFC 6238 test vectors', () => {
    expect(totp(SECRET, 59_000)).toBe('287082')
    expect(totp(SECRET, 1_111_111_109_000)).toBe('081804')
  })

  it('reads setup keys with spaces and lowercase letters', () => {
    expect(base32Decode('gezd gnbv').toString('hex')).toBe(base32Decode('GEZDGNBV').toString('hex'))
    expect(base32Decode('GEZDGNBV').toString()).toBe('12345')
  })
})
```

- [ ] **Step 2: Run them to make sure they fail**

Run: `npx vitest run tests/unit/admin-format.test.ts tests/unit/admin-chart.test.ts tests/unit/totp.test.ts`
Expected: FAIL — the three modules do not resolve.

- [ ] **Step 3: Implement the formatting, chart and TOTP helpers**

`src/lib/admin/format.ts`:

```ts
import type { AttentionItem, LimitKind, Plan, RestaurantStatus } from './schemas'

// How admin screens show things. Pure functions; safe in server and client components.

const DHAKA_TIME = new Intl.DateTimeFormat('en-GB', {
  timeZone: 'Asia/Dhaka',
  day: 'numeric',
  month: 'short',
  year: 'numeric',
  hour: '2-digit',
  minute: '2-digit',
  hourCycle: 'h23',
})
const DHAKA_DATE = new Intl.DateTimeFormat('en-GB', { timeZone: 'Asia/Dhaka', day: 'numeric', month: 'short', year: 'numeric' })
const DAY = new Intl.DateTimeFormat('en-GB', { timeZone: 'UTC', day: 'numeric', month: 'short' })

/** "30 Nov 2026, 14:05" (or "30 Nov 2026") in Dhaka time; "—" when there is no time. */
export function formatDhaka(iso: string | null, withTime = true): string {
  if (!iso) return '—'
  const date = new Date(iso)
  if (Number.isNaN(date.getTime())) return '—'
  return (withTime ? DHAKA_TIME : DHAKA_DATE).format(date)
}

/** A calendar day from the overview ("2026-11-03") → "3 Nov". */
export function formatDay(day: string): string {
  return DAY.format(new Date(`${day}T00:00:00Z`))
}

/** +8801712345678 → "01712-•••678": enough to recognise a number on a call, not to copy it. */
export function maskPhone(e164: string | null): string {
  if (!e164) return '—'
  const local = e164.replace(/^\+88/, '')
  return `${local.slice(0, 5)}-•••${local.slice(-3)}`
}

export function formatBytes(bytes: number): string {
  if (bytes < 1048576) return `${Math.ceil(bytes / 1024)} KB`
  return `${(bytes / 1048576).toFixed(1)} MB`
}

/** Average paid order in whole poisha (0 when nothing was paid). */
export function averageOrder(gmv: number, paidOrders: number): number {
  return paidOrders > 0 ? Math.round(gmv / paidOrders) : 0
}

export const LIMIT_LABEL: Record<LimitKind, string> = {
  tables: 'Tables',
  staff: 'Staff',
  dishes: 'Dishes',
  storage: 'Photo storage',
}

export const ATTENTION_CHIP: Record<AttentionItem['reason'], string> = {
  unanswered_calls: 'Calls waiting',
  near_limit: 'Near limit',
  no_menu: 'No menu',
  no_tables: 'No tables',
}

export function attentionText(item: AttentionItem): string {
  switch (item.reason) {
    case 'unanswered_calls': {
      const n = item.used ?? 0
      return `${n} escalated help call${n === 1 ? '' : 's'} waiting`
    }
    case 'near_limit': {
      const kind = item.limit ?? 'tables'
      const used = item.used ?? 0
      const max = item.max ?? 0
      return kind === 'storage'
        ? `${LIMIT_LABEL.storage}: ${formatBytes(used)} of ${formatBytes(max)}`
        : `${LIMIT_LABEL[kind]}: ${used} of ${max}`
    }
    case 'no_menu':
      return 'No dishes yet, a day after sign-up'
    case 'no_tables':
      return 'No tables yet, a day after sign-up'
  }
}

export const STATUS_LABEL: Record<RestaurantStatus, string> = { active: 'Active', suspended: 'Suspended', closed: 'Closed' }
export const STATUS_CHIP_CLASS: Record<RestaurantStatus, string> = {
  active: 'bg-brand-tint text-brand-strong',
  suspended: 'bg-amber-50 text-amber-800',
  closed: 'bg-red-50 text-red-700',
}
export const PLAN_LABEL: Record<Plan, string> = { free: 'Free', pro: 'Pro', custom: 'Custom' }

export const AUDIT_ACTION_LABEL: Record<string, string> = {
  login: 'Logged in',
  login_failed: 'Failed login',
  logout_everywhere: 'Logged out everywhere',
  restaurant_suspended: 'Suspended restaurant',
  restaurant_reactivated: 'Reactivated restaurant',
  restaurant_closed: 'Closed account',
  restaurant_reopened: 'Reopened account',
  restaurant_profile_updated: 'Edited profile',
  restaurant_limits_updated: 'Changed plan and limits',
  restaurant_features_updated: 'Changed feature switches',
  note_added: 'Added a note',
  staff_deactivated: 'Deactivated staff',
  staff_reactivated: 'Reactivated staff',
  staff_password_reset: 'Reset a staff password',
  staff_login_released: 'Released a mobile number',
  owner_password_reset_sent: 'Sent owner password reset',
  owner_email_changed: 'Changed owner email',
  restaurant_sessions_revoked: 'Signed out all users',
  restaurant_delete_started: 'Started deleting restaurant',
  restaurant_deleted: 'Deleted restaurant',
  settings_updated: 'Changed platform settings',
  storage_swept: 'Removed orphan files',
}

export function auditActionLabel(action: string): string {
  return Object.hasOwn(AUDIT_ACTION_LABEL, action) ? AUDIT_ACTION_LABEL[action] : action.replaceAll('_', ' ')
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function show(value: unknown): string {
  return typeof value === 'string' ? value : JSON.stringify(value)
}

/** "status: active → suspended; plan: free → pro" — only the keys that changed; one-sided values are listed. */
export function describeChange(before: unknown, after: unknown): string {
  const b = isRecord(before) ? before : {}
  const a = isRecord(after) ? after : {}
  const keys = [...new Set([...Object.keys(b), ...Object.keys(a)])]
  return keys
    .filter((key) => JSON.stringify(b[key]) !== JSON.stringify(a[key]))
    .map((key) =>
      key in b && key in a ? `${key}: ${show(b[key])} → ${show(a[key])}` : `${key}: ${show(key in a ? a[key] : b[key])}`,
    )
    .join('; ')
}
```

`src/lib/admin/chart.ts`:

```ts
export type Bar = { x: number; y: number; width: number; height: number; day: string; count: number }

const round = (n: number) => Math.round(n * 100) / 100

/**
 * Bars for a small SVG bar chart drawn on the server: one per day, evenly spaced across `width`, scaled so the
 * busiest day fills `height`. A non-empty day is at least 2 units tall so it never disappears.
 */
export function signupBars(
  days: { day: string; count: number }[],
  width: number,
  height: number,
  gap = 2,
): { bars: Bar[]; max: number } {
  const max = Math.max(1, ...days.map((d) => d.count))
  const slot = days.length > 0 ? width / days.length : width
  const barWidth = Math.max(1, slot - gap)
  const bars = days.map((d, i) => {
    const h = d.count === 0 ? 0 : Math.max(2, Math.round((d.count / max) * height))
    return { x: round(i * slot), y: height - h, width: round(barWidth), height: h, day: d.day, count: d.count }
  })
  return { bars, max }
}
```

`e2e/totp.ts`:

```ts
import { createHmac } from 'node:crypto'

// RFC 6238 TOTP for the admin e2e specs: they enrol a real authenticator factor and type its codes, so the
// tests need what an authenticator app computes. node:crypto only, no dependency.

const ALPHABET = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567'

/** RFC 4648 base32 (authenticator setup keys) → bytes. Spaces, padding and case are ignored. */
export function base32Decode(input: string): Buffer {
  const bytes: number[] = []
  let bits = 0
  let value = 0
  for (const char of input.replace(/[\s=]/g, '').toUpperCase()) {
    const index = ALPHABET.indexOf(char)
    if (index === -1) throw new Error(`not a base32 character: ${char}`)
    value = ((value << 5) | index) & 0xfff // at most 12 bits are ever pending
    bits += 5
    if (bits >= 8) {
      bytes.push((value >> (bits - 8)) & 0xff)
      bits -= 8
    }
  }
  return Buffer.from(bytes)
}

/** The code an authenticator app shows at `timeMs` (HMAC-SHA1, 30-second steps). */
export function totp(secret: string, timeMs: number = Date.now(), digits = 6): string {
  const counter = Buffer.alloc(8)
  counter.writeBigUInt64BE(BigInt(Math.floor(timeMs / 1000 / 30)))
  const hmac = createHmac('sha1', base32Decode(secret)).update(counter).digest()
  const offset = hmac[hmac.length - 1] & 0x0f
  const code = (hmac.readUInt32BE(offset) & 0x7fffffff) % 10 ** digits
  return String(code).padStart(digits, '0')
}
```

- [ ] **Step 4: Run them to make sure they pass**

Run: `npx vitest run tests/unit/admin-format.test.ts tests/unit/admin-chart.test.ts tests/unit/totp.test.ts`
Expected: PASS (15 tests).

- [ ] **Step 5: Add the icons and the shell**

Append to `src/components/icons.tsx`:

```tsx
// Admin area (Plan 6)
export const StoreIcon = (p: IconProps) => (
  <Icon {...p}>
    <path d="M3 9l1.5-5h15L21 9" />
    <path d="M3 9h18v1a3 3 0 0 1-6 0 3 3 0 0 1-6 0 3 3 0 0 1-6 0z" />
    <path d="M5 13v8h14v-8" />
    <path d="M10 21v-5h4v5" />
  </Icon>
)
export const ShieldIcon = (p: IconProps) => (
  <Icon {...p}>
    <path d="M12 3l8 3v6c0 4.5-3.4 8.3-8 9-4.6-.7-8-4.5-8-9V6z" />
    <path d="M9 12l2 2 4-4" />
  </Icon>
)
export const DownloadIcon = (p: IconProps) => (
  <Icon {...p}>
    <path d="M12 4v11" />
    <path d="M7 10l5 5 5-5" />
    <path d="M5 20h14" />
  </Icon>
)
```

`src/app/admin/(panel)/chips.tsx`:

```tsx
import { PLAN_LABEL, STATUS_CHIP_CLASS, STATUS_LABEL } from '@/lib/admin/format'
import type { Plan, RestaurantStatus } from '@/lib/admin/schemas'

/** Marks every admin screen so it is never mistaken for a restaurant's staff app. */
export function AdminBadge() {
  return <span className="chip bg-amber-400 text-ink">Admin</span>
}

export function StatusChip({ status, testId }: { status: RestaurantStatus; testId?: string }) {
  return (
    <span data-testid={testId} className={`chip ${STATUS_CHIP_CLASS[status]}`}>
      {STATUS_LABEL[status]}
    </span>
  )
}

export function PlanChip({ plan }: { plan: Plan }) {
  return <span className="chip bg-mist text-neutral-700">{PLAN_LABEL[plan]}</span>
}
```

`src/app/admin/(panel)/admin-nav.tsx`:

```tsx
'use client'

import Link from 'next/link'
import { usePathname } from 'next/navigation'
import { ChartIcon, ShieldIcon, SlidersIcon, StoreIcon } from '@/components/icons'

const ITEMS = [
  { href: '/admin', label: 'Overview', Icon: ChartIcon },
  { href: '/admin/restaurants', label: 'Restaurants', Icon: StoreIcon },
  { href: '/admin/audit', label: 'Audit log', Icon: ShieldIcon },
  { href: '/admin/settings', label: 'Settings', Icon: SlidersIcon },
] as const

function isActive(pathname: string, href: string) {
  return href === '/admin' ? pathname === '/admin' : pathname === href || pathname.startsWith(`${href}/`)
}

/** Vertical list in the dark sidebar on large screens, a scrolling strip under the header on phones. */
export function AdminNav() {
  const pathname = usePathname()
  return (
    <nav aria-label="Admin">
      <ul className="flex gap-1 overflow-x-auto px-3 py-2 lg:flex-col lg:overflow-visible lg:py-4">
        {ITEMS.map(({ href, label, Icon }) => {
          const active = isActive(pathname, href)
          return (
            <li key={href} className="shrink-0">
              <Link
                href={href}
                aria-current={active ? 'page' : undefined}
                className={`flex items-center gap-2.5 whitespace-nowrap rounded-lg px-3 py-2 text-sm font-medium transition-colors ${
                  active
                    ? 'bg-ink text-white lg:bg-white/10'
                    : 'text-neutral-600 hover:bg-mist hover:text-ink lg:text-neutral-300 lg:hover:bg-white/5 lg:hover:text-white'
                }`}
              >
                <Icon className="h-[18px] w-[18px]" />
                {label}
              </Link>
            </li>
          )
        })}
      </ul>
    </nav>
  )
}
```

`src/app/admin/(panel)/actions.ts`:

```ts
'use server'

import { redirect } from 'next/navigation'
import { createClient } from '@/lib/supabase/server'
import { requestIp, requireAdmin } from '@/lib/admin/auth'
import { recordAdminAction } from '@/lib/admin/audit'

/** "Log out everywhere": ends every session of this admin account (a shared or lost laptop). */
export async function logOutEverywhere(): Promise<void> {
  const admin = await requireAdmin()
  const ip = await requestIp()
  const auditError = await recordAdminAction(admin.userId, 'logout_everywhere', {}, ip)
  if (auditError) console.error('logout_everywhere was not logged')
  const supabase = await createClient()
  const { error } = await supabase.auth.signOut({ scope: 'global' })
  if (error) console.error('global sign-out failed', error.code, error.message)
  redirect('/admin/login')
}
```

`src/app/admin/(panel)/layout.tsx`:

```tsx
import type { Metadata } from 'next'
import { Logo } from '@/components/logo'
import { LogOutIcon } from '@/components/icons'
import { ConfirmSubmit } from '@/components/confirm-submit'
import { requireAdmin } from '@/lib/admin/auth'
import { ADMIN_ROLE_LABEL } from '@/lib/admin/permissions'
import { adminLogOut } from '../(auth)/login/actions'
import { logOutEverywhere } from './actions'
import { AdminNav } from './admin-nav'
import { AdminBadge } from './chips'

export const metadata: Metadata = {
  title: { default: 'Servdeck admin', template: '%s · Servdeck admin' },
  robots: { index: false, follow: false },
}

export default async function AdminLayout({ children }: { children: React.ReactNode }) {
  const admin = await requireAdmin()
  const role = ADMIN_ROLE_LABEL[admin.role]
  return (
    <div className="min-h-screen lg:grid lg:grid-cols-[248px_minmax(0,1fr)] lg:grid-rows-[auto_1fr]">
      <aside className="border-b border-line bg-white lg:sticky lg:top-0 lg:row-span-2 lg:flex lg:h-screen lg:flex-col lg:border-b-0 lg:bg-ink">
        <div className="hidden items-center gap-2 px-6 pb-2 pt-5 lg:flex">
          <Logo tone="light" />
          <AdminBadge />
        </div>
        <AdminNav />
        <div className="mt-auto hidden border-t border-white/10 p-4 lg:block">
          <p className="text-xs font-medium uppercase tracking-wide text-neutral-400">Signed in as</p>
          <p className="mt-1 truncate text-sm font-semibold text-white">{admin.email}</p>
          <p className="text-xs text-neutral-400">{role}</p>
        </div>
      </aside>
      <header className="flex flex-wrap items-center gap-x-4 gap-y-2 border-b border-line bg-white px-4 py-3 lg:col-start-2 lg:row-start-1 lg:px-8">
        <span className="flex items-center gap-2 lg:hidden">
          <Logo size="sm" />
          <AdminBadge />
        </span>
        <span className="ml-auto truncate text-sm text-neutral-600">
          {admin.email} · {role}
        </span>
        <form action={logOutEverywhere}>
          <ConfirmSubmit message="Sign this admin account out on every device?" className="btn-secondary">
            Log out everywhere
          </ConfirmSubmit>
        </form>
        <form action={adminLogOut}>
          <button className="btn-secondary">
            <LogOutIcon />
            Log out
          </button>
        </form>
      </header>
      <main className="px-4 py-6 lg:col-start-2 lg:row-start-2 lg:px-8 lg:py-8">{children}</main>
    </div>
  )
}
```

`src/app/admin/(panel)/loading.tsx`:

```tsx
import { Bone, LoadingShell } from '@/components/skeleton'

// Shown instantly while an admin page loads; the sidebar and header stay usable.
export default function AdminLoading() {
  return (
    <LoadingShell className="space-y-6">
      <Bone className="h-8 w-48" />
      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-5">
        {[0, 1, 2, 3, 4].map((i) => (
          <div key={i} className="card space-y-3 p-5">
            <Bone className="h-3 w-24" />
            <Bone className="h-7 w-16" />
          </div>
        ))}
      </div>
      <div className="grid gap-4 xl:grid-cols-2">
        {[0, 1].map((i) => (
          <div key={i} className="card space-y-4 p-5">
            <Bone className="h-4 w-32" />
            <Bone className="h-24 w-full" />
          </div>
        ))}
      </div>
    </LoadingShell>
  )
}
```

`src/app/admin/(panel)/error.tsx`:

```tsx
'use client'

export default function AdminError({ retry }: { error: unknown; retry: () => void }) {
  return (
    <div role="alert" className="card space-y-3 p-4 sm:p-6">
      <p>Something went wrong loading this admin page. Please try again.</p>
      <button type="button" onClick={() => retry()} className="btn">Try again</button>
    </div>
  )
}
```

- [ ] **Step 6: Write the Overview**

`src/app/admin/(panel)/signups-chart.tsx`:

```tsx
import { signupBars } from '@/lib/admin/chart'
import { formatDay } from '@/lib/admin/format'

const WIDTH = 600
const HEIGHT = 160

/** One bar per day for the last 30 days, drawn on the server (no chart library). */
export function SignupsChart({ days }: { days: { day: string; count: number }[] }) {
  const { bars } = signupBars(days, WIDTH, HEIGHT)
  const total = days.reduce((sum, d) => sum + d.count, 0)
  const busiest = Math.max(0, ...days.map((d) => d.count))
  const first = days[0]?.day
  const last = days[days.length - 1]?.day
  return (
    <figure className="mt-4">
      <svg
        viewBox={`0 0 ${WIDTH} ${HEIGHT + 24}`}
        role="img"
        aria-label={`${total} sign-ups in the last 30 days; the busiest day had ${busiest}.`}
        className="h-auto w-full text-brand"
      >
        <line x1={0} x2={WIDTH} y1={HEIGHT + 0.5} y2={HEIGHT + 0.5} className="stroke-neutral-200" />
        {bars.map((bar) => (
          <rect key={bar.day} x={bar.x} y={bar.y} width={bar.width} height={bar.height} rx={2} className="fill-current">
            <title>{`${formatDay(bar.day)}: ${bar.count}`}</title>
          </rect>
        ))}
        {first && (
          <text x={0} y={HEIGHT + 18} className="fill-neutral-500 text-[11px]">
            {formatDay(first)}
          </text>
        )}
        {last && (
          <text x={WIDTH} y={HEIGHT + 18} textAnchor="end" className="fill-neutral-500 text-[11px]">
            {formatDay(last)}
          </text>
        )}
      </svg>
      <figcaption className="mt-2 text-xs tabular-nums text-neutral-500">
        Total {total} · busiest day {busiest}
      </figcaption>
    </figure>
  )
}
```

`src/app/admin/(panel)/page.tsx`:

```tsx
import type { Metadata } from 'next'
import Link from 'next/link'
import { requireAdmin } from '@/lib/admin/auth'
import { ATTENTION_CHIP, attentionText, averageOrder } from '@/lib/admin/format'
import { loadOverview } from '@/lib/admin/load'
import type { Totals } from '@/lib/admin/schemas'
import { formatTaka } from '@/lib/money'
import { SignupsChart } from './signups-chart'

export const metadata: Metadata = { title: 'Overview' }

function Stat({ label, value, hint }: { label: string; value: string; hint?: string }) {
  return (
    <div role="group" aria-label={label} className="card p-5">
      <p className="text-xs font-semibold uppercase tracking-wide text-neutral-500">{label}</p>
      <p className="mt-2 text-2xl font-semibold tabular-nums text-ink">{value}</p>
      {hint && <p className="mt-1 text-xs text-neutral-500">{hint}</p>}
    </div>
  )
}

function TotalsCard({ title, totals }: { title: string; totals: Totals }) {
  const items = [
    ['Orders', String(totals.orders)],
    ['Paid revenue (GMV)', formatTaka(totals.gmv)],
    ['Average paid order', formatTaka(averageOrder(totals.gmv, totals.paidOrders))],
    ['Help calls', String(totals.helpCalls)],
  ]
  return (
    <section aria-label={title} className="card p-4 sm:p-6">
      <h2 className="text-base font-semibold">{title}</h2>
      <dl className="mt-4 grid grid-cols-2 gap-4 sm:grid-cols-4">
        {items.map(([label, value]) => (
          <div key={label}>
            <dt className="text-xs font-semibold uppercase tracking-wide text-neutral-500">{label}</dt>
            <dd className="mt-1 text-lg font-semibold tabular-nums text-ink">{value}</dd>
          </div>
        ))}
      </dl>
    </section>
  )
}

export default async function AdminOverviewPage() {
  await requireAdmin()
  const overview = await loadOverview()
  const r = overview.restaurants
  const ai = overview.aiImportsThisMonth
  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="page-title">Overview</h1>
          <p className="text-sm text-neutral-500">Every restaurant on Servdeck. Days start at midnight, Dhaka time.</p>
        </div>
        <Link href="/admin/restaurants" className="btn-secondary">All restaurants</Link>
      </div>

      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-5">
        <Stat label="Restaurants" value={String(r.total)} />
        <Stat label="Active (ordered in 7 days)" value={String(r.active7d)} />
        <Stat label="New this week" value={String(r.newThisWeek)} />
        <Stat label="Suspended" value={String(r.suspended)} hint={r.closed > 0 ? `${r.closed} closed` : undefined} />
        <Stat
          label="AI menu imports this month"
          value={ai === null ? '—' : String(ai)}
          hint={ai === null ? 'Not available yet' : undefined}
        />
      </div>

      <div className="grid gap-4 xl:grid-cols-2">
        <TotalsCard title="Today" totals={overview.today} />
        <TotalsCard title="Last 30 days" totals={overview.last30Days} />
      </div>

      <div className="grid gap-4 xl:grid-cols-[minmax(0,3fr)_minmax(0,2fr)]">
        <section aria-label="Sign-ups, last 30 days" className="card p-4 sm:p-6">
          <h2 className="text-base font-semibold">Sign-ups, last 30 days</h2>
          <SignupsChart days={overview.signups} />
        </section>
        <section aria-label="Needs attention" className="card p-4 sm:p-6">
          <h2 className="text-base font-semibold">Needs attention</h2>
          {overview.attention.length === 0 ? (
            <p className="mt-3 text-sm text-neutral-500">Nothing needs attention right now.</p>
          ) : (
            <ul className="mt-3 divide-y divide-line">
              {overview.attention.map((item) => (
                <li
                  key={`${item.restaurantId}-${item.reason}-${item.limit ?? ''}`}
                  className="flex items-start justify-between gap-3 py-3"
                >
                  <div className="min-w-0">
                    <Link href={`/admin/restaurants/${item.restaurantId}`} className="font-medium text-ink hover:underline">
                      {item.name}
                    </Link>
                    <p className="text-sm text-neutral-500">{attentionText(item)}</p>
                  </div>
                  <span
                    className={`chip ${item.reason === 'unanswered_calls' ? 'bg-red-50 text-red-700' : 'bg-amber-50 text-amber-800'}`}
                  >
                    {ATTENTION_CHIP[item.reason]}
                  </span>
                </li>
              ))}
            </ul>
          )}
        </section>
      </div>
    </div>
  )
}
```

- [ ] **Step 7: Write the e2e helpers and the login spec**

`e2e/admin-helpers.ts`:

```ts
import { createClient } from '@supabase/supabase-js'
import { expect, type Page } from '@playwright/test'
import { PASSWORD, uniqueEmail } from './helpers'
import { totp } from './totp'

// Admin specs seed platform admins with the service role (admins are never created in the UI) and enrol a real
// authenticator factor through the UI. Reads NEXT_PUBLIC_SUPABASE_URL and SUPABASE_SECRET_KEY from .env.local;
// never prints them.
try {
  process.loadEnvFile('.env.local')
} catch {
  // the variables must then come from the environment
}

function serviceClient() {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL
  const key = process.env.SUPABASE_SECRET_KEY
  if (!url || !key) throw new Error('admin e2e tests need NEXT_PUBLIC_SUPABASE_URL and SUPABASE_SECRET_KEY in .env.local')
  return createClient(url, key, { auth: { autoRefreshToken: false, persistSession: false } })
}

export type SeededAdmin = { userId: string; email: string; password: string; role: 'owner' | 'support'; secret?: string }

export async function seedPlatformAdmin(role: 'owner' | 'support'): Promise<SeededAdmin> {
  const db = serviceClient()
  const email = uniqueEmail(`admin-${role}`)
  const { data, error } = await db.auth.admin.createUser({ email, password: PASSWORD, email_confirm: true })
  if (error) throw error
  const { error: rowError } = await db.from('platform_admins').insert({ user_id: data.user.id, role })
  if (rowError) throw rowError
  return { userId: data.user.id, email, password: PASSWORD, role }
}

/** Deletes the login; its platform_admins row goes with it. Audit entries stay (they have no foreign keys). */
export async function removePlatformAdmin(admin: SeededAdmin | undefined) {
  if (!admin) return
  const { error } = await serviceClient().auth.admin.deleteUser(admin.userId)
  if (error) console.error('removePlatformAdmin failed', error.code)
}

/** Reopens sign-ups and turns the banner off, keeping the default limits (runs in afterAll of settings specs). */
export async function restorePlatformSettings(owner: SeededAdmin) {
  const db = serviceClient()
  const { data, error } = await db.rpc('admin_get_settings')
  if (error) throw error
  const defaults = (data as { defaults: Record<'maxTables' | 'maxStaff' | 'maxDishes' | 'storageMb' | 'aiImportsPerMonth', number> })
    .defaults
  const { error: updateError } = await db.rpc('admin_update_settings', {
    p_admin_id: owner.userId,
    p_signups_open: true,
    p_banner_enabled: false,
    p_banner_text_en: '',
    p_default_max_tables: defaults.maxTables,
    p_default_max_staff: defaults.maxStaff,
    p_default_max_dishes: defaults.maxDishes,
    p_default_storage_mb: defaults.storageMb,
    p_default_ai_imports_per_month: defaults.aiImportsPerMonth,
    p_reason: 'e2e cleanup',
  })
  if (updateError) throw updateError
}

const usedStep = new Map<string, number>()

/** A code from a 30-second step this secret has not used yet (a code is not accepted twice). */
export async function freshCode(secret: string): Promise<string> {
  for (;;) {
    const step = Math.floor(Date.now() / 30_000)
    if (usedStep.get(secret) !== step) {
      usedStep.set(secret, step)
      return totp(secret)
    }
    await new Promise((resolve) => setTimeout(resolve, 1_000))
  }
}

export async function submitAdminLogin(page: Page, admin: { email: string; password: string }) {
  await page.goto('/admin/login')
  const form = page.getByRole('form', { name: 'Admin login' })
  await form.getByLabel('Email').fill(admin.email)
  await form.getByLabel('Password').fill(admin.password)
  await form.getByRole('button', { name: 'Log in' }).click()
}

/** First login of a seeded admin: password, then authenticator setup. Returns (and remembers) the setup key. */
export async function logInAndEnrol(page: Page, admin: SeededAdmin): Promise<string> {
  await submitAdminLogin(page, admin)
  await expect(page).toHaveURL(/\/admin\/enroll$/)
  await page.getByRole('button', { name: 'Set up authenticator' }).click()
  const secret = (await page.getByLabel('Setup key').inputValue()).replace(/\s+/g, '')
  const form = page.getByRole('form', { name: 'Confirm authenticator' })
  await form.getByLabel('6-digit code').fill(await freshCode(secret))
  await form.getByRole('button', { name: 'Turn on two-step login' }).click()
  await expect(page.getByRole('heading', { name: 'Overview', level: 1 })).toBeVisible()
  admin.secret = secret
  return secret
}

/** A later login: password, then a fresh code from the enrolled authenticator. */
export async function logInWithCode(page: Page, admin: SeededAdmin) {
  if (!admin.secret) throw new Error('enrol this admin first')
  await submitAdminLogin(page, admin)
  await expect(page).toHaveURL(/\/admin\/login\/verify$/)
  const form = page.getByRole('form', { name: 'Authenticator code' })
  await form.getByLabel('6-digit code').fill(await freshCode(admin.secret))
  await form.getByRole('button', { name: 'Verify' }).click()
  await expect(page.getByRole('heading', { name: 'Overview', level: 1 })).toBeVisible()
}

/** Finds a restaurant by name on the Restaurants list and opens its detail page (Task 9 onwards). */
export async function openRestaurant(page: Page, name: string) {
  await page.goto(`/admin/restaurants?q=${encodeURIComponent(name)}`)
  await page.getByRole('link', { name, exact: true }).click()
  await expect(page.getByRole('heading', { name, level: 1 })).toBeVisible()
}
```

`e2e/admin-auth.spec.ts`:

```ts
import { test, expect } from '@playwright/test'
import { logIn, PASSWORD, signUpManager } from './helpers'
import {
  logInAndEnrol,
  logInWithCode,
  removePlatformAdmin,
  seedPlatformAdmin,
  submitAdminLogin,
  type SeededAdmin,
} from './admin-helpers'

// Codes are single-use per 30-second step, so a later login may wait for the next step.
test.describe.configure({ mode: 'serial', timeout: 90_000 })

let owner: SeededAdmin
let managerEmail: string

test.beforeAll(async ({ browser }) => {
  owner = await seedPlatformAdmin('owner')
  const page = await browser.newPage()
  managerEmail = (await signUpManager(page, 'Admin Auth Cafe')).email
  await page.close()
})

test.afterAll(async () => {
  await removePlatformAdmin(owner)
})

test('the admin area is closed to restaurant staff and to wrong passwords', async ({ page }) => {
  await logIn(page, managerEmail, PASSWORD)
  await expect(page).toHaveURL(/\/app$/)
  await page.goto('/admin')
  await expect(page).toHaveURL(/\/admin\/login$/)

  const form = page.getByRole('form', { name: 'Admin login' })
  await submitAdminLogin(page, { email: managerEmail, password: PASSWORD })
  await expect(form.getByRole('alert')).toHaveText('Wrong email or password')
  await submitAdminLogin(page, { email: owner.email, password: 'not-the-password' })
  await expect(form.getByRole('alert')).toHaveText('Wrong email or password')

  await page.goto('/admin')
  await expect(page).toHaveURL(/\/admin\/login$/)
})

test('an owner admin sets up an authenticator and reaches the overview', async ({ page }) => {
  await logInAndEnrol(page, owner)
  await expect(page.getByRole('navigation', { name: 'Admin' }).getByRole('link', { name: 'Restaurants' })).toBeVisible()
  await expect(page.getByRole('group', { name: 'Restaurants', exact: true })).toBeVisible()
  await expect(page.getByRole('region', { name: 'Sign-ups, last 30 days' }).getByRole('img')).toHaveAccessibleName(
    /sign-ups in the last 30 days/,
  )
  await expect(page.getByRole('banner')).toContainText(`${owner.email} · Owner admin`)
})

test('logging in again asks for a code from the authenticator', async ({ page }) => {
  await logInWithCode(page, owner)
  await page.getByRole('banner').getByRole('button', { name: 'Log out', exact: true }).click()
  await expect(page).toHaveURL(/\/admin\/login$/)
  await page.goto('/admin')
  await expect(page).toHaveURL(/\/admin\/login$/)
})
```

- [ ] **Step 8: Run the checks and the new spec**

Run: `npm test && npx tsc --noEmit && npm run lint && npm run test:e2e -- e2e/admin-auth.spec.ts --workers=1`
Expected: unit PASS (baseline + 85); Playwright `3 passed`. If enrolment shows "Authenticator apps are turned off for this Supabase project", ask the user to turn on TOTP (Authentication → Multi-Factor) and re-run.

- [ ] **Step 9: Commit**

```bash
git add src/components/icons.tsx src/lib/admin/format.ts src/lib/admin/chart.ts "src/app/admin/(panel)" e2e/totp.ts e2e/admin-helpers.ts e2e/admin-auth.spec.ts tests/unit/admin-format.test.ts tests/unit/admin-chart.test.ts tests/unit/totp.test.ts
git commit -m "feat: add the admin shell and the platform overview with a server-rendered sign-ups chart" -m "Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
```

---
### Task 9: Restaurants list — search, filters, sort, pages and CSV export

`/admin/restaurants` finds any client by restaurant name, owner email or a staff mobile number, filters by status and plan, sorts by sign-up, last activity, orders or name, shows 25 per page, and downloads the same list as CSV through an admin-only route handler. The URL carries the query, so every view can be linked and reloaded.

**Files:**
- Create: `src/lib/admin/query.ts`, `src/lib/admin/csv.ts`
- Modify: `src/lib/admin/load.ts` (+ `loadRestaurants`)
- Create: `src/app/admin/(panel)/restaurants/page.tsx`, `src/app/admin/(panel)/restaurants/loading.tsx`, `src/app/admin/(panel)/restaurants/export/route.ts`
- Test: `tests/unit/admin-query.test.ts`, `tests/unit/admin-csv.test.ts`

**Interfaces:**
- Consumes: `admin_list_restaurants` (Task 4); `restaurantListSchema`, `RESTAURANT_STATUSES`, `PLANS` (Task 4); `requireAdmin`, `checkAdmin` (Task 6); `formatDhaka`, `STATUS_LABEL`, `PLAN_LABEL` (Task 8); `StatusChip`, `PlanChip` (Task 8); `normalizeBdMobile`; `formatTaka`, `takaAmount`; `Field`, `Select`.
- Produces:
  - `query.ts`: `type SearchParams = Record<string, string | string[] | undefined>`, `RESTAURANT_SORTS`, `type RestaurantSort`, `SORT_LABEL`, `RESTAURANTS_PAGE_SIZE = 25`, `EXPORT_LIMIT = 5000`, `type RestaurantQuery = { q; status; plan; sort; page }`, `first(value)`, `parsePage(value)`, `parseRestaurantQuery(params)`, `restaurantQueryString(query, changes?)`, `restaurantRpcArgs(query, pageSize)`, `pageCount(total, pageSize)`.
  - `csv.ts`: `csvCell(value)`, `toCsv(header, rows)` (UTF-8 BOM, CRLF), `csvFilename(kind, now?)` (`servdeck-<kind>-YYYY-MM-DD.csv`, Dhaka date).
  - `loadRestaurants(query: RestaurantQuery, pageSize?: number): Promise<RestaurantList>`.
  - `/admin/restaurants`: h1 **Restaurants**; search form (`role="search"`, name **Find restaurants**: **Search**, **Status**, **Plan**, **Sort by**, button **Apply**); link **Download CSV**; table with one link per restaurant name; nav **Pages** with **Previous page** / **Next page**; status **Restaurant deleted.** after a delete (`?deleted=1`).
  - `GET /admin/restaurants/export?…` → `text/csv` attachment for admins, `404` for anyone else.

- [ ] **Step 1: Write the failing unit tests**

`tests/unit/admin-query.test.ts`:

```ts
import { describe, it, expect } from 'vitest'
import { pageCount, parseRestaurantQuery, restaurantQueryString, restaurantRpcArgs } from '@/lib/admin/query'

describe('restaurant list query', () => {
  it('defaults to every restaurant, newest sign-ups first, page 1', () => {
    expect(parseRestaurantQuery({})).toEqual({ q: '', status: null, plan: null, sort: 'signup', page: 1 })
  })

  it('reads valid values and ignores anything else', () => {
    expect(parseRestaurantQuery({ q: ['  Dhaka ', 'x'], status: 'suspended', plan: 'pro', sort: 'orders', page: '3' })).toEqual({
      q: 'Dhaka',
      status: 'suspended',
      plan: 'pro',
      sort: 'orders',
      page: 3,
    })
    expect(parseRestaurantQuery({ status: 'deleted', plan: 'gold', sort: 'random', page: '-2' })).toEqual({
      q: '',
      status: null,
      plan: null,
      sort: 'signup',
      page: 1,
    })
    expect(parseRestaurantQuery({ q: 'x'.repeat(150), page: '999999' })).toMatchObject({ page: 10000 })
    expect(parseRestaurantQuery({ q: 'x'.repeat(150) }).q).toHaveLength(100)
  })

  it('builds links that leave defaults out', () => {
    const query = parseRestaurantQuery({ q: 'Dhaka Diner', status: 'active', page: '2' })
    expect(restaurantQueryString(query)).toBe('?q=Dhaka+Diner&status=active&page=2')
    expect(restaurantQueryString(query, { page: 1 })).toBe('?q=Dhaka+Diner&status=active')
    expect(restaurantQueryString(parseRestaurantQuery({}))).toBe('')
  })

  it('also searches staff phones when the search is a mobile number', () => {
    expect(restaurantRpcArgs(parseRestaurantQuery({ q: '01712-345678' }), 25)).toEqual({
      p_search: '01712-345678',
      p_phone: '+8801712345678',
      p_status: undefined,
      p_plan: undefined,
      p_sort: 'signup',
      p_page: 1,
      p_page_size: 25,
    })
    expect(restaurantRpcArgs(parseRestaurantQuery({ q: 'Dhaka' }), 25).p_phone).toBeUndefined()
  })

  it('counts pages', () => {
    expect(pageCount(0, 25)).toBe(1)
    expect(pageCount(25, 25)).toBe(1)
    expect(pageCount(26, 25)).toBe(2)
  })
})
```

`tests/unit/admin-csv.test.ts`:

```ts
import { describe, it, expect } from 'vitest'
import { csvCell, csvFilename, toCsv } from '@/lib/admin/csv'

describe('CSV', () => {
  it('leaves plain values alone', () => {
    expect(csvCell('Dhaka Diner')).toBe('Dhaka Diner')
    expect(csvCell(42)).toBe('42')
    expect(csvCell(null)).toBe('')
  })

  it('quotes commas, quotes and line breaks', () => {
    expect(csvCell('Biryani, Kacchi')).toBe('"Biryani, Kacchi"')
    expect(csvCell('The "best" cafe')).toBe('"The ""best"" cafe"')
    expect(csvCell('two\nlines')).toBe('"two\nlines"')
  })

  it('stops spreadsheet formulas in text', () => {
    expect(csvCell('=HYPERLINK("http://x")')).toBe('"\'=HYPERLINK(""http://x"")"')
    expect(csvCell('@SUM(A1)')).toBe("'@SUM(A1)")
    expect(csvCell(-5)).toBe('-5')
  })

  it('writes a BOM, a header and CRLF line ends', () => {
    expect(toCsv(['Name', 'Tables'], [['Dhaka Diner', 6]])).toBe('﻿Name,Tables\r\nDhaka Diner,6\r\n')
  })

  it('names the file with the Dhaka date', () => {
    expect(csvFilename('restaurants', new Date('2026-11-30T20:00:00Z'))).toBe('servdeck-restaurants-2026-12-01.csv')
  })
})
```

- [ ] **Step 2: Run them to make sure they fail**

Run: `npx vitest run tests/unit/admin-query.test.ts tests/unit/admin-csv.test.ts`
Expected: FAIL — `@/lib/admin/query` and `@/lib/admin/csv` do not resolve.

- [ ] **Step 3: Implement the query and CSV helpers**

`src/lib/admin/query.ts`:

```ts
import { normalizeBdMobile } from '@/lib/phone'
import { PLANS, RESTAURANT_STATUSES, type Plan, type RestaurantStatus } from './schemas'

// Admin lists keep their filters in the URL: links can be shared, reloaded and exported.

export type SearchParams = Record<string, string | string[] | undefined>

export const RESTAURANT_SORTS = ['signup', 'activity', 'orders', 'name'] as const
export type RestaurantSort = (typeof RESTAURANT_SORTS)[number]
export const SORT_LABEL: Record<RestaurantSort, string> = {
  signup: 'Newest sign-ups',
  activity: 'Last activity',
  orders: 'Most orders (7 days)',
  name: 'Name (A–Z)',
}

export const RESTAURANTS_PAGE_SIZE = 25
export const EXPORT_LIMIT = 5000

export type RestaurantQuery = {
  q: string
  status: RestaurantStatus | null
  plan: Plan | null
  sort: RestaurantSort
  page: number
}

export function first(value: string | string[] | undefined): string {
  return (Array.isArray(value) ? value[0] : value) ?? ''
}

function oneOf<T extends string>(value: string, options: readonly T[]): T | null {
  return (options as readonly string[]).includes(value) ? (value as T) : null
}

export function parsePage(value: string): number {
  const page = Number.parseInt(value, 10)
  return Number.isInteger(page) && page >= 1 ? Math.min(page, 10000) : 1
}

export function parseRestaurantQuery(params: SearchParams): RestaurantQuery {
  return {
    q: first(params.q).trim().slice(0, 100),
    status: oneOf(first(params.status), RESTAURANT_STATUSES),
    plan: oneOf(first(params.plan), PLANS),
    sort: oneOf(first(params.sort), RESTAURANT_SORTS) ?? 'signup',
    page: parsePage(first(params.page)),
  }
}

/** "?q=…&status=…" for links, with defaults left out ("" when everything is a default). */
export function restaurantQueryString(query: RestaurantQuery, changes: Partial<RestaurantQuery> = {}): string {
  const q = { ...query, ...changes }
  const params = new URLSearchParams()
  if (q.q) params.set('q', q.q)
  if (q.status) params.set('status', q.status)
  if (q.plan) params.set('plan', q.plan)
  if (q.sort !== 'signup') params.set('sort', q.sort)
  if (q.page > 1) params.set('page', String(q.page))
  const text = params.toString()
  return text ? `?${text}` : ''
}

/** admin_list_restaurants() arguments. A search that is a Bangladeshi mobile number also matches staff phones. */
export function restaurantRpcArgs(query: RestaurantQuery, pageSize: number) {
  return {
    p_search: query.q || undefined,
    p_phone: (query.q && normalizeBdMobile(query.q)) || undefined,
    p_status: query.status ?? undefined,
    p_plan: query.plan ?? undefined,
    p_sort: query.sort,
    p_page: query.page,
    p_page_size: pageSize,
  }
}

export function pageCount(total: number, pageSize: number): number {
  return Math.max(1, Math.ceil(total / pageSize))
}
```

`src/lib/admin/csv.ts`:

```ts
type Cell = string | number | boolean | null | undefined

/** One RFC 4180 cell. Text a spreadsheet would run as a formula (= + - @ tab CR) gets a leading apostrophe. */
export function csvCell(value: Cell): string {
  if (value === null || value === undefined) return ''
  let text = String(value)
  if (typeof value === 'string' && /^[=+\-@\t\r]/.test(text)) text = `'${text}`
  return /[",\r\n]/.test(text) ? `"${text.replaceAll('"', '""')}"` : text
}

/** CSV with CRLF line ends and a UTF-8 byte-order mark, so spreadsheet apps show Bangla names and ৳ correctly. */
export function toCsv(header: string[], rows: Cell[][]): string {
  return `﻿${[header, ...rows].map((row) => row.map(csvCell).join(',')).join('\r\n')}\r\n`
}

const DHAKA_ISO_DATE = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Dhaka', year: 'numeric', month: '2-digit', day: '2-digit' })

export function csvFilename(kind: string, now: Date = new Date()): string {
  return `servdeck-${kind}-${DHAKA_ISO_DATE.format(now)}.csv`
}
```

In `src/lib/admin/load.ts`, add to the imports

```ts
import { restaurantRpcArgs, RESTAURANTS_PAGE_SIZE, type RestaurantQuery } from './query'
```

add `restaurantListSchema` and `type RestaurantList` to the `./schemas` import, and append:

```ts
export async function loadRestaurants(
  query: RestaurantQuery,
  pageSize: number = RESTAURANTS_PAGE_SIZE,
): Promise<RestaurantList> {
  const { data, error } = await createAdminClient().rpc('admin_list_restaurants', restaurantRpcArgs(query, pageSize))
  if (error) throw error
  return restaurantListSchema.parse(data)
}
```

- [ ] **Step 4: Run them to make sure they pass**

Run: `npx vitest run tests/unit/admin-query.test.ts tests/unit/admin-csv.test.ts`
Expected: PASS (10 tests).

- [ ] **Step 5: Write the page, its skeleton and the CSV route**

`src/app/admin/(panel)/restaurants/page.tsx`:

```tsx
import type { Metadata } from 'next'
import Link from 'next/link'
import { DownloadIcon } from '@/components/icons'
import { Field, Select } from '@/components/field'
import { requireAdmin } from '@/lib/admin/auth'
import { formatDhaka, PLAN_LABEL, STATUS_LABEL } from '@/lib/admin/format'
import { loadRestaurants } from '@/lib/admin/load'
import {
  first,
  pageCount,
  parseRestaurantQuery,
  restaurantQueryString,
  RESTAURANT_SORTS,
  RESTAURANTS_PAGE_SIZE,
  SORT_LABEL,
  type SearchParams,
} from '@/lib/admin/query'
import { PLANS, RESTAURANT_STATUSES } from '@/lib/admin/schemas'
import { formatTaka } from '@/lib/money'
import { PlanChip, StatusChip } from '../chips'

export const metadata: Metadata = { title: 'Restaurants' }

const COLUMNS = [
  'Restaurant',
  'Owner',
  'Status',
  'Plan',
  'Signed up',
  'Tables',
  'Staff',
  'Orders (7 days)',
  'Revenue (30 days)',
  'Last activity',
]

export default async function RestaurantsPage({ searchParams }: { searchParams: Promise<SearchParams> }) {
  await requireAdmin()
  const params = await searchParams
  const query = parseRestaurantQuery(params)
  const list = await loadRestaurants(query)
  const pages = pageCount(list.total, RESTAURANTS_PAGE_SIZE)
  const here = (changes: Parameters<typeof restaurantQueryString>[1]) =>
    `/admin/restaurants${restaurantQueryString(query, changes)}`

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="page-title">Restaurants</h1>
          <p className="text-sm tabular-nums text-neutral-500">
            {list.total} restaurant{list.total === 1 ? '' : 's'}
          </p>
        </div>
        <a href={`/admin/restaurants/export${restaurantQueryString(query, { page: 1 })}`} className="btn-secondary">
          <DownloadIcon />
          Download CSV
        </a>
      </div>

      {first(params.deleted) === '1' && (
        <p role="status" className="rounded-lg border border-line bg-white px-4 py-3 text-sm text-neutral-700">
          Restaurant deleted. Its entries stay in the audit log.
        </p>
      )}

      <form
        method="get"
        role="search"
        aria-label="Find restaurants"
        className="card grid gap-3 p-4 sm:grid-cols-2 sm:p-6 lg:grid-cols-[minmax(0,2fr)_repeat(3,minmax(0,1fr))_auto] lg:items-end"
      >
        <Field label="Search" name="q" defaultValue={query.q} placeholder="Name, owner email or mobile number" />
        <Select
          label="Status"
          name="status"
          defaultValue={query.status ?? ''}
          options={[{ value: '', label: 'All statuses' }, ...RESTAURANT_STATUSES.map((s) => ({ value: s, label: STATUS_LABEL[s] }))]}
        />
        <Select
          label="Plan"
          name="plan"
          defaultValue={query.plan ?? ''}
          options={[{ value: '', label: 'All plans' }, ...PLANS.map((p) => ({ value: p, label: PLAN_LABEL[p] }))]}
        />
        <Select
          label="Sort by"
          name="sort"
          defaultValue={query.sort}
          options={RESTAURANT_SORTS.map((s) => ({ value: s, label: SORT_LABEL[s] }))}
        />
        <button className="btn">Apply</button>
      </form>

      <div className="card overflow-x-auto">
        <table className="w-full min-w-[960px] text-sm">
          <caption className="sr-only">
            Restaurants, page {query.page} of {pages}
          </caption>
          <thead className="bg-mist text-left text-xs font-semibold uppercase tracking-wide text-neutral-500">
            <tr>
              {COLUMNS.map((column) => (
                <th key={column} scope="col" className="px-4 py-3">
                  {column}
                </th>
              ))}
            </tr>
          </thead>
          <tbody className="divide-y divide-line">
            {list.rows.length === 0 ? (
              <tr>
                <td colSpan={COLUMNS.length} className="px-4 py-6 text-center text-neutral-500">
                  No restaurants match.
                </td>
              </tr>
            ) : (
              list.rows.map((row) => (
                <tr key={row.id}>
                  <td className="px-4 py-3">
                    <Link href={`/admin/restaurants/${row.id}`} className="font-medium text-ink hover:underline">
                      {row.name}
                    </Link>
                    <p className="text-xs text-neutral-500">{row.slug}</p>
                  </td>
                  <td className="px-4 py-3">
                    {row.ownerName ?? '—'}
                    <p className="text-xs text-neutral-500">{row.ownerEmail ?? ''}</p>
                  </td>
                  <td className="px-4 py-3">
                    <StatusChip status={row.status} />
                  </td>
                  <td className="px-4 py-3">
                    <PlanChip plan={row.plan} />
                  </td>
                  <td className="px-4 py-3 tabular-nums">{formatDhaka(row.createdAt, false)}</td>
                  <td className="px-4 py-3 tabular-nums">{row.tables}</td>
                  <td className="px-4 py-3 tabular-nums">{row.staff}</td>
                  <td className="px-4 py-3 tabular-nums">{row.orders7d}</td>
                  <td className="px-4 py-3 tabular-nums">{formatTaka(row.revenue30d)}</td>
                  <td className="px-4 py-3 tabular-nums">{formatDhaka(row.lastActivityAt)}</td>
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>

      <nav aria-label="Pages" className="flex items-center justify-between gap-3 text-sm">
        {query.page > 1 ? (
          <Link href={here({ page: query.page - 1 })} className="btn-secondary">Previous page</Link>
        ) : (
          <span />
        )}
        <span className="tabular-nums text-neutral-600">
          Page {Math.min(query.page, pages)} of {pages}
        </span>
        {query.page < pages ? (
          <Link href={here({ page: query.page + 1 })} className="btn-secondary">Next page</Link>
        ) : (
          <span />
        )}
      </nav>
    </div>
  )
}
```

`src/app/admin/(panel)/restaurants/loading.tsx`:

```tsx
import { Bone, LoadingShell } from '@/components/skeleton'

export default function RestaurantsLoading() {
  return (
    <LoadingShell className="space-y-6">
      <Bone className="h-8 w-48" />
      <div className="card grid gap-3 p-4 sm:grid-cols-4 sm:p-6">
        {[0, 1, 2, 3].map((i) => (
          <Bone key={i} className="h-10 w-full" />
        ))}
      </div>
      <div className="card space-y-3 p-4">
        {Array.from({ length: 8 }, (_, i) => (
          <Bone key={i} className="h-9 w-full" />
        ))}
      </div>
    </LoadingShell>
  )
}
```

`src/app/admin/(panel)/restaurants/export/route.ts`:

```ts
import { checkAdmin } from '@/lib/admin/auth'
import { csvFilename, toCsv } from '@/lib/admin/csv'
import { PLAN_LABEL, STATUS_LABEL } from '@/lib/admin/format'
import { loadRestaurants } from '@/lib/admin/load'
import { EXPORT_LIMIT, parseRestaurantQuery } from '@/lib/admin/query'
import { takaAmount } from '@/lib/money'

/** The restaurant list as CSV: same search, filters and sort, first 5000 rows. Admins only; others get a 404. */
export async function GET(request: Request): Promise<Response> {
  const gate = await checkAdmin()
  if (!gate.ok) return new Response('Not found', { status: 404 })
  const query = parseRestaurantQuery(Object.fromEntries(new URL(request.url).searchParams))
  const list = await loadRestaurants({ ...query, page: 1 }, EXPORT_LIMIT)
  const csv = toCsv(
    [
      'Restaurant',
      'Web address',
      'Owner',
      'Owner email',
      'Status',
      'Plan',
      'Signed up',
      'Tables',
      'Staff',
      'Orders (7 days)',
      'Revenue 30 days (BDT)',
      'Last activity',
    ],
    list.rows.map((row) => [
      row.name,
      row.slug,
      row.ownerName,
      row.ownerEmail,
      STATUS_LABEL[row.status],
      PLAN_LABEL[row.plan],
      row.createdAt,
      row.tables,
      row.staff,
      row.orders7d,
      takaAmount(row.revenue30d),
      row.lastActivityAt,
    ]),
  )
  return new Response(csv, {
    headers: {
      'Content-Type': 'text/csv; charset=utf-8',
      'Content-Disposition': `attachment; filename="${csvFilename('restaurants')}"`,
      'Cache-Control': 'no-store',
    },
  })
}
```

- [ ] **Step 6: Type-check, lint, build and look at it**

Run: `npm test && npx tsc --noEmit && npm run lint && npm run build`
Expected: unit PASS (baseline + 95); the build lists `/admin/restaurants` and `/admin/restaurants/export` as dynamic. With `npm run dev`, log in as an admin (Task 8's flow) and open `/admin/restaurants`: search a restaurant from the e2e runs, filter **Suspended**, sort **Name (A–Z)**, page with **Next page**, and download the CSV (opens in a spreadsheet with ৳-free numbers and Bangla names intact). The e2e coverage comes in Task 11 (search, open, CSV for admins only).

- [ ] **Step 7: Commit**

```bash
git add src/lib/admin/query.ts src/lib/admin/csv.ts src/lib/admin/load.ts "src/app/admin/(panel)/restaurants/page.tsx" "src/app/admin/(panel)/restaurants/loading.tsx" "src/app/admin/(panel)/restaurants/export/route.ts" tests/unit/admin-query.test.ts tests/unit/admin-csv.test.ts
git commit -m "feat: add the admin restaurant list with search, filters, sorting, pages and CSV export" -m "Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
```

---
### Task 10: Account actions on a restaurant — the server actions

The server side of every restaurant-level control: suspend/reactivate/close/reopen, edit profile, plan and limits, feature switches, internal notes, sign everyone out, and delete permanently (files, then logins, then the restaurant). Each checks the admin's role first (`adminFor`), validates the form, calls one write RPC and refreshes the admin screens. The forms come in Task 11.

**Files:**
- Create: `src/app/admin/(panel)/restaurants/[id]/actions.ts`
- Create: `src/lib/admin/storage.ts`
- Modify: `src/lib/admin/schemas.ts` (+ `deletePlanSchema`)
- Test: `tests/unit/admin-restaurant-actions.test.ts`, `tests/unit/admin-storage.test.ts`

**Interfaces:**
- Consumes: write RPCs (Task 5); `adminFor`, `requestIp` (Task 6); `reasonSchema`, `profileFormSchema`, `limitsFormSchema`, `limitFields`, `featuresFormSchema`, `noteFormSchema`, `deleteFormSchema`, `checkbox` (Task 6); `adminRpcFailure` (Task 5); `RESTAURANT_STATUSES` (Task 4); `MENU_IMAGES_BUCKET` (`src/lib/images.ts`); `parseId`, `fail`; `formFields`, `formValues`, `firstIssue`, `FormState`.
- Produces (all `(…bound args, _prev: FormState, form: FormData) => Promise<FormState>`):
  - `setRestaurantStatus(restaurantId, status: RestaurantStatus, …)` — messages `Restaurant suspended.`, `Restaurant is active again.`, `Account closed.`
  - `updateRestaurantProfile(restaurantId, …)` (fields `name`, `slug`, `ownerName`, `reason`) — `Profile saved.`
  - `setRestaurantLimits(restaurantId, …)` (fields `plan`, `maxTables`, `maxStaff`, `maxDishes`, `storageMb`, `aiImportsPerMonth`, `reason`) — `Plan and limits saved.`
  - `setRestaurantFeatures(restaurantId, …)` (checkboxes `aiImportEnabled`, `orderingLocked`, `reason`) — `Feature switches saved.`
  - `addNote(restaurantId, …)` (field `body`; owner and support) — `Note added.`
  - `signOutRestaurant(restaurantId, …)` — `Signed out <n> session(s).`
  - `deleteRestaurant(restaurantId, …)` (fields `confirmName`, `reason`) — on success redirects to `/admin/restaurants?deleted=1`.
  - `src/lib/admin/storage.ts` (server-only): `removeStorageObjects(admin, paths: string[]): Promise<{ ok: boolean; removed: number }>` (batches of 100).
  - `deletePlanSchema` → `{ userIds: string[]; objects: string[] }`.

- [ ] **Step 1: Write the failing unit tests**

`tests/unit/admin-restaurant-actions.test.ts`:

```ts
import { describe, it, expect, vi, beforeEach } from 'vitest'

class Redirect extends Error {
  constructor(public url: string) {
    super(`NEXT_REDIRECT ${url}`)
  }
}

type RpcResult = { data?: unknown; error?: { code?: string; message: string; details?: string } | null }

const state = vi.hoisted(() => ({
  role: 'owner' as 'owner' | 'support',
  rpc: [] as { fn: string; args: Record<string, unknown> }[],
  results: {} as Record<string, RpcResult>,
  revalidated: [] as string[],
  deletedUsers: [] as string[],
  removed: [] as string[][],
}))

vi.mock('server-only', () => ({}))
vi.mock('next/cache', () => ({
  revalidatePath: (path: string) => {
    state.revalidated.push(path)
  },
}))
vi.mock('next/navigation', () => ({
  redirect: (url: string) => {
    throw new Redirect(url)
  },
}))
vi.mock('@/lib/admin/auth', async () => {
  const { can, OWNER_ONLY_MESSAGE } = await vi.importActual<typeof import('@/lib/admin/permissions')>('@/lib/admin/permissions')
  return {
    adminFor: async (action: Parameters<typeof can>[1]) =>
      can(state.role, action)
        ? { ok: true, admin: { userId: 'a1', email: 'olive@example.com', role: state.role, aal: 'aal2', startedAt: 0 } }
        : { ok: false, error: OWNER_ONLY_MESSAGE },
    requestIp: async () => '203.0.113.5',
  }
})
vi.mock('@/lib/supabase/admin', () => ({
  createAdminClient: () => ({
    rpc: async (fn: string, args: Record<string, unknown>) => {
      state.rpc.push({ fn, args })
      const result = state.results[fn] ?? {}
      return { data: result.data ?? null, error: result.error ?? null }
    },
    auth: {
      admin: {
        deleteUser: async (id: string) => {
          state.deletedUsers.push(id)
          return { data: null, error: null }
        },
      },
    },
    storage: {
      from: () => ({
        remove: async (paths: string[]) => {
          state.removed.push(paths)
          return { data: [], error: null }
        },
      }),
    },
  }),
}))

import {
  addNote,
  deleteRestaurant,
  setRestaurantFeatures,
  setRestaurantLimits,
  setRestaurantStatus,
  signOutRestaurant,
} from '@/app/admin/(panel)/restaurants/[id]/actions'
import { OWNER_ONLY_MESSAGE } from '@/lib/admin/permissions'

const RID = '0b0b0b0b-0000-4000-8000-000000000001'

function form(fields: Record<string, string>) {
  const data = new FormData()
  for (const [key, value] of Object.entries(fields)) data.set(key, value)
  return data
}

async function redirectTarget(p: Promise<unknown>) {
  try {
    await p
  } catch (e) {
    if (e instanceof Redirect) return e.url
    throw e
  }
  return null
}

beforeEach(() => {
  state.role = 'owner'
  state.rpc = []
  state.results = {}
  state.revalidated = []
  state.deletedUsers = []
  state.removed = []
  vi.spyOn(console, 'error').mockImplementation(() => {})
})

describe('restaurant account actions', () => {
  it('refuses a support admin before touching the database', async () => {
    state.role = 'support'
    expect(await setRestaurantStatus(RID, 'suspended', {}, form({ reason: 'Payment overdue' }))).toEqual({
      error: OWNER_ONLY_MESSAGE,
    })
    expect(state.rpc).toEqual([])
  })

  it('asks for a reason', async () => {
    expect(await setRestaurantStatus(RID, 'suspended', {}, form({ reason: 'x' }))).toEqual({
      error: 'Give a reason of at least 3 characters',
      values: { reason: 'x' },
    })
    expect(state.rpc).toEqual([])
  })

  it('refuses a restaurant id that is not a UUID', async () => {
    expect(await setRestaurantStatus('nope', 'suspended', {}, form({ reason: 'Payment overdue' }))).toEqual({
      error: 'Restaurant not found. It may have been deleted.',
    })
  })

  it('suspends with the admin, the reason and the IP, and refreshes the admin screens', async () => {
    expect(await setRestaurantStatus(RID, 'suspended', {}, form({ reason: '  Payment overdue ' }))).toEqual({
      message: 'Restaurant suspended.',
    })
    expect(state.rpc).toEqual([
      {
        fn: 'admin_set_restaurant_status',
        args: { p_admin_id: 'a1', p_restaurant_id: RID, p_status: 'suspended', p_reason: 'Payment overdue', p_ip: '203.0.113.5' },
      },
    ])
    expect(state.revalidated).toEqual([`/admin/restaurants/${RID}`, '/admin/restaurants', '/admin'])
  })

  it('explains a refusal from the database and keeps what was typed', async () => {
    state.results.admin_set_restaurant_status = { error: { code: 'P0001', message: 'status_unchanged' } }
    expect(await setRestaurantStatus(RID, 'suspended', {}, form({ reason: 'Again' }))).toEqual({
      error: 'The restaurant already has that status.',
      values: { reason: 'Again' },
    })
  })

  it('sets the plan and limits from the form', async () => {
    const fields = { plan: 'pro', maxTables: '50', maxStaff: '20', maxDishes: '300', storageMb: '500', aiImportsPerMonth: '10', reason: 'Upgrade to Pro' }
    expect(await setRestaurantLimits(RID, {}, form(fields))).toEqual({ message: 'Plan and limits saved.' })
    expect(state.rpc[0]).toEqual({
      fn: 'admin_set_restaurant_limits',
      args: {
        p_admin_id: 'a1',
        p_restaurant_id: RID,
        p_plan: 'pro',
        p_max_tables: 50,
        p_max_staff: 20,
        p_max_dishes: 300,
        p_storage_mb: 500,
        p_ai_imports_per_month: 10,
        p_reason: 'Upgrade to Pro',
        p_ip: '203.0.113.5',
      },
    })
  })

  it('reads the feature switches as checkboxes', async () => {
    expect(await setRestaurantFeatures(RID, {}, form({ orderingLocked: 'on', reason: 'Spam orders' }))).toEqual({
      message: 'Feature switches saved.',
    })
    expect(state.rpc[0].args).toMatchObject({ p_ai_import_enabled: false, p_ordering_locked: true })
  })

  it('lets a support admin add a note', async () => {
    state.role = 'support'
    expect(await addNote(RID, {}, form({ body: 'Owner called about QR cards' }))).toEqual({ message: 'Note added.' })
    expect(state.rpc[0]).toMatchObject({ fn: 'admin_add_note', args: { p_body: 'Owner called about QR cards' } })
  })

  it('reports how many sessions were signed out', async () => {
    state.results.admin_sign_out_restaurant = { data: 3 }
    expect(await signOutRestaurant(RID, {}, form({ reason: 'Shared password' }))).toEqual({ message: 'Signed out 3 sessions.' })
  })

  it('stops a delete when the typed name does not match', async () => {
    state.results.admin_begin_restaurant_delete = { error: { code: 'P0001', message: 'confirm_name_mismatch' } }
    expect(await deleteRestaurant(RID, {}, form({ confirmName: 'Wrong', reason: 'Owner asked' }))).toEqual({
      error: "That doesn't match the restaurant's name. Type it exactly as shown.",
      values: { confirmName: 'Wrong', reason: 'Owner asked' },
    })
    expect(state.deletedUsers).toEqual([])
  })

  it('deletes files, then logins, then the restaurant', async () => {
    state.results.admin_begin_restaurant_delete = {
      data: { userIds: ['u1', 'u2'], objects: [`${RID}/logo/a.png`, `${RID}/items/b.jpg`] },
    }
    expect(await redirectTarget(deleteRestaurant(RID, {}, form({ confirmName: 'Dhaka Diner', reason: 'Owner asked' })))).toBe(
      '/admin/restaurants?deleted=1',
    )
    expect(state.removed).toEqual([[`${RID}/logo/a.png`, `${RID}/items/b.jpg`]])
    expect(state.deletedUsers).toEqual(['u1', 'u2'])
    expect(state.rpc.map((call) => call.fn)).toEqual(['admin_begin_restaurant_delete', 'admin_finish_restaurant_delete'])
  })
})
```

`tests/unit/admin-storage.test.ts`:

```ts
import { describe, it, expect, vi } from 'vitest'

vi.mock('server-only', () => ({}))

import { removeStorageObjects } from '@/lib/admin/storage'

function client(failOnCall?: number) {
  const calls: string[][] = []
  const admin = {
    storage: {
      from: () => ({
        remove: async (paths: string[]) => {
          calls.push(paths)
          return calls.length === failOnCall ? { data: null, error: { message: 'boom' } } : { data: [], error: null }
        },
      }),
    },
  }
  return { admin: admin as unknown as Parameters<typeof removeStorageObjects>[0], calls }
}

describe('removeStorageObjects', () => {
  it('removes in batches of 100', async () => {
    const { admin, calls } = client()
    const paths = Array.from({ length: 250 }, (_, i) => `r/items/${i}.png`)
    expect(await removeStorageObjects(admin, paths)).toEqual({ ok: true, removed: 250 })
    expect(calls.map((batch) => batch.length)).toEqual([100, 100, 50])
  })

  it('stops at the first failure and says how many went', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {})
    const { admin } = client(2)
    const paths = Array.from({ length: 250 }, (_, i) => `r/items/${i}.png`)
    expect(await removeStorageObjects(admin, paths)).toEqual({ ok: false, removed: 100 })
  })
})
```

- [ ] **Step 2: Run them to make sure they fail**

Run: `npx vitest run tests/unit/admin-restaurant-actions.test.ts tests/unit/admin-storage.test.ts`
Expected: FAIL — the actions module and `@/lib/admin/storage` do not resolve.

- [ ] **Step 3: Implement the storage helper and the delete plan schema**

`src/lib/admin/storage.ts`:

```ts
import 'server-only'
import type { createAdminClient } from '@/lib/supabase/admin'
import { MENU_IMAGES_BUCKET } from '@/lib/images'

type AdminClient = ReturnType<typeof createAdminClient>

/**
 * Removes menu-images objects in batches of 100 through the Storage API (hosted Supabase refuses direct deletes
 * from storage.objects). Stops at the first failed batch.
 */
export async function removeStorageObjects(admin: AdminClient, paths: string[]): Promise<{ ok: boolean; removed: number }> {
  let removed = 0
  for (let i = 0; i < paths.length; i += 100) {
    const batch = paths.slice(i, i + 100)
    const { error } = await admin.storage.from(MENU_IMAGES_BUCKET).remove(batch)
    if (error) {
      console.error('storage remove failed', error.message)
      return { ok: false, removed }
    }
    removed += batch.length
  }
  return { ok: true, removed }
}
```

Append to `src/lib/admin/schemas.ts`:

```ts
/** admin_begin_restaurant_delete(): what the server removes before the restaurant row goes. */
export const deletePlanSchema = z.object({ userIds: z.array(z.string()), objects: z.array(z.string()) })
```

- [ ] **Step 4: Write the actions**

`src/app/admin/(panel)/restaurants/[id]/actions.ts`:

```ts
'use server'

import { redirect } from 'next/navigation'
import { revalidatePath } from 'next/cache'
import { createAdminClient } from '@/lib/supabase/admin'
import { adminFor, requestIp } from '@/lib/admin/auth'
import { adminRpcFailure } from '@/lib/admin/errors'
import {
  checkbox,
  deleteFormSchema,
  featuresFormSchema,
  limitFields,
  limitsFormSchema,
  noteFormSchema,
  profileFormSchema,
  reasonSchema,
} from '@/lib/admin/forms'
import { deletePlanSchema, RESTAURANT_STATUSES, type RestaurantStatus } from '@/lib/admin/schemas'
import { removeStorageObjects } from '@/lib/admin/storage'
import { fail, parseId } from '@/lib/actions'
import { firstIssue, formFields, formValues, type FormState } from '@/lib/forms'

const NOT_FOUND = 'Restaurant not found. It may have been deleted.'

const STATUS_DONE: Record<RestaurantStatus, string> = {
  active: 'Restaurant is active again.',
  suspended: 'Restaurant suspended.',
  closed: 'Account closed.',
}

/** Every admin screen that shows this restaurant. */
function refresh(restaurantId: string) {
  revalidatePath(`/admin/restaurants/${restaurantId}`)
  revalidatePath('/admin/restaurants')
  revalidatePath('/admin')
}

// useActionState passes (prev, formData) after the bound arguments; prev is unused (and, coming before the used
// form argument, needs no lint exception).

export async function setRestaurantStatus(restaurantId: string, status: RestaurantStatus, _prev: FormState, form: FormData): Promise<FormState> {
  const gate = await adminFor('change_status')
  if (!gate.ok) return { error: gate.error }
  const id = parseId(restaurantId)
  if (!id || !RESTAURANT_STATUSES.includes(status)) return { error: NOT_FOUND }
  const reason = reasonSchema.safeParse(form.get('reason') ?? '')
  if (!reason.success) return { error: firstIssue(reason.error), values: formValues(form) }
  const { error } = await createAdminClient().rpc('admin_set_restaurant_status', {
    p_admin_id: gate.admin.userId,
    p_restaurant_id: id,
    p_status: status,
    p_reason: reason.data,
    p_ip: await requestIp(),
  })
  if (error) return { error: adminRpcFailure('admin_set_restaurant_status', error), values: formValues(form) }
  refresh(id)
  return { message: STATUS_DONE[status] }
}

export async function updateRestaurantProfile(restaurantId: string, _prev: FormState, form: FormData): Promise<FormState> {
  const gate = await adminFor('edit_profile')
  if (!gate.ok) return { error: gate.error }
  const id = parseId(restaurantId)
  if (!id) return { error: NOT_FOUND }
  const parsed = profileFormSchema.safeParse(formFields(form, ['name', 'slug', 'ownerName', 'reason']))
  if (!parsed.success) return { error: firstIssue(parsed.error), values: formValues(form) }
  const { error } = await createAdminClient().rpc('admin_update_restaurant_profile', {
    p_admin_id: gate.admin.userId,
    p_restaurant_id: id,
    p_name: parsed.data.name,
    p_slug: parsed.data.slug,
    p_owner_name: parsed.data.ownerName,
    p_reason: parsed.data.reason,
    p_ip: await requestIp(),
  })
  if (error) return { error: adminRpcFailure('admin_update_restaurant_profile', error), values: formValues(form) }
  refresh(id)
  return { message: 'Profile saved.' }
}

export async function setRestaurantLimits(restaurantId: string, _prev: FormState, form: FormData): Promise<FormState> {
  const gate = await adminFor('set_limits')
  if (!gate.ok) return { error: gate.error }
  const id = parseId(restaurantId)
  if (!id) return { error: NOT_FOUND }
  const parsed = limitsFormSchema.safeParse({ plan: form.get('plan') ?? '', ...limitFields(form), reason: form.get('reason') ?? '' })
  if (!parsed.success) return { error: firstIssue(parsed.error), values: formValues(form) }
  const l = parsed.data
  const { error } = await createAdminClient().rpc('admin_set_restaurant_limits', {
    p_admin_id: gate.admin.userId,
    p_restaurant_id: id,
    p_plan: l.plan,
    p_max_tables: l.maxTables,
    p_max_staff: l.maxStaff,
    p_max_dishes: l.maxDishes,
    p_storage_mb: l.storageMb,
    p_ai_imports_per_month: l.aiImportsPerMonth,
    p_reason: l.reason,
    p_ip: await requestIp(),
  })
  if (error) return { error: adminRpcFailure('admin_set_restaurant_limits', error), values: formValues(form) }
  refresh(id)
  return { message: 'Plan and limits saved.' }
}

export async function setRestaurantFeatures(restaurantId: string, _prev: FormState, form: FormData): Promise<FormState> {
  const gate = await adminFor('set_features')
  if (!gate.ok) return { error: gate.error }
  const id = parseId(restaurantId)
  if (!id) return { error: NOT_FOUND }
  const parsed = featuresFormSchema.safeParse({
    aiImportEnabled: checkbox(form, 'aiImportEnabled'),
    orderingLocked: checkbox(form, 'orderingLocked'),
    reason: form.get('reason') ?? '',
  })
  if (!parsed.success) return { error: firstIssue(parsed.error), values: formValues(form) }
  const { error } = await createAdminClient().rpc('admin_set_restaurant_features', {
    p_admin_id: gate.admin.userId,
    p_restaurant_id: id,
    p_ai_import_enabled: parsed.data.aiImportEnabled,
    p_ordering_locked: parsed.data.orderingLocked,
    p_reason: parsed.data.reason,
    p_ip: await requestIp(),
  })
  if (error) return { error: adminRpcFailure('admin_set_restaurant_features', error), values: formValues(form) }
  refresh(id)
  return { message: 'Feature switches saved.' }
}

export async function addNote(restaurantId: string, _prev: FormState, form: FormData): Promise<FormState> {
  const gate = await adminFor('add_note')
  if (!gate.ok) return { error: gate.error }
  const id = parseId(restaurantId)
  if (!id) return { error: NOT_FOUND }
  const parsed = noteFormSchema.safeParse({ body: form.get('body') ?? '' })
  if (!parsed.success) return { error: firstIssue(parsed.error), values: formValues(form) }
  const { error } = await createAdminClient().rpc('admin_add_note', {
    p_admin_id: gate.admin.userId,
    p_restaurant_id: id,
    p_body: parsed.data.body,
    p_ip: await requestIp(),
  })
  if (error) return { error: adminRpcFailure('admin_add_note', error), values: formValues(form) }
  revalidatePath(`/admin/restaurants/${id}`)
  return { message: 'Note added.' }
}

export async function signOutRestaurant(restaurantId: string, _prev: FormState, form: FormData): Promise<FormState> {
  const gate = await adminFor('sign_out_restaurant')
  if (!gate.ok) return { error: gate.error }
  const id = parseId(restaurantId)
  if (!id) return { error: NOT_FOUND }
  const reason = reasonSchema.safeParse(form.get('reason') ?? '')
  if (!reason.success) return { error: firstIssue(reason.error), values: formValues(form) }
  const { data, error } = await createAdminClient().rpc('admin_sign_out_restaurant', {
    p_admin_id: gate.admin.userId,
    p_restaurant_id: id,
    p_reason: reason.data,
    p_ip: await requestIp(),
  })
  if (error) return { error: adminRpcFailure('admin_sign_out_restaurant', error), values: formValues(form) }
  refresh(id)
  const sessions = typeof data === 'number' ? data : 0
  return { message: `Signed out ${sessions} session${sessions === 1 ? '' : 's'}.` }
}

/**
 * Delete permanently (closed accounts only, exact name typed): step 1 checks and logs, then the restaurant's files
 * and staff logins are removed through the Storage and Auth APIs, then step 2 deletes the restaurant (everything
 * else cascades). A failure part-way leaves a closed restaurant that can be deleted again.
 */
export async function deleteRestaurant(restaurantId: string, _prev: FormState, form: FormData): Promise<FormState> {
  const gate = await adminFor('delete_restaurant')
  if (!gate.ok) return { error: gate.error }
  const id = parseId(restaurantId)
  if (!id) return { error: NOT_FOUND }
  const parsed = deleteFormSchema.safeParse(formFields(form, ['confirmName', 'reason']))
  if (!parsed.success) return { error: firstIssue(parsed.error), values: formValues(form) }
  const admin = createAdminClient()
  const ip = await requestIp()

  const { data, error } = await admin.rpc('admin_begin_restaurant_delete', {
    p_admin_id: gate.admin.userId,
    p_restaurant_id: id,
    p_confirm_name: parsed.data.confirmName,
    p_reason: parsed.data.reason,
    p_ip: ip,
  })
  if (error) return { error: adminRpcFailure('admin_begin_restaurant_delete', error), values: formValues(form) }
  const plan = deletePlanSchema.safeParse(data)
  if (!plan.success) return { error: fail('admin_begin_restaurant_delete', { message: 'unexpected result' }) }

  const files = await removeStorageObjects(admin, plan.data.objects)
  if (!files.ok) return { error: 'Some of its photos could not be removed. Nothing else was deleted yet; try again.' }
  for (const userId of plan.data.userIds) {
    const { error: userError } = await admin.auth.admin.deleteUser(userId)
    if (userError && userError.code !== 'user_not_found') return { error: fail('deleteUser', userError) }
  }

  const { error: finishError } = await admin.rpc('admin_finish_restaurant_delete', {
    p_admin_id: gate.admin.userId,
    p_restaurant_id: id,
    p_reason: parsed.data.reason,
    p_ip: ip,
  })
  if (finishError) return { error: adminRpcFailure('admin_finish_restaurant_delete', finishError) }
  revalidatePath('/admin/restaurants')
  revalidatePath('/admin')
  redirect('/admin/restaurants?deleted=1')
}
```

- [ ] **Step 5: Run the tests, type-check and lint**

Run: `npm test && npx tsc --noEmit && npm run lint`
Expected: PASS (baseline + 108 unit tests); no errors.

- [ ] **Step 6: Commit**

```bash
git add "src/app/admin/(panel)/restaurants/[id]/actions.ts" src/lib/admin/storage.ts src/lib/admin/schemas.ts tests/unit/admin-restaurant-actions.test.ts tests/unit/admin-storage.test.ts
git commit -m "feat: add admin server actions to suspend, close, delete, edit, limit, switch and sign out a restaurant" -m "Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
```

---
### Task 11: Restaurant detail page with its account controls

`/admin/restaurants/[id]` shows everything about one client — profile and owner, settings, usage against limits, staff (masked mobile numbers, last sign-in, push), tables and menu summary, today's numbers and recent orders, internal notes and its slice of the audit log — and, for owner admins, the controls from Task 10. Support admins see the same page without the owner-only controls. The e2e spec proves suspension locks staff and customers out and reactivation lets them back, that limits reach the manager, and that support cannot change the account.

**Files:**
- Create: `src/lib/admin/usage.ts`
- Create: `src/app/admin/(panel)/admin-action-form.tsx`
- Create: `src/app/admin/(panel)/restaurants/[id]/page.tsx`, `account-actions.tsx`, `staff-table.tsx`, `loading.tsx`
- Create: `e2e/admin-restaurants.spec.ts`
- Test: `tests/unit/admin-usage.test.ts`

**Interfaces:**
- Consumes: `loadRestaurantDetail`, `RestaurantDetail`, `StaffMember`, `Limits`, `PLANS` (Task 4); `requireAdmin` (Task 6); `can`, `AdminRole` (Task 6); Task 10's actions; `formatDhaka`, `maskPhone`, `formatBytes`, `LIMIT_LABEL`, `STATUS_LABEL`, `PLAN_LABEL`, `auditActionLabel`, `describeChange` (Task 8); `StatusChip`, `PlanChip` (Task 8); `pushStatusLabel` (`src/lib/push/status.ts`); `STAFF_STATUS_LABEL` (`src/lib/orders/status.ts`); `publicImageUrl`; `formatTaka`; `Field`, `TextArea`, `Select`, `Checkbox`; e2e `signUpManager`, `addFirstTable`, `openStaffSession`, admin helpers (Task 8).
- Produces:
  - `usage.ts`: `type UsageRow = { kind: LimitKind; label: string; used: string; max: string; percent: number }`, `usageRows(usage, limits): UsageRow[]`, `usageTone(percent: number): string`.
  - `AdminActionForm({ label, action, tone?, confirm?, reason?, description?, children? })` with `type AdminFormState = FormState & { tempPassword?: string }` — a form named `label`, an optional **Reason** textarea, `FormMessage`, an optional read-only **Temporary password**, and a button named `label`.
  - Page: h1 = restaurant name; `data-testid="restaurant-status"` chip; links **Audit log for this restaurant**, **All restaurants**; regions **Profile**, **Usage and limits**, **Staff**, **Tables and menu**, **Orders**, **Internal notes** (form **Add note**: **Note**), **Recent admin activity**; aside **Account actions** with (owner admins) forms **Suspend restaurant** / **Reactivate restaurant** / **Close account** / **Reopen account** / **Delete permanently** (field **Type the restaurant name to confirm**), **Save plan and limits** (**Plan**, **Max tables**, **Max staff**, **Max dishes**, **Storage (MB)**, **AI imports per month**), **Save feature switches** (**AI menu import**, **Pause ordering (the manager can't resume it)**), **Save profile** (**Restaurant name**, **Web address**, **Owner name**), **Sign out all users**; for support admins the text "Only owner admins can suspend, close, delete, edit or change limits."
  - `StaffTable({ staff })` (read-only here; Task 12 adds the per-person actions).

- [ ] **Step 1: Write the failing unit test**

`tests/unit/admin-usage.test.ts`:

```ts
import { describe, it, expect } from 'vitest'
import { usageRows, usageTone } from '@/lib/admin/usage'

describe('usageRows', () => {
  it('lists tables, staff, dishes and storage against the limits', () => {
    expect(
      usageRows(
        { tables: 27, staff: 3, dishes: 250, storageBytes: 50 * 1048576 },
        { maxTables: 30, maxStaff: 15, maxDishes: 200, storageMb: 100, aiImportsPerMonth: 5 },
      ),
    ).toEqual([
      { kind: 'tables', label: 'Tables', used: '27', max: '30', percent: 90 },
      { kind: 'staff', label: 'Staff', used: '3', max: '15', percent: 20 },
      { kind: 'dishes', label: 'Dishes', used: '250', max: '200', percent: 100 },
      { kind: 'storage', label: 'Photo storage', used: '50.0 MB', max: '100.0 MB', percent: 50 },
    ])
  })

  it('colours usage: emerald, amber from 80 %, red at the limit', () => {
    expect(usageTone(79)).toBe('bg-brand')
    expect(usageTone(80)).toBe('bg-amber-500')
    expect(usageTone(100)).toBe('bg-red-600')
  })
})
```

- [ ] **Step 2: Run it to make sure it fails**

Run: `npx vitest run tests/unit/admin-usage.test.ts`
Expected: FAIL — `@/lib/admin/usage` does not resolve.

- [ ] **Step 3: Implement it**

`src/lib/admin/usage.ts`:

```ts
import { formatBytes, LIMIT_LABEL } from './format'
import type { LimitKind, Limits, RestaurantDetail } from './schemas'

export type UsageRow = { kind: LimitKind; label: string; used: string; max: string; percent: number }

function row(kind: LimitKind, used: number, max: number, show: (n: number) => string): UsageRow {
  const percent = max > 0 ? Math.min(100, Math.round((used / max) * 100)) : 100
  return { kind, label: LIMIT_LABEL[kind], used: show(used), max: show(max), percent }
}

/** What a restaurant uses against each limit (storage in MB; capped at 100 % for the bar). */
export function usageRows(usage: RestaurantDetail['usage'], limits: Limits): UsageRow[] {
  return [
    row('tables', usage.tables, limits.maxTables, String),
    row('staff', usage.staff, limits.maxStaff, String),
    row('dishes', usage.dishes, limits.maxDishes, String),
    row('storage', usage.storageBytes, limits.storageMb * 1048576, formatBytes),
  ]
}

export function usageTone(percent: number): string {
  if (percent >= 100) return 'bg-red-600'
  if (percent >= 80) return 'bg-amber-500'
  return 'bg-brand'
}
```

Run: `npx vitest run tests/unit/admin-usage.test.ts` — Expected: PASS (2 tests).

- [ ] **Step 4: Write the shared action form**

`src/app/admin/(panel)/admin-action-form.tsx`:

```tsx
'use client'

import { useActionState } from 'react'
import { TextArea } from '@/components/field'
import { FormMessage } from '@/components/form-message'
import { formKey, type FormState } from '@/lib/forms'

export type AdminFormState = FormState & { tempPassword?: string }

const BUTTON = { action: 'btn-action', danger: 'btn-danger', primary: 'btn', secondary: 'btn-secondary' } as const

type Props = {
  /** The form's accessible name and its button's text. */
  label: string
  action: (prev: AdminFormState, form: FormData) => Promise<AdminFormState>
  tone?: keyof typeof BUTTON
  /** Asked with the browser's confirm dialog before anything is sent. */
  confirm?: string
  /** Most actions ask why (it goes into the audit log); notes do not. */
  reason?: boolean
  description?: string
  children?: React.ReactNode
}

/**
 * One admin action: optional extra fields, a reason, a result message and one button. After a failure the form
 * shows the typed reason again; the extra fields return to the values the page was rendered with.
 */
export function AdminActionForm({ label, action, tone = 'secondary', confirm, reason = true, description, children }: Props) {
  const [state, formAction, pending] = useActionState<AdminFormState, FormData>(action, {})
  return (
    <form
      key={formKey(state)}
      action={formAction}
      aria-label={label}
      className="space-y-3"
      onSubmit={(event) => {
        if (confirm && !window.confirm(confirm)) event.preventDefault()
      }}
    >
      {description && <p className="text-sm text-neutral-500">{description}</p>}
      {children}
      {reason && (
        <TextArea
          label="Reason"
          name="reason"
          rows={2}
          required
          minLength={3}
          maxLength={500}
          placeholder="Why? This goes into the audit log."
          defaultValue={state.values?.reason ?? ''}
        />
      )}
      <FormMessage state={state} />
      {state.tempPassword && (
        <label className="block">
          <span className="mb-1.5 block text-sm font-medium text-neutral-700">Temporary password</span>
          <input readOnly value={state.tempPassword} className="input font-mono tracking-wider" />
        </label>
      )}
      <button disabled={pending} className={BUTTON[tone]}>{label}</button>
    </form>
  )
}
```

- [ ] **Step 5: Write the detail page**

`src/app/admin/(panel)/restaurants/[id]/staff-table.tsx`:

```tsx
import { formatDhaka, maskPhone } from '@/lib/admin/format'
import type { StaffMember } from '@/lib/admin/schemas'
import { pushStatusLabel } from '@/lib/push/status'

export const ROLE_LABEL: Record<StaffMember['role'], string> = { manager: 'Manager', kitchen: 'Kitchen', waiter: 'Waiter' }

/** The restaurant's staff: masked numbers (enough to recognise on a call), status, last sign-in and push. */
export function StaffTable({ staff }: { staff: StaffMember[] }) {
  return (
    <div className="overflow-x-auto">
      <table className="w-full min-w-[720px] text-sm">
        <thead className="bg-mist text-left text-xs font-semibold uppercase tracking-wide text-neutral-500">
          <tr>
            <th scope="col" className="px-4 py-3">Name</th>
            <th scope="col" className="px-4 py-3">Role</th>
            <th scope="col" className="px-4 py-3">Mobile</th>
            <th scope="col" className="px-4 py-3">Status</th>
            <th scope="col" className="px-4 py-3">Last sign-in</th>
            <th scope="col" className="px-4 py-3">Push</th>
          </tr>
        </thead>
        <tbody className="divide-y divide-line">
          {staff.map((member) => (
            <tr key={member.id}>
              <th scope="row" className="px-4 py-3 text-left font-medium text-ink">{member.name}</th>
              <td className="px-4 py-3">
                {ROLE_LABEL[member.role]}
                {member.isOwner && ' · owner'}
              </td>
              <td className="px-4 py-3 tabular-nums">{member.isOwner ? 'Email login' : maskPhone(member.phone)}</td>
              <td className="px-4 py-3">
                <span className={`chip ${member.active ? 'bg-brand-tint text-brand-strong' : 'bg-mist text-neutral-500'}`}>
                  {member.active ? 'Active' : 'Deactivated'}
                </span>
                {member.mustChangePassword && <span className="chip ml-1 bg-amber-50 text-amber-800">Temporary password</span>}
              </td>
              <td className="px-4 py-3 tabular-nums">{formatDhaka(member.lastSignInAt)}</td>
              <td className="px-4 py-3">{pushStatusLabel(member.pushDevices)}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  )
}
```

`src/app/admin/(panel)/restaurants/[id]/account-actions.tsx`:

```tsx
import { Checkbox, Field, Select } from '@/components/field'
import { PLAN_LABEL } from '@/lib/admin/format'
import { can, type AdminRole } from '@/lib/admin/permissions'
import { PLANS, type RestaurantDetail } from '@/lib/admin/schemas'
import { AdminActionForm } from '../../admin-action-form'
import {
  deleteRestaurant,
  setRestaurantFeatures,
  setRestaurantLimits,
  setRestaurantStatus,
  signOutRestaurant,
  updateRestaurantProfile,
} from './actions'

const CARD = 'card space-y-4 p-4 sm:p-6'

/** Owner-admin controls for one restaurant. Support admins get a note instead (the server refuses them anyway). */
export function AccountActions({ detail: d, role }: { detail: RestaurantDetail; role: AdminRole }) {
  if (!can(role, 'change_status')) {
    return (
      <section aria-label="Account controls" className={CARD}>
        <h2 className="text-base font-semibold">Account controls</h2>
        <p className="text-sm text-neutral-500">
          Only owner admins can suspend, close, delete, edit or change limits. You can send password resets, reset staff
          passwords and add notes.
        </p>
      </section>
    )
  }
  const closeForm = (
    <AdminActionForm
      label="Close account"
      tone="danger"
      action={setRestaurantStatus.bind(null, d.id, 'closed')}
      confirm={`Close ${d.name}'s account? Its data is kept and an owner admin can reopen it.`}
      description="A permanent stop. The data is kept for records; the account can be reopened."
    />
  )
  return (
    <>
      <section aria-label="Status" className={CARD}>
        <h2 className="text-base font-semibold">Status</h2>
        {d.status === 'active' && (
          <>
            <AdminActionForm
              label="Suspend restaurant"
              tone="danger"
              action={setRestaurantStatus.bind(null, d.id, 'suspended')}
              confirm={`Suspend ${d.name}? Its staff are locked out and customers can't order until you reactivate it.`}
              description="Staff can't log in or act, customers see “temporarily unavailable”, and no notifications are sent."
            />
            {closeForm}
          </>
        )}
        {d.status === 'suspended' && (
          <>
            <AdminActionForm label="Reactivate restaurant" tone="action" action={setRestaurantStatus.bind(null, d.id, 'active')} />
            {closeForm}
          </>
        )}
        {d.status === 'closed' && (
          <>
            <AdminActionForm label="Reopen account" tone="action" action={setRestaurantStatus.bind(null, d.id, 'active')} />
            <AdminActionForm
              label="Delete permanently"
              tone="danger"
              action={deleteRestaurant.bind(null, d.id)}
              confirm={`Delete ${d.name} and everything in it? This cannot be undone.`}
              description="Deletes the restaurant, its menu, tables, orders, staff logins and photos. The audit log keeps a record."
            >
              <Field label="Type the restaurant name to confirm" name="confirmName" autoComplete="off" required />
            </AdminActionForm>
          </>
        )}
      </section>

      <section aria-label="Plan and limits" className={CARD}>
        <h2 className="text-base font-semibold">Plan and limits</h2>
        <AdminActionForm label="Save plan and limits" tone="primary" action={setRestaurantLimits.bind(null, d.id)}>
          <Select label="Plan" name="plan" defaultValue={d.plan} options={PLANS.map((p) => ({ value: p, label: PLAN_LABEL[p] }))} />
          <div className="grid gap-3 sm:grid-cols-2">
            <Field label="Max tables" name="maxTables" type="number" min={1} max={1000} defaultValue={d.limits.maxTables} required />
            <Field label="Max staff" name="maxStaff" type="number" min={1} max={500} defaultValue={d.limits.maxStaff} required />
            <Field label="Max dishes" name="maxDishes" type="number" min={1} max={5000} defaultValue={d.limits.maxDishes} required />
            <Field label="Storage (MB)" name="storageMb" type="number" min={1} max={100000} defaultValue={d.limits.storageMb} required />
            <Field
              label="AI imports per month"
              name="aiImportsPerMonth"
              type="number"
              min={0}
              max={1000}
              defaultValue={d.limits.aiImportsPerMonth}
              required
            />
          </div>
        </AdminActionForm>
      </section>

      <section aria-label="Feature switches" className={CARD}>
        <h2 className="text-base font-semibold">Feature switches</h2>
        <AdminActionForm label="Save feature switches" tone="primary" action={setRestaurantFeatures.bind(null, d.id)}>
          <Checkbox label="AI menu import" name="aiImportEnabled" defaultChecked={d.settings.aiImportEnabled} />
          <Checkbox label="Pause ordering (the manager can't resume it)" name="orderingLocked" defaultChecked={d.settings.orderingLocked} />
        </AdminActionForm>
      </section>

      <section aria-label="Edit profile" className={CARD}>
        <h2 className="text-base font-semibold">Edit profile</h2>
        <AdminActionForm label="Save profile" tone="primary" action={updateRestaurantProfile.bind(null, d.id)}>
          <Field label="Restaurant name" name="name" defaultValue={d.name} maxLength={120} required />
          <Field label="Web address" name="slug" defaultValue={d.slug} maxLength={60} required />
          <Field label="Owner name" name="ownerName" defaultValue={d.owner?.name ?? ''} maxLength={80} required />
        </AdminActionForm>
      </section>

      <section aria-label="Sessions" className={CARD}>
        <h2 className="text-base font-semibold">Sessions</h2>
        <AdminActionForm
          label="Sign out all users"
          tone="danger"
          action={signOutRestaurant.bind(null, d.id)}
          confirm={`Sign out everyone at ${d.name}? They will have to log in again.`}
          description="Ends every staff and owner session, for example after a shared or stolen password."
        />
      </section>
    </>
  )
}
```

`src/app/admin/(panel)/restaurants/[id]/page.tsx`:

```tsx
import type { Metadata } from 'next'
import Image from 'next/image'
import Link from 'next/link'
import { notFound } from 'next/navigation'
import { TextArea } from '@/components/field'
import { requireAdmin } from '@/lib/admin/auth'
import { auditActionLabel, describeChange, formatDhaka, STATUS_LABEL } from '@/lib/admin/format'
import { loadRestaurantDetail } from '@/lib/admin/load'
import type { RestaurantDetail } from '@/lib/admin/schemas'
import { usageRows, usageTone } from '@/lib/admin/usage'
import { parseId } from '@/lib/actions'
import { publicImageUrl } from '@/lib/images'
import { formatTaka } from '@/lib/money'
import { STAFF_STATUS_LABEL } from '@/lib/orders/status'
import { AdminActionForm } from '../../admin-action-form'
import { PlanChip, StatusChip } from '../../chips'
import { AccountActions } from './account-actions'
import { addNote } from './actions'
import { StaffTable } from './staff-table'

export const metadata: Metadata = { title: 'Restaurant' }

const CARD = 'card p-4 sm:p-6'
const H2 = 'text-base font-semibold'

function Item({ label, value }: { label: string; value: string }) {
  return (
    <div>
      <dt className="text-xs font-semibold uppercase tracking-wide text-neutral-500">{label}</dt>
      <dd className="mt-0.5 text-sm tabular-nums text-ink">{value}</dd>
    </div>
  )
}

function orderingText(d: RestaurantDetail): string {
  if (d.settings.orderingLocked) return 'Paused by Servdeck'
  return d.settings.orderingPaused ? 'Paused by the restaurant' : 'Taking orders'
}

export default async function RestaurantDetailPage({ params }: { params: Promise<{ id: string }> }) {
  const admin = await requireAdmin()
  const { id } = await params
  const restaurantId = parseId(id)
  if (!restaurantId) notFound()
  const d = await loadRestaurantDetail(restaurantId)
  if (!d) notFound()

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="flex min-w-0 items-center gap-3">
          {d.logoPath && (
            <Image
              src={publicImageUrl(d.logoPath)}
              alt={`${d.name} logo`}
              width={48}
              height={48}
              className="h-12 w-12 rounded-lg border border-line object-contain"
            />
          )}
          <div className="min-w-0">
            <h1 className="page-title truncate">{d.name}</h1>
            <p className="mt-1 flex flex-wrap items-center gap-2 text-sm text-neutral-500">
              <StatusChip status={d.status} testId="restaurant-status" />
              <PlanChip plan={d.plan} />
              <span>Signed up {formatDhaka(d.createdAt, false)}</span>
            </p>
          </div>
        </div>
        <div className="flex flex-wrap gap-2">
          <Link href={`/admin/audit?restaurant=${d.id}`} className="btn-secondary">Audit log for this restaurant</Link>
          <Link href="/admin/restaurants" className="btn-secondary">All restaurants</Link>
        </div>
      </div>

      {d.status !== 'active' && (
        <p role="note" className="rounded-lg border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-900">
          {STATUS_LABEL[d.status]}
          {d.statusChangedAt ? ` since ${formatDhaka(d.statusChangedAt)}` : ''}
          {d.statusReason ? ` — ${d.statusReason}` : ''}. Staff can&apos;t use Servdeck and customers see “temporarily
          unavailable”.
        </p>
      )}

      <div className="grid gap-6 xl:grid-cols-[minmax(0,1fr)_380px]">
        <div className="min-w-0 space-y-6">
          <section aria-label="Profile" className={CARD}>
            <h2 className={H2}>Profile</h2>
            <dl className="mt-4 grid gap-x-6 gap-y-3 sm:grid-cols-2">
              <Item label="Owner" value={d.owner?.name ?? 'No owner account'} />
              <Item label="Owner email" value={d.owner?.email ?? '—'} />
              <Item label="Owner last sign-in" value={formatDhaka(d.owner?.lastSignInAt ?? null)} />
              <Item label="Web address" value={d.slug} />
              <Item label="Default wait" value={`${d.settings.defaultWaitMinutes} minutes`} />
              <Item label="Waiter confirms first order" value={d.settings.confirmFirstOrder ? 'Yes' : 'No'} />
              <Item label="Ordering" value={orderingText(d)} />
              <Item label="AI menu import" value={d.settings.aiImportEnabled ? 'On' : 'Off'} />
            </dl>
          </section>

          <section aria-label="Usage and limits" className={CARD}>
            <h2 className={H2}>Usage and limits</h2>
            <ul className="mt-4 space-y-3">
              {usageRows(d.usage, d.limits).map((row) => (
                <li key={row.kind}>
                  <div className="flex justify-between gap-3 text-sm">
                    <span>{row.label}</span>
                    <span className="tabular-nums text-neutral-600">
                      {row.used} of {row.max}
                    </span>
                  </div>
                  <div aria-hidden className="mt-1 h-2 rounded-full bg-mist">
                    <div className={`h-2 rounded-full ${usageTone(row.percent)}`} style={{ width: `${row.percent}%` }} />
                  </div>
                </li>
              ))}
            </ul>
            <p className="mt-3 text-sm text-neutral-500">
              AI menu imports: up to {d.limits.aiImportsPerMonth} a month (counted once AI import is available).
            </p>
          </section>

          <section aria-label="Staff" className="card overflow-hidden">
            <h2 className={`${H2} px-4 pt-4 sm:px-6 sm:pt-6`}>Staff</h2>
            <div className="mt-3">
              <StaffTable staff={d.staff} />
            </div>
          </section>

          <section aria-label="Tables and menu" className={CARD}>
            <h2 className={H2}>Tables and menu</h2>
            <dl className="mt-4 grid gap-x-6 gap-y-3 sm:grid-cols-4">
              <Item label="Active tables" value={`${d.tables.active} of ${d.tables.total}`} />
              <Item label="Categories" value={String(d.menu.categories)} />
              <Item label="Dishes" value={String(d.menu.dishes)} />
              <Item label="Unavailable now" value={String(d.menu.unavailable)} />
            </dl>
            {d.menu.byCategory.length > 0 && (
              <ul className="mt-4 flex flex-wrap gap-2">
                {d.menu.byCategory.map((category, i) => (
                  <li key={`${category.name}-${i}`} className="chip bg-mist text-neutral-700">
                    {category.name} · {category.dishes}
                  </li>
                ))}
              </ul>
            )}
          </section>

          <section aria-label="Orders" className={CARD}>
            <h2 className={H2}>Orders</h2>
            <dl className="mt-4 grid grid-cols-2 gap-4 sm:grid-cols-4">
              <Item label="Orders today" value={String(d.today.orders)} />
              <Item label="Paid today" value={formatTaka(d.today.revenue)} />
              <Item label="Open tables" value={String(d.today.openTabs)} />
              <Item label="Open help calls" value={String(d.today.openCalls)} />
            </dl>
            {d.recentOrders.length === 0 ? (
              <p className="mt-4 text-sm text-neutral-500">No orders yet.</p>
            ) : (
              <div className="mt-4 overflow-x-auto">
                <table className="w-full min-w-[560px] text-sm">
                  <thead className="bg-mist text-left text-xs font-semibold uppercase tracking-wide text-neutral-500">
                    <tr>
                      <th scope="col" className="px-4 py-3">Placed</th>
                      <th scope="col" className="px-4 py-3">Table</th>
                      <th scope="col" className="px-4 py-3">Round</th>
                      <th scope="col" className="px-4 py-3">Status</th>
                      <th scope="col" className="px-4 py-3 text-right">Total</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-line">
                    {d.recentOrders.map((order) => (
                      <tr key={order.id}>
                        <td className="px-4 py-3 tabular-nums">{formatDhaka(order.placedAt)}</td>
                        <td className="px-4 py-3">{order.tableLabel}</td>
                        <td className="px-4 py-3 tabular-nums">{order.roundNo}</td>
                        <td className="px-4 py-3">{STAFF_STATUS_LABEL[order.status]}</td>
                        <td className="px-4 py-3 text-right tabular-nums">{formatTaka(order.total)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </section>

          <section aria-label="Internal notes" className={`${CARD} space-y-4`}>
            <div>
              <h2 className={H2}>Internal notes</h2>
              <p className="text-sm text-neutral-500">Only Servdeck admins see these.</p>
            </div>
            <AdminActionForm label="Add note" tone="primary" reason={false} action={addNote.bind(null, d.id)}>
              <TextArea label="Note" name="body" rows={3} maxLength={2000} required />
            </AdminActionForm>
            {d.notes.length === 0 ? (
              <p className="text-sm text-neutral-500">No notes yet.</p>
            ) : (
              <ul className="divide-y divide-line">
                {d.notes.map((note) => (
                  <li key={note.id} className="py-3">
                    <p className="whitespace-pre-wrap text-sm text-ink">{note.body}</p>
                    <p className="mt-1 text-xs text-neutral-500">
                      {note.adminEmail} · {formatDhaka(note.createdAt)}
                    </p>
                  </li>
                ))}
              </ul>
            )}
          </section>

          <section aria-label="Recent admin activity" className={CARD}>
            <div className="flex items-center justify-between gap-3">
              <h2 className={H2}>Recent admin activity</h2>
              <Link href={`/admin/audit?restaurant=${d.id}`} className="text-sm font-medium text-brand hover:underline">
                See all
              </Link>
            </div>
            {d.audit.length === 0 ? (
              <p className="mt-3 text-sm text-neutral-500">No admin actions yet.</p>
            ) : (
              <ul className="mt-3 divide-y divide-line">
                {d.audit.map((entry) => {
                  const change = describeChange(entry.before, entry.after)
                  return (
                    <li key={entry.id} className="py-3 text-sm">
                      <p>
                        <span className="font-medium text-ink">{auditActionLabel(entry.action)}</span>
                        <span className="text-neutral-500"> · {entry.adminEmail ?? 'unknown admin'}</span>
                      </p>
                      {entry.reason && <p className="text-neutral-700">{entry.reason}</p>}
                      {change && <p className="text-xs text-neutral-500">{change}</p>}
                      <p className="text-xs tabular-nums text-neutral-500">{formatDhaka(entry.createdAt)}</p>
                    </li>
                  )
                })}
              </ul>
            )}
          </section>
        </div>

        <aside aria-label="Account actions" className="space-y-6">
          <AccountActions detail={d} role={admin.role} />
        </aside>
      </div>
    </div>
  )
}
```

`src/app/admin/(panel)/restaurants/[id]/loading.tsx`:

```tsx
import { Bone, LoadingShell } from '@/components/skeleton'

export default function RestaurantLoading() {
  return (
    <LoadingShell className="space-y-6">
      <Bone className="h-8 w-64" />
      <div className="grid gap-6 xl:grid-cols-[minmax(0,1fr)_380px]">
        <div className="space-y-6">
          {[0, 1, 2].map((i) => (
            <div key={i} className="card space-y-3 p-5">
              <Bone className="h-4 w-32" />
              <Bone className="h-20 w-full" />
            </div>
          ))}
        </div>
        <div className="card space-y-3 p-5">
          <Bone className="h-4 w-24" />
          <Bone className="h-32 w-full" />
        </div>
      </div>
    </LoadingShell>
  )
}
```

- [ ] **Step 6: Write the e2e spec**

`e2e/admin-restaurants.spec.ts`:

```ts
import { test, expect, type BrowserContext, type Page } from '@playwright/test'
import { addFirstTable, openStaffSession, signUpManager } from './helpers'
import { logInAndEnrol, openRestaurant, removePlatformAdmin, seedPlatformAdmin, type SeededAdmin } from './admin-helpers'

test.describe.configure({ mode: 'serial', timeout: 120_000 })

let owner: SeededAdmin
let support: SeededAdmin
let restaurantName: string
let tablePath: string
let manager: Page
let waiter: { context: BrowserContext; page: Page }
let adminContext: BrowserContext
let admin: Page

test.beforeAll(async ({ browser }) => {
  owner = await seedPlatformAdmin('owner')
  support = await seedPlatformAdmin('support')
  restaurantName = `Admin Control Cafe ${Date.now()}`
  manager = await browser.newPage()
  await signUpManager(manager, restaurantName)
  tablePath = await addFirstTable(manager)
  waiter = await openStaffSession(browser, manager, 'Wahid Waiter', 'waiter')
  adminContext = await browser.newContext()
  admin = await adminContext.newPage()
  await logInAndEnrol(admin, owner)
})

test.afterAll(async () => {
  await waiter?.context.close()
  await adminContext?.close()
  await manager?.close()
  await removePlatformAdmin(owner)
  await removePlatformAdmin(support)
})

test('suspending a restaurant locks out its staff and customers until it is reactivated', async ({ page: customer }) => {
  await openRestaurant(admin, restaurantName)
  const suspend = admin.getByRole('form', { name: 'Suspend restaurant' })
  await suspend.getByLabel('Reason').fill('Payment overdue (e2e)')
  admin.once('dialog', (dialog) => dialog.accept())
  await suspend.getByRole('button', { name: 'Suspend restaurant' }).click()
  await expect(admin.getByTestId('restaurant-status')).toHaveText('Suspended')

  await waiter.page.goto('/app/live')
  await expect(waiter.page).toHaveURL(/\/suspended$/)
  await expect(waiter.page.getByRole('heading', { name: 'This restaurant is suspended' })).toBeVisible()
  await customer.goto(tablePath)
  await expect(customer.getByRole('heading', { name: `${restaurantName} is temporarily unavailable` })).toBeVisible()

  const reactivate = admin.getByRole('form', { name: 'Reactivate restaurant' })
  await reactivate.getByLabel('Reason').fill('Paid today (e2e)')
  await reactivate.getByRole('button', { name: 'Reactivate restaurant' }).click()
  await expect(admin.getByTestId('restaurant-status')).toHaveText('Active')

  await waiter.page.goto('/app/live')
  await expect(waiter.page.getByRole('heading', { name: 'Live tables', level: 1 })).toBeVisible()
  await customer.goto(tablePath)
  await expect(customer.getByRole('heading', { name: restaurantName, level: 1 })).toBeVisible()
})

test('plan limits stop the manager at the cap with a clear message', async () => {
  await openRestaurant(admin, restaurantName)
  const limits = admin.getByRole('form', { name: 'Save plan and limits' })
  await limits.getByLabel('Max tables').fill('1')
  await limits.getByLabel('Reason').fill('Trial account (e2e)')
  await limits.getByRole('button', { name: 'Save plan and limits' }).click()
  await expect(limits.getByRole('status')).toHaveText('Plan and limits saved.')

  await manager.goto('/app/tables')
  const add = manager.locator('form').filter({ has: manager.getByLabel('Number of tables to add') })
  await add.getByLabel('Number of tables to add').fill('1')
  await add.getByRole('button', { name: 'Add tables' }).click()
  await expect(add.getByRole('alert')).toHaveText(
    'Your plan allows 1 active table. Turn off a table you no longer use, or contact Servdeck support for more.',
  )
})

test('a support admin can read and export, but not change the account', async ({ browser, request }) => {
  const context = await browser.newContext()
  const page = await context.newPage()
  await logInAndEnrol(page, support)
  await openRestaurant(page, restaurantName)
  await expect(page.getByRole('form', { name: 'Suspend restaurant' })).toHaveCount(0)
  await expect(page.getByRole('form', { name: 'Save plan and limits' })).toHaveCount(0)
  await expect(page.getByText('Only owner admins can suspend, close, delete, edit or change limits.', { exact: false })).toBeVisible()
  await expect(page.getByRole('form', { name: 'Add note' })).toBeVisible()

  const csv = await page.request.get(`/admin/restaurants/export?q=${encodeURIComponent(restaurantName)}`)
  expect(csv.status()).toBe(200)
  expect(csv.headers()['content-type']).toContain('text/csv')
  expect(await csv.text()).toContain(restaurantName)
  expect((await request.get('/admin/restaurants/export')).status()).toBe(404)
  await context.close()
})
```

- [ ] **Step 7: Run the checks and the spec**

Run: `npm test && npx tsc --noEmit && npm run lint && npm run test:e2e -- e2e/admin-restaurants.spec.ts --workers=1`
Expected: unit PASS (baseline + 110); Playwright `3 passed`.

- [ ] **Step 8: Commit**

```bash
git add src/lib/admin/usage.ts "src/app/admin/(panel)/admin-action-form.tsx" "src/app/admin/(panel)/restaurants/[id]" e2e/admin-restaurants.spec.ts tests/unit/admin-usage.test.ts
git commit -m "feat: add the admin restaurant detail page with status, limits, switches, profile and sign-out controls" -m "Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
```

---
### Task 12: People actions — owner password reset and email change, staff password reset, deactivate, release a number

The account controls that touch logins: send the owner a password-reset email (owner and support admins), change the owner's email (with a reset link to the new address as its confirmation), reset a staff member's password (same temporary-password tool as the manager's, now shared), deactivate or reactivate a staff member, and release the mobile number of a deactivated account by deleting its login (the roadmap's answer to `keep_staff_logins`).

**Files:**
- Create: `src/lib/staff/accounts.ts` (`issueTempPassword`, shared)
- Modify: `src/app/app/staff/actions.ts` (`resetStaffPassword` uses `issueTempPassword`)
- Modify: `src/lib/admin/schemas.ts` (+ `staffTargetSchema`)
- Modify: `src/app/admin/(panel)/restaurants/[id]/actions.ts` (append five actions)
- Create: `src/app/admin/(panel)/restaurants/[id]/owner-login.tsx`
- Modify: `src/app/admin/(panel)/restaurants/[id]/staff-table.tsx` (whole file below), `src/app/admin/(panel)/restaurants/[id]/page.tsx` (two lines)
- Test: `tests/unit/admin-people-actions.test.ts`

**Interfaces:**
- Consumes: `admin_staff_target`, `admin_flag_staff_password_reset`, `admin_set_staff_active` (Task 5); `recordAdminAction` (Task 6); `adminFor`, `requestIp`, `reasonSchema`, `ownerEmailFormSchema` (Task 6); `recoveryUrl` (Task 7); `siteUrl()` (`src/lib/site.ts`); `newTempPassword` (`src/lib/codes.ts`); `maskPhone` (Task 8); `formatBdMobile` (`src/lib/phone.ts`); `AdminActionForm`, `AdminFormState` (Task 11).
- Produces:
  - `src/lib/staff/accounts.ts` (server-only): `issueTempPassword(admin: AdminClient, userId: string): Promise<{ ok: true; tempPassword: string } | { ok: false; error: string }>`.
  - `staffTargetSchema` → `{ staffId; userId; restaurantId; name; phone: string; role }`.
  - Actions: `sendOwnerPasswordReset(restaurantId, _prev, form)`, `changeOwnerEmail(restaurantId, _prev, form)` (field `email`), `resetStaffPasswordAsAdmin(restaurantId, staffId, _prev, form): Promise<AdminFormState>` (returns `tempPassword`), `setStaffActiveAsAdmin(restaurantId, staffId, active: boolean, _prev, form)`, `releaseStaffNumber(restaurantId, staffId, _prev, form)`.
  - UI: aside section **Owner login** with forms **Send password-reset email** (all admins) and **Change owner email** (field **New owner email**; owner admins); per staff member a disclosure **Manage <name>** with forms **Reset password: <name>** (all admins), **Deactivate: <name>** / **Reactivate: <name>** and, for deactivated accounts, **Release number: <name>** (owner admins).

- [ ] **Step 1: Write the failing unit tests**

`tests/unit/admin-people-actions.test.ts`:

```ts
import { describe, it, expect, vi, beforeEach } from 'vitest'

type DbError = { code?: string; message: string } | null

const state = vi.hoisted(() => ({
  role: 'owner' as 'owner' | 'support',
  rpc: [] as { fn: string; args: Record<string, unknown> }[],
  rpcErrors: {} as Record<string, DbError>,
  target: null as Record<string, unknown> | null,
  owner: { user_id: 'u-owner', name: 'Maya Owner' } as { user_id: string; name: string } | null,
  ownerEmail: 'maya@example.com',
  resets: [] as { email: string; redirectTo?: string }[],
  updates: [] as { id: string; attributes: Record<string, unknown> }[],
  deleted: [] as string[],
  revalidated: [] as string[],
}))

vi.mock('server-only', () => ({}))
vi.mock('next/cache', () => ({
  revalidatePath: (path: string) => {
    state.revalidated.push(path)
  },
}))
vi.mock('next/navigation', () => ({ redirect: () => {} }))
vi.mock('@/lib/admin/auth', async () => {
  const { can, OWNER_ONLY_MESSAGE } = await vi.importActual<typeof import('@/lib/admin/permissions')>('@/lib/admin/permissions')
  return {
    adminFor: async (action: Parameters<typeof can>[1]) =>
      can(state.role, action)
        ? { ok: true, admin: { userId: 'a1', email: 'olive@example.com', role: state.role, aal: 'aal2', startedAt: 0 } }
        : { ok: false, error: OWNER_ONLY_MESSAGE },
    requestIp: async () => '203.0.113.5',
  }
})
vi.mock('@/lib/supabase/admin', () => ({
  createAdminClient: () => ({
    rpc: async (fn: string, args: Record<string, unknown>) => {
      state.rpc.push({ fn, args })
      const data = fn === 'admin_staff_target' ? state.target : null
      return { data, error: state.rpcErrors[fn] ?? null }
    },
    from: () => ({
      select: () => ({
        eq: () => ({ eq: () => ({ maybeSingle: async () => ({ data: state.owner, error: null }) }) }),
      }),
    }),
    auth: {
      resetPasswordForEmail: async (email: string, options: { redirectTo?: string }) => {
        state.resets.push({ email, redirectTo: options.redirectTo })
        return { data: {}, error: null }
      },
      admin: {
        getUserById: async (id: string) => ({ data: { user: { id, email: state.ownerEmail } }, error: null }),
        updateUserById: async (id: string, attributes: Record<string, unknown>) => {
          state.updates.push({ id, attributes })
          return { data: { user: { id } }, error: null }
        },
        deleteUser: async (id: string) => {
          state.deleted.push(id)
          return { data: null, error: null }
        },
      },
    },
  }),
}))

import {
  changeOwnerEmail,
  releaseStaffNumber,
  resetStaffPasswordAsAdmin,
  sendOwnerPasswordReset,
  setStaffActiveAsAdmin,
} from '@/app/admin/(panel)/restaurants/[id]/actions'
import { OWNER_ONLY_MESSAGE } from '@/lib/admin/permissions'

const RID = '0b0b0b0b-0000-4000-8000-000000000001'
const SID = '0c0c0c0c-0000-4000-8000-000000000002'
const TARGET = { staffId: SID, userId: 'u-wasi', restaurantId: RID, name: 'Wasi Waiter', phone: '+8801712345678', role: 'waiter' }

function form(fields: Record<string, string>) {
  const data = new FormData()
  for (const [key, value] of Object.entries(fields)) data.set(key, value)
  return data
}

beforeEach(() => {
  process.env.NEXT_PUBLIC_SITE_URL = 'http://localhost:3000'
  state.role = 'owner'
  state.rpc = []
  state.rpcErrors = {}
  state.target = TARGET
  state.owner = { user_id: 'u-owner', name: 'Maya Owner' }
  state.ownerEmail = 'maya@example.com'
  state.resets = []
  state.updates = []
  state.deleted = []
  state.revalidated = []
  vi.spyOn(console, 'error').mockImplementation(() => {})
})

describe('owner login actions', () => {
  it('lets a support admin send the owner a password-reset email, and logs it', async () => {
    state.role = 'support'
    expect(await sendOwnerPasswordReset(RID, {}, form({ reason: 'Owner called, locked out' }))).toEqual({
      message: 'Password-reset email sent to maya@example.com.',
    })
    expect(state.resets).toEqual([{ email: 'maya@example.com', redirectTo: 'http://localhost:3000/auth/recovery?next=/app' }])
    expect(state.rpc[0]).toMatchObject({
      fn: 'admin_record',
      args: { p_action: 'owner_password_reset_sent', p_restaurant_id: RID, p_target_user_id: 'u-owner' },
    })
  })

  it('keeps email changes for owner admins', async () => {
    state.role = 'support'
    expect(await changeOwnerEmail(RID, {}, form({ email: 'new@example.com', reason: 'Lost inbox' }))).toEqual({
      error: OWNER_ONLY_MESSAGE,
    })
    expect(state.updates).toEqual([])
  })

  it('changes the owner email and sends a reset link to the new address as its confirmation', async () => {
    expect(await changeOwnerEmail(RID, {}, form({ email: 'New@Example.com', reason: 'Lost access to old inbox' }))).toEqual({
      message: 'Email changed to new@example.com. A password-reset link was sent there.',
    })
    expect(state.updates).toEqual([{ id: 'u-owner', attributes: { email: 'new@example.com', email_confirm: false } }])
    expect(state.resets[0].email).toBe('new@example.com')
    expect(state.rpc[0].args).toMatchObject({
      p_action: 'owner_email_changed',
      p_before: { email: 'maya@example.com' },
      p_after: { email: 'new@example.com', resetEmailSent: true },
    })
  })

  it('refuses the email the owner already has', async () => {
    expect(await changeOwnerEmail(RID, {}, form({ email: 'maya@example.com', reason: 'Typo' }))).toMatchObject({
      error: "That is already the owner's email.",
    })
  })
})

describe('staff login actions', () => {
  it('gives a staff member a temporary password and forces a change at next login', async () => {
    state.role = 'support'
    const result = await resetStaffPasswordAsAdmin(RID, SID, {}, form({ reason: 'Waiter forgot it' }))
    expect(result.message).toBe('Password reset for Wasi Waiter. Give them this temporary password; they choose their own at next login.')
    expect(result.tempPassword).toMatch(/^[A-Za-z0-9]{10}$/)
    expect(state.updates).toEqual([{ id: 'u-wasi', attributes: { password: result.tempPassword } }])
    expect(state.rpc.map((call) => call.fn)).toEqual(['admin_staff_target', 'admin_flag_staff_password_reset'])
  })

  it("explains why the owner's password can't be reset here", async () => {
    state.rpcErrors.admin_staff_target = { code: 'P0001', message: 'staff_is_owner' }
    expect(await resetStaffPasswordAsAdmin(RID, SID, {}, form({ reason: 'Owner forgot it' }))).toMatchObject({
      error: "The restaurant owner's account can't be changed here.",
    })
    expect(state.updates).toEqual([])
  })

  it('deactivates a staff member through the audited RPC', async () => {
    expect(await setStaffActiveAsAdmin(RID, SID, false, {}, form({ reason: 'Left, owner unreachable' }))).toEqual({
      message: 'Staff member deactivated. They can no longer log in.',
    })
    expect(state.rpc[0]).toEqual({
      fn: 'admin_set_staff_active',
      args: { p_admin_id: 'a1', p_staff_id: SID, p_active: false, p_reason: 'Left, owner unreachable', p_ip: '203.0.113.5' },
    })
  })

  it("releases a deactivated account's number by deleting its login", async () => {
    expect(await releaseStaffNumber(RID, SID, {}, form({ reason: 'Number moving to another restaurant' }))).toEqual({
      message: '01712-345678 can be used for a new account now.',
    })
    expect(state.deleted).toEqual(['u-wasi'])
    expect(state.rpc[1]).toMatchObject({
      fn: 'admin_record',
      args: { p_action: 'staff_login_released', p_target_label: 'Wasi Waiter (01712-•••678)' },
    })
  })

  it('will not release the number of an active account', async () => {
    state.rpcErrors.admin_staff_target = { code: 'P0001', message: 'staff_still_active' }
    expect(await releaseStaffNumber(RID, SID, {}, form({ reason: 'Number moving' }))).toMatchObject({
      error: 'Deactivate this staff member before releasing their number.',
    })
    expect(state.deleted).toEqual([])
  })
})
```

- [ ] **Step 2: Run them to make sure they fail**

Run: `npx vitest run tests/unit/admin-people-actions.test.ts`
Expected: FAIL — `sendOwnerPasswordReset` (and the others) are not exported.

- [ ] **Step 3: Share the temporary-password helper**

`src/lib/staff/accounts.ts`:

```ts
import 'server-only'
import type { createAdminClient } from '@/lib/supabase/admin'
import { fail } from '@/lib/actions'
import { newTempPassword } from '@/lib/codes'

type AdminClient = ReturnType<typeof createAdminClient>

/** Sets a new temporary password on a staff login (the manager's tool and the admin's use the same rule). */
export async function issueTempPassword(
  admin: AdminClient,
  userId: string,
): Promise<{ ok: true; tempPassword: string } | { ok: false; error: string }> {
  const tempPassword = newTempPassword()
  const { error } = await admin.auth.admin.updateUserById(userId, { password: tempPassword })
  if (error) return { ok: false, error: fail('updateUserById', error) }
  return { ok: true, tempPassword }
}
```

In `src/app/app/staff/actions.ts`, add `import { issueTempPassword } from '@/lib/staff/accounts'` and, in `resetStaffPassword`, replace

```ts
  const tempPassword = newTempPassword()
  const admin = createAdminClient()
  const { error: authError } = await admin.auth.admin.updateUserById(member.user_id, { password: tempPassword })
  if (authError) return { error: fail('updateUserById', authError) }
```

with

```ts
  const admin = createAdminClient()
  const issued = await issueTempPassword(admin, member.user_id)
  if (!issued.ok) return { error: issued.error }
```

and its last line with

```ts
  return { message: 'Password reset. New temporary password:', tempPassword: issued.tempPassword }
```

Append to `src/lib/admin/schemas.ts`:

```ts
/** admin_staff_target(): the staff login an admin is about to reset or release. */
export const staffTargetSchema = z.object({
  staffId: z.string(),
  userId: z.string(),
  restaurantId: z.string(),
  name: z.string(),
  phone: z.string(),
  role: z.enum(['manager', 'kitchen', 'waiter']),
})
```

- [ ] **Step 4: Append the people actions**

In `src/app/admin/(panel)/restaurants/[id]/actions.ts`, extend the imports:

```ts
import { recordAdminAction } from '@/lib/admin/audit'
import { ownerEmailFormSchema } from '@/lib/admin/forms'
import { maskPhone } from '@/lib/admin/format'
import { staffTargetSchema } from '@/lib/admin/schemas'
import { recoveryUrl } from '@/lib/auth/recovery'
import { formatBdMobile } from '@/lib/phone'
import { siteUrl } from '@/lib/site'
import { issueTempPassword } from '@/lib/staff/accounts'
import type { AdminFormState } from '../../admin-action-form'
```

(merge `ownerEmailFormSchema` into the existing `@/lib/admin/forms` import and `staffTargetSchema` into the existing `@/lib/admin/schemas` import), then append:

```ts
const EMAIL_LIMIT = 'Supabase is limiting emails right now. Try again in a few minutes.'

type AdminClient = ReturnType<typeof createAdminClient>

/** The owner's login and email (service role: the owner row and the Auth user). Null when there is none. */
async function ownerOf(admin: AdminClient, restaurantId: string): Promise<{ userId: string; name: string; email: string } | null> {
  const { data: owner, error } = await admin
    .from('staff')
    .select('user_id, name')
    .eq('restaurant_id', restaurantId)
    .eq('is_owner', true)
    .maybeSingle()
  if (error) {
    fail('read owner', error)
    return null
  }
  if (!owner) return null
  const { data, error: userError } = await admin.auth.admin.getUserById(owner.user_id)
  if (userError) {
    fail('getUserById', userError)
    return null
  }
  return data.user.email ? { userId: owner.user_id, name: owner.name, email: data.user.email } : null
}

/** Any admin: Supabase emails the owner a link to /auth/recovery, where they choose a new password. */
export async function sendOwnerPasswordReset(restaurantId: string, _prev: AdminFormState, form: FormData): Promise<AdminFormState> {
  const gate = await adminFor('send_owner_password_reset')
  if (!gate.ok) return { error: gate.error }
  const id = parseId(restaurantId)
  if (!id) return { error: NOT_FOUND }
  const reason = reasonSchema.safeParse(form.get('reason') ?? '')
  if (!reason.success) return { error: firstIssue(reason.error), values: formValues(form) }
  const admin = createAdminClient()
  const owner = await ownerOf(admin, id)
  if (!owner) return { error: 'This restaurant has no owner login with an email.' }
  const { error } = await admin.auth.resetPasswordForEmail(owner.email, { redirectTo: recoveryUrl(siteUrl(), '/app') })
  if (error) {
    return {
      error: error.code === 'over_email_send_rate_limit' ? EMAIL_LIMIT : fail('resetPasswordForEmail', error),
      values: formValues(form),
    }
  }
  const auditError = await recordAdminAction(
    gate.admin.userId,
    'owner_password_reset_sent',
    { restaurantId: id, targetUserId: owner.userId, targetLabel: owner.email, reason: reason.data },
    await requestIp(),
  )
  revalidatePath(`/admin/restaurants/${id}`)
  if (auditError) return { error: `The email was sent, but the audit entry failed: ${auditError}` }
  return { message: `Password-reset email sent to ${owner.email}.` }
}

/**
 * Owner admins: when the owner lost their inbox. Supabase's admin API switches the address at once and sends
 * nothing (generateLink('email_change_new') only returns a link), so a password-reset email to the new address is
 * the confirmation: it proves the address reaches the owner and lets them in.
 */
export async function changeOwnerEmail(restaurantId: string, _prev: AdminFormState, form: FormData): Promise<AdminFormState> {
  const gate = await adminFor('change_owner_email')
  if (!gate.ok) return { error: gate.error }
  const id = parseId(restaurantId)
  if (!id) return { error: NOT_FOUND }
  const parsed = ownerEmailFormSchema.safeParse(formFields(form, ['email', 'reason']))
  if (!parsed.success) return { error: firstIssue(parsed.error), values: formValues(form) }
  const admin = createAdminClient()
  const owner = await ownerOf(admin, id)
  if (!owner) return { error: 'This restaurant has no owner login with an email.' }
  if (parsed.data.email === owner.email.toLowerCase()) {
    return { error: "That is already the owner's email.", values: formValues(form) }
  }
  const { error } = await admin.auth.admin.updateUserById(owner.userId, { email: parsed.data.email, email_confirm: false })
  if (error) {
    const taken = error.code === 'email_exists' || error.code === 'user_already_exists'
    return { error: taken ? 'Another account already uses that email.' : fail('updateUserById', error), values: formValues(form) }
  }
  const { error: mailError } = await admin.auth.resetPasswordForEmail(parsed.data.email, {
    redirectTo: recoveryUrl(siteUrl(), '/app'),
  })
  if (mailError) console.error('reset email to the new owner address failed', mailError.code, mailError.message)
  const auditError = await recordAdminAction(
    gate.admin.userId,
    'owner_email_changed',
    {
      restaurantId: id,
      targetUserId: owner.userId,
      targetLabel: owner.name,
      reason: parsed.data.reason,
      before: { email: owner.email },
      after: { email: parsed.data.email, resetEmailSent: !mailError },
    },
    await requestIp(),
  )
  revalidatePath(`/admin/restaurants/${id}`)
  if (auditError) return { error: `The email was changed, but the audit entry failed: ${auditError}` }
  return {
    message: mailError
      ? `Email changed to ${parsed.data.email}. The confirmation email could not be sent; use "Send password-reset email".`
      : `Email changed to ${parsed.data.email}. A password-reset link was sent there.`,
  }
}

/** Any admin: a new temporary password for a staff login (shown once), changed by them at next login. */
export async function resetStaffPasswordAsAdmin(
  restaurantId: string,
  staffId: string,
  _prev: AdminFormState,
  form: FormData,
): Promise<AdminFormState> {
  const gate = await adminFor('reset_staff_password')
  if (!gate.ok) return { error: gate.error }
  const id = parseId(restaurantId)
  const sid = parseId(staffId)
  if (!id || !sid) return { error: 'Staff member not found.' }
  const reason = reasonSchema.safeParse(form.get('reason') ?? '')
  if (!reason.success) return { error: firstIssue(reason.error), values: formValues(form) }
  const admin = createAdminClient()
  const ip = await requestIp()
  const { data, error } = await admin.rpc('admin_staff_target', { p_admin_id: gate.admin.userId, p_staff_id: sid, p_purpose: 'password' })
  if (error) return { error: adminRpcFailure('admin_staff_target', error) }
  const target = staffTargetSchema.parse(data)
  const issued = await issueTempPassword(admin, target.userId)
  if (!issued.ok) return { error: issued.error }
  const { error: flagError } = await admin.rpc('admin_flag_staff_password_reset', {
    p_admin_id: gate.admin.userId,
    p_staff_id: sid,
    p_reason: reason.data,
    p_ip: ip,
  })
  if (flagError) return { error: adminRpcFailure('admin_flag_staff_password_reset', flagError) }
  revalidatePath(`/admin/restaurants/${id}`)
  return {
    message: `Password reset for ${target.name}. Give them this temporary password; they choose their own at next login.`,
    tempPassword: issued.tempPassword,
  }
}

/** Owner admins: the manager's deactivate/reactivate, for when the owner is unreachable. */
export async function setStaffActiveAsAdmin(
  restaurantId: string,
  staffId: string,
  active: boolean,
  _prev: AdminFormState,
  form: FormData,
): Promise<AdminFormState> {
  const gate = await adminFor('set_staff_active')
  if (!gate.ok) return { error: gate.error }
  const id = parseId(restaurantId)
  const sid = parseId(staffId)
  if (!id || !sid || typeof active !== 'boolean') return { error: 'Staff member not found.' }
  const reason = reasonSchema.safeParse(form.get('reason') ?? '')
  if (!reason.success) return { error: firstIssue(reason.error), values: formValues(form) }
  const { error } = await createAdminClient().rpc('admin_set_staff_active', {
    p_admin_id: gate.admin.userId,
    p_staff_id: sid,
    p_active: active,
    p_reason: reason.data,
    p_ip: await requestIp(),
  })
  if (error) return { error: adminRpcFailure('admin_set_staff_active', error), values: formValues(form) }
  refresh(id)
  return {
    message: active ? 'Staff member reactivated. They can log in again.' : 'Staff member deactivated. They can no longer log in.',
  }
}

/**
 * Owner admins: free the mobile number of a deactivated account by deleting its login (staff logins can't change
 * their email in place — keep_staff_logins). The staff row goes with it; tabs they closed and calls they took keep
 * their history with closed_by / claimed_by set to null.
 */
export async function releaseStaffNumber(
  restaurantId: string,
  staffId: string,
  _prev: AdminFormState,
  form: FormData,
): Promise<AdminFormState> {
  const gate = await adminFor('release_number')
  if (!gate.ok) return { error: gate.error }
  const id = parseId(restaurantId)
  const sid = parseId(staffId)
  if (!id || !sid) return { error: 'Staff member not found.' }
  const reason = reasonSchema.safeParse(form.get('reason') ?? '')
  if (!reason.success) return { error: firstIssue(reason.error), values: formValues(form) }
  const admin = createAdminClient()
  const ip = await requestIp()
  const { data, error } = await admin.rpc('admin_staff_target', { p_admin_id: gate.admin.userId, p_staff_id: sid, p_purpose: 'release' })
  if (error) return { error: adminRpcFailure('admin_staff_target', error), values: formValues(form) }
  const target = staffTargetSchema.parse(data)
  const { error: deleteError } = await admin.auth.admin.deleteUser(target.userId)
  if (deleteError && deleteError.code !== 'user_not_found') return { error: fail('deleteUser', deleteError) }
  const auditError = await recordAdminAction(
    gate.admin.userId,
    'staff_login_released',
    {
      restaurantId: target.restaurantId,
      targetUserId: target.userId,
      targetLabel: `${target.name} (${maskPhone(target.phone)})`,
      reason: reason.data,
      before: { name: target.name, phone: target.phone, role: target.role },
    },
    ip,
  )
  refresh(id)
  if (auditError) return { error: `The number was released, but the audit entry failed: ${auditError}` }
  return { message: `${formatBdMobile(target.phone)} can be used for a new account now.` }
}
```

- [ ] **Step 5: Run the unit tests**

Run: `npx vitest run tests/unit/admin-people-actions.test.ts tests/unit/admin-restaurant-actions.test.ts`
Expected: PASS (20 tests).

- [ ] **Step 6: Add the forms**

`src/app/admin/(panel)/restaurants/[id]/owner-login.tsx`:

```tsx
import { Field } from '@/components/field'
import { can, type AdminRole } from '@/lib/admin/permissions'
import type { RestaurantDetail } from '@/lib/admin/schemas'
import { AdminActionForm } from '../../admin-action-form'
import { changeOwnerEmail, sendOwnerPasswordReset } from './actions'

/** The owner's own login: a reset email (any admin) and, for a lost inbox, a new email (owner admins). */
export function OwnerLogin({ detail: d, role }: { detail: RestaurantDetail; role: AdminRole }) {
  if (!d.owner?.email) return null
  return (
    <section aria-label="Owner login" className="card space-y-4 p-4 sm:p-6">
      <h2 className="text-base font-semibold">Owner login</h2>
      <AdminActionForm
        label="Send password-reset email"
        action={sendOwnerPasswordReset.bind(null, d.id)}
        description={`Supabase emails ${d.owner.email} a link to choose a new password.`}
      />
      {can(role, 'change_owner_email') && (
        <AdminActionForm
          label="Change owner email"
          action={changeOwnerEmail.bind(null, d.id)}
          confirm={`Change ${d.owner.name}'s login email? The old address stops working at once.`}
          description="For an owner who lost access to their email. A password-reset link goes to the new address."
        >
          <Field label="New owner email" name="email" type="email" autoComplete="off" required />
        </AdminActionForm>
      )}
    </section>
  )
}
```

Replace `src/app/admin/(panel)/restaurants/[id]/staff-table.tsx` with:

```tsx
import { formatDhaka, maskPhone } from '@/lib/admin/format'
import { can, type AdminRole } from '@/lib/admin/permissions'
import type { StaffMember } from '@/lib/admin/schemas'
import { pushStatusLabel } from '@/lib/push/status'
import { AdminActionForm } from '../../admin-action-form'
import { releaseStaffNumber, resetStaffPasswordAsAdmin, setStaffActiveAsAdmin } from './actions'

export const ROLE_LABEL: Record<StaffMember['role'], string> = { manager: 'Manager', kitchen: 'Kitchen', waiter: 'Waiter' }

function StaffActions({ restaurantId, member, role }: { restaurantId: string; member: StaffMember; role: AdminRole }) {
  // The owner signs in with email (Owner login section); accounts without a mobile number have nothing to reset.
  if (member.isOwner || !member.phone) return <span className="text-neutral-400">—</span>
  const masked = maskPhone(member.phone)
  return (
    <details className="group">
      <summary className="cursor-pointer text-sm font-medium text-brand">Manage {member.name}</summary>
      <div className="mt-3 w-72 space-y-4">
        <AdminActionForm
          label={`Reset password: ${member.name}`}
          action={resetStaffPasswordAsAdmin.bind(null, restaurantId, member.id)}
          confirm={`Give ${member.name} a new temporary password? Their current password stops working.`}
        />
        {can(role, 'set_staff_active') &&
          (member.active ? (
            <AdminActionForm
              label={`Deactivate: ${member.name}`}
              tone="danger"
              action={setStaffActiveAsAdmin.bind(null, restaurantId, member.id, false)}
              confirm={`Deactivate ${member.name}? They can no longer log in.`}
            />
          ) : (
            <AdminActionForm
              label={`Reactivate: ${member.name}`}
              tone="action"
              action={setStaffActiveAsAdmin.bind(null, restaurantId, member.id, true)}
            />
          ))}
        {can(role, 'release_number') && !member.active && (
          <AdminActionForm
            label={`Release number: ${member.name}`}
            tone="danger"
            action={releaseStaffNumber.bind(null, restaurantId, member.id)}
            confirm={`Delete ${member.name}'s login so ${masked} can be used again? This cannot be undone.`}
            description="Deletes this login so the number can get a new account (here or at another restaurant)."
          />
        )}
      </div>
    </details>
  )
}

/** The restaurant's staff: masked numbers (enough to recognise on a call), status, last sign-in, push, actions. */
export function StaffTable({ restaurantId, staff, role }: { restaurantId: string; staff: StaffMember[]; role: AdminRole }) {
  return (
    <div className="overflow-x-auto">
      <table className="w-full min-w-[820px] text-sm">
        <thead className="bg-mist text-left text-xs font-semibold uppercase tracking-wide text-neutral-500">
          <tr>
            <th scope="col" className="px-4 py-3">Name</th>
            <th scope="col" className="px-4 py-3">Role</th>
            <th scope="col" className="px-4 py-3">Mobile</th>
            <th scope="col" className="px-4 py-3">Status</th>
            <th scope="col" className="px-4 py-3">Last sign-in</th>
            <th scope="col" className="px-4 py-3">Push</th>
            <th scope="col" className="px-4 py-3">Actions</th>
          </tr>
        </thead>
        <tbody className="divide-y divide-line">
          {staff.map((member) => (
            <tr key={member.id} className="align-top">
              <th scope="row" className="px-4 py-3 text-left font-medium text-ink">{member.name}</th>
              <td className="px-4 py-3">
                {ROLE_LABEL[member.role]}
                {member.isOwner && ' · owner'}
              </td>
              <td className="px-4 py-3 tabular-nums">{member.isOwner ? 'Email login' : maskPhone(member.phone)}</td>
              <td className="px-4 py-3">
                <span className={`chip ${member.active ? 'bg-brand-tint text-brand-strong' : 'bg-mist text-neutral-500'}`}>
                  {member.active ? 'Active' : 'Deactivated'}
                </span>
                {member.mustChangePassword && <span className="chip ml-1 bg-amber-50 text-amber-800">Temporary password</span>}
              </td>
              <td className="px-4 py-3 tabular-nums">{formatDhaka(member.lastSignInAt)}</td>
              <td className="px-4 py-3">{pushStatusLabel(member.pushDevices)}</td>
              <td className="px-4 py-3">
                <StaffActions restaurantId={restaurantId} member={member} role={role} />
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  )
}
```

In `src/app/admin/(panel)/restaurants/[id]/page.tsx`, add `import { OwnerLogin } from './owner-login'`, replace

```tsx
              <StaffTable staff={d.staff} />
```

with

```tsx
              <StaffTable restaurantId={d.id} staff={d.staff} role={admin.role} />
```

and replace

```tsx
          <AccountActions detail={d} role={admin.role} />
```

with

```tsx
          <OwnerLogin detail={d} role={admin.role} />
          <AccountActions detail={d} role={admin.role} />
```

- [ ] **Step 7: Run everything and check by hand**

Run: `npm test && npx tsc --noEmit && npm run lint && npm run test:e2e -- e2e/staff.spec.ts e2e/admin-restaurants.spec.ts --workers=1`
Expected: unit PASS (baseline + 119); the manager's staff spec still passes (shared temporary-password helper); admin-restaurants `3 passed`.

By hand with `npm run dev` (dev project, approved test data): as an owner admin open a test restaurant → **Manage <waiter>** → **Reset password: <waiter>** shows a temporary password; **Deactivate** then **Release number** → the row disappears and the audit section shows "Released a mobile number"; create a staff account with the same number from that restaurant's manager screen — it now works. **Send password-reset email** shows "Password-reset email sent to …" (the hosted built-in mailer only delivers to addresses of the project's team, so use a team address to see the email; the link opens `/auth/recovery?next=/app`).

- [ ] **Step 8: Commit**

```bash
git add src/lib/staff/accounts.ts src/app/app/staff/actions.ts src/lib/admin/schemas.ts "src/app/admin/(panel)/restaurants/[id]" tests/unit/admin-people-actions.test.ts
git commit -m "feat: let admins reset owner and staff passwords, change the owner email, deactivate staff and release mobile numbers" -m "Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
```

---
### Task 13: Audit log screen, platform settings, the staff announcement banner and the sign-ups switch

`/admin/audit` lists every admin action and failed admin login with filters (admin, action, restaurant, dates in Dhaka time), 50 per page, and a CSV download. `/admin/settings` lets owner admins open or close sign-ups, set the staff announcement banner and the Free-plan default limits, and shows every admin with their authenticator status and last login (support admins see it read-only). Restaurant staff see the banner at the top of every staff page; `/signup` and the login page stop offering sign-up while it is closed.

**Files:**
- Modify: `src/lib/admin/query.ts` (+ audit query), `src/lib/admin/load.ts` (+ `loadAuditEntries`)
- Create: `src/app/admin/(panel)/audit/page.tsx`, `audit/loading.tsx`, `audit/export/route.ts`
- Create: `src/app/admin/(panel)/settings/page.tsx`, `settings/loading.tsx`, `settings/actions.ts`
- Create: `src/lib/settings.ts`, `src/lib/settings-server.ts`
- Create: `src/app/app/announcement-banner.tsx`; Modify: `src/app/app/layout.tsx`
- Create: `src/app/signup/signup-form.tsx` (the current page's client form, moved); Modify: `src/app/signup/page.tsx` (server), `src/app/signup/actions.ts`
- Modify: `src/app/login/page.tsx`
- Create: `e2e/admin-settings.spec.ts`
- Test: `tests/unit/admin-query.test.ts` (extended), `tests/unit/settings.test.ts`, `tests/unit/signup.test.ts`, `tests/unit/admin-settings-actions.test.ts`

**Interfaces:**
- Consumes: `admin_audit_entries`, `admin_get_settings`, `admin_list_admins` (Task 4); `admin_update_settings` (Task 5); `get_public_settings` (Task 1); `create_restaurant_with_manager` `signups_closed` (Task 2); `settingsFormSchema`, `limitFields`, `checkbox`, `adminFor`, `requestIp`, `can` (Task 6); `AUDIT_ACTION_LABEL`, `auditActionLabel`, `describeChange`, `formatDhaka`, `ADMIN_ROLE_LABEL` (Tasks 6, 8); `first`, `parsePage`, `pageCount`, `EXPORT_LIMIT`, `SearchParams` (Task 9); `csvFilename`, `toCsv` (Task 9); `AdminActionForm` (Task 11); `parseId`.
- Produces:
  - `query.ts`: `AUDIT_PAGE_SIZE = 50`, `type AuditQuery = { admin; action; restaurant; from; to; page }`, `parseAuditQuery(params)`, `auditQueryString(query, changes?)`, `auditRpcArgs(query, pageSize)`, `dhakaDayStart(day)`, `nextDay(day)`.
  - `loadAuditEntries(query: AuditQuery, pageSize?): Promise<AuditPage>`.
  - `/admin/audit`: h1 **Audit log**; search form **Filter the audit log** (**Admin**, **Action**, **From**, **To**, button **Apply**); link **Download CSV**; one table row per entry (When, Admin, Action, Restaurant, Target, Reason, Change, IP); nav **Pages**. `GET /admin/audit/export?…` → CSV for admins, 404 otherwise.
  - `/admin/settings`: h1 **Settings**; region **Platform settings** with form **Save settings** (**New restaurant sign-ups open**, **Show announcement banner to restaurant staff**, **Banner text (English)**, **Max tables**, **Max staff**, **Max dishes**, **Storage (MB)**, **AI imports per month**, **Reason**) for owner admins, or "Only owner admins can change platform settings."; region **Admins** (table). `updatePlatformSettings(_prev: AdminFormState, form): Promise<AdminFormState>` — `Settings saved.`
  - `src/lib/settings.ts`: `publicSettingsSchema`, `type PublicSettings = { signupsOpen: boolean; banner: string | null }`, `FALLBACK_SETTINGS`, `parsePublicSettings(data)`; `src/lib/settings-server.ts`: `loadPublicSettings(): Promise<PublicSettings>`.
  - Staff layout: `<div role="note" aria-label="Announcement from Servdeck">` with the banner text when on.
  - `/signup` while closed: heading **Sign-ups are paused**, no form; `signUp` returns `New restaurant sign-ups are paused right now. Please try again later.`; `/login` hides **Create an account** while closed.

- [ ] **Step 1: Write the failing unit tests**

Append to `tests/unit/admin-query.test.ts` (and add `auditQueryString, auditRpcArgs, parseAuditQuery` to its import from `@/lib/admin/query`):

```ts
describe('audit log query', () => {
  const ADMIN = '0a0a0a0a-0000-4000-8000-000000000001'
  const RESTAURANT = '0b0b0b0b-0000-4000-8000-000000000002'

  it('reads valid filters and drops the rest', () => {
    expect(parseAuditQuery({ admin: ADMIN, action: 'restaurant_suspended', restaurant: RESTAURANT, from: '2026-11-01', to: '2026-11-30', page: '2' })).toEqual({
      admin: ADMIN,
      action: 'restaurant_suspended',
      restaurant: RESTAURANT,
      from: '2026-11-01',
      to: '2026-11-30',
      page: 2,
    })
    expect(parseAuditQuery({ admin: 'nope', action: 'drop_table', from: '30/11/2026', to: '2026-13-45' })).toEqual({
      admin: null,
      action: null,
      restaurant: null,
      from: null,
      to: null,
      page: 1,
    })
  })

  it('turns Dhaka days into a time range that includes the whole "to" day', () => {
    expect(auditRpcArgs(parseAuditQuery({ from: '2026-11-01', to: '2026-11-30' }), 50)).toEqual({
      p_admin_user_id: undefined,
      p_action: undefined,
      p_restaurant_id: undefined,
      p_from: '2026-11-01T00:00:00+06:00',
      p_to: '2026-12-01T00:00:00+06:00',
      p_page: 1,
      p_page_size: 50,
    })
  })

  it('builds links that keep the filters', () => {
    const query = parseAuditQuery({ restaurant: RESTAURANT, action: 'note_added', page: '3' })
    expect(auditQueryString(query, { page: 1 })).toBe(`?action=note_added&restaurant=${RESTAURANT}`)
    expect(auditQueryString(query, { restaurant: null, page: 1 })).toBe('?action=note_added')
  })
})
```

`tests/unit/settings.test.ts`:

```ts
import { describe, it, expect } from 'vitest'
import { FALLBACK_SETTINGS, parsePublicSettings } from '@/lib/settings'

describe('parsePublicSettings', () => {
  it('reads get_public_settings()', () => {
    expect(parsePublicSettings({ signupsOpen: false, banner: 'Maintenance tonight' })).toEqual({
      signupsOpen: false,
      banner: 'Maintenance tonight',
    })
  })

  it('falls back to open sign-ups and no banner when the answer is unreadable', () => {
    expect(parsePublicSettings(null)).toEqual(FALLBACK_SETTINGS)
    expect(FALLBACK_SETTINGS).toEqual({ signupsOpen: true, banner: null })
  })
})
```

`tests/unit/signup.test.ts`:

```ts
import { describe, it, expect, vi, beforeEach } from 'vitest'

const state = vi.hoisted(() => ({
  signupsOpen: true,
  signUps: 0,
  rpcError: null as { code: string; message: string } | null,
}))

vi.mock('next/navigation', () => ({
  redirect: (url: string) => {
    throw new Error(`NEXT_REDIRECT ${url}`)
  },
}))
vi.mock('@/lib/settings-server', () => ({
  loadPublicSettings: async () => ({ signupsOpen: state.signupsOpen, banner: null }),
}))
vi.mock('@/lib/supabase/server', () => ({
  createClient: async () => ({
    auth: {
      signUp: async () => {
        state.signUps++
        return { data: { session: { access_token: 't' }, user: { id: 'u1' } }, error: null }
      },
    },
    rpc: async () => ({ data: null, error: state.rpcError }),
  }),
}))

import { signUp } from '@/app/signup/actions'

const PAUSED = 'New restaurant sign-ups are paused right now. Please try again later.'

function form() {
  const data = new FormData()
  data.set('restaurantName', 'Dhaka Diner')
  data.set('managerName', 'Maya')
  data.set('email', 'maya@example.com')
  data.set('password', 'correct-horse-42')
  return data
}

beforeEach(() => {
  state.signupsOpen = true
  state.signUps = 0
  state.rpcError = null
  vi.spyOn(console, 'error').mockImplementation(() => {})
})

describe('signUp while sign-ups are closed', () => {
  it('refuses before creating a login', async () => {
    state.signupsOpen = false
    expect(await signUp({}, form())).toEqual({ error: PAUSED })
    expect(state.signUps).toBe(0)
  })

  it('explains the database refusing a restaurant because sign-ups just closed', async () => {
    state.rpcError = { code: 'P0001', message: 'signups_closed' }
    expect(await signUp({}, form())).toEqual({ error: PAUSED })
  })
})
```

`tests/unit/admin-settings-actions.test.ts`:

```ts
import { describe, it, expect, vi, beforeEach } from 'vitest'

const state = vi.hoisted(() => ({
  role: 'owner' as 'owner' | 'support',
  rpc: [] as { fn: string; args: Record<string, unknown> }[],
  revalidated: [] as string[],
}))

vi.mock('server-only', () => ({}))
vi.mock('next/cache', () => ({
  revalidatePath: (path: string) => {
    state.revalidated.push(path)
  },
}))
vi.mock('@/lib/admin/auth', async () => {
  const { can, OWNER_ONLY_MESSAGE } = await vi.importActual<typeof import('@/lib/admin/permissions')>('@/lib/admin/permissions')
  return {
    adminFor: async (action: Parameters<typeof can>[1]) =>
      can(state.role, action)
        ? { ok: true, admin: { userId: 'a1', email: 'olive@example.com', role: state.role, aal: 'aal2', startedAt: 0 } }
        : { ok: false, error: OWNER_ONLY_MESSAGE },
    requestIp: async () => '203.0.113.5',
  }
})
vi.mock('@/lib/supabase/admin', () => ({
  createAdminClient: () => ({
    rpc: async (fn: string, args: Record<string, unknown>) => {
      state.rpc.push({ fn, args })
      return { data: null, error: null }
    },
  }),
}))

import { updatePlatformSettings } from '@/app/admin/(panel)/settings/actions'
import { OWNER_ONLY_MESSAGE } from '@/lib/admin/permissions'

const FIELDS = {
  bannerTextEn: '',
  maxTables: '30',
  maxStaff: '15',
  maxDishes: '200',
  storageMb: '100',
  aiImportsPerMonth: '5',
  reason: 'Spam sign-ups',
}

function form(fields: Record<string, string>) {
  const data = new FormData()
  for (const [key, value] of Object.entries(fields)) data.set(key, value)
  return data
}

beforeEach(() => {
  state.role = 'owner'
  state.rpc = []
  state.revalidated = []
})

describe('updatePlatformSettings', () => {
  it('is for owner admins only', async () => {
    state.role = 'support'
    expect(await updatePlatformSettings({}, form(FIELDS))).toEqual({ error: OWNER_ONLY_MESSAGE })
    expect(state.rpc).toEqual([])
  })

  it('needs banner text when the banner is on', async () => {
    expect(await updatePlatformSettings({}, form({ ...FIELDS, bannerEnabled: 'on' }))).toMatchObject({
      error: 'Write the banner text or turn the banner off',
    })
  })

  it('closes sign-ups and saves the defaults', async () => {
    expect(await updatePlatformSettings({}, form(FIELDS))).toEqual({ message: 'Settings saved.' })
    expect(state.rpc).toEqual([
      {
        fn: 'admin_update_settings',
        args: {
          p_admin_id: 'a1',
          p_signups_open: false,
          p_banner_enabled: false,
          p_banner_text_en: '',
          p_default_max_tables: 30,
          p_default_max_staff: 15,
          p_default_max_dishes: 200,
          p_default_storage_mb: 100,
          p_default_ai_imports_per_month: 5,
          p_reason: 'Spam sign-ups',
          p_ip: '203.0.113.5',
        },
      },
    ])
    expect(state.revalidated).toEqual(['/admin/settings', '/signup', '/login'])
  })
})
```

- [ ] **Step 2: Run them to make sure they fail**

Run: `npx vitest run tests/unit/admin-query.test.ts tests/unit/settings.test.ts tests/unit/signup.test.ts tests/unit/admin-settings-actions.test.ts`
Expected: FAIL — `parseAuditQuery` is not exported; `@/lib/settings` and the settings actions do not resolve; `signUp` creates a login while sign-ups are closed.

- [ ] **Step 3: Implement the audit query, public settings and the sign-ups check**

Append to `src/lib/admin/query.ts` (and add `import { parseId } from '@/lib/actions'` and `import { AUDIT_ACTION_LABEL } from './format'` at the top):

```ts
export const AUDIT_PAGE_SIZE = 50

export type AuditQuery = {
  admin: string | null
  action: string | null
  restaurant: string | null
  from: string | null
  to: string | null
  page: number
}

const DAY = /^\d{4}-\d{2}-\d{2}$/

function day(value: string): string | null {
  if (!DAY.test(value)) return null
  const date = new Date(`${value}T00:00:00Z`)
  return !Number.isNaN(date.getTime()) && date.toISOString().slice(0, 10) === value ? value : null
}

export function parseAuditQuery(params: SearchParams): AuditQuery {
  const action = first(params.action)
  return {
    admin: parseId(first(params.admin)),
    action: Object.hasOwn(AUDIT_ACTION_LABEL, action) ? action : null,
    restaurant: parseId(first(params.restaurant)),
    from: day(first(params.from)),
    to: day(first(params.to)),
    page: parsePage(first(params.page)),
  }
}

/** Midnight in Dhaka (UTC+6 all year) at the start of a YYYY-MM-DD day. */
export function dhakaDayStart(day: string): string {
  return `${day}T00:00:00+06:00`
}

export function nextDay(day: string): string {
  const date = new Date(`${day}T00:00:00Z`)
  date.setUTCDate(date.getUTCDate() + 1)
  return date.toISOString().slice(0, 10)
}

/** admin_audit_entries() arguments: "from" is inclusive, "to" includes that whole day. */
export function auditRpcArgs(query: AuditQuery, pageSize: number) {
  return {
    p_admin_user_id: query.admin ?? undefined,
    p_action: query.action ?? undefined,
    p_restaurant_id: query.restaurant ?? undefined,
    p_from: query.from ? dhakaDayStart(query.from) : undefined,
    p_to: query.to ? dhakaDayStart(nextDay(query.to)) : undefined,
    p_page: query.page,
    p_page_size: pageSize,
  }
}

export function auditQueryString(query: AuditQuery, changes: Partial<AuditQuery> = {}): string {
  const q = { ...query, ...changes }
  const params = new URLSearchParams()
  if (q.admin) params.set('admin', q.admin)
  if (q.action) params.set('action', q.action)
  if (q.restaurant) params.set('restaurant', q.restaurant)
  if (q.from) params.set('from', q.from)
  if (q.to) params.set('to', q.to)
  if (q.page > 1) params.set('page', String(q.page))
  const text = params.toString()
  return text ? `?${text}` : ''
}
```

In `src/lib/admin/load.ts`, extend the `./query` import with `auditRpcArgs, AUDIT_PAGE_SIZE, type AuditQuery`, the `./schemas` import with `auditPageSchema, type AuditPage`, and append:

```ts
export async function loadAuditEntries(query: AuditQuery, pageSize: number = AUDIT_PAGE_SIZE): Promise<AuditPage> {
  const { data, error } = await createAdminClient().rpc('admin_audit_entries', auditRpcArgs(query, pageSize))
  if (error) throw error
  return auditPageSchema.parse(data)
}
```

`src/lib/settings.ts`:

```ts
import { z } from 'zod'

// Platform switches anyone may read (get_public_settings()): whether sign-ups are open and the staff banner.

export const publicSettingsSchema = z.object({ signupsOpen: z.boolean(), banner: z.string().nullable() })
export type PublicSettings = z.infer<typeof publicSettingsSchema>

/** If the read fails: sign-ups stay open (create_restaurant_with_manager checks again in the database), no banner. */
export const FALLBACK_SETTINGS: PublicSettings = { signupsOpen: true, banner: null }

export function parsePublicSettings(data: unknown): PublicSettings {
  const parsed = publicSettingsSchema.safeParse(data)
  return parsed.success ? parsed.data : FALLBACK_SETTINGS
}
```

`src/lib/settings-server.ts`:

```ts
import { createClient } from '@/lib/supabase/server'
import { FALLBACK_SETTINGS, parsePublicSettings, type PublicSettings } from './settings'

/** One small RPC (anon or signed in). A failure never blocks the page. */
export async function loadPublicSettings(): Promise<PublicSettings> {
  const supabase = await createClient()
  const { data, error } = await supabase.rpc('get_public_settings')
  if (error) {
    console.error('get_public_settings failed', error.code, error.message)
    return FALLBACK_SETTINGS
  }
  return parsePublicSettings(data)
}
```

In `src/app/signup/actions.ts`, add `import { loadPublicSettings } from '@/lib/settings-server'` and `const SIGNUPS_PAUSED = 'New restaurant sign-ups are paused right now. Please try again later.'`; right after the `if (!parsed.success) …` line insert

```ts
  // Closed by a Servdeck admin: refuse before creating a login (the database refuses the restaurant too).
  if (!(await loadPublicSettings()).signupsOpen) return { error: SIGNUPS_PAUSED }
```

and replace

```ts
  if (rpcError) {
    console.error('create_restaurant_with_manager failed', rpcError.code, rpcError.message)
    return { error: 'Could not create your restaurant. Please try again.' }
  }
```

with

```ts
  if (rpcError) {
    console.error('create_restaurant_with_manager failed', rpcError.code, rpcError.message)
    if (rpcError.message === 'signups_closed') return { error: SIGNUPS_PAUSED }
    return { error: 'Could not create your restaurant. Please try again.' }
  }
```

- [ ] **Step 4: Write the settings action**

`src/app/admin/(panel)/settings/actions.ts`:

```ts
'use server'

import { revalidatePath } from 'next/cache'
import { createAdminClient } from '@/lib/supabase/admin'
import { adminFor, requestIp } from '@/lib/admin/auth'
import { adminRpcFailure } from '@/lib/admin/errors'
import { checkbox, limitFields, settingsFormSchema } from '@/lib/admin/forms'
import { firstIssue, formValues } from '@/lib/forms'
import type { AdminFormState } from '../admin-action-form'

/** Owner admins: the sign-ups switch, the staff banner and the Free-plan defaults for new restaurants. */
export async function updatePlatformSettings(_prev: AdminFormState, form: FormData): Promise<AdminFormState> {
  const gate = await adminFor('update_settings')
  if (!gate.ok) return { error: gate.error }
  const parsed = settingsFormSchema.safeParse({
    signupsOpen: checkbox(form, 'signupsOpen'),
    bannerEnabled: checkbox(form, 'bannerEnabled'),
    bannerTextEn: form.get('bannerTextEn') ?? '',
    ...limitFields(form),
    reason: form.get('reason') ?? '',
  })
  if (!parsed.success) return { error: firstIssue(parsed.error), values: formValues(form) }
  const s = parsed.data
  const { error } = await createAdminClient().rpc('admin_update_settings', {
    p_admin_id: gate.admin.userId,
    p_signups_open: s.signupsOpen,
    p_banner_enabled: s.bannerEnabled,
    p_banner_text_en: s.bannerTextEn,
    p_default_max_tables: s.maxTables,
    p_default_max_staff: s.maxStaff,
    p_default_max_dishes: s.maxDishes,
    p_default_storage_mb: s.storageMb,
    p_default_ai_imports_per_month: s.aiImportsPerMonth,
    p_reason: s.reason,
    p_ip: await requestIp(),
  })
  if (error) return { error: adminRpcFailure('admin_update_settings', error), values: formValues(form) }
  revalidatePath('/admin/settings')
  revalidatePath('/signup')
  revalidatePath('/login')
  return { message: 'Settings saved.' }
}
```

- [ ] **Step 5: Run the unit tests**

Run: `npx vitest run tests/unit/admin-query.test.ts tests/unit/settings.test.ts tests/unit/signup.test.ts tests/unit/admin-settings-actions.test.ts`
Expected: PASS (15 tests).

- [ ] **Step 6: Write the audit log screen and its CSV**

`src/app/admin/(panel)/audit/page.tsx`:

```tsx
import type { Metadata } from 'next'
import Link from 'next/link'
import { DownloadIcon } from '@/components/icons'
import { Field, Select } from '@/components/field'
import { requireAdmin } from '@/lib/admin/auth'
import { AUDIT_ACTION_LABEL, auditActionLabel, describeChange, formatDhaka } from '@/lib/admin/format'
import { loadAdmins, loadAuditEntries } from '@/lib/admin/load'
import { ADMIN_ROLE_LABEL } from '@/lib/admin/permissions'
import { AUDIT_PAGE_SIZE, auditQueryString, pageCount, parseAuditQuery, type SearchParams } from '@/lib/admin/query'

export const metadata: Metadata = { title: 'Audit log' }

const COLUMNS = ['When', 'Admin', 'Action', 'Restaurant', 'Target', 'Reason', 'Change', 'IP']

export default async function AuditPage({ searchParams }: { searchParams: Promise<SearchParams> }) {
  await requireAdmin()
  const query = parseAuditQuery(await searchParams)
  const [log, admins] = await Promise.all([loadAuditEntries(query), loadAdmins()])
  const pages = pageCount(log.total, AUDIT_PAGE_SIZE)
  const here = (changes: Parameters<typeof auditQueryString>[1]) => `/admin/audit${auditQueryString(query, changes)}`

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="page-title">Audit log</h1>
          <p className="text-sm text-neutral-500">Every admin action and failed admin login. Entries can&apos;t be edited or deleted.</p>
        </div>
        <a href={`/admin/audit/export${auditQueryString(query, { page: 1 })}`} className="btn-secondary">
          <DownloadIcon />
          Download CSV
        </a>
      </div>

      <form
        method="get"
        role="search"
        aria-label="Filter the audit log"
        className="card grid gap-3 p-4 sm:grid-cols-2 sm:p-6 lg:grid-cols-[repeat(4,minmax(0,1fr))_auto] lg:items-end"
      >
        {query.restaurant && <input type="hidden" name="restaurant" value={query.restaurant} />}
        <Select
          label="Admin"
          name="admin"
          defaultValue={query.admin ?? ''}
          options={[{ value: '', label: 'All admins' }, ...admins.map((a) => ({ value: a.userId, label: a.email ?? a.userId }))]}
        />
        <Select
          label="Action"
          name="action"
          defaultValue={query.action ?? ''}
          options={[{ value: '', label: 'All actions' }, ...Object.entries(AUDIT_ACTION_LABEL).map(([value, label]) => ({ value, label }))]}
        />
        <Field label="From" name="from" type="date" defaultValue={query.from ?? ''} />
        <Field label="To" name="to" type="date" defaultValue={query.to ?? ''} />
        <button className="btn">Apply</button>
      </form>

      {query.restaurant && (
        <p className="text-sm text-neutral-600">
          Showing one restaurant.{' '}
          <Link href={here({ restaurant: null, page: 1 })} className="font-medium text-brand hover:underline">
            Show every restaurant
          </Link>
        </p>
      )}

      <div className="card overflow-x-auto">
        <table className="w-full min-w-[1080px] text-sm">
          <caption className="sr-only">
            Audit log, page {query.page} of {pages}
          </caption>
          <thead className="bg-mist text-left text-xs font-semibold uppercase tracking-wide text-neutral-500">
            <tr>
              {COLUMNS.map((column) => (
                <th key={column} scope="col" className="px-4 py-3">
                  {column}
                </th>
              ))}
            </tr>
          </thead>
          <tbody className="divide-y divide-line">
            {log.rows.length === 0 ? (
              <tr>
                <td colSpan={COLUMNS.length} className="px-4 py-6 text-center text-neutral-500">
                  No entries match.
                </td>
              </tr>
            ) : (
              log.rows.map((entry) => (
                <tr key={entry.id} className="align-top">
                  <td className="whitespace-nowrap px-4 py-3 tabular-nums">{formatDhaka(entry.createdAt)}</td>
                  <td className="px-4 py-3">
                    {entry.adminEmail ?? '—'}
                    {entry.adminRole && <p className="text-xs text-neutral-500">{ADMIN_ROLE_LABEL[entry.adminRole]}</p>}
                  </td>
                  <td className="px-4 py-3 font-medium text-ink">{auditActionLabel(entry.action)}</td>
                  <td className="px-4 py-3">
                    {entry.restaurantId ? (
                      <Link href={`/admin/audit?restaurant=${entry.restaurantId}`} className="hover:underline">
                        {entry.restaurantName ?? 'Restaurant'}
                      </Link>
                    ) : (
                      '—'
                    )}
                  </td>
                  <td className="px-4 py-3">{entry.targetLabel ?? '—'}</td>
                  <td className="px-4 py-3">{entry.reason ?? '—'}</td>
                  <td className="px-4 py-3 text-xs text-neutral-600">{describeChange(entry.before, entry.after) || '—'}</td>
                  <td className="px-4 py-3 tabular-nums text-neutral-500">{entry.ip ?? '—'}</td>
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>

      <nav aria-label="Pages" className="flex items-center justify-between gap-3 text-sm">
        {query.page > 1 ? <Link href={here({ page: query.page - 1 })} className="btn-secondary">Previous page</Link> : <span />}
        <span className="tabular-nums text-neutral-600">
          Page {Math.min(query.page, pages)} of {pages}
        </span>
        {query.page < pages ? <Link href={here({ page: query.page + 1 })} className="btn-secondary">Next page</Link> : <span />}
      </nav>
    </div>
  )
}
```

`src/app/admin/(panel)/audit/loading.tsx`:

```tsx
import { Bone, LoadingShell } from '@/components/skeleton'

export default function AuditLoading() {
  return (
    <LoadingShell className="space-y-6">
      <Bone className="h-8 w-40" />
      <div className="card grid gap-3 p-4 sm:grid-cols-4 sm:p-6">
        {[0, 1, 2, 3].map((i) => (
          <Bone key={i} className="h-10 w-full" />
        ))}
      </div>
      <div className="card space-y-3 p-4">
        {Array.from({ length: 10 }, (_, i) => (
          <Bone key={i} className="h-8 w-full" />
        ))}
      </div>
    </LoadingShell>
  )
}
```

`src/app/admin/(panel)/audit/export/route.ts`:

```ts
import { checkAdmin } from '@/lib/admin/auth'
import { csvFilename, toCsv } from '@/lib/admin/csv'
import { auditActionLabel } from '@/lib/admin/format'
import { loadAuditEntries } from '@/lib/admin/load'
import { EXPORT_LIMIT, parseAuditQuery } from '@/lib/admin/query'

/** The filtered audit log as CSV (newest first, first 5000 entries). Admins only; others get a 404. */
export async function GET(request: Request): Promise<Response> {
  const gate = await checkAdmin()
  if (!gate.ok) return new Response('Not found', { status: 404 })
  const query = parseAuditQuery(Object.fromEntries(new URL(request.url).searchParams))
  const log = await loadAuditEntries({ ...query, page: 1 }, EXPORT_LIMIT)
  const csv = toCsv(
    ['Time (UTC)', 'Admin', 'Admin role', 'Action', 'Restaurant', 'Restaurant ID', 'Target', 'Reason', 'Before', 'After', 'IP'],
    log.rows.map((entry) => [
      entry.createdAt,
      entry.adminEmail,
      entry.adminRole,
      auditActionLabel(entry.action),
      entry.restaurantName,
      entry.restaurantId,
      entry.targetLabel,
      entry.reason,
      entry.before === null ? '' : JSON.stringify(entry.before),
      entry.after === null ? '' : JSON.stringify(entry.after),
      entry.ip,
    ]),
  )
  return new Response(csv, {
    headers: {
      'Content-Type': 'text/csv; charset=utf-8',
      'Content-Disposition': `attachment; filename="${csvFilename('audit-log')}"`,
      'Cache-Control': 'no-store',
    },
  })
}
```

- [ ] **Step 7: Write the settings screen**

`src/app/admin/(panel)/settings/page.tsx`:

```tsx
import type { Metadata } from 'next'
import { Checkbox, Field, TextArea } from '@/components/field'
import { requireAdmin } from '@/lib/admin/auth'
import { formatDhaka } from '@/lib/admin/format'
import { loadAdmins, loadPlatformSettings } from '@/lib/admin/load'
import { ADMIN_ROLE_LABEL, can } from '@/lib/admin/permissions'
import { AdminActionForm } from '../admin-action-form'
import { updatePlatformSettings } from './actions'

export const metadata: Metadata = { title: 'Settings' }

const LIMIT_FIELDS = [
  ['Max tables', 'maxTables', 1, 1000],
  ['Max staff', 'maxStaff', 1, 500],
  ['Max dishes', 'maxDishes', 1, 5000],
  ['Storage (MB)', 'storageMb', 1, 100000],
  ['AI imports per month', 'aiImportsPerMonth', 0, 1000],
] as const

export default async function SettingsPage() {
  const admin = await requireAdmin()
  const [settings, admins] = await Promise.all([loadPlatformSettings(), loadAdmins()])
  const owner = can(admin.role, 'update_settings')

  return (
    <div className="max-w-5xl space-y-6">
      <div>
        <h1 className="page-title">Settings</h1>
        <p className="text-sm text-neutral-500">Platform-wide switches. Changes apply at once and are logged.</p>
      </div>

      <section aria-label="Platform settings" className="card space-y-4 p-4 sm:p-6">
        <h2 className="text-base font-semibold">Platform settings</h2>
        {owner ? (
          <AdminActionForm label="Save settings" tone="primary" action={updatePlatformSettings}>
            <Checkbox label="New restaurant sign-ups open" name="signupsOpen" defaultChecked={settings.signupsOpen} />
            <Checkbox label="Show announcement banner to restaurant staff" name="bannerEnabled" defaultChecked={settings.bannerEnabled} />
            <TextArea label="Banner text (English)" name="bannerTextEn" rows={2} maxLength={280} defaultValue={settings.bannerTextEn} />
            <fieldset className="space-y-3">
              <legend className="text-sm font-semibold text-ink">Default limits for new restaurants (Free plan)</legend>
              <div className="grid gap-3 sm:grid-cols-3 lg:grid-cols-5">
                {LIMIT_FIELDS.map(([label, name, min, max]) => (
                  <Field
                    key={name}
                    label={label}
                    name={name}
                    type="number"
                    min={min}
                    max={max}
                    defaultValue={settings.defaults[name]}
                    required
                  />
                ))}
              </div>
            </fieldset>
          </AdminActionForm>
        ) : (
          <>
            <p className="text-sm text-neutral-500">Only owner admins can change platform settings.</p>
            <dl className="grid gap-3 text-sm sm:grid-cols-2">
              <div>
                <dt className="text-neutral-500">Sign-ups</dt>
                <dd className="font-medium">{settings.signupsOpen ? 'Open' : 'Closed'}</dd>
              </div>
              <div>
                <dt className="text-neutral-500">Banner</dt>
                <dd className="font-medium">{settings.bannerEnabled ? settings.bannerTextEn : 'Off'}</dd>
              </div>
            </dl>
          </>
        )}
        <p className="text-xs text-neutral-500">Last changed {formatDhaka(settings.updatedAt)}.</p>
      </section>

      <section aria-label="Admins" className="card overflow-hidden">
        <div className="space-y-1 p-4 sm:p-6">
          <h2 className="text-base font-semibold">Admins</h2>
          <p className="text-sm text-neutral-500">
            Add or remove admins from the command line: <code className="rounded bg-mist px-1">npm run admin:add -- &lt;email&gt; &lt;owner|support&gt;</code>
          </p>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full min-w-[640px] text-sm">
            <thead className="bg-mist text-left text-xs font-semibold uppercase tracking-wide text-neutral-500">
              <tr>
                <th scope="col" className="px-4 py-3">Email</th>
                <th scope="col" className="px-4 py-3">Role</th>
                <th scope="col" className="px-4 py-3">Authenticator</th>
                <th scope="col" className="px-4 py-3">Last login</th>
                <th scope="col" className="px-4 py-3">Added</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-line">
              {admins.map((entry) => (
                <tr key={entry.userId}>
                  <td className="px-4 py-3">{entry.email ?? '—'}</td>
                  <td className="px-4 py-3">{ADMIN_ROLE_LABEL[entry.role]}</td>
                  <td className="px-4 py-3">
                    <span className={`chip ${entry.totpVerified ? 'bg-brand-tint text-brand-strong' : 'bg-amber-50 text-amber-800'}`}>
                      {entry.totpVerified ? 'Set up' : 'Not set up'}
                    </span>
                  </td>
                  <td className="px-4 py-3 tabular-nums">{formatDhaka(entry.lastLoginAt)}</td>
                  <td className="px-4 py-3 tabular-nums">{formatDhaka(entry.createdAt, false)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>
    </div>
  )
}
```

`src/app/admin/(panel)/settings/loading.tsx`:

```tsx
import { Bone, LoadingShell } from '@/components/skeleton'

export default function SettingsLoading() {
  return (
    <LoadingShell className="max-w-5xl space-y-6">
      <Bone className="h-8 w-40" />
      <div className="card space-y-4 p-5">
        <Bone className="h-4 w-48" />
        <Bone className="h-24 w-full" />
      </div>
      <div className="card space-y-3 p-5">
        {[0, 1, 2].map((i) => (
          <Bone key={i} className="h-8 w-full" />
        ))}
      </div>
    </LoadingShell>
  )
}
```

- [ ] **Step 8: Show the banner to staff and close sign-up when it is closed**

`src/app/app/announcement-banner.tsx`:

```tsx
import { InfoIcon } from '@/components/icons'

/** Servdeck's message to every restaurant's staff (admin Settings), e.g. planned maintenance. */
export function AnnouncementBanner({ text }: { text: string | null }) {
  if (!text) return null
  return (
    <div
      role="note"
      aria-label="Announcement from Servdeck"
      className="mb-6 flex items-start gap-2 rounded-lg border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-900 print:hidden"
    >
      <InfoIcon className="mt-0.5 h-4 w-4 shrink-0" />
      <p>{text}</p>
    </div>
  )
}
```

In `src/app/app/layout.tsx`, add the imports

```tsx
import { loadPublicSettings } from '@/lib/settings-server'
import { AnnouncementBanner } from './announcement-banner'
```

replace

```tsx
  const staff = await requireStaff(undefined, { allowMustChangePassword: true })
```

with

```tsx
  const [staff, settings] = await Promise.all([
    requireStaff(undefined, { allowMustChangePassword: true }),
    loadPublicSettings(),
  ])
```

and replace

```tsx
      <main className="px-4 py-6 print:p-0 lg:col-start-2 lg:row-start-2 lg:px-8 lg:py-8">{children}</main>
```

with

```tsx
      <main className="px-4 py-6 print:p-0 lg:col-start-2 lg:row-start-2 lg:px-8 lg:py-8">
        <AnnouncementBanner text={settings.banner} />
        {children}
      </main>
```

Move the client form out of the sign-up page: create `src/app/signup/signup-form.tsx` with the current contents of `src/app/signup/page.tsx`, changing only `export default function SignUpPage()` to `export function SignUpForm()` (every label, button and link stays the same). Then replace `src/app/signup/page.tsx` with:

```tsx
import Link from 'next/link'
import { AuthShell } from '@/components/auth-shell'
import { loadPublicSettings } from '@/lib/settings-server'
import { SignUpForm } from './signup-form'

export default async function SignUpPage() {
  const settings = await loadPublicSettings()
  if (!settings.signupsOpen) {
    return (
      <AuthShell
        title="Sign-ups are paused"
        subtitle="We aren't taking new restaurants right now. Please check back soon."
        footer={
          <>
            Already have an account?{' '}
            <Link href="/login" className="font-medium text-brand underline-offset-4 hover:underline">
              Log in
            </Link>
          </>
        }
      >
        <p className="text-sm text-neutral-600">
          Expecting to join Servdeck? Contact the Servdeck team and we&apos;ll set you up.
        </p>
      </AuthShell>
    )
  }
  return <SignUpForm />
}
```

In `src/app/login/page.tsx`, add `import { loadPublicSettings } from '@/lib/settings-server'`, add `const settings = await loadPublicSettings()` after reading `searchParams`, and replace the `footer={…}` prop with

```tsx
      footer={
        settings.signupsOpen ? (
          <>
            New restaurant?{' '}
            <Link href="/signup" className="font-medium text-brand underline-offset-4 hover:underline">
              Create an account
            </Link>
          </>
        ) : undefined
      }
```

- [ ] **Step 9: Write the e2e spec**

`e2e/admin-settings.spec.ts`:

```ts
import { test, expect, type BrowserContext, type Page } from '@playwright/test'
import { signUpManager } from './helpers'
import {
  logInAndEnrol,
  openRestaurant,
  removePlatformAdmin,
  restorePlatformSettings,
  seedPlatformAdmin,
  submitAdminLogin,
  type SeededAdmin,
} from './admin-helpers'

test.describe.configure({ mode: 'serial', timeout: 120_000 })

let owner: SeededAdmin
let restaurantName: string
let manager: Page
let adminContext: BrowserContext
let admin: Page

test.beforeAll(async ({ browser }) => {
  owner = await seedPlatformAdmin('owner')
  restaurantName = `Admin Settings Cafe ${Date.now()}`
  manager = await browser.newPage()
  await signUpManager(manager, restaurantName)
  adminContext = await browser.newContext()
  admin = await adminContext.newPage()
  await logInAndEnrol(admin, owner)
})

test.afterAll(async () => {
  // Never leave sign-ups closed or the banner on for the other specs.
  if (owner) await restorePlatformSettings(owner)
  await adminContext?.close()
  await manager?.close()
  await removePlatformAdmin(owner)
})

async function saveSettings(change: (form: ReturnType<Page['getByRole']>) => Promise<void>, reason: string) {
  await admin.goto('/admin/settings')
  const form = admin.getByRole('form', { name: 'Save settings' })
  await change(form)
  await form.getByLabel('Reason').fill(reason)
  await form.getByRole('button', { name: 'Save settings' }).click()
  await expect(form.getByRole('status')).toHaveText('Settings saved.')
}

test('the audit log lists admin actions and failed admin logins', async ({ browser }) => {
  const stranger = await browser.newContext()
  const page = await stranger.newPage()
  await submitAdminLogin(page, { email: owner.email, password: 'not-the-password' })
  await expect(page.getByRole('form', { name: 'Admin login' }).getByRole('alert')).toHaveText('Wrong email or password')
  await stranger.close()

  await openRestaurant(admin, restaurantName)
  const note = admin.getByRole('form', { name: 'Add note' })
  await note.getByLabel('Note').fill('Owner asked about printing QR cards (e2e)')
  await note.getByRole('button', { name: 'Add note' }).click()
  await expect(note.getByRole('status')).toHaveText('Note added.')

  await admin.getByRole('link', { name: 'Audit log for this restaurant' }).click()
  await expect(admin.getByRole('heading', { name: 'Audit log', level: 1 })).toBeVisible()
  await expect(admin.getByRole('row').filter({ hasText: 'Added a note' })).toContainText(owner.email)

  await admin.goto('/admin/audit?action=login_failed')
  await expect(admin.getByRole('row').filter({ hasText: owner.email }).first()).toContainText('Failed login')
})

test('closing sign-ups hides the sign-up form until they reopen', async ({ page }) => {
  await saveSettings((form) => form.getByLabel('New restaurant sign-ups open').uncheck(), 'Spam sign-ups (e2e)')
  await page.goto('/signup')
  await expect(page.getByRole('heading', { name: 'Sign-ups are paused' })).toBeVisible()
  await expect(page.getByRole('button', { name: 'Create restaurant' })).toHaveCount(0)
  await page.goto('/login')
  await expect(page.getByRole('link', { name: 'Create an account' })).toHaveCount(0)

  await saveSettings((form) => form.getByLabel('New restaurant sign-ups open').check(), 'Spam stopped (e2e)')
  await page.goto('/signup')
  await expect(page.getByRole('button', { name: 'Create restaurant' })).toBeVisible()
})

test('the announcement banner reaches restaurant staff', async () => {
  const text = 'Servdeck maintenance tonight at 11 pm (e2e)'
  await saveSettings(async (form) => {
    await form.getByLabel('Show announcement banner to restaurant staff').check()
    await form.getByLabel('Banner text (English)').fill(text)
  }, 'Planned maintenance (e2e)')
  await manager.goto('/app')
  await expect(manager.getByRole('note', { name: 'Announcement from Servdeck' })).toHaveText(text)

  await saveSettings((form) => form.getByLabel('Show announcement banner to restaurant staff').uncheck(), 'Maintenance done (e2e)')
  await manager.reload()
  await expect(manager.getByRole('note', { name: 'Announcement from Servdeck' })).toHaveCount(0)
})
```

- [ ] **Step 10: Run the checks and the specs**

Run: `npm test && npx tsc --noEmit && npm run lint && npm run test:e2e -- e2e/admin-settings.spec.ts e2e/auth.spec.ts --workers=1`
Expected: unit PASS (baseline + 129); Playwright `7 passed` (admin-settings 3, auth 4 — sign-up still works when open).

- [ ] **Step 11: Commit**

```bash
git add src/lib/admin/query.ts src/lib/admin/load.ts "src/app/admin/(panel)/audit" "src/app/admin/(panel)/settings" src/lib/settings.ts src/lib/settings-server.ts src/app/app/announcement-banner.tsx src/app/app/layout.tsx src/app/signup src/app/login/page.tsx e2e/admin-settings.spec.ts tests/unit/admin-query.test.ts tests/unit/settings.test.ts tests/unit/signup.test.ts tests/unit/admin-settings-actions.test.ts
git commit -m "feat: add the admin audit log and platform settings, the staff announcement banner and the sign-ups switch" -m "Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
```

---
### Task 14: Storage hygiene — upload folders, per-restaurant quota, orphan sweep — and the last silent dish-editor actions

Open sign-up must not let anyone fill the bucket: uploads are allowed only as `<restaurant>/(items|logo)/<uuid>.<ext>` by an active manager with room left in the restaurant's `storage_mb`, managers get a clear "storage is full" message, and owner admins can sweep files nothing uses any more from Settings. The roadmap's "Later" list is closed too: removing a dish photo, deleting an option group and deleting an option now report failures instead of failing silently.

**Files:**
- Create: `supabase/migrations/20261130000160_storage_hygiene.sql`
- Create: `supabase/tests/storage_hygiene.test.sql`
- Modify: `supabase/tests/menu_rls.test.sql` (three folder assertions use real file names)
- Modify: `src/lib/storage.ts`, `src/app/app/settings/actions.ts` (`uploadLogo`), `src/app/app/menu/items/[id]/actions.ts` (`uploadDishPhoto`, `removeDishPhoto`, `deleteOptionGroup`, `deleteOption`), `src/app/app/menu/items/[id]/photo-form.tsx`, `src/app/app/menu/items/[id]/option-groups.tsx`
- Modify: `src/lib/admin/schemas.ts` (+ `orphanListSchema`), `src/app/admin/(panel)/settings/actions.ts` (+ `sweepOrphanFiles`), `src/app/admin/(panel)/settings/page.tsx` (Storage section)
- Modify: `src/lib/supabase/database.types.ts` (regenerated)
- Test: `tests/unit/storage-quota.test.ts`, `tests/unit/admin-sweep.test.ts`, `tests/unit/menu-item-actions.test.ts`

**Interfaces:**
- Consumes: `manages_storage_folder`, `is_manager_of` (Task 2); `admin_actor` (Task 1); `restaurants.storage_mb` (Task 1); `storageFullMessage` (Task 3); `removeStorageObjects` (Task 10); `recordAdminAction`, `adminFor`, `requestIp`, `reasonSchema` (Task 6); `AdminActionForm` (Task 11); `imagePath()` (`src/lib/images.ts`).
- Produces:
  - Internal `storage_used_bytes(p_restaurant_id uuid) → bigint`; `can_upload_menu_image(p_name text) → boolean` (`authenticated`); policy "menu images: managers upload" now `with check (bucket_id = 'menu-images' and public.can_upload_menu_image(name))`; `get_storage_usage(p_restaurant_id uuid) → { usedBytes, quotaMb }` (managers; `42501 not_allowed` otherwise); `admin_orphan_objects(p_admin_id uuid, p_limit int default 1000) → string[]` (owner admins, service role; oldest first); indexes `menu_items_photo_path_idx`, `restaurants_logo_path_idx`.
  - `UploadResult` failure gains `quotaMb?: number`; `uploadImage` checks `get_storage_usage` first.
  - `removeDishPhoto(itemId, _prev, _form)`, `deleteOptionGroup(itemId, groupId, _prev, _form)`, `deleteOption(itemId, optionId, _prev, _form)` → `Promise<FormState>` (`Photo removed`, `Group deleted`, `Option deleted`; `Dish not found`, `Option group not found`, `Option not found`).
  - `orphanListSchema`; `sweepOrphanFiles(_prev: AdminFormState, form): Promise<AdminFormState>` — `No orphan files found.` / `Removed <n> orphan file(s).`; Settings region **Storage** with form **Remove orphan files** (owner admins).

- [ ] **Step 1: Write the failing pgTAP file and isolate the folder tests**

`supabase/tests/storage_hygiene.test.sql`:

```sql
begin;
create extension if not exists pgtap with schema extensions;
select plan(17);

-- Fixtures (run as postgres, which bypasses RLS)
insert into auth.users (id, email) values
  ('f6000000-0000-0000-0000-0000000000a1', 'p6store-mona@example.com'),
  ('f6000000-0000-0000-0000-0000000000a2', 'p6store-wasi@example.com'),
  ('f6000000-0000-0000-0000-0000000000b1', 'p6store-bina@example.com'),
  ('f6000000-0000-0000-0000-0000000000c1', 'p6store-olive@example.com'),
  ('f6000000-0000-0000-0000-0000000000c2', 'p6store-sami@example.com');
insert into public.platform_admins (user_id, role) values
  ('f6000000-0000-0000-0000-0000000000c1', 'owner'),
  ('f6000000-0000-0000-0000-0000000000c2', 'support');
insert into public.restaurants (id, name, slug) values
  ('f6f6f6f6-0000-0000-0000-000000000001', 'P6 Storage Alpha', 'p6store-alpha-test'),
  ('f6f6f6f6-0000-0000-0000-000000000002', 'P6 Storage Beta', 'p6store-beta-test');
insert into public.staff (restaurant_id, user_id, name, role, phone, is_owner) values
  ('f6f6f6f6-0000-0000-0000-000000000001', 'f6000000-0000-0000-0000-0000000000a1', 'Store Mona', 'manager', null, true),
  ('f6f6f6f6-0000-0000-0000-000000000001', 'f6000000-0000-0000-0000-0000000000a2', 'Store Wasi', 'waiter', '+8801866999002', false),
  ('f6f6f6f6-0000-0000-0000-000000000002', 'f6000000-0000-0000-0000-0000000000b1', 'Store Bina', 'manager', null, true);
insert into public.menu_categories (id, restaurant_id, name_en) values
  ('f6e00000-0000-0000-0000-000000000001', 'f6f6f6f6-0000-0000-0000-000000000001', 'Mains');
insert into public.menu_items (restaurant_id, category_id, name_en, price, photo_path) values
  ('f6f6f6f6-0000-0000-0000-000000000001', 'f6e00000-0000-0000-0000-000000000001', 'Store Biryani', 25000,
   'f6f6f6f6-0000-0000-0000-000000000001/items/f6100000-0000-4000-8000-000000000001.png');
update public.restaurants
set logo_path = 'f6f6f6f6-0000-0000-0000-000000000001/logo/f6100000-0000-4000-8000-000000000002.png', storage_mb = 10
where id = 'f6f6f6f6-0000-0000-0000-000000000001';

-- Objects: a dish photo, a logo, an old orphan and a brand-new unsaved upload (1.2 MB in all).
set local role service_role;
set local request.jwt.claims to '{"role":"service_role"}';
insert into storage.objects (bucket_id, name, metadata, created_at) values
  ('menu-images', 'f6f6f6f6-0000-0000-0000-000000000001/items/f6100000-0000-4000-8000-000000000001.png', '{"size": 600000}', '2000-01-01'),
  ('menu-images', 'f6f6f6f6-0000-0000-0000-000000000001/logo/f6100000-0000-4000-8000-000000000002.png', '{"size": 400000}', '2000-01-01'),
  ('menu-images', 'f6f6f6f6-0000-0000-0000-000000000001/items/f6100000-0000-4000-8000-000000000003.jpg', '{"size": 100000}', '2000-01-01'),
  ('menu-images', 'f6f6f6f6-0000-0000-0000-000000000001/items/f6100000-0000-4000-8000-000000000004.jpg', '{"size": 100000}', now());
reset role;

select is(public.storage_used_bytes('f6f6f6f6-0000-0000-0000-000000000001'), 1200000::bigint,
  'a restaurant''s storage is the sum of its folder');
select has_index('public', 'menu_items', 'menu_items_photo_path_idx', 'the sweep finds dish photos by index');
select has_index('public', 'restaurants', 'restaurants_logo_path_idx', 'the sweep finds logos by index');
select ok(
  (select count(*) from pg_policies
   where schemaname = 'storage' and tablename = 'objects' and policyname = 'menu images: managers upload'
     and with_check like '%can_upload_menu_image%') = 1,
  'uploads go through can_upload_menu_image');

-- Mona, manager of Alpha
set local role authenticated;
set local request.jwt.claims to '{"sub":"f6000000-0000-0000-0000-0000000000a1","role":"authenticated"}';
select ok(public.can_upload_menu_image('f6f6f6f6-0000-0000-0000-000000000001/items/f6100000-0000-4000-8000-000000000009.png'),
  'a manager uploads a dish photo with a generated name into their folder');
select ok(public.can_upload_menu_image('f6f6f6f6-0000-0000-0000-000000000001/logo/f6100000-0000-4000-8000-000000000009.webp'),
  'and a logo');
select ok(not public.can_upload_menu_image('f6f6f6f6-0000-0000-0000-000000000001/menus/f6100000-0000-4000-8000-000000000009.png'),
  'only the items/ and logo/ folders take uploads');
select ok(not public.can_upload_menu_image('f6f6f6f6-0000-0000-0000-000000000001/items/x.png'),
  'only names the app generates are accepted');
select ok(not public.can_upload_menu_image('f6f6f6f6-0000-0000-0000-000000000002/items/f6100000-0000-4000-8000-000000000009.png'),
  'not into another restaurant''s folder');
reset role;
update public.restaurants set storage_mb = 1 where id = 'f6f6f6f6-0000-0000-0000-000000000001';
set local role authenticated;
select ok(not public.can_upload_menu_image('f6f6f6f6-0000-0000-0000-000000000001/items/f6100000-0000-4000-8000-000000000009.png'),
  'not once the folder holds the quota');
select is(public.get_storage_usage('f6f6f6f6-0000-0000-0000-000000000001'), '{"usedBytes": 1200000, "quotaMb": 1}'::jsonb,
  'managers can see how full their photo storage is');
reset role;
update public.restaurants set storage_mb = 10, status = 'suspended' where id = 'f6f6f6f6-0000-0000-0000-000000000001';
set local role authenticated;
select ok(not public.can_upload_menu_image('f6f6f6f6-0000-0000-0000-000000000001/items/f6100000-0000-4000-8000-000000000009.png'),
  'nor while the restaurant is suspended');
reset role;
update public.restaurants set status = 'active' where id = 'f6f6f6f6-0000-0000-0000-000000000001';

-- Wasi, waiter
set local role authenticated;
set local request.jwt.claims to '{"sub":"f6000000-0000-0000-0000-0000000000a2","role":"authenticated"}';
select ok(not public.can_upload_menu_image('f6f6f6f6-0000-0000-0000-000000000001/items/f6100000-0000-4000-8000-000000000009.png'),
  'waiters never upload');
select throws_ok($$ select public.get_storage_usage('f6f6f6f6-0000-0000-0000-000000000001') $$,
  '42501', 'not_allowed', 'and do not see the storage use');
reset role;

-- Orphan sweep list
set local role service_role;
set local request.jwt.claims to '{"role":"service_role"}';
select ok(
  (select o ? 'f6f6f6f6-0000-0000-0000-000000000001/items/f6100000-0000-4000-8000-000000000003.jpg'
          and not o ? 'f6f6f6f6-0000-0000-0000-000000000001/items/f6100000-0000-4000-8000-000000000001.png'
          and not o ? 'f6f6f6f6-0000-0000-0000-000000000001/logo/f6100000-0000-4000-8000-000000000002.png'
          and not o ? 'f6f6f6f6-0000-0000-0000-000000000001/items/f6100000-0000-4000-8000-000000000004.jpg'
   from (select public.admin_orphan_objects('f6000000-0000-0000-0000-0000000000c1') as o) x),
  'the sweep lists old files no dish or logo uses, never used or brand-new ones');
select throws_ok($$ select public.admin_orphan_objects('f6000000-0000-0000-0000-0000000000c2') $$,
  '42501', 'owner_only', 'only owner admins sweep storage');
reset role;

select ok(
  not has_function_privilege('anon', 'public.can_upload_menu_image(text)', 'execute')
    and not has_function_privilege('authenticated', 'public.admin_orphan_objects(uuid, int)', 'execute')
    and has_function_privilege('service_role', 'public.admin_orphan_objects(uuid, int)', 'execute')
    and not has_function_privilege('service_role', 'public.storage_used_bytes(uuid)', 'execute'),
  'storage helpers are only callable by who needs them');

select * from finish();
rollback;
```

In `supabase/tests/menu_rls.test.sql`, make the folder assertions use names that pass every other upload rule, so only the folder decides (roadmap carry-forward). Replace

```sql
select ok(
  public.manages_storage_folder('a1a1a1a1-0000-0000-0000-000000000001/items/x.png'),
  'a manager may write images in their restaurant folder');
select ok(
  not public.manages_storage_folder('b1b1b1b1-0000-0000-0000-000000000002/items/x.png'),
  'a manager may not write images in another restaurant folder');
```

with

```sql
select ok(
  public.manages_storage_folder('a1a1a1a1-0000-0000-0000-000000000001/items/00000000-0000-4000-8000-000000000001.png'),
  'a manager may write images in their restaurant folder');
select ok(
  not public.manages_storage_folder('b1b1b1b1-0000-0000-0000-000000000002/items/00000000-0000-4000-8000-000000000001.png'),
  'a manager may not write images in another restaurant folder');
```

and, in the waiter block, replace

```sql
  not public.manages_storage_folder('a1a1a1a1-0000-0000-0000-000000000001/items/x.png'),
```

with

```sql
  not public.manages_storage_folder('a1a1a1a1-0000-0000-0000-000000000001/items/00000000-0000-4000-8000-000000000001.png'),
```

- [ ] **Step 2: Run them to make sure the new file fails**

Run: `npm run test:db`
Expected: `storage_hygiene.test.sql` errors with `function public.storage_used_bytes(uuid) does not exist`; `menu_rls.test.sql` still passes 45/45; `RESULT: FAIL`.

- [ ] **Step 3: Write the migration**

`supabase/migrations/20261130000160_storage_hygiene.sql`:

```sql
-- Servdeck Plan 6: storage hygiene for open sign-up (roadmap carry-forward). Uploads only into a restaurant's items/
-- and logo/ folders with the names the app generates, a per-restaurant quota, and the list behind the admin's
-- orphan-file sweep. Hosted Supabase: storage.objects.metadata->>'size' holds each object's bytes, and objects are
-- removed through the Storage API (direct deletes from storage.objects are refused), so the sweep only lists here.

-- Internal: bytes in a restaurant's folder of menu-images.
create function public.storage_used_bytes(p_restaurant_id uuid) returns bigint
language sql stable security definer set search_path = '' as $$
  select coalesce(sum(coalesce((o.metadata->>'size')::bigint, 0)), 0)::bigint
  from storage.objects o
  where o.bucket_id = 'menu-images' and o.name like p_restaurant_id::text || '/%'
$$;
revoke execute on function public.storage_used_bytes(uuid) from public, anon, authenticated, service_role;

-- Upload rule: exactly the path imagePath() writes, an active manager of an active restaurant
-- (manages_storage_folder) and room in the quota. The check runs before the new object counts, so the quota can
-- be passed by at most one image (4 MB).
create function public.can_upload_menu_image(p_name text) returns boolean
language plpgsql stable security definer set search_path = '' as $$
declare
  v_restaurant_id uuid;
  v_quota bigint;
begin
  if p_name is null or p_name !~ ('^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/(items|logo)/'
      || '[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\.(jpg|png|webp)$') then
    return false;
  end if;
  if not public.manages_storage_folder(p_name) then
    return false;
  end if;
  v_restaurant_id := split_part(p_name, '/', 1)::uuid;
  select r.storage_mb::bigint * 1048576 into v_quota from public.restaurants r where r.id = v_restaurant_id;
  return public.storage_used_bytes(v_restaurant_id) < v_quota;
end
$$;
revoke execute on function public.can_upload_menu_image(text) from public, anon;
grant execute on function public.can_upload_menu_image(text) to authenticated;

drop policy "menu images: managers upload" on storage.objects;
create policy "menu images: managers upload" on storage.objects
  for insert to authenticated
  with check (bucket_id = 'menu-images' and public.can_upload_menu_image(name));

-- Managers: how full the restaurant's photo storage is (uploads check it first to say so clearly).
create function public.get_storage_usage(p_restaurant_id uuid) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
begin
  if not public.is_manager_of(p_restaurant_id) then
    raise exception 'not_allowed' using errcode = '42501';
  end if;
  return (
    select jsonb_build_object('usedBytes', public.storage_used_bytes(r.id), 'quotaMb', r.storage_mb)
    from public.restaurants r where r.id = p_restaurant_id
  );
end
$$;
revoke execute on function public.get_storage_usage(uuid) from public, anon;
grant execute on function public.get_storage_usage(uuid) to authenticated;

-- Owner admins: menu-images objects older than a day that no dish or logo uses (replaced photos whose removal
-- failed, deleted restaurants' leftovers, uploads that were never saved). Oldest first, at most 1000 per call.
create function public.admin_orphan_objects(p_admin_id uuid, p_limit int default 1000) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
begin
  perform public.admin_actor(p_admin_id, true);
  return coalesce((
    select jsonb_agg(x.name order by x.created_at, x.name)
    from (
      select o.name, o.created_at
      from storage.objects o
      where o.bucket_id = 'menu-images'
        and o.created_at < now() - interval '1 day'
        and not exists (select 1 from public.menu_items i where i.photo_path = o.name)
        and not exists (select 1 from public.restaurants r where r.logo_path = o.name)
      order by o.created_at, o.name
      limit least(greatest(coalesce(p_limit, 1000), 1), 1000)
    ) x
  ), '[]'::jsonb);
end
$$;
revoke execute on function public.admin_orphan_objects(uuid, int) from public, anon, authenticated;
grant execute on function public.admin_orphan_objects(uuid, int) to service_role;

create index menu_items_photo_path_idx on public.menu_items (photo_path) where photo_path is not null;
create index restaurants_logo_path_idx on public.restaurants (logo_path) where logo_path is not null;
```

- [ ] **Step 4: Apply it, run the database tests and regenerate types**

Run: `npm run db:push && npm run test:db && npm run db:types && npx prettier --write src/lib/supabase/database.types.ts`
Expected: `storage_hygiene.test.sql` 17/17, `menu_rls.test.sql` 45/45; `RESULT: PASS` (baseline + 158).

- [ ] **Step 5: Write the failing unit tests**

`tests/unit/storage-quota.test.ts`:

```ts
import { describe, it, expect } from 'vitest'
import { uploadImage } from '@/lib/storage'

function client(usage: { usedBytes: number; quotaMb: number }) {
  const uploads: string[] = []
  const supabase = {
    rpc: async () => ({ data: usage, error: null }),
    storage: {
      from: () => ({
        upload: async (path: string) => {
          uploads.push(path)
          return { data: { path }, error: null }
        },
      }),
    },
  }
  return { supabase: supabase as unknown as Parameters<typeof uploadImage>[0], uploads }
}

const IMAGE = { bytes: new Uint8Array([1, 2, 3]), contentType: 'image/png' as const, ext: 'png' as const }
const RID = '0b0b0b0b-0000-4000-8000-000000000001'

describe('uploadImage and the storage quota', () => {
  it('does not upload into a full folder and says how big the quota is', async () => {
    const { supabase, uploads } = client({ usedBytes: 100 * 1048576, quotaMb: 100 })
    expect(await uploadImage(supabase, RID, 'items', IMAGE)).toEqual({ ok: false, message: 'storage quota reached', quotaMb: 100 })
    expect(uploads).toEqual([])
  })

  it('uploads with a generated name while there is room', async () => {
    const { supabase, uploads } = client({ usedBytes: 1048576, quotaMb: 100 })
    const result = await uploadImage(supabase, RID, 'logo', IMAGE)
    expect(result.ok).toBe(true)
    expect(uploads[0]).toMatch(new RegExp(`^${RID}/logo/[0-9a-f-]{36}\\.png$`))
  })
})
```

`tests/unit/admin-sweep.test.ts`:

```ts
import { describe, it, expect, vi, beforeEach } from 'vitest'

const state = vi.hoisted(() => ({
  role: 'owner' as 'owner' | 'support',
  orphans: [] as string[],
  rpc: [] as { fn: string; args: Record<string, unknown> }[],
  removed: [] as string[][],
}))

vi.mock('server-only', () => ({}))
vi.mock('next/cache', () => ({ revalidatePath: () => {} }))
vi.mock('@/lib/admin/auth', async () => {
  const { can, OWNER_ONLY_MESSAGE } = await vi.importActual<typeof import('@/lib/admin/permissions')>('@/lib/admin/permissions')
  return {
    adminFor: async (action: Parameters<typeof can>[1]) =>
      can(state.role, action)
        ? { ok: true, admin: { userId: 'a1', email: 'olive@example.com', role: state.role, aal: 'aal2', startedAt: 0 } }
        : { ok: false, error: OWNER_ONLY_MESSAGE },
    requestIp: async () => '203.0.113.5',
  }
})
vi.mock('@/lib/supabase/admin', () => ({
  createAdminClient: () => ({
    rpc: async (fn: string, args: Record<string, unknown>) => {
      state.rpc.push({ fn, args })
      return { data: fn === 'admin_orphan_objects' ? state.orphans : null, error: null }
    },
    storage: {
      from: () => ({
        remove: async (paths: string[]) => {
          state.removed.push(paths)
          return { data: [], error: null }
        },
      }),
    },
  }),
}))

import { sweepOrphanFiles } from '@/app/admin/(panel)/settings/actions'
import { OWNER_ONLY_MESSAGE } from '@/lib/admin/permissions'

function form(reason: string) {
  const data = new FormData()
  data.set('reason', reason)
  return data
}

beforeEach(() => {
  state.role = 'owner'
  state.orphans = []
  state.rpc = []
  state.removed = []
})

describe('sweepOrphanFiles', () => {
  it('is for owner admins only', async () => {
    state.role = 'support'
    expect(await sweepOrphanFiles({}, form('Monthly clean-up'))).toEqual({ error: OWNER_ONLY_MESSAGE })
  })

  it('says when there is nothing to remove', async () => {
    expect(await sweepOrphanFiles({}, form('Monthly clean-up'))).toEqual({ message: 'No orphan files found.' })
    expect(state.removed).toEqual([])
  })

  it('removes the listed files and logs how many', async () => {
    state.orphans = ['r1/items/a.png', 'r2/logo/b.webp']
    expect(await sweepOrphanFiles({}, form('Monthly clean-up'))).toEqual({ message: 'Removed 2 orphan files.' })
    expect(state.removed).toEqual([['r1/items/a.png', 'r2/logo/b.webp']])
    expect(state.rpc[1]).toMatchObject({
      fn: 'admin_record',
      args: { p_action: 'storage_swept', p_reason: 'Monthly clean-up', p_after: { found: 2, removed: 2 } },
    })
  })
})
```

`tests/unit/menu-item-actions.test.ts`:

```ts
import { describe, it, expect, vi, beforeEach } from 'vitest'

const state = vi.hoisted(() => ({
  photo: null as string | null,
  deletedRows: [] as { id: string }[],
  removed: [] as string[],
  revalidated: [] as string[],
}))

vi.mock('next/cache', () => ({
  revalidatePath: (path: string) => {
    state.revalidated.push(path)
  },
}))
vi.mock('@/lib/auth/staff', () => ({
  requireStaff: async () => ({ staffId: 's1', restaurantId: 'r1', role: 'manager' }),
}))
vi.mock('@/lib/supabase/server', () => ({
  createClient: async () => ({
    from: () => ({
      select: () => ({ eq: () => ({ eq: () => ({ maybeSingle: async () => ({ data: { photo_path: state.photo }, error: null }) }) }) }),
      update: () => ({ eq: () => ({ eq: async () => ({ error: null }) }) }),
      delete: () => ({
        eq: () => ({ eq: () => ({ eq: () => ({ select: async () => ({ data: state.deletedRows, error: null }) }) }) }),
      }),
    }),
    storage: {
      from: () => ({
        remove: async (paths: string[]) => {
          state.removed.push(...paths)
          return { data: [], error: null }
        },
      }),
    },
  }),
}))

import { deleteOptionGroup, removeDishPhoto } from '@/app/app/menu/items/[id]/actions'

const DISH = '0d0d0d0d-0000-4000-8000-000000000001'
const GROUP = '0e0e0e0e-0000-4000-8000-000000000002'

beforeEach(() => {
  state.photo = null
  state.deletedRows = []
  state.removed = []
  state.revalidated = []
})

describe('dish editor actions report what happened', () => {
  it('removes a dish photo and its file', async () => {
    state.photo = `r1/items/${DISH}.png`
    expect(await removeDishPhoto(DISH, {}, new FormData())).toEqual({ message: 'Photo removed' })
    expect(state.removed).toEqual([`r1/items/${DISH}.png`])
    expect(state.revalidated).toEqual([`/app/menu/items/${DISH}`])
  })

  it('says when an option group was already gone', async () => {
    expect(await deleteOptionGroup(DISH, GROUP, {}, new FormData())).toEqual({ error: 'Option group not found' })
  })
})
```

- [ ] **Step 6: Run them to make sure they fail**

Run: `npx vitest run tests/unit/storage-quota.test.ts tests/unit/admin-sweep.test.ts tests/unit/menu-item-actions.test.ts`
Expected: FAIL — the upload goes through a full folder, `sweepOrphanFiles` is not exported, and the dish-editor actions return `undefined`.

- [ ] **Step 7: Check the quota before uploading**

Replace `src/lib/storage.ts` with:

```ts
import { z } from 'zod'
import type { createClient } from '@/lib/supabase/server'
import { MENU_IMAGES_BUCKET, imagePath, type ImageFile, type ImageKind } from '@/lib/images'

type Client = Awaited<ReturnType<typeof createClient>>

/** quotaMb is set when the restaurant's photo storage is full (show storageFullMessage()). */
export type UploadResult = { ok: true; path: string } | { ok: false; message: string; quotaMb?: number }

const usageSchema = z.object({ usedBytes: z.number(), quotaMb: z.number().int().positive() })

/**
 * Uploads with the manager's own session, so the storage policies decide (never the service role). The policy
 * refuses a full folder; asking first turns that into a clear message. If the usage read fails, the upload is
 * still tried and the policy still decides.
 */
export async function uploadImage(
  supabase: Client,
  restaurantId: string,
  kind: ImageKind,
  image: ImageFile,
): Promise<UploadResult> {
  const { data: usage, error: usageError } = await supabase.rpc('get_storage_usage', { p_restaurant_id: restaurantId })
  if (!usageError) {
    const parsed = usageSchema.safeParse(usage)
    if (parsed.success && parsed.data.usedBytes >= parsed.data.quotaMb * 1048576) {
      return { ok: false, message: 'storage quota reached', quotaMb: parsed.data.quotaMb }
    }
  }
  const path = imagePath(restaurantId, kind, image.ext)
  const { error } = await supabase.storage.from(MENU_IMAGES_BUCKET).upload(path, image.bytes, {
    contentType: image.contentType,
    cacheControl: '31536000', // paths are never reused, so the object can be cached for a year
    upsert: false,
  })
  return error ? { ok: false, message: error.message } : { ok: true, path }
}

/** Best effort: a leftover object is harmless (the admin sweep removes it later), so failures are logged, not shown. */
export async function removeImage(supabase: Client, path: string): Promise<void> {
  const { error } = await supabase.storage.from(MENU_IMAGES_BUCKET).remove([path])
  if (error) console.error('remove image failed', path, error.message)
}
```

In `src/app/app/settings/actions.ts`, extend the limits import to `import { limitMessage, storageFullMessage } from '@/lib/limits'` and, in `uploadLogo`, replace

```ts
  if (!uploaded.ok) return { error: fail('upload logo', { message: uploaded.message }) }
```

with

```ts
  if (!uploaded.ok) {
    return { error: uploaded.quotaMb ? storageFullMessage(uploaded.quotaMb) : fail('upload logo', { message: uploaded.message }) }
  }
```

In `src/app/app/menu/items/[id]/actions.ts`, add `import { storageFullMessage } from '@/lib/limits'`; in `uploadDishPhoto` replace

```ts
  if (!uploaded.ok) return { error: fail('upload dish photo', { message: uploaded.message }) }
```

with

```ts
  if (!uploaded.ok) {
    return {
      error: uploaded.quotaMb ? storageFullMessage(uploaded.quotaMb) : fail('upload dish photo', { message: uploaded.message }),
    }
  }
```

- [ ] **Step 8: Make the last silent dish-editor actions report back (roadmap "Later")**

In `src/app/app/menu/items/[id]/actions.ts`, replace `removeDishPhoto`, `deleteOptionGroup` and `deleteOption` with:

```ts
// useActionState passes (prev, formData) after the bound arguments; both are unused here
/* eslint-disable-next-line @typescript-eslint/no-unused-vars */
export async function removeDishPhoto(itemId: string, _prev: FormState, _form: FormData): Promise<FormState> {
  const staff = await requireStaff(['manager'])
  const id = parseId(itemId)
  if (!id) return { error: DISH_NOT_FOUND }
  const supabase = await createClient()
  const { data: dish, error: readError } = await supabase
    .from('menu_items')
    .select('photo_path')
    .eq('id', id)
    .eq('restaurant_id', staff.restaurantId)
    .maybeSingle()
  if (readError) return { error: fail('read dish', readError) }
  if (!dish) return { error: DISH_NOT_FOUND }
  if (!dish.photo_path) return { message: 'Photo removed' } // already gone (another tab removed it)
  const { error } = await supabase
    .from('menu_items')
    .update({ photo_path: null })
    .eq('id', id)
    .eq('restaurant_id', staff.restaurantId)
  if (error) return { error: fail('clear dish photo', error) }
  await removeImage(supabase, dish.photo_path)
  revalidatePath(dishPath(id))
  return { message: 'Photo removed' }
}

/* eslint-disable-next-line @typescript-eslint/no-unused-vars */
export async function deleteOptionGroup(itemId: string, groupId: string, _prev: FormState, _form: FormData): Promise<FormState> {
  const staff = await requireStaff(['manager'])
  const id = parseId(itemId)
  const gid = parseId(groupId)
  if (!id || !gid) return { error: GROUP_NOT_FOUND }
  const supabase = await createClient()
  // Its options go with it (on delete cascade).
  const { data, error } = await supabase
    .from('option_groups')
    .delete()
    .eq('id', gid)
    .eq('item_id', id)
    .eq('restaurant_id', staff.restaurantId)
    .select('id')
  if (error) return { error: fail('delete option group', error) }
  if (data.length === 0) return { error: GROUP_NOT_FOUND }
  revalidatePath(dishPath(id))
  return { message: 'Group deleted' }
}

/* eslint-disable-next-line @typescript-eslint/no-unused-vars */
export async function deleteOption(itemId: string, optionId: string, _prev: FormState, _form: FormData): Promise<FormState> {
  const staff = await requireStaff(['manager'])
  const id = parseId(itemId)
  const oid = parseId(optionId)
  if (!id || !oid) return { error: OPTION_NOT_FOUND }
  const supabase = await createClient()
  const { data, error } = await supabase
    .from('options')
    .delete()
    .eq('id', oid)
    .eq('restaurant_id', staff.restaurantId)
    .select('id')
  if (error) return { error: fail('delete option', error) }
  if (data.length === 0) return { error: OPTION_NOT_FOUND }
  revalidatePath(dishPath(id))
  return { message: 'Option deleted' }
}
```

(The unit-test mock for `deleteOptionGroup` chains three `eq` calls before `select`, matching the code above.)

In `src/app/app/menu/items/[id]/photo-form.tsx`, replace

```tsx
      {photoUrl && (
        <form action={removeDishPhoto.bind(null, dishId)}>
          <ConfirmSubmit message="Remove this photo?" className="btn-danger">Remove photo</ConfirmSubmit>
        </form>
      )}
```

with

```tsx
      {photoUrl && <RemovePhotoForm dishId={dishId} />}
```

and append:

```tsx
function RemovePhotoForm({ dishId }: { dishId: string }) {
  const [state, formAction, pending] = useActionState<FormState, FormData>(removeDishPhoto.bind(null, dishId), {})
  return (
    <form action={formAction} className="space-y-2">
      <ConfirmSubmit message="Remove this photo?" className="btn-danger" disabled={pending}>Remove photo</ConfirmSubmit>
      {/* Success removes the photo (and this form); only a failure needs words. */}
      {state.error && <FormMessage state={{ error: state.error }} />}
    </form>
  )
}
```

In `src/app/app/menu/items/[id]/option-groups.tsx`, replace

```tsx
      <form action={deleteOptionGroup.bind(null, dishId, group.id)}>
        <ConfirmSubmit message={`Delete the ${group.name_en} group and its options?`} className="btn-danger">
          Delete group
        </ConfirmSubmit>
      </form>
```

with

```tsx
      <DeleteGroupForm dishId={dishId} group={group} />
```

replace

```tsx
      <form action={deleteOption.bind(null, dishId, option.id)} className="mt-1">
        <button className="btn-danger">Delete option</button>
      </form>
```

with

```tsx
      <DeleteOptionForm dishId={dishId} optionId={option.id} />
```

and append:

```tsx
function DeleteGroupForm({ dishId, group }: { dishId: string; group: GroupData }) {
  const [state, formAction, pending] = useActionState<FormState, FormData>(deleteOptionGroup.bind(null, dishId, group.id), {})
  return (
    <form action={formAction} className="space-y-2">
      <ConfirmSubmit message={`Delete the ${group.name_en} group and its options?`} className="btn-danger" disabled={pending}>
        Delete group
      </ConfirmSubmit>
      {state.error && <FormMessage state={{ error: state.error }} />}
    </form>
  )
}

function DeleteOptionForm({ dishId, optionId }: { dishId: string; optionId: string }) {
  const [state, formAction, pending] = useActionState<FormState, FormData>(deleteOption.bind(null, dishId, optionId), {})
  return (
    <form action={formAction} className="mt-1 space-y-2">
      <button disabled={pending} className="btn-danger">Delete option</button>
      {state.error && <FormMessage state={{ error: state.error }} />}
    </form>
  )
}
```

- [ ] **Step 9: Add the sweep to admin Settings**

Append to `src/lib/admin/schemas.ts`:

```ts
/** admin_orphan_objects(): menu-images paths nothing uses. */
export const orphanListSchema = z.array(z.string())
```

In `src/app/admin/(panel)/settings/actions.ts`, add the imports

```ts
import { recordAdminAction } from '@/lib/admin/audit'
import { reasonSchema } from '@/lib/admin/forms'
import { orphanListSchema } from '@/lib/admin/schemas'
import { removeStorageObjects } from '@/lib/admin/storage'
```

(merge `reasonSchema` into the existing `@/lib/admin/forms` import) and append:

```ts
/** Owner admins: remove menu-images files older than a day that no dish or logo uses (up to 1000 per run). */
export async function sweepOrphanFiles(_prev: AdminFormState, form: FormData): Promise<AdminFormState> {
  const gate = await adminFor('sweep_storage')
  if (!gate.ok) return { error: gate.error }
  const reason = reasonSchema.safeParse(form.get('reason') ?? '')
  if (!reason.success) return { error: firstIssue(reason.error), values: formValues(form) }
  const admin = createAdminClient()
  const { data, error } = await admin.rpc('admin_orphan_objects', { p_admin_id: gate.admin.userId })
  if (error) return { error: adminRpcFailure('admin_orphan_objects', error) }
  const paths = orphanListSchema.parse(data)
  if (paths.length === 0) return { message: 'No orphan files found.' }
  const result = await removeStorageObjects(admin, paths)
  const auditError = await recordAdminAction(
    gate.admin.userId,
    'storage_swept',
    { reason: reason.data, after: { found: paths.length, removed: result.removed } },
    await requestIp(),
  )
  if (!result.ok) return { error: `Removed ${result.removed} of ${paths.length} files, then storage refused. Run it again.` }
  if (auditError) return { error: `Removed ${result.removed} files, but the audit entry failed: ${auditError}` }
  const more = paths.length === 1000 ? ' There may be more: run it again.' : ''
  return { message: `Removed ${result.removed} orphan file${result.removed === 1 ? '' : 's'}.${more}` }
}
```

In `src/app/admin/(panel)/settings/page.tsx`, change the actions import to `import { sweepOrphanFiles, updatePlatformSettings } from './actions'` and add this section after the **Admins** section:

```tsx
      <section aria-label="Storage" className="card space-y-4 p-4 sm:p-6">
        <div>
          <h2 className="text-base font-semibold">Storage</h2>
          <p className="text-sm text-neutral-500">
            Uploads go only into a restaurant&apos;s items/ and logo/ folders, up to its storage limit. Files no dish or logo
            has used for a day (replaced photos, deleted restaurants, abandoned uploads) can be removed here.
          </p>
        </div>
        {owner ? (
          <AdminActionForm
            label="Remove orphan files"
            tone="danger"
            action={sweepOrphanFiles}
            confirm="Remove every menu image that no dish or logo uses? This cannot be undone."
          />
        ) : (
          <p className="text-sm text-neutral-500">Only owner admins can remove files.</p>
        )}
      </section>
```

- [ ] **Step 10: Run everything that touches menus, uploads and settings**

Run: `npm test && npx tsc --noEmit && npm run lint && npm run test:e2e -- e2e/menu.spec.ts e2e/settings.spec.ts --workers=1`
Expected: unit PASS (baseline + 136); menu (photo upload/replace/remove, delete option/group) and settings (logo) specs pass under the new upload policy.

- [ ] **Step 11: Commit**

```bash
git add supabase/migrations/20261130000160_storage_hygiene.sql supabase/tests/storage_hygiene.test.sql supabase/tests/menu_rls.test.sql src/lib/supabase/database.types.ts src/lib/storage.ts src/app/app/settings/actions.ts "src/app/app/menu/items/[id]/actions.ts" "src/app/app/menu/items/[id]/photo-form.tsx" "src/app/app/menu/items/[id]/option-groups.tsx" src/lib/admin/schemas.ts "src/app/admin/(panel)/settings/actions.ts" "src/app/admin/(panel)/settings/page.tsx" tests/unit/storage-quota.test.ts tests/unit/admin-sweep.test.ts tests/unit/menu-item-actions.test.ts
git commit -m "feat: restrict uploads to items/ and logo/ within a storage quota, add the admin orphan-file sweep and report dish-editor failures" -m "Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
```

---
### Task 15: Docs, roadmap and full verification

**Files:**
- Modify: `README.md` (Platform admin, plans and limits, storage; Scripts table)
- Modify: `docs/superpowers/plans/2026-11-26-servdeck-roadmap.md` (Plan 6 row, Plan 5 carry-forward, "Later" resolved)

- [ ] **Step 1: Document the admin area**

Add this row to the **Scripts** table in `README.md`:

```markdown
| `npm run admin:add -- <email> <owner\|support>` | Make an account a platform admin (creates it if needed) and print a one-time link to choose a password; `-- --remove <email>` removes the role. Prints no keys — but the link signs its holder in once, so never share it |
```

and append:

```markdown
## Platform admin

- `/admin` is for the Servdeck team only. Admins are created from the command line (`npm run admin:add`), never in the app, and an admin account must not also be restaurant staff. Roles: **owner** (everything) and **support** (read everything, send owner password resets, reset staff passwords, add notes). The database enforces the same split.
- Login: email + password at `/admin/login`, then a 6-digit code from an authenticator app (Supabase MFA, TOTP, `aal2`); the first login walks through setup at `/admin/enroll`. Sessions end 12 hours after the password sign-in; **Log out everywhere** ends every session of the account. TOTP must be on in the Supabase dashboard (Authentication → Multi-Factor; on by default).
- Every admin read and write runs on the server with the service role, through `admin_*` RPCs that only the service role may call; each write checks the admin's role in Postgres and writes `admin_audit_log`, which nobody can edit or delete (insert-only, triggers refuse even the table owner). Failed admin logins are logged too.
- Account actions (restaurant detail page): suspend/reactivate (staff are sent to `/suspended` and every staff RPC and policy refuses them; customers see "temporarily unavailable"; no pushes), close/reopen, delete permanently (closed accounts only, after typing the name: photos, staff logins, then the restaurant), edit profile, change owner email (a password-reset link goes to the new address as its confirmation), owner password-reset email, staff password reset / deactivate / reactivate, release a mobile number (deletes that deactivated login), sign out all users, plan and limits, AI-import and ordering-lock switches, internal notes. Every action asks for a reason.
- Settings: sign-ups open/closed (closed: `/signup` says so and the database refuses new restaurants), the announcement banner shown at the top of every staff page, the Free-plan default limits for new restaurants, the admins list with authenticator status, and the orphan-file sweep.
- Password-reset emails use Supabase's mailer and land on `/auth/recovery`. The built-in mailer only delivers to the project team's addresses, a few per hour: set up custom SMTP before real owners need it, and add `https://<your domain>/auth/recovery` to Authentication → URL Configuration → Redirect URLs in production.

## Plans, limits and storage

- Each restaurant has a plan label (Free / Pro / Custom) and limits: active tables, active staff, dishes, photo storage (MB) and AI imports per month (used once AI menu import exists). New restaurants copy the defaults from admin Settings. Triggers enforce table, staff and dish limits however rows are added; managers see one sentence explaining the limit.
- Uploads go only to `<restaurant>/items/<uuid>.<ext>` and `<restaurant>/logo/<uuid>.<ext>` in `menu-images`, by an active manager, while the restaurant's folder is under its storage limit (checked before each upload, so it can go over by at most one 4 MB image).
- Deleting a dish removes its row with a real `DELETE`. `menu_items` is in the Realtime publication for the kitchen, and Realtime DELETE events are not filtered by RLS, so a subscriber can learn that *some* dish id was deleted. That reveals nothing useful (a random id), so dishes are not soft-deleted; `LiveUpdates` listens to inserts and updates only.
```

- [ ] **Step 2: Update the roadmap**

In `docs/superpowers/plans/2026-11-26-servdeck-roadmap.md`, change the Plan 6 row's first cell to

```markdown
| 6 | **Platform admin** — `2026-11-30-plan-6-platform-admin.md` |
```

(keep the other cells), add `— all items below are in 2026-11-30-plan-6-platform-admin.md.` after the **Plan 6 (Platform admin)** heading line of the carry-forward section, add this block before **Later**:

```markdown
**Plan 5 (AI menu import)** — from Plan 6.
- Refuse a new import when `restaurants.ai_import_enabled` is false or the restaurant already has `ai_imports_per_month` imports this calendar month (Asia/Dhaka), in the database (like the Plan 6 limit triggers, error `limit_ai_imports` with the limit as detail, worded by `limitMessage()`).
- Fill `aiImportsThisMonth` in `admin_overview()` (currently `null`, shown as "Not available yet") and show imports this month on the admin restaurant detail.
- Import photos go through the same storage rules (`can_upload_menu_image`, quota); use a new `imports/` folder only by extending that function and its pgTAP.
```

and replace the two **Later** bullets with:

```markdown
- Resolved in Plan 6: `removeDishPhoto`, `deleteOptionGroup` and `deleteOption` return `FormState` and show failures; `menu_items` DELETE events through Realtime are accepted and documented in the README (a random id leaks nothing useful).
```

- [ ] **Step 3: Run every suite**

```bash
npm run db:push
npm test
npm run test:db
npm run test:e2e -- --workers=1
```

Expected (from Plan 4's stated end; add the same deltas to the baselines you recorded in Task 1 Step 0 if they differ):
- `db:push`: `Remote database is up to date.`
- Unit: 65 files, 591 tests PASS (+26 files, +136 tests).
- pgTAP: `admin_read_rpc` 26, `admin_schema` 30, `admin_write_rpc` 52, `foundation_rls` 56, `help_calls_rls` 29, `help_calls_rpc` 65, `help_escalation` 19, `limits` 15, `menu_rls` 45, `ordering_rls` 27, `ordering_rpc` 83, `ordering_rpc_extra` 21, `push_rpc` 37, `storage_hygiene` 17, `suspension` 18 — `RESULT: PASS` (540).
- Playwright: 60 passed across 16 specs (Plan 4's 51 + admin-auth 3, admin-restaurants 3, admin-settings 3).

- [ ] **Step 4: Lint, type-check and build**

```bash
npm run lint
npx tsc --noEmit
npm run build
```

Expected: no errors; the build lists `/admin`, `/admin/restaurants`, `/admin/restaurants/[id]`, `/admin/restaurants/export`, `/admin/audit`, `/admin/audit/export`, `/admin/settings`, `/admin/login`, `/admin/login/verify`, `/admin/enroll`, `/admin/session-expired`, `/auth/recovery`, `/suspended` and `/signup` as dynamic (`ƒ`).

- [ ] **Step 5: Confirm the service role and secrets stay where they belong**

Run: `grep -rln "createAdminClient" src | sort`
Expected exactly: `src/app/admin/(auth)/login/actions.ts`, `src/app/admin/(panel)/restaurants/[id]/actions.ts`, `src/app/admin/(panel)/settings/actions.ts`, `src/app/api/push/escalations/route.ts`, `src/app/app/staff/actions.ts`, `src/app/t/[qrCode]/help-actions.ts`, `src/app/t/[qrCode]/order-actions.ts`, `src/lib/admin/audit.ts`, `src/lib/admin/auth.ts`, `src/lib/admin/load.ts`, `src/lib/admin/storage.ts` (type import only), `src/lib/push/notify.ts`, `src/lib/push/send.ts`, `src/lib/staff/accounts.ts` (type import only), `src/lib/supabase/admin.ts`.

Run: `grep -rln "SUPABASE_SECRET_KEY" src scripts e2e | sort`
Expected exactly: `e2e/admin-helpers.ts`, `scripts/add-admin.mjs`, `src/lib/supabase/admin.ts`.

Run: `grep -rln "^'use client'" src/app/admin src/app/auth | xargs grep -ln "@/lib/admin/auth\|@/lib/admin/load\|@/lib/admin/audit\|@/lib/supabase/admin"`
Expected: no output (no client component imports the admin gate, loaders, audit writers or the service-role client).

Run: `grep -rn "from('admin_audit_log')\|from('admin_notes')\|from('platform_settings')" src scripts e2e`
Expected: no output (these tables are reached only through RPCs).

Run: `git status --short`
Expected: no `.env.local` and no untracked generated files.

- [ ] **Step 6: Manual smoke test (and the user's own admin account)**

1. Ask the user for the email they want as their admin login (a separate address from any restaurant account), then run `npm run admin:add -- <their email> owner`. Give them the printed link privately (never paste it into a commit, issue or chat log); they open it, choose a password and set up their authenticator app on `/admin/enroll`.
2. As that admin: the Overview shows the dev project's restaurants, today's and 30-day numbers, the sign-ups chart and "Needs attention".
3. Restaurants: search by a staff mobile number from an e2e run, filter **Suspended**, sort by **Last activity**, download the CSV and open it in a spreadsheet (Bangla names intact).
4. On a throwaway e2e restaurant: **Suspend restaurant** → its staff land on `/suspended`, its table page says "temporarily unavailable" → **Reactivate restaurant**. **Close account** → **Delete permanently** with the exact name → `/admin/restaurants?deleted=1`; the Audit log still shows "Deleted restaurant" with its name.
5. Settings: **Remove orphan files** → "No orphan files found." or "Removed n orphan files."; the Admins table shows "Set up" for the user's account.
6. Wait 12 hours (or temporarily set `ADMIN_SESSION_MAX_SECONDS` to 60 locally, try it, and change it back without committing): the next admin page shows "Your admin session ended after 12 hours."

- [ ] **Step 7: Commit**

```bash
git add README.md docs/superpowers/plans/2026-11-26-servdeck-roadmap.md
git commit -m "docs: document the platform admin, plans and limits, storage rules and admin:add; update the roadmap" -m "Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
```

If any check in Steps 3–6 needed a fix, commit it separately:

```bash
git add -A
git commit -m "chore: plan 6 verification fixes" -m "Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
```

---


## Addendum (controller, after the Plan 4 final review — binding)

Plan 6 was drafted while Plan 4 Tasks 10–13 were still being built, and before these changes landed on the Plan 4
branch: the Slate & Emerald restyle (`.superpowers/sdd/restyle-brief.md`), the manager dashboard at `/app`, the
menu options view, the review-fix migration `20261129000200_review_fixes.sql` (re-created `push_recipients`, the
`servdeck-reset-shifts` cron job) and the lazy realtime client. When a task quotes "planned" Plan 4 code, apply its
change as a targeted edit to the CURRENT file; never paste over newer work. All new UI follows the restyle brief.
No `loading.tsx` under `src/app/app/` (lost clicks before hydration); admin pages may use them only if their
actions are verified not to race hydration in e2e.

Extra requirements from the Plan 4 review (add them to the named tasks):
- Task 2: pgTAP — a suspended restaurant's staff are refused by every Plan 4 RPC (`claim_help_call`,
  `complete_help_call`, `set_my_on_shift`, `save_push_subscription`, `delete_push_subscription`,
  `close_session_unpaid`, `confirm_order`) and see nothing through `get_active_help_calls` / `get_today_overview`.
- Task 4: add a non-partial index `help_calls (created_at)` (or `(restaurant_id, created_at)`) for platform stats.
- Tasks 5/10 "Sign out all users": also delete the restaurant's `push_subscriptions` and set `on_shift = false`.
- Tasks 5/12 deactivate / release a number: reopen that member's claimed help calls (`status = 'open'`,
  `claimed_by = null`, `claimed_at = null`) so they escalate again.
- Task 5/10 "Delete permanently": document that the cascade hard-deletes rows of Realtime-published tables
  (`orders`, `table_sessions`, `help_calls`, `menu_items`) — an accepted exception (PK-only DELETE events; the
  restaurant's own staff are deleted too).
- Speed (user requirement): one aggregated query per admin screen, indexed filters/sorts, pagination.

## Self-Review

**Spec coverage (`2026-11-27-platform-admin-controls.md`)**

| Spec | Where |
|---|---|
| §1 Separate `/admin`, only `platform_admins`; managers never reach it, even by URL | Task 6 `requireAdmin`/`checkAdmin` (non-admins → `/admin/login`), Task 7 login refuses non-admins (signed out, logged), Task 8 e2e "closed to restaurant staff" |
| §1 Email + password + TOTP (`aal2`), enrolment on first login | Task 7 (`/admin/login`, `/admin/login/verify`, `/admin/enroll`), Task 8 e2e with RFC 6238 codes (`e2e/totp.ts`) |
| §1 Admins created only by a script with the server key | Task 7 `scripts/add-admin.mjs` (`npm run admin:add`, `--remove`); no UI path (Settings is read-only for admins) |
| §1 Roles owner / support with the listed split | Task 6 `permissions.ts` + Task 1/5 `admin_actor`, `admin_action_role` (pgTAP: support refused 9 owner actions, allowed notes, staff password reset, owner reset); Task 11 e2e support |
| §1 Server-side service role behind `requireAdmin()`; nothing admin ships to the browser | Global Constraints call-site list; Task 4/10/12/13/14 RPCs are service-role only; Task 15 Step 5 greps |
| §1 12-hour sessions; "Log out everywhere" | Task 6 `session.ts` + `checkAdmin`, Task 7 `/admin/session-expired`, Task 8 `logOutEverywhere` (global sign-out, audited) |
| §2 Overview KPIs, today and 30 days (orders, GMV, help calls, AOV), AI imports, 30-day sign-ups chart, needs attention | Task 4 `admin_overview`/`admin_attention`, Task 8 page + server SVG chart; AI imports "Not available yet" (deviation b) |
| §3 List: search name/owner email/staff mobile, filters, sorts, columns, CSV | Task 4 `admin_list_restaurants` (+ trigram index), Task 9 page, query parser, CSV route (404 for non-admins, e2e in Task 11) |
| §3 Detail: profile, settings, usage vs limits, staff (masked mobile, last sign-in, push), tables, menu summary, recent orders + today, notes, audit slice | Task 4 `admin_restaurant_detail`, Task 11 page |
| §4 Suspend / reactivate (staff blocked, RPCs refuse, customers unavailable, ordering stops) | Task 2 (freeze + gate + `/suspended`), Task 5 RPC, Task 10/11 action + form, Task 11 e2e |
| §4 Close account / reopen | Task 1 enum value, Task 5 status transitions, Task 11 forms |
| §4 Delete permanently (closed only, typed name; data, staff logins, storage files) | Task 5 begin/finish RPCs, Task 10 action (storage → Auth → restaurant), audit keeps a name snapshot (Task 1 no FKs; pgTAP) |
| §4 Edit profile | Task 5 `admin_update_restaurant_profile`, Task 10/11 |
| §4 Change owner email + confirmation | Task 12 (`updateUserById` with `email_confirm: false`, reset link to the new address — deviation a) |
| §4 Owner password-reset email | Task 12 `sendOwnerPasswordReset` + Task 7 `/auth/recovery` |
| §4 Reset a staff password (temporary, forced change) | Task 12 with the shared `issueTempPassword` and `admin_flag_staff_password_reset` |
| §4 Deactivate / reactivate staff | Task 5 `admin_set_staff_active` (+ staff limit on reactivation), Task 12 |
| §4 Release a mobile number | Task 5 `admin_staff_target('release')`, Task 12 `releaseStaffNumber` (deletes the login; `closed_by` index from Task 2) |
| §4 Sign out all of a restaurant's users | Task 5 `admin_sign_out_restaurant` (auth.sessions), Task 10/11 (deviation c) |
| §4 Plan and limits, enforced in the database | Task 1 columns + defaults, Task 3 triggers + manager messages, Task 5 RPC, Task 11 form + e2e |
| §4 Feature switches (AI import, force ordering paused) | Task 1 columns, Task 3 lock trigger + Settings note, Task 5 RPC (deviation e), Task 11 form |
| §4 Internal notes (owner, support) | Task 1 table, Task 5 RPC, Task 10/11 form, Task 13 e2e |
| §4 Every action: reason, confirmation, audit | `admin_check_reason` in every write RPC, `AdminActionForm` (reason + `confirm`), `write_admin_audit` in the same transaction |
| §5 Sign-ups open/closed | Task 2 database check, Task 13 page/action/login link + e2e |
| §5 Announcement banner | Task 1 settings + public RPC, Task 13 staff layout banner + e2e |
| §5 Default limits | Task 1 defaults trigger, Task 5 `admin_update_settings`, Task 13 form |
| §5 Admins list with 2FA status and last login | Task 4 `admin_list_admins` (`auth.mfa_factors`), Task 13 table |
| §6 Audit log: who, role, action, target, reason, before/after, IP, time; failed logins | Task 1 table + writers (+ throttle), Task 6 IP, Task 13 screen |
| §6 Insert-only (no grants, trigger refuses) | Task 1 revokes + `refuse_audit_change` triggers (pgTAP: update/delete/truncate refused for the owner) |
| §6 Filters (admin, action, restaurant, date) + CSV | Task 4 `admin_audit_entries`, Task 13 page + export + e2e |
| §7 Storage quota and upload folders | Task 14 `can_upload_menu_image` policy + `get_storage_usage` + manager message |
| §7 Orphan-file sweep from Settings | Task 14 `admin_orphan_objects` + `sweepOrphanFiles` |
| §7 Rate limits stay; suspended restaurants get no pushes | Unchanged since Plan 4 (`push_recipients`, escalation check `status = 'active'`, which now also excludes `closed`) |

**Roadmap carry-forward → Plan 6**

| Item | Where |
|---|---|
| Release-number vs `keep_staff_logins` | Release deletes the Auth user (Task 12); the trigger is untouched |
| Storage quota, orphan sweep, items/ + logo/ only; rewrite the `menu_rls` folder tests | Task 14 (menu_rls assertions use real file names so only the folder decides) |
| Suspension freezes staff (`acting_staff_id`/`is_staff_of` check status) | Task 2 (also `is_manager_of`, `manages_storage_folder`; pgTAP) |
| Index `table_sessions.closed_by` | Task 2 |
| "Later": silent `removeDishPhoto` / `deleteOptionGroup` / `deleteOption` | Task 14 Step 8 |
| "Later": `menu_items` hard-delete Realtime events | Accepted and documented (Task 15 README) |

**Decisions given for this plan** — `/admin` + `requireAdmin(roles?)` (Task 6) · roles owner/support with role, created_at, last_login_at (Task 1) · TOTP `aal2` with enrolment (Task 7) · service-role server modules only, listed call sites (Global Constraints, Task 15 greps) · `admin:add` bootstrap with a printed recovery link and no secrets (Task 7) · `closed` status + `status_reason` (Tasks 1, 5) · suspension blocks login (gate), RPCs, customers, pushes (Task 2) · plan + limits with settings defaults, database enforcement, manager messages (Tasks 1, 3, 14) · `ai_import_enabled`, forced ordering pause (Tasks 1, 3, 5) · notes (Tasks 1, 5) · platform settings: sign-ups, banner (EN), defaults; signup page and staff layout (Tasks 1, 2, 13) · insert-only audit with everything listed, failed logins (Task 1) · reason on every action, typed name for delete (Tasks 5, 10, 11) · delete removes storage, staff logins, then the restaurant; audit survives (Tasks 5, 10) · release by deleting the Auth user (cascade; `closed_by`/`claimed_by` set null; index) (Tasks 2, 12) · owner reset email, owner email change with `email_confirm: false` and a documented confirmation (Task 12) · staff reset/deactivate reuse the staff helpers (Task 12) · sign out all users (Tasks 5, 10) · screens: overview + SVG chart, list with search/filters/sort/25 per page/CSV, detail with actions, settings with admins and sweep, audit with filters and CSV (Tasks 8–14) · speed: one RPC per screen, indexes, pagination, `loading.tsx` everywhere (Tasks 4, 8, 9, 11, 13) · tests: pgTAP for every RPC/policy, support refusals, insert-only, limits, freezing, sign-ups closed; unit tests for parsers and helpers; e2e for login with TOTP, suspend/reactivate, audit, support refusal, sign-ups closed (+ banner, limits, CSV gating).

**Placeholder scan** — every step has complete code or an exact command with its expected output. The two edits that depend on Plan 4's unfinished Tasks 10–13 (`setTableActive`, `setStaffActive`) quote the exact lines Plan 4 writes.

**Type consistency** — `AdminRole`/`AdminAction` (Task 6) are used unchanged by `adminFor` and every action; `AdminSession` fields (`userId`, `email`, `role`, `aal`, `startedAt`) match the test mocks in Tasks 10, 12, 13, 14; `AdminFormState` (Task 11) is the state of every admin form and action; RPC argument names (`p_admin_id`, `p_restaurant_id`, `p_staff_id`, `p_status`, `p_reason`, `p_ip`, `p_plan`, `p_max_tables`, `p_max_staff`, `p_max_dishes`, `p_storage_mb`, `p_ai_imports_per_month`, `p_ai_import_enabled`, `p_ordering_locked`, `p_body`, `p_active`, `p_purpose`, `p_confirm_name`, `p_signups_open`, `p_banner_enabled`, `p_banner_text_en`, `p_default_*`, `p_search`, `p_phone`, `p_sort`, `p_page`, `p_page_size`, `p_admin_user_id`, `p_action`, `p_from`, `p_to`) are identical in SQL, the generated types, the actions and the unit tests; the JSON keys of `admin_overview`, `admin_list_restaurants`, `admin_restaurant_detail`, `admin_audit_entries`, `admin_list_admins`, `admin_get_settings`, `admin_staff_target` and `admin_begin_restaurant_delete` match the zod schemas in `src/lib/admin/schemas.ts`.
