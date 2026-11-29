# Bangla Staff Screens Implementation Plan (Bangladesh launch, part 1 of 7)

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Every staff screen (`/app/**`), the staff login/sign-up/recovery/suspended pages, the messages staff see and the push notifications staff receive are available in English and Bangla; each staff member picks their language, the manager sets the restaurant default.

**Architecture:** Typed dictionaries (the customer menu's pattern in `src/lib/i18n.ts`), one English and one Bangla file per area under `src/lib/i18n/staff/`, with the Bangla files typed against the English ones so a missing key fails `tsc`. The effective language (`staff.lang ?? restaurants.staff_lang`) is loaded with the staff record; server components call `staffText(staff.lang)`, client components use `useT()` from a provider in the staff layout (the provider receives only the language; both dictionaries are bundled, because dictionaries contain functions that can't cross the server→client boundary). Server messages stay English in the actions and are translated where they are shown (`FormMessage` and `useMessage()`), through one table of English → Bangla messages plus patterns for messages with values. Two scanner tests keep it complete: no hard-coded English in guarded staff files, and every staff-facing server message has a Bangla entry.

**Tech Stack:** Next.js 16 App Router (server components, server actions), React 19, TypeScript, Supabase Postgres (RLS, `security definer` RPCs), Vitest, pgTAP, Playwright.

**Spec:** `docs/superpowers/specs/2026-11-29-bangla-staff-screens-design.md`. Deviations decided while planning (also written into the spec in Task 1): server messages are translated where they are displayed rather than inside every action (same table, no action changes); the provider passes the language, not the dictionary.

## Global Constraints

- Languages: `'en' | 'bn'` only (`Lang` from `src/lib/i18n.ts`). Default for a restaurant: `'en'`.
- Effective staff language = `staff.lang ?? restaurants.staff_lang`. Before login: cookie `staff_lang`, then Accept-Language (`pickLang`), then English.
- **English digits everywhere** (prices `৳ 350`, `15 মিনিট`, `অর্ডার #12`). Dates and times: `Intl.DateTimeFormat` locale `'bn-BD-u-nu-latn'` for Bangla (Bangla month names, Latin digits), `'en-GB'` for English, time zone `Asia/Dhaka`.
- Not translated: the customer menu (unchanged), the admin panel (`/admin/**`, stays English), anything people typed (dish, category, table, staff names, notes).
- Plain everyday Bangla, polite "আপনি" form. Use this glossary so every area matches:

  | English | Bangla | English | Bangla |
  |---|---|---|---|
  | Order | অর্ডার | Table | টেবিল |
  | Kitchen | কিচেন | Menu | মেনু |
  | Bill | বিল | Waiter | ওয়েটার |
  | Manager | ম্যানেজার | Staff | স্টাফ |
  | Dish | খাবার | Category | ক্যাটাগরি |
  | Price | দাম | Photo | ছবি |
  | Save | সেভ করুন | Cancel | বাতিল |
  | Delete | মুছে ফেলুন | Add | যোগ করুন |
  | Edit | এডিট করুন | Ready | রেডি |
  | Served | সার্ভ করা হয়েছে | Accept | গ্রহণ করুন |
  | Reject | ফিরিয়ে দিন | Sold out | শেষ |
  | Available | পাওয়া যাচ্ছে | On shift | ডিউটিতে |
  | Log out | লগ আউট | Settings | সেটিংস |
  | Help call | সাহায্যের ডাক | Minutes / min | মিনিট |
  | Round | রাউন্ড | Password | পাসওয়ার্ড |
  | Logo | লোগো | Import from photo | ছবি থেকে মেনু |

- Code style: single quotes, no semicolons. Prettier only on `src/lib/supabase/database.types.ts`, never repo-wide.
- Commits are path-limited: `git add <paths> && git commit -m "<msg>" -m "Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>" -- <paths>`. Never `git add -A`, `git add .`, `git stash`, reset or restore.
- Secrets: never read `.env.local`; never print keys. Only the database tasks run `npm run db:push` / `npm run db:types`; never edit an applied migration.
- Existing tests must keep passing (baseline: unit 1044, pgTAP all PASS, e2e all pass). English stays the default, so existing e2e tests that look for English text keep working.
- e2e: `--workers=1`; prefix long runs with `caffeinate -i`.

## File Structure

| File | Responsibility |
|---|---|
| `supabase/migrations/20261202000100_staff_language.sql` | `restaurants.staff_lang`, `staff.lang`, `set_my_language()`, `push_recipients()` returns `lang` |
| `supabase/tests/staff_language.test.sql` | pgTAP for the above |
| `src/lib/i18n/staff/index.ts` | `staffText(lang)`, `STAFF_LANG_COOKIE`, `effectiveStaffLang()`, `staffDateFormat()`, `StaffText` type |
| `src/lib/i18n/staff/en/*.ts`, `src/lib/i18n/staff/bn/*.ts` | One dictionary per area; `en/index.ts` and `bn/index.ts` assemble them |
| `src/lib/i18n/staff/messages.ts` | `translateMessage(lang, text)`: English server message → Bangla |
| `src/lib/i18n/staff-server.ts` | `getAuthPageLang()` (cookie → Accept-Language) |
| `src/components/staff-text.tsx` | `StaffTextProvider`, `useT()`, `useStaffLang()`, `useMessage()` |
| `src/components/form-message.tsx` | Translates messages through `useMessage()` |
| `src/app/app/language-menu.tsx`, `src/app/app/actions.ts` | Personal language switch and `setMyLanguage` |
| `src/components/auth-language-switch.tsx`, `src/app/language-actions.ts` | Switch on login/sign-up/recovery/suspended pages (cookie) |
| `src/lib/auth/staff.ts` | `CurrentStaff` gains `lang`, `personalLang`, `restaurantLang` |
| `src/lib/push/messages.ts`, `notify.ts`, `schemas.ts`, `src/app/api/push/escalations/route.ts` | Push in each recipient's language |
| `tests/unit/staff-i18n.test.ts` | Dictionaries complete, date format, effective language |
| `tests/unit/staff-messages.test.ts` | Message table and patterns; scanner: every staff-facing message has Bangla |
| `tests/unit/staff-no-english.test.ts` | Scanner: guarded staff files contain no hard-coded English |
| `e2e/staff-language.spec.ts` | Switching, persistence, default, translated error |

---

### Task 1: Database: language columns, `set_my_language`, push recipients' language

**Files:**
- Create: `supabase/migrations/20261202000100_staff_language.sql`
- Create: `supabase/tests/staff_language.test.sql`
- Modify: `src/lib/supabase/database.types.ts` (generated)
- Modify: `docs/superpowers/specs/2026-11-29-bangla-staff-screens-design.md` (the two planning deviations)

**Interfaces:**
- Produces: columns `restaurants.staff_lang text not null default 'en'`, `staff.lang text null`; RPC `set_my_language(p_lang text) returns void` (null = restaurant default); `push_recipients(p_restaurant_id, p_audience)` rows gain `"lang": "en"|"bn"` (the recipient's effective language). `take_escalations()` calls `push_recipients`, so its `recipients` gain `lang` too.

- [ ] **Step 1: Write the pgTAP test**

`supabase/tests/staff_language.test.sql`:

```sql
begin;
create extension if not exists pgtap with schema extensions;
select plan(10);

insert into auth.users (id, email) values
  ('d7000000-0000-0000-0000-0000000000a1', 'p1lang-mona@example.com'),
  ('d7000000-0000-0000-0000-0000000000a2', 'p1lang-kabir@example.com'),
  ('d7000000-0000-0000-0000-0000000000b1', 'p1lang-other@example.com');
insert into public.restaurants (id, name, slug) values
  ('d7d7d7d7-0000-0000-0000-000000000001', 'P1 Lang Alpha', 'p1lang-alpha-test'),
  ('d7d7d7d7-0000-0000-0000-000000000002', 'P1 Lang Beta', 'p1lang-beta-test');
insert into public.staff (id, restaurant_id, user_id, name, role, phone, is_owner, on_shift) values
  ('d7100000-0000-0000-0000-0000000000a1', 'd7d7d7d7-0000-0000-0000-000000000001', 'd7000000-0000-0000-0000-0000000000a1', 'Lang Mona', 'manager', null, true, false),
  ('d7100000-0000-0000-0000-0000000000a2', 'd7d7d7d7-0000-0000-0000-000000000001', 'd7000000-0000-0000-0000-0000000000a2', 'Lang Kabir', 'waiter', '+8801866710002', false, true),
  ('d7100000-0000-0000-0000-0000000000b1', 'd7d7d7d7-0000-0000-0000-000000000002', 'd7000000-0000-0000-0000-0000000000b1', 'Lang Other', 'manager', null, true, false);
insert into public.push_subscriptions (staff_id, restaurant_id, endpoint, p256dh, auth) values
  ('d7100000-0000-0000-0000-0000000000a2', 'd7d7d7d7-0000-0000-0000-000000000001', 'https://push.example.com/kabir', 'k', 'a');

select is((select staff_lang from public.restaurants where id = 'd7d7d7d7-0000-0000-0000-000000000001'), 'en',
  'restaurants default to English staff screens');
select is((select lang from public.staff where id = 'd7100000-0000-0000-0000-0000000000a2'), null,
  'a staff member starts with no personal language');
select throws_ok($$ update public.restaurants set staff_lang = 'fr' where id = 'd7d7d7d7-0000-0000-0000-000000000001' $$,
  '23514', null, 'only en and bn are allowed');

set local role authenticated;
set local request.jwt.claims to '{"sub": "d7000000-0000-0000-0000-0000000000a2", "role": "authenticated"}';
select lives_ok($$ select public.set_my_language('bn') $$, 'a waiter sets their own language');
select throws_ok($$ select public.set_my_language('fr') $$, '22023', 'invalid_language', 'unknown languages are refused');
select throws_ok($$ update public.staff set lang = 'en' where id = 'd7100000-0000-0000-0000-0000000000a2' $$,
  '42501', null, 'staff cannot write lang directly');
reset role;
select is((select lang from public.staff where id = 'd7100000-0000-0000-0000-0000000000a2'), 'bn',
  'set_my_language changed only the caller''s row');

select is((public.push_recipients('d7d7d7d7-0000-0000-0000-000000000001', 'floor') -> 0 ->> 'lang'), 'bn',
  'push recipients carry the recipient''s language');
update public.staff set lang = null where id = 'd7100000-0000-0000-0000-0000000000a2';
update public.restaurants set staff_lang = 'bn' where id = 'd7d7d7d7-0000-0000-0000-000000000001';
select is((public.push_recipients('d7d7d7d7-0000-0000-0000-000000000001', 'floor') -> 0 ->> 'lang'), 'bn',
  'with no personal language, the restaurant default applies');

update public.restaurants set status = 'suspended' where id = 'd7d7d7d7-0000-0000-0000-000000000001';
set local role authenticated;
set local request.jwt.claims to '{"sub": "d7000000-0000-0000-0000-0000000000a2", "role": "authenticated"}';
select throws_ok($$ select public.set_my_language('en') $$, 'P0001', null, 'suspended restaurants are refused');
reset role;

select * from finish();
rollback;
```

Before writing it, open `supabase/tests/menu_import_apply.test.sql` and copy exactly how that file sets the acting user (`request.jwt.claims` / `auth.uid()`); use the same mechanism here. Check `push_subscriptions` column names in `supabase/migrations/20261129000120_push_and_overview.sql` and adjust the insert if they differ. Check what `acting_staff_id` raises for a suspended restaurant (`supabase/migrations/20261130000120_suspension_freeze.sql`) and use that error code in the last `throws_ok`.

- [ ] **Step 2: Run it to see it fail**

Run: `npm run test:db 2>&1 | grep -A3 staff_language`
Expected: FAIL (column `staff_lang` does not exist).

- [ ] **Step 3: Write the migration**

`supabase/migrations/20261202000100_staff_language.sql`:

```sql
-- Launch part 1: Bangla staff screens. Each staff member may choose a language (null = the restaurant's default),
-- and the manager sets the restaurant default. Push notifications are written in each recipient's language.

alter table public.restaurants
  add column staff_lang text not null default 'en' check (staff_lang in ('en', 'bn'));
grant update (staff_lang) on public.restaurants to authenticated;

alter table public.staff
  add column lang text check (lang in ('en', 'bn'));
-- No column grant on staff.lang: staff change their own through set_my_language().

create function public.set_my_language(p_lang text) returns void
language plpgsql security definer set search_path = '' as $$
declare
  v_restaurant_id uuid;
  v_staff_id uuid;
begin
  if p_lang is not null and p_lang not in ('en', 'bn') then
    raise exception 'invalid_language' using errcode = '22023';
  end if;
  select s.restaurant_id into v_restaurant_id from public.staff s where s.user_id = auth.uid();
  if v_restaurant_id is null then
    raise exception 'not_staff' using errcode = '42501';
  end if;
  -- Active staff of an active restaurant only (suspension-aware), any role.
  v_staff_id := public.acting_staff_id(v_restaurant_id, array['manager', 'kitchen', 'waiter']::public.staff_role[]);
  update public.staff set lang = p_lang where id = v_staff_id;
end
$$;
revoke execute on function public.set_my_language(text) from public, anon, service_role;
grant execute on function public.set_my_language(text) to authenticated;

-- Same body as 20261129000200_review_fixes.sql apart from 'lang' in each row.
create or replace function public.push_recipients(p_restaurant_id uuid, p_audience text)
returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare
  v_result jsonb;
begin
  if p_audience is null or p_audience not in ('floor', 'waiters') then
    raise exception 'invalid_audience' using errcode = '22023';
  end if;
  with waiters as (
    select s.id from public.staff s
    where s.restaurant_id = p_restaurant_id and s.active and s.role = 'waiter' and s.on_shift
  ), reachable as (
    select w.id from waiters w
    where exists (select 1 from public.push_subscriptions p where p.staff_id = w.id and p.restaurant_id = p_restaurant_id)
  ), chosen as (
    select w.id from waiters w
    union all
    select s.id from public.staff s
    where p_audience = 'floor' and not exists (select 1 from reachable)
      and s.restaurant_id = p_restaurant_id and s.active and s.role = 'manager'
  )
  select coalesce(jsonb_agg(jsonb_build_object(
    'id', p.id, 'endpoint', p.endpoint, 'p256dh', p.p256dh, 'auth', p.auth,
    'lang', coalesce(st.lang, r.staff_lang)
  ) order by p.created_at, p.id), '[]'::jsonb)
  into v_result
  from public.push_subscriptions p
  join chosen c on c.id = p.staff_id
  join public.staff st on st.id = p.staff_id
  join public.restaurants r on r.id = p.restaurant_id
  where p.restaurant_id = p_restaurant_id and r.status = 'active';
  return v_result;
end
$$;
```

Before saving, open `supabase/migrations/20261129000200_review_fixes.sql` and confirm the `push_recipients` body there matches the one above apart from `lang` and the two joins (the `exists (... status = 'active')` check became the `r.status = 'active'` join condition). If the live body differs, copy the live body and add only `'lang', coalesce(st.lang, r.staff_lang)` plus the joins it needs.

- [ ] **Step 4: Apply, regenerate types, run the database tests**

```bash
npm run db:push
npm run db:types
npx prettier --write src/lib/supabase/database.types.ts
npm run test:db 2>&1 | tail -3
```
Expected: `RESULT: PASS`, and `staff_language.test.sql` shows `ok 1` to `ok 10`.

- [ ] **Step 5: Write the planning deviations into the spec**

In `docs/superpowers/specs/2026-11-29-bangla-staff-screens-design.md` §3, replace the "Client components" and "Server action messages" bullets with:

```markdown
- **Client components** get the texts from a `StaffTextProvider` in the `/app` layout and a `useT()` hook. The
  layout passes only the language; the provider picks the dictionary (both are bundled, because dictionaries
  contain functions that can't be passed from the server).
- **Server action messages:** most come from shared English constants (`IMAGE_ERRORS`, menu and order schema
  messages, `importRpcError`, limit messages). Actions keep returning English; the message is translated where it is
  shown (`FormMessage` and `useMessage()`), through one table (`src/lib/i18n/staff/messages.ts`) of English →
  Bangla messages, with patterns for messages that carry values. An unknown message stays English.
```

- [ ] **Step 6: Commit**

```bash
git add supabase/migrations/20261202000100_staff_language.sql supabase/tests/staff_language.test.sql src/lib/supabase/database.types.ts docs/superpowers/specs/2026-11-29-bangla-staff-screens-design.md
git commit -m "feat: staff and restaurant language columns, set_my_language, push recipients carry their language" -m "Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>" -- supabase/migrations/20261202000100_staff_language.sql supabase/tests/staff_language.test.sql src/lib/supabase/database.types.ts docs/superpowers/specs/2026-11-29-bangla-staff-screens-design.md
```

---

### Task 2: Staff dictionaries, language helpers and the two scanner tests

**Files:**
- Create: `src/lib/i18n/staff/index.ts`, `src/lib/i18n/staff/en/index.ts`, `src/lib/i18n/staff/en/common.ts`, `src/lib/i18n/staff/en/nav.ts`, `src/lib/i18n/staff/en/account.ts`, `src/lib/i18n/staff/bn/index.ts`, `src/lib/i18n/staff/bn/common.ts`, `src/lib/i18n/staff/bn/nav.ts`, `src/lib/i18n/staff/bn/account.ts`
- Create: `tests/unit/staff-i18n.test.ts`, `tests/unit/staff-no-english.test.ts`

**Interfaces:**
- Consumes: `Lang`, `isLang`, `pickLang` from `src/lib/i18n.ts`.
- Produces:
  - `type StaffText` (the English dictionary's type); `staffText(lang: Lang): StaffText`
  - `STAFF_LANG_COOKIE = 'staff_lang'`
  - `effectiveStaffLang(personal: Lang | null, restaurantDefault: Lang): Lang`
  - `staffDateFormat(lang: Lang, options: Intl.DateTimeFormatOptions): Intl.DateTimeFormat`
  - Areas `common`, `nav`, `account` (keys below). Later tasks add one area each, in both `en/` and `bn/`, and register it in both `index.ts` files.
  - `tests/unit/staff-no-english.test.ts` exports nothing; it holds `GUARDED`, the list of staff files that must contain no hard-coded English. Each later area task adds its files to `GUARDED`.

- [ ] **Step 1: Write the failing tests**

`tests/unit/staff-i18n.test.ts`:

```ts
import { describe, it, expect } from 'vitest'
import { effectiveStaffLang, staffDateFormat, staffText, STAFF_LANG_COOKIE } from '@/lib/i18n/staff'

/** Every key path of a dictionary, with 'fn' or 'text' as the leaf kind. */
function shape(value: unknown, path = ''): string[] {
  if (typeof value === 'function') return [`${path}:fn`]
  if (typeof value === 'string') return [`${path}:text`]
  if (value && typeof value === 'object') {
    return Object.keys(value as object)
      .sort()
      .flatMap((key) => shape((value as Record<string, unknown>)[key], path ? `${path}.${key}` : key))
  }
  return [`${path}:${typeof value}`]
}

function strings(value: unknown): string[] {
  if (typeof value === 'string') return [value]
  if (value && typeof value === 'object') return Object.values(value as object).flatMap(strings)
  return []
}

describe('staff dictionaries', () => {
  it('Bangla has exactly the English keys, with the same kinds', () => {
    expect(shape(staffText('bn'))).toEqual(shape(staffText('en')))
  })

  it('no text is empty, and Bangla texts are written in Bangla', () => {
    for (const text of strings(staffText('en'))) expect(text.trim()).not.toBe('')
    for (const text of strings(staffText('bn'))) {
      expect(text.trim()).not.toBe('')
      // Every Bangla text has Bangla letters, unless it is a symbol or a brand name only.
      if (/[A-Za-z]{3,}/.test(text) && !/^English$|Servdeck|bKash|Nagad|QR|ETA/.test(text)) {
        expect(text, text).toMatch(/[ঀ-৿]/)
      }
    }
  })

  it('uses English digits in Bangla text', () => {
    for (const text of strings(staffText('bn'))) expect(text, text).not.toMatch(/[০-৯]/)
  })
})

describe('effectiveStaffLang', () => {
  it('uses the personal choice, else the restaurant default', () => {
    expect(effectiveStaffLang('bn', 'en')).toBe('bn')
    expect(effectiveStaffLang(null, 'bn')).toBe('bn')
    expect(effectiveStaffLang(null, 'en')).toBe('en')
  })
  it('has a cookie for the pages before login', () => {
    expect(STAFF_LANG_COOKIE).toBe('staff_lang')
  })
})

describe('staffDateFormat', () => {
  const at = new Date('2026-11-29T08:05:00Z') // 14:05 in Dhaka
  it('writes Bangla month names with English digits', () => {
    const text = staffDateFormat('bn', { day: 'numeric', month: 'long', hour: '2-digit', minute: '2-digit' }).format(at)
    expect(text).toContain('নভেম্বর')
    expect(text).toMatch(/29/)
    expect(text).not.toMatch(/[০-৯]/)
  })
  it('writes English in English, in Dhaka time', () => {
    const text = staffDateFormat('en', { hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).format(at)
    expect(text).toBe('14:05')
  })
})
```

`tests/unit/staff-no-english.test.ts`:

```ts
import { describe, it, expect } from 'vitest'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'

// Staff screens get every text from the dictionaries (src/lib/i18n/staff). This scanner fails when a guarded file
// still has English written into it: JSX text, user-facing attributes, or sentence-like string literals.
// Each area task adds its files here once they are converted.
const GUARDED: string[] = [
  // filled in by Tasks 3–14
]

/** Words that may appear as they are (brand and technical names). */
const ALLOWED = [/^Servdeck$/, /^bKash$/, /^Nagad$/, /^QR$/, /^৳$/]

const JSX_TEXT = />([^<>{}]*[A-Za-z]{2,}[^<>{}]*)</g
const ATTRIBUTES =
  /\b(?:aria-label|placeholder|title|alt|label|description|hint|message|confirm|subtitle|eyebrow|text|action)=(?:"([^"]*[A-Za-z]{2,}[^"]*)"|\{'([^']*[A-Za-z]{2,}[^']*)'\})/g
// 'Mark ready', 'Choose a photo', `Table ${x} wants water`: capital letter, a word, a space, more.
const SENTENCES = /(['`])([A-Z][a-z]+[ ,][^'`\n]*[a-z][^'`\n]*)\1/g

function findings(file: string): string[] {
  const source = readFileSync(join(process.cwd(), file), 'utf8')
    // import/export lines, comments and className strings are not texts people read
    .replace(/^\s*(import|export \{|export type).*$/gm, '')
    .replace(/\/\/.*$/gm, '')
    .replace(/\/\*[\s\S]*?\*\//g, '')
    .replace(/className=(?:"[^"]*"|\{`[^`]*`\}|\{'[^']*'\})/g, '')
  const found: string[] = []
  for (const match of source.matchAll(JSX_TEXT)) {
    const text = match[1].trim()
    if (text && !ALLOWED.some((re) => re.test(text)) && !/^[\s&a-z;#0-9]+$/.test(text)) found.push(text)
  }
  for (const match of source.matchAll(ATTRIBUTES)) found.push((match[1] ?? match[2]).trim())
  for (const match of source.matchAll(SENTENCES)) found.push(match[2].trim())
  return found.filter((text) => !ALLOWED.some((re) => re.test(text)))
}

describe('staff screens have no hard-coded English', () => {
  it('has guarded files once areas are converted', () => {
    expect(Array.isArray(GUARDED)).toBe(true)
  })
  it.each(GUARDED.map((file) => [file]))('%s', (file) => {
    expect(findings(file)).toEqual([])
  })
})
```

- [ ] **Step 2: Run them to see them fail**

Run: `npx vitest run tests/unit/staff-i18n.test.ts tests/unit/staff-no-english.test.ts`
Expected: FAIL: `Cannot find module '@/lib/i18n/staff'`.

- [ ] **Step 3: Write the helpers and the first three areas**

`src/lib/i18n/staff/index.ts`:

```ts
import type { Lang } from '@/lib/i18n'
import { staffEn, type StaffText } from './en'
import { staffBn } from './bn'

export type { StaffText }

/** The pages before login (login, sign-up, recovery, suspended) remember the choice in this cookie. */
export const STAFF_LANG_COOKIE = 'staff_lang'

export function staffText(lang: Lang): StaffText {
  return lang === 'bn' ? staffBn : staffEn
}

/** The staff member's own choice, else the restaurant's default. */
export function effectiveStaffLang(personal: Lang | null, restaurantDefault: Lang): Lang {
  return personal ?? restaurantDefault
}

// Bangla month and day names with Latin digits (the owner chose English digits); always Dhaka time.
const DATE_LOCALE: Record<Lang, string> = { en: 'en-GB', bn: 'bn-BD-u-nu-latn' }

export function staffDateFormat(lang: Lang, options: Intl.DateTimeFormatOptions): Intl.DateTimeFormat {
  return new Intl.DateTimeFormat(DATE_LOCALE[lang], { timeZone: 'Asia/Dhaka', ...options })
}
```

`src/lib/i18n/staff/en/common.ts`:

```ts
export const common = {
  save: 'Save',
  saving: 'Saving…',
  cancel: 'Cancel',
  close: 'Close',
  delete: 'Delete',
  add: 'Add',
  edit: 'Edit',
  remove: 'Remove',
  back: 'Back',
  more: 'More',
  moreActions: (name: string) => `More actions: ${name}`,
  loading: 'Loading…',
  tryAgain: 'Try again',
  somethingWentWrong: 'Something went wrong',
  errorPageText: 'This page could not load. Check your connection and try again.',
  confirm: 'Confirm',
  yes: 'Yes',
  no: 'No',
  optional: 'optional',
  minutes: (n: number) => `${n} min`,
  roles: { manager: 'manager', kitchen: 'kitchen', waiter: 'waiter' },
  helpTypes: { waiter: 'Needs a waiter', bill: 'Wants the bill', water: 'Wants water' },
  table: (label: string) => `Table ${label}`,
  orderNo: (no: string) => `Order ${no}`,
  round: (n: number) => `Round ${n}`,
}
```

`src/lib/i18n/staff/en/nav.ts`:

```ts
export const nav = {
  main: 'Main',
  home: 'Home',
  kitchen: 'Kitchen',
  live: 'Live tables',
  tables: 'Tables',
  menu: 'Menu',
  staff: 'Staff',
  settings: 'Settings',
  restaurant: 'Restaurant',
  logOut: 'Log out',
}
```

`src/lib/i18n/staff/en/account.ts`:

```ts
export const account = {
  language: 'Language',
  english: 'English',
  bangla: 'বাংলা',
  restaurantDefault: (name: string) => `Restaurant default (${name})`,
  languageSaved: 'Language changed',
  setPasswordTitle: 'Set your password',
  setPasswordIntro: (name: string) =>
    `Hi ${name}, choose your own password to replace the temporary one from your manager.`,
}
```

`src/lib/i18n/staff/en/index.ts`:

```ts
import { account } from './account'
import { common } from './common'
import { nav } from './nav'

// The English staff texts. Its type is the shape every language must match (src/lib/i18n/staff/bn).
export const staffEn = { common, nav, account }

export type StaffText = typeof staffEn
```

`src/lib/i18n/staff/bn/common.ts`:

```ts
import type { StaffText } from '../en'

export const common: StaffText['common'] = {
  save: 'সেভ করুন',
  saving: 'সেভ হচ্ছে…',
  cancel: 'বাতিল',
  close: 'বন্ধ করুন',
  delete: 'মুছে ফেলুন',
  add: 'যোগ করুন',
  edit: 'এডিট করুন',
  remove: 'সরিয়ে দিন',
  back: 'ফিরে যান',
  more: 'আরও',
  moreActions: (name) => `আরও অপশন: ${name}`,
  loading: 'লোড হচ্ছে…',
  tryAgain: 'আবার চেষ্টা করুন',
  somethingWentWrong: 'কিছু একটা ভুল হয়েছে',
  errorPageText: 'পেজটি লোড হয়নি। ইন্টারনেট সংযোগ দেখে আবার চেষ্টা করুন।',
  confirm: 'নিশ্চিত করুন',
  yes: 'হ্যাঁ',
  no: 'না',
  optional: 'ঐচ্ছিক',
  minutes: (n) => `${n} মিনিট`,
  roles: { manager: 'ম্যানেজার', kitchen: 'কিচেন', waiter: 'ওয়েটার' },
  helpTypes: { waiter: 'ওয়েটার ডাকছে', bill: 'বিল চাইছে', water: 'পানি চাইছে' },
  table: (label) => `টেবিল ${label}`,
  orderNo: (no) => `অর্ডার ${no}`,
  round: (n) => `রাউন্ড ${n}`,
}
```

`src/lib/i18n/staff/bn/nav.ts`:

```ts
import type { StaffText } from '../en'

export const nav: StaffText['nav'] = {
  main: 'প্রধান মেনু',
  home: 'হোম',
  kitchen: 'কিচেন',
  live: 'লাইভ টেবিল',
  tables: 'টেবিল',
  menu: 'মেনু',
  staff: 'স্টাফ',
  settings: 'সেটিংস',
  restaurant: 'রেস্টুরেন্ট',
  logOut: 'লগ আউট',
}
```

`src/lib/i18n/staff/bn/account.ts`:

```ts
import type { StaffText } from '../en'

export const account: StaffText['account'] = {
  language: 'ভাষা',
  english: 'English',
  bangla: 'বাংলা',
  restaurantDefault: (name) => `রেস্টুরেন্টের ডিফল্ট (${name})`,
  languageSaved: 'ভাষা বদলানো হয়েছে',
  setPasswordTitle: 'আপনার পাসওয়ার্ড দিন',
  setPasswordIntro: (name) => `${name}, ম্যানেজারের দেওয়া অস্থায়ী পাসওয়ার্ডের বদলে নিজের পাসওয়ার্ড দিন।`,
}
```

`src/lib/i18n/staff/bn/index.ts`:

```ts
import type { StaffText } from '../en'
import { account } from './account'
import { common } from './common'
import { nav } from './nav'

export const staffBn: StaffText = { common, nav, account }
```

Note: `account.english` is `'English'` in both files on purpose (each language is named in its own script); the test's exception regex allows exactly that text.

- [ ] **Step 4: Run the tests**

Run: `npx vitest run tests/unit/staff-i18n.test.ts tests/unit/staff-no-english.test.ts && npx tsc --noEmit -p .`
Expected: PASS, and `tsc` prints nothing.

- [ ] **Step 5: Commit**

```bash
git add src/lib/i18n/staff tests/unit/staff-i18n.test.ts tests/unit/staff-no-english.test.ts
git commit -m "feat: staff dictionaries (English and Bangla), language helpers and the no-English scanner" -m "Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>" -- src/lib/i18n/staff tests/unit/staff-i18n.test.ts tests/unit/staff-no-english.test.ts
```

---

### Task 3: The language reaches every staff page (`CurrentStaff`, provider, layout)

**Files:**
- Modify: `src/lib/auth/staff.ts`
- Create: `src/components/staff-text.tsx`
- Modify: `src/app/app/layout.tsx`, `src/app/app/staff-nav.tsx`, `src/app/app/error.tsx`, `src/app/app/loading.tsx`, `src/app/app/gate-redirect.tsx`, `src/app/app/announcement-banner.tsx`
- Modify: `tests/unit/staff-no-english.test.ts` (add the files above to `GUARDED`)
- Test: `tests/unit/staff-text-provider.test.tsx`

**Interfaces:**
- Consumes: `staffText`, `effectiveStaffLang`, `StaffText` (Task 2); columns from Task 1.
- Produces:
  - `CurrentStaff` gains `lang: Lang` (effective), `personalLang: Lang | null`, `restaurantLang: Lang`.
  - `StaffTextProvider({ lang, children })`, `useT(): StaffText`, `useStaffLang(): Lang` from `src/components/staff-text.tsx`. Outside a provider, `useT()` returns English and `useStaffLang()` returns `'en'` (so shared components still work in the admin panel).
  - Server components use `staffText(staff.lang)`.

- [ ] **Step 1: Write the failing test**

`tests/unit/staff-text-provider.test.tsx`:

```tsx
import { describe, it, expect } from 'vitest'
import { renderToString } from 'react-dom/server'
import { StaffTextProvider, useStaffLang, useT } from '@/components/staff-text'

function Probe() {
  const t = useT()
  return <span>{`${useStaffLang()}|${t.nav.kitchen}|${t.common.minutes(5)}`}</span>
}

describe('StaffTextProvider', () => {
  it('gives Bangla texts inside a Bangla provider, marking the language', () => {
    const html = renderToString(
      <StaffTextProvider lang="bn">
        <Probe />
      </StaffTextProvider>,
    )
    expect(html).toContain('bn|কিচেন|5 মিনিট')
    expect(html).toContain('lang="bn"')
  })
  it('falls back to English outside a provider (admin panel)', () => {
    expect(renderToString(<Probe />)).toContain('en|Kitchen|5 min')
  })
})
```

Check `vitest.config.ts` includes `.test.tsx` files and a JSX transform; if `.tsx` tests are not picked up, add `'tests/**/*.test.tsx'` to `include`.

- [ ] **Step 2: Run it to see it fail**

Run: `npx vitest run tests/unit/staff-text-provider.test.tsx`
Expected: FAIL: cannot find `@/components/staff-text`.

- [ ] **Step 3: Write the provider**

`src/components/staff-text.tsx`:

```tsx
'use client'

import { createContext, useContext } from 'react'
import type { Lang } from '@/lib/i18n'
import { staffText, type StaffText } from '@/lib/i18n/staff'

// The staff screens' language. The layout passes only the language (dictionaries hold functions, which can't come
// from the server); outside a provider (the admin panel) every shared component stays English.
const StaffLangContext = createContext<Lang>('en')

export function StaffTextProvider({ lang, children }: { lang: Lang; children: React.ReactNode }) {
  return (
    <StaffLangContext.Provider value={lang}>
      <div lang={lang} className="contents">
        {children}
      </div>
    </StaffLangContext.Provider>
  )
}

export function useStaffLang(): Lang {
  return useContext(StaffLangContext)
}

export function useT(): StaffText {
  return staffText(useContext(StaffLangContext))
}
```

- [ ] **Step 4: Load the language with the staff record**

In `src/lib/auth/staff.ts`:
- Add `import { isLang, type Lang } from '@/lib/i18n'` and `import { effectiveStaffLang } from '@/lib/i18n/staff'`.
- In `CurrentStaff` add:

```ts
  /** The language for this person's screens: their own choice, else the restaurant default. */
  lang: Lang
  /** Their own choice; null = the restaurant default. */
  personalLang: Lang | null
  /** The restaurant default for staff screens. */
  restaurantLang: Lang
```

- In `loadStaffRow`, change the select to
  `'id, name, role, active, must_change_password, on_shift, lang, restaurant_id, restaurants(name, logo_path, status, default_wait_minutes, staff_lang)'`.
- Just before the final `return` of `resolveStaff`, add:

```ts
  const personalLang: Lang | null = isLang(row.lang) ? row.lang : null
  const restaurantStaffLang = row.restaurants?.staff_lang
  const restaurantLang: Lang = isLang(restaurantStaffLang) ? restaurantStaffLang : 'en'
```

- In the returned `staff` object add:

```ts
      personalLang,
      restaurantLang,
      lang: effectiveStaffLang(personalLang, restaurantLang),
```

Search the tests for objects built as `CurrentStaff` (`grep -rn "restaurantStatus:" tests`) and add `lang: 'en', personalLang: null, restaurantLang: 'en'` to each stand-in so `tsc` passes.

- [ ] **Step 5: Wrap the staff layout and convert the shell**

In `src/app/app/layout.tsx`:
- `const t = staffText(staff.lang)` right after loading `staff`.
- Wrap both returned trees in `<StaffTextProvider lang={staff.lang}> … </StaffTextProvider>`.
- Replace every English text with dictionary texts: `t.account.setPasswordTitle`, `t.account.setPasswordIntro(staff.name)`, `t.nav.logOut`, `t.nav.restaurant`, the role after the name `t.common.roles[staff.role]`, the logo `alt` (add `logoAlt: (name: string) => \`${name} logo\`` to `common` in both languages: Bangla `` `${name} লোগো` ``).

Convert `staff-nav.tsx` (labels from `t.nav`, `aria-label={t.nav.main}`), `error.tsx` (`t.common.somethingWentWrong`, `t.common.errorPageText`, `t.common.tryAgain`), `loading.tsx` (`t.common.loading` for any visible or `aria-label` text), `gate-redirect.tsx` and `announcement-banner.tsx` the same way. Client components use `const t = useT()`; server components use `staffText(staff.lang)` (call `requireStaff()` if the component does not already have `staff`; it is cached per request). Any text the files need that is not in `common`/`nav`/`account` yet is added to the matching English file **and** its Bangla twin, using the glossary.

Add to `GUARDED` in `tests/unit/staff-no-english.test.ts`:

```ts
  'src/app/app/layout.tsx',
  'src/app/app/staff-nav.tsx',
  'src/app/app/error.tsx',
  'src/app/app/loading.tsx',
  'src/app/app/gate-redirect.tsx',
  'src/app/app/announcement-banner.tsx',
```

(`AnnouncementBanner` shows the admin's banner text as typed: that text is data, not a hard-coded string.)

- [ ] **Step 6: Run the checks**

Run: `npx vitest run tests/unit/staff-text-provider.test.tsx tests/unit/staff-no-english.test.ts tests/unit/staff-i18n.test.ts && npx tsc --noEmit -p . && npx eslint src/app/app src/components src/lib/auth src/lib/i18n`
Expected: all PASS, no `tsc` or lint output.

- [ ] **Step 7: Commit**

```bash
git add src/lib/auth/staff.ts src/components/staff-text.tsx src/app/app/layout.tsx src/app/app/staff-nav.tsx src/app/app/error.tsx src/app/app/loading.tsx src/app/app/gate-redirect.tsx src/app/app/announcement-banner.tsx src/lib/i18n/staff tests/unit/staff-text-provider.test.tsx tests/unit/staff-no-english.test.ts
git commit -m "feat: staff pages know their language; the staff shell speaks English or Bangla" -m "Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>" -- src/lib/auth/staff.ts src/components/staff-text.tsx src/app/app/layout.tsx src/app/app/staff-nav.tsx src/app/app/error.tsx src/app/app/loading.tsx src/app/app/gate-redirect.tsx src/app/app/announcement-banner.tsx src/lib/i18n/staff tests/unit/staff-text-provider.test.tsx tests/unit/staff-no-english.test.ts
```

If other test files had to change for the new `CurrentStaff` fields, add them to both path lists.

---

### Task 4: Server messages in Bangla (`translateMessage`, `FormMessage`, `useMessage`)

**Files:**
- Create: `src/lib/i18n/staff/messages.ts`
- Modify: `src/components/form-message.tsx`, `src/components/staff-text.tsx`
- Test: `tests/unit/staff-messages.test.ts`

**Interfaces:**
- Consumes: `Lang`; `useStaffLang()` (Task 3).
- Produces: `translateMessage(lang: Lang, text: string): string`; `useMessage(): (text: string) => string` in `src/components/staff-text.tsx`; `FormMessage` shows the translated text automatically inside staff screens.

- [ ] **Step 1: Write the failing test (table, patterns and the coverage scanner)**

`tests/unit/staff-messages.test.ts`:

```ts
import { describe, it, expect } from 'vitest'
import { readFileSync, readdirSync, statSync } from 'node:fs'
import { join } from 'node:path'
import { translateMessage } from '@/lib/i18n/staff/messages'
import { IMAGE_ERRORS } from '@/lib/images'
import { GENERIC_ERROR } from '@/lib/forms'

describe('translateMessage', () => {
  it('translates known messages and leaves English alone', () => {
    expect(translateMessage('bn', 'Photo saved')).toBe('ছবি সেভ হয়েছে')
    expect(translateMessage('en', 'Photo saved')).toBe('Photo saved')
  })
  it('keeps an unknown message in English rather than failing', () => {
    expect(translateMessage('bn', 'Something brand new')).toBe('Something brand new')
  })
  it('translates messages with values through patterns', () => {
    expect(translateMessage('bn', 'Option group 1, option 2: Enter an extra price like 0, 20 or 20.50')).toBe(
      'অপশন গ্রুপ 1, অপশন 2: বাড়তি দাম লিখুন, যেমন 0, 20 বা 20.50',
    )
    expect(translateMessage('bn', 'Added 4 dishes to your menu.')).toBe('মেনুতে 4টি খাবার যোগ হয়েছে।')
  })
  it('covers the shared message constants', () => {
    for (const text of [...Object.values(IMAGE_ERRORS), GENERIC_ERROR]) {
      expect(translateMessage('bn', text), text).not.toBe(text)
    }
  })
})

// Every English message a staff action can return. Files: staff actions and the shared libraries they use.
const SOURCES = [
  'src/app/app',
  'src/app/login/actions.ts',
  'src/app/signup/actions.ts',
  'src/app/auth/recovery/actions.ts',
  'src/lib/actions.ts',
  'src/lib/forms.ts',
  'src/lib/images.ts',
  'src/lib/limits.ts',
  'src/lib/validation.ts',
  'src/lib/menu/schemas.ts',
  'src/lib/menu-import/status.ts',
  'src/lib/menu-import/apply.ts',
  'src/lib/orders/errors.ts',
  'src/lib/help/errors.ts',
  'src/lib/staff/accounts.ts',
  'src/lib/tables.ts',
  'src/lib/storage.ts',
]

function files(path: string): string[] {
  if (statSync(path).isFile()) return [path]
  return readdirSync(path).flatMap((name) => files(join(path, name))).filter((file) => /actions\.ts$/.test(file))
}

const LITERALS = [
  /\b(?:error|message):\s*'([^'\n]+)'/g,
  /^export const [A-Z_]+\s*=\s*'([^'\n]+)'/gm,
  /\.(?:min|max|regex|length|email|refine)\([^'\n]*'([^'\n]+)'\)/g,
  /\{\s*error:\s*'([^'\n]+)'\s*\}/g,
]

function messagesIn(file: string): string[] {
  const source = readFileSync(file, 'utf8')
  return LITERALS.flatMap((re) => [...source.matchAll(re)].map((match) => match[1]))
    .filter((text) => /[a-z]{2,}/.test(text) && /\s/.test(text))
}

describe('every staff-facing server message has Bangla', () => {
  const all = [...new Set(SOURCES.flatMap((source) => files(source)).flatMap(messagesIn))]
  it('found the messages', () => {
    expect(all.length).toBeGreaterThan(50)
  })
  it.each(all.map((text) => [text]))('%s', (text) => {
    expect(translateMessage('bn', text)).not.toBe(text)
  })
})
```

`files()` keeps only `actions.ts` files when walking a folder; single files listed explicitly are always read. If `GENERIC_ERROR` lives somewhere other than `src/lib/forms.ts` (`grep -rn "GENERIC_ERROR =" src/lib`), import it from there.

- [ ] **Step 2: Run it to see it fail**

Run: `npx vitest run tests/unit/staff-messages.test.ts`
Expected: FAIL: cannot find `@/lib/i18n/staff/messages`.

- [ ] **Step 3: Write the table and patterns**

`src/lib/i18n/staff/messages.ts`:

```ts
import type { Lang } from '@/lib/i18n'

// Server actions return English messages (many come from shared schemas and constants). Staff screens show them in
// the staff member's language through this table, at the point of display (FormMessage, useMessage). A message with
// no entry stays English. tests/unit/staff-messages.test.ts finds every message staff actions can return and fails
// on any without a Bangla entry or pattern.

const BN: Record<string, string> = {
  'Photo saved': 'ছবি সেভ হয়েছে',
  'Settings saved': 'সেটিংস সেভ হয়েছে',
  'Language changed': 'ভাষা বদলানো হয়েছে',
  'Images must be 4 MB or smaller': 'ছবি 4 MB বা তার কম হতে হবে',
  'Upload a JPEG, PNG or WebP image': 'JPEG, PNG বা WebP ছবি দিন',
  'Choose an image to upload': 'আপলোড করার জন্য একটি ছবি বেছে নিন',
  'Enter a price like 250 or 250.50': 'দাম লিখুন, যেমন 250 বা 250.50',
  'Enter a Bangladeshi mobile number like 01712-345678': 'বাংলাদেশি মোবাইল নম্বর লিখুন, যেমন 01712-345678',
  'Pick a role': 'একটি রোল বেছে নিন',
  'Move or delete its dishes first': 'আগে এর খাবারগুলো সরান বা মুছে ফেলুন',
  "Minimum choices can't be more than maximum": 'সর্বনিম্ন বাছাই সর্বোচ্চের বেশি হতে পারবে না',
  // …one entry for every message the scanner in tests/unit/staff-messages.test.ts reports (Step 4).
}

type Pattern = { re: RegExp; bn: (...groups: string[]) => string }

const PATTERNS: Pattern[] = [
  {
    re: /^Option group (\d+), option (\d+): Enter an extra price like 0, 20 or 20\.50$/,
    bn: (group, option) => `অপশন গ্রুপ ${group}, অপশন ${option}: বাড়তি দাম লিখুন, যেমন 0, 20 বা 20.50`,
  },
  { re: /^Added (\d+) dish(?:es)? to your menu\.$/, bn: (n) => `মেনুতে ${n}টি খাবার যোগ হয়েছে।` },
  // …one pattern for each message built with values (the scanner shows the template's fixed parts).
]

export function translateMessage(lang: Lang, text: string): string {
  if (lang === 'en') return text
  const exact = BN[text]
  if (exact) return exact
  for (const pattern of PATTERNS) {
    const match = text.match(pattern.re)
    if (match) return pattern.bn(...match.slice(1))
  }
  return text
}
```

- [ ] **Step 4: Fill the table until the scanner passes**

Run: `npx vitest run tests/unit/staff-messages.test.ts 2>&1 | grep "✗\|×" `
Each failing line is an English message with no Bangla. Add each one to `BN` (or a pattern when the message is built from a template with values, such as `limitMessage`, `fixLinesMessage`, `flagsMessage`, `addedMessage`, `photosMissedMessage`, `importRpcError` texts), translating with the glossary. Messages coming from template literals in the sources (`` `…${x}…` ``) are not found by the scanner; search for them with `grep -rn "error: \`\|message: \`" src/app/app src/lib` and add a pattern for each. Repeat until the test passes.

- [ ] **Step 5: Translate where messages are shown**

Add to `src/components/staff-text.tsx`:

```tsx
import { translateMessage } from '@/lib/i18n/staff/messages'

/** Server messages (English) in this screen's language. Outside staff screens: unchanged. */
export function useMessage(): (text: string) => string {
  const lang = useStaffLang()
  return (text) => translateMessage(lang, text)
}
```

Change `src/components/form-message.tsx` to:

```tsx
'use client'

import type { FormState } from '@/lib/forms'
import { useMessage } from './staff-text'

export function FormMessage({ state }: { state: FormState }) {
  const message = useMessage()
  if (state.error) return <p role="alert" className="mt-1 text-sm font-medium text-red-700">{message(state.error)}</p>
  if (state.message) return <p role="status" className="mt-1 text-sm font-medium text-brand-strong">{message(state.message)}</p>
  return null
}
```

Find staff screens that show a server message without `FormMessage` (`grep -rn "\.error}\|\.message}" src/app/app --include=*.tsx`) and wrap each in `message(...)` from `useMessage()`.

- [ ] **Step 6: Run the checks**

Run: `npx vitest run && npx tsc --noEmit -p . && npx eslint src tests`
Expected: all unit tests pass (1044 + the new ones), no `tsc` or lint output.

- [ ] **Step 7: Commit**

```bash
git add src/lib/i18n/staff/messages.ts src/components/form-message.tsx src/components/staff-text.tsx tests/unit/staff-messages.test.ts
git commit -m "feat: server messages shown in the staff member's language" -m "Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>" -- src/lib/i18n/staff/messages.ts src/components/form-message.tsx src/components/staff-text.tsx tests/unit/staff-messages.test.ts
```

Add any staff screen files changed in Step 5 to both path lists.

---

### Task 5: Language switches (account menu, manager default, pages before login)

**Files:**
- Create: `src/app/app/language-menu.tsx`, `src/components/auth-language-switch.tsx`, `src/app/language-actions.ts`, `src/lib/i18n/staff-server.ts`
- Modify: `src/app/app/actions.ts` (`setMyLanguage`), `src/app/app/layout.tsx` (menu in the header and on the set-password screen), `src/lib/validation.ts` (`staffLang` in the settings schema), `src/app/app/settings/actions.ts`, `src/app/app/settings/settings-form.tsx`, `src/app/app/settings/page.tsx`, `src/lib/app/cached-setup.ts`
- Modify: `src/app/login/page.tsx`, `src/app/login/login-form.tsx`, `src/app/signup/page.tsx`, `src/app/signup/signup-form.tsx`, `src/app/auth/recovery/page.tsx`, `src/app/auth/recovery/recovery-form.tsx`, `src/app/suspended/page.tsx`
- Create: `src/lib/i18n/staff/en/auth.ts`, `src/lib/i18n/staff/bn/auth.ts`, `src/lib/i18n/staff/en/settings.ts`, `src/lib/i18n/staff/bn/settings.ts` (register both areas in `en/index.ts` and `bn/index.ts`)
- Test: `tests/unit/language-actions.test.ts`; update `tests/unit/validation.test.ts`

**Interfaces:**
- Consumes: `set_my_language` RPC, `restaurants.staff_lang` (Task 1); `STAFF_LANG_COOKIE`, `staffText` (Task 2); `CurrentStaff.lang/personalLang/restaurantLang`, `useT` (Task 3).
- Produces:
  - `setMyLanguage(choice: 'en' | 'bn' | 'default'): Promise<{ error?: string }>` in `src/app/app/actions.ts`
  - `setAuthLanguage(lang: 'en' | 'bn'): Promise<void>` in `src/app/language-actions.ts`
  - `getAuthPageLang(): Promise<Lang>` in `src/lib/i18n/staff-server.ts`
  - `Settings` (from `src/lib/validation.ts`) gains `staffLang: Lang`
  - Areas `auth` and `settings` in the dictionaries.

- [ ] **Step 1: Write the failing tests**

`tests/unit/language-actions.test.ts`:

```ts
import { describe, it, expect, vi, beforeEach } from 'vitest'

const state = vi.hoisted(() => ({
  rpc: [] as { fn: string; args: unknown }[],
  rpcError: null as { code: string; message: string } | null,
  cookies: [] as { name: string; value: string; options: unknown }[],
  revalidated: [] as string[],
}))

vi.mock('server-only', () => ({}))
vi.mock('next/cache', () => ({ revalidatePath: (path: string) => state.revalidated.push(path) }))
vi.mock('next/headers', () => ({
  cookies: async () => ({ set: (name: string, value: string, options: unknown) => state.cookies.push({ name, value, options }) }),
}))
vi.mock('@/lib/auth/staff', () => ({ requireStaff: async () => ({ staffId: 's1', restaurantId: 'r1', lang: 'en' }) }))
vi.mock('@/lib/supabase/server', () => ({
  createClient: async () => ({
    rpc: async (fn: string, args: unknown) => {
      state.rpc.push({ fn, args })
      return { data: null, error: state.rpcError }
    },
  }),
}))

import { setMyLanguage } from '@/app/app/actions'
import { setAuthLanguage } from '@/app/language-actions'

beforeEach(() => {
  state.rpc = []
  state.rpcError = null
  state.cookies = []
  state.revalidated = []
  vi.spyOn(console, 'error').mockImplementation(() => {})
})

describe('setMyLanguage', () => {
  it('saves Bangla on the account, remembers it for the login page and refreshes the staff app', async () => {
    expect(await setMyLanguage('bn')).toEqual({})
    expect(state.rpc).toEqual([{ fn: 'set_my_language', args: { p_lang: 'bn' } }])
    expect(state.cookies[0]).toMatchObject({ name: 'staff_lang', value: 'bn' })
    expect(state.revalidated).toEqual(['/app'])
  })
  it('"Restaurant default" clears the personal choice', async () => {
    await setMyLanguage('default')
    expect(state.rpc).toEqual([{ fn: 'set_my_language', args: { p_lang: null } }])
  })
  it('refuses anything else without calling the database', async () => {
    expect(await setMyLanguage('fr' as never)).toEqual({ error: 'Choose English or Bangla' })
    expect(state.rpc).toEqual([])
  })
  it('reports a database failure in general words', async () => {
    state.rpcError = { code: 'XX000', message: 'boom' }
    expect((await setMyLanguage('bn')).error).toBeTruthy()
  })
})

describe('setAuthLanguage', () => {
  it('remembers the choice on this phone for a year', async () => {
    await setAuthLanguage('bn')
    expect(state.cookies[0]).toMatchObject({ name: 'staff_lang', value: 'bn' })
    expect(state.cookies[0].options).toMatchObject({ maxAge: 60 * 60 * 24 * 365, sameSite: 'lax', path: '/' })
  })
  it('ignores anything that is not a language', async () => {
    await setAuthLanguage('xx' as never)
    expect(state.cookies).toEqual([])
  })
})
```

In `tests/unit/validation.test.ts`, add to the settings-form tests (follow the file's helpers for building the form):

```ts
it('reads the staff language default, English when missing', () => {
  // build a valid settings form with staffLang 'bn' → parsed.data.staffLang === 'bn'
  // the same form without staffLang → 'en'; with 'fr' → a failed parse
})
```

Write these three cases as real assertions using the existing settings form builder in that file.

`src/app/app/actions.ts` already exports other actions (`signOut`, …); if importing it pulls in modules the mocks above don't cover (for example `@/lib/supabase/admin`), add a `vi.mock` for each, returning stand-ins, so the test never reaches a real service.

- [ ] **Step 2: Run them to see them fail**

Run: `npx vitest run tests/unit/language-actions.test.ts tests/unit/validation.test.ts`
Expected: FAIL (`setMyLanguage` / `setAuthLanguage` not exported; `staffLang` missing).

- [ ] **Step 3: Write the actions**

Append to `src/app/app/actions.ts` (it already has `'use server'`):

```ts
import { cookies } from 'next/headers'
import { revalidatePath } from 'next/cache'
import { requireStaff } from '@/lib/auth/staff'
import { createClient } from '@/lib/supabase/server'
import { fail } from '@/lib/actions'
import { STAFF_LANG_COOKIE } from '@/lib/i18n/staff'

const LANG_COOKIE_OPTIONS = { maxAge: 60 * 60 * 24 * 365, sameSite: 'lax', path: '/', httpOnly: false } as const

/** The signed-in staff member's own language ('default' = follow the restaurant). */
export async function setMyLanguage(choice: 'en' | 'bn' | 'default'): Promise<{ error?: string }> {
  if (choice !== 'en' && choice !== 'bn' && choice !== 'default') return { error: 'Choose English or Bangla' }
  await requireStaff()
  const supabase = await createClient()
  const { error } = await supabase.rpc('set_my_language', { p_lang: choice === 'default' ? null : choice })
  if (error) return { error: fail('set language', error) }
  // The login page shows the same language after logging out.
  if (choice !== 'default') (await cookies()).set(STAFF_LANG_COOKIE, choice, LANG_COOKIE_OPTIONS)
  revalidatePath('/app', 'layout')
  return {}
}
```

(Merge the imports with the file's existing ones. The test expects `revalidatePath` to receive `'/app'`; the second argument `'layout'` is fine because the mock records only the first.)

`src/app/language-actions.ts`:

```ts
'use server'

import { cookies } from 'next/headers'
import { isLang } from '@/lib/i18n'
import { STAFF_LANG_COOKIE } from '@/lib/i18n/staff'

/** The language of the pages before login, kept on this phone. */
export async function setAuthLanguage(lang: 'en' | 'bn'): Promise<void> {
  if (!isLang(lang)) return
  ;(await cookies()).set(STAFF_LANG_COOKIE, lang, { maxAge: 60 * 60 * 24 * 365, sameSite: 'lax', path: '/', httpOnly: false })
}
```

`src/lib/i18n/staff-server.ts`:

```ts
import 'server-only'
import { cookies, headers } from 'next/headers'
import { pickLang, type Lang } from '@/lib/i18n'
import { STAFF_LANG_COOKIE } from '@/lib/i18n/staff'

/** Language of the pages before login: the staff_lang cookie, else Accept-Language, else English. */
export async function getAuthPageLang(): Promise<Lang> {
  const [cookieStore, headerList] = await Promise.all([cookies(), headers()])
  return pickLang(cookieStore.get(STAFF_LANG_COOKIE)?.value, headerList.get('accept-language'))
}
```

Add `'Choose English or Bangla': 'English বা বাংলা বেছে নিন'` to `BN` in `src/lib/i18n/staff/messages.ts`.

- [ ] **Step 4: The settings default**

In `src/lib/validation.ts`: add `staffLang: z.enum(['en', 'bn'], { error: 'Choose English or Bangla' })` to `settingsSchema`, and in `parseSettingsForm` add `staffLang: form.get('staffLang') ?? 'en'`.
In `src/app/app/settings/actions.ts` `updateSettings`: add `staff_lang: settings.staffLang` to the update.
In `src/lib/app/cached-setup.ts` `loadCachedRestaurantSettings`: add `staff_lang` to the select.
In `src/app/app/settings/page.tsx`: pass `staffLang: isLang(restaurant.staff_lang) ? restaurant.staff_lang : 'en'` in `initial`.
In `src/app/app/settings/settings-form.tsx`: add, after the wait-time field,

```tsx
      <div>
        <Select
          label={t.settings.staffLanguage}
          name="staffLang"
          defaultValue={v?.staffLang ?? initial.staffLang}
          options={[
            { value: 'en', label: 'English' },
            { value: 'bn', label: 'বাংলা' },
          ]}
        />
        <p className="mt-1 text-sm text-muted">{t.settings.staffLanguageHint}</p>
      </div>
```

with `const t = useT()` and `Select` imported from `@/components/field`. Create the `settings` area (English and Bangla) with at least `staffLanguage: 'Staff screens default to'` / `'স্টাফ স্ক্রিনের ডিফল্ট ভাষা'` and `staffLanguageHint: 'Each person can change their own language from their name at the top.'` / `'প্রত্যেকে উপরে নিজের নামের পাশ থেকে নিজের ভাষা বদলাতে পারেন।'`. (Task 13 converts the rest of the settings page into this area.)

- [ ] **Step 5: The account menu**

`src/app/app/language-menu.tsx`:

```tsx
'use client'

import { useTransition } from 'react'
import type { Lang } from '@/lib/i18n'
import { useT } from '@/components/staff-text'
import { setMyLanguage } from './actions'

/** "Language: English / বাংলা / Restaurant default" for the signed-in staff member. */
export function LanguageMenu({ personal, restaurantDefault }: { personal: Lang | null; restaurantDefault: Lang }) {
  const t = useT()
  const [pending, startTransition] = useTransition()
  const value = personal ?? 'default'
  const defaultName = restaurantDefault === 'bn' ? t.account.bangla : t.account.english
  return (
    <label className="flex items-center gap-2 text-sm text-neutral-600">
      <span>{t.account.language}</span>
      <select
        className="input min-h-9 w-auto py-1"
        value={value}
        disabled={pending}
        onChange={(event) => {
          const choice = event.target.value as Lang | 'default'
          startTransition(async () => {
            await setMyLanguage(choice)
          })
        }}
      >
        <option value="en">{t.account.english}</option>
        <option value="bn">{t.account.bangla}</option>
        <option value="default">{t.account.restaurantDefault(defaultName)}</option>
      </select>
    </label>
  )
}
```

In `src/app/app/layout.tsx`, render `<LanguageMenu personal={staff.personalLang} restaurantDefault={staff.restaurantLang} />` in the header before the log-out form, and on the set-password screen above the form.

- [ ] **Step 6: Pages before login**

`src/components/auth-language-switch.tsx`:

```tsx
'use client'

import { useRouter } from 'next/navigation'
import { useTransition } from 'react'
import type { Lang } from '@/lib/i18n'
import { setAuthLanguage } from '@/app/language-actions'

export function AuthLanguageSwitch({ lang }: { lang: Lang }) {
  const router = useRouter()
  const [pending, startTransition] = useTransition()
  const choose = (next: Lang) =>
    startTransition(async () => {
      await setAuthLanguage(next)
      router.refresh()
    })
  return (
    <div role="group" aria-label="Language / ভাষা" className="flex justify-center gap-1 text-sm">
      {(['en', 'bn'] as const).map((option) => (
        <button
          key={option}
          type="button"
          disabled={pending}
          aria-pressed={lang === option}
          onClick={() => choose(option)}
          className={`rounded-md px-2.5 py-1 font-medium ${lang === option ? 'bg-ink text-white' : 'text-neutral-600 hover:bg-mist'}`}
        >
          {option === 'en' ? 'English' : 'বাংলা'}
        </button>
      ))}
    </div>
  )
}
```

Create the `auth` area (English and Bangla) holding every text of `src/app/login/page.tsx`, `login-form.tsx`, `src/app/signup/page.tsx`, `signup-form.tsx`, `src/app/auth/recovery/page.tsx`, `recovery-form.tsx` and `src/app/suspended/page.tsx`. In each page: `const lang = await getAuthPageLang()`, `const t = staffText(lang)`, pass texts to `AuthShell` (`title={t.auth.logInTitle}` …), render `<AuthLanguageSwitch lang={lang} />` at the top of the card's children, and wrap the page in `<StaffTextProvider lang={lang}>` so the client forms can `useT()`. Convert the forms' labels, buttons and messages to `t.auth.*`. Do not touch `src/app/admin/**`; `AuthShell` keeps its English defaults for the admin login.

Add all files converted in Steps 4–6 to `GUARDED`:

```ts
  'src/app/app/language-menu.tsx',
  'src/app/app/settings/settings-form.tsx',
  'src/app/login/page.tsx',
  'src/app/login/login-form.tsx',
  'src/app/signup/page.tsx',
  'src/app/signup/signup-form.tsx',
  'src/app/auth/recovery/page.tsx',
  'src/app/auth/recovery/recovery-form.tsx',
  'src/app/suspended/page.tsx',
```

(`AuthLanguageSwitch` contains `'English'`/`aria-label="Language / ভাষা"` on purpose and is not guarded.)

- [ ] **Step 7: Run the checks**

Run: `npx vitest run && npx tsc --noEmit -p . && npx eslint src tests`
Expected: all pass. Then run the existing e2e that cover login, sign-up and settings to confirm English still works:
`caffeinate -i npx playwright test e2e/auth.spec.ts e2e/settings.spec.ts --workers=1` (use the spec names that exist: `ls e2e`).
Expected: all pass.

- [ ] **Step 8: Commit**

```bash
git add src/app/app/language-menu.tsx src/app/app/actions.ts src/app/app/layout.tsx src/app/language-actions.ts src/components/auth-language-switch.tsx src/lib/i18n src/lib/validation.ts src/app/app/settings src/lib/app/cached-setup.ts src/app/login src/app/signup src/app/auth/recovery src/app/suspended tests/unit/language-actions.test.ts tests/unit/validation.test.ts tests/unit/staff-no-english.test.ts
git commit -m "feat: staff choose their language; managers set the restaurant default; login pages switch too" -m "Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>" -- src/app/app/language-menu.tsx src/app/app/actions.ts src/app/app/layout.tsx src/app/language-actions.ts src/components/auth-language-switch.tsx src/lib/i18n src/lib/validation.ts src/app/app/settings src/lib/app/cached-setup.ts src/app/login src/app/signup src/app/auth/recovery src/app/suspended tests/unit/language-actions.test.ts tests/unit/validation.test.ts tests/unit/staff-no-english.test.ts
```

---

### Task 6: Push notifications in each recipient's language

**Files:**
- Create: `src/lib/i18n/staff/en/push.ts`, `src/lib/i18n/staff/bn/push.ts` (register in both `index.ts`)
- Modify: `src/lib/push/messages.ts`, `src/lib/push/schemas.ts`, `src/lib/push/notify.ts`, `src/lib/push/send.ts`, `src/app/api/push/escalations/route.ts`
- Test: update `tests/unit/push-messages.test.ts`, `tests/unit/push-notify.test.ts`, `tests/unit/push-schemas.test.ts`; check `tests/unit/push-send.test.ts`

**Interfaces:**
- Consumes: `push_recipients` rows with `lang` (Task 1); `staffText` (Task 2).
- Produces:
  - Message builders take the language first: `helpCallMessage(lang, call)`, `escalationMessage(lang, call)`, `orderReadyMessage(lang, order)`, `pendingOrderMessage(lang, order)`.
  - `pushRecipientSchema` gains `lang: Lang` (missing or unknown → `'en'`).
  - `sendLocalized(recipients, build: (lang: Lang) => PushMessage): Promise<SendResult>` in `send.ts`: groups recipients by language and sends each group its own message; returns the summed result.

- [ ] **Step 1: Write the failing tests**

In `tests/unit/push-messages.test.ts`, update the existing calls to pass `'en'` first (their expected English output stays the same), and add:

```ts
describe('in Bangla', () => {
  it('writes a help call in Bangla with English digits', () => {
    expect(helpCallMessage('bn', { callId: 'c1', tableLabel: 'T4', type: 'bill' })).toEqual({
      title: 'টেবিল T4: বিল চাইছে',
      body: 'কলের তালিকা খুলতে ট্যাপ করুন।',
      tag: 'help-c1',
      url: '/app/live',
    })
  })
  it('writes an escalation with its waiting time', () => {
    expect(escalationMessage('bn', { callId: 'c1', tableLabel: 'T4', type: 'water', escalationCount: 2 }).body).toBe(
      'পানি চাইছে · 4 মিনিট ধরে কেউ নেয়নি',
    )
  })
  it('writes ready and new-table messages', () => {
    const order = { orderId: 'o1', tableLabel: 'T2', roundNo: 1, orderNo: 12 }
    expect(orderReadyMessage('bn', order).title).toBe('রেডি: টেবিল T2')
    expect(pendingOrderMessage('bn', order).body).toBe('অর্ডার #12 · রাউন্ড 1 আপনার নিশ্চিতকরণের অপেক্ষায়।')
  })
})
```

In `tests/unit/push-schemas.test.ts` add: a recipient row with `lang: 'bn'` parses to `lang: 'bn'`; without `lang` or with `lang: 'xx'` parses to `'en'`.

In `tests/unit/push-notify.test.ts`, make the mocked `push_recipients` return two recipients, one `'en'` and one `'bn'`, and assert `sendPush` (mocked) was called twice: once with the English recipient and an English title, once with the Bangla recipient and a Bangla title. Follow the file's existing mocking pattern.

- [ ] **Step 2: Run them to see them fail**

Run: `npx vitest run tests/unit/push-messages.test.ts tests/unit/push-schemas.test.ts tests/unit/push-notify.test.ts`
Expected: FAIL.

- [ ] **Step 3: Write the push area and the builders**

`src/lib/i18n/staff/en/push.ts`:

```ts
export const push = {
  helpTitle: (table: string, what: string) => `Table ${table}: ${what}`,
  helpBody: 'Tap to open the calls list.',
  escalationTitle: (table: string) => `Still waiting: Table ${table}`,
  escalationBody: (what: string, minutes: number) => `${what} · nobody has taken it for ${minutes} min`,
  readyTitle: (table: string) => `Ready: Table ${table}`,
  readyBody: (orderNo: string, round: number) => `Order ${orderNo} · Round ${round} is ready to serve.`,
  pendingTitle: (table: string) => `New table: ${table}`,
  pendingBody: (orderNo: string, round: number) => `Order ${orderNo} · Round ${round} is waiting for your confirmation.`,
}
```

`src/lib/i18n/staff/bn/push.ts`:

```ts
import type { StaffText } from '../en'

export const push: StaffText['push'] = {
  helpTitle: (table, what) => `টেবিল ${table}: ${what}`,
  helpBody: 'কলের তালিকা খুলতে ট্যাপ করুন।',
  escalationTitle: (table) => `এখনো অপেক্ষায়: টেবিল ${table}`,
  escalationBody: (what, minutes) => `${what} · ${minutes} মিনিট ধরে কেউ নেয়নি`,
  readyTitle: (table) => `রেডি: টেবিল ${table}`,
  readyBody: (orderNo, round) => `অর্ডার ${orderNo} · রাউন্ড ${round} সার্ভ করার জন্য রেডি।`,
  pendingTitle: (table) => `নতুন টেবিল: ${table}`,
  pendingBody: (orderNo, round) => `অর্ডার ${orderNo} · রাউন্ড ${round} আপনার নিশ্চিতকরণের অপেক্ষায়।`,
}
```

In `src/lib/push/messages.ts`, replace the four builders:

```ts
import type { Lang } from '@/lib/i18n'
import { staffText } from '@/lib/i18n/staff'

export function helpCallMessage(lang: Lang, call: { callId: string; tableLabel: string; type: HelpType }): PushMessage {
  const t = staffText(lang)
  return {
    title: t.push.helpTitle(call.tableLabel, t.common.helpTypes[call.type]),
    body: t.push.helpBody,
    tag: `help-${call.callId}`,
    url: LIVE,
  }
}

export function escalationMessage(
  lang: Lang,
  call: { callId: string; tableLabel: string; type: HelpType; escalationCount: number },
): PushMessage {
  const t = staffText(lang)
  return {
    title: t.push.escalationTitle(call.tableLabel),
    body: t.push.escalationBody(t.common.helpTypes[call.type], call.escalationCount * ESCALATION_MINUTES),
    tag: `help-${call.callId}`,
    url: LIVE,
  }
}

export function orderReadyMessage(
  lang: Lang,
  order: { orderId: string; tableLabel: string; roundNo: number; orderNo: number },
): PushMessage {
  const t = staffText(lang)
  return {
    title: t.push.readyTitle(order.tableLabel),
    body: t.push.readyBody(formatOrderNo(order.orderNo), order.roundNo),
    tag: `order-${order.orderId}`,
    url: LIVE,
  }
}

export function pendingOrderMessage(
  lang: Lang,
  order: { orderId: string; tableLabel: string; roundNo: number; orderNo: number },
): PushMessage {
  const t = staffText(lang)
  return {
    title: t.push.pendingTitle(order.tableLabel),
    body: t.push.pendingBody(formatOrderNo(order.orderNo), order.roundNo),
    tag: `order-${order.orderId}`,
    url: LIVE,
  }
}
```

Remove the now-unused `STAFF_HELP_LABEL` import from this file. Keep `STAFF_HELP_LABEL` in `src/lib/help/schemas.ts` only if something else still uses it (`grep -rn STAFF_HELP_LABEL src`); the English and Bangla texts now live in `common.helpTypes`.

- [ ] **Step 4: Recipients carry their language; send per language**

In `src/lib/push/schemas.ts`:

```ts
export const pushRecipientSchema = z.object({
  id: z.string(),
  endpoint: z.string(),
  p256dh: z.string(),
  auth: z.string(),
  // The recipient's screen language (push_recipients, 20261202000100_staff_language.sql).
  lang: z.enum(['en', 'bn']).catch('en').default('en'),
})
```

In `src/lib/push/send.ts`, add below `sendPush`:

```ts
import type { Lang } from '@/lib/i18n'

/** One message per language: each recipient gets the push in their own language. */
export async function sendLocalized(
  recipients: PushRecipient[],
  build: (lang: Lang) => PushMessage,
): Promise<SendResult> {
  const byLang = new Map<Lang, PushRecipient[]>()
  for (const recipient of recipients) {
    const lang = recipient.lang ?? 'en'
    byLang.set(lang, [...(byLang.get(lang) ?? []), recipient])
  }
  const results = await Promise.all([...byLang].map(([lang, group]) => sendPush(group, build(lang))))
  return results.reduce(
    (sum, result) => ({ sent: sum.sent + result.sent, pruned: sum.pruned + result.pruned, failed: sum.failed + result.failed }),
    { sent: 0, pruned: 0, failed: 0 },
  )
}
```

Check `SendResult`'s field names in `send.ts` and match them. In `src/lib/push/notify.ts`, change `sendToAudience(restaurantId, audience, message)` to take `build: (lang: Lang) => PushMessage` and call `sendLocalized(recipients.data, build)`; callers pass `(lang) => helpCallMessage(lang, call)` and so on. In `src/app/api/push/escalations/route.ts`, replace `sendPush(escalation.recipients, escalationMessage(escalation))` with `sendLocalized(escalation.recipients, (lang) => escalationMessage(lang, escalation))` (the escalation schema's `recipients` uses `recipientsSchema`, so it carries `lang`).

- [ ] **Step 5: Run the checks**

Run: `npx vitest run && npx tsc --noEmit -p . && npx eslint src tests`
Expected: all pass.

- [ ] **Step 6: Commit**

```bash
git add src/lib/i18n/staff src/lib/push src/app/api/push/escalations/route.ts tests/unit/push-messages.test.ts tests/unit/push-notify.test.ts tests/unit/push-schemas.test.ts tests/unit/push-send.test.ts
git commit -m "feat: staff push notifications in each recipient's language" -m "Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>" -- src/lib/i18n/staff src/lib/push src/app/api/push/escalations/route.ts tests/unit/push-messages.test.ts tests/unit/push-notify.test.ts tests/unit/push-schemas.test.ts tests/unit/push-send.test.ts
```

---

## Converting a screen area (Tasks 7–13)

Tasks 7–13 each convert one area of the staff app. They all follow this procedure, shown here once with a real example; each task lists its files, its area name and anything special.

**Procedure for every file in the task's list:**
1. Read the file. For each text a person reads (JSX text, `aria-label`, `title`, `alt`, `placeholder`, `label`, `description`, `hint`, `message`, `confirm` props, button texts, empty states, strings built for display such as `` `Due in ${n} min` ``), add a key to the area's English dictionary `src/lib/i18n/staff/en/<area>.ts` with exactly the current English text (texts with values become functions), and the same key to `src/lib/i18n/staff/bn/<area>.ts` in Bangla using the glossary. Keep English wording identical so existing e2e tests (which look for English) still pass.
2. Replace the text in the file: client components `const t = useT()` (from `@/components/staff-text`); server components `const t = staffText(staff.lang)` (from `@/lib/i18n/staff`, with `staff` from `requireStaff`, which is cached per request). Dates: `staffDateFormat(lang, options)` instead of `new Intl.DateTimeFormat('en-GB', …)`; in client components get `lang` from `useStaffLang()`.
3. Display labels that live in `src/lib/**` and are only used for display (status labels, `STAFF_STATUS_LABEL`, `readyMessage`, `dishCountText`, …): move them into the area dictionary and delete the English constant when nothing else uses it; when a lib function also feeds server messages, leave it and add its text to `translateMessage` (Task 4's table) instead.
4. Add the file to `GUARDED` in `tests/unit/staff-no-english.test.ts`.
5. Register the new area in `src/lib/i18n/staff/en/index.ts` and `bn/index.ts` (first file of the area only).

**Example (from Task 7): `src/app/app/kitchen/sold-out-list.tsx`.** Before:

```tsx
<section aria-label="Sold out today" className="card">
  <h2 className="text-base font-semibold text-ink">Sold out today</h2>
  …
  <button aria-label={`Mark sold out: ${dish.name_en}`}>Mark sold out</button>
```

`src/lib/i18n/staff/en/kitchen.ts` gains:

```ts
  soldOutToday: 'Sold out today',
  markSoldOut: 'Mark sold out',
  markSoldOutDish: (name: string) => `Mark sold out: ${name}`,
  markInStock: 'Mark in stock',
  markInStockDish: (name: string) => `Mark in stock: ${name}`,
```

`src/lib/i18n/staff/bn/kitchen.ts` gains:

```ts
  soldOutToday: 'আজ শেষ',
  markSoldOut: 'শেষ হিসেবে চিহ্নিত করুন',
  markSoldOutDish: (name) => `শেষ হিসেবে চিহ্নিত করুন: ${name}`,
  markInStock: 'আবার পাওয়া যাচ্ছে',
  markInStockDish: (name) => `আবার পাওয়া যাচ্ছে: ${name}`,
```

After:

```tsx
const t = useT()
…
<section aria-label={t.kitchen.soldOutToday} className="card">
  <h2 className="text-base font-semibold text-ink">{t.kitchen.soldOutToday}</h2>
  …
  <button aria-label={t.kitchen.markSoldOutDish(dish.name_en)}>{t.kitchen.markSoldOut}</button>
```

Dish names stay as typed (`dish.name_en`); where the screen has a Bangla name, show `localized(lang, dish.name_en, dish.name_bn)` (from `src/lib/i18n.ts`) so Bangla staff see the Bangla dish name.

**Checks at the end of every area task:**

```bash
npx vitest run tests/unit/staff-no-english.test.ts tests/unit/staff-i18n.test.ts tests/unit/staff-messages.test.ts
npx tsc --noEmit -p .
npx eslint src tests
```
Expected: all pass, no output from `tsc`/`eslint`. Then the area's e2e specs (listed in each task) with `--workers=1`, unchanged and passing (they run in English).

---

### Task 7: Kitchen board and order controls

**Area:** `kitchen` (and `orders` for the shared order controls).

**Files:** `src/app/app/kitchen/page.tsx`, `kitchen-board.tsx`, `sold-out-list.tsx`, `loading.tsx`; `src/app/app/orders/order-action-button.tsx`, `order-lines.tsx`, `reject-order-form.tsx`; display labels in `src/lib/orders/status.ts` (`STAFF_STATUS_LABEL`, "Due in … min" texts). Dictionaries: `src/lib/i18n/staff/{en,bn}/kitchen.ts`, `src/lib/i18n/staff/{en,bn}/orders.ts`.

**Special:** order numbers stay `#12` (`formatOrderNo`); ETA buttons (`−5 min`, `+5 min`) become `t.common.minutes`-based texts (`'−5 মিনিট'`); the wait-time field label `Wait (minutes)` → `'অপেক্ষার সময় (মিনিট)'`. Dish lines show `localized(lang, name_snapshot_en, name_snapshot_bn)`.

**E2E to re-run:** `e2e/kitchen.spec.ts`, `e2e/checkout.spec.ts`.

- [ ] **Step 1:** Create `kitchen.ts` and `orders.ts` (English + Bangla) and register them; convert the files with the procedure above.
- [ ] **Step 2:** Add every file in the list to `GUARDED`.
- [ ] **Step 3:** Run the checks and the e2e above. Expected: PASS.
- [ ] **Step 4:** Commit:

```bash
git add src/app/app/kitchen src/app/app/orders src/lib/orders/status.ts src/lib/i18n/staff tests/unit/staff-no-english.test.ts
git commit -m "feat: kitchen board and order controls in English or Bangla" -m "Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>" -- src/app/app/kitchen src/app/app/orders src/lib/orders/status.ts src/lib/i18n/staff tests/unit/staff-no-english.test.ts
```

(If tests under `tests/unit` assert `STAFF_STATUS_LABEL` texts, update them to read the English dictionary and add them to the commit.)

---

### Task 8: Live tables, help calls, push and sound setup

**Area:** `live`.

**Files:** `src/app/app/live/page.tsx`, `help-calls-panel.tsx`, `push-setup.tsx`, `ready-list.tsx`, `tab-card.tsx`, `loading.tsx`; `src/app/app/live-updates.tsx`, `src/app/app/on-shift-toggle.tsx`, `src/app/app/chime-button.tsx`, `src/app/app/desktop-alert-button.tsx`; desktop alert texts in `src/lib/push/desktop-alerts.ts` (built in the browser: give its functions a `t: StaffText` or `lang` argument and pass `useT()`/`useStaffLang()` from the caller). Help call types use `t.common.helpTypes`.

**E2E to re-run:** `e2e/waiter.spec.ts` (or the live-tables spec: `ls e2e`), `e2e/help-calls.spec.ts`, `e2e/push.spec.ts` if present.

- [ ] **Step 1:** Create `live.ts` (English + Bangla), register it; convert the files.
- [ ] **Step 2:** Add every file in the list to `GUARDED` (`src/lib/push/desktop-alerts.ts` is a `.ts` file: add it too; the scanner's `SENTENCES` rule covers it).
- [ ] **Step 3:** Run the checks and the e2e above. Expected: PASS.
- [ ] **Step 4:** Commit with paths `src/app/app/live src/app/app/live-updates.tsx src/app/app/on-shift-toggle.tsx src/app/app/chime-button.tsx src/app/app/desktop-alert-button.tsx src/lib/push/desktop-alerts.ts src/lib/i18n/staff tests/unit/staff-no-english.test.ts` and message `feat: live tables, help calls and alerts in English or Bangla`.

---

### Task 9: Home and overview

**Area:** `overview` (home page texts go in `overview` too, under `home*` keys).

**Files:** `src/app/app/page.tsx`, `src/app/app/overview/page.tsx`, `overview-dashboard.tsx`, `overview-alerts.tsx`, `call-age.tsx`. Dates through `staffDateFormat`. Counts with plurals as functions (`ordersToday: (n: number) => n === 1 ? '1 order' : \`${n} orders\``; Bangla `(n) => \`${n}টি অর্ডার\``).

**E2E to re-run:** `e2e/overview.spec.ts` (or the manager overview spec: `ls e2e`).

- [ ] **Step 1:** Create `overview.ts` (English + Bangla), register it; convert the files.
- [ ] **Step 2:** Add the files to `GUARDED`.
- [ ] **Step 3:** Run the checks and the e2e. Expected: PASS.
- [ ] **Step 4:** Commit with paths `src/app/app/page.tsx src/app/app/overview src/lib/i18n/staff tests/unit/staff-no-english.test.ts` and message `feat: home and overview in English or Bangla`.

---

### Task 10: Menu (list, categories, Add dish, dish page, options)

**Area:** `menu`.

**Files:** `src/app/app/menu/page.tsx`, `loading.tsx`, `add-category-form.tsx`, `add-dish-form.tsx`, `category-section.tsx`, `dish-options-builder.tsx`; `src/app/app/menu/items/[id]/page.tsx`, `loading.tsx`, `dish-form.tsx`, `option-groups.tsx`, `photo-form.tsx`; shared components used here: `src/components/photo-picker.tsx`, `src/components/form-dialog.tsx`, `src/components/confirm-submit.tsx`, `src/components/overflow-menu.tsx`, `src/components/page-header.tsx` (these use `useT()`, which stays English in the admin panel; texts such as "Close", "Change", "Remove", "Choose a photo" go in `common` or `menu`). Summaries built in `src/lib/menu/summary.ts` (e.g. `Required · choose 1 · Regular, Large +৳ 80`) take `t` or `lang` as an argument.

**E2E to re-run:** `e2e/menu.spec.ts`, `e2e/ux-pass.spec.ts`.

- [ ] **Step 1:** Create `menu.ts` (English + Bangla), register it; convert the files.
- [ ] **Step 2:** Add the files to `GUARDED` (including the five shared components).
- [ ] **Step 3:** Run the checks and the e2e. Expected: PASS. Also run `npx playwright test e2e/admin-*.spec.ts --workers=1` (never at the same time as `menu-import`): the admin panel must still read English.
- [ ] **Step 4:** Commit with paths `src/app/app/menu/page.tsx src/app/app/menu/loading.tsx src/app/app/menu/add-category-form.tsx src/app/app/menu/add-dish-form.tsx src/app/app/menu/category-section.tsx src/app/app/menu/dish-options-builder.tsx src/app/app/menu/items src/components src/lib/menu/summary.ts src/lib/i18n/staff tests/unit/staff-no-english.test.ts` (add any unit tests updated for `summary.ts`) and message `feat: menu screens in English or Bangla`.

---

### Task 11: AI menu import screens

**Area:** `import`.

**Files:** `src/app/app/menu/import/page.tsx`, `loading.tsx`, `upload-form.tsx`; `src/app/app/menu/import/[id]/page.tsx`, `loading.tsx`, `import-progress.tsx`, `review-editor.tsx`, `discard-import.tsx`; display texts in `src/lib/menu-import/status.ts` that are only displayed (`readyMessage`, `flagsMessage`, `dishCountText`, `statusChip` labels, `addedMessage`, `photosMissedMessage`): those also returned by actions stay in `status.ts` and get `translateMessage` patterns; the rest move to the `import` area. Dates via `staffDateFormat`.

**E2E to re-run:** `e2e/menu-import.spec.ts` (alone; never with `admin-ai-settings.spec.ts`).

- [ ] **Step 1:** Create `import.ts` (English + Bangla), register it; convert the files.
- [ ] **Step 2:** Add the files to `GUARDED`.
- [ ] **Step 3:** Run the checks and the e2e. Expected: PASS.
- [ ] **Step 4:** Commit with paths `src/app/app/menu/import src/lib/menu-import/status.ts src/lib/i18n/staff tests/unit/staff-no-english.test.ts tests/unit/menu-import-status.test.ts` and message `feat: AI menu import screens in English or Bangla`.

---

### Task 12: Tables and QR printing

**Area:** `tables`.

**Files:** `src/app/app/tables/page.tsx`, `loading.tsx`, `add-tables-form.tsx`, `table-row.tsx`, `print/page.tsx`, `print/print-button.tsx`. The printed QR card's guest-facing text (what guests read on the table card) stays bilingual as it is today if it already shows both languages; otherwise it follows the manager's language. Table labels stay as typed.

**E2E to re-run:** `e2e/tables.spec.ts` (`ls e2e` for the exact name).

- [ ] **Step 1:** Create `tables.ts` (English + Bangla), register it; convert the files.
- [ ] **Step 2:** Add the files to `GUARDED`.
- [ ] **Step 3:** Run the checks and the e2e. Expected: PASS.
- [ ] **Step 4:** Commit with paths `src/app/app/tables src/lib/i18n/staff tests/unit/staff-no-english.test.ts` and message `feat: tables and QR printing in English or Bangla`.

---

### Task 13: Staff, settings and password screens

**Areas:** `staffAdmin` (the Staff page; named so it doesn't clash with the `staff` record variable) and `settings` (created in Task 5; finish it).

**Files:** `src/app/app/staff/page.tsx`, `loading.tsx`, `create-staff-form.tsx`, `staff-row.tsx`; `src/app/app/settings/page.tsx`, `loading.tsx`, `logo-form.tsx` (settings-form.tsx was done in Task 5); `src/app/app/change-password-form.tsx`. Role names via `t.common.roles`.

**E2E to re-run:** `e2e/staff.spec.ts`, `e2e/settings.spec.ts`.

- [ ] **Step 1:** Create `staffAdmin.ts` (English + Bangla), finish `settings.ts`, register both; convert the files.
- [ ] **Step 2:** Add the files to `GUARDED`.
- [ ] **Step 3:** Confirm no staff screen is left: run
  `find src/app/app src/app/login src/app/signup src/app/auth src/app/suspended -name "*.tsx" | sort > /tmp/all.txt` and compare with `GUARDED` (every file listed, except files with no texts: note those in a comment next to `GUARDED`).
- [ ] **Step 4:** Run the checks and the e2e. Expected: PASS.
- [ ] **Step 5:** Commit with paths `src/app/app/staff src/app/app/settings src/app/app/change-password-form.tsx src/lib/i18n/staff tests/unit/staff-no-english.test.ts` and message `feat: staff, settings and password screens in English or Bangla`.

---

### Task 14: End-to-end tests, README and final verification

**Files:**
- Create: `e2e/staff-language.spec.ts`
- Modify: `README.md`

**Interfaces:**
- Consumes: everything above; e2e helpers in `e2e/helpers.ts` (`signUpManager`, `openStaffSession`, `addCategory`, `addDish`, `TINY_PNG`).

- [ ] **Step 1: Write the e2e spec**

`e2e/staff-language.spec.ts`:

```ts
import { test, expect } from '@playwright/test'
import { addCategory, addDish, openStaffSession, signUpManager } from './helpers'

test.describe.configure({ mode: 'serial' })

test('a cook switches to Bangla; it sticks after logging out and in', async ({ browser, page }) => {
  test.setTimeout(180_000)
  await signUpManager(page, `Bhasha Cafe ${Date.now()}`)
  const { page: cook } = await openStaffSession(browser, page, 'Kona Cook', 'kitchen')
  await cook.goto('/app/kitchen')
  await expect(cook.getByRole('heading', { level: 1, name: 'Kitchen', exact: true })).toBeVisible()

  await cook.getByLabel('Language').selectOption('bn')
  await expect(cook.getByRole('heading', { level: 1, name: 'কিচেন', exact: true })).toBeVisible()
  await expect(cook.locator('[lang="bn"]').first()).toBeVisible()

  await cook.getByRole('button', { name: 'লগ আউট' }).click()
  // The login page remembers the language on this phone.
  await expect(cook.getByRole('button', { name: 'বাংলা', pressed: true })).toBeVisible()
})

test("the manager's default applies to staff who haven't chosen", async ({ browser, page }) => {
  test.setTimeout(180_000)
  await signUpManager(page, `Default Cafe ${Date.now()}`)
  await page.goto('/app/settings')
  await page.getByLabel('Staff screens default to').selectOption('bn')
  await page.getByRole('button', { name: 'Save settings' }).click()
  // The manager has no personal choice either, so their own screens switch too.
  await expect(page.getByRole('button', { name: 'সেটিংস সেভ করুন' })).toBeVisible()

  const { page: waiter } = await openStaffSession(browser, page, 'Wali Waiter', 'waiter')
  await waiter.goto('/app/live')
  await expect(waiter.getByRole('heading', { level: 1, name: 'লাইভ টেবিল', exact: true })).toBeVisible()
})

test('a server error shows in Bangla', async ({ page }) => {
  test.setTimeout(180_000)
  await signUpManager(page, `Error Cafe ${Date.now()}`)
  await page.getByLabel('Language').selectOption('bn')
  await addCategory(page, 'Mains')
  await addDish(page, { category: 'Mains', nameEn: 'Chicken Biryani', price: '250' })
  await page.getByRole('link', { name: /Chicken Biryani/ }).first().click()
  const photo = page.getByRole('region', { name: 'ছবি', exact: true })
  await photo.getByLabel(/ছবি/).first().setInputFiles({ name: 'notes.txt', mimeType: 'text/plain', buffer: Buffer.from('not an image') })
  await photo.getByRole('button', { name: 'ছবি আপলোড করুন' }).click()
  await expect(photo.getByRole('alert')).toHaveText('JPEG, PNG বা WebP ছবি দিন')
})
```

Adjust the Bangla names used by the locators (`'সেটিংস সেভ করুন'`, `'ছবি আপলোড করুন'`, the Photo region name) to the exact texts you put in the dictionaries; check `openStaffSession`'s signature in `e2e/helpers.ts`. `addCategory`/`addDish` helpers use English labels: in the third test switch to Bangla **after** adding the dish if the helpers can't find English labels.

- [ ] **Step 2: Run it**

Run: `caffeinate -i npx playwright test e2e/staff-language.spec.ts --workers=1`
Expected: 3 passed.

- [ ] **Step 3: README**

Add a section after the staff app's description:

```markdown
## Staff screens in Bangla

Every staff screen, message and push notification is available in English and Bangla (`src/lib/i18n/staff/`, one
English and one Bangla file per area; the Bangla files are typed against the English ones). Each staff member picks
their language from **Language** at the top (saved to their account); "Restaurant default" follows **Settings →
Staff screens default to**. The login, sign-up and password pages have their own English / বাংলা switch, remembered
on that phone. Numbers use English digits. The customer menu and the admin panel are unchanged.

Adding a text: put it in the area's English file and its Bangla twin (`tsc` fails if one is missing). Server
messages stay English in the actions and are translated where they are shown (`src/lib/i18n/staff/messages.ts`);
`tests/unit/staff-messages.test.ts` fails when a message has no Bangla, and `tests/unit/staff-no-english.test.ts`
fails when a staff screen has English written into it. Have a native speaker review the Bangla files before launch.
```

- [ ] **Step 4: Full verification**

```bash
npx vitest run
npx tsc --noEmit -p .
npx eslint
npm run test:db 2>&1 | tail -2
npm run build 2>&1 | tail -5
caffeinate -i npx playwright test --workers=1
```
Expected: all unit tests pass; no `tsc`/lint output; `RESULT: PASS`; the build succeeds; every e2e passes (re-run a failing spec alone before calling it real).

- [ ] **Step 5: Commit**

```bash
git add e2e/staff-language.spec.ts README.md
git commit -m "test: staff language switching end to end; docs: staff screens in Bangla" -m "Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>" -- e2e/staff-language.spec.ts README.md
```
