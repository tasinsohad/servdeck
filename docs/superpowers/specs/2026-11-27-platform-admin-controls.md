# Servdeck platform admin: the controls you need

The admin panel (`/admin`) is where you, the Servdeck operator, run the business: see every restaurant, support their
owners and staff, stop abuse, and keep a record of everything you did. This extends spec §5.5. Plan 6 builds it.

## 1. Who can get in (security first)
| Control | Why |
|---|---|
| Separate `/admin` area, only for accounts in `platform_admins` | Restaurant managers must never reach it, even by URL. |
| Admins log in with email + password **and an authenticator-app code (TOTP 2FA, Supabase MFA, `aal2`)**; first login walks through enrolment | One stolen password must not hand over every client. |
| Admin accounts are created only by a command-line script with the server key (`npm run admin:add`), never in the UI | No self-signup, no escalation path from the web. |
| Two roles: **owner** (everything) and **support** (read everything; reset passwords; no suspend, delete, limits or settings) | Lets you hire support staff later without giving away the keys. |
| Every admin query runs server-side with the service role, behind `requireAdmin()`; nothing admin-related ships to the browser bundle | The secret key and other restaurants' data never reach a browser. |
| Admin sessions time out after 12 hours; "Log out everywhere" button | Shared or lost laptops. |

## 2. See the whole business — Overview
- Restaurants: total, active (ordered in the last 7 days), new this week, suspended.
- Today and last 30 days: orders, paid revenue across all restaurants (GMV, ৳), help calls, average order value.
- AI menu imports this month (when Plan 5 lands).
- Signups over the last 30 days (simple bar chart) and a "needs attention" list: restaurants with no menu or no
  tables a day after signup, restaurants whose escalated help calls go unanswered, accounts near their limits.

## 3. Find and inspect any client — Restaurants
- **List:** search by restaurant name, owner email or a staff mobile number; filter by status (active / suspended /
  closed) and plan; sort by signup date, last activity, orders. Columns: name, owner, status, plan, signup date,
  tables, staff, orders (7 days), revenue (30 days), last activity. Export the list as CSV.
- **Detail:** profile (name, slug, logo, created, owner name and email), settings (wait time, confirm-first-order,
  ordering paused), usage vs limits, staff list (name, role, masked mobile, active, last sign-in, push enabled),
  tables (count, active), read-only menu summary, recent orders and today's numbers, internal notes, and that
  restaurant's slice of the audit log.

## 4. Control an account — actions on a restaurant
Every action asks for a **reason**, shows a confirmation, and writes to the audit log.
| Action | Effect | Role |
|---|---|---|
| **Suspend / reactivate** | Suspended: staff can't log in or act (RPCs refuse; `acting_staff_id` checks status), customer pages show "temporarily unavailable", ordering stops. | owner |
| **Close account** | Permanent stop (status `closed`), data kept for records; can be reopened by an owner admin. | owner |
| **Delete permanently** | Only for a closed account, after typing the restaurant name: deletes the restaurant, its data, its staff logins and its storage files. | owner |
| **Edit profile** | Restaurant name, slug, owner name. | owner |
| **Change owner email** | When the owner lost access to their email (support case); sends a confirmation to the new address. | owner |
| **Send password-reset email** to the owner | Self-service recovery. | owner, support |
| **Reset a staff password** | New temporary password shown once; forces a change at next login (same as the manager's tool). | owner, support |
| **Deactivate / reactivate a staff member** | Same as the manager's tool, for when the owner is unreachable. | owner |
| **Release a mobile number** held by a deactivated account | Deletes that staff login so the number can be used elsewhere (resolves the `keep_staff_logins` constraint). | owner |
| **Sign out all of a restaurant's users** | Revokes sessions, e.g. after a breach. | owner |
| **Set plan and limits** | Plan label (Free / Pro / Custom) and limits: max tables, staff, dishes, storage (MB), AI imports per month. Enforced in the database when the restaurant adds things. | owner |
| **Feature switches** | Turn AI menu import on/off per restaurant; force "ordering paused". | owner |
| **Internal notes** | Private notes on the account (support history). Never shown to the restaurant. | owner, support |

## 5. Platform-wide switches — Settings
- **New signups open / closed** (kill switch if open signup is abused).
- **Announcement banner** shown to all restaurant staff (e.g. planned maintenance), with on/off and text.
- **Default limits** for new restaurants (the "Free" plan values).
- **Admins** list (read-only in the UI; add/remove via the script) with their 2FA status and last login.

## 6. Accountability — Audit log
- Every admin action and every failed admin login: who, role, action, target restaurant/user, reason, before/after
  values for edits, IP and time.
- Insert-only: no one, including admins, can edit or delete entries (no update/delete grants, trigger refuses).
- Filter by admin, action, restaurant and date; export CSV.

## 7. Hygiene and abuse (background)
- Per-restaurant storage quota and upload folders limited to `items/` and `logo/`.
- Orphan-file sweep (files no longer referenced by a dish or logo), run by an owner admin from Settings.
- Rate limits stay as built (orders, help calls); suspended restaurants get no pushes.

## Out of scope for now
Billing and invoices (no payments in v1), email campaigns.

Logging in *as* a restaurant was out of scope here (too risky without consent flows). It was added on 2026-12-22 at the
owner's request with these safeguards: owner admins only, a 4-hour limit, a banner, audit entries, changes logged under
the admin's name, and a section in the Terms. See "Manage account" in the README.
