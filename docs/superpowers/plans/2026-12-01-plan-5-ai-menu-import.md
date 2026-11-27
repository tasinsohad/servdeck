# Servdeck Plan 5: AI menu import — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

> **Approval.** The user approved building this whole plan ("build all"): three new migrations on the hosted Supabase **dev** project, pgTAP fixtures there (always rolled back) and e2e data there (throwaway restaurants). Two things need the user's own hands: (1) **their Claude API key** — they put `ANTHROPIC_API_KEY=<key>` into the git-ignored `.env.local` themselves (and into the host's environment for production). No agent ever asks for, reads, prints, copies or writes the key's value; agents only add the variable's **name** to `.env.example`. (2) **The manual check with real photos** in Task 10, Step 6, which spends real API credit, so the user runs it.

> **Addendum-aware.** Plan 6 (platform admin) lands **before** this plan. Every task below edits the files as they are after Plan 6 and the Plan 4 restyle — never paste a quoted block over newer work. Where a step quotes existing code (Plan 6's `src/lib/limits.ts`, `src/lib/storage.ts`, `can_upload_menu_image`, `admin_orphan_objects`, the admin schemas and pages), first open the current file and compare; if the surrounding text differs, make the same targeted change to what is there. Do not revert anything from the restyle brief, Plan 4's review fixes or Plan 6. No `loading.tsx` under `src/app/app/`.

**Goal:** A manager uploads 1–5 photos of the printed menu, Claude reads them in the background into a bilingual draft (categories, dishes, prices, option groups), the manager reviews and fixes everything on one screen — unreadable or uncertain prices are flagged and must be fixed — and one database call adds it all to the menu; Servdeck's per-restaurant switch and monthly limit (Plan 6) are enforced, and the admin overview shows real AI-import numbers.

**Architecture:** A new `menu_imports` table (SELECT-only RLS for managers) changes only through `security definer` RPCs: managers call `create_menu_import` (switch, monthly limit, one at a time, photo paths), `discard_menu_import` and `apply_menu_import` (re-validates the reviewed payload with the menu forms' rules and inserts categories, dishes, option groups and options in one transaction, idempotently); the **service role** calls `claim_menu_import` and `finish_menu_import`. The browser uploads each photo through its own server action (Vercel's 4.5 MB request cap), then `startMenuImport` creates the import, schedules `runMenuImport` with `after()` and redirects to a progress page that polls every 3 s. `runMenuImport` (server-only, service role) downloads the photos, calls the configured-or-null menu reader — Claude Opus 5.5 through `client.beta.messages.parse()` with a Zod structured-output schema and the server-side refusal fallback, or a canned reader when `SERVDECK_FAKE_AI=1` outside production — converts the answer into a review draft (prices to poisha with the existing money helpers, flags, "auto-translated" marks) and stores it. The review screen is one client-side JSON document edited with pure helpers; the same helpers build the apply payload.

**Tech Stack:** Next.js 16.4.6 (App Router, `after()` from `next/server`, `maxDuration` route segment config, server actions), React 19.3, TypeScript 5.9, Tailwind CSS v4 (Slate & Emerald restyle), `@supabase/ssr` 0.12.7 + `@supabase/supabase-js` 2.119.2 (Postgres, Storage), **`@anthropic-ai/sdk` 1.8.0** (exact pin; new dependency), zod 4.6, Vitest 5 (unit), pgTAP via `scripts/run-pgtap.mjs`, Playwright 1.65 (end-to-end).

Spec: `docs/superpowers/specs/2026-11-26-servdeck-design.md` (§2 "Menu items" and "Menu import", §3 `importMenu` and Storage "menu-import images", §4 `menu_imports`, §5.4 "Import from photo", §5.5 "AI menu imports this month", §6 "AI import fails or misreads", §8 "AI import") · Platform-admin controls: `docs/superpowers/specs/2026-11-27-platform-admin-controls.md` (feature switch, AI imports per month) · Roadmap: `docs/superpowers/plans/2026-11-26-servdeck-roadmap.md` (Plan 5 row and the "Plan 5 (AI menu import) — from Plan 6" carry-forward that Plan 6 Task 15 adds) · Previous plans: `2026-11-26-plan-1-foundation.md`, `2026-11-26-plan-2-menu.md`, `2026-11-28-plan-3-ordering.md`, `2026-11-29-plan-4-waiters.md`, `2026-11-30-plan-6-platform-admin.md`. The roadmap's "Later" dish-editor void actions (`removeDishPhoto`, `deleteOptionGroup`, `deleteOption`) are done by Plan 6 Task 14 Step 8, so nothing here touches them.

## Global Constraints

- Package manager: **npm**. Node ≥ 20 (machine has v24). Read `AGENTS.md`: this Next.js has breaking changes; check `node_modules/next/dist/docs/` before using an API this plan does not already show. Docs this plan relies on: `01-app/03-api-reference/04-functions/after.md` (`after()` in server functions; runs even when the action redirects; limited by the route's max duration), `01-app/03-api-reference/03-file-conventions/02-route-segment-config/maxDuration.md` ("set the `maxDuration` at the page level to change the default timeout of all Server Actions used on the page"), `01-app/02-guides/server-actions.md` (invoking from an event handler in `startTransition`; `redirect` navigates the caller; body size limit), `01-app/02-guides/data-security.md` (`import 'server-only'`), plus the Plan 4 and Plan 6 lists. If `next dev` re-adds its block to `AGENTS.md`, commit that change with the task that produced it.
- **Claude API reference.** SDK code in this plan was checked against the bundled `claude-api` skill (`typescript/claude-api/README.md`, `tool-use.md` → Structured Outputs, `shared/error-codes.md`, `shared/prompt-caching.md`, `shared/model-migration.md` → Claude Opus 5.5 / refusal fallbacks) and against the type definitions of `@anthropic-ai/sdk@1.8.0`. Do not change SDK calls from memory; if a name does not compile, look it up in `node_modules/@anthropic-ai/sdk` (`resources/beta/messages/messages.d.ts`, `helpers/beta/zod.d.ts`, `lib/beta-parser.d.ts`, `core/error.d.ts`).
- **How the project runs (hosted Supabase dev project, no Docker):** `npm run db:push` applies migrations via `scripts/supabase-remote.sh` (user-approved `--yes` for this dev project only). `npm run test:db` runs `scripts/run-pgtap.mjs` over `supabase/tests/*.test.sql`. `npm run db:types` writes `src/lib/supabase/database.types.ts`; always follow it with `npx prettier --write src/lib/supabase/database.types.ts`. `npm test` = Vitest (`tests/unit/**/*.test.ts`; `npx tsc --noEmit` type-checks them too). `npm run test:e2e` = Playwright; needs `NEXT_PUBLIC_SITE_URL=http://localhost:3000` in `.env.local`; always run it with `--workers=1`. Every spec signs up **one** restaurant per file in `beforeAll` and shares it (`test.describe.configure({ mode: 'serial' })`).
- The latest applied migration is Plan 6's `20261130000160_storage_hygiene.sql`. **Never edit an applied migration.** This plan adds `20261201000200_menu_imports.sql`, `20261201000210_menu_import_apply.sql` and `20261201000220_admin_ai_imports.sql` (all `202612010002xx_*.sql`).
- Every pgTAP file starts with `begin;` and ends with `rollback;` with **no transaction control in between**. "Service role" pgTAP tests set `request.jwt.claims` explicitly (`reset role` does **not** clear the claims). Ids a role cannot read are passed with `set_config('test.x', …, true)` / `current_setting('test.x')`. Fixture ids use a prefix per file (`c5…` imports, `d5…` apply, `e5…` admin); fixture phones are `+8801866500…` (imports) and `+8801866510…` (apply). Restaurants created in fixtures get Plan 6's default limits from `platform_settings`, so every file sets the limits it relies on explicitly.
- Supabase grants `EXECUTE` on every new `public` function to `anon`, `authenticated` and `service_role`, and `ALL` on every new table to all three. Every migration revokes explicitly and grants back only what is needed. New RPCs are `security definer`, `set search_path = ''`, fully qualified; manager RPCs check role, restaurant and active status through `public.acting_staff_id(restaurant_id, array['manager']::public.staff_role[])` (Plan 6 makes it refuse suspended/closed restaurants with `restaurant_inactive`). Internal helpers (`menu_import_paths_ok`, `ai_imports_this_month`, `menu_import_text_ok`, `menu_import_money_ok`, `menu_import_payload_ok`, `admin_overview_base`, `admin_restaurant_detail_base`) are revoked from every role, `service_role` included.
- **Service role / admin client.** `SUPABASE_SECRET_KEY` is read only where Plan 6 left it (`src/lib/supabase/admin.ts`, `scripts/add-admin.mjs`, `e2e/admin-helpers.ts`). After this plan `createAdminClient()` is called from Plan 6's list **plus `src/lib/ai/run-import.ts`** (claims, downloads photos, finishes and cleans up an import — managers must not be able to write a result or token usage). Nothing client-side imports `src/lib/ai/*` except `type` imports.
- **Claude secrets and test switch.** `ANTHROPIC_API_KEY` and `SERVDECK_FAKE_AI` are read **only** in `src/lib/ai/config.ts` (`import 'server-only'`); `playwright.config.ts` sets `SERVDECK_FAKE_AI=1` for the dev server it starts. `SERVDECK_FAKE_AI=1` is ignored when `NODE_ENV === 'production'`. Names (no values) go in `.env.example`. Never print, log or commit the key; logs carry only an error's class name, HTTP status and request id.
- **Claude call (one place: `src/lib/ai/menu-extract.ts`).** Model `claude-opus-5-5` (exact id, no date suffix). No `thinking` parameter (Opus 5.5 always thinks adaptively; `{type: "disabled"}` is a 400) and no `temperature`/`top_p`/`top_k` (400). `output_config: { effort: 'high', format: betaZodOutputFormat(extractedMenuSchema) }` (Opus 5.5's default effort is `medium`, so it is set explicitly). Server-side refusal fallback: `betas: ['server-side-fallback-2026-07-01']` + `fallbacks: 'default'` on the **beta** endpoint, `client.beta.messages.parse()` (the SDK adds its `structured-outputs-2025-12-15` header to ours). **Non-streaming** with `max_tokens: 20_000` (thinking counts toward it; the SDK refuses non-streaming requests it estimates over 10 minutes, ≈ 21 333 tokens, unless a timeout is set) and a client `timeout` of 270 000 ms with `maxRetries: 0`: a 20 000-token answer can take several minutes, and a retry could not finish inside the page's `maxDuration = 300` anyway, so a transient 429/5xx/timeout fails the import as `busy` (free; the manager tries again). Images go first as base64 `image` blocks (`image/jpeg|png|webp`), then one text instruction. The system prompt is one stable text block with `cache_control: { type: 'ephemeral' }` (about 900 tokens — above Opus 5.5's 512-token cache minimum; it pays off only when two imports run within 5 minutes, which `usage.cache_read_input_tokens` shows). Results: `stop_reason === 'refusal'` (the whole fallback chain refused) → `refused`; `stop_reason === 'max_tokens'` → `too_long`; `parsed_output === null` → `failed`; `is_menu === false` → `not_a_menu`. Errors, most specific first: `RateLimitError`, `InternalServerError` (incl. 529 overloaded) and `APIConnectionError` (incl. timeouts) → `busy` (not counted toward the monthly limit); `AuthenticationError`, `PermissionDeniedError`, `NotFoundError` → `unavailable`; any other `APIError` (400, 413…) → `failed`; a non-HTTP `AnthropicError` (the SDK could not parse the JSON, which happens when the reply was cut off) → `too_long`; anything else is rethrown to `runMenuImport`, which records `failed`. Raw API text is never stored or shown. Usage (`input_tokens`, `output_tokens`, `cache_read_input_tokens`, `cache_creation_input_tokens`, served `model`) is stored on the import; with a fallback, top-level usage covers only the attempt that answered. **No automated test ever calls the real API**: unit tests pass a stand-in client, e2e uses the canned reader.
- **Import rules (one place each, keep them in sync):** photos are **1–5** JPEG/PNG/WebP files of **≤ 4 MB** each (client guard `useImageSizeGuard`, server `readImage`, bucket limit), uploaded **one per request** by `uploadImportPhoto` to `<restaurant_id>/imports/<uuid>.<jpg|png|webp>` (Plan 6's `can_upload_menu_image`, extended here to the `imports/` folder while `ai_import_enabled`; quota applies). Statuses `pending → processing → ready | failed`, `ready → applied | discarded`; a `pending`/`processing` import not started for **10 minutes** becomes `failed`/`timed_out` on the next create, and the progress page stops polling after 10 minutes. **One running import per restaurant** (create RPC under a restaurant row lock + partial unique index). **Monthly limit** `restaurants.ai_imports_per_month` per calendar month in **Asia/Dhaka**, counting every import except `failed` ones with no recorded tokens (`busy`, `timed_out`, `not_set_up`, `unavailable`, `photos_missing`); refusal `limit_ai_imports` (`P0001`, `detail` = the limit). **Switch** `restaurants.ai_import_enabled` off → `ai_import_disabled`, the Menu page hides "Import from photo" and the imports folder refuses uploads. **Managers only**; `created_by` (staff id) and `created_by_name` (snapshot) audit who started it, `applied_by` who added it. Error codes stored on a failed import: `not_set_up | unavailable | photos_missing | not_a_menu | no_dishes | refused | too_long | busy | failed | timed_out` (worded only by `importErrorMessage()`).
- **Review and apply rules:** names, descriptions, prices and choice limits use the **manual menu forms' zod schemas** (`categorySchema`, `dishSchema` without `categoryId`, `optionGroupSchema`, `optionSchema`): names ≤ 60/80, descriptions ≤ 300, prices `parseTaka` → integer poisha 0…৳ 100,000, choices 0–20 / 1–20, min ≤ max; plus, for imports, every group has 1–30 options and at least `minSelect` of them. A price the reader could not read is **empty and flagged** (`unreadable`, never guessed); one it was unsure of is **filled in and flagged** (`unsure`); both block "Add to menu" until the price is typed or confirmed ("Price is right"). Text the reader wrote itself (translated/transliterated) shows **"Auto-translated"** until edited. A new category merges into an existing one with the same English name by default. `apply_menu_import(import_id, payload jsonb)` re-checks all of it in SQL, checks the plan's dish limit up front (`limit_dishes`), inserts in one transaction (new categories after existing ones, merged dishes after the category's own), sets dishes **available** with **no photo**, and refuses a second apply (`import_already_applied`). Import photos are removed after apply or discard (and by `runMenuImport` after a failure); Plan 6's orphan sweep keeps photos of `pending`/`processing`/`ready` imports.
- **Plan 6 names used here:** `restaurants.ai_import_enabled`, `restaurants.ai_imports_per_month`, `restaurants.max_dishes` (error `limit_dishes`), `limitMessage()` / `storageFullMessage()` in `src/lib/limits.ts` (this plan adds `ai_import_disabled` and `limit_ai_imports` to it), `uploadImage` quota result (`quotaMb`), `can_upload_menu_image`, `admin_orphan_objects`, `admin_overview()` key `aiImportsThisMonth` (its "Not available yet" goes away), `admin_restaurant_detail()`.
- **Speed:** the upload returns as soon as the import row exists — extraction runs in `after()`, off the request path. The progress page polls one indexed `select` every 3 s (no Realtime), only while visible. The review screen edits one JSON document in the browser; "Add to menu" is one read (category ids) and one RPC. Every page load is at most two parallel queries. No per-row queries from TypeScript.
- **Server-action pattern:** call `requireStaff(['manager'])` first; validate ids with `parseId()` and photo paths with `ownImportPaths()`; never return raw `error.message` — map RPC errors with `importRpcError()` (which uses `limitMessage()` and `staffOrderError()`), everything else with `fail(context, error)`; forms use `useActionState` and `FormMessage`. `'use server'` files export only async functions.
- **UI:** follow `.superpowers/sdd/restyle-brief.md` and `docs/design/servdeck-design-system.md` — page header pattern, `.card` sections `p-4 sm:p-6`, table pattern, chips with colour + word, `.btn-action` for the main positive action ("Read my menu", "Add to menu"), `.btn-danger` for "Discard import", `.btn-secondary` otherwise, amber (`bg-amber-50 text-amber-800`, `border-l-amber-500`) only for flagged prices, `tabular-nums` for money and counts, no emoji, no gradients, soft shadow only on the floating "Add to menu" bar. Staff UI text is English; Bangla appears only in menu data.
- **e2e locator conventions:** Next injects a route announcer with `role="alert"`, so scope `getByRole('alert' | 'status')` to a form/region/dialog. Use `exact: true` whenever a name could substring-match. **A button's accessible name starts with its visible text** (`Remove dish: Borhani`, `Price is right: Lemon Mint`). The e2e spec asserts `data-ai-mode="fake"` on the import page before uploading, so a reused dev server without the canned reader fails fast instead of calling Claude.
- **Money** is integer **poisha**, shown with `formatTaka`; the review form keeps prices as taka text (`takaAmount`) until `parseTaka` converts them.
- **React lint (eslint-plugin-react-hooks 7):** no `Date.now()`/`crypto.*` during render, no synchronous `setState` in an effect body (update after an `await` or in a timer/event handler), no reading `ref.current` during render.
- Commit messages end with a blank line and `Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>` (the commit commands below use a second `-m` for that).
- **Spec deviations (intentional):** (a) `menu_imports` has two more statuses than §4 (`pending` before the reader starts, `discarded` when the manager throws a draft away), calls the draft column `result`, and adds `created_by`/`created_by_name`, `applied_by`, token usage, `model`, `dishes_added` and timestamps. (b) Photos are uploaded one per request, because Vercel rejects request bodies over 4.5 MB and five 4 MB photos cannot share one. (c) The Claude call is non-streaming `beta.messages.parse()` rather than streaming: the SDK's streamed auto-parse would try to parse the declined partial that a mid-stream fallback keeps before its `fallback` block, while a non-streaming response omits that partial; `max_tokens` is therefore 20 000 and a menu too long for it fails as `too_long` ("import fewer photos at a time"). (d) Uncertain prices are pre-filled with the reader's best reading but flagged; only unreadable prices are left empty ("flagged, not guessed"). (e) Imported option groups need at least one option and at least `minSelect` options (stricter than the manual editor, so an import never creates a "Needs options" dish). (f) Failures that never reached the reader do not count toward the monthly limit. (g) Dishes are imported without photos; managers add photos in the dish editor.
- **Test baselines:** Plan 6's plan ends at **591** unit tests (65 files), **540** pgTAP assertions (15 files) and **60** e2e tests (16 specs). Run all three suites before Task 1 and use the real numbers as the baseline; they must keep passing. Only the edits listed in Tasks 3 (`tests/unit/limits.test.ts`, new cases appended) and 9 (`tests/unit/admin-schemas.test.ts`) touch existing tests, on purpose. This plan adds **+106** unit tests in **+8** files, **+64** pgTAP assertions in **+3** files and **+3** e2e tests in **+1** spec — from Plan 6's stated end: **697** unit tests (73 files), **604** pgTAP assertions (18 files), **63** e2e tests (17 specs).

## File Structure

```
package.json, package-lock.json                  + @anthropic-ai/sdk 1.8.0 (exact)
.env.example                                     + ANTHROPIC_API_KEY, SERVDECK_FAKE_AI (names only)
playwright.config.ts                             webServer env SERVDECK_FAKE_AI=1
README.md                                        + AI menu import section; createAdminClient call sites
docs/superpowers/plans/2026-11-26-servdeck-roadmap.md   Plan 5 row → this file; carry-forward marked done
supabase/migrations/
  20261201000200_menu_imports.sql                menu_import_status, menu_imports (+ RLS, indexes), menu_import_paths_ok,
                                                 ai_imports_this_month, get_menu_import_quota, create/claim/finish/discard
                                                 RPCs, can_upload_menu_image + imports/, admin_orphan_objects keeps live imports
  20261201000210_menu_import_apply.sql           menu_import_text_ok, menu_import_money_ok, menu_import_payload_ok,
                                                 apply_menu_import
  20261201000220_admin_ai_imports.sql            admin_overview / admin_restaurant_detail wrappers adding aiImportsThisMonth
supabase/tests/
  menu_imports.test.sql (35) · menu_import_apply.test.sql (22) · menu_import_admin.test.sql (7) — new
src/lib/
  limits.ts                                      + ai_import_disabled, limit_ai_imports, aiImportLimitMessage
  images.ts                                      ImageKind + 'imports'
  storage.ts                                     + removeImages
  ai/config.ts                                   aiConfig (only reader of ANTHROPIC_API_KEY, SERVDECK_FAKE_AI) — new, server-only
  ai/menu-schema.ts                              Zod schema of Claude's answer (ExtractedMenu) — new
  ai/menu-prompt.ts                              system prompt + instruction — new
  ai/types.ts                                    MenuImage, ExtractionUsage, ExtractionResult, MenuExtractor — new
  ai/fake-menu.ts                                FAKE_MENU fixture + createFakeExtractor — new
  ai/menu-extract.ts                             MENU_MODEL, createClaudeExtractor, menuExtractor — new, server-only
  ai/run-import.ts                               runMenuImport (service role) — new, server-only
  menu-import/status.ts                          statuses, error codes, messages, quota/apply schemas, ownImportPaths — new
  menu-import/draft.ts                           review draft schema, readPrice, toReviewDraft, counts — new
  menu-import/edit.ts                            pure edits, withDefaultTargets — new
  menu-import/apply.ts                           toApplyPayload (manual-form rules) — new
src/app/app/menu/
  page.tsx                                       "Import from photo" link when the switch is on
  import/page.tsx                                upload page (maxDuration 300), quota, recent imports — new
  import/upload-form.tsx                         one-photo-at-a-time upload, size guard — new
  import/actions.ts                              uploadImportPhoto, removeImportPhotos, startMenuImport, pollMenuImport,
                                                 applyMenuImport, discardMenuImport — new
  import/[id]/page.tsx                           progress / failed / review / added / discarded — new
  import/[id]/import-progress.tsx                3-second polling — new
  import/[id]/review-editor.tsx                  the review screen — new
src/lib/admin/schemas.ts                         aiImportsThisMonth is a number; detail gains it
src/app/admin/(panel)/page.tsx                   AI imports stat shows the number
src/app/admin/(panel)/restaurants/[id]/page.tsx  "AI menu imports this month: n of m"
tests/unit/ (new, 8 files)
  menu-import-status, menu-import-draft, menu-import-edit, menu-import-apply, menu-extract, menu-import-run,
  menu-import-actions, import-storage (.test.ts)
  (+ limits.test.ts and admin-schemas.test.ts edited)
e2e/
  admin-helpers.ts                               + setRestaurantAiImport (service role, test data only)
  menu-import.spec.ts (3) — new
```

Task order and dependencies: 1 → 2 (database), 3 → 4 (pure review model), 5 (the reader; needs 3), 6 (server actions and the background run; needs 1–5), 7 (upload and progress pages, first e2e; needs 6), 8 (review screen, full e2e; needs 7), 9 (admin numbers; needs 1), 10 (docs, verification, the user's check).

---

### Task 1: `menu_imports` — table, RLS, photo folder, monthly limit and the create / claim / finish / discard RPCs

A manager can start an import only while Servdeck's switch is on, under the monthly limit, with 1–5 photos in the restaurant's own `imports/` folder and no other import running; only the server can claim it and store its result; managers read their own imports and nothing else.

**Files:**
- Create: `supabase/migrations/20261201000200_menu_imports.sql`
- Create: `supabase/tests/menu_imports.test.sql`
- Modify: `src/lib/supabase/database.types.ts` (regenerated)

**Interfaces:**
- Consumes: `public.acting_staff_id(uuid, public.staff_role[])`, `public.is_manager_of(uuid)`, `public.manages_storage_folder(text)`, `public.storage_used_bytes(uuid)`, `public.admin_actor(uuid, boolean)` (Plans 3, 1, 2, 6); `restaurants.ai_import_enabled`, `restaurants.ai_imports_per_month`, `restaurants.storage_mb` (Plan 6 Task 1).
- Produces:
  - Enum `public.menu_import_status` = `pending | processing | ready | failed | applied | discarded`.
  - Table `public.menu_imports (id, restaurant_id, created_by uuid → staff, created_by_name, status, image_paths text[], result jsonb, error text, model, input_tokens, output_tokens, cache_read_tokens, cache_write_tokens, dishes_added, applied_by uuid → staff, created_at, started_at, finished_at, applied_at)`; managers `SELECT` their restaurant's rows; no other privileges for app roles; indexes `menu_imports_restaurant_created_idx`, `menu_imports_created_idx`, unique partial `menu_imports_one_active_idx (restaurant_id) where status in ('pending','processing')`.
  - Internal: `menu_import_paths_ok(p_restaurant_id uuid, p_paths text[]) → boolean`, `ai_imports_this_month(p_restaurant_id uuid) → int` (all restaurants when null).
  - `get_menu_import_quota(p_restaurant_id uuid) → { enabled, limit, used, activeId }` (managers).
  - `create_menu_import(p_restaurant_id uuid, p_image_paths text[]) → uuid` (managers; `ai_import_disabled`, `invalid_import`, `import_in_progress`, `limit_ai_imports` with `detail` = limit; `42501 not_allowed`).
  - `claim_menu_import(p_import_id uuid) → { restaurantId, imagePaths } | null` (service role; pending → processing).
  - `finish_menu_import(p_import_id uuid, p_result jsonb default null, p_error text default null, p_usage jsonb default null) → boolean` (service role; processing → ready | failed; `invalid_import` unless exactly one of result/error; usage keys `model, inputTokens, outputTokens, cacheReadTokens, cacheWriteTokens`).
  - `discard_menu_import(p_import_id uuid) → text[]` (managers; ready → discarded; returns the photo paths; `import_not_found`, `import_wrong_status`).
  - `can_upload_menu_image(text)` also accepts `<rid>/imports/<uuid>.<ext>` while `ai_import_enabled`; `admin_orphan_objects` skips photos of pending/processing/ready imports.

- [ ] **Step 0: Record the baselines**

Run: `npm test 2>&1 | grep -E "Test Files|Tests " && npm run test:db 2>&1 | tail -3 && npm run test:e2e -- --workers=1 2>&1 | tail -3`
Expected: everything passes. Write the three numbers down (Plan 6's plan expects 591 unit tests in 65 files, 540 pgTAP assertions in 15 files, 60 e2e tests in 16 specs). Every "Expected" count later in this plan is that baseline plus this plan's additions.

- [ ] **Step 1: Write the failing pgTAP file**

`supabase/tests/menu_imports.test.sql`:

```sql
begin;
create extension if not exists pgtap with schema extensions;
select plan(35);

-- Fixtures (run as postgres, which bypasses RLS)
insert into auth.users (id, email) values
  ('c5000000-0000-0000-0000-0000000000a1', 'p5imp-mona@example.com'),
  ('c5000000-0000-0000-0000-0000000000a2', 'p5imp-wasi@example.com'),
  ('c5000000-0000-0000-0000-0000000000b1', 'p5imp-bina@example.com'),
  ('c5000000-0000-0000-0000-0000000000c1', 'p5imp-olive@example.com');
insert into public.platform_admins (user_id, role) values ('c5000000-0000-0000-0000-0000000000c1', 'owner');
insert into public.restaurants (id, name, slug) values
  ('c5c5c5c5-0000-0000-0000-000000000001', 'P5 Import Alpha', 'p5imp-alpha-test'),
  ('c5c5c5c5-0000-0000-0000-000000000002', 'P5 Import Beta', 'p5imp-beta-test');
-- New restaurants copy the platform defaults (Plan 6); pin what these tests rely on.
update public.restaurants set ai_import_enabled = true, ai_imports_per_month = 3, storage_mb = 100
where id in ('c5c5c5c5-0000-0000-0000-000000000001', 'c5c5c5c5-0000-0000-0000-000000000002');
insert into public.staff (id, restaurant_id, user_id, name, role, phone, is_owner) values
  ('c5100000-0000-0000-0000-0000000000a1', 'c5c5c5c5-0000-0000-0000-000000000001', 'c5000000-0000-0000-0000-0000000000a1', 'Import Mona', 'manager', null, true),
  ('c5100000-0000-0000-0000-0000000000a2', 'c5c5c5c5-0000-0000-0000-000000000001', 'c5000000-0000-0000-0000-0000000000a2', 'Import Wasi', 'waiter', '+8801866500002', false),
  ('c5100000-0000-0000-0000-0000000000b1', 'c5c5c5c5-0000-0000-0000-000000000002', 'c5000000-0000-0000-0000-0000000000b1', 'Import Bina', 'manager', null, true);

-- Shape and privileges
select ok((select relrowsecurity from pg_class where oid = 'public.menu_imports'::regclass),
  'menu_imports has row level security');
select ok(
  has_table_privilege('authenticated', 'public.menu_imports', 'select')
    and not has_table_privilege('authenticated', 'public.menu_imports', 'insert')
    and not has_table_privilege('authenticated', 'public.menu_imports', 'update')
    and not has_table_privilege('authenticated', 'public.menu_imports', 'delete')
    and not has_table_privilege('anon', 'public.menu_imports', 'select')
    and not has_table_privilege('service_role', 'public.menu_imports', 'update'),
  'managers read imports; every change goes through an RPC');
select ok(
  has_function_privilege('authenticated', 'public.create_menu_import(uuid, text[])', 'execute')
    and has_function_privilege('authenticated', 'public.get_menu_import_quota(uuid)', 'execute')
    and has_function_privilege('authenticated', 'public.discard_menu_import(uuid)', 'execute')
    and not has_function_privilege('anon', 'public.create_menu_import(uuid, text[])', 'execute')
    and not has_function_privilege('anon', 'public.get_menu_import_quota(uuid)', 'execute')
    and not has_function_privilege('anon', 'public.discard_menu_import(uuid)', 'execute'),
  'the manager RPCs are for signed-in users only');
select ok(
  has_function_privilege('service_role', 'public.claim_menu_import(uuid)', 'execute')
    and has_function_privilege('service_role', 'public.finish_menu_import(uuid, jsonb, text, jsonb)', 'execute')
    and not has_function_privilege('authenticated', 'public.claim_menu_import(uuid)', 'execute')
    and not has_function_privilege('authenticated', 'public.finish_menu_import(uuid, jsonb, text, jsonb)', 'execute')
    and not has_function_privilege('anon', 'public.claim_menu_import(uuid)', 'execute'),
  'only the server claims and finishes an import');
select ok(
  not has_function_privilege('authenticated', 'public.ai_imports_this_month(uuid)', 'execute')
    and not has_function_privilege('service_role', 'public.ai_imports_this_month(uuid)', 'execute')
    and not has_function_privilege('authenticated', 'public.menu_import_paths_ok(uuid, text[])', 'execute')
    and not has_function_privilege('service_role', 'public.menu_import_paths_ok(uuid, text[])', 'execute'),
  'the counting and path helpers are internal');
select has_index('public', 'menu_imports', 'menu_imports_one_active_idx',
  'at most one running import per restaurant, by index');

-- Mona, manager of Alpha
set local role authenticated;
set local request.jwt.claims to '{"sub":"c5000000-0000-0000-0000-0000000000a1","role":"authenticated"}';
select ok(public.can_upload_menu_image('c5c5c5c5-0000-0000-0000-000000000001/imports/c5200000-0000-4000-8000-000000000009.jpg'),
  'a manager may upload menu photos into the imports/ folder');
select ok(not public.can_upload_menu_image('c5c5c5c5-0000-0000-0000-000000000001/imports/menu-photo.jpg'),
  'only with a name the app generates');
select is(public.get_menu_import_quota('c5c5c5c5-0000-0000-0000-000000000001'),
  '{"enabled": true, "limit": 3, "used": 0, "activeId": null}'::jsonb,
  'the quota shows the switch, the monthly limit and what is used');
select throws_ok(
  $$ select public.create_menu_import('c5c5c5c5-0000-0000-0000-000000000001',
       array['c5c5c5c5-0000-0000-0000-000000000002/imports/c5200000-0000-4000-8000-000000000001.jpg']) $$,
  'P0001', 'invalid_import', 'photos must be in the restaurant''s own imports/ folder');
select throws_ok(
  $$ select public.create_menu_import('c5c5c5c5-0000-0000-0000-000000000001', array[
       'c5c5c5c5-0000-0000-0000-000000000001/imports/c5200000-0000-4000-8000-000000000001.jpg',
       'c5c5c5c5-0000-0000-0000-000000000001/imports/c5200000-0000-4000-8000-000000000002.jpg',
       'c5c5c5c5-0000-0000-0000-000000000001/imports/c5200000-0000-4000-8000-000000000003.jpg',
       'c5c5c5c5-0000-0000-0000-000000000001/imports/c5200000-0000-4000-8000-000000000004.jpg',
       'c5c5c5c5-0000-0000-0000-000000000001/imports/c5200000-0000-4000-8000-000000000005.jpg',
       'c5c5c5c5-0000-0000-0000-000000000001/imports/c5200000-0000-4000-8000-000000000006.jpg']) $$,
  'P0001', 'invalid_import', 'at most five photos');
select throws_ok(
  $$ select public.create_menu_import('c5c5c5c5-0000-0000-0000-000000000001',
       array['c5c5c5c5-0000-0000-0000-000000000001/imports/c5200000-0000-4000-8000-000000000001.gif']) $$,
  'P0001', 'invalid_import', 'only JPEG, PNG or WebP names');
select ok(public.create_menu_import('c5c5c5c5-0000-0000-0000-000000000001', array[
    'c5c5c5c5-0000-0000-0000-000000000001/imports/c5200000-0000-4000-8000-000000000001.jpg',
    'c5c5c5c5-0000-0000-0000-000000000001/imports/c5200000-0000-4000-8000-000000000002.png']) is not null,
  'a manager starts an import with two photos');
select is(
  (select status::text || ':' || created_by_name || ':' || cardinality(image_paths)
   from public.menu_imports where restaurant_id = 'c5c5c5c5-0000-0000-0000-000000000001'),
  'pending:Import Mona:2', 'the import waits for the reader and records who started it');
select throws_ok(
  $$ select public.create_menu_import('c5c5c5c5-0000-0000-0000-000000000001',
       array['c5c5c5c5-0000-0000-0000-000000000001/imports/c5200000-0000-4000-8000-000000000003.jpg']) $$,
  'P0001', 'import_in_progress', 'one import at a time');
select is(
  (public.get_menu_import_quota('c5c5c5c5-0000-0000-0000-000000000001') ->> 'activeId')::uuid,
  (select id from public.menu_imports where restaurant_id = 'c5c5c5c5-0000-0000-0000-000000000001'),
  'the quota points at the running import');

-- Wasi (waiter of Alpha) and Bina (manager of Beta)
set local request.jwt.claims to '{"sub":"c5000000-0000-0000-0000-0000000000a2","role":"authenticated"}';
select throws_ok(
  $$ select public.create_menu_import('c5c5c5c5-0000-0000-0000-000000000001',
       array['c5c5c5c5-0000-0000-0000-000000000001/imports/c5200000-0000-4000-8000-000000000004.jpg']) $$,
  '42501', 'not_allowed', 'waiters cannot import a menu');
select is((select count(*)::int from public.menu_imports), 0, 'or read imports');
set local request.jwt.claims to '{"sub":"c5000000-0000-0000-0000-0000000000b1","role":"authenticated"}';
select is((select count(*)::int from public.menu_imports), 0,
  'another restaurant''s manager reads none of Alpha''s imports');
select throws_ok($$ select public.get_menu_import_quota('c5c5c5c5-0000-0000-0000-000000000001') $$,
  '42501', 'not_allowed', 'or its quota');
reset role;

-- The server reads the photos and stores the draft
select set_config('test.import_id',
  (select id::text from public.menu_imports where restaurant_id = 'c5c5c5c5-0000-0000-0000-000000000001'), true);
set local role service_role;
set local request.jwt.claims to '{"role":"service_role"}';
select is(
  public.claim_menu_import(current_setting('test.import_id')::uuid) #>> '{imagePaths,1}',
  'c5c5c5c5-0000-0000-0000-000000000001/imports/c5200000-0000-4000-8000-000000000002.png',
  'the server claims the import and gets its photos in order');
select is(public.claim_menu_import(current_setting('test.import_id')::uuid), null::jsonb,
  'an import is claimed once');
select throws_ok($$ select public.finish_menu_import(current_setting('test.import_id')::uuid) $$,
  'P0001', 'invalid_import', 'finishing needs a result or an error');
select ok(public.finish_menu_import(current_setting('test.import_id')::uuid,
    p_result => '{"version": 1, "categories": [], "notes": []}'::jsonb,
    p_usage => '{"model": "claude-opus-5-5", "inputTokens": 5200, "outputTokens": 1800, "cacheReadTokens": 0, "cacheWriteTokens": 900}'::jsonb),
  'the server stores the draft with its token usage');
select is(public.finish_menu_import(current_setting('test.import_id')::uuid, p_error => 'busy'), false,
  'a finished import is not finished again');
reset role;
select is(
  (select status::text || ':' || input_tokens || ':' || model from public.menu_imports
   where id = current_setting('test.import_id')::uuid),
  'ready:5200:claude-opus-5-5', 'the draft is ready');

-- What counts toward the monthly limit: a failure that never reached the reader is free.
insert into public.menu_imports (restaurant_id, created_by_name, image_paths, status, error) values
  ('c5c5c5c5-0000-0000-0000-000000000001', 'Import Mona',
   array['c5c5c5c5-0000-0000-0000-000000000001/imports/c5200000-0000-4000-8000-000000000011.jpg'], 'failed', 'busy');
insert into public.menu_imports (restaurant_id, created_by_name, image_paths, status, error, input_tokens) values
  ('c5c5c5c5-0000-0000-0000-000000000001', 'Import Mona',
   array['c5c5c5c5-0000-0000-0000-000000000001/imports/c5200000-0000-4000-8000-000000000012.jpg'], 'failed', 'refused', 4000);
set local role authenticated;
set local request.jwt.claims to '{"sub":"c5000000-0000-0000-0000-0000000000a1","role":"authenticated"}';
select is(public.get_menu_import_quota('c5c5c5c5-0000-0000-0000-000000000001') ->> 'used', '2',
  'the ready import and a refused one count; a busy one does not');
reset role;
update public.restaurants set ai_imports_per_month = 2 where id = 'c5c5c5c5-0000-0000-0000-000000000001';
set local role authenticated;
select throws_ok(
  $$ select public.create_menu_import('c5c5c5c5-0000-0000-0000-000000000001',
       array['c5c5c5c5-0000-0000-0000-000000000001/imports/c5200000-0000-4000-8000-000000000013.jpg']) $$,
  'P0001', 'limit_ai_imports', 'the monthly limit stops a new import');
reset role;
update public.restaurants set ai_imports_per_month = 3, ai_import_enabled = false
where id = 'c5c5c5c5-0000-0000-0000-000000000001';
set local role authenticated;
select throws_ok(
  $$ select public.create_menu_import('c5c5c5c5-0000-0000-0000-000000000001',
       array['c5c5c5c5-0000-0000-0000-000000000001/imports/c5200000-0000-4000-8000-000000000013.jpg']) $$,
  'P0001', 'ai_import_disabled', 'Servdeck can switch AI import off for a restaurant');
select ok(
  not public.can_upload_menu_image('c5c5c5c5-0000-0000-0000-000000000001/imports/c5200000-0000-4000-8000-000000000009.jpg')
    and public.can_upload_menu_image('c5c5c5c5-0000-0000-0000-000000000001/items/c5200000-0000-4000-8000-000000000009.jpg'),
  'then its managers cannot upload menu photos, while dish photos still work');
reset role;
update public.restaurants set ai_import_enabled = true where id = 'c5c5c5c5-0000-0000-0000-000000000001';

-- A run that died never blocks the next import for long
insert into public.menu_imports (restaurant_id, created_by_name, image_paths, created_at) values
  ('c5c5c5c5-0000-0000-0000-000000000001', 'Import Mona',
   array['c5c5c5c5-0000-0000-0000-000000000001/imports/c5200000-0000-4000-8000-000000000021.jpg'],
   now() - interval '11 minutes');
set local role authenticated;
select ok(public.create_menu_import('c5c5c5c5-0000-0000-0000-000000000001',
    array['c5c5c5c5-0000-0000-0000-000000000001/imports/c5200000-0000-4000-8000-000000000022.jpg']) is not null,
  'an import stuck for 10 minutes does not block the next one');
reset role;
select is(
  (select status::text || ':' || error from public.menu_imports
   where image_paths = array['c5c5c5c5-0000-0000-0000-000000000001/imports/c5200000-0000-4000-8000-000000000021.jpg']),
  'failed:timed_out', 'the stuck one is marked as timed out');

-- Discarding a draft
set local role authenticated;
select is(cardinality(public.discard_menu_import(current_setting('test.import_id')::uuid)), 2,
  'a manager discards a ready import and gets its photos back to remove');
select throws_ok($$ select public.discard_menu_import(current_setting('test.import_id')::uuid) $$,
  'P0001', 'import_wrong_status', 'a discarded import stays discarded');
reset role;

-- The orphan sweep keeps photos of an import still in use and frees a discarded one's
set local role service_role;
set local request.jwt.claims to '{"role":"service_role"}';
insert into storage.objects (bucket_id, name, metadata, created_at) values
  ('menu-images', 'c5c5c5c5-0000-0000-0000-000000000001/imports/c5200000-0000-4000-8000-000000000022.jpg', '{"size": 1000}', '2000-01-01'),
  ('menu-images', 'c5c5c5c5-0000-0000-0000-000000000001/imports/c5200000-0000-4000-8000-000000000001.jpg', '{"size": 1000}', '2000-01-01');
select ok(
  not (public.admin_orphan_objects('c5000000-0000-0000-0000-0000000000c1')
       ? 'c5c5c5c5-0000-0000-0000-000000000001/imports/c5200000-0000-4000-8000-000000000022.jpg')
    and (public.admin_orphan_objects('c5000000-0000-0000-0000-0000000000c1')
       ? 'c5c5c5c5-0000-0000-0000-000000000001/imports/c5200000-0000-4000-8000-000000000001.jpg'),
  'the orphan sweep keeps a running import''s photos and frees a discarded one''s');
reset role;

select * from finish();
rollback;
```

- [ ] **Step 2: Run it to make sure it fails**

Run: `npm run test:db`
Expected: `menu_imports.test.sql` errors with `relation "public.menu_imports" does not exist`; every other file still passes; `RESULT: FAIL`.

- [ ] **Step 3: Write the migration**

`supabase/migrations/20261201000200_menu_imports.sql`:

```sql
-- Servdeck Plan 5: AI menu import. A manager uploads 1–5 photos of the printed menu into
-- <restaurant_id>/imports/ of menu-images; the server reads them with Claude in the background (service role:
-- claim_menu_import → finish_menu_import) and stores a review draft; the manager reviews it and applies it
-- (20261201000210_menu_import_apply.sql). Plan 6's switch (restaurants.ai_import_enabled) and monthly limit
-- (restaurants.ai_imports_per_month, calendar month in Asia/Dhaka) are enforced here.

create type public.menu_import_status as enum ('pending', 'processing', 'ready', 'failed', 'applied', 'discarded');

-- Internal: 1–5 distinct names in the restaurant's imports/ folder, exactly as imagePath() writes them.
create function public.menu_import_paths_ok(p_restaurant_id uuid, p_paths text[]) returns boolean
language sql immutable set search_path = '' as $$
  select coalesce(cardinality(p_paths) between 1 and 5, false)
    and (select count(distinct p) from unnest(p_paths) as p) = cardinality(p_paths)
    and not exists (
      select 1 from unnest(p_paths) as p
      where p is null
         or p !~ ('^' || p_restaurant_id::text || '/imports/'
           || '[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\.(jpg|png|webp)$'))
$$;
revoke execute on function public.menu_import_paths_ok(uuid, text[]) from public, anon, authenticated, service_role;

create table public.menu_imports (
  id uuid primary key default gen_random_uuid(),
  restaurant_id uuid not null references public.restaurants(id) on delete cascade,
  created_by uuid references public.staff(id) on delete set null,
  created_by_name text not null check (char_length(created_by_name) between 1 and 200),
  status public.menu_import_status not null default 'pending',
  image_paths text[] not null,
  result jsonb,
  error text,
  model text check (char_length(model) <= 100),
  input_tokens int check (input_tokens >= 0),
  output_tokens int check (output_tokens >= 0),
  cache_read_tokens int check (cache_read_tokens >= 0),
  cache_write_tokens int check (cache_write_tokens >= 0),
  dishes_added int check (dishes_added >= 0),
  applied_by uuid references public.staff(id) on delete set null,
  created_at timestamptz not null default now(),
  started_at timestamptz,
  finished_at timestamptz,
  applied_at timestamptz,
  constraint menu_imports_paths check (public.menu_import_paths_ok(restaurant_id, image_paths)),
  constraint menu_imports_error check (error is null or error in (
    'not_set_up', 'unavailable', 'photos_missing', 'not_a_menu', 'no_dishes', 'refused', 'too_long', 'busy',
    'failed', 'timed_out')),
  constraint menu_imports_failed_has_error check ((status = 'failed') = (error is not null)),
  constraint menu_imports_ready_has_result check (status not in ('ready', 'applied') or result is not null)
);
create index menu_imports_restaurant_created_idx on public.menu_imports (restaurant_id, created_at desc);
create index menu_imports_created_idx on public.menu_imports (created_at);
-- One running import per restaurant (create_menu_import also checks it under a row lock).
create unique index menu_imports_one_active_idx on public.menu_imports (restaurant_id)
  where status in ('pending', 'processing');

-- Managers read their restaurant's imports; every change goes through the RPCs below.
alter table public.menu_imports enable row level security;
revoke all on public.menu_imports from public, anon, authenticated, service_role;
grant select on public.menu_imports to authenticated;
create policy "managers read menu imports" on public.menu_imports
  for select to authenticated using (public.is_manager_of(restaurant_id));

-- Internal: imports this calendar month (Asia/Dhaka) that count toward the limit — every import except a failure
-- that never reached the reader (no tokens recorded: busy, timed out, not set up, photos missing).
-- All restaurants when p_restaurant_id is null (admin overview).
create function public.ai_imports_this_month(p_restaurant_id uuid) returns int
language sql stable security definer set search_path = '' as $$
  select count(*)::int
  from public.menu_imports m
  where (p_restaurant_id is null or m.restaurant_id = p_restaurant_id)
    and m.created_at >= date_trunc('month', now() at time zone 'Asia/Dhaka') at time zone 'Asia/Dhaka'
    and (m.status <> 'failed' or m.input_tokens is not null)
$$;
revoke execute on function public.ai_imports_this_month(uuid) from public, anon, authenticated, service_role;

-- Managers: the switch, the monthly limit, what is used and the running import (stuck ones left out).
create function public.get_menu_import_quota(p_restaurant_id uuid) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
begin
  perform public.acting_staff_id(p_restaurant_id, array['manager']::public.staff_role[]);
  return (
    select jsonb_build_object(
      'enabled', r.ai_import_enabled,
      'limit', r.ai_imports_per_month,
      'used', public.ai_imports_this_month(r.id),
      'activeId', (
        select m.id from public.menu_imports m
        where m.restaurant_id = r.id and m.status in ('pending', 'processing')
          and coalesce(m.started_at, m.created_at) > now() - interval '10 minutes'
        order by m.created_at desc
        limit 1))
    from public.restaurants r
    where r.id = p_restaurant_id
  );
end
$$;
revoke execute on function public.get_menu_import_quota(uuid) from public, anon;
grant execute on function public.get_menu_import_quota(uuid) to authenticated;

-- Managers: start an import with photos already uploaded to the restaurant's imports/ folder.
create function public.create_menu_import(p_restaurant_id uuid, p_image_paths text[]) returns uuid
language plpgsql security definer set search_path = '' as $$
declare
  v_staff_id uuid;
  v_name text;
  v_enabled boolean;
  v_limit int;
  v_id uuid;
begin
  v_staff_id := public.acting_staff_id(p_restaurant_id, array['manager']::public.staff_role[]);
  -- Concurrent starts for one restaurant wait here, so the checks below cannot race.
  select r.ai_import_enabled, r.ai_imports_per_month into v_enabled, v_limit
  from public.restaurants r where r.id = p_restaurant_id
  for update;
  if not v_enabled then
    raise exception 'ai_import_disabled';
  end if;
  if not public.menu_import_paths_ok(p_restaurant_id, p_image_paths) then
    raise exception 'invalid_import';
  end if;
  -- A run that died (a deploy, the platform's time limit) never blocks the next import for long.
  update public.menu_imports
  set status = 'failed', error = 'timed_out', finished_at = now()
  where restaurant_id = p_restaurant_id and status in ('pending', 'processing')
    and coalesce(started_at, created_at) <= now() - interval '10 minutes';
  if exists (
    select 1 from public.menu_imports m
    where m.restaurant_id = p_restaurant_id and m.status in ('pending', 'processing')
  ) then
    raise exception 'import_in_progress';
  end if;
  if public.ai_imports_this_month(p_restaurant_id) >= v_limit then
    raise exception 'limit_ai_imports' using detail = v_limit::text;
  end if;
  select s.name into v_name from public.staff s where s.id = v_staff_id;
  insert into public.menu_imports (restaurant_id, created_by, created_by_name, image_paths)
  values (p_restaurant_id, v_staff_id, v_name, p_image_paths)
  returning id into v_id;
  return v_id;
end
$$;
revoke execute on function public.create_menu_import(uuid, text[]) from public, anon;
grant execute on function public.create_menu_import(uuid, text[]) to authenticated;

-- Server only: take a pending import (of an active restaurant) for reading. Null when there is nothing to do.
create function public.claim_menu_import(p_import_id uuid) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_job jsonb;
begin
  update public.menu_imports m
  set status = 'processing', started_at = now()
  from public.restaurants r
  where m.id = p_import_id and m.status = 'pending' and r.id = m.restaurant_id and r.status = 'active'
  returning jsonb_build_object('restaurantId', m.restaurant_id, 'imagePaths', to_jsonb(m.image_paths)) into v_job;
  return v_job;
end
$$;
revoke execute on function public.claim_menu_import(uuid) from public, anon, authenticated;
grant execute on function public.claim_menu_import(uuid) to service_role;

-- Server only: store the review draft (ready) or why reading failed, with the token usage. False when the import
-- was not being read (already finished, or never claimed).
create function public.finish_menu_import(
  p_import_id uuid, p_result jsonb default null, p_error text default null, p_usage jsonb default null
) returns boolean
language plpgsql security definer set search_path = '' as $$
begin
  if (p_result is null) = (p_error is null) or (p_result is not null and jsonb_typeof(p_result) <> 'object') then
    raise exception 'invalid_import';
  end if;
  update public.menu_imports
  set status = (case when p_result is null then 'failed' else 'ready' end)::public.menu_import_status,
      result = p_result,
      error = p_error,
      finished_at = now(),
      model = left(p_usage ->> 'model', 100),
      input_tokens = (p_usage ->> 'inputTokens')::int,
      output_tokens = (p_usage ->> 'outputTokens')::int,
      cache_read_tokens = (p_usage ->> 'cacheReadTokens')::int,
      cache_write_tokens = (p_usage ->> 'cacheWriteTokens')::int
  where id = p_import_id and status = 'processing';
  return found;
end
$$;
revoke execute on function public.finish_menu_import(uuid, jsonb, text, jsonb) from public, anon, authenticated;
grant execute on function public.finish_menu_import(uuid, jsonb, text, jsonb) to service_role;

-- Managers: throw a draft away. Returns its photo paths so the server action can delete them.
create function public.discard_menu_import(p_import_id uuid) returns text[]
language plpgsql security definer set search_path = '' as $$
declare
  v_restaurant_id uuid;
  v_status public.menu_import_status;
  v_paths text[];
begin
  select m.restaurant_id, m.status, m.image_paths into v_restaurant_id, v_status, v_paths
  from public.menu_imports m where m.id = p_import_id
  for update;
  if v_restaurant_id is null then
    raise exception 'import_not_found';
  end if;
  perform public.acting_staff_id(v_restaurant_id, array['manager']::public.staff_role[]);
  if v_status <> 'ready' then
    raise exception 'import_wrong_status';
  end if;
  update public.menu_imports set status = 'discarded' where id = p_import_id;
  return v_paths;
end
$$;
revoke execute on function public.discard_menu_import(uuid) from public, anon;
grant execute on function public.discard_menu_import(uuid) to authenticated;

-- Plan 6's upload rule, plus the imports/ folder while Servdeck's AI-import switch is on.
-- (Same body as 20261130000160_storage_hygiene.sql apart from the folder list and the switch check.)
create or replace function public.can_upload_menu_image(p_name text) returns boolean
language plpgsql stable security definer set search_path = '' as $$
declare
  v_restaurant_id uuid;
  v_quota bigint;
  v_ai_import boolean;
begin
  if p_name is null or p_name !~ ('^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/(items|logo|imports)/'
      || '[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\.(jpg|png|webp)$') then
    return false;
  end if;
  if not public.manages_storage_folder(p_name) then
    return false;
  end if;
  v_restaurant_id := split_part(p_name, '/', 1)::uuid;
  select r.storage_mb::bigint * 1048576, r.ai_import_enabled into v_quota, v_ai_import
  from public.restaurants r where r.id = v_restaurant_id;
  if split_part(p_name, '/', 2) = 'imports' and not v_ai_import then
    return false;
  end if;
  return public.storage_used_bytes(v_restaurant_id) < v_quota;
end
$$;

-- Plan 6's orphan sweep, now also keeping the photos of imports that are still being read or reviewed.
-- (Same body as 20261130000160_storage_hygiene.sql apart from the menu_imports check.)
create or replace function public.admin_orphan_objects(p_admin_id uuid, p_limit int default 1000) returns jsonb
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
        and not exists (
          select 1 from public.menu_imports m
          where m.status in ('pending', 'processing', 'ready') and o.name = any (m.image_paths))
      order by o.created_at, o.name
      limit least(greatest(coalesce(p_limit, 1000), 1), 1000)
    ) x
  ), '[]'::jsonb);
end
$$;
```

Before pushing, open `supabase/migrations/20261130000160_storage_hygiene.sql` and compare the two replaced function bodies with the ones there: if Plan 6's applied versions differ from what is quoted here (apart from the lines this migration adds), keep Plan 6's applied body and add only the new lines (`imports` in the folder list, the `v_ai_import` check; the `menu_imports` `not exists`). `create or replace` keeps each function's grants.

- [ ] **Step 4: Apply it, run the database tests and regenerate types**

Run: `npm run db:push && npm run test:db && npm run db:types && npx prettier --write src/lib/supabase/database.types.ts`
Expected: `menu_imports.test.sql` 35/35; `storage_hygiene.test.sql` still 17/17; `RESULT: PASS` (baseline + 35). `database.types.ts` now lists `menu_imports`, `menu_import_status` and the five RPCs (`finish_menu_import` with optional `p_result`, `p_error`, `p_usage`).

- [ ] **Step 5: Commit**

```bash
git add supabase/migrations/20261201000200_menu_imports.sql supabase/tests/menu_imports.test.sql src/lib/supabase/database.types.ts
git commit -m "feat: menu_imports with the AI-import switch, monthly limit, one-at-a-time rule and the server-only claim and finish RPCs" -m "Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
```

---

### Task 2: `apply_menu_import` — one transaction, the menu forms' rules again in SQL, idempotent

"Add to menu" is one call: the database re-checks every reviewed line with the same limits as the manual forms, respects the plan's dish limit, inserts categories, dishes, option groups and options in one transaction, marks the import applied, and refuses to do it twice.

**Files:**
- Create: `supabase/migrations/20261201000210_menu_import_apply.sql`
- Create: `supabase/tests/menu_import_apply.test.sql`
- Modify: `src/lib/supabase/database.types.ts` (regenerated)

**Interfaces:**
- Consumes: `menu_imports`, `menu_import_status` (Task 1); `acting_staff_id`; `restaurants.max_dishes` and Plan 6's `menu_items_enforce_limit` trigger (both raise `limit_dishes` with the limit as `detail`).
- Produces:
  - Internal `menu_import_text_ok(p jsonb, p_min int, p_max int)`, `menu_import_money_ok(p jsonb)`, `menu_import_payload_ok(p jsonb)` → boolean.
  - `apply_menu_import(p_import_id uuid, p_payload jsonb) → { categories: int (new ones), dishes: int, imagePaths: text[] }` (managers). Payload: `{ categories: [{ existingId: uuid | null, nameEn, nameBn, dishes: [{ nameEn, nameBn, descriptionEn, descriptionBn, price: int poisha, groups: [{ nameEn, nameBn, minSelect: int, maxSelect: int, options: [{ nameEn, nameBn, priceDelta: int poisha }] }] }] }] }` — 1–50 categories, 1–200 dishes each, ≤ 500 dishes, ≤ 10 groups per dish, 1–30 options per group, text trimmed, names 1–60 (dish 1–80), Bangla 0–60 (dish 0–80), descriptions 0–300, prices 0–10 000 000, `minSelect` 0–20 ≤ `maxSelect` 1–20, `minSelect` ≤ number of options; `nameEn`/`nameBn` of a category are only read when `existingId` is null. Errors: `import_not_found`, `42501 not_allowed`, `import_already_applied`, `import_wrong_status`, `invalid_import`, `limit_dishes` (`detail` = limit).

- [ ] **Step 1: Write the failing pgTAP file**

`supabase/tests/menu_import_apply.test.sql`:

```sql
begin;
create extension if not exists pgtap with schema extensions;
select plan(22);

-- Fixtures (run as postgres, which bypasses RLS)
insert into auth.users (id, email) values
  ('d5000000-0000-0000-0000-0000000000a1', 'p5apply-dina@example.com'),
  ('d5000000-0000-0000-0000-0000000000a2', 'p5apply-wali@example.com'),
  ('d5000000-0000-0000-0000-0000000000b1', 'p5apply-bela@example.com');
insert into public.restaurants (id, name, slug) values
  ('d5d5d5d5-0000-0000-0000-000000000001', 'P5 Apply Alpha', 'p5apply-alpha-test'),
  ('d5d5d5d5-0000-0000-0000-000000000002', 'P5 Apply Beta', 'p5apply-beta-test');
update public.restaurants set max_dishes = 10, ai_import_enabled = true
where id in ('d5d5d5d5-0000-0000-0000-000000000001', 'd5d5d5d5-0000-0000-0000-000000000002');
insert into public.staff (id, restaurant_id, user_id, name, role, phone, is_owner) values
  ('d5100000-0000-0000-0000-0000000000a1', 'd5d5d5d5-0000-0000-0000-000000000001', 'd5000000-0000-0000-0000-0000000000a1', 'Apply Dina', 'manager', null, true),
  ('d5100000-0000-0000-0000-0000000000a2', 'd5d5d5d5-0000-0000-0000-000000000001', 'd5000000-0000-0000-0000-0000000000a2', 'Apply Wali', 'waiter', '+8801866510002', false),
  ('d5100000-0000-0000-0000-0000000000b1', 'd5d5d5d5-0000-0000-0000-000000000002', 'd5000000-0000-0000-0000-0000000000b1', 'Apply Bela', 'manager', null, true);
insert into public.menu_categories (id, restaurant_id, name_en, sort) values
  ('d5300000-0000-0000-0000-000000000001', 'd5d5d5d5-0000-0000-0000-000000000001', 'Drinks', 0),
  ('d5300000-0000-0000-0000-000000000002', 'd5d5d5d5-0000-0000-0000-000000000002', 'Beta Drinks', 0);
insert into public.menu_items (restaurant_id, category_id, name_en, price, sort) values
  ('d5d5d5d5-0000-0000-0000-000000000001', 'd5300000-0000-0000-0000-000000000001', 'Tea', 2000, 0);
insert into public.menu_imports (id, restaurant_id, created_by, created_by_name, image_paths, status, result, error) values
  ('d5400000-0000-0000-0000-000000000001', 'd5d5d5d5-0000-0000-0000-000000000001', 'd5100000-0000-0000-0000-0000000000a1',
   'Apply Dina', array['d5d5d5d5-0000-0000-0000-000000000001/imports/d5200000-0000-4000-8000-000000000001.jpg'],
   'ready', '{"version": 1, "categories": [], "notes": []}', null),
  ('d5400000-0000-0000-0000-000000000002', 'd5d5d5d5-0000-0000-0000-000000000001', 'd5100000-0000-0000-0000-0000000000a1',
   'Apply Dina', array['d5d5d5d5-0000-0000-0000-000000000001/imports/d5200000-0000-4000-8000-000000000002.jpg'],
   'failed', null, 'busy');

-- The reviewed payload: a new category with two dishes (one with sizes) and one dish merged into Drinks.
select set_config('test.payload', $json${"categories": [
  {"existingId": null, "nameEn": "Biryani", "nameBn": "বিরিয়ানি", "dishes": [
    {"nameEn": "Kacchi Biryani", "nameBn": "কাচ্চি বিরিয়ানি", "descriptionEn": "Mutton and rice", "descriptionBn": "",
     "price": 35000, "groups": [
       {"nameEn": "Size", "nameBn": "সাইজ", "minSelect": 1, "maxSelect": 1, "options": [
         {"nameEn": "Half", "nameBn": "হাফ", "priceDelta": 0},
         {"nameEn": "Full", "nameBn": "ফুল", "priceDelta": 30000}]}]},
    {"nameEn": "Morog Polao", "nameBn": "মোরগ পোলাও", "descriptionEn": "", "descriptionBn": "", "price": 22000,
     "groups": []}]},
  {"existingId": "d5300000-0000-0000-0000-000000000001", "nameEn": "", "nameBn": "", "dishes": [
    {"nameEn": "Borhani", "nameBn": "বোরহানি", "descriptionEn": "", "descriptionBn": "", "price": 6000,
     "groups": []}]}
]}$json$, true);

select ok(
  has_function_privilege('authenticated', 'public.apply_menu_import(uuid, jsonb)', 'execute')
    and not has_function_privilege('anon', 'public.apply_menu_import(uuid, jsonb)', 'execute')
    and not has_function_privilege('authenticated', 'public.menu_import_payload_ok(jsonb)', 'execute')
    and not has_function_privilege('authenticated', 'public.menu_import_text_ok(jsonb, int, int)', 'execute')
    and not has_function_privilege('authenticated', 'public.menu_import_money_ok(jsonb)', 'execute')
    and not has_function_privilege('service_role', 'public.menu_import_payload_ok(jsonb)', 'execute'),
  'managers apply imports; the payload checks are internal');

-- Wali (waiter) and Bela (manager of Beta)
set local role authenticated;
set local request.jwt.claims to '{"sub":"d5000000-0000-0000-0000-0000000000a2","role":"authenticated"}';
select throws_ok(
  $$ select public.apply_menu_import('d5400000-0000-0000-0000-000000000001', current_setting('test.payload')::jsonb) $$,
  '42501', 'not_allowed', 'waiters cannot add an import to the menu');
set local request.jwt.claims to '{"sub":"d5000000-0000-0000-0000-0000000000b1","role":"authenticated"}';
select throws_ok(
  $$ select public.apply_menu_import('d5400000-0000-0000-0000-000000000001', current_setting('test.payload')::jsonb) $$,
  '42501', 'not_allowed', 'nor can another restaurant''s manager');

-- Dina, manager of Alpha: every rule of the menu forms, again
set local request.jwt.claims to '{"sub":"d5000000-0000-0000-0000-0000000000a1","role":"authenticated"}';
select throws_ok(
  $$ select public.apply_menu_import('d5400000-0000-0000-0000-0000000000ff', current_setting('test.payload')::jsonb) $$,
  'P0001', 'import_not_found', 'an unknown import');
select throws_ok(
  $$ select public.apply_menu_import('d5400000-0000-0000-0000-000000000002', current_setting('test.payload')::jsonb) $$,
  'P0001', 'import_wrong_status', 'only a ready import can be added');
select throws_ok(
  $$ select public.apply_menu_import('d5400000-0000-0000-0000-000000000001', '{"categories": []}') $$,
  'P0001', 'invalid_import', 'an empty payload');
select throws_ok(
  $$ select public.apply_menu_import('d5400000-0000-0000-0000-000000000001',
       jsonb_set(current_setting('test.payload')::jsonb, '{categories,0,dishes,1,price}', '22000.5')) $$,
  'P0001', 'invalid_import', 'prices are whole poisha');
select throws_ok(
  $$ select public.apply_menu_import('d5400000-0000-0000-0000-000000000001',
       jsonb_set(current_setting('test.payload')::jsonb, '{categories,0,dishes,1,nameEn}', to_jsonb(repeat('x', 81)))) $$,
  'P0001', 'invalid_import', 'dish names are at most 80 characters');
select throws_ok(
  $$ select public.apply_menu_import('d5400000-0000-0000-0000-000000000001',
       jsonb_set(current_setting('test.payload')::jsonb, '{categories,0,dishes,1,nameEn}', '" Morog Polao"')) $$,
  'P0001', 'invalid_import', 'text arrives trimmed');
select throws_ok(
  $$ select public.apply_menu_import('d5400000-0000-0000-0000-000000000001',
       jsonb_set(current_setting('test.payload')::jsonb, '{categories,0,dishes,0,groups,0,minSelect}', '3')) $$,
  'P0001', 'invalid_import', 'a group cannot require more options than it has');
select throws_ok(
  $$ select public.apply_menu_import('d5400000-0000-0000-0000-000000000001',
       jsonb_set(current_setting('test.payload')::jsonb, '{categories,0,dishes,0,groups,0,maxSelect}', '0')) $$,
  'P0001', 'invalid_import', 'a group allows at least one choice');
select throws_ok(
  $$ select public.apply_menu_import('d5400000-0000-0000-0000-000000000001',
       jsonb_set(current_setting('test.payload')::jsonb, '{categories,1,existingId}', '"d5300000-0000-0000-0000-000000000002"')) $$,
  'P0001', 'invalid_import', 'dishes only go into the restaurant''s own categories');
reset role;
update public.restaurants set max_dishes = 3 where id = 'd5d5d5d5-0000-0000-0000-000000000001';
set local role authenticated;
select throws_ok(
  $$ select public.apply_menu_import('d5400000-0000-0000-0000-000000000001', current_setting('test.payload')::jsonb) $$,
  'P0001', 'limit_dishes', 'the plan''s dish limit counts the whole import (1 + 3 > 3)');
reset role;
update public.restaurants set max_dishes = 10 where id = 'd5d5d5d5-0000-0000-0000-000000000001';
select is((select count(*)::int from public.menu_items where restaurant_id = 'd5d5d5d5-0000-0000-0000-000000000001'), 1,
  'a refused import adds nothing');

-- The real thing
set local role authenticated;
select is(
  (select (r ->> 'categories') || ':' || (r ->> 'dishes') || ':' || (r -> 'imagePaths' ->> 0)
   from (select public.apply_menu_import('d5400000-0000-0000-0000-000000000001',
                                         current_setting('test.payload')::jsonb) as r) x),
  '1:3:d5d5d5d5-0000-0000-0000-000000000001/imports/d5200000-0000-4000-8000-000000000001.jpg',
  'a manager adds the reviewed import in one call');
reset role;
select is(
  (select string_agg(name_en || '@' || sort, ',' order by sort) from public.menu_categories
   where restaurant_id = 'd5d5d5d5-0000-0000-0000-000000000001'),
  'Drinks@0,Biryani@1', 'a new category goes after the existing ones');
select is(
  (select string_agg(name_en || '@' || sort, ',' order by sort) from public.menu_items
   where category_id = 'd5300000-0000-0000-0000-000000000001'),
  'Tea@0,Borhani@1', 'merged dishes go after the category''s own');
select is(
  (select g.name_en || ':' || g.min_select || '-' || g.max_select || ':'
            || string_agg(o.name_en || '+' || o.price_delta, ',' order by o.sort)
   from public.option_groups g
   join public.options o on o.group_id = g.id
   join public.menu_items i on i.id = g.item_id
   where i.restaurant_id = 'd5d5d5d5-0000-0000-0000-000000000001' and i.name_en = 'Kacchi Biryani'
   group by g.id, g.name_en, g.min_select, g.max_select),
  'Size:1-1:Half+0,Full+30000', 'option groups and options arrive in order with their extra prices');
select is(
  (select count(*)::int from public.menu_items
   where restaurant_id = 'd5d5d5d5-0000-0000-0000-000000000001' and name_en <> 'Tea'
     and available and photo_path is null),
  3, 'imported dishes are available, without photos');
select is(
  (select status::text || ':' || dishes_added || ':'
            || (applied_by = 'd5100000-0000-0000-0000-0000000000a1')::text || ':' || (applied_at is not null)::text
   from public.menu_imports where id = 'd5400000-0000-0000-0000-000000000001'),
  'applied:3:true:true', 'the import records who added it and how many dishes');
set local role authenticated;
select throws_ok(
  $$ select public.apply_menu_import('d5400000-0000-0000-0000-000000000001', current_setting('test.payload')::jsonb) $$,
  'P0001', 'import_already_applied', 'adding the same import twice is refused');
reset role;
select is((select count(*)::int from public.menu_items where restaurant_id = 'd5d5d5d5-0000-0000-0000-000000000001'), 4,
  'so nothing is added twice');

select * from finish();
rollback;
```

- [ ] **Step 2: Run it to make sure it fails**

Run: `npm run test:db`
Expected: `menu_import_apply.test.sql` errors with `function public.apply_menu_import(uuid, jsonb) does not exist`; `RESULT: FAIL`.

- [ ] **Step 3: Write the migration**

`supabase/migrations/20261201000210_menu_import_apply.sql`:

```sql
-- Servdeck Plan 5: add a reviewed menu import to the menu in one transaction. The payload is checked again here
-- with the manual menu forms' limits (src/lib/menu/schemas.ts; the review screen uses the same schemas through
-- src/lib/menu-import/apply.ts), so a hand-crafted request cannot store anything the forms would refuse.

-- Internal: a JSON string, already trimmed, of p_min..p_max characters (code points, like the table checks).
create function public.menu_import_text_ok(p jsonb, p_min int, p_max int) returns boolean
language plpgsql immutable set search_path = '' as $$
declare
  v text;
begin
  if p is null or jsonb_typeof(p) <> 'string' then
    return false;
  end if;
  v := p #>> '{}';
  return char_length(v) between p_min and p_max and v = btrim(v);
end
$$;

-- Internal: a whole number of poisha, 0 to ৳ 100,000 (MAX_PRICE_POISHA).
create function public.menu_import_money_ok(p jsonb) returns boolean
language plpgsql immutable set search_path = '' as $$
begin
  if p is null or jsonb_typeof(p) <> 'number' then
    return false;
  end if;
  if (p #>> '{}') !~ '^[0-9]{1,8}$' then
    return false;
  end if;
  return (p #>> '{}')::int <= 10000000;
end
$$;

-- Internal: the whole payload's shape and limits. Each check is its own IF, so a later check never runs on a
-- value an earlier one refused (SQL does not promise left-to-right evaluation of OR).
create function public.menu_import_payload_ok(p jsonb) returns boolean
language plpgsql immutable set search_path = '' as $$
declare
  c jsonb;
  d jsonb;
  g jsonb;
  o jsonb;
  v_dishes int := 0;
begin
  if p is null or jsonb_typeof(p) <> 'object' or jsonb_typeof(p -> 'categories') is distinct from 'array' then
    return false;
  end if;
  if jsonb_array_length(p -> 'categories') not between 1 and 50 then
    return false;
  end if;
  for c in select value from jsonb_array_elements(p -> 'categories') loop
    if jsonb_typeof(c) <> 'object' or jsonb_typeof(c -> 'dishes') is distinct from 'array' then
      return false;
    end if;
    if jsonb_array_length(c -> 'dishes') not between 1 and 200 then
      return false;
    end if;
    if jsonb_typeof(c -> 'existingId') = 'string' then
      if (c ->> 'existingId') !~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' then
        return false;
      end if;
    elsif jsonb_typeof(c -> 'existingId') = 'null' then
      if not public.menu_import_text_ok(c -> 'nameEn', 1, 60) or not public.menu_import_text_ok(c -> 'nameBn', 0, 60) then
        return false;
      end if;
    else
      return false;
    end if;
    for d in select value from jsonb_array_elements(c -> 'dishes') loop
      v_dishes := v_dishes + 1;
      if jsonb_typeof(d) <> 'object' or jsonb_typeof(d -> 'groups') is distinct from 'array' then
        return false;
      end if;
      if not public.menu_import_text_ok(d -> 'nameEn', 1, 80) or not public.menu_import_text_ok(d -> 'nameBn', 0, 80)
         or not public.menu_import_text_ok(d -> 'descriptionEn', 0, 300)
         or not public.menu_import_text_ok(d -> 'descriptionBn', 0, 300)
         or not public.menu_import_money_ok(d -> 'price')
         or jsonb_array_length(d -> 'groups') > 10 then
        return false;
      end if;
      for g in select value from jsonb_array_elements(d -> 'groups') loop
        if jsonb_typeof(g) <> 'object' or jsonb_typeof(g -> 'options') is distinct from 'array' then
          return false;
        end if;
        if not public.menu_import_text_ok(g -> 'nameEn', 1, 60) or not public.menu_import_text_ok(g -> 'nameBn', 0, 60)
           or jsonb_typeof(g -> 'minSelect') is distinct from 'number'
           or jsonb_typeof(g -> 'maxSelect') is distinct from 'number'
           or jsonb_array_length(g -> 'options') not between 1 and 30 then
          return false;
        end if;
        if (g ->> 'minSelect') !~ '^[0-9]{1,2}$' or (g ->> 'maxSelect') !~ '^[0-9]{1,2}$' then
          return false;
        end if;
        if (g ->> 'minSelect')::int > 20 or (g ->> 'maxSelect')::int not between 1 and 20
           or (g ->> 'minSelect')::int > (g ->> 'maxSelect')::int
           or (g ->> 'minSelect')::int > jsonb_array_length(g -> 'options') then
          return false;
        end if;
        for o in select value from jsonb_array_elements(g -> 'options') loop
          if jsonb_typeof(o) <> 'object' then
            return false;
          end if;
          if not public.menu_import_text_ok(o -> 'nameEn', 1, 60) or not public.menu_import_text_ok(o -> 'nameBn', 0, 60)
             or not public.menu_import_money_ok(o -> 'priceDelta') then
            return false;
          end if;
        end loop;
      end loop;
    end loop;
  end loop;
  return v_dishes <= 500;
end
$$;

revoke execute on function
  public.menu_import_text_ok(jsonb, int, int),
  public.menu_import_money_ok(jsonb),
  public.menu_import_payload_ok(jsonb)
from public, anon, authenticated, service_role;

-- Managers: add the reviewed import to the menu. Locks the import first, so a double click waits and is refused.
-- New categories go after the existing ones; dishes go after the category's own; options keep their order.
-- Dishes are available and have no photo. One call, one transaction: any refusal adds nothing.
create function public.apply_menu_import(p_import_id uuid, p_payload jsonb) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_restaurant_id uuid;
  v_status public.menu_import_status;
  v_paths text[];
  v_staff_id uuid;
  v_max_dishes int;
  v_new_dishes int;
  v_new_categories int := 0;
  v_cat jsonb;
  v_dish jsonb;
  v_group jsonb;
  v_group_sort bigint;
  v_cat_id uuid;
  v_dish_id uuid;
  v_group_id uuid;
  v_cat_sort int;
  v_dish_sort int;
begin
  select m.restaurant_id, m.status, m.image_paths into v_restaurant_id, v_status, v_paths
  from public.menu_imports m where m.id = p_import_id
  for update;
  if v_restaurant_id is null then
    raise exception 'import_not_found';
  end if;
  v_staff_id := public.acting_staff_id(v_restaurant_id, array['manager']::public.staff_role[]);
  if v_status = 'applied' then
    raise exception 'import_already_applied';
  end if;
  if v_status <> 'ready' then
    raise exception 'import_wrong_status';
  end if;
  if not public.menu_import_payload_ok(p_payload) then
    raise exception 'invalid_import';
  end if;

  -- The plan's dish limit for the whole import at once (the per-row trigger would stop halfway with the same error).
  select coalesce(sum(jsonb_array_length(c.value -> 'dishes')), 0)::int into v_new_dishes
  from jsonb_array_elements(p_payload -> 'categories') as c;
  select r.max_dishes into v_max_dishes from public.restaurants r where r.id = v_restaurant_id;
  if (select count(*) from public.menu_items i where i.restaurant_id = v_restaurant_id) + v_new_dishes > v_max_dishes then
    raise exception 'limit_dishes' using detail = v_max_dishes::text;
  end if;

  select coalesce(max(c.sort), -1) into v_cat_sort from public.menu_categories c where c.restaurant_id = v_restaurant_id;

  for v_cat in select value from jsonb_array_elements(p_payload -> 'categories') loop
    if jsonb_typeof(v_cat -> 'existingId') = 'string' then
      v_cat_id := null;
      select c.id into v_cat_id from public.menu_categories c
      where c.id = (v_cat ->> 'existingId')::uuid and c.restaurant_id = v_restaurant_id;
      if v_cat_id is null then
        raise exception 'invalid_import' using detail = 'category';
      end if;
    else
      v_cat_sort := v_cat_sort + 1;
      insert into public.menu_categories (restaurant_id, name_en, name_bn, sort)
      values (v_restaurant_id, v_cat ->> 'nameEn', v_cat ->> 'nameBn', v_cat_sort)
      returning id into v_cat_id;
      v_new_categories := v_new_categories + 1;
    end if;

    select coalesce(max(i.sort), -1) into v_dish_sort from public.menu_items i where i.category_id = v_cat_id;
    for v_dish in select value from jsonb_array_elements(v_cat -> 'dishes') loop
      v_dish_sort := v_dish_sort + 1;
      insert into public.menu_items (
        restaurant_id, category_id, name_en, name_bn, description_en, description_bn, price, available, sort
      ) values (
        v_restaurant_id, v_cat_id, v_dish ->> 'nameEn', v_dish ->> 'nameBn', v_dish ->> 'descriptionEn',
        v_dish ->> 'descriptionBn', (v_dish ->> 'price')::int, true, v_dish_sort
      )
      returning id into v_dish_id;

      for v_group, v_group_sort in
        select value, ordinality - 1 from jsonb_array_elements(v_dish -> 'groups') with ordinality
      loop
        insert into public.option_groups (restaurant_id, item_id, name_en, name_bn, min_select, max_select, sort)
        values (v_restaurant_id, v_dish_id, v_group ->> 'nameEn', v_group ->> 'nameBn',
                (v_group ->> 'minSelect')::int, (v_group ->> 'maxSelect')::int, v_group_sort::int)
        returning id into v_group_id;
        insert into public.options (restaurant_id, group_id, name_en, name_bn, price_delta, sort)
        select v_restaurant_id, v_group_id, o.value ->> 'nameEn', o.value ->> 'nameBn',
               (o.value ->> 'priceDelta')::int, (o.ordinality - 1)::int
        from jsonb_array_elements(v_group -> 'options') with ordinality as o;
      end loop;
    end loop;
  end loop;

  update public.menu_imports
  set status = 'applied', applied_at = now(), applied_by = v_staff_id, dishes_added = v_new_dishes
  where id = p_import_id;

  return jsonb_build_object('categories', v_new_categories, 'dishes', v_new_dishes, 'imagePaths', to_jsonb(v_paths));
end
$$;
revoke execute on function public.apply_menu_import(uuid, jsonb) from public, anon;
grant execute on function public.apply_menu_import(uuid, jsonb) to authenticated;
```

- [ ] **Step 4: Apply it, run the database tests and regenerate types**

Run: `npm run db:push && npm run test:db && npm run db:types && npx prettier --write src/lib/supabase/database.types.ts`
Expected: `menu_import_apply.test.sql` 22/22; `RESULT: PASS` (baseline + 57).

- [ ] **Step 5: Commit**

```bash
git add supabase/migrations/20261201000210_menu_import_apply.sql supabase/tests/menu_import_apply.test.sql src/lib/supabase/database.types.ts
git commit -m "feat: apply_menu_import adds a reviewed import in one idempotent transaction with the menu forms' rules" -m "Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
```

---

### Task 3: The reader's answer, the review draft and the manager-facing words

Pure code, no I/O: the Zod schema Claude answers in, a canned answer for tests, the statuses and messages of an import, the two new plan-limit sentences, and the conversion of the reader's answer into the review document (prices to taka text through the existing money helpers, unreadable/unsure prices flagged, generated translations marked).

**Files:**
- Create: `src/lib/ai/menu-schema.ts`, `src/lib/ai/fake-menu.ts`, `src/lib/menu-import/status.ts`, `src/lib/menu-import/draft.ts`
- Modify: `src/lib/limits.ts` (Plan 6), `tests/unit/limits.test.ts` (append one `describe`)
- Test: `tests/unit/menu-import-status.test.ts`, `tests/unit/menu-import-draft.test.ts`

**Interfaces:**
- Consumes: `parseTaka`, `takaAmount` (`src/lib/money.ts`); `limitMessage` (Plan 6); `staffOrderError` (`src/lib/orders/errors.ts`).
- Produces:
  - `src/lib/ai/menu-schema.ts`: `extractedMenuSchema` and types `ExtractedMenu`, `ExtractedCategory`, `ExtractedDish`, `ExtractedGroup`, `ExtractedOption`, `ExtractedPrice`, `TextSource` (`'printed' | 'translated' | 'transliterated'`).
  - `src/lib/ai/fake-menu.ts`: `FAKE_MENU: ExtractedMenu` (Biryani: Kacchi Biryani ৳ 350 with Size Half +0 / Full +300, Morog Polao unreadable; Drinks: Borhani ৳ 60, Lemon Mint ৳ 80 unsure).
  - `src/lib/limits.ts`: `AI_IMPORT_DISABLED_MESSAGE`, `aiImportLimitMessage(limit: number): string`; `limitMessage` also words `ai_import_disabled` and `limit_ai_imports`.
  - `src/lib/menu-import/status.ts`: `IMPORT_STATUSES`, `type ImportStatus`, `IMPORT_ERROR_CODES`, `type ImportErrorCode`, `MAX_IMPORT_PHOTOS = 5`, `POLL_MS = 3000`, `STALE_MS = 600000`, `AI_NOT_SET_UP`, `NO_PHOTOS`, `TOO_MANY_PHOTOS`, `IMPORT_NOT_FOUND`, `DRAFT_UNREADABLE`, `type PhotoUpload`, `type ImportPoll`, `isWorking(status)`, `statusChip(status) → { label, tone }`, `importErrorMessage(code: string | null)`, `importRpcError(error) → string | null`, `flagsMessage(n)`, `fixLinesMessage(n)`, `dishCountText(dishes, categories)`, `readyMessage(n)`, `addedMessage(n)`, `importQuotaSchema`, `appliedSchema`, `ownImportPaths(restaurantId, paths: unknown) → string[] | null`.
  - `src/lib/menu-import/draft.ts`: `TEXT_FIELDS`, `type TextField`, `NEW_CATEGORY = 'new'`, `DRAFT_LIMITS`, schemas `draftOptionSchema`, `draftGroupSchema`, `draftDishSchema`, `draftCategorySchema`, `reviewDraftSchema`, types `PriceFlag`, `DraftOption`, `DraftGroup`, `DraftDish`, `DraftCategory`, `ReviewDraft`, `readPrice(price) → { value, flag }`, `toReviewDraft(menu) → ReviewDraft`, `countDishes(draft)`, `countFlags(draft)`. Keys: category `c0`, dish `c0-d0`, group `c0-d0-g0`, option `c0-d0-g0-o0` (by position in the reader's answer).

- [ ] **Step 1: Write the failing tests**

Append to `tests/unit/limits.test.ts` (keep its existing imports and add `AI_IMPORT_DISABLED_MESSAGE` and `aiImportLimitMessage` to the `@/lib/limits` import):

```ts
describe('AI menu import limits (Plan 5)', () => {
  it('words the monthly limit with the number from the error detail', () => {
    expect(limitMessage({ code: 'P0001', message: 'limit_ai_imports', details: '5' })).toBe(
      "Your plan allows 5 AI menu imports a month, and this month's are used up. Add dishes by hand, or contact Servdeck support for more.",
    )
  })

  it('uses the singular for one import a month', () => {
    expect(aiImportLimitMessage(1)).toBe(
      "Your plan allows 1 AI menu import a month, and this month's are used up. Add dishes by hand, or contact Servdeck support for more.",
    )
  })

  it('says when the plan has no AI imports at all', () => {
    expect(limitMessage({ code: 'P0001', message: 'limit_ai_imports', details: '0' })).toBe(
      "Your plan doesn't include AI menu imports. Contact Servdeck support to add them.",
    )
  })

  it('still explains the limit without a detail', () => {
    expect(limitMessage({ code: 'P0001', message: 'limit_ai_imports', details: null })).toBe(
      "This month's AI menu imports are used up. Add dishes by hand, or contact Servdeck support for more.",
    )
  })

  it("explains Servdeck's switch", () => {
    expect(limitMessage({ code: 'P0001', message: 'ai_import_disabled' })).toBe(AI_IMPORT_DISABLED_MESSAGE)
    expect(AI_IMPORT_DISABLED_MESSAGE).toBe(
      'AI menu import is turned off for this restaurant. Contact Servdeck support to turn it on.',
    )
  })
})
```

`tests/unit/menu-import-status.test.ts`:

```ts
import { describe, it, expect } from 'vitest'
import {
  IMPORT_STATUSES,
  addedMessage,
  dishCountText,
  fixLinesMessage,
  flagsMessage,
  importErrorMessage,
  importQuotaSchema,
  importRpcError,
  isWorking,
  ownImportPaths,
  readyMessage,
  statusChip,
  type ImportStatus,
} from '@/lib/menu-import/status'

const RID = '0b0b0b0b-0000-4000-8000-000000000001'

describe('import messages', () => {
  it('words each failure for the manager and falls back for anything unknown', () => {
    expect(importErrorMessage('busy')).toBe(
      'The menu reader is busy right now. Try again in a few minutes. This try does not count toward your monthly imports.',
    )
    expect(importErrorMessage('not_a_menu')).toBe(
      "These photos don't look like a menu. Try a clearer photo of the printed menu.",
    )
    expect(importErrorMessage('too_long')).toBe('This menu is too long to read in one go. Import fewer photos at a time.')
    expect(importErrorMessage('constructor')).toBe(importErrorMessage('failed'))
    expect(importErrorMessage(null)).toBe(importErrorMessage('failed'))
  })

  it('maps the import RPC refusals, plan limits and role checks', () => {
    expect(importRpcError({ code: 'P0001', message: 'import_in_progress' })).toBe(
      'A menu import is already running. Wait for it to finish.',
    )
    expect(importRpcError({ code: 'P0001', message: 'import_already_applied' })).toBe(
      'These dishes were already added to your menu.',
    )
    expect(importRpcError({ code: 'P0001', message: 'limit_ai_imports', details: '5' })).toBe(
      "Your plan allows 5 AI menu imports a month, and this month's are used up. Add dishes by hand, or contact Servdeck support for more.",
    )
    expect(importRpcError({ code: 'P0001', message: 'limit_dishes', details: '200' })).toBe(
      'Your plan allows 200 dishes. Delete dishes you no longer serve, or contact Servdeck support for more.',
    )
    expect(importRpcError({ code: '42501', message: 'not_allowed' })).toBe("Your role can't do that.")
    expect(importRpcError({ code: '23505', message: 'duplicate key value violates unique constraint' })).toBeNull()
  })

  it('counts flagged prices, lines to fix and dishes in plain words', () => {
    expect(flagsMessage(1)).toBe('1 price needs checking')
    expect(flagsMessage(2)).toBe('2 prices need checking')
    expect(fixLinesMessage(1)).toBe('Fix 1 line before adding the dishes to your menu.')
    expect(fixLinesMessage(3)).toBe('Fix 3 lines before adding the dishes to your menu.')
    expect(dishCountText(4, 2)).toBe('4 dishes in 2 categories')
    expect(dishCountText(1, 1)).toBe('1 dish in 1 category')
    expect(readyMessage(1)).toBe('1 dish is ready to add. Imported dishes go on the menu as available, without photos.')
    expect(readyMessage(4)).toBe('4 dishes are ready to add. Imported dishes go on the menu as available, without photos.')
    expect(addedMessage(1)).toBe('Added 1 dish to your menu.')
    expect(addedMessage(4)).toBe('Added 4 dishes to your menu.')
  })
})

describe('import statuses', () => {
  it('polls only while the reader is working', () => {
    expect(IMPORT_STATUSES.filter(isWorking)).toEqual(['pending', 'processing'])
  })

  it.each([
    ['pending', 'Reading', 'bg-blue-50 text-blue-700'],
    ['processing', 'Reading', 'bg-blue-50 text-blue-700'],
    ['ready', 'Ready to check', 'bg-amber-50 text-amber-800'],
    ['failed', 'Failed', 'bg-red-50 text-red-700'],
    ['applied', 'Added to menu', 'bg-brand-tint text-brand-strong'],
    ['discarded', 'Discarded', 'bg-mist text-neutral-600'],
  ] as [ImportStatus, string, string][])('shows %s as a coloured chip with a word', (status, label, tone) => {
    expect(statusChip(status)).toEqual({ label, tone })
  })

  it('reads get_menu_import_quota()', () => {
    expect(importQuotaSchema.parse({ enabled: true, limit: 5, used: 2, activeId: null })).toEqual({
      enabled: true,
      limit: 5,
      used: 2,
      activeId: null,
    })
    expect(() => importQuotaSchema.parse({ enabled: true, limit: 5, used: 2.5, activeId: null })).toThrow()
  })
})

describe('ownImportPaths', () => {
  it("accepts the names imagePath() writes into this restaurant's imports/ folder", () => {
    const paths = [
      `${RID}/imports/0d3f8a52-6b1e-4c1a-9f3e-2b8c5d7e9a10.png`,
      `${RID}/imports/1e4a9b63-7c2f-4d2b-8a4f-3c9d6e8f0b21.webp`,
    ]
    expect(ownImportPaths(RID, paths)).toEqual(paths)
    expect(ownImportPaths(RID, [])).toEqual([])
  })

  it('refuses anything else', () => {
    const good = `${RID}/imports/0d3f8a52-6b1e-4c1a-9f3e-2b8c5d7e9a10.png`
    expect(ownImportPaths(RID, [good, `0c0c0c0c-0000-4000-8000-000000000002/imports/0d3f8a52-6b1e-4c1a-9f3e-2b8c5d7e9a10.png`])).toBeNull()
    expect(ownImportPaths(RID, [`${RID}/items/0d3f8a52-6b1e-4c1a-9f3e-2b8c5d7e9a10.png`])).toBeNull()
    expect(ownImportPaths(RID, [`${RID}/imports/0D3F8A52-6B1E-4C1A-9F3E-2B8C5D7E9A10.png`])).toBeNull()
    expect(ownImportPaths(RID, [`${RID}/imports/0d3f8a52-6b1e-4c1a-9f3e-2b8c5d7e9a10.gif`])).toBeNull()
    expect(ownImportPaths(RID, [`${RID}/imports/../logo/x.png`])).toBeNull()
    expect(ownImportPaths(RID, 'not a list')).toBeNull()
    expect(ownImportPaths(RID, [42])).toBeNull()
  })
})
```

`tests/unit/menu-import-draft.test.ts`:

```ts
import { describe, it, expect } from 'vitest'
import { FAKE_MENU } from '@/lib/ai/fake-menu'
import { extractedMenuSchema, type ExtractedDish, type ExtractedMenu, type ExtractedPrice } from '@/lib/ai/menu-schema'
import { countDishes, countFlags, readPrice, reviewDraftSchema, toReviewDraft } from '@/lib/menu-import/draft'

const price = (taka: number | null, confidence: ExtractedPrice['confidence'], text = ''): ExtractedPrice => ({
  text,
  taka,
  confidence,
})

function dish(nameEn: string, nameBn: string): ExtractedDish {
  return {
    name_en: nameEn,
    name_en_source: 'printed',
    name_bn: nameBn,
    name_bn_source: 'printed',
    description_en: '',
    description_en_source: 'printed',
    description_bn: '',
    description_bn_source: 'printed',
    price: price(50, 'clear', '50'),
    option_groups: [],
  }
}

describe('readPrice', () => {
  it.each([
    ['a clear price', price(350, 'clear'), { value: '350', flag: null }],
    ['taka and poisha', price(250.5, 'clear'), { value: '250.50', flag: null }],
    ['an unsure reading, kept but flagged', price(80, 'unsure'), { value: '80', flag: 'unsure' }],
    ['an unreadable price, never guessed', price(null, 'unreadable'), { value: '', flag: 'unreadable' }],
    ['a number the reader could not vouch for', price(120, 'unreadable'), { value: '', flag: 'unreadable' }],
    ['a missing number', price(null, 'clear'), { value: '', flag: 'unreadable' }],
    ['a negative price', price(-5, 'clear'), { value: '', flag: 'unreadable' }],
    ['more than ৳ 100,000', price(150000, 'clear'), { value: '', flag: 'unreadable' }],
    ['three decimals', price(12.345, 'clear'), { value: '', flag: 'unreadable' }],
  ])('%s', (_case, input, expected) => {
    expect(readPrice(input)).toEqual(expected)
  })
})

describe('toReviewDraft', () => {
  const draft = toReviewDraft(FAKE_MENU)

  it('the canned answer fits the schema Claude answers in', () => {
    expect(extractedMenuSchema.parse(FAKE_MENU)).toEqual(FAKE_MENU)
  })

  it('keeps categories, dishes and options in order, with keys for the review screen', () => {
    expect(draft.categories.map((c) => [c.key, c.nameEn, c.dishes.map((d) => d.key)])).toEqual([
      ['c0', 'Biryani', ['c0-d0', 'c0-d1']],
      ['c1', 'Drinks', ['c1-d0', 'c1-d1']],
    ])
    expect(draft.categories[0].dishes[0].groups[0].options.map((o) => o.key)).toEqual(['c0-d0-g0-o0', 'c0-d0-g0-o1'])
    expect(draft.notes).toEqual(['The bottom of the photo is folded: check the Morog Polao price.'])
  })

  it('turns a dish into form text: prices in taka, choice counts as text, translations marked', () => {
    expect(draft.categories[0].dishes[0]).toEqual({
      key: 'c0-d0',
      nameEn: 'Kacchi Biryani',
      nameBn: 'কাচ্চি বিরিয়ানি',
      descriptionEn: 'Mutton and fragrant rice, slow-cooked together',
      descriptionBn: '',
      price: '350',
      printed: 'Half 350 / Full 650',
      flag: null,
      auto: ['nameBn'],
      groups: [
        {
          key: 'c0-d0-g0',
          nameEn: 'Size',
          nameBn: 'সাইজ',
          minSelect: '1',
          maxSelect: '1',
          auto: ['nameEn', 'nameBn'],
          options: [
            { key: 'c0-d0-g0-o0', nameEn: 'Half', nameBn: 'হাফ', priceDelta: '0', printed: '350', flag: null, auto: ['nameBn'] },
            { key: 'c0-d0-g0-o1', nameEn: 'Full', nameBn: 'ফুল', priceDelta: '300', printed: '650', flag: null, auto: ['nameBn'] },
          ],
        },
      ],
    })
  })

  it('flags the prices that need a person and leaves unreadable ones empty', () => {
    const [polao] = draft.categories[0].dishes.slice(1)
    const [borhani, lemon] = draft.categories[1].dishes
    expect([polao.price, polao.flag, polao.printed]).toEqual(['', 'unreadable', '২?০'])
    expect([borhani.price, borhani.flag]).toEqual(['60', null])
    expect([lemon.price, lemon.flag]).toEqual(['80', 'unsure'])
  })

  it('starts every category as a new one and marks a translated category name', () => {
    expect(draft.categories.map((c) => [c.target, c.auto])).toEqual([
      ['new', []],
      ['new', ['nameEn']],
    ])
  })

  it('drops nameless dishes and empty categories, and tidies whitespace from the photo', () => {
    const messy: ExtractedMenu = {
      is_menu: true,
      notes: ['  ', 'Photo 2\nis blurry '],
      categories: [
        {
          name_en: 'Rice  \n Dishes',
          name_en_source: 'printed',
          name_bn: '',
          name_bn_source: 'printed',
          dishes: [dish('', ''), dish('Plain   Rice', 'সাদা ভাত')],
        },
        { name_en: 'Empty', name_en_source: 'printed', name_bn: '', name_bn_source: 'printed', dishes: [dish(' ', '')] },
      ],
    }
    const tidy = toReviewDraft(messy)
    expect(tidy.categories.map((c) => [c.key, c.nameEn, c.dishes.map((d) => [d.key, d.nameEn])])).toEqual([
      ['c0', 'Rice Dishes', [['c0-d1', 'Plain Rice']]],
    ])
    expect(tidy.notes).toEqual(['Photo 2 is blurry'])
  })

  it('fits the review document schema', () => {
    expect(reviewDraftSchema.parse(draft)).toEqual(draft)
  })

  it('counts dishes and flagged prices', () => {
    expect(countDishes(draft)).toBe(4)
    expect(countFlags(draft)).toBe(2)
  })

  it('refuses an oversized document', () => {
    const tooMany = { ...draft, categories: Array.from({ length: 51 }, () => draft.categories[0]) }
    expect(reviewDraftSchema.safeParse(tooMany).success).toBe(false)
  })
})
```

- [ ] **Step 2: Run them to make sure they fail**

Run: `npx vitest run tests/unit/limits.test.ts tests/unit/menu-import-status.test.ts tests/unit/menu-import-draft.test.ts`
Expected: FAIL — `Failed to resolve import "@/lib/menu-import/status"` and `"@/lib/ai/fake-menu"`; the new `limits` cases fail (`aiImportLimitMessage is not a function`).

- [ ] **Step 3: Implement the limit sentences**

In `src/lib/limits.ts` (Plan 6), add after the `ORDERING_LOCKED_MESSAGE` constant:

```ts
export const AI_IMPORT_DISABLED_MESSAGE =
  'AI menu import is turned off for this restaurant. Contact Servdeck support to turn it on.'

/** This month's AI menu imports are used up (`limit` from the plan; 0 = the plan has none). */
export function aiImportLimitMessage(limit: number): string {
  if (limit === 0) return "Your plan doesn't include AI menu imports. Contact Servdeck support to add them."
  if (Number.isInteger(limit) && limit > 0) {
    return `Your plan allows ${limit} AI menu ${limit === 1 ? 'import' : 'imports'} a month, and this month's are used up. Add dishes by hand, or contact Servdeck support for more.`
  }
  return "This month's AI menu imports are used up. Add dishes by hand, or contact Servdeck support for more."
}
```

and in `limitMessage`, right after the `ordering_locked` line:

```ts
  if (error.message === 'ai_import_disabled') return AI_IMPORT_DISABLED_MESSAGE
  if (error.message === 'limit_ai_imports') return aiImportLimitMessage(error.details ? Number(error.details) : Number.NaN)
```

Also add `20261201000200_menu_imports.sql` to the file's first comment line, which lists where these refusals come from.

- [ ] **Step 4: Write the reader's answer schema and the canned answer**

`src/lib/ai/menu-schema.ts`:

```ts
import { z } from 'zod'

// What Claude returns for a set of menu photos (structured output, see menu-extract.ts). No length or range rules
// here: the API's schema subset does not enforce them, and a long name or an odd choice count should reach the
// review screen to be fixed, not fail the whole import. Every field is required (nullable where it may be empty).

const source = z
  .enum(['printed', 'translated', 'transliterated'])
  .describe('printed = copied from the photo; translated or transliterated = you wrote it because the menu does not print it in this language')

const price = z.object({
  text: z.string().describe('The price exactly as printed, e.g. "৳ 250", "Tk. 1,200", "২৫০/-". Empty string when none is printed.'),
  taka: z.number().nullable().describe('Your reading of the price in taka as a number, e.g. 250 or 1200. null when you cannot read it.'),
  confidence: z
    .enum(['clear', 'unsure', 'unreadable'])
    .describe('clear = every digit is legible; unsure = you had to guess at least one digit; unreadable = no price can be read or none is printed'),
})

const names = {
  name_en: z.string(),
  name_en_source: source,
  name_bn: z.string(),
  name_bn_source: source,
}

export const extractedOptionSchema = z.object({
  ...names,
  extra_price: price.describe('The extra cost over the dish price; taka 0 when it costs nothing extra'),
})

export const extractedGroupSchema = z.object({
  ...names,
  min_choices: z.number().describe('0 when the customer may skip this group, 1 when they must pick'),
  max_choices: z.number().describe('How many options the customer may pick, usually 1'),
  options: z.array(extractedOptionSchema),
})

export const extractedDishSchema = z.object({
  ...names,
  description_en: z.string(),
  description_en_source: source,
  description_bn: z.string(),
  description_bn_source: source,
  price,
  option_groups: z.array(extractedGroupSchema),
})

export const extractedCategorySchema = z.object({ ...names, dishes: z.array(extractedDishSchema) })

export const extractedMenuSchema = z.object({
  is_menu: z.boolean().describe('false when the photos do not show a restaurant menu'),
  categories: z.array(extractedCategorySchema),
  notes: z.array(z.string()).describe('Short notes for the manager, in English, about anything you could not read'),
})

export type TextSource = z.infer<typeof source>
export type ExtractedPrice = z.infer<typeof price>
export type ExtractedOption = z.infer<typeof extractedOptionSchema>
export type ExtractedGroup = z.infer<typeof extractedGroupSchema>
export type ExtractedDish = z.infer<typeof extractedDishSchema>
export type ExtractedCategory = z.infer<typeof extractedCategorySchema>
export type ExtractedMenu = z.infer<typeof extractedMenuSchema>
```

`src/lib/ai/fake-menu.ts`:

```ts
import type { ExtractedMenu } from './menu-schema'

// The canned answer of the fake menu reader (SERVDECK_FAKE_AI=1, never in production) and of the unit tests:
// one clear price with sizes, one unreadable price, one unsure price, printed and generated text in both languages.

export const FAKE_MENU: ExtractedMenu = {
  is_menu: true,
  categories: [
    {
      name_en: 'Biryani',
      name_en_source: 'printed',
      name_bn: 'বিরিয়ানি',
      name_bn_source: 'printed',
      dishes: [
        {
          name_en: 'Kacchi Biryani',
          name_en_source: 'printed',
          name_bn: 'কাচ্চি বিরিয়ানি',
          name_bn_source: 'transliterated',
          description_en: 'Mutton and fragrant rice, slow-cooked together',
          description_en_source: 'printed',
          description_bn: '',
          description_bn_source: 'printed',
          price: { text: 'Half 350 / Full 650', taka: 350, confidence: 'clear' },
          option_groups: [
            {
              name_en: 'Size',
              name_en_source: 'translated',
              name_bn: 'সাইজ',
              name_bn_source: 'transliterated',
              min_choices: 1,
              max_choices: 1,
              options: [
                {
                  name_en: 'Half',
                  name_en_source: 'printed',
                  name_bn: 'হাফ',
                  name_bn_source: 'transliterated',
                  extra_price: { text: '350', taka: 0, confidence: 'clear' },
                },
                {
                  name_en: 'Full',
                  name_en_source: 'printed',
                  name_bn: 'ফুল',
                  name_bn_source: 'transliterated',
                  extra_price: { text: '650', taka: 300, confidence: 'clear' },
                },
              ],
            },
          ],
        },
        {
          name_en: 'Morog Polao',
          name_en_source: 'transliterated',
          name_bn: 'মোরগ পোলাও',
          name_bn_source: 'printed',
          description_en: '',
          description_en_source: 'printed',
          description_bn: '',
          description_bn_source: 'printed',
          price: { text: '২?০', taka: null, confidence: 'unreadable' },
          option_groups: [],
        },
      ],
    },
    {
      name_en: 'Drinks',
      name_en_source: 'translated',
      name_bn: 'পানীয়',
      name_bn_source: 'printed',
      dishes: [
        {
          name_en: 'Borhani',
          name_en_source: 'transliterated',
          name_bn: 'বোরহানি',
          name_bn_source: 'printed',
          description_en: '',
          description_en_source: 'printed',
          description_bn: '',
          description_bn_source: 'printed',
          price: { text: '৬০/-', taka: 60, confidence: 'clear' },
          option_groups: [],
        },
        {
          name_en: 'Lemon Mint',
          name_en_source: 'printed',
          name_bn: 'লেমন মিন্ট',
          name_bn_source: 'transliterated',
          description_en: '',
          description_en_source: 'printed',
          description_bn: '',
          description_bn_source: 'printed',
          price: { text: '8O', taka: 80, confidence: 'unsure' },
          option_groups: [],
        },
      ],
    },
  ],
  notes: ['The bottom of the photo is folded: check the Morog Polao price.'],
}
```

- [ ] **Step 5: Write the statuses and messages**

`src/lib/menu-import/status.ts`:

```ts
import { z } from 'zod'
import { limitMessage } from '@/lib/limits'
import { staffOrderError } from '@/lib/orders/errors'

// Menu import statuses and failure codes as public.menu_imports stores them
// (supabase/migrations/20261201000200_menu_imports.sql), and every sentence a manager reads about an import.

export const IMPORT_STATUSES = ['pending', 'processing', 'ready', 'failed', 'applied', 'discarded'] as const
export type ImportStatus = (typeof IMPORT_STATUSES)[number]

export const IMPORT_ERROR_CODES = [
  'not_set_up',
  'unavailable',
  'photos_missing',
  'not_a_menu',
  'no_dishes',
  'refused',
  'too_long',
  'busy',
  'failed',
  'timed_out',
] as const
export type ImportErrorCode = (typeof IMPORT_ERROR_CODES)[number]

export const MAX_IMPORT_PHOTOS = 5
/** The progress page checks the import this often (customer-style polling, no Realtime). */
export const POLL_MS = 3_000
/** Same 10 minutes as create_menu_import's "stuck" rule. */
export const STALE_MS = 10 * 60_000

export const AI_NOT_SET_UP = "AI import isn't set up yet. Add dishes by hand for now."
export const NO_PHOTOS = 'Choose 1 to 5 photos of your printed menu'
export const TOO_MANY_PHOTOS = 'Choose at most 5 photos'
export const IMPORT_NOT_FOUND = 'Import not found. It may have been discarded.'
export const DRAFT_UNREADABLE = 'The review could not be read. Reload the page and try again.'

/** uploadImportPhoto's answer: where the photo went, or why it did not. */
export type PhotoUpload = { path: string } | { error: string }
/** pollMenuImport's answer; stale = still pending/processing after 10 minutes. */
export type ImportPoll = { status: ImportStatus; stale: boolean }

export function isWorking(status: ImportStatus): boolean {
  return status === 'pending' || status === 'processing'
}

const CHIPS: Record<ImportStatus, { label: string; tone: string }> = {
  pending: { label: 'Reading', tone: 'bg-blue-50 text-blue-700' },
  processing: { label: 'Reading', tone: 'bg-blue-50 text-blue-700' },
  ready: { label: 'Ready to check', tone: 'bg-amber-50 text-amber-800' },
  failed: { label: 'Failed', tone: 'bg-red-50 text-red-700' },
  applied: { label: 'Added to menu', tone: 'bg-brand-tint text-brand-strong' },
  discarded: { label: 'Discarded', tone: 'bg-mist text-neutral-600' },
}

/** A status as a chip: colour and a word, never colour alone. */
export function statusChip(status: ImportStatus): { label: string; tone: string } {
  return CHIPS[status]
}

const ERROR_MESSAGES: Record<ImportErrorCode, string> = {
  not_set_up: AI_NOT_SET_UP,
  unavailable: "AI import isn't available right now. Add dishes by hand, or contact Servdeck support.",
  photos_missing: "We couldn't open your photos. Upload them again.",
  not_a_menu: "These photos don't look like a menu. Try a clearer photo of the printed menu.",
  no_dishes: "We couldn't find any dishes in these photos. Try a clearer photo, taken straight on in good light.",
  refused: "We couldn't read this menu. Try a clearer photo of the printed menu, or add dishes by hand.",
  too_long: 'This menu is too long to read in one go. Import fewer photos at a time.',
  busy: 'The menu reader is busy right now. Try again in a few minutes. This try does not count toward your monthly imports.',
  failed: 'Something went wrong while reading your menu. Try again with a clearer photo.',
  timed_out: 'Reading your menu took too long. Try again, perhaps with fewer photos.',
}

/** A failed import's stored code → what the manager reads (never the API's own text). */
export function importErrorMessage(code: string | null): string {
  return code !== null && Object.hasOwn(ERROR_MESSAGES, code)
    ? ERROR_MESSAGES[code as ImportErrorCode]
    : ERROR_MESSAGES.failed
}

const RPC_ERRORS: Record<string, string> = {
  import_in_progress: 'A menu import is already running. Wait for it to finish.',
  import_not_found: IMPORT_NOT_FOUND,
  import_already_applied: 'These dishes were already added to your menu.',
  import_wrong_status: 'This import can no longer be changed.',
  invalid_import: 'Some lines are not valid. Check them and try again.',
}

/** A menu-import RPC's refusal → one sentence (plan limits and role checks included). Null: log it with fail(). */
export function importRpcError(error: { code?: string; message: string; details?: string | null }): string | null {
  return (
    limitMessage(error) ??
    (Object.hasOwn(RPC_ERRORS, error.message) ? RPC_ERRORS[error.message] : null) ??
    staffOrderError(error)
  )
}

const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`

export function flagsMessage(count: number): string {
  return count === 1 ? '1 price needs checking' : `${count} prices need checking`
}

export function fixLinesMessage(count: number): string {
  return `Fix ${plural(count, 'line', 'lines')} before adding the dishes to your menu.`
}

export function dishCountText(dishes: number, categories: number): string {
  return `${plural(dishes, 'dish', 'dishes')} in ${plural(categories, 'category', 'categories')}`
}

export function readyMessage(dishes: number): string {
  return `${dishes === 1 ? '1 dish is' : `${dishes} dishes are`} ready to add. Imported dishes go on the menu as available, without photos.`
}

export function addedMessage(dishes: number): string {
  return `Added ${plural(dishes, 'dish', 'dishes')} to your menu.`
}

const count = z.number().int().min(0)

/** get_menu_import_quota() */
export const importQuotaSchema = z.object({
  enabled: z.boolean(),
  limit: count,
  used: count,
  activeId: z.string().nullable(),
})
export type ImportQuota = z.infer<typeof importQuotaSchema>

/** apply_menu_import() */
export const appliedSchema = z.object({ categories: count, dishes: count, imagePaths: z.array(z.string()) })

const UUID = '[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}'

/**
 * Photo paths sent by the browser (untrusted) → the same list if every one is a name imagePath() writes in this
 * restaurant's imports/ folder, else null.
 */
export function ownImportPaths(restaurantId: string, paths: unknown): string[] | null {
  if (!Array.isArray(paths)) return null
  const pattern = new RegExp(`^${restaurantId}/imports/${UUID}\\.(jpg|png|webp)$`)
  return paths.every((path) => typeof path === 'string' && pattern.test(path)) ? (paths as string[]) : null
}
```

- [ ] **Step 6: Write the review draft and the conversion**

`src/lib/menu-import/draft.ts`:

```ts
import { z } from 'zod'
import type { ExtractedDish, ExtractedGroup, ExtractedMenu, ExtractedOption, ExtractedPrice, TextSource } from '@/lib/ai/menu-schema'
import { parseTaka, takaAmount } from '@/lib/money'

// The review document: what the reader found, in the shape the review screen edits. Prices and choice counts stay
// text (as a manager types them) until the apply step parses them with the menu forms' rules (apply.ts).
// Stored as menu_imports.result and sent back by the review screen, so its shape is checked both times.

export const TEXT_FIELDS = ['nameEn', 'nameBn', 'descriptionEn', 'descriptionBn'] as const
export type TextField = (typeof TEXT_FIELDS)[number]
/** A category's target when it becomes a new category (otherwise: an existing category's id). */
export const NEW_CATEGORY = 'new'
/** Shape caps for a stored or posted draft. The menu rules themselves live in apply.ts. */
export const DRAFT_LIMITS = { categories: 50, dishes: 200, groups: 10, options: 30, notes: 20, text: 1000 } as const

const text = z.string().max(DRAFT_LIMITS.text)
const auto = z.array(z.enum(TEXT_FIELDS)).max(TEXT_FIELDS.length)
const flag = z.enum(['unreadable', 'unsure']).nullable()

export const draftOptionSchema = z.object({
  key: text,
  nameEn: text,
  nameBn: text,
  priceDelta: text,
  printed: text,
  flag,
  auto,
})
export const draftGroupSchema = z.object({
  key: text,
  nameEn: text,
  nameBn: text,
  minSelect: text,
  maxSelect: text,
  auto,
  options: z.array(draftOptionSchema).max(DRAFT_LIMITS.options),
})
export const draftDishSchema = z.object({
  key: text,
  nameEn: text,
  nameBn: text,
  descriptionEn: text,
  descriptionBn: text,
  price: text,
  printed: text,
  flag,
  auto,
  groups: z.array(draftGroupSchema).max(DRAFT_LIMITS.groups),
})
export const draftCategorySchema = z.object({
  key: text,
  nameEn: text,
  nameBn: text,
  auto,
  target: text,
  dishes: z.array(draftDishSchema).max(DRAFT_LIMITS.dishes),
})
export const reviewDraftSchema = z.object({
  version: z.literal(1),
  categories: z.array(draftCategorySchema).max(DRAFT_LIMITS.categories),
  notes: z.array(text).max(DRAFT_LIMITS.notes),
})

export type PriceFlag = 'unreadable' | 'unsure'
export type DraftOption = z.infer<typeof draftOptionSchema>
export type DraftGroup = z.infer<typeof draftGroupSchema>
export type DraftDish = z.infer<typeof draftDishSchema>
export type DraftCategory = z.infer<typeof draftCategorySchema>
export type ReviewDraft = z.infer<typeof reviewDraftSchema>

/** Line breaks and runs of spaces from the photo become one space; capped so the draft always fits its schema. */
function clean(value: string): string {
  return value.replace(/\s+/g, ' ').trim().slice(0, DRAFT_LIMITS.text)
}

/** The fields the reader wrote itself (translated or transliterated), in TEXT_FIELDS order. */
function autoFields(fields: [TextField, string, TextSource][]): TextField[] {
  return fields.filter(([, value, source]) => source !== 'printed' && clean(value) !== '').map(([field]) => field)
}

/** The reader's price → taka text for the form, flagged unless every digit was clear. Unreadable is never guessed. */
export function readPrice(price: ExtractedPrice): { value: string; flag: PriceFlag | null } {
  if (price.confidence === 'unreadable' || price.taka === null || !Number.isFinite(price.taka) || price.taka < 0) {
    return { value: '', flag: 'unreadable' }
  }
  const poisha = parseTaka(String(price.taka))
  if (poisha === null) return { value: '', flag: 'unreadable' }
  return { value: takaAmount(poisha), flag: price.confidence === 'unsure' ? 'unsure' : null }
}

function choices(value: number): string {
  return String(Number.isFinite(value) ? Math.round(value) : 0)
}

function toOption(option: ExtractedOption, key: string): DraftOption {
  const price = readPrice(option.extra_price)
  return {
    key,
    nameEn: clean(option.name_en),
    nameBn: clean(option.name_bn),
    priceDelta: price.value,
    printed: clean(option.extra_price.text),
    flag: price.flag,
    auto: autoFields([
      ['nameEn', option.name_en, option.name_en_source],
      ['nameBn', option.name_bn, option.name_bn_source],
    ]),
  }
}

function toGroup(group: ExtractedGroup, key: string): DraftGroup {
  return {
    key,
    nameEn: clean(group.name_en),
    nameBn: clean(group.name_bn),
    minSelect: choices(group.min_choices),
    maxSelect: choices(group.max_choices),
    auto: autoFields([
      ['nameEn', group.name_en, group.name_en_source],
      ['nameBn', group.name_bn, group.name_bn_source],
    ]),
    options: group.options.slice(0, DRAFT_LIMITS.options).map((option, i) => toOption(option, `${key}-o${i}`)),
  }
}

function toDish(dish: ExtractedDish, key: string): DraftDish {
  const price = readPrice(dish.price)
  return {
    key,
    nameEn: clean(dish.name_en),
    nameBn: clean(dish.name_bn),
    descriptionEn: clean(dish.description_en),
    descriptionBn: clean(dish.description_bn),
    price: price.value,
    printed: clean(dish.price.text),
    flag: price.flag,
    auto: autoFields([
      ['nameEn', dish.name_en, dish.name_en_source],
      ['nameBn', dish.name_bn, dish.name_bn_source],
      ['descriptionEn', dish.description_en, dish.description_en_source],
      ['descriptionBn', dish.description_bn, dish.description_bn_source],
    ]),
    groups: dish.option_groups
      .slice(0, DRAFT_LIMITS.groups)
      .map((group, i) => toGroup(group, `${key}-g${i}`))
      .filter((group) => group.options.length > 0),
  }
}

/** The reader's answer → the review document. Nameless dishes and categories left without dishes are dropped. */
export function toReviewDraft(menu: ExtractedMenu): ReviewDraft {
  const categories: DraftCategory[] = []
  menu.categories.slice(0, DRAFT_LIMITS.categories).forEach((category, ci) => {
    const key = `c${ci}`
    const dishes = category.dishes
      .slice(0, DRAFT_LIMITS.dishes)
      .map((dish, di) => toDish(dish, `${key}-d${di}`))
      .filter((dish) => dish.nameEn !== '' || dish.nameBn !== '')
    if (dishes.length === 0) return
    categories.push({
      key,
      nameEn: clean(category.name_en),
      nameBn: clean(category.name_bn),
      auto: autoFields([
        ['nameEn', category.name_en, category.name_en_source],
        ['nameBn', category.name_bn, category.name_bn_source],
      ]),
      target: NEW_CATEGORY,
      dishes,
    })
  })
  const notes = menu.notes.map(clean).filter((note) => note !== '').slice(0, DRAFT_LIMITS.notes)
  return { version: 1, categories, notes }
}

export function countDishes(draft: ReviewDraft): number {
  return draft.categories.reduce((sum, category) => sum + category.dishes.length, 0)
}

/** Dish and option prices still flagged (unreadable or unsure). */
export function countFlags(draft: ReviewDraft): number {
  let flags = 0
  for (const category of draft.categories) {
    for (const dish of category.dishes) {
      if (dish.flag) flags += 1
      for (const group of dish.groups) flags += group.options.filter((option) => option.flag).length
    }
  }
  return flags
}
```

- [ ] **Step 7: Run the tests to make sure they pass**

Run: `npx vitest run tests/unit/limits.test.ts tests/unit/menu-import-status.test.ts tests/unit/menu-import-draft.test.ts && npx tsc --noEmit && npm run lint`
Expected: PASS — `limits` +5 tests, `menu-import-status` 13 tests, `menu-import-draft` 18 tests; no type or lint errors.

- [ ] **Step 8: Commit**

```bash
git add src/lib/limits.ts src/lib/ai/menu-schema.ts src/lib/ai/fake-menu.ts src/lib/menu-import/status.ts src/lib/menu-import/draft.ts tests/unit/limits.test.ts tests/unit/menu-import-status.test.ts tests/unit/menu-import-draft.test.ts
git commit -m "feat: the menu reader's answer schema, the review draft with flagged prices, and the import messages" -m "Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
```

---

### Task 4: Review edits and the apply payload (the menu forms' rules)

Every change the review screen makes is a pure function of the draft, and the same draft becomes `apply_menu_import`'s payload only when every line passes the manual menu forms' zod schemas and no price is still flagged.

**Files:**
- Create: `src/lib/menu-import/edit.ts`, `src/lib/menu-import/apply.ts`
- Test: `tests/unit/menu-import-edit.test.ts`, `tests/unit/menu-import-apply.test.ts`

**Interfaces:**
- Consumes: `ReviewDraft`, `DraftCategory`, `DraftDish`, `DraftGroup`, `DraftOption`, `TextField`, `PriceFlag`, `NEW_CATEGORY` (Task 3); `categorySchema`, `dishSchema`, `optionGroupSchema`, `optionSchema` (`src/lib/menu/schemas.ts`).
- Produces:
  - `src/lib/menu-import/edit.ts`: `editCategory(draft, key, patch: { nameEn?, nameBn?, target? })`, `removeCategory(draft, key)`, `editDish(draft, key, patch: { nameEn?, nameBn?, descriptionEn?, descriptionBn?, price? })`, `confirmDishPrice(draft, key)`, `removeDish(draft, key)`, `editGroup(draft, key, patch: { nameEn?, nameBn?, minSelect?, maxSelect? })`, `removeGroup(draft, key)`, `editOption(draft, key, patch: { nameEn?, nameBn?, priceDelta? })`, `confirmOptionPrice(draft, key)`, `removeOption(draft, key)`, `withDefaultTargets(draft, existing: { id, nameEn }[])` — each returns a new `ReviewDraft`. Editing a text field removes it from `auto`; editing a price clears its `flag`; removing the last dish of a category removes the category, the last option of a group removes the group.
  - `src/lib/menu-import/apply.ts`: types `ApplyOption`, `ApplyGroup`, `ApplyDish`, `ApplyCategory`, `ApplyPayload`, `DraftIssue = { key, message }`, `ApplyResult = { ok: true; payload; dishes } | { ok: false; issues }`; `NOTHING_TO_ADD`; `toApplyPayload(draft, categoryIds: readonly string[]): ApplyResult`. Issue keys are the line's key (`'draft'` for the whole document). Messages: `Enter the price of <name>`, `Check the price of <name>`, `Pick where to add <category>`, `<group> needs at least <n> options, or a lower minimum`, and the forms' own messages (`English name is required`, `English name is too long`, `Enter a price like 250 or 250.50`, `Enter an extra price like 0, 20 or 20.50`, …).

- [ ] **Step 1: Write the failing tests**

`tests/unit/menu-import-edit.test.ts`:

```ts
import { describe, it, expect } from 'vitest'
import { FAKE_MENU } from '@/lib/ai/fake-menu'
import { toReviewDraft, type ReviewDraft } from '@/lib/menu-import/draft'
import {
  confirmDishPrice,
  confirmOptionPrice,
  editCategory,
  editDish,
  editGroup,
  editOption,
  removeCategory,
  removeDish,
  removeGroup,
  removeOption,
  withDefaultTargets,
} from '@/lib/menu-import/edit'

const draft = toReviewDraft(FAKE_MENU)
const dish = (d: ReviewDraft, key: string) => d.categories.flatMap((c) => c.dishes).find((x) => x.key === key)!
const kacchiGroup = (d: ReviewDraft) => dish(d, 'c0-d0').groups[0]

describe('review edits', () => {
  it('editing a text field clears only its auto-translated mark', () => {
    const next = editDish(draft, 'c0-d0', { nameBn: 'কাচ্চি' })
    expect(dish(next, 'c0-d0')).toMatchObject({ nameBn: 'কাচ্চি', auto: [] })
    expect(dish(next, 'c1-d0').auto).toEqual(['nameEn'])
  })

  it('typing a price clears its flag; "Price is right" clears it and keeps the price', () => {
    expect(dish(editDish(draft, 'c0-d1', { price: '220' }), 'c0-d1')).toMatchObject({ price: '220', flag: null })
    expect(dish(confirmDishPrice(draft, 'c1-d1'), 'c1-d1')).toMatchObject({ price: '80', flag: null })
  })

  it('removing the last dish of a category removes the category', () => {
    const next = removeDish(removeDish(draft, 'c1-d0'), 'c1-d1')
    expect(next.categories.map((c) => c.key)).toEqual(['c0'])
  })

  it('removes a whole category', () => {
    expect(removeCategory(draft, 'c0').categories.map((c) => c.key)).toEqual(['c1'])
  })

  it('an extra price edit clears its flag; removing the last option removes the group', () => {
    const next = editOption(draft, 'c0-d0-g0-o1', { priceDelta: '320' })
    expect(kacchiGroup(next).options[1]).toMatchObject({ priceDelta: '320', flag: null, auto: ['nameBn'] })
    const bare = removeOption(removeOption(draft, 'c0-d0-g0-o0'), 'c0-d0-g0-o1')
    expect(dish(bare, 'c0-d0').groups).toEqual([])
  })

  it('"Price is right" works for an extra price too', () => {
    const flagged = structuredClone(draft)
    flagged.categories[0].dishes[0].groups[0].options[1].flag = 'unsure'
    expect(kacchiGroup(confirmOptionPrice(flagged, 'c0-d0-g0-o1')).options[1]).toMatchObject({ priceDelta: '300', flag: null })
  })

  it('edits choice limits and group names, and removes a group', () => {
    const next = editGroup(draft, 'c0-d0-g0', { minSelect: '0', nameBn: 'মাপ' })
    expect(kacchiGroup(next)).toMatchObject({ minSelect: '0', maxSelect: '1', nameBn: 'মাপ', auto: ['nameEn'] })
    expect(dish(removeGroup(draft, 'c0-d0-g0'), 'c0-d0').groups).toEqual([])
  })

  it('sets where a category goes and clears its own mark when renamed', () => {
    expect(editCategory(draft, 'c1', { target: '11111111-1111-4111-8111-111111111111' }).categories[1].target).toBe(
      '11111111-1111-4111-8111-111111111111',
    )
    expect(editCategory(draft, 'c1', { nameEn: 'Cold drinks' }).categories[1]).toMatchObject({ nameEn: 'Cold drinks', auto: [] })
  })

  it('never changes the draft it was given', () => {
    const before = structuredClone(draft)
    editDish(draft, 'c0-d1', { price: '220' })
    removeCategory(draft, 'c0')
    expect(draft).toEqual(before)
  })
})

describe('withDefaultTargets', () => {
  it('merges a category into an existing one with the same English name, ignoring case and spaces', () => {
    const next = withDefaultTargets(draft, [
      { id: '11111111-1111-4111-8111-111111111111', nameEn: '  drinks ' },
      { id: '22222222-2222-4222-8222-222222222222', nameEn: 'Desserts' },
    ])
    expect(next.categories.map((c) => c.target)).toEqual(['new', '11111111-1111-4111-8111-111111111111'])
  })

  it('leaves a category the manager already pointed somewhere', () => {
    const chosen = editCategory(draft, 'c1', { target: '22222222-2222-4222-8222-222222222222' })
    const next = withDefaultTargets(chosen, [{ id: '11111111-1111-4111-8111-111111111111', nameEn: 'Drinks' }])
    expect(next.categories[1].target).toBe('22222222-2222-4222-8222-222222222222')
  })
})
```

`tests/unit/menu-import-apply.test.ts`:

```ts
import { describe, it, expect } from 'vitest'
import { FAKE_MENU } from '@/lib/ai/fake-menu'
import { NOTHING_TO_ADD, toApplyPayload } from '@/lib/menu-import/apply'
import { toReviewDraft } from '@/lib/menu-import/draft'
import { confirmDishPrice, editCategory, editDish, editGroup, editOption, withDefaultTargets } from '@/lib/menu-import/edit'

const fresh = toReviewDraft(FAKE_MENU)
// What a manager does on the review screen: type the unreadable price, confirm the unsure one.
const fixed = confirmDishPrice(editDish(fresh, 'c0-d1', { price: '220' }), 'c1-d1')
const DRINKS_ID = '11111111-1111-4111-8111-111111111111'

const issuesOf = (result: ReturnType<typeof toApplyPayload>) => (result.ok ? [] : result.issues)

describe('toApplyPayload', () => {
  it('will not apply a fresh import until its flagged prices are fixed', () => {
    expect(toApplyPayload(fresh, [])).toEqual({
      ok: false,
      issues: [
        { key: 'c0-d1', message: 'Enter the price of Morog Polao' },
        { key: 'c1-d1', message: 'Check the price of Lemon Mint' },
      ],
    })
  })

  it('turns a fixed draft into the RPC payload, prices in poisha', () => {
    expect(toApplyPayload(fixed, [])).toEqual({
      ok: true,
      dishes: 4,
      payload: {
        categories: [
          {
            existingId: null,
            nameEn: 'Biryani',
            nameBn: 'বিরিয়ানি',
            dishes: [
              {
                nameEn: 'Kacchi Biryani',
                nameBn: 'কাচ্চি বিরিয়ানি',
                descriptionEn: 'Mutton and fragrant rice, slow-cooked together',
                descriptionBn: '',
                price: 35000,
                groups: [
                  {
                    nameEn: 'Size',
                    nameBn: 'সাইজ',
                    minSelect: 1,
                    maxSelect: 1,
                    options: [
                      { nameEn: 'Half', nameBn: 'হাফ', priceDelta: 0 },
                      { nameEn: 'Full', nameBn: 'ফুল', priceDelta: 30000 },
                    ],
                  },
                ],
              },
              { nameEn: 'Morog Polao', nameBn: 'মোরগ পোলাও', descriptionEn: '', descriptionBn: '', price: 22000, groups: [] },
            ],
          },
          {
            existingId: null,
            nameEn: 'Drinks',
            nameBn: 'পানীয়',
            dishes: [
              { nameEn: 'Borhani', nameBn: 'বোরহানি', descriptionEn: '', descriptionBn: '', price: 6000, groups: [] },
              { nameEn: 'Lemon Mint', nameBn: 'লেমন মিন্ট', descriptionEn: '', descriptionBn: '', price: 8000, groups: [] },
            ],
          },
        ],
      },
    })
  })

  it('sends the id of an existing category it merges into', () => {
    const merged = withDefaultTargets(fixed, [{ id: DRINKS_ID, nameEn: 'Drinks' }])
    const result = toApplyPayload(merged, [DRINKS_ID])
    expect(result.ok && result.payload.categories[1]).toMatchObject({ existingId: DRINKS_ID, nameEn: '', nameBn: '' })
  })

  it('asks again where a category goes when that category no longer exists', () => {
    const lost = editCategory(fixed, 'c1', { target: DRINKS_ID })
    expect(issuesOf(toApplyPayload(lost, []))).toEqual([{ key: 'c1', message: 'Pick where to add Drinks' }])
  })

  it("checks names and prices with the dish form's rules", () => {
    const bad = editDish(fixed, 'c1-d0', { nameEn: 'x'.repeat(81), price: 'abc' })
    expect(issuesOf(toApplyPayload(bad, []))).toEqual([
      { key: 'c1-d0', message: 'English name is too long' },
      { key: 'c1-d0', message: 'Enter a price like 250 or 250.50' },
    ])
  })

  it('needs enough options for a required group', () => {
    const bad = editGroup(fixed, 'c0-d0-g0', { minSelect: '3', maxSelect: '3' })
    expect(issuesOf(toApplyPayload(bad, []))).toEqual([
      { key: 'c0-d0-g0', message: 'Size needs at least 3 options, or a lower minimum' },
    ])
  })

  it("checks extra prices with the option form's rules", () => {
    const bad = editOption(fixed, 'c0-d0-g0-o1', { priceDelta: '-5' })
    expect(issuesOf(toApplyPayload(bad, []))).toEqual([
      { key: 'c0-d0-g0-o1', message: 'Enter an extra price like 0, 20 or 20.50' },
    ])
  })

  it('a new category needs an English name', () => {
    const bad = editCategory(fixed, 'c0', { nameEn: '   ' })
    expect(issuesOf(toApplyPayload(bad, []))).toEqual([{ key: 'c0', message: 'English name is required' }])
  })

  it('trims text like the forms do', () => {
    const spaced = editDish(fixed, 'c1-d0', { nameEn: '  Borhani  ' })
    const result = toApplyPayload(spaced, [])
    expect(result.ok && result.payload.categories[1].dishes[0].nameEn).toBe('Borhani')
  })

  it('has nothing to add when every dish was removed', () => {
    expect(toApplyPayload({ version: 1, categories: [], notes: [] }, [])).toEqual({
      ok: false,
      issues: [{ key: 'draft', message: NOTHING_TO_ADD }],
    })
  })
})
```

- [ ] **Step 2: Run them to make sure they fail**

Run: `npx vitest run tests/unit/menu-import-edit.test.ts tests/unit/menu-import-apply.test.ts`
Expected: FAIL — `Failed to resolve import "@/lib/menu-import/edit"` and `"@/lib/menu-import/apply"`.

- [ ] **Step 3: Implement the edits**

`src/lib/menu-import/edit.ts`:

```ts
import {
  NEW_CATEGORY,
  type DraftCategory,
  type DraftDish,
  type DraftGroup,
  type DraftOption,
  type ReviewDraft,
  type TextField,
} from './draft'

// Pure edits of the review document; each returns a new draft and leaves the old one untouched. Editing a text field
// clears its "auto-translated" mark, editing a price clears its flag, and removing the last dish of a category (or
// the last option of a group) removes that category (or group) too.

type CategoryPatch = Partial<Pick<DraftCategory, 'nameEn' | 'nameBn' | 'target'>>
type DishPatch = Partial<Pick<DraftDish, TextField | 'price'>>
type GroupPatch = Partial<Pick<DraftGroup, 'nameEn' | 'nameBn' | 'minSelect' | 'maxSelect'>>
type OptionPatch = Partial<Pick<DraftOption, 'nameEn' | 'nameBn' | 'priceDelta'>>

function compact<T>(items: (T | null)[]): T[] {
  return items.filter((item): item is T => item !== null)
}

/** The item's auto-translated marks, minus the fields this patch writes. */
function untouched(item: { auto: TextField[] }, patch: object): TextField[] {
  return item.auto.filter((field) => !Object.hasOwn(patch, field))
}

function mapCategories(draft: ReviewDraft, change: (category: DraftCategory) => DraftCategory | null): ReviewDraft {
  return { ...draft, categories: compact(draft.categories.map(change)).filter((c) => c.dishes.length > 0) }
}

function mapDishes(draft: ReviewDraft, change: (dish: DraftDish) => DraftDish | null): ReviewDraft {
  return mapCategories(draft, (category) => ({ ...category, dishes: compact(category.dishes.map(change)) }))
}

function mapGroups(draft: ReviewDraft, change: (group: DraftGroup) => DraftGroup | null): ReviewDraft {
  return mapDishes(draft, (dish) => ({
    ...dish,
    groups: compact(dish.groups.map(change)).filter((group) => group.options.length > 0),
  }))
}

function mapOptions(draft: ReviewDraft, change: (option: DraftOption) => DraftOption | null): ReviewDraft {
  return mapGroups(draft, (group) => ({ ...group, options: compact(group.options.map(change)) }))
}

export function editCategory(draft: ReviewDraft, key: string, patch: CategoryPatch): ReviewDraft {
  return mapCategories(draft, (c) => (c.key === key ? { ...c, ...patch, auto: untouched(c, patch) } : c))
}

export function removeCategory(draft: ReviewDraft, key: string): ReviewDraft {
  return mapCategories(draft, (c) => (c.key === key ? null : c))
}

export function editDish(draft: ReviewDraft, key: string, patch: DishPatch): ReviewDraft {
  return mapDishes(draft, (d) =>
    d.key === key
      ? { ...d, ...patch, auto: untouched(d, patch), flag: Object.hasOwn(patch, 'price') ? null : d.flag }
      : d,
  )
}

/** "Price is right": the manager checked the reader's price against the menu. */
export function confirmDishPrice(draft: ReviewDraft, key: string): ReviewDraft {
  return mapDishes(draft, (d) => (d.key === key ? { ...d, flag: null } : d))
}

export function removeDish(draft: ReviewDraft, key: string): ReviewDraft {
  return mapDishes(draft, (d) => (d.key === key ? null : d))
}

export function editGroup(draft: ReviewDraft, key: string, patch: GroupPatch): ReviewDraft {
  return mapGroups(draft, (g) => (g.key === key ? { ...g, ...patch, auto: untouched(g, patch) } : g))
}

export function removeGroup(draft: ReviewDraft, key: string): ReviewDraft {
  return mapGroups(draft, (g) => (g.key === key ? null : g))
}

export function editOption(draft: ReviewDraft, key: string, patch: OptionPatch): ReviewDraft {
  return mapOptions(draft, (o) =>
    o.key === key
      ? { ...o, ...patch, auto: untouched(o, patch), flag: Object.hasOwn(patch, 'priceDelta') ? null : o.flag }
      : o,
  )
}

export function confirmOptionPrice(draft: ReviewDraft, key: string): ReviewDraft {
  return mapOptions(draft, (o) => (o.key === key ? { ...o, flag: null } : o))
}

export function removeOption(draft: ReviewDraft, key: string): ReviewDraft {
  return mapOptions(draft, (o) => (o.key === key ? null : o))
}

function sameName(name: string): string {
  return name.replace(/\s+/g, ' ').trim().toLowerCase()
}

/** Points each new category at an existing one with the same English name (case and spacing ignored). */
export function withDefaultTargets(
  draft: ReviewDraft,
  existing: readonly { id: string; nameEn: string }[],
): ReviewDraft {
  const byName = new Map(existing.map((category) => [sameName(category.nameEn), category.id]))
  return {
    ...draft,
    categories: draft.categories.map((category) => {
      const match = byName.get(sameName(category.nameEn))
      return category.target === NEW_CATEGORY && match ? { ...category, target: match } : category
    }),
  }
}
```

- [ ] **Step 4: Implement the apply payload**

`src/lib/menu-import/apply.ts`:

```ts
import { categorySchema, dishSchema, optionGroupSchema, optionSchema } from '@/lib/menu/schemas'
import {
  NEW_CATEGORY,
  type DraftCategory,
  type DraftDish,
  type DraftGroup,
  type DraftOption,
  type PriceFlag,
  type ReviewDraft,
} from './draft'

// The reviewed draft → apply_menu_import()'s payload, with the manual menu forms' zod schemas (names, lengths,
// taka → poisha, choice limits) so an import can never store what the forms would refuse. Anything wrong becomes
// an issue on its line; the database checks it all again (20261201000210_menu_import_apply.sql).

export type ApplyOption = { nameEn: string; nameBn: string; priceDelta: number }
export type ApplyGroup = { nameEn: string; nameBn: string; minSelect: number; maxSelect: number; options: ApplyOption[] }
export type ApplyDish = {
  nameEn: string
  nameBn: string
  descriptionEn: string
  descriptionBn: string
  price: number
  groups: ApplyGroup[]
}
export type ApplyCategory = { existingId: string | null; nameEn: string; nameBn: string; dishes: ApplyDish[] }
export type ApplyPayload = { categories: ApplyCategory[] }
/** key: the category, dish, group or option the problem belongs to ('draft' for the whole document). */
export type DraftIssue = { key: string; message: string }
export type ApplyResult = { ok: true; payload: ApplyPayload; dishes: number } | { ok: false; issues: DraftIssue[] }

export const NOTHING_TO_ADD = 'Nothing to add: every dish was removed.'

const dishFields = dishSchema.omit({ categoryId: true })

type ParseError = { issues: { message: string; path: PropertyKey[] }[] }

/** Each message of a failed parse once, leaving out one field (a flagged price already has its own message). */
function messages(error: ParseError, skipField?: string): string[] {
  return [...new Set(error.issues.filter((issue) => issue.path[0] !== skipField).map((issue) => issue.message))]
}

function label(item: { nameEn: string; nameBn: string }, fallback: string): string {
  return item.nameEn.trim() || item.nameBn.trim() || fallback
}

function priceIssue(flag: PriceFlag | null, name: string): string[] {
  if (flag === 'unreadable') return [`Enter the price of ${name}`]
  if (flag === 'unsure') return [`Check the price of ${name}`]
  return []
}

function report(issues: DraftIssue[], key: string, found: string[]) {
  for (const message of found) issues.push({ key, message })
}

function buildOption(option: DraftOption, issues: DraftIssue[]): ApplyOption | null {
  const flagged = priceIssue(option.flag, label(option, 'this option'))
  const parsed = optionSchema.safeParse({ nameEn: option.nameEn, nameBn: option.nameBn, priceDelta: option.priceDelta })
  const found = [...flagged, ...(parsed.success ? [] : messages(parsed.error, flagged.length > 0 ? 'priceDelta' : undefined))]
  report(issues, option.key, found)
  return parsed.success && found.length === 0 ? parsed.data : null
}

function buildGroup(group: DraftGroup, issues: DraftIssue[]): ApplyGroup | null {
  const parsed = optionGroupSchema.safeParse({
    nameEn: group.nameEn,
    nameBn: group.nameBn,
    minSelect: group.minSelect,
    maxSelect: group.maxSelect,
  })
  const found = parsed.success ? [] : messages(parsed.error)
  if (parsed.success && parsed.data.minSelect > group.options.length) {
    found.push(`${label(group, 'This group')} needs at least ${parsed.data.minSelect} options, or a lower minimum`)
  }
  report(issues, group.key, found)
  const options = group.options.map((option) => buildOption(option, issues))
  const valid = options.filter((option): option is ApplyOption => option !== null)
  if (!parsed.success || found.length > 0 || valid.length !== options.length) return null
  return { ...parsed.data, options: valid }
}

function buildDish(dish: DraftDish, issues: DraftIssue[]): ApplyDish | null {
  const flagged = priceIssue(dish.flag, label(dish, 'this dish'))
  const parsed = dishFields.safeParse({
    nameEn: dish.nameEn,
    nameBn: dish.nameBn,
    descriptionEn: dish.descriptionEn,
    descriptionBn: dish.descriptionBn,
    price: dish.price,
  })
  const found = [...flagged, ...(parsed.success ? [] : messages(parsed.error, flagged.length > 0 ? 'price' : undefined))]
  report(issues, dish.key, found)
  const groups = dish.groups.map((group) => buildGroup(group, issues))
  const valid = groups.filter((group): group is ApplyGroup => group !== null)
  if (!parsed.success || found.length > 0 || valid.length !== groups.length) return null
  return { ...parsed.data, groups: valid }
}

function buildCategory(category: DraftCategory, known: Set<string>, issues: DraftIssue[]): ApplyCategory | null {
  let head: Omit<ApplyCategory, 'dishes'> | null = null
  if (category.target === NEW_CATEGORY) {
    const parsed = categorySchema.safeParse({ nameEn: category.nameEn, nameBn: category.nameBn })
    if (parsed.success) head = { existingId: null, ...parsed.data }
    else report(issues, category.key, messages(parsed.error))
  } else if (known.has(category.target)) {
    head = { existingId: category.target, nameEn: '', nameBn: '' }
  } else {
    report(issues, category.key, [`Pick where to add ${label(category, 'this category')}`])
  }
  const dishes = category.dishes.map((dish) => buildDish(dish, issues))
  const valid = dishes.filter((dish): dish is ApplyDish => dish !== null)
  return head && valid.length === dishes.length ? { ...head, dishes: valid } : null
}

/** categoryIds: the restaurant's existing categories (a merge target must be one of them). */
export function toApplyPayload(draft: ReviewDraft, categoryIds: readonly string[]): ApplyResult {
  const issues: DraftIssue[] = []
  const known = new Set(categoryIds)
  const withDishes = draft.categories.filter((category) => category.dishes.length > 0)
  const categories = withDishes.map((category) => buildCategory(category, known, issues))
  const dishes = withDishes.reduce((sum, category) => sum + category.dishes.length, 0)
  if (dishes === 0) issues.push({ key: 'draft', message: NOTHING_TO_ADD })
  const valid = categories.filter((category): category is ApplyCategory => category !== null)
  if (issues.length > 0 || valid.length !== categories.length) return { ok: false, issues }
  return { ok: true, payload: { categories: valid }, dishes }
}
```

- [ ] **Step 5: Run the tests to make sure they pass**

Run: `npx vitest run tests/unit/menu-import-edit.test.ts tests/unit/menu-import-apply.test.ts && npx tsc --noEmit && npm run lint`
Expected: PASS — `menu-import-edit` 11 tests, `menu-import-apply` 10 tests; no type or lint errors.

- [ ] **Step 6: Commit**

```bash
git add src/lib/menu-import/edit.ts src/lib/menu-import/apply.ts tests/unit/menu-import-edit.test.ts tests/unit/menu-import-apply.test.ts
git commit -m "feat: pure review edits and the apply payload checked with the menu forms' schemas" -m "Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
```

---

### Task 5: The menu reader — Claude Opus 5.5 with structured output and refusal fallback, or the canned reader

One server-only module decides how menus are read: with `ANTHROPIC_API_KEY` it calls Claude, with `SERVDECK_FAKE_AI=1` outside production it returns the canned menu after a short delay, and otherwise it is `null` ("AI import isn't set up yet"). The Claude call follows the bundled `claude-api` skill exactly; tests use a stand-in client and never reach the API.

**Files:**
- Modify: `package.json`, `package-lock.json` (`@anthropic-ai/sdk` 1.8.0), `.env.example`
- Create: `src/lib/ai/config.ts`, `src/lib/ai/menu-prompt.ts`, `src/lib/ai/types.ts`, `src/lib/ai/menu-extract.ts`
- Modify: `src/lib/ai/fake-menu.ts` (+ `createFakeExtractor`)
- Test: `tests/unit/menu-extract.test.ts`

**Interfaces:**
- Consumes: `extractedMenuSchema`, `ExtractedMenu` (Task 3); `FAKE_MENU` (Task 3); `ImportErrorCode` (Task 3); `ImageContentType` (`src/lib/images.ts`).
- Produces:
  - `src/lib/ai/config.ts` (server-only): `type AiConfig = { mode: 'claude'; apiKey: string } | { mode: 'fake' }`, `aiConfig(): AiConfig | null`.
  - `src/lib/ai/menu-prompt.ts`: `MENU_SYSTEM_PROMPT: string`, `menuInstruction(photos: number): string`.
  - `src/lib/ai/types.ts`: `MenuImage = { data: string /* base64 */; mediaType: ImageContentType }`, `ExtractionUsage = { model, inputTokens, outputTokens, cacheReadTokens, cacheWriteTokens }`, `ExtractionResult = { ok: true; menu: ExtractedMenu; usage: ExtractionUsage | null } | { ok: false; error: ImportErrorCode; usage: ExtractionUsage | null }`, `MenuExtractor = (images: MenuImage[]) => Promise<ExtractionResult>`.
  - `src/lib/ai/menu-extract.ts` (server-only): `MENU_MODEL = 'claude-opus-5-5'`, `MENU_MAX_TOKENS = 20000`, `createClaudeExtractor(client: Anthropic): MenuExtractor`, `menuExtractor(): MenuExtractor | null`.
  - `src/lib/ai/fake-menu.ts`: `FAKE_DELAY_MS = 1500`, `createFakeExtractor(delayMs?: number): MenuExtractor`.

- [ ] **Step 1: Install the SDK (exact version)**

Run: `npm install --save-exact @anthropic-ai/sdk@1.8.0`
Expected: `package.json` gains `"@anthropic-ai/sdk": "1.8.0"` under `dependencies` (no caret). 1.8.0 was published on 2026-11-10 (at least two weeks before this plan); the latest, 1.14.0, is younger. It needs `zod` ^3.25 or ^4 as an optional peer (the project has zod 4.6) and brings `json-schema-to-ts`, `standardwebhooks` and `@opentelemetry/api`.

Then confirm the bindings this task uses exist in the installed version:

Run: `grep -n "parse<Params" node_modules/@anthropic-ai/sdk/resources/beta/messages/messages.d.ts; grep -n "fallbacks?: BetaFallbacksParam" node_modules/@anthropic-ai/sdk/resources/beta/messages/messages.d.ts; grep -n "export declare function betaZodOutputFormat" node_modules/@anthropic-ai/sdk/helpers/beta/zod.d.ts`
Expected: one line each (`client.beta.messages.parse`, the `fallbacks` body param that accepts `'default'`, and the Zod output-format helper for the beta endpoint).

- [ ] **Step 2: Add the variable names to `.env.example`**

Append to `.env.example` (names only — the user puts their own key into `.env.local`; never write a key anywhere):

```
# Server-only. Claude API key for AI menu import. Without it the import page says "AI import isn't set up yet".
ANTHROPIC_API_KEY=
# Development and tests only: 1 = AI menu import returns a canned menu instead of calling Claude (ignored in production).
SERVDECK_FAKE_AI=
```

- [ ] **Step 3: Write the failing tests**

`tests/unit/menu-extract.test.ts`:

```ts
import { describe, it, expect, vi, afterEach, beforeEach } from 'vitest'
import Anthropic from '@anthropic-ai/sdk'

vi.mock('server-only', () => ({}))

import { aiConfig } from '@/lib/ai/config'
import { FAKE_MENU, createFakeExtractor } from '@/lib/ai/fake-menu'
import { MENU_MAX_TOKENS, MENU_MODEL, createClaudeExtractor, menuExtractor } from '@/lib/ai/menu-extract'
import { MENU_SYSTEM_PROMPT } from '@/lib/ai/menu-prompt'
import type { MenuImage } from '@/lib/ai/types'

const IMAGES: MenuImage[] = [
  { data: 'aGVsbG8=', mediaType: 'image/png' },
  { data: 'd29ybGQ=', mediaType: 'image/jpeg' },
]
const USAGE = { input_tokens: 5200, output_tokens: 1800, cache_read_input_tokens: 0, cache_creation_input_tokens: 900 }
const RECORDED = { model: 'claude-opus-5-5', inputTokens: 5200, outputTokens: 1800, cacheReadTokens: 0, cacheWriteTokens: 900 }

/** What client.beta.messages.parse() resolves with, trimmed to the fields the reader reads. */
function reply(overrides: Record<string, unknown> = {}) {
  return {
    id: 'msg_test',
    model: 'claude-opus-5-5',
    stop_reason: 'end_turn',
    content: [],
    parsed_output: FAKE_MENU,
    usage: USAGE,
    ...overrides,
  }
}

/** A stand-in for the SDK client: only client.beta.messages.parse is used. No request leaves the test. */
function stubClient(answer: () => unknown) {
  const parse = vi.fn<(params: Record<string, unknown>) => Promise<unknown>>(async () => answer())
  return { sdk: { beta: { messages: { parse } } } as unknown as Anthropic, parse }
}

beforeEach(() => {
  vi.spyOn(console, 'error').mockImplementation(() => {})
})

afterEach(() => {
  vi.unstubAllEnvs()
  vi.restoreAllMocks()
})

describe('createClaudeExtractor', () => {
  it('asks Claude Opus 5.5 for structured output with the refusal fallback and a cached system prompt', async () => {
    const { sdk, parse } = stubClient(() => reply())
    await createClaudeExtractor(sdk)(IMAGES)
    const params = parse.mock.calls[0][0]
    expect(params).toMatchObject({
      model: 'claude-opus-5-5',
      max_tokens: 20_000,
      betas: ['server-side-fallback-2026-07-01'],
      fallbacks: 'default',
      output_config: { effort: 'high', format: { type: 'json_schema' } },
      system: [{ type: 'text', text: MENU_SYSTEM_PROMPT, cache_control: { type: 'ephemeral' } }],
    })
    expect(params).not.toHaveProperty('thinking')
    expect(params).not.toHaveProperty('temperature')
    expect(params.messages).toEqual([
      {
        role: 'user',
        content: [
          { type: 'image', source: { type: 'base64', media_type: 'image/png', data: 'aGVsbG8=' } },
          { type: 'image', source: { type: 'base64', media_type: 'image/jpeg', data: 'd29ybGQ=' } },
          { type: 'text', text: 'Read the restaurant menu in these 2 photos (in page order) and return it in the requested format.' },
        ],
      },
    ])
    expect([MENU_MODEL, MENU_MAX_TOKENS]).toEqual(['claude-opus-5-5', 20_000])
  })

  it('returns the menu with its token usage', async () => {
    const { sdk } = stubClient(() => reply())
    expect(await createClaudeExtractor(sdk)(IMAGES)).toEqual({ ok: true, menu: FAKE_MENU, usage: RECORDED })
  })

  it('records the model that answered when a fallback served the request', async () => {
    const { sdk } = stubClient(() => reply({ model: 'claude-opus-5' }))
    const result = await createClaudeExtractor(sdk)(IMAGES)
    expect(result.usage?.model).toBe('claude-opus-5')
  })

  it('treats a refusal (after any fallback) as a failed import and keeps the usage', async () => {
    const { sdk } = stubClient(() => reply({ stop_reason: 'refusal', parsed_output: null }))
    expect(await createClaudeExtractor(sdk)(IMAGES)).toEqual({ ok: false, error: 'refused', usage: RECORDED })
  })

  it('a reply cut off at max_tokens is too long', async () => {
    const { sdk } = stubClient(() => reply({ stop_reason: 'max_tokens' }))
    expect(await createClaudeExtractor(sdk)(IMAGES)).toMatchObject({ ok: false, error: 'too_long' })
  })

  it('photos that are not a menu', async () => {
    const { sdk } = stubClient(() => reply({ parsed_output: { ...FAKE_MENU, is_menu: false, categories: [] } }))
    expect(await createClaudeExtractor(sdk)(IMAGES)).toMatchObject({ ok: false, error: 'not_a_menu' })
  })

  it('an answer without parsed output failed', async () => {
    const { sdk } = stubClient(() => reply({ parsed_output: null }))
    expect(await createClaudeExtractor(sdk)(IMAGES)).toMatchObject({ ok: false, error: 'failed' })
  })

  it.each([
    ['a rate limit', () => new Anthropic.RateLimitError(429, undefined, 'rate limited', new Headers()), 'busy'],
    ['an overloaded or failing API', () => new Anthropic.InternalServerError(529, undefined, 'overloaded', new Headers()), 'busy'],
    ['a timeout', () => new Anthropic.APIConnectionTimeoutError(), 'busy'],
    ['a wrong key', () => new Anthropic.AuthenticationError(401, undefined, 'invalid x-api-key', new Headers()), 'unavailable'],
    ['no access to the model', () => new Anthropic.PermissionDeniedError(403, undefined, 'forbidden', new Headers()), 'unavailable'],
    ['a request the API refused', () => new Anthropic.BadRequestError(400, undefined, 'invalid request', new Headers()), 'failed'],
    ['an answer cut off mid-JSON', () => new Anthropic.AnthropicError('Failed to parse structured output'), 'too_long'],
  ])('maps %s to a stored code, never the API text', async (_case, makeError, code) => {
    const { sdk } = stubClient(() => {
      throw makeError()
    })
    expect(await createClaudeExtractor(sdk)(IMAGES)).toEqual({ ok: false, error: code, usage: null })
  })

  it('lets errors that are not from the SDK through', async () => {
    const { sdk } = stubClient(() => {
      throw new TypeError('boom')
    })
    await expect(createClaudeExtractor(sdk)(IMAGES)).rejects.toThrow('boom')
  })
})

describe('aiConfig and menuExtractor', () => {
  it('are off without a key', () => {
    vi.stubEnv('ANTHROPIC_API_KEY', '')
    vi.stubEnv('SERVDECK_FAKE_AI', '')
    expect(aiConfig()).toBeNull()
    expect(menuExtractor()).toBeNull()
  })

  it('use Claude when the key is set', () => {
    vi.stubEnv('ANTHROPIC_API_KEY', 'sk-ant-test-not-a-real-key')
    vi.stubEnv('SERVDECK_FAKE_AI', '')
    expect(aiConfig()).toEqual({ mode: 'claude', apiKey: 'sk-ant-test-not-a-real-key' })
    expect(menuExtractor()).toBeTypeOf('function')
  })

  it('use the canned reader when SERVDECK_FAKE_AI=1 outside production', () => {
    vi.stubEnv('ANTHROPIC_API_KEY', 'sk-ant-test-not-a-real-key')
    vi.stubEnv('SERVDECK_FAKE_AI', '1')
    vi.stubEnv('NODE_ENV', 'test')
    expect(aiConfig()).toEqual({ mode: 'fake' })
  })

  it('never fake in production', () => {
    vi.stubEnv('SERVDECK_FAKE_AI', '1')
    vi.stubEnv('NODE_ENV', 'production')
    vi.stubEnv('ANTHROPIC_API_KEY', '')
    expect(aiConfig()).toBeNull()
    vi.stubEnv('ANTHROPIC_API_KEY', 'sk-ant-test-not-a-real-key')
    expect(aiConfig()).toEqual({ mode: 'claude', apiKey: 'sk-ant-test-not-a-real-key' })
  })

  it('the canned reader answers with the fixture', async () => {
    expect(await createFakeExtractor(0)(IMAGES)).toEqual({ ok: true, menu: FAKE_MENU, usage: null })
  })
})
```

- [ ] **Step 4: Run them to make sure they fail**

Run: `npx vitest run tests/unit/menu-extract.test.ts`
Expected: FAIL — `Failed to resolve import "@/lib/ai/config"`.

- [ ] **Step 5: Write the config, the types and the prompt**

`src/lib/ai/config.ts`:

```ts
import 'server-only'

// The only module that reads ANTHROPIC_API_KEY and SERVDECK_FAKE_AI. SERVDECK_FAKE_AI=1 swaps in the canned menu
// reader for tests and local work; it is ignored in production, so a stray flag can never fake a restaurant's import.

export type AiConfig = { mode: 'claude'; apiKey: string } | { mode: 'fake' }

/** How menus are read, or null when AI import is not set up (no key). */
export function aiConfig(): AiConfig | null {
  if (process.env.SERVDECK_FAKE_AI === '1' && process.env.NODE_ENV !== 'production') return { mode: 'fake' }
  const apiKey = process.env.ANTHROPIC_API_KEY
  return apiKey ? { mode: 'claude', apiKey } : null
}
```

`src/lib/ai/types.ts`:

```ts
import type { ImageContentType } from '@/lib/images'
import type { ImportErrorCode } from '@/lib/menu-import/status'
import type { ExtractedMenu } from './menu-schema'

/** One menu photo for the reader: base64 bytes and their real type (from the file signature). */
export type MenuImage = { data: string; mediaType: ImageContentType }

/** Stored on the import: the model that answered and its tokens (null for the canned reader). */
export type ExtractionUsage = {
  model: string
  inputTokens: number
  outputTokens: number
  cacheReadTokens: number
  cacheWriteTokens: number
}

export type ExtractionResult =
  | { ok: true; menu: ExtractedMenu; usage: ExtractionUsage | null }
  | { ok: false; error: ImportErrorCode; usage: ExtractionUsage | null }

export type MenuExtractor = (images: MenuImage[]) => Promise<ExtractionResult>
```

`src/lib/ai/menu-prompt.ts`:

```ts
// The menu reader's instructions. The system prompt never changes between requests (no dates, ids or restaurant
// names), so its cache entry can be reused; it is about 900 tokens, above Claude Opus 5.5's 512-token minimum.

export const MENU_SYSTEM_PROMPT = `You read photos of printed restaurant menus from Bangladesh and turn them into structured data for Servdeck, a QR ordering app. The restaurant's manager reviews everything you return before any of it reaches customers, so accuracy matters more than completeness: a missing dish is a small fix for them, an invented dish or a wrong price is a real problem.

What the photos contain
- One to five photos of the same menu, in page order. Menus may be in Bangla, English or both, sometimes mixed in one line (for example "Chicken Biryani চিকেন বিরিয়ানি ২৫০/-"). Prices may use Bangla digits (০-৯) or Latin digits, with "৳", "Tk", "Tk." or "/-", or no symbol at all. Photos may be skewed, glossy, folded or partly cut off.

How to read the menu
- Keep the menu's own sections as categories, in the order they appear. If the menu has no sections, use one category named "Menu" (Bangla "মেনু").
- Copy names and descriptions faithfully. Join words split across a line break, but do not rewrite, shorten or improve them, and keep the spellings the restaurant uses (for example "Kacchi", "Tehari", "Borhani").
- Only list dishes that are printed in the photos. Never add dishes, sizes, descriptions or prices that are not there. When the same dish appears twice (for example on two overlapping photos), list it once.
- Leave out what customers cannot order: the address, opening hours, phone numbers, VAT notes and slogans.

Both languages for every name
- Servdeck shows each name in English and in Bangla. When the menu prints both, copy both and mark each source "printed".
- When only one language is printed, write the other yourself and mark its source: "transliterated" when you spell the same words in the other script (Kacchi Biryani and কাচ্চি বিরিয়ানি, Borhani and বোরহানি), "translated" when you translate the meaning (Drinks and পানীয়, Plain Rice and সাদা ভাত). Use what Bangladeshi diners actually say: dish names are usually transliterated, category names and plain descriptions are usually translated.
- Descriptions follow the same rule. When no description is printed, leave both description fields empty and mark them "printed".

Prices
- For each dish, put the price exactly as printed in price.text, your reading of it in taka in price.taka, and how sure you are in price.confidence.
- "clear" means you can read every digit. "unsure" means you had to guess at least one digit (glare, a fold, a smudge); still give your best reading. "unreadable" means no price can be read, or none is printed for that dish: set taka to null. Never estimate a price from what a dish usually costs.
- Convert Bangla digits (২৫০ is 250). Ignore "/-", "৳", "Tk" and thousands separators.

Sizes, portions and add-ons
- When one dish is printed with several prices for sizes or portions (Half / Full, 1:1 / 1:2, Regular / Large, 6 pcs / 12 pcs), return it as one dish priced at its cheapest variant, with a required option group (min_choices 1, max_choices 1) whose options carry the extra cost over that cheapest price (0 for the cheapest). Example: "Kacchi Biryani: Half 250, Full 450" becomes price 250 and a group "Size" with Half (extra 0) and Full (extra 200).
- Add-ons printed for a dish ("Extra cheese +50") become an optional group (min_choices 0, max_choices the number of add-ons a customer may pick, usually all of them).
- Read extra prices with the same care and the same confidence rules as dish prices. Do not create option groups the menu does not print.

Notes
- Use notes for short, plain-English remarks the manager should know, for example "The bottom of photo 2 is cut off; the Desserts section may be incomplete." Leave notes empty when there is nothing to say.
- If the photos do not show a restaurant menu at all, set is_menu to false and return no categories.`

/** The text that follows the photos in the user turn. */
export function menuInstruction(photos: number): string {
  return photos === 1
    ? 'Read the restaurant menu in this photo and return it in the requested format.'
    : `Read the restaurant menu in these ${photos} photos (in page order) and return it in the requested format.`
}
```

- [ ] **Step 6: Write the Claude reader**

`src/lib/ai/menu-extract.ts`:

```ts
import 'server-only'
import Anthropic from '@anthropic-ai/sdk'
import { betaZodOutputFormat } from '@anthropic-ai/sdk/helpers/beta/zod'
import type { ImportErrorCode } from '@/lib/menu-import/status'
import { aiConfig } from './config'
import { createFakeExtractor } from './fake-menu'
import { MENU_SYSTEM_PROMPT, menuInstruction } from './menu-prompt'
import { extractedMenuSchema } from './menu-schema'
import type { ExtractionUsage, MenuExtractor, MenuImage } from './types'

// Reads menu photos with Claude (see the claude-api skill: structured outputs via messages.parse + Zod, server-side
// refusal fallback, typed errors). Non-streaming on purpose: the SDK's streamed auto-parse would choke on the
// declined partial a mid-stream fallback keeps, while a non-streaming reply leaves it out.

export const MENU_MODEL = 'claude-opus-5-5'
/** Thinking counts toward it; 20 000 stays under the SDK's 10-minute estimate for non-streaming requests. */
export const MENU_MAX_TOKENS = 20_000
/**
 * A long menu can take minutes at effort high; one request must finish inside the import page's maxDuration (300 s),
 * so there is no SDK retry (a retry could not finish in time): a transient failure becomes `busy`, which is free.
 */
const REQUEST_TIMEOUT_MS = 270_000

/** The configured reader: Claude with ANTHROPIC_API_KEY, the canned one with SERVDECK_FAKE_AI=1 (not in production), else null. */
export function menuExtractor(): MenuExtractor | null {
  const config = aiConfig()
  if (!config) return null
  if (config.mode === 'fake') return createFakeExtractor()
  return createClaudeExtractor(new Anthropic({ apiKey: config.apiKey, timeout: REQUEST_TIMEOUT_MS, maxRetries: 0 }))
}

function request(client: Anthropic, images: MenuImage[]) {
  return client.beta.messages.parse({
    model: MENU_MODEL,
    max_tokens: MENU_MAX_TOKENS,
    // Opus 5.5 always thinks adaptively (no `thinking` parameter); effort is the dial and defaults to medium.
    output_config: { effort: 'high', format: betaZodOutputFormat(extractedMenuSchema) },
    // A safety classifier can decline a benign menu: retry on Anthropic's recommended model within the same call.
    betas: ['server-side-fallback-2026-07-01'],
    fallbacks: 'default',
    system: [{ type: 'text', text: MENU_SYSTEM_PROMPT, cache_control: { type: 'ephemeral' } }],
    messages: [
      {
        role: 'user',
        content: [
          ...images.map((image) => ({
            type: 'image' as const,
            source: { type: 'base64' as const, media_type: image.mediaType, data: image.data },
          })),
          { type: 'text' as const, text: menuInstruction(images.length) },
        ],
      },
    ],
  })
}

type Answer = Awaited<ReturnType<typeof request>>

function usageOf(answer: Answer): ExtractionUsage {
  return {
    model: answer.model,
    inputTokens: answer.usage.input_tokens,
    outputTokens: answer.usage.output_tokens,
    cacheReadTokens: answer.usage.cache_read_input_tokens ?? 0,
    cacheWriteTokens: answer.usage.cache_creation_input_tokens ?? 0,
  }
}

/** An SDK error → the code stored on the import. Most specific first; the API's own text is only logged. */
function errorCode(error: unknown): ImportErrorCode {
  if (error instanceof Anthropic.RateLimitError) return 'busy'
  // 5xx and 529 overloaded, a dropped connection, a timeout: worth another try later.
  if (error instanceof Anthropic.InternalServerError || error instanceof Anthropic.APIConnectionError) return 'busy'
  if (
    error instanceof Anthropic.AuthenticationError ||
    error instanceof Anthropic.PermissionDeniedError ||
    error instanceof Anthropic.NotFoundError
  ) {
    console.error('menu reader unavailable', error.status, error.requestID)
    return 'unavailable'
  }
  if (error instanceof Anthropic.APIError) {
    console.error('menu reader request refused', error.status, error.requestID)
    return 'failed'
  }
  // Not an HTTP error: the SDK could not parse the structured output, which happens when the reply was cut off.
  if (error instanceof Anthropic.AnthropicError) return 'too_long'
  throw error
}

export function createClaudeExtractor(client: Anthropic): MenuExtractor {
  return async (images) => {
    let answer: Answer
    try {
      answer = await request(client, images)
    } catch (error) {
      return { ok: false, error: errorCode(error), usage: null }
    }
    const usage = usageOf(answer)
    // Check the stop reason before reading anything: a refusal here means the whole fallback chain declined.
    if (answer.stop_reason === 'refusal') return { ok: false, error: 'refused', usage }
    if (answer.stop_reason === 'max_tokens') return { ok: false, error: 'too_long', usage }
    const menu = answer.parsed_output
    if (!menu) return { ok: false, error: 'failed', usage }
    if (!menu.is_menu) return { ok: false, error: 'not_a_menu', usage }
    return { ok: true, menu, usage }
  }
}
```

Append to `src/lib/ai/fake-menu.ts` (add `import type { MenuExtractor } from './types'` to its imports):

```ts
export const FAKE_DELAY_MS = 1_500

/** The canned reader: FAKE_MENU after a short delay, so the progress page is seen. Never calls any API. */
export function createFakeExtractor(delayMs: number = FAKE_DELAY_MS): MenuExtractor {
  return async () => {
    await new Promise((resolve) => setTimeout(resolve, delayMs))
    return { ok: true, menu: FAKE_MENU, usage: null }
  }
}
```

- [ ] **Step 7: Run the tests to make sure they pass**

Run: `npx vitest run tests/unit/menu-extract.test.ts && npx tsc --noEmit && npm run lint`
Expected: PASS — 20 tests; no type or lint errors. If `tsc` reports a name in `request()` (for example the `fallbacks` value or the image block shape), read the type in `node_modules/@anthropic-ai/sdk/resources/beta/messages/messages.d.ts` and match it; do not cast it away.

- [ ] **Step 8: Check that the key stays in one module**

Run: `grep -rn "ANTHROPIC_API_KEY\|SERVDECK_FAKE_AI" src`
Expected: only `src/lib/ai/config.ts`.

- [ ] **Step 9: Commit**

```bash
git add package.json package-lock.json .env.example src/lib/ai tests/unit/menu-extract.test.ts
git commit -m "feat: the menu reader: Claude Opus 5.5 structured output with refusal fallback, or a canned reader for tests" -m "Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
```

---

### Task 6: Server actions and the background run

The browser uploads photos one per request, `startMenuImport` creates the import and returns at once while `runMenuImport` reads the menu in `after()`; the progress page polls a cheap status action; "Add to menu" and "Discard import" are one RPC each and clean up the photos.

**Files:**
- Modify: `src/lib/images.ts` (`ImageKind` + `'imports'`), `src/lib/storage.ts` (+ `removeImages`)
- Create: `src/lib/ai/run-import.ts`, `src/app/app/menu/import/actions.ts`
- Test: `tests/unit/import-storage.test.ts`, `tests/unit/menu-import-run.test.ts`, `tests/unit/menu-import-actions.test.ts`

**Interfaces:**
- Consumes: Task 1 RPCs (`create_menu_import`, `claim_menu_import`, `finish_menu_import`, `discard_menu_import`), Task 2 (`apply_menu_import`); `menuExtractor`, `MenuExtractor`, `ExtractionResult`, `MenuImage` (Task 5); `toReviewDraft`, `countDishes`, `reviewDraftSchema` (Task 3); `toApplyPayload` (Task 4); `status.ts` helpers (Task 3); `uploadImage` (with Plan 6's quota result), `readImage`, `detectImageType`, `MENU_IMAGES_BUCKET`, `storageFullMessage`, `requireStaff`, `createClient`, `createAdminClient`, `fail`, `parseId`.
- Produces:
  - `src/lib/storage.ts`: `removeImages(supabase, paths: string[]): Promise<void>` (best effort, one call).
  - `src/lib/ai/run-import.ts` (server-only): `runMenuImport(importId: string, extractor?: MenuExtractor | null): Promise<void>` — never throws.
  - `src/app/app/menu/import/actions.ts` (`'use server'`): `uploadImportPhoto(form: FormData): Promise<PhotoUpload>` (field `photo`), `removeImportPhotos(paths: string[]): Promise<void>`, `startMenuImport(paths: string[]): Promise<FormState>` (redirects to `/app/menu/import/<id>` on success), `pollMenuImport(importId: string): Promise<ImportPoll | null>`, `applyMenuImport(importId: string, _prev: FormState, form: FormData): Promise<FormState>` (field `draft` = the review draft as JSON; redirects to the import page on success), `discardMenuImport(importId: string, _prev: FormState, _form: FormData): Promise<FormState>` (redirects to `/app/menu/import`).

- [ ] **Step 1: Write the failing tests**

`tests/unit/import-storage.test.ts`:

```ts
import { describe, it, expect, vi } from 'vitest'
import { imagePath } from '@/lib/images'
import { ownImportPaths } from '@/lib/menu-import/status'
import { removeImages } from '@/lib/storage'

const RID = '0b0b0b0b-0000-4000-8000-000000000001'

function client(error: { message: string } | null = null) {
  const calls: string[][] = []
  const supabase = {
    storage: {
      from: () => ({
        remove: async (paths: string[]) => {
          calls.push(paths)
          return { data: [], error }
        },
      }),
    },
  }
  return { supabase: supabase as unknown as Parameters<typeof removeImages>[0], calls }
}

describe('import photo storage', () => {
  it("imagePath writes menu photos where the server's path check accepts them", () => {
    const path = imagePath(RID, 'imports', 'webp')
    expect(path).toMatch(new RegExp(`^${RID}/imports/[0-9a-f-]{36}\\.webp$`))
    expect(ownImportPaths(RID, [path])).toEqual([path])
  })

  it('removeImages removes all the photos in one call and skips an empty list', async () => {
    const { supabase, calls } = client()
    await removeImages(supabase, [])
    await removeImages(supabase, [`${RID}/imports/a.png`, `${RID}/imports/b.png`])
    expect(calls).toEqual([[`${RID}/imports/a.png`, `${RID}/imports/b.png`]])
  })

  it('removeImages only logs a failure (a leftover photo is swept later)', async () => {
    const logged = vi.spyOn(console, 'error').mockImplementation(() => {})
    const { supabase } = client({ message: 'boom' })
    await expect(removeImages(supabase, [`${RID}/imports/a.png`])).resolves.toBeUndefined()
    expect(logged).toHaveBeenCalledWith('remove images failed', 1, 'boom')
    logged.mockRestore()
  })
})
```

`tests/unit/menu-import-run.test.ts`:

```ts
import { describe, it, expect, vi, beforeEach } from 'vitest'

const state = vi.hoisted(() => ({
  claim: null as unknown,
  crash: false,
  files: {} as Record<string, number[]>,
  rpc: [] as { fn: string; args: Record<string, unknown> }[],
  removed: [] as string[][],
}))

vi.mock('server-only', () => ({}))
vi.mock('@/lib/ai/menu-extract', () => ({ menuExtractor: () => null }))
vi.mock('@/lib/supabase/admin', () => ({
  createAdminClient: () => ({
    rpc: async (fn: string, args: Record<string, unknown>) => {
      if (state.crash) throw new Error('fetch failed')
      state.rpc.push({ fn, args })
      return fn === 'claim_menu_import' ? { data: state.claim, error: null } : { data: true, error: null }
    },
    storage: {
      from: () => ({
        download: async (path: string) => {
          const bytes = state.files[path]
          return bytes
            ? { data: new Blob([new Uint8Array(bytes)]), error: null }
            : { data: null, error: { message: 'Object not found' } }
        },
        remove: async (paths: string[]) => {
          state.removed.push(paths)
          return { data: [], error: null }
        },
      }),
    },
  }),
}))

import { FAKE_MENU } from '@/lib/ai/fake-menu'
import { runMenuImport } from '@/lib/ai/run-import'
import type { ExtractionResult, MenuImage } from '@/lib/ai/types'
import { toReviewDraft } from '@/lib/menu-import/draft'

const ID = '1c1c1c1c-0000-4000-8000-000000000001'
const RID = '0b0b0b0b-0000-4000-8000-000000000001'
const PNG_PATH = `${RID}/imports/0d3f8a52-6b1e-4c1a-9f3e-2b8c5d7e9a10.png`
const JPG_PATH = `${RID}/imports/1e4a9b63-7c2f-4d2b-8a4f-3c9d6e8f0b21.jpg`
const PNG = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 1, 2]
const JPG = [0xff, 0xd8, 0xff, 0xe0, 3, 4]
const USAGE = { model: 'claude-opus-5-5', inputTokens: 5200, outputTokens: 1800, cacheReadTokens: 0, cacheWriteTokens: 900 }

function reader(result: ExtractionResult) {
  const seen: MenuImage[][] = []
  const extractor = async (images: MenuImage[]) => {
    seen.push(images)
    return result
  }
  return { extractor, seen }
}

beforeEach(() => {
  state.claim = { restaurantId: RID, imagePaths: [PNG_PATH, JPG_PATH] }
  state.crash = false
  state.files = { [PNG_PATH]: PNG, [JPG_PATH]: JPG }
  state.rpc = []
  state.removed = []
  vi.spyOn(console, 'error').mockImplementation(() => {})
})

const finish = () => state.rpc.find((call) => call.fn === 'finish_menu_import')?.args

describe('runMenuImport', () => {
  it('claims the import, sends the photos in order and stores the review draft with its usage', async () => {
    const { extractor, seen } = reader({ ok: true, menu: FAKE_MENU, usage: USAGE })
    await runMenuImport(ID, extractor)
    expect(state.rpc[0]).toEqual({ fn: 'claim_menu_import', args: { p_import_id: ID } })
    expect(seen[0]).toEqual([
      { data: Buffer.from(PNG).toString('base64'), mediaType: 'image/png' },
      { data: Buffer.from(JPG).toString('base64'), mediaType: 'image/jpeg' },
    ])
    expect(finish()).toEqual({ p_import_id: ID, p_result: toReviewDraft(FAKE_MENU), p_usage: USAGE })
    expect(state.removed).toEqual([])
  })

  it('does nothing when there is nothing to claim', async () => {
    state.claim = null
    const { extractor, seen } = reader({ ok: true, menu: FAKE_MENU, usage: null })
    await runMenuImport(ID, extractor)
    expect(state.rpc.map((call) => call.fn)).toEqual(['claim_menu_import'])
    expect(seen).toEqual([])
  })

  it('fails with photos_missing when a photo is gone, without calling the reader', async () => {
    delete state.files[JPG_PATH]
    const { extractor, seen } = reader({ ok: true, menu: FAKE_MENU, usage: null })
    await runMenuImport(ID, extractor)
    expect(seen).toEqual([])
    expect(finish()).toEqual({ p_import_id: ID, p_error: 'photos_missing' })
  })

  it('fails with photos_missing when a file is not really an image', async () => {
    state.files[JPG_PATH] = [0x3c, 0x68, 0x74, 0x6d, 0x6c]
    const { extractor } = reader({ ok: true, menu: FAKE_MENU, usage: null })
    await runMenuImport(ID, extractor)
    expect(finish()).toEqual({ p_import_id: ID, p_error: 'photos_missing' })
  })

  it("stores the reader's failure code with its usage and removes the photos", async () => {
    const { extractor } = reader({ ok: false, error: 'refused', usage: USAGE })
    await runMenuImport(ID, extractor)
    expect(finish()).toEqual({ p_import_id: ID, p_error: 'refused', p_usage: USAGE })
    expect(state.removed).toEqual([[PNG_PATH, JPG_PATH]])
  })

  it('records a crash of the reader as failed', async () => {
    await runMenuImport(ID, async () => {
      throw new Error('socket hang up')
    })
    expect(finish()).toEqual({ p_import_id: ID, p_error: 'failed' })
  })

  it('fails with no_dishes when the reader found none', async () => {
    const { extractor } = reader({ ok: true, menu: { ...FAKE_MENU, categories: [] }, usage: USAGE })
    await runMenuImport(ID, extractor)
    expect(finish()).toEqual({ p_import_id: ID, p_error: 'no_dishes', p_usage: USAGE })
  })

  it('fails with not_set_up when no reader is configured', async () => {
    await runMenuImport(ID, null)
    expect(finish()).toEqual({ p_import_id: ID, p_error: 'not_set_up' })
  })

  it('never throws, even when the database call does', async () => {
    state.crash = true
    await expect(runMenuImport(ID, null)).resolves.toBeUndefined()
    expect(console.error).toHaveBeenCalledWith('menu import run failed', 'Error')
  })
})
```

`tests/unit/menu-import-actions.test.ts`:

```ts
import { describe, it, expect, vi, beforeEach } from 'vitest'

type DbError = { code?: string; message: string; details?: string }

const state = vi.hoisted(() => ({
  configured: true,
  rpc: [] as { fn: string; args: Record<string, unknown> }[],
  rpcResult: {} as Record<string, { data: unknown; error: DbError | null }>,
  tables: {} as Record<string, unknown>,
  uploads: [] as string[],
  uploadFailure: null as null | { ok: false; message: string; quotaMb?: number },
  removed: [] as string[][],
  after: [] as (() => unknown)[],
  ran: [] as string[],
  redirected: null as string | null,
  revalidated: [] as string[],
}))

vi.mock('server-only', () => ({}))
vi.mock('next/cache', () => ({
  revalidatePath: (path: string) => {
    state.revalidated.push(path)
  },
}))
vi.mock('next/navigation', () => ({
  redirect: (url: string) => {
    state.redirected = url
    throw new Error('NEXT_REDIRECT')
  },
}))
vi.mock('next/server', () => ({
  after: (task: () => unknown) => {
    state.after.push(task)
  },
}))
vi.mock('@/lib/auth/staff', () => ({
  requireStaff: async () => ({ staffId: 's1', restaurantId: '0b0b0b0b-0000-4000-8000-000000000001', role: 'manager' }),
}))
vi.mock('@/lib/ai/config', () => ({ aiConfig: () => (state.configured ? { mode: 'fake' } : null) }))
vi.mock('@/lib/ai/run-import', () => ({
  runMenuImport: async (id: string) => {
    state.ran.push(id)
  },
}))
vi.mock('@/lib/storage', () => ({
  uploadImage: async (...args: unknown[]) => {
    const [, restaurantId, kind, image] = args as [unknown, string, string, { ext: string }]
    if (state.uploadFailure) return state.uploadFailure
    const path = `${restaurantId}/${kind}/0d3f8a52-6b1e-4c1a-9f3e-2b8c5d7e9a10.${image.ext}`
    state.uploads.push(path)
    return { ok: true, path }
  },
  removeImages: async (...args: unknown[]) => {
    state.removed.push(args[1] as string[])
  },
}))
vi.mock('@/lib/supabase/server', () => ({
  createClient: async () => ({
    rpc: async (fn: string, args: Record<string, unknown>) => {
      state.rpc.push({ fn, args })
      return state.rpcResult[fn] ?? { data: null, error: null }
    },
    from: (table: string) => {
      const result = { data: state.tables[table] ?? null, error: null }
      const chain = {
        select: () => chain,
        eq: () => chain,
        maybeSingle: async () => result,
        then: (resolve: (value: typeof result) => unknown) => resolve(result),
      }
      return chain
    },
  }),
}))

import {
  applyMenuImport,
  discardMenuImport,
  pollMenuImport,
  removeImportPhotos,
  startMenuImport,
  uploadImportPhoto,
} from '@/app/app/menu/import/actions'
import { FAKE_MENU } from '@/lib/ai/fake-menu'
import { toApplyPayload } from '@/lib/menu-import/apply'
import { toReviewDraft } from '@/lib/menu-import/draft'
import { confirmDishPrice, editDish } from '@/lib/menu-import/edit'
import { storageFullMessage } from '@/lib/limits'
import { AI_NOT_SET_UP, DRAFT_UNREADABLE, NO_PHOTOS, TOO_MANY_PHOTOS } from '@/lib/menu-import/status'

const RID = '0b0b0b0b-0000-4000-8000-000000000001'
const ID = '1c1c1c1c-0000-4000-8000-000000000001'
const PATH_1 = `${RID}/imports/0d3f8a52-6b1e-4c1a-9f3e-2b8c5d7e9a10.png`
const PATH_2 = `${RID}/imports/1e4a9b63-7c2f-4d2b-8a4f-3c9d6e8f0b21.jpg`
const PNG = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0])
const fixed = confirmDishPrice(editDish(toReviewDraft(FAKE_MENU), 'c0-d1', { price: '220' }), 'c1-d1')

function photoForm(bytes: Uint8Array<ArrayBuffer>) {
  const form = new FormData()
  form.set('photo', new File([bytes], 'menu.png'))
  return form
}

function draftForm(value: string) {
  const form = new FormData()
  form.set('draft', value)
  return form
}

beforeEach(() => {
  state.configured = true
  state.rpc = []
  state.rpcResult = {}
  state.tables = {}
  state.uploads = []
  state.uploadFailure = null
  state.removed = []
  state.after = []
  state.ran = []
  state.redirected = null
  state.revalidated = []
  vi.spyOn(console, 'error').mockImplementation(() => {})
})

describe('uploadImportPhoto', () => {
  it("puts one photo into the restaurant's imports/ folder", async () => {
    expect(await uploadImportPhoto(photoForm(PNG))).toEqual({ path: PATH_1 })
    expect(state.uploads).toEqual([PATH_1])
  })

  it('refuses a file that is not a JPEG, PNG or WebP', async () => {
    expect(await uploadImportPhoto(photoForm(new Uint8Array([1, 2, 3])))).toEqual({
      error: 'Upload a JPEG, PNG or WebP image',
    })
    expect(state.uploads).toEqual([])
  })

  it('says when the photo storage is full', async () => {
    state.uploadFailure = { ok: false, message: 'storage quota reached', quotaMb: 100 }
    expect(await uploadImportPhoto(photoForm(PNG))).toEqual({ error: storageFullMessage(100) })
  })

  it('does nothing while AI import is not set up', async () => {
    state.configured = false
    expect(await uploadImportPhoto(photoForm(PNG))).toEqual({ error: AI_NOT_SET_UP })
    expect(state.uploads).toEqual([])
  })
})

describe('startMenuImport', () => {
  it('creates the import, reads it after the response and opens its page', async () => {
    state.rpcResult.create_menu_import = { data: ID, error: null }
    await expect(startMenuImport([PATH_1, PATH_2])).rejects.toThrow('NEXT_REDIRECT')
    expect(state.rpc).toEqual([
      { fn: 'create_menu_import', args: { p_restaurant_id: RID, p_image_paths: [PATH_1, PATH_2] } },
    ])
    expect(state.redirected).toBe(`/app/menu/import/${ID}`)
    expect(state.ran).toEqual([])
    await state.after[0]()
    expect(state.ran).toEqual([ID])
  })

  it("refuses photos outside the restaurant's imports/ folder without calling the database", async () => {
    expect(await startMenuImport([`0c0c0c0c-0000-4000-8000-000000000002/imports/0d3f8a52-6b1e-4c1a-9f3e-2b8c5d7e9a10.png`])).toEqual({
      error: NO_PHOTOS,
    })
    expect(await startMenuImport([])).toEqual({ error: NO_PHOTOS })
    expect(state.rpc).toEqual([])
  })

  it('refuses more than five photos', async () => {
    const six = [0, 1, 2, 3, 4, 5].map((n) => `${RID}/imports/0d3f8a52-6b1e-4c1a-9f3e-2b8c5d7e9a1${n}.png`)
    expect(await startMenuImport(six)).toEqual({ error: TOO_MANY_PHOTOS })
    expect(state.rpc).toEqual([])
  })

  it('removes the photos and explains a refusal', async () => {
    state.rpcResult.create_menu_import = { data: null, error: { code: 'P0001', message: 'limit_ai_imports', details: '5' } }
    expect(await startMenuImport([PATH_1, PATH_2])).toEqual({
      error: "Your plan allows 5 AI menu imports a month, and this month's are used up. Add dishes by hand, or contact Servdeck support for more.",
    })
    expect(state.removed).toEqual([[PATH_1, PATH_2]])
    expect(state.after).toEqual([])
  })
})

describe('removeImportPhotos', () => {
  it("removes only this restaurant's import photos", async () => {
    await removeImportPhotos([PATH_1])
    await removeImportPhotos([`${RID}/items/0d3f8a52-6b1e-4c1a-9f3e-2b8c5d7e9a10.png`])
    expect(state.removed).toEqual([[PATH_1]])
  })
})

describe('pollMenuImport', () => {
  it('reads the status for the progress page and notices a stuck import', async () => {
    state.tables.menu_imports = { status: 'ready', created_at: new Date().toISOString(), started_at: null }
    expect(await pollMenuImport(ID)).toEqual({ status: 'ready', stale: false })
    state.tables.menu_imports = { status: 'processing', created_at: '2020-01-01T00:00:00Z', started_at: '2020-01-01T00:00:05Z' }
    expect(await pollMenuImport(ID)).toEqual({ status: 'processing', stale: true })
    expect(await pollMenuImport('nope')).toBeNull()
  })
})

describe('applyMenuImport', () => {
  it('adds the reviewed draft in one RPC, removes the photos and shows the result', async () => {
    state.tables.menu_categories = []
    state.rpcResult.apply_menu_import = { data: { categories: 2, dishes: 4, imagePaths: [PATH_1] }, error: null }
    await expect(applyMenuImport(ID, {}, draftForm(JSON.stringify(fixed)))).rejects.toThrow('NEXT_REDIRECT')
    const payload = toApplyPayload(fixed, [])
    expect(payload.ok).toBe(true)
    expect(state.rpc).toEqual([
      { fn: 'apply_menu_import', args: { p_import_id: ID, p_payload: payload.ok ? payload.payload : null } },
    ])
    expect(state.removed).toEqual([[PATH_1]])
    expect(state.revalidated).toEqual(['/app/menu'])
    expect(state.redirected).toBe(`/app/menu/import/${ID}`)
  })

  it('will not send a draft with prices still to check', async () => {
    state.tables.menu_categories = []
    expect(await applyMenuImport(ID, {}, draftForm(JSON.stringify(toReviewDraft(FAKE_MENU))))).toEqual({
      error: 'Fix 2 lines before adding the dishes to your menu.',
    })
    expect(state.rpc).toEqual([])
  })

  it('refuses a draft it cannot read', async () => {
    expect(await applyMenuImport(ID, {}, draftForm('{'))).toEqual({ error: DRAFT_UNREADABLE })
    expect(await applyMenuImport(ID, {}, draftForm('{"version": 2}'))).toEqual({ error: DRAFT_UNREADABLE })
    expect(state.rpc).toEqual([])
  })

  it('says when the import was already added', async () => {
    state.tables.menu_categories = []
    state.rpcResult.apply_menu_import = { data: null, error: { code: 'P0001', message: 'import_already_applied' } }
    expect(await applyMenuImport(ID, {}, draftForm(JSON.stringify(fixed)))).toEqual({
      error: 'These dishes were already added to your menu.',
    })
    expect(state.redirected).toBeNull()
  })
})

describe('discardMenuImport', () => {
  it('discards a ready import and removes its photos', async () => {
    state.rpcResult.discard_menu_import = { data: [PATH_1], error: null }
    await expect(discardMenuImport(ID, {}, new FormData())).rejects.toThrow('NEXT_REDIRECT')
    expect(state.rpc).toEqual([{ fn: 'discard_menu_import', args: { p_import_id: ID } }])
    expect(state.removed).toEqual([[PATH_1]])
    expect(state.redirected).toBe('/app/menu/import')
  })

  it('explains why an import cannot be discarded', async () => {
    state.rpcResult.discard_menu_import = { data: null, error: { code: 'P0001', message: 'import_wrong_status' } }
    expect(await discardMenuImport(ID, {}, new FormData())).toEqual({ error: 'This import can no longer be changed.' })
  })
})
```

- [ ] **Step 2: Run them to make sure they fail**

Run: `npx vitest run tests/unit/import-storage.test.ts tests/unit/menu-import-run.test.ts tests/unit/menu-import-actions.test.ts`
Expected: FAIL — `removeImages` is not exported from `@/lib/storage`; `Failed to resolve import "@/lib/ai/run-import"` and `"@/app/app/menu/import/actions"`.

- [ ] **Step 3: Extend the image helpers**

In `src/lib/images.ts`, change

```ts
export type ImageKind = 'items' | 'logo'
```

to

```ts
/** Folders of a restaurant in menu-images: dish photos, the logo, and menu photos for AI import. */
export type ImageKind = 'items' | 'logo' | 'imports'
```

Append to `src/lib/storage.ts` (after `removeImage`; keep Plan 6's quota pre-check in `uploadImage` as it is):

```ts
/** Best effort, like removeImage: several objects in one call (Plan 6's orphan sweep catches anything left). */
export async function removeImages(supabase: Client, paths: string[]): Promise<void> {
  if (paths.length === 0) return
  const { error } = await supabase.storage.from(MENU_IMAGES_BUCKET).remove(paths)
  if (error) console.error('remove images failed', paths.length, error.message)
}
```

- [ ] **Step 4: Write the background run**

`src/lib/ai/run-import.ts`:

```ts
import 'server-only'
import { z } from 'zod'
import { MENU_IMAGES_BUCKET, detectImageType } from '@/lib/images'
import { countDishes, toReviewDraft, type ReviewDraft } from '@/lib/menu-import/draft'
import type { ImportErrorCode } from '@/lib/menu-import/status'
import { createAdminClient } from '@/lib/supabase/admin'
import { menuExtractor } from './menu-extract'
import type { ExtractionResult, MenuExtractor, MenuImage } from './types'

// Reads one import's photos and stores the review draft, or why reading failed. Runs after the response
// (after() in startMenuImport) with the service role: only the server can claim an import and write its result and
// token usage, so a manager can fake neither. Never throws; an import left half-done times out after 10 minutes.

type Admin = ReturnType<typeof createAdminClient>
type Finish = { result: ReviewDraft; error: null } | { result: null; error: ImportErrorCode }

const claimedSchema = z.object({ restaurantId: z.string(), imagePaths: z.array(z.string()).min(1).max(5) })

export async function runMenuImport(importId: string, extractor: MenuExtractor | null = menuExtractor()): Promise<void> {
  try {
    const admin = createAdminClient()
    const { data, error } = await admin.rpc('claim_menu_import', { p_import_id: importId })
    if (error) {
      console.error('claim_menu_import failed', error.code, error.message)
      return
    }
    const job = claimedSchema.safeParse(data)
    if (!job.success) return // already claimed, or the restaurant is no longer active

    const outcome = await read(admin, job.data.imagePaths, extractor)
    const finish = toFinish(outcome)
    const { error: finishError } = await admin.rpc('finish_menu_import', {
      p_import_id: importId,
      ...(finish.result ? { p_result: finish.result } : { p_error: finish.error }),
      ...(outcome.usage ? { p_usage: outcome.usage } : {}),
    })
    if (finishError) {
      console.error('finish_menu_import failed', finishError.code, finishError.message)
      return
    }
    // A failed import's photos are of no further use; a ready one keeps them until it is added or discarded.
    if (!finish.result) {
      const { error: removeError } = await admin.storage.from(MENU_IMAGES_BUCKET).remove(job.data.imagePaths)
      if (removeError) console.error('remove import photos failed', removeError.message)
    }
  } catch (error) {
    console.error('menu import run failed', error instanceof Error ? error.name : typeof error)
  }
}

function toFinish(outcome: ExtractionResult): Finish {
  if (!outcome.ok) return { result: null, error: outcome.error }
  const draft = toReviewDraft(outcome.menu)
  return countDishes(draft) > 0 ? { result: draft, error: null } : { result: null, error: 'no_dishes' }
}

async function read(admin: Admin, paths: string[], extractor: MenuExtractor | null): Promise<ExtractionResult> {
  if (!extractor) return { ok: false, error: 'not_set_up', usage: null }
  const images = await download(admin, paths)
  if (!images) return { ok: false, error: 'photos_missing', usage: null }
  try {
    return await extractor(images)
  } catch (error) {
    console.error('menu reader crashed', error instanceof Error ? error.name : typeof error)
    return { ok: false, error: 'failed', usage: null }
  }
}

/** The photos as base64 with their real type (file signature), in page order; null if one is missing or not an image. */
async function download(admin: Admin, paths: string[]): Promise<MenuImage[] | null> {
  const files = await Promise.all(paths.map((path) => admin.storage.from(MENU_IMAGES_BUCKET).download(path)))
  const images: MenuImage[] = []
  for (const file of files) {
    if (file.error || !file.data) return null
    const bytes = new Uint8Array(await file.data.arrayBuffer())
    const mediaType = detectImageType(bytes)
    if (!mediaType) return null
    images.push({ data: Buffer.from(bytes).toString('base64'), mediaType })
  }
  return images
}
```

- [ ] **Step 5: Write the server actions**

`src/app/app/menu/import/actions.ts`:

```ts
'use server'

import { revalidatePath } from 'next/cache'
import { redirect } from 'next/navigation'
import { after } from 'next/server'
import { fail, parseId } from '@/lib/actions'
import { aiConfig } from '@/lib/ai/config'
import { runMenuImport } from '@/lib/ai/run-import'
import { requireStaff } from '@/lib/auth/staff'
import type { FormState } from '@/lib/forms'
import { readImage } from '@/lib/images'
import { storageFullMessage } from '@/lib/limits'
import { toApplyPayload } from '@/lib/menu-import/apply'
import { reviewDraftSchema, type ReviewDraft } from '@/lib/menu-import/draft'
import {
  AI_NOT_SET_UP,
  DRAFT_UNREADABLE,
  IMPORT_NOT_FOUND,
  MAX_IMPORT_PHOTOS,
  NO_PHOTOS,
  STALE_MS,
  TOO_MANY_PHOTOS,
  appliedSchema,
  fixLinesMessage,
  importRpcError,
  isWorking,
  ownImportPaths,
  type ImportPoll,
  type PhotoUpload,
} from '@/lib/menu-import/status'
import { removeImages, uploadImage } from '@/lib/storage'
import { createClient } from '@/lib/supabase/server'

const MENU = '/app/menu'
const IMPORT = '/app/menu/import'

/** One menu photo per call: Vercel caps a request at 4.5 MB, so the browser sends the photos one by one. */
export async function uploadImportPhoto(form: FormData): Promise<PhotoUpload> {
  const staff = await requireStaff(['manager'])
  if (!aiConfig()) return { error: AI_NOT_SET_UP }
  const image = await readImage(form.get('photo'))
  if (!image.ok) return { error: image.error }
  const supabase = await createClient()
  const uploaded = await uploadImage(supabase, staff.restaurantId, 'imports', image)
  if (uploaded.ok) return { path: uploaded.path }
  if (uploaded.quotaMb !== undefined) return { error: storageFullMessage(uploaded.quotaMb) }
  return { error: fail('upload menu photo', { message: uploaded.message }) }
}

/** Removes photos of an import that never started (a later upload failed). Only this restaurant's imports/ folder. */
export async function removeImportPhotos(paths: string[]): Promise<void> {
  const staff = await requireStaff(['manager'])
  const own = ownImportPaths(staff.restaurantId, paths)
  if (!own || own.length === 0) return
  await removeImages(await createClient(), own)
}

/** Creates the import and returns at once: the photos are read after the response, then the page polls. */
export async function startMenuImport(paths: string[]): Promise<FormState> {
  const staff = await requireStaff(['manager'])
  if (!aiConfig()) return { error: AI_NOT_SET_UP }
  const own = ownImportPaths(staff.restaurantId, paths)
  if (!own || own.length === 0) return { error: NO_PHOTOS }
  if (own.length > MAX_IMPORT_PHOTOS) return { error: TOO_MANY_PHOTOS }

  const supabase = await createClient()
  const { data: importId, error } = await supabase.rpc('create_menu_import', {
    p_restaurant_id: staff.restaurantId,
    p_image_paths: own,
  })
  if (error) {
    await removeImages(supabase, own)
    return { error: importRpcError(error) ?? fail('create menu import', error) }
  }
  // Runs after the response, within this page's maxDuration (300 s, see ./page.tsx).
  after(() => runMenuImport(importId))
  redirect(`${IMPORT}/${importId}`)
}

/** The progress page's 3-second check: one indexed read, no Realtime. */
export async function pollMenuImport(importId: string): Promise<ImportPoll | null> {
  const staff = await requireStaff(['manager'])
  const id = parseId(importId)
  if (!id) return null
  const supabase = await createClient()
  const { data, error } = await supabase
    .from('menu_imports')
    .select('status, created_at, started_at')
    .eq('id', id)
    .eq('restaurant_id', staff.restaurantId)
    .maybeSingle()
  if (error) {
    fail('read menu import', error)
    return null
  }
  if (!data) return null
  const since = Date.parse(data.started_at ?? data.created_at)
  return { status: data.status, stale: isWorking(data.status) && Date.now() - since > STALE_MS }
}

function parseDraft(value: FormDataEntryValue | null): ReviewDraft | null {
  if (typeof value !== 'string') return null
  try {
    const parsed = reviewDraftSchema.safeParse(JSON.parse(value))
    return parsed.success ? parsed.data : null
  } catch {
    return null
  }
}

// useActionState passes (prev, formData) after the bound id
export async function applyMenuImport(importId: string, _prev: FormState, form: FormData): Promise<FormState> {
  const staff = await requireStaff(['manager'])
  const id = parseId(importId)
  if (!id) return { error: IMPORT_NOT_FOUND }
  const draft = parseDraft(form.get('draft'))
  if (!draft) return { error: DRAFT_UNREADABLE }

  const supabase = await createClient()
  const { data: categories, error: readError } = await supabase
    .from('menu_categories')
    .select('id')
    .eq('restaurant_id', staff.restaurantId)
  if (readError) return { error: fail('read categories', readError) }
  const built = toApplyPayload(draft, categories.map((category) => category.id))
  if (!built.ok) return { error: fixLinesMessage(built.issues.length) }

  const { data, error } = await supabase.rpc('apply_menu_import', { p_import_id: id, p_payload: built.payload })
  if (error) return { error: importRpcError(error) ?? fail('apply menu import', error) }
  const applied = appliedSchema.safeParse(data)
  if (applied.success) await removeImages(supabase, applied.data.imagePaths)
  revalidatePath(MENU)
  redirect(`${IMPORT}/${id}`)
}

// useActionState passes (prev, formData) after the bound id; both are unused here
/* eslint-disable-next-line @typescript-eslint/no-unused-vars */
export async function discardMenuImport(importId: string, _prev: FormState, _form: FormData): Promise<FormState> {
  await requireStaff(['manager'])
  const id = parseId(importId)
  if (!id) return { error: IMPORT_NOT_FOUND }
  const supabase = await createClient()
  const { data, error } = await supabase.rpc('discard_menu_import', { p_import_id: id })
  if (error) return { error: importRpcError(error) ?? fail('discard menu import', error) }
  await removeImages(supabase, data ?? [])
  redirect(IMPORT)
}
```

- [ ] **Step 6: Run the tests to make sure they pass**

Run: `npx vitest run tests/unit/import-storage.test.ts tests/unit/menu-import-run.test.ts tests/unit/menu-import-actions.test.ts && npx tsc --noEmit && npm run lint`
Expected: PASS — `import-storage` 3 tests, `menu-import-run` 9 tests, `menu-import-actions` 16 tests; no type or lint errors. (If `tsc` says `p_result` does not accept `ReviewDraft`, check that Task 1 regenerated the types after the push: the generated argument is `Json`, and the draft's plain object types are assignable to it.)

- [ ] **Step 7: Check the service-role call sites**

Run: `grep -rln "createAdminClient" src | sort`
Expected: Plan 6's list (Task 15, Step 5 of its plan) plus `src/lib/ai/run-import.ts`.

- [ ] **Step 8: Commit**

```bash
git add src/lib/images.ts src/lib/storage.ts src/lib/ai/run-import.ts src/app/app/menu/import/actions.ts tests/unit/import-storage.test.ts tests/unit/menu-import-run.test.ts tests/unit/menu-import-actions.test.ts
git commit -m "feat: menu import actions: one-photo uploads, start with the reader in after(), status polling, apply and discard" -m "Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
```

---

### Task 7: "Import from photo" — the upload page, the progress page and the first e2e

Managers reach the import from the Menu page (only while Servdeck's switch is on), see their monthly allowance and recent imports, upload photos with the same 4 MB browser guard as dish photos, and land on a page that says "Reading your menu…" and checks every 3 seconds until the draft is ready. The e2e spec runs against the canned reader only.

**Files:**
- Modify: `src/app/app/menu/page.tsx` (link), `playwright.config.ts` (canned reader for the dev server), `e2e/admin-helpers.ts` (+ `setRestaurantAiImport`)
- Create: `src/app/app/menu/import/page.tsx`, `src/app/app/menu/import/upload-form.tsx`, `src/app/app/menu/import/[id]/page.tsx`, `src/app/app/menu/import/[id]/import-progress.tsx`
- Test: `e2e/menu-import.spec.ts`

**Interfaces:**
- Consumes: `uploadImportPhoto`, `removeImportPhotos`, `startMenuImport`, `pollMenuImport` (Task 6); `aiConfig` (Task 5); `importQuotaSchema`, `statusChip`, `importErrorMessage`, `isWorking`, `dishCountText`, `addedMessage`, `AI_NOT_SET_UP`, `MAX_IMPORT_PHOTOS`, `NO_PHOTOS`, `TOO_MANY_PHOTOS`, `POLL_MS` (Task 3); `reviewDraftSchema`, `countDishes` (Task 3); `AI_IMPORT_DISABLED_MESSAGE`, `aiImportLimitMessage` (Task 3); `useImageSizeGuard`, `Field`, `FormMessage`; e2e `signUpManager`, `addCategory`, `TINY_PNG` (`e2e/helpers.ts`), Plan 6's `serviceClient()` in `e2e/admin-helpers.ts`.
- Produces:
  - `/app/menu/import` (`maxDuration = 300`): heading **Import from photo**, `data-ai-mode` = `claude | fake | off` on the page section, form **Upload menu photos** (file input **Menu photos**, button **Read my menu**) or a blocking sentence (switch off → `AI_IMPORT_DISABLED_MESSAGE`, no key → `AI_NOT_SET_UP`, limit used → `aiImportLimitMessage(limit)`), "n of m imports used this month", table **Recent imports** (Started, By, Status chip, Dishes added, link `Open import from <date>`). Redirects to the running import if there is one.
  - `/app/menu/import/[id]`: working → region **Import progress** with `role="status"` **Reading your menu…**; failed → the stored code's sentence + link **Try again**; ready → heading **Check your menu**, `dishCountText(...)`, the reader's notes (Task 8 adds the editor below); applied → `addedMessage(n)` + link **Open the menu**; discarded → "This import was discarded." + link **Import another menu**.
  - `ImportProgress({ importId })` (client).
  - Menu page link **Import from photo** (only when `restaurants.ai_import_enabled`).
  - `e2e/admin-helpers.ts`: `setRestaurantAiImport(restaurantName: string, settings: { enabled: boolean; perMonth?: number }): Promise<void>`.

- [ ] **Step 1: Let Playwright start the dev server with the canned reader**

In `playwright.config.ts`, add `env` to `webServer` (keep everything else):

```ts
  webServer: {
    command: 'npm run dev',
    url: 'http://localhost:3000',
    reuseExistingServer: true,
    timeout: 120_000,
    // AI menu import reads a canned menu in tests; the real Claude API is never called (src/lib/ai/config.ts).
    env: { SERVDECK_FAKE_AI: '1' },
  },
```

A dev server that is already running is reused as it is; the import spec checks `data-ai-mode="fake"` before uploading, so with the real reader it stops instead of calling Claude. Start a dev server for e2e with `SERVDECK_FAKE_AI=1 npm run dev`.

- [ ] **Step 2: Add the e2e helper for Servdeck's switch and limit**

Append to `e2e/admin-helpers.ts` (it already loads `.env.local` and defines `serviceClient()`):

```ts
/** Plan 5 e2e: sets a test restaurant's AI-import switch (and monthly limit) directly, as an admin would. */
export async function setRestaurantAiImport(restaurantName: string, settings: { enabled: boolean; perMonth?: number }) {
  const update: { ai_import_enabled: boolean; ai_imports_per_month?: number } = { ai_import_enabled: settings.enabled }
  if (settings.perMonth !== undefined) update.ai_imports_per_month = settings.perMonth
  const { data, error } = await serviceClient().from('restaurants').update(update).eq('name', restaurantName).select('id')
  if (error) throw error
  if (data.length !== 1) throw new Error(`expected one restaurant named ${restaurantName}, found ${data.length}`)
}
```

- [ ] **Step 3: Write the failing e2e spec**

`e2e/menu-import.spec.ts`:

```ts
import { test, expect, type BrowserContext, type Page } from '@playwright/test'
import { TINY_PNG, addCategory, signUpManager } from './helpers'
import { setRestaurantAiImport } from './admin-helpers'

// AI menu import with the canned reader (SERVDECK_FAKE_AI=1, set by playwright.config.ts for the dev server it
// starts). The real Claude API is never called from tests. One restaurant for the whole file.
test.describe.configure({ mode: 'serial' })
test.setTimeout(120_000)

const NAME = `Import Cafe ${Date.now()}`
let managerContext: BrowserContext
let manager: Page

test.beforeAll(async ({ browser }) => {
  test.setTimeout(120_000)
  managerContext = await browser.newContext()
  manager = await managerContext.newPage()
  await signUpManager(manager, NAME)
  // New restaurants copy the platform defaults (Plan 6); pin the two this spec relies on.
  await setRestaurantAiImport(NAME, { enabled: true, perMonth: 5 })
  await addCategory(manager, 'Drinks', 'পানীয়')
})

test.afterAll(async () => {
  await managerContext.close()
})

test('a manager imports a menu from a photo and reviews what was read', async () => {
  await manager.goto('/app/menu')
  await manager.getByRole('link', { name: 'Import from photo', exact: true }).click()
  await expect(manager).toHaveURL(/\/app\/menu\/import$/)
  // Never run this spec against the real reader.
  await expect(manager.locator('[data-ai-mode]')).toHaveAttribute('data-ai-mode', 'fake')
  await expect(manager.getByText('0 of 5 imports used this month')).toBeVisible()

  const upload = manager.getByRole('form', { name: 'Upload menu photos' })
  await upload.getByLabel('Menu photos').setInputFiles([{ name: 'menu-page-1.png', mimeType: 'image/png', buffer: TINY_PNG }])
  await upload.getByRole('button', { name: 'Read my menu', exact: true }).click()

  await expect(manager).toHaveURL(/\/app\/menu\/import\/[0-9a-f-]{36}$/)
  await expect(manager.getByRole('region', { name: 'Import progress' }).getByRole('status')).toHaveText('Reading your menu…')
  await expect(manager.getByRole('heading', { name: 'Check your menu', level: 1 })).toBeVisible({ timeout: 30_000 })
  await expect(manager.getByText('4 dishes in 2 categories')).toBeVisible()
  await expect(manager.getByRole('region', { name: 'Notes from the menu reader' })).toContainText(
    'The bottom of the photo is folded: check the Morog Polao price.',
  )
})

test('turning AI import off for the restaurant hides it', async () => {
  await setRestaurantAiImport(NAME, { enabled: false })
  await manager.goto('/app/menu')
  await expect(manager.getByRole('heading', { name: 'Menu', level: 1 })).toBeVisible()
  await expect(manager.getByRole('link', { name: 'Import from photo' })).toHaveCount(0)
  await manager.goto('/app/menu/import')
  await expect(
    manager.getByText('AI menu import is turned off for this restaurant. Contact Servdeck support to turn it on.'),
  ).toBeVisible()
  await expect(manager.getByRole('form', { name: 'Upload menu photos' })).toHaveCount(0)
})

test('the monthly limit stops a new import', async () => {
  await setRestaurantAiImport(NAME, { enabled: true, perMonth: 1 })
  await manager.goto('/app/menu/import')
  await expect(
    manager.getByText(
      "Your plan allows 1 AI menu import a month, and this month's are used up. Add dishes by hand, or contact Servdeck support for more.",
    ),
  ).toBeVisible()
  await expect(manager.getByRole('form', { name: 'Upload menu photos' })).toHaveCount(0)
  // The header row and the one import made above.
  await expect(manager.getByRole('table', { name: 'Recent imports' }).getByRole('row')).toHaveCount(2)
})
```

- [ ] **Step 4: Run it to make sure it fails**

Run: `npm run test:e2e -- e2e/menu-import.spec.ts --workers=1`
Expected: FAIL — the first test cannot find the link "Import from photo".

- [ ] **Step 5: Link the import from the Menu page**

In `src/app/app/menu/page.tsx`:
- add `import Link from 'next/link'`;
- add a fourth query to the `Promise.all` and name it:

```ts
  const [categories, dishes, groups, restaurant] = await Promise.all([
    // … the three existing queries, unchanged …
    supabase.from('restaurants').select('ai_import_enabled').eq('id', staff.restaurantId).single(),
  ])
```

- after the existing `if (groups.error) throw groups.error` add `if (restaurant.error) throw restaurant.error`;
- replace the page header block

```tsx
      <div>
        <h1 className="page-title">Menu</h1>
        <p className="mt-1 text-sm text-neutral-500">
          Customers see categories and dishes in this order. Add a Bangla name to show it when a customer switches
          to বাংলা.
        </p>
      </div>
```

with

```tsx
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h1 className="page-title">Menu</h1>
          <p className="mt-1 text-sm text-neutral-500">
            Customers see categories and dishes in this order. Add a Bangla name to show it when a customer switches
            to বাংলা.
          </p>
        </div>
        {restaurant.data.ai_import_enabled && (
          <Link href="/app/menu/import" className="btn-secondary">
            Import from photo
          </Link>
        )}
      </div>
```

- [ ] **Step 6: Write the upload page and form**

`src/app/app/menu/import/page.tsx`:

```tsx
import Link from 'next/link'
import { redirect } from 'next/navigation'
import { aiConfig } from '@/lib/ai/config'
import { requireStaff } from '@/lib/auth/staff'
import { AI_IMPORT_DISABLED_MESSAGE, aiImportLimitMessage } from '@/lib/limits'
import { AI_NOT_SET_UP, importQuotaSchema, statusChip } from '@/lib/menu-import/status'
import { createClient } from '@/lib/supabase/server'
import { UploadForm } from './upload-form'

// startMenuImport (called from this page) reads the menu with after(), which runs within this page's time limit:
// one Claude request (timeout 270 s) fits in 300 s.
export const maxDuration = 300

const STARTED = new Intl.DateTimeFormat('en-GB', {
  timeZone: 'Asia/Dhaka',
  day: 'numeric',
  month: 'short',
  hour: '2-digit',
  minute: '2-digit',
})

export default async function MenuImportPage() {
  const staff = await requireStaff(['manager'])
  const supabase = await createClient()
  const [quota, recent] = await Promise.all([
    supabase.rpc('get_menu_import_quota', { p_restaurant_id: staff.restaurantId }),
    supabase
      .from('menu_imports')
      .select('id, status, created_at, created_by_name, dishes_added')
      .eq('restaurant_id', staff.restaurantId)
      .order('created_at', { ascending: false })
      .limit(5),
  ])
  if (quota.error) throw quota.error
  if (recent.error) throw recent.error
  const q = importQuotaSchema.parse(quota.data)
  if (q.activeId) redirect(`/app/menu/import/${q.activeId}`)

  const mode = aiConfig()?.mode ?? 'off'
  const blocked = !q.enabled
    ? AI_IMPORT_DISABLED_MESSAGE
    : mode === 'off'
      ? AI_NOT_SET_UP
      : q.used >= q.limit
        ? aiImportLimitMessage(q.limit)
        : null

  return (
    <section className="max-w-3xl space-y-6" data-ai-mode={mode}>
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h1 className="page-title">Import from photo</h1>
          <p className="mt-1 text-sm text-neutral-500">
            Upload photos of your printed menu. We read the dishes and prices, then you check everything before it
            goes on your menu.
          </p>
        </div>
        <Link href="/app/menu" className="btn-secondary">
          Back to menu
        </Link>
      </div>

      {blocked ? <p className="card p-4 text-neutral-700 sm:p-6">{blocked}</p> : <UploadForm />}
      {q.enabled && (
        <p className="text-sm text-neutral-500 tabular-nums">
          {q.used} of {q.limit} imports used this month
        </p>
      )}

      {recent.data.length > 0 && (
        <section aria-label="Recent imports" className="card overflow-x-auto">
          <h2 className="px-4 pt-4 text-base font-semibold sm:px-6 sm:pt-6">Recent imports</h2>
          <table aria-label="Recent imports" className="mt-3 w-full text-left text-sm">
            <thead>
              <tr className="bg-mist text-xs font-semibold uppercase tracking-wide text-neutral-600">
                <th className="px-4 py-3">Started</th>
                <th className="px-4 py-3">By</th>
                <th className="px-4 py-3">Status</th>
                <th className="px-4 py-3">Dishes added</th>
                <th className="px-4 py-3">
                  <span className="sr-only">Open</span>
                </th>
              </tr>
            </thead>
            <tbody className="divide-y divide-line">
              {recent.data.map((row) => {
                const chip = statusChip(row.status)
                const started = STARTED.format(new Date(row.created_at))
                return (
                  <tr key={row.id}>
                    <td className="px-4 py-3 tabular-nums">{started}</td>
                    <td className="px-4 py-3">{row.created_by_name}</td>
                    <td className="px-4 py-3">
                      <span className={`chip ${chip.tone}`}>{chip.label}</span>
                    </td>
                    <td className="px-4 py-3 tabular-nums">{row.dishes_added ?? '—'}</td>
                    <td className="px-4 py-3">
                      <Link
                        href={`/app/menu/import/${row.id}`}
                        aria-label={`Open import from ${started}`}
                        className="font-medium text-brand hover:underline">
                        Open
                      </Link>
                    </td>
                  </tr>
                )
              })}
            </tbody>
          </table>
        </section>
      )}
    </section>
  )
}
```

`src/app/app/menu/import/upload-form.tsx`:

```tsx
'use client'

import { useState, useTransition, type FormEvent } from 'react'
import { Field } from '@/components/field'
import { FormMessage } from '@/components/form-message'
import { useImageSizeGuard } from '@/components/use-image-size-guard'
import { MAX_IMPORT_PHOTOS, NO_PHOTOS, TOO_MANY_PHOTOS } from '@/lib/menu-import/status'
import { removeImportPhotos, startMenuImport, uploadImportPhoto } from './actions'

/**
 * Sends the photos one by one (each request stays under Vercel's 4.5 MB body limit), then starts the import;
 * startMenuImport redirects to the import's progress page.
 */
export function UploadForm() {
  const guard = useImageSizeGuard()
  const [error, setError] = useState<string | undefined>()
  const [progress, setProgress] = useState<string | undefined>()
  const [pending, startTransition] = useTransition()

  function onSubmit(event: FormEvent<HTMLFormElement>) {
    guard.onSubmit(event)
    if (event.defaultPrevented) return
    event.preventDefault()
    const input = event.currentTarget.querySelector<HTMLInputElement>('input[type="file"]')
    const files = Array.from(input?.files ?? [])
    if (files.length === 0 || files.length > MAX_IMPORT_PHOTOS) {
      setError(files.length === 0 ? NO_PHOTOS : TOO_MANY_PHOTOS)
      return
    }
    setError(undefined)
    startTransition(async () => {
      const paths: string[] = []
      for (const [index, file] of files.entries()) {
        setProgress(`Uploading photo ${index + 1} of ${files.length}…`)
        const data = new FormData()
        data.set('photo', file)
        const uploaded = await uploadImportPhoto(data)
        if ('error' in uploaded) {
          await removeImportPhotos(paths)
          setProgress(undefined)
          setError(uploaded.error)
          return
        }
        paths.push(uploaded.path)
      }
      setProgress('Starting the menu reader…')
      // On success the action redirects, so a result only comes back when it was refused.
      const result = await startMenuImport(paths)
      setProgress(undefined)
      if (result?.error) setError(result.error)
    })
  }

  return (
    <section aria-label="Upload" className="card space-y-4 p-4 sm:p-6">
      <form aria-label="Upload menu photos" onSubmit={onSubmit} className="space-y-4">
        <Field
          label="Menu photos"
          name="photos"
          type="file"
          multiple
          accept="image/jpeg,image/png,image/webp"
          className="text-sm"
          {...guard.inputProps}
        />
        <p className="text-sm text-neutral-500">
          1 to 5 photos, JPEG, PNG or WebP, up to 4 MB each. Take them straight on, in good light, one page per photo.
        </p>
        <button disabled={pending} className="btn-action">
          Read my menu
        </button>
      </form>
      {progress && (
        <p role="status" className="text-sm text-neutral-600">
          {progress}
        </p>
      )}
      <FormMessage state={{ error: guard.error ?? error }} />
    </section>
  )
}
```

- [ ] **Step 7: Write the import page and the progress poller**

`src/app/app/menu/import/[id]/import-progress.tsx`:

```tsx
'use client'

import Link from 'next/link'
import { useRouter } from 'next/navigation'
import { useEffect, useState } from 'react'
import { POLL_MS, isWorking } from '@/lib/menu-import/status'
import { pollMenuImport } from '../actions'

/**
 * "Reading your menu…": checks the import every 3 s while the page is visible (customer-style polling, no Realtime)
 * and refreshes the page once the reader is done. Stops after 10 minutes without an answer.
 */
export function ImportProgress({ importId }: { importId: string }) {
  const router = useRouter()
  const [trouble, setTrouble] = useState(false)
  const [stuck, setStuck] = useState(false)

  useEffect(() => {
    let cancelled = false
    let inFlight = false
    let timer: ReturnType<typeof setTimeout> | undefined

    async function poll() {
      if (cancelled || inFlight || document.visibilityState === 'hidden') return
      inFlight = true
      clearTimeout(timer)
      try {
        const answer = await pollMenuImport(importId)
        if (cancelled) return
        setTrouble(false)
        if (answer?.stale) {
          setStuck(true)
          return
        }
        if (!answer || !isWorking(answer.status)) {
          router.refresh()
          return
        }
      } catch {
        if (!cancelled) setTrouble(true)
      } finally {
        inFlight = false
      }
      if (!cancelled) timer = setTimeout(() => void poll(), POLL_MS)
    }

    timer = setTimeout(() => void poll(), POLL_MS)
    const onVisible = () => {
      if (document.visibilityState === 'visible') void poll()
    }
    document.addEventListener('visibilitychange', onVisible)
    return () => {
      cancelled = true
      clearTimeout(timer)
      document.removeEventListener('visibilitychange', onVisible)
    }
  }, [importId, router])

  return (
    <section aria-label="Import progress" className="card space-y-2 p-4 sm:p-6">
      <p role="status" className="text-base font-semibold text-ink">
        {stuck ? 'Reading your menu took too long.' : 'Reading your menu…'}
      </p>
      {stuck ? (
        <Link href="/app/menu/import" className="btn-secondary">
          Start again
        </Link>
      ) : (
        <p className="text-sm text-neutral-500">
          This usually takes 20 to 60 seconds. You can leave this page; the import keeps going.
        </p>
      )}
      {trouble && !stuck && <p className="text-sm text-amber-800">Couldn&apos;t check on the import. Trying again…</p>}
    </section>
  )
}
```

`src/app/app/menu/import/[id]/page.tsx`:

```tsx
import Link from 'next/link'
import { notFound } from 'next/navigation'
import { parseId } from '@/lib/actions'
import { requireStaff } from '@/lib/auth/staff'
import { countDishes, reviewDraftSchema } from '@/lib/menu-import/draft'
import { addedMessage, dishCountText, importErrorMessage, isWorking } from '@/lib/menu-import/status'
import { createClient } from '@/lib/supabase/server'
import { ImportProgress } from './import-progress'

function Header({ title, children }: { title: string; children?: React.ReactNode }) {
  return (
    <div className="flex flex-wrap items-start justify-between gap-3">
      <div>
        <h1 className="page-title">{title}</h1>
        {children}
      </div>
      <Link href="/app/menu" className="btn-secondary">
        Back to menu
      </Link>
    </div>
  )
}

export default async function MenuImportStatusPage({ params }: { params: Promise<{ id: string }> }) {
  const staff = await requireStaff(['manager'])
  const id = parseId((await params).id)
  if (!id) notFound()

  const supabase = await createClient()
  const found = await supabase
    .from('menu_imports')
    .select('id, status, result, error, dishes_added')
    .eq('id', id)
    .eq('restaurant_id', staff.restaurantId)
    .maybeSingle()
  if (found.error) throw found.error
  const record = found.data
  if (!record) notFound()

  if (isWorking(record.status)) {
    return (
      <section className="max-w-3xl space-y-6">
        <Header title="Import from photo" />
        <ImportProgress importId={record.id} />
      </section>
    )
  }

  if (record.status === 'applied' || record.status === 'discarded') {
    return (
      <section className="max-w-3xl space-y-6">
        <Header title="Import from photo" />
        <div className="card space-y-3 p-4 sm:p-6">
          <p className="text-base font-semibold text-ink">
            {record.status === 'applied' ? addedMessage(record.dishes_added ?? 0) : 'This import was discarded.'}
          </p>
          <Link href={record.status === 'applied' ? '/app/menu' : '/app/menu/import'} className="btn-secondary">
            {record.status === 'applied' ? 'Open the menu' : 'Import another menu'}
          </Link>
        </div>
      </section>
    )
  }

  const draft = record.status === 'ready' ? reviewDraftSchema.safeParse(record.result) : null
  if (!draft?.success) {
    return (
      <section className="max-w-3xl space-y-6">
        <Header title="Import from photo" />
        <div className="card space-y-3 p-4 sm:p-6">
          <p className="text-base font-semibold text-ink">{importErrorMessage(record.error)}</p>
          <Link href="/app/menu/import" className="btn-secondary">
            Try again
          </Link>
        </div>
      </section>
    )
  }

  return (
    <section className="max-w-4xl space-y-6">
      <Header title="Check your menu">
        <p className="mt-1 text-sm text-neutral-500">
          {dishCountText(countDishes(draft.data), draft.data.categories.length)}. Nothing goes on your menu until you
          choose Add to menu.
        </p>
      </Header>
      {draft.data.notes.length > 0 && (
        <section aria-label="Notes from the menu reader" className="card p-4 sm:p-6">
          <h2 className="text-base font-semibold">Notes from the menu reader</h2>
          <ul className="mt-2 list-disc space-y-1 pl-5 text-sm text-neutral-700">
            {draft.data.notes.map((note) => (
              <li key={note}>{note}</li>
            ))}
          </ul>
        </section>
      )}
    </section>
  )
}
```

- [ ] **Step 8: Run the spec, the unit tests and the checks**

Run: `npm run test:e2e -- e2e/menu-import.spec.ts --workers=1 && npm test && npx tsc --noEmit && npm run lint`
Expected: 3 e2e tests PASS; unit tests unchanged and passing; no type or lint errors.

- [ ] **Step 9: Commit**

```bash
git add playwright.config.ts e2e/admin-helpers.ts e2e/menu-import.spec.ts src/app/app/menu/page.tsx src/app/app/menu/import
git commit -m "feat: Import from photo: upload page with the plan's allowance, progress page polling every 3 s, canned reader in e2e" -m "Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
```

---

### Task 8: The review screen — edit everything, fix flagged prices, add to the menu in one call

The ready import becomes one editable document: every name, description, price, option group and option, with "Auto-translated" marks on text the reader wrote itself, amber flags on prices that need a person, a choice of which category each section goes into, and buttons to drop lines or whole sections. "Add to menu" stays disabled until every line passes the menu forms' rules, then runs `apply_menu_import` once.

**Files:**
- Create: `src/app/app/menu/import/[id]/review-editor.tsx`
- Modify: `src/app/app/menu/import/[id]/page.tsx` (load the restaurant's categories, render the editor)
- Modify: `e2e/menu-import.spec.ts` (the first test goes all the way to the menu)

**Interfaces:**
- Consumes: `applyMenuImport`, `discardMenuImport` (Task 6); `toApplyPayload`, `DraftIssue` (Task 4); every edit helper and `withDefaultTargets` (Task 4); `countFlags`, `NEW_CATEGORY`, draft types (Task 3); `flagsMessage`, `fixLinesMessage`, `readyMessage` (Task 3); `ConfirmSubmit`, `FormMessage`.
- Produces: `ReviewEditor({ importId: string; initial: ReviewDraft; categories: { id: string; nameEn: string }[] })` (client). Accessible structure the e2e uses: region **Imported category <name>** (select **Add to** with "A new category" and "<name> (on your menu)", fields **Category name in English/Bangla**, button `Remove category: <name>`), article **Dish <name>** (fields **Name in English**, **Name in Bangla**, **Description in English**, **Description in Bangla**, **Price (৳)**, button `Price is right: <name>` when unsure, button `Remove dish: <name>`), group **Option group <name>** (**Group name in English/Bangla**, **Minimum choices**, **Maximum choices**, `Remove group: <name>`), group **Option <name>** (**Option name in English/Bangla**, **Extra price (৳)**, `Price is right: <name>`, `Remove option: <name>`), chip **Auto-translated**, region **Add to menu** with the summary, button **Add to menu** and button **Discard import**.

- [ ] **Step 1: Extend the e2e spec to the menu (failing)**

In `e2e/menu-import.spec.ts`, replace the whole first test with:

```ts
test('a manager imports a menu from a photo, fixes the flagged prices and adds it to the menu', async () => {
  await manager.goto('/app/menu')
  await manager.getByRole('link', { name: 'Import from photo', exact: true }).click()
  await expect(manager).toHaveURL(/\/app\/menu\/import$/)
  // Never run this spec against the real reader.
  await expect(manager.locator('[data-ai-mode]')).toHaveAttribute('data-ai-mode', 'fake')
  await expect(manager.getByText('0 of 5 imports used this month')).toBeVisible()

  const upload = manager.getByRole('form', { name: 'Upload menu photos' })
  await upload.getByLabel('Menu photos').setInputFiles([{ name: 'menu-page-1.png', mimeType: 'image/png', buffer: TINY_PNG }])
  await upload.getByRole('button', { name: 'Read my menu', exact: true }).click()

  await expect(manager).toHaveURL(/\/app\/menu\/import\/[0-9a-f-]{36}$/)
  await expect(manager.getByRole('region', { name: 'Import progress' }).getByRole('status')).toHaveText('Reading your menu…')
  await expect(manager.getByRole('heading', { name: 'Check your menu', level: 1 })).toBeVisible({ timeout: 30_000 })
  await expect(manager.getByText('4 dishes in 2 categories')).toBeVisible()
  await expect(manager.getByRole('region', { name: 'Notes from the menu reader' })).toContainText(
    'The bottom of the photo is folded: check the Morog Polao price.',
  )

  // Two prices need a person before anything can be added.
  const add = manager.getByRole('region', { name: 'Add to menu' })
  await expect(add.getByText('2 prices need checking')).toBeVisible()
  await expect(add.getByRole('button', { name: 'Add to menu', exact: true })).toBeDisabled()

  // What was read clearly is filled in; text the reader wrote itself is marked.
  const kacchi = manager.getByRole('article', { name: 'Dish Kacchi Biryani' })
  await expect(kacchi.getByLabel('Price (৳)', { exact: true })).toHaveValue('350')
  await expect(kacchi.getByLabel('Name in Bangla', { exact: true })).toHaveValue('কাচ্চি বিরিয়ানি')
  await expect(kacchi.getByText('Auto-translated').first()).toBeVisible()
  const size = kacchi.getByRole('group', { name: 'Option group Size' })
  await expect(size.getByRole('group', { name: 'Option Full' }).getByLabel('Extra price (৳)', { exact: true })).toHaveValue('300')

  // The unreadable price is empty and must be typed; the unsure one is confirmed.
  const polao = manager.getByRole('article', { name: 'Dish Morog Polao' })
  await expect(polao.getByLabel('Price (৳)', { exact: true })).toHaveValue('')
  await expect(polao.getByText('Enter the price of Morog Polao')).toBeVisible()
  await polao.getByLabel('Price (৳)', { exact: true }).fill('220')
  await expect(polao.getByText('Enter the price of Morog Polao')).toHaveCount(0)

  // Drinks merges into the restaurant's own Drinks category by default.
  const drinks = manager.getByRole('region', { name: 'Imported category Drinks' })
  await expect(drinks.getByLabel('Add to')).toHaveValue(/^[0-9a-f-]{36}$/)
  await drinks.getByRole('button', { name: 'Price is right: Lemon Mint', exact: true }).click()

  await expect(
    add.getByText('4 dishes are ready to add. Imported dishes go on the menu as available, without photos.'),
  ).toBeVisible()
  await add.getByRole('button', { name: 'Add to menu', exact: true }).click()
  await expect(manager.getByText('Added 4 dishes to your menu.')).toBeVisible()

  await manager.getByRole('link', { name: 'Open the menu', exact: true }).click()
  await expect(manager).toHaveURL(/\/app\/menu$/)
  const biryani = manager.getByRole('region', { name: 'Category Biryani', exact: true })
  const kacchiRow = biryani.getByRole('row', { name: /Kacchi Biryani/ })
  await expect(kacchiRow).toContainText('৳ 350')
  await expect(kacchiRow).toContainText('Half, Full +৳ 300')
  await expect(kacchiRow).toContainText('Available today')
  await expect(biryani.getByRole('row', { name: /Morog Polao/ })).toContainText('৳ 220')
  const menuDrinks = manager.getByRole('region', { name: 'Category Drinks', exact: true })
  await expect(menuDrinks).toHaveCount(1)
  await expect(menuDrinks.getByRole('rowheader')).toHaveText(['Borhani', 'Lemon Mint'])
})
```

Run: `npm run test:e2e -- e2e/menu-import.spec.ts --workers=1`
Expected: FAIL — the first test cannot find the region "Add to menu" (the other two still pass).

- [ ] **Step 2: Write the review editor**

`src/app/app/menu/import/[id]/review-editor.tsx`:

```tsx
'use client'

import { useActionState, useMemo, useState } from 'react'
import { ConfirmSubmit } from '@/components/confirm-submit'
import { FormMessage } from '@/components/form-message'
import type { FormState } from '@/lib/forms'
import { toApplyPayload, type DraftIssue } from '@/lib/menu-import/apply'
import {
  NEW_CATEGORY,
  countFlags,
  type DraftCategory,
  type DraftDish,
  type DraftGroup,
  type DraftOption,
  type PriceFlag,
  type ReviewDraft,
} from '@/lib/menu-import/draft'
import {
  confirmDishPrice,
  confirmOptionPrice,
  editCategory,
  editDish,
  editGroup,
  editOption,
  removeCategory,
  removeDish,
  removeGroup,
  removeOption,
} from '@/lib/menu-import/edit'
import { fixLinesMessage, flagsMessage, readyMessage } from '@/lib/menu-import/status'
import { applyMenuImport, discardMenuImport } from '../actions'

type ExistingCategory = { id: string; nameEn: string }
type Change = (edit: (draft: ReviewDraft) => ReviewDraft) => void
type Issues = Map<string, string[]>

function byKey(issues: DraftIssue[]): Issues {
  const map: Issues = new Map()
  for (const issue of issues) map.set(issue.key, [...(map.get(issue.key) ?? []), issue.message])
  return map
}

/** The review screen: one draft edited in the browser; "Add to menu" sends it once (apply_menu_import). */
export function ReviewEditor({
  importId,
  initial,
  categories,
}: {
  importId: string
  initial: ReviewDraft
  categories: ExistingCategory[]
}) {
  const [draft, setDraft] = useState(initial)
  const change: Change = (edit) => setDraft((current) => edit(current))
  const built = useMemo(() => toApplyPayload(draft, categories.map((category) => category.id)), [draft, categories])
  const issues = useMemo(() => byKey(built.ok ? [] : built.issues), [built])
  const flags = countFlags(draft)
  const [applied, applyAction, applying] = useActionState<FormState, FormData>(
    applyMenuImport.bind(null, importId),
    {},
  )
  const [discarded, discardAction, discarding] = useActionState<FormState, FormData>(
    discardMenuImport.bind(null, importId),
    {},
  )

  return (
    <div className="space-y-6">
      {draft.categories.map((category) => (
        <CategoryCard key={category.key} category={category} existing={categories} issues={issues} change={change} />
      ))}

      <section aria-label="Add to menu" className="card sticky bottom-4 z-10 space-y-3 p-4 shadow-lg sm:p-6">
        {flags > 0 ? (
          <p className="chip bg-amber-50 text-amber-800">{flagsMessage(flags)}</p>
        ) : built.ok ? (
          <p className="text-sm text-neutral-600">{readyMessage(built.dishes)}</p>
        ) : (
          <p className="text-sm font-medium text-red-700">{fixLinesMessage(built.issues.length)}</p>
        )}
        <Problems messages={issues.get('draft')} />
        <div className="flex flex-wrap items-center gap-3">
          <form action={applyAction}>
            <input type="hidden" name="draft" value={JSON.stringify(draft)} />
            <button disabled={!built.ok || applying} className="btn-action">
              Add to menu
            </button>
          </form>
          <form action={discardAction}>
            <ConfirmSubmit
              message="Discard this import? Nothing from it is added to your menu."
              disabled={discarding}
              className="btn-danger">
              Discard import
            </ConfirmSubmit>
          </form>
        </div>
        <FormMessage state={applied} />
        <FormMessage state={discarded} />
      </section>
    </div>
  )
}

function CategoryCard({
  category,
  existing,
  issues,
  change,
}: {
  category: DraftCategory
  existing: ExistingCategory[]
  issues: Issues
  change: Change
}) {
  const name = category.nameEn || category.nameBn || 'Untitled category'
  const into = existing.find((c) => c.id === category.target)
  return (
    <section aria-label={`Imported category ${name}`} className="card space-y-4 p-4 sm:p-6">
      <div className="flex flex-wrap items-end gap-3">
        <label className="block min-w-56 flex-1">
          <span className="mb-1.5 block text-sm font-medium text-neutral-700">Add to</span>
          <select
            className="input"
            value={category.target}
            onChange={(event) => {
              const target = event.target.value
              change((d) => editCategory(d, category.key, { target }))
            }}>
            <option value={NEW_CATEGORY}>A new category</option>
            {existing.map((c) => (
              <option key={c.id} value={c.id}>
                {c.nameEn} (on your menu)
              </option>
            ))}
          </select>
        </label>
        <button
          type="button"
          aria-label={`Remove category: ${name}`}
          className="btn-secondary"
          onClick={() => change((d) => removeCategory(d, category.key))}>
          Remove category
        </button>
      </div>
      {category.target === NEW_CATEGORY ? (
        <div className="grid gap-3 sm:grid-cols-2">
          <TextInput
            label="Category name in English"
            value={category.nameEn}
            auto={category.auto.includes('nameEn')}
            onChange={(nameEn) => change((d) => editCategory(d, category.key, { nameEn }))}
          />
          <TextInput
            label="Category name in Bangla"
            lang="bn"
            value={category.nameBn}
            auto={category.auto.includes('nameBn')}
            onChange={(nameBn) => change((d) => editCategory(d, category.key, { nameBn }))}
          />
        </div>
      ) : (
        <p className="text-sm text-neutral-600">
          These dishes go into {into?.nameEn ?? 'the category you picked'}, after its own dishes.
        </p>
      )}
      <Problems messages={issues.get(category.key)} />
      <div className="space-y-4">
        {category.dishes.map((dish) => (
          <DishCard key={dish.key} dish={dish} issues={issues} change={change} />
        ))}
      </div>
    </section>
  )
}

function DishCard({ dish, issues, change }: { dish: DraftDish; issues: Issues; change: Change }) {
  const name = dish.nameEn || dish.nameBn || 'Untitled dish'
  const edit = (patch: Parameters<typeof editDish>[2]) => change((d) => editDish(d, dish.key, patch))
  return (
    <article
      aria-label={`Dish ${name}`}
      className={`space-y-3 rounded-lg border border-line p-4 ${dish.flag ? 'border-l-4 border-l-amber-500' : ''}`}>
      {dish.flag && <p className="chip bg-amber-50 text-amber-800">Price needs checking</p>}
      <div className="grid gap-3 sm:grid-cols-2">
        <TextInput label="Name in English" value={dish.nameEn} auto={dish.auto.includes('nameEn')} onChange={(nameEn) => edit({ nameEn })} />
        <TextInput
          label="Name in Bangla"
          lang="bn"
          value={dish.nameBn}
          auto={dish.auto.includes('nameBn')}
          onChange={(nameBn) => edit({ nameBn })}
        />
        <TextInput
          label="Description in English"
          multiline
          value={dish.descriptionEn}
          auto={dish.auto.includes('descriptionEn')}
          onChange={(descriptionEn) => edit({ descriptionEn })}
        />
        <TextInput
          label="Description in Bangla"
          lang="bn"
          multiline
          value={dish.descriptionBn}
          auto={dish.auto.includes('descriptionBn')}
          onChange={(descriptionBn) => edit({ descriptionBn })}
        />
      </div>
      <PriceInput
        label="Price (৳)"
        name={name}
        value={dish.price}
        printed={dish.printed}
        flag={dish.flag}
        onChange={(price) => edit({ price })}
        onConfirm={() => change((d) => confirmDishPrice(d, dish.key))}
      />
      {dish.groups.map((group) => (
        <GroupEditor key={group.key} group={group} issues={issues} change={change} />
      ))}
      <Problems messages={issues.get(dish.key)} />
      <button
        type="button"
        aria-label={`Remove dish: ${name}`}
        className="btn-secondary"
        onClick={() => change((d) => removeDish(d, dish.key))}>
        Remove dish
      </button>
    </article>
  )
}

function GroupEditor({ group, issues, change }: { group: DraftGroup; issues: Issues; change: Change }) {
  const name = group.nameEn || group.nameBn || 'Untitled group'
  const edit = (patch: Parameters<typeof editGroup>[2]) => change((d) => editGroup(d, group.key, patch))
  return (
    <div role="group" aria-label={`Option group ${name}`} className="space-y-3 rounded-lg border border-line bg-paper p-3">
      <div className="grid gap-3 sm:grid-cols-4">
        <TextInput label="Group name in English" value={group.nameEn} auto={group.auto.includes('nameEn')} onChange={(nameEn) => edit({ nameEn })} />
        <TextInput
          label="Group name in Bangla"
          lang="bn"
          value={group.nameBn}
          auto={group.auto.includes('nameBn')}
          onChange={(nameBn) => edit({ nameBn })}
        />
        <NumberInput label="Minimum choices" value={group.minSelect} onChange={(minSelect) => edit({ minSelect })} />
        <NumberInput label="Maximum choices" value={group.maxSelect} onChange={(maxSelect) => edit({ maxSelect })} />
      </div>
      <ul className="space-y-2">
        {group.options.map((option) => (
          <li key={option.key}>
            <OptionRow option={option} issues={issues} change={change} />
          </li>
        ))}
      </ul>
      <Problems messages={issues.get(group.key)} />
      <button
        type="button"
        aria-label={`Remove group: ${name}`}
        className="btn-secondary"
        onClick={() => change((d) => removeGroup(d, group.key))}>
        Remove group
      </button>
    </div>
  )
}

function OptionRow({ option, issues, change }: { option: DraftOption; issues: Issues; change: Change }) {
  const name = option.nameEn || option.nameBn || 'Untitled option'
  const edit = (patch: Parameters<typeof editOption>[2]) => change((d) => editOption(d, option.key, patch))
  return (
    <div
      role="group"
      aria-label={`Option ${name}`}
      className={`space-y-2 rounded-lg border border-line bg-white p-3 ${option.flag ? 'border-l-4 border-l-amber-500' : ''}`}>
      <div className="grid gap-3 sm:grid-cols-2">
        <TextInput label="Option name in English" value={option.nameEn} auto={option.auto.includes('nameEn')} onChange={(nameEn) => edit({ nameEn })} />
        <TextInput
          label="Option name in Bangla"
          lang="bn"
          value={option.nameBn}
          auto={option.auto.includes('nameBn')}
          onChange={(nameBn) => edit({ nameBn })}
        />
      </div>
      <PriceInput
        label="Extra price (৳)"
        name={name}
        value={option.priceDelta}
        printed={option.printed}
        flag={option.flag}
        onChange={(priceDelta) => edit({ priceDelta })}
        onConfirm={() => change((d) => confirmOptionPrice(d, option.key))}
      />
      <Problems messages={issues.get(option.key)} />
      <button
        type="button"
        aria-label={`Remove option: ${name}`}
        className="btn-secondary"
        onClick={() => change((d) => removeOption(d, option.key))}>
        Remove option
      </button>
    </div>
  )
}

function TextInput({
  label,
  value,
  auto,
  lang,
  multiline,
  onChange,
}: {
  label: string
  value: string
  auto: boolean
  lang?: string
  multiline?: boolean
  onChange: (value: string) => void
}) {
  return (
    <div>
      <label className="block">
        <span className="mb-1.5 block text-sm font-medium text-neutral-700">{label}</span>
        {multiline ? (
          <textarea rows={2} className="input" lang={lang} value={value} onChange={(event) => onChange(event.target.value)} />
        ) : (
          <input className="input" lang={lang} value={value} onChange={(event) => onChange(event.target.value)} />
        )}
      </label>
      {auto && <span className="chip mt-1.5 bg-mist text-neutral-700">Auto-translated</span>}
    </div>
  )
}

function NumberInput({ label, value, onChange }: { label: string; value: string; onChange: (value: string) => void }) {
  return (
    <label className="block">
      <span className="mb-1.5 block text-sm font-medium text-neutral-700">{label}</span>
      <input
        type="number"
        min={0}
        max={20}
        className="input tabular-nums"
        value={value}
        onChange={(event) => onChange(event.target.value)}
      />
    </label>
  )
}

function PriceInput({
  label,
  name,
  value,
  printed,
  flag,
  onChange,
  onConfirm,
}: {
  label: string
  name: string
  value: string
  printed: string
  flag: PriceFlag | null
  onChange: (value: string) => void
  onConfirm: () => void
}) {
  return (
    <div className="flex flex-wrap items-end gap-3">
      <label className="block w-40">
        <span className="mb-1.5 block text-sm font-medium text-neutral-700">{label}</span>
        <input
          className="input tabular-nums"
          inputMode="decimal"
          aria-invalid={flag !== null}
          value={value}
          onChange={(event) => onChange(event.target.value)}
        />
      </label>
      {printed && (
        <p className="pb-2 text-sm text-neutral-500">
          On the menu: <span className="tabular-nums">{printed}</span>
        </p>
      )}
      {flag === 'unsure' && (
        <button type="button" aria-label={`Price is right: ${name}`} className="btn-secondary" onClick={onConfirm}>
          Price is right
        </button>
      )}
    </div>
  )
}

function Problems({ messages }: { messages?: string[] }) {
  if (!messages || messages.length === 0) return null
  return (
    <ul className="space-y-1 text-sm font-medium text-red-700">
      {messages.map((message) => (
        <li key={message}>{message}</li>
      ))}
    </ul>
  )
}
```

- [ ] **Step 3: Render the editor on the import page**

Replace `src/app/app/menu/import/[id]/page.tsx` with (the earlier branches are unchanged; the page now also reads the restaurant's categories, in parallel, for merging):

```tsx
import Link from 'next/link'
import { notFound } from 'next/navigation'
import { parseId } from '@/lib/actions'
import { requireStaff } from '@/lib/auth/staff'
import { countDishes, reviewDraftSchema } from '@/lib/menu-import/draft'
import { withDefaultTargets } from '@/lib/menu-import/edit'
import { addedMessage, dishCountText, importErrorMessage, isWorking } from '@/lib/menu-import/status'
import { createClient } from '@/lib/supabase/server'
import { ImportProgress } from './import-progress'
import { ReviewEditor } from './review-editor'

function Header({ title, children }: { title: string; children?: React.ReactNode }) {
  return (
    <div className="flex flex-wrap items-start justify-between gap-3">
      <div>
        <h1 className="page-title">{title}</h1>
        {children}
      </div>
      <Link href="/app/menu" className="btn-secondary">
        Back to menu
      </Link>
    </div>
  )
}

export default async function MenuImportStatusPage({ params }: { params: Promise<{ id: string }> }) {
  const staff = await requireStaff(['manager'])
  const id = parseId((await params).id)
  if (!id) notFound()

  const supabase = await createClient()
  const [found, categories] = await Promise.all([
    supabase
      .from('menu_imports')
      .select('id, status, result, error, dishes_added')
      .eq('id', id)
      .eq('restaurant_id', staff.restaurantId)
      .maybeSingle(),
    supabase
      .from('menu_categories')
      .select('id, name_en')
      .eq('restaurant_id', staff.restaurantId)
      .order('sort')
      .order('created_at')
      .order('id'),
  ])
  if (found.error) throw found.error
  if (categories.error) throw categories.error
  const record = found.data
  if (!record) notFound()

  if (isWorking(record.status)) {
    return (
      <section className="max-w-3xl space-y-6">
        <Header title="Import from photo" />
        <ImportProgress importId={record.id} />
      </section>
    )
  }

  if (record.status === 'applied' || record.status === 'discarded') {
    return (
      <section className="max-w-3xl space-y-6">
        <Header title="Import from photo" />
        <div className="card space-y-3 p-4 sm:p-6">
          <p className="text-base font-semibold text-ink">
            {record.status === 'applied' ? addedMessage(record.dishes_added ?? 0) : 'This import was discarded.'}
          </p>
          <Link href={record.status === 'applied' ? '/app/menu' : '/app/menu/import'} className="btn-secondary">
            {record.status === 'applied' ? 'Open the menu' : 'Import another menu'}
          </Link>
        </div>
      </section>
    )
  }

  const draft = record.status === 'ready' ? reviewDraftSchema.safeParse(record.result) : null
  if (!draft?.success) {
    return (
      <section className="max-w-3xl space-y-6">
        <Header title="Import from photo" />
        <div className="card space-y-3 p-4 sm:p-6">
          <p className="text-base font-semibold text-ink">{importErrorMessage(record.error)}</p>
          <Link href="/app/menu/import" className="btn-secondary">
            Try again
          </Link>
        </div>
      </section>
    )
  }

  const existing = categories.data.map((category) => ({ id: category.id, nameEn: category.name_en }))
  return (
    <section className="max-w-4xl space-y-6">
      <Header title="Check your menu">
        <p className="mt-1 text-sm text-neutral-500">
          {dishCountText(countDishes(draft.data), draft.data.categories.length)}. Nothing goes on your menu until you
          choose Add to menu.
        </p>
      </Header>
      {draft.data.notes.length > 0 && (
        <section aria-label="Notes from the menu reader" className="card p-4 sm:p-6">
          <h2 className="text-base font-semibold">Notes from the menu reader</h2>
          <ul className="mt-2 list-disc space-y-1 pl-5 text-sm text-neutral-700">
            {draft.data.notes.map((note) => (
              <li key={note}>{note}</li>
            ))}
          </ul>
        </section>
      )}
      <ReviewEditor importId={record.id} initial={withDefaultTargets(draft.data, existing)} categories={existing} />
    </section>
  )
}
```

- [ ] **Step 4: Run the spec and the checks**

Run: `npm run test:e2e -- e2e/menu-import.spec.ts --workers=1 && npx tsc --noEmit && npm run lint`
Expected: 3 e2e tests PASS; no type or lint errors.

- [ ] **Step 5: Look at it at phone width**

Run the dev server with the canned reader (`SERVDECK_FAKE_AI=1 npm run dev`), sign in as an e2e manager, start an import and open the review screen at 375 px and at desktop width. Check: no horizontal page scroll (the four-column group row stacks), the "Add to menu" bar stays visible at the bottom without covering the last dish's buttons, amber only on flagged prices, Bangla renders in Noto Sans Bengali. Fix with class names only.

- [ ] **Step 6: Commit**

```bash
git add "src/app/app/menu/import/[id]" e2e/menu-import.spec.ts
git commit -m "feat: menu import review screen: edit every line, fix flagged prices, merge categories, add to the menu in one call" -m "Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
```

---

### Task 9: Admin overview and restaurant detail show real AI-import numbers

Plan 6 stored the switch and the monthly limit and showed "Not available yet" for AI imports. Now the overview counts this month's imports across Servdeck and each restaurant's detail page shows its own count against its limit — with the same counting rule the limit uses.

**Files:**
- Create: `supabase/migrations/20261201000220_admin_ai_imports.sql`
- Create: `supabase/tests/menu_import_admin.test.sql`
- Modify: `src/lib/admin/schemas.ts`, `tests/unit/admin-schemas.test.ts`, `src/app/admin/(panel)/page.tsx`, `src/app/admin/(panel)/restaurants/[id]/page.tsx` (all Plan 6), `src/lib/supabase/database.types.ts` (regenerated)

**Interfaces:**
- Consumes: `public.ai_imports_this_month(uuid)` (Task 1); Plan 6's `admin_overview()` and `admin_restaurant_detail(uuid)` (service role only), `overviewSchema`, `restaurantDetailSchema`, the overview `Stat` and the detail page's "Usage and limits" card.
- Produces: `admin_overview()` → same JSON with `aiImportsThisMonth: int` (all restaurants); `admin_restaurant_detail(p_restaurant_id)` → same JSON plus `aiImportsThisMonth: int` (null for an unknown restaurant, as before); internal `admin_overview_base()`, `admin_restaurant_detail_base(uuid)` (Plan 6's functions, renamed). TypeScript: `Overview['aiImportsThisMonth']: number`, `RestaurantDetail['aiImportsThisMonth']: number`.

- [ ] **Step 1: Write the failing pgTAP file**

`supabase/tests/menu_import_admin.test.sql`:

```sql
begin;
create extension if not exists pgtap with schema extensions;
select plan(7);

-- Fixtures (run as postgres, which bypasses RLS)
insert into auth.users (id, email) values ('e5000000-0000-0000-0000-0000000000a1', 'p5admin-mira@example.com');
insert into public.restaurants (id, name, slug) values
  ('e5e5e5e5-0000-0000-0000-000000000001', 'P5 Admin Alpha', 'p5admin-alpha-test');
insert into public.staff (restaurant_id, user_id, name, role, phone, is_owner) values
  ('e5e5e5e5-0000-0000-0000-000000000001', 'e5000000-0000-0000-0000-0000000000a1', 'Admin Mira', 'manager', null, true);
-- Two imports this month that reached the reader, a busy failure (free) and one from last month.
insert into public.menu_imports (restaurant_id, created_by_name, image_paths, status, result, error, input_tokens, created_at) values
  ('e5e5e5e5-0000-0000-0000-000000000001', 'Admin Mira',
   array['e5e5e5e5-0000-0000-0000-000000000001/imports/e5200000-0000-4000-8000-000000000001.jpg'],
   'applied', '{}', null, 5000, now()),
  ('e5e5e5e5-0000-0000-0000-000000000001', 'Admin Mira',
   array['e5e5e5e5-0000-0000-0000-000000000001/imports/e5200000-0000-4000-8000-000000000002.jpg'],
   'ready', '{}', null, 4000, now()),
  ('e5e5e5e5-0000-0000-0000-000000000001', 'Admin Mira',
   array['e5e5e5e5-0000-0000-0000-000000000001/imports/e5200000-0000-4000-8000-000000000003.jpg'],
   'failed', null, 'busy', null, now()),
  ('e5e5e5e5-0000-0000-0000-000000000001', 'Admin Mira',
   array['e5e5e5e5-0000-0000-0000-000000000001/imports/e5200000-0000-4000-8000-000000000004.jpg'],
   'applied', '{}', null, 5000,
   (date_trunc('month', now() at time zone 'Asia/Dhaka') at time zone 'Asia/Dhaka') - interval '1 day');

select ok(
  not has_function_privilege('service_role', 'public.admin_overview_base()', 'execute')
    and not has_function_privilege('service_role', 'public.admin_restaurant_detail_base(uuid)', 'execute')
    and not has_function_privilege('authenticated', 'public.admin_overview_base()', 'execute')
    and not has_function_privilege('authenticated', 'public.admin_restaurant_detail_base(uuid)', 'execute'),
  'Plan 6''s overview and detail bodies are internal now');
select ok(
  has_function_privilege('service_role', 'public.admin_overview()', 'execute')
    and has_function_privilege('service_role', 'public.admin_restaurant_detail(uuid)', 'execute')
    and not has_function_privilege('authenticated', 'public.admin_overview()', 'execute')
    and not has_function_privilege('authenticated', 'public.admin_restaurant_detail(uuid)', 'execute'),
  'only the server reads the admin screens, as before');

set local role service_role;
set local request.jwt.claims to '{"role":"service_role"}';
select is((public.admin_restaurant_detail('e5e5e5e5-0000-0000-0000-000000000001') ->> 'aiImportsThisMonth')::int, 2,
  'the restaurant detail counts this month''s imports that reached the reader');
select ok(
  (public.admin_restaurant_detail('e5e5e5e5-0000-0000-0000-000000000001') ->> 'name') = 'P5 Admin Alpha'
    and public.admin_restaurant_detail('e5e5e5e5-0000-0000-0000-000000000001') ? 'usage',
  'and keeps everything else it showed');
select is(public.admin_restaurant_detail('e5e5e5e5-0000-0000-0000-0000000000ff'), null::jsonb,
  'an unknown restaurant is still null');
select ok((public.admin_overview() ->> 'aiImportsThisMonth')::int >= 2,
  'the overview counts AI imports this month across Servdeck');
select is(jsonb_array_length(public.admin_overview() -> 'signups'), 30, 'and keeps its other figures');
reset role;

select * from finish();
rollback;
```

- [ ] **Step 2: Run it to make sure it fails**

Run: `npm run test:db`
Expected: `menu_import_admin.test.sql` fails (`function public.admin_overview_base() does not exist`); `RESULT: FAIL`.

- [ ] **Step 3: Write the migration**

`supabase/migrations/20261201000220_admin_ai_imports.sql`:

```sql
-- Servdeck Plan 5: the admin overview and restaurant detail (Plan 6, 20261130000140_admin_read_rpcs.sql) now show
-- AI menu imports this month, counted like the monthly limit (ai_imports_this_month). Plan 6's functions are kept
-- as they are under a new name and wrapped, so their bodies are not copied here.

alter function public.admin_overview() rename to admin_overview_base;
revoke execute on function public.admin_overview_base() from public, anon, authenticated, service_role;

create function public.admin_overview() returns jsonb
language sql stable security definer set search_path = '' as $$
  select public.admin_overview_base() || jsonb_build_object('aiImportsThisMonth', public.ai_imports_this_month(null))
$$;
revoke execute on function public.admin_overview() from public, anon, authenticated;
grant execute on function public.admin_overview() to service_role;

alter function public.admin_restaurant_detail(uuid) rename to admin_restaurant_detail_base;
revoke execute on function public.admin_restaurant_detail_base(uuid) from public, anon, authenticated, service_role;

-- Null for an unknown restaurant, as before.
create function public.admin_restaurant_detail(p_restaurant_id uuid) returns jsonb
language sql stable security definer set search_path = '' as $$
  select x.d || jsonb_build_object('aiImportsThisMonth', public.ai_imports_this_month(p_restaurant_id))
  from (select public.admin_restaurant_detail_base(p_restaurant_id) as d) x
  where x.d is not null
$$;
revoke execute on function public.admin_restaurant_detail(uuid) from public, anon, authenticated;
grant execute on function public.admin_restaurant_detail(uuid) to service_role;
```

- [ ] **Step 4: Apply it, run the database tests and regenerate types**

Run: `npm run db:push && npm run test:db && npm run db:types && npx prettier --write src/lib/supabase/database.types.ts`
Expected: `menu_import_admin.test.sql` 7/7; Plan 6's `admin_read_rpc.test.sql` still 26/26; `RESULT: PASS` (baseline + 64).

- [ ] **Step 5: Update the schema test (failing)**

In `tests/unit/admin-schemas.test.ts` (Plan 6):
- in `OVERVIEW`, change `aiImportsThisMonth: null,` to `aiImportsThisMonth: 3,`;
- in `DETAIL`, add `aiImportsThisMonth: 2,` on the line after its `usage: …` line;
- in the test `reads admin_overview()`, change `expect(overview.aiImportsThisMonth).toBeNull()` to `expect(overview.aiImportsThisMonth).toBe(3)`;
- add this test inside `describe('admin RPC schemas', …)`, after `refuses takings that are not whole poisha`:

```ts
  it("reads this month's AI imports on the overview and the restaurant detail (Plan 5)", () => {
    expect(restaurantDetailSchema.parse(DETAIL).aiImportsThisMonth).toBe(2)
    expect(() => overviewSchema.parse({ ...OVERVIEW, aiImportsThisMonth: null })).toThrow()
  })
```

Run: `npx vitest run tests/unit/admin-schemas.test.ts`
Expected: FAIL — `restaurantDetailSchema.parse(DETAIL).aiImportsThisMonth` is `undefined` and the overview still accepts `null`.

- [ ] **Step 6: Update the schemas and the two pages**

In `src/lib/admin/schemas.ts`:
- in `overviewSchema`, change `aiImportsThisMonth: count.nullable(),` to `aiImportsThisMonth: count,`;
- in `restaurantDetailSchema`, add `aiImportsThisMonth: count,` on the line after `usage: z.object({ tables: count, staff: count, dishes: count, storageBytes: count }),`.

In `src/app/admin/(panel)/page.tsx`, delete the line `const ai = overview.aiImportsThisMonth` and replace

```tsx
        <Stat
          label="AI menu imports this month"
          value={ai === null ? '—' : String(ai)}
          hint={ai === null ? 'Not available yet' : undefined}
        />
```

with

```tsx
        <Stat label="AI menu imports this month" value={String(overview.aiImportsThisMonth)} />
```

In `src/app/admin/(panel)/restaurants/[id]/page.tsx`, in the "Usage and limits" section, replace

```tsx
            <p className="mt-3 text-sm text-neutral-500">
              AI menu imports: up to {d.limits.aiImportsPerMonth} a month (counted once AI import is available).
            </p>
```

with

```tsx
            <p className="mt-3 text-sm text-neutral-500">
              AI menu imports this month:{' '}
              <span className="tabular-nums">
                {d.aiImportsThisMonth} of {d.limits.aiImportsPerMonth}
              </span>
              {d.settings.aiImportEnabled ? '' : ' (AI menu import is off)'}.
            </p>
```

- [ ] **Step 7: Run the tests and the checks**

Run: `npx vitest run tests/unit/admin-schemas.test.ts && npm test && npx tsc --noEmit && npm run lint`
Expected: PASS (`admin-schemas` +1 test); no type or lint errors; `grep -rn "Not available yet" src` prints nothing.

- [ ] **Step 8: Commit**

```bash
git add supabase/migrations/20261201000220_admin_ai_imports.sql supabase/tests/menu_import_admin.test.sql src/lib/supabase/database.types.ts src/lib/admin/schemas.ts tests/unit/admin-schemas.test.ts "src/app/admin/(panel)/page.tsx" "src/app/admin/(panel)/restaurants/[id]/page.tsx"
git commit -m "feat: admin overview and restaurant detail show AI menu imports this month" -m "Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
```

---

### Task 10: Docs, roadmap, full verification and the user's check with real photos

**Files:**
- Modify: `README.md` (AI menu import section; service-role call sites if listed)
- Modify: `docs/superpowers/plans/2026-11-26-servdeck-roadmap.md` (Plan 5 row; Plan 5 carry-forward marked done)

- [ ] **Step 1: Document the feature**

Append to `README.md`:

```markdown

## Addendum A — AI provider settings in the admin panel (user request, binding)

User: "add the config to admin side so that i can toggle that on off and add key from any providers like
anthropic, open ai, google, nvidia nim, open router, grok, custom etc".

This replaces "the key lives only in `.env.local`". Build it as **Task 5A** (after Task 5, before Task 6) and adjust
Tasks 5, 6, 9 and 10 to read the provider from it. Everything in Plan 5 not contradicted here stands.

### Settings (database, owner admins only)
- New migration `20261201000215_ai_provider_settings.sql`: single-row table `public.ai_settings`
  (`id boolean primary key default true check (id)`, `enabled boolean not null default false` — the **platform-wide AI
  import switch**, `provider text not null default 'anthropic' check (provider in ('anthropic','openai','google',
  'nvidia','openrouter','xai','custom'))`, `model text` (1–120 chars), `base_url text` (https only, ≤ 300),
  `key_secret_id uuid` (a Supabase **Vault** secret), `key_last4 text`, `updated_at`, `updated_by`). RLS on, no
  policies, `revoke all … from public, anon, authenticated` — browsers can never read it.
- The **API key is stored encrypted in Supabase Vault** (`vault.create_secret` / `vault.update_secret`, name
  `servdeck_ai_key`), never in a normal column, never returned to the browser after saving (the UI shows only
  "Key saved · ends in 1a2b"), never logged, never written to the audit log.
- Service-role-only definer RPCs, each checking the acting admin is an **owner** via Plan 6's `admin_actor` and writing
  one audit row (no key material): `admin_set_ai_settings(p_admin_id, p_enabled, p_provider, p_model, p_base_url,
  p_reason, p_ip)`, `admin_set_ai_key(p_admin_id, p_key, p_reason, p_ip)` (validates 10–500 printable chars, stores in
  Vault, keeps the last 4), `admin_clear_ai_key(...)`. `admin_get_settings()` (Plan 6) gains an `ai` object WITHOUT the
  key: `{enabled, provider, model, baseUrl, keySaved, keyLast4, updatedAt}`.
- Server-only runtime read `ai_runtime_config()` (service_role only) returns provider, model, base URL, enabled and the
  decrypted key from `vault.decrypted_secrets` — called only from `src/lib/ai/config.ts`.
- pgTAP: support admins refused; anon/authenticated have no access to the table or functions; the key round-trips
  through Vault and `admin_get_settings()` never contains it; audit rows contain no key; enabled=false blocks
  `create_menu_import` (the existing per-restaurant switch and monthly limit still apply on top).
- `ANTHROPIC_API_KEY` in the environment becomes an optional **fallback** used only when no key is saved in the panel
  and the provider is `anthropic` (handy for local dev); `SERVDECK_FAKE_AI=1` still wins outside production.

### Providers (`src/lib/ai/providers/*`, server-only)
One interface `MenuReader.read(images, prompt) → ExtractedMenu | failure`, two adapters:
1. **Anthropic** — exactly Plan 5 Task 5's Claude call (`@anthropic-ai/sdk`, `claude-opus-5-5` default model,
   structured output, refusal fallback, error mapping). Model field overridable from the panel.
2. **OpenAI-compatible** — used for `openai`, `google`, `nvidia`, `openrouter`, `xai`, `custom`, via `fetch` to
   `POST {baseUrl}/chat/completions` with `Authorization: Bearer <key>`, the photos as `image_url` data URLs, the same
   system prompt, and `response_format: { type: 'json_object' }` (omit it for providers that reject it, retrying once
   without). The reply is parsed with the same zod `extractedMenuSchema`; if parsing fails, one repair request
   ("return only valid JSON for this schema"), then `failed`. Default base URLs (editable): openai
   `https://api.openai.com/v1`, google `https://generativelanguage.googleapis.com/v1beta/openai`, nvidia
   `https://integrate.api.nvidia.com/v1`, openrouter `https://openrouter.ai/api/v1`, xai `https://api.x.ai/v1`;
   custom requires one. The admin types the **model name** (placeholder examples only — never hard-code other vendors'
   model ids as defaults; the model must support image input). Timeouts/status mapping as Plan 5 (`busy` /
   `unavailable` / `failed` / `too_long`); never store or show the provider's raw text or the key.
   Base URL rules: `https:` only; in production refuse localhost, link-local and private-network hosts (SSRF).
- Record `provider` and served `model` on each import with token usage when the provider returns it.

### Admin UI (Plan 6 settings page, owner only; restyle brief)
Section **"AI menu import"** on `/admin/settings`: the on/off switch; provider select (Anthropic, OpenAI, Google
Gemini, NVIDIA NIM, OpenRouter, xAI Grok, Custom OpenAI-compatible); model; base URL (shown for Custom, "Advanced"
override for others); API key as a write-only password field with **Save key**, **Replace**, **Remove**;
**Test connection** (a tiny text-only request with the saved settings, showing "Connected" or a short reason —
"Wrong key", "Model not found", "Can't reach the server" — never the raw response); a reason field for audited saves.
Support admins see the section read-only (without key details beyond "saved / not saved").
The manager's "Import from photo" button and the admin overview's AI numbers respect the platform switch.

### Tests
Unit: provider registry (default base URLs, validation, SSRF rules), the OpenAI-compatible adapter with a stand-in
`fetch` (success, json repair, 401 → unavailable, 429 → busy, timeout → busy, non-JSON → failed), config precedence
(panel key > env fallback > fake in dev > null). e2e (fake reader): an owner admin saves provider + model + a dummy
key (never a real one), sees "Key saved · ends in …", toggles AI import off → the manager's Import button is gone →
on again. No automated test calls any real provider.


## Addendum B — Plan 6 final-review requirements for Plan 5 (binding)

1. Import photos go in a **private bucket `menu-imports`** (not `menu-images`, and do not loosen the
   `can_upload_menu_image` `items|logo` regex). Its policy uses `manages_storage_folder` (suspension-aware) and its
   own size/type limits; photos are deleted after apply/discard/failure.
2. Plan 6's orphan sweep (`admin_orphan_objects`) covers `menu-images` only — never touches `menu-imports`. If an
   import-photo cleanup sweep is added, it must keep photos of imports still `pending|processing|ready`.
3. Delete-permanently (`admin_begin_restaurant_delete` / `admin_finish_restaurant_delete` and the server action) must
   also list and remove the restaurant's `menu-imports` objects and guard on them; `menu_imports.restaurant_id`
   references `restaurants` **on delete cascade**.
4. Import photos do **not** count toward the menu-photo storage quota (separate bucket); cap them per import
   (≤ 5 × 4 MB) and per restaurant (≤ 1 import in progress).
5. `menu_imports` RLS uses `is_staff_of` / `is_manager_of`; every import RPC goes through `acting_staff_id` (so a
   suspended restaurant can't import).
6. Vault key: never include the key or its secret id in `admin_get_settings()` — its output is written into the
   insert-only audit log by `admin_update_settings`. The AI-settings audit rows carry only
   `{ enabled, provider, model, baseUrlSet, keySet, keyLast4 }`. Functions that read `vault.decrypted_secrets` are
   service-role only and never reachable from `get_public_settings()`.
7. The platform AI switch (`ai_settings.enabled`) **defaults to false**, so nothing turns on until an owner enables it.
8. SSRF for the custom provider and "Test connection": https only; resolve the host and refuse private, loopback,
   link-local (incl. 169.254.169.254) and metadata ranges in production; no redirects followed; 10 s timeout for the
   test call.

## AI menu import

- Managers open **Menu → Import from photo** and upload 1–5 photos of the printed menu (JPEG, PNG or WebP, up to 4 MB each). The browser sends them one per request (Vercel caps a request at 4.5 MB) into `<restaurant>/imports/` of `menu-images`, then lands on a progress page that checks the import every 3 seconds.
- The server reads the photos after the response (`after()` in `startMenuImport`; the import page sets `maxDuration = 300`) with the service role: `claim_menu_import` → Claude → `finish_menu_import`. Model `claude-opus-5-5`, effort `high`, structured output through `client.beta.messages.parse()` with a Zod schema (`src/lib/ai/menu-schema.ts`), the server-side refusal fallback (`fallbacks: "default"`, beta `server-side-fallback-2026-07-01`), `max_tokens` 20 000 and a 270-second timeout without SDK retries (a transient failure ends the import as "busy", which does not count toward the monthly limit). The model that answered and its tokens are stored on the import (`menu_imports.model`, `input_tokens`, `output_tokens`, `cache_read_tokens`, `cache_write_tokens`).
- The review screen edits one JSON draft in the browser: English and Bangla names and descriptions (text the reader wrote itself is marked "Auto-translated"), prices in taka, option groups and options. A price the reader could not read is left empty and flagged; one it was unsure of is filled in and flagged; both must be typed or confirmed ("Price is right") before **Add to menu**. A section merges into an existing category with the same English name by default; lines and sections can be removed.
- **Add to menu** is one call, `apply_menu_import`: it checks every line again with the manual menu forms' limits, respects the plan's dish limit, inserts categories, dishes (available, without photos), option groups and options in one transaction and refuses to run twice. Import photos are deleted after an import is added or discarded, or when reading fails; the orphan sweep keeps photos of imports still being read or reviewed.
- Limits: Servdeck's per-restaurant switch (`restaurants.ai_import_enabled`) and monthly limit (`restaurants.ai_imports_per_month`, calendar month in Asia/Dhaka) are enforced by `create_menu_import`; failures that never reached the reader (busy, timed out, not set up, photos missing) do not count. One import runs at a time per restaurant, and one stuck for 10 minutes is marked as timed out. The admin Overview shows AI imports this month across Servdeck; each restaurant's detail page shows its own count against its limit.
- Setup: put your Claude API key in `.env.local` as `ANTHROPIC_API_KEY` (and in the host's environment variables for production). Without it the import page says "AI import isn't set up yet." `SERVDECK_FAKE_AI=1` (development and tests only; ignored in production) makes the reader return a canned menu instead of calling Claude: Playwright starts the dev server with it, and the import spec refuses to run against the real reader. If you reuse a running dev server for e2e, start it with `SERVDECK_FAKE_AI=1 npm run dev`.
- Hosting: one Claude request may take up to 270 seconds; the host must allow the import page's 300-second `maxDuration` (for example Vercel with Fluid compute). If it allows less, lower `REQUEST_TIMEOUT_MS` in `src/lib/ai/menu-extract.ts` to fit, or import fewer photos at a time.
```

If `README.md` lists the modules allowed to call `createAdminClient()`, add `src/lib/ai/run-import.ts` (claims and finishes menu imports) to that list.

- [ ] **Step 2: Update the roadmap**

In `docs/superpowers/plans/2026-11-26-servdeck-roadmap.md`, change the Plan 5 row's first cell to

```markdown
| 5 | **AI menu import** — `2026-12-01-plan-5-ai-menu-import.md` |
```

(keep the other cells), and change the carry-forward heading line that Plan 6 added, `**Plan 5 (AI menu import)** — from Plan 6.`, to

```markdown
**Plan 5 (AI menu import)** — from Plan 6; all items below are in `2026-12-01-plan-5-ai-menu-import.md`.
```

- [ ] **Step 3: Run every suite**

```bash
npm run db:push
npm test
npm run test:db
npm run test:e2e -- --workers=1
```

Expected (from Plan 6's stated end; add the same deltas to the baselines you recorded in Task 1, Step 0 if they differ):
- `db:push`: `Remote database is up to date.`
- Unit: 73 files, 697 tests PASS (+8 files, +106 tests: limits +5, admin-schemas +1, menu-import-status 13, menu-import-draft 18, menu-import-edit 11, menu-import-apply 10, menu-extract 20, import-storage 3, menu-import-run 9, menu-import-actions 16).
- pgTAP: Plan 6's 15 files unchanged in count, plus `menu_imports` 35, `menu_import_apply` 22, `menu_import_admin` 7 — `RESULT: PASS` (604).
- Playwright: 63 passed across 17 specs (Plan 6's 60 + `menu-import` 3).

- [ ] **Step 4: Lint, type-check and build**

```bash
npm run lint
npx tsc --noEmit
npm run build
```

Expected: no errors; the build lists `/app/menu/import` and `/app/menu/import/[id]` as dynamic (`ƒ`).

- [ ] **Step 5: Confirm the secrets and the service role stay where they belong**

Run: `grep -rn "ANTHROPIC_API_KEY\|SERVDECK_FAKE_AI" src scripts e2e`
Expected: only `src/lib/ai/config.ts`.

Run: `grep -rln "createAdminClient" src | sort`
Expected: Plan 6's list (its Task 15, Step 5) plus `src/lib/ai/run-import.ts`.

Run: `grep -rln "^'use client'" src/app/app/menu/import | xargs grep -ln "@/lib/ai/\|@/lib/supabase/admin"`
Expected: no output (client components import only server actions, `@/components/*` and `@/lib/menu-import/*`).

Run: `grep -rn "temperature\|budget_tokens\|thinking:" src/lib/ai`
Expected: no output (Opus 5.5 rejects all three).

Run: `git status --short`
Expected: no `.env.local` and no untracked generated files.

- [ ] **Step 6: The user's check with real photos (spends real API credit — the user runs it)**

Hand this list to the user; an agent never handles the key.

1. Put your own key into `.env.local` as `ANTHROPIC_API_KEY=…` (from console.anthropic.com → API keys), make sure `SERVDECK_FAKE_AI` is empty there, and restart `npm run dev`.
2. Sign in as the manager of a test restaurant (an e2e one is fine) and open **Menu → Import from photo**. The upload form shows (not "AI import isn't set up yet").
3. Import three real menus one at a time: one English, one Bangla, one mixed (2–3 photos each). Each counts toward the restaurant's monthly limit (5 by default); raise it from the admin restaurant page if you need more.
4. For each: the progress page should turn into the review screen within about 20–60 seconds. Check that names are copied faithfully, generated Bangla or English is marked "Auto-translated", a blurry or folded price is flagged (empty or "Price is right"), never invented, Half/Full prices became a Size group, and nothing that is not on the menu was added. Fix what is wrong, **Add to menu**, and open the customer menu in বাংলা.
5. Upload a photo that is not a menu (a street, a receipt): it should fail with "These photos don't look like a menu…".
6. In the Supabase SQL editor run `select status, error, model, input_tokens, output_tokens, cache_read_tokens, cache_write_tokens from public.menu_imports order by created_at desc limit 5;` — the model is `claude-opus-5-5` (another model there means the refusal fallback answered), and a second import within 5 minutes of the first shows `cache_read_tokens` above 0 (the system prompt was cached; if it stays 0, the cached prefix is below the model's minimum and nothing else is wrong).
7. Note anything misread (which photo, what it read, what is printed) so the prompt in `src/lib/ai/menu-prompt.ts` can be tuned; do not paste the key into any note.

For production later: set `ANTHROPIC_API_KEY` in the host's environment variables (never `SERVDECK_FAKE_AI`) and check the host allows a 300-second function duration.

- [ ] **Step 7: Commit**

```bash
git add README.md docs/superpowers/plans/2026-11-26-servdeck-roadmap.md
git commit -m "docs: document AI menu import, its limits and setup; update the roadmap" -m "Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
```

If any check in Steps 3–6 needed a fix, commit it separately:

```bash
git add -A
git commit -m "chore: plan 5 verification fixes" -m "Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
```

(Before `git add -A`, run `git status --short` and make sure `.env.local` is not listed.)

---

## Self-Review

**Spec coverage (`2026-11-26-servdeck-design.md`)**

| Spec | Where |
|---|---|
| §2 Menu import: photos of the printed menu → AI draft the manager reviews before it goes live | Tasks 6–8 (upload, background read, review screen); nothing reaches the menu before `apply_menu_import` (Task 2) |
| §2 Menu items: name/description EN + BN, price, option groups with deltas | Draft model (Task 3), editor fields (Task 8), apply inserts all of them (Task 2) |
| §3 `importMenu`: Claude vision, latest model, structured JSON (categories, items, prices, option groups, EN + BN), stored as a draft | Task 5 (`claude-opus-5-5`, base64 images, `beta.messages.parse` + Zod), Task 6 (`runMenuImport` → `finish_menu_import` stores `result`) |
| §3 Storage: menu-import images | Task 1 (`imports/` folder in `can_upload_menu_image`, orphan sweep keeps live imports), Task 6 (uploads, cleanup) |
| §4 `menu_imports (id, restaurant_id, image_paths, status, draft, error, created_at)` | Task 1 (plus `pending`/`discarded`, usage, audit columns — deviation a) |
| §5.4 Import from photo: upload one or more photos → processing → review with editable fields; unreadable prices flagged, not guessed; accept/edit/delete items; save | Tasks 7–8; flags and "Price is right" (Tasks 3, 4, 8; deviation d), remove line/section (Task 4 edits, Task 8 buttons), "Add to menu" (Tasks 2, 6, 8) |
| §5.4 Onboarding wizard "menu (manual or import)" | The Menu page links "Import from photo" (Task 7) |
| §5.5 Overview: AI menu imports this month | Task 9 |
| §6 AI import fails or misreads: draft always editable; unreadable prices flagged; failure shows "try a clearer photo" | `importErrorMessage` (Task 3) for every stored code, Task 7 failed state with **Try again**; the draft is fully editable (Task 8) |
| §8 AI import: Claude call mocked in automated tests; manual check against real English, Bangla and mixed menus | Task 5 (stand-in client), Task 6 (stand-in reader), e2e with the canned reader (Tasks 7–8, `data-ai-mode` guard), Task 10 Step 6 |
| Platform-admin controls: AI import switch and monthly limit per restaurant | Task 1 (`create_menu_import`, storage rule), Task 7 (Menu link and page states, e2e), Task 9 (admin numbers) |

**Roadmap carry-forward → Plan 5 (from Plan 6)**

| Item | Where |
|---|---|
| Refuse a new import when `ai_import_enabled` is false or `ai_imports_per_month` is used up this calendar month (Asia/Dhaka), in the database, error `limit_ai_imports` with the limit as detail, worded by `limitMessage()` | Task 1 (`create_menu_import`, `ai_imports_this_month`, pgTAP), Task 3 (`limitMessage` + `aiImportLimitMessage`, unit tests) |
| Fill `aiImportsThisMonth` in `admin_overview()` and show imports this month on the admin restaurant detail | Task 9 |
| Import photos through `can_upload_menu_image` and the quota; extend that function and its pgTAP for an `imports/` folder | Task 1 (function + `menu_imports.test.sql`), Task 6 (`uploadImage` with Plan 6's quota pre-check) |
| "Later": dish-editor void actions | Already done by Plan 6 Task 14 Step 8; nothing here |

**Decisions given for this plan** — Menu → "Import from photo" (Task 7) · 1–5 photos, JPEG/PNG/WebP, ≤ 4 MB, `useImageSizeGuard`, `<rid>/imports/<uuid>.<ext>`, storage policy and path checks (Tasks 1, 6, 7) · `menu_imports` with statuses `pending|processing|ready|failed|applied|discarded`, photo paths, result JSON, error, token usage, `created_by`, timestamps (Task 1) · extraction off the request path with `after()`, 3-second polling, "Reading your menu…", typically 20–60 s (Tasks 6, 7) · review lists categories → dishes with EN/BN name and description, ৳ price, option groups with options and deltas, all editable; flagged prices amber and blocking; drop lines/sections; merge into existing categories by name or create new ones (Tasks 3, 4, 8) · one-transaction definer RPC `apply_menu_import(import_id, payload jsonb)` re-validating names ≤ 80, integer poisha, option-group min/max; idempotent; dishes available; no photos (Task 2) · `src/lib/ai/menu-extract.ts` server-only, key only in `src/lib/ai/config.ts`, configured-or-null with "AI import isn't set up yet" (Task 5, Task 7 page) · `claude-opus-5-5`, no `thinking`, `effort: high`, base64 images then text, `messages.parse` + Zod helper (beta endpoint: `beta.messages.parse` + `betaZodOutputFormat`), prices as printed text + numeric taka + confidence converted with the money helpers, `server-side-fallback-2026-07-01` + `fallbacks: "default"` (composes with `parse`: the SDK merges its structured-outputs beta header with ours, `fallbacks` is a typed body field, and the API lists no conflict), `refusal`/`max_tokens`/typed errors handled without leaking text, cached system prompt with its size noted, usage recorded (Tasks 3, 5, 6) · prompt for mixed Bangla/English menus, faithful text, marked generated translations, no invented dishes, flagged prices (Task 5) · switch and monthly limit in the create RPC, one processing import per restaurant, max 5 photos, managers only, `created_by` audit (Task 1) · unit tests with a mocked SDK, pgTAP for RLS, RPCs, limits, switch, one-at-a-time and idempotent apply, e2e with `SERVDECK_FAKE_AI=1` (non-production only) covering upload → review → fix a flagged price → apply → dishes with options on the menu, and the disabled switch hiding the feature; one manual check with the user's key (Tasks 1–10) · speed: upload returns at once, client-side editing of one JSON document, one apply RPC, no N+1 (Tasks 6–8) · `ANTHROPIC_API_KEY` name in `.env.example`, the user adds the value (Task 5, Task 10 Step 6) · migrations `202612010002xx_*.sql`, this file's path (Tasks 1, 2, 9).

**Placeholder scan** — every code step has the complete file or the exact lines to change, every command has its expected output. Edits to Plan 6 files quote Plan 6's planned text and tell the implementer to apply the same change to the current file if it moved (Addendum-aware note).

**Type consistency** — `ImportStatus`/`ImportErrorCode` (Task 3) match the SQL enum and the `menu_imports_error` check (Task 1); `ReviewDraft` and its parts (Task 3) are what `toReviewDraft` returns, what `finish_menu_import` stores, what the page parses with `reviewDraftSchema` and what the editor and `applyMenuImport` send back; draft keys `c0`, `c0-d0`, `c0-d0-g0`, `c0-d0-g0-o0` are used the same way by `edit.ts`, `apply.ts` issues and the editor; `ApplyPayload` keys (`existingId`, `nameEn`, `nameBn`, `descriptionEn`, `descriptionBn`, `price`, `groups`, `minSelect`, `maxSelect`, `options`, `priceDelta`) are exactly what `menu_import_payload_ok` and `apply_menu_import` read (Task 2) and what the pgTAP payload uses; `ExtractionUsage` keys (`model`, `inputTokens`, `outputTokens`, `cacheReadTokens`, `cacheWriteTokens`) are what `finish_menu_import` reads from `p_usage`; `apply_menu_import` returns `{ categories, dishes, imagePaths }` = `appliedSchema`; `get_menu_import_quota` returns `{ enabled, limit, used, activeId }` = `importQuotaSchema`; `claim_menu_import` returns `{ restaurantId, imagePaths }` = `claimedSchema` in `run-import.ts`; `PhotoUpload` and `ImportPoll` (Task 3) are the return types of `uploadImportPhoto` and `pollMenuImport` (Task 6) used by `UploadForm` and `ImportProgress` (Task 7); `MenuExtractor`/`MenuImage`/`ExtractionResult` (Task 5 `types.ts`) are shared by `menu-extract.ts`, `fake-menu.ts` and `run-import.ts`; Plan 6 names (`ai_import_enabled`, `ai_imports_per_month`, `max_dishes`, `limitMessage`, `storageFullMessage`, `can_upload_menu_image`, `admin_orphan_objects`, `aiImportsThisMonth`) are used unchanged.
