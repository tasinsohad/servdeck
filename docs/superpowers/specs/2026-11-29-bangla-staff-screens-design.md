# Bangla staff screens (Bangladesh launch, part 1 of 7)

Kitchen and floor staff in Bangladesh often read Bangla more easily than English. Today only the customer menu is
bilingual; every staff screen is English. This part makes the whole staff app (`/app/**`) and its messages and push
notifications available in Bangla, so every later launch part (bill, staff ordering, ringing, payments, reports,
offline) is built in both languages from the start.

Launch parts, in build order: **1 Bangla staff screens** · 2 Bill (VAT, service charge, discounts, paid-by, printed
bill) · 3 Waiter orders, takeaway and kitchen tickets · 4 Ringing help calls and order handoff · 5 Online payments ·
6 Sales reports · 7 Weak internet and cheap phones.

## 1. Who sees which language
| Rule | Detail |
|---|---|
| Restaurant default | New column `restaurants.staff_lang` (`'en' \| 'bn'`, default `'en'`). The manager sets it in **Settings**. |
| Personal choice | New column `staff.lang` (`'en' \| 'bn'`, null = use the restaurant default). Each staff member switches with **English / বাংলা** in their account menu; it is saved to their account, so it follows them to any phone. |
| Before login | The staff login, forgot-password and change-password pages have the same switch, kept in a cookie on that phone (`staff_lang`), falling back to the browser's Accept-Language, then English. After login the account setting wins. |
| Effective language | `staff.lang ?? restaurants.staff_lang`, read once per request with the staff record (`requireStaff` already loads it). |

Writes: staff change only their own `lang` (a `security definer` RPC `set_my_language(p_lang)`, suspension-aware like
other staff RPCs); the restaurant default is part of the manager's existing settings save. Both are checked with
`check (lang in ('en','bn'))`.

## 2. What is translated
- Every staff screen: navigation, home, kitchen board, live tables and help calls, orders, overview, menu (including
  Add dish, the dish page and AI menu import), tables and QR printing page chrome, staff, settings, account and
  password pages, empty states, loading and error pages, confirmation dialogs, `aria-label`s and page titles.
- Messages from the server: form errors and confirmations returned by server actions (`"Photo saved"`, refusals,
  zod field messages, database refusal messages).
- Push notifications and desktop alerts to staff (new order, help call, escalation): written in each **recipient's**
  language.
- Not translated: the customer menu (already bilingual, unchanged), the admin panel (stays English), and anything
  people typed (dish and category names, table labels, staff names, notes).

## 3. How it is built
- **Typed dictionaries, the customer menu's pattern** (`src/lib/i18n.ts`), no new library. Staff texts live in
  `src/lib/i18n/staff/`: one English and one Bangla file per area (`common`, `nav`, `kitchen`, `live`, `orders`,
  `overview`, `menu`, `import`, `tables`, `staff`, `settings`, `account`). The Bangla files are typed against the
  English ones (`satisfies`), so a missing or extra key fails `tsc`. Texts with values are functions
  (`waitMinutes: (n) => ...`).
- **Server components** get the dictionary from `getStaffText()` (effective language from §1).
- **Client components** get the texts from a `StaffTextProvider` in the `/app` layout and a `useT()` hook. The
  layout passes only the language; the provider picks the dictionary (both are bundled, because dictionaries
  contain functions that can't be passed from the server).
- **Server action messages:** most come from shared English constants (`IMAGE_ERRORS`, menu and order schema
  messages, `importRpcError`, limit messages). Actions keep returning English; the message is translated where it is
  shown (`FormMessage` and `useMessage()`), through one table (`src/lib/i18n/staff/messages.ts`) of English →
  Bangla messages, with patterns for messages that carry values. An unknown message stays English.
- **Numbers and dates:** English digits everywhere (prices `৳ 350`, `15 মিনিট`, `অর্ডার #12`). Dates and times use
  Bangla month and day names with Latin digits (`Intl` locale `bn-BD-u-nu-latn`).
- **Wording:** plain everyday Bangla as staff say it, using the common loanwords (অর্ডার, টেবিল, বিল, মেনু).
  Before launch a native speaker reviews the Bangla files (one file per area).

## 4. Settings and switches (what people see)
- **Account menu (every staff member):** "Language: English / বাংলা". Switching reloads the current page in the
  new language.
- **Settings → Staff language (managers):** "Staff screens default to: English / বাংলা", with a hint that each
  person can change their own.
- **Login pages:** a small "English / বাংলা" switch above the form.

## 5. Errors and edge cases
- A message with no Bangla version shows in English rather than failing.
- A staff member whose language is Bangla and whose restaurant later changes the default keeps their own choice;
  clearing it ("Use restaurant default") is in the same menu.
- Push notifications are written when they are sent (including the 2-minute help-call escalations), so a language change applies to the next one.

## 6. Testing
- Unit: every Bangla dictionary has exactly the English keys (compile-time plus a runtime check); every exported
  English message constant used by staff actions has a Bangla entry; pattern messages translate with their values;
  `translateMessage` falls back to English; push messages use the recipient's language; dates keep Latin digits.
- Database (pgTAP): `set_my_language` changes only the caller's row, refuses other values, refuses suspended
  restaurants; `restaurants.staff_lang` defaults to `en`.
- Browser (Playwright): a cook switches to বাংলা and sees the kitchen board in Bangla, still Bangla after logging
  out and in; a manager sets the default to বাংলা and a newly added waiter's live tables open in Bangla; a server
  error (for example an oversized photo) shows in Bangla.
