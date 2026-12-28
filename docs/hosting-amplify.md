# Moving Servdeck from Vercel to AWS Amplify

The code runs on both. Nothing changes for restaurants until step 5, and Vercel stays up as the way back.
AWS facts below are from its Amplify guide as read on 2026-12-24: <https://docs.aws.amazon.com/amplify/latest/userguide/>.

## Where it runs now (2026-12-25)

- Live site: <https://www.servdeck.xyz>, Amplify app `servdeck`, environment `production`, Sydney. `servdeck.xyz` redirects to it. Test site: environment `preview`. Both use the live database.
- DNS is at Cloudflare. Keep all six records (CNAME and TXT proofs too: the certificates renew through them), all "DNS only".
- To deploy: from a clean copy of the committed code, `aws amplifygen3 deploy --env production`. A push to GitHub doesn't update Amplify.
- `servdeck.vercel.app` redirects here (`next.config.ts`, temporary 307, needs the Vercel project to stay).
- Still to do: `npm run cron:target -- https://www.servdeck.xyz` (repeat help alerts), `CLIENT_IP_HOPS`, Supabase URL settings, a real photo import and signed-in tests.

- The Android app has this address built in since version 1.1. Older versions with a typed address (`servdeck.vercel.app`, or `servdeck.xyz` without `www`) lose the ringer and alerts, so they need the update.
- A waiter's phone checks for calls every 4 seconds in the database, not here: through the site that would be about 650,000 requests a month per phone, and the free plan stops at 1 million.

## What is different on Amplify

| | Vercel | Amplify |
|---|---|---|
| Longest request | 300 s | the visitor gets an error after 25 s (measured; AWS says 60 s), but the work behind it goes on: 270 s measured |
| Work after a response (`after()`) | runs | nothing keeps the server awake for it |
| Largest request body | 4.5 MB | 6 MB |
| `x-forwarded-for` | first entry is the visitor | first entry can be forged by the visitor |

So in this code:

- **AI menu reading** runs in a request the site sends to itself (`src/lib/ai/start-import.ts`). It needs no setup beyond the right `NEXT_PUBLIC_SITE_URL`.
- **Alerts to staff phones** (`src/lib/after-response.ts`) are sent before the reply on Amplify, waiting 5 seconds at most.
- **The visitor's address** for the admin login lock and the audit log stays empty until `CLIENT_IP_HOPS` is set (step 4). The lock per email works without it.

## 0. Test on a preview address, from this Mac

Done on 2026-12-25 with the app `servdeck` in Sydney (`ap-southeast-2`). It needs no push to GitHub and doesn't touch Vercel. The preview uses the live database.

1. `aws login --region ap-southeast-2`: an account made with AWS's new sign-up is fixed to one region, chosen from the country (Bangladesh and the Philippines: see AWS's [list](https://docs.aws.amazon.com/accounts/latest/reference/project-regions.html)). Tokyo, next to the database, needs AWS's "advanced" sign-up.
2. `node scripts/amplify-env.mjs`: sends the settings from `.env.local` to the preview, without showing them.
3. `aws amplifygen3 var set NEXT_PUBLIC_SITE_URL <preview address> --env preview`
4. `aws amplifygen3 deploy`: `.amplifyignore` and `.gitignore` keep `.env*` and private folders out of the upload.

Measured from Bangladesh on Sydney, servers warm, 12 requests per page: `/terms` 0.7 s to the first byte; `/login`, `/admin/login` and `/t/<unknown code>` about 1.5 s. The live site, `servdeck.vercel.app` (server in `iad1`, US East), measured the same way: `/login`, `/t/<unknown code>` and `/admin/login` 0.3 s, `/terms` 0.1 s.

About 0.65 s of the difference was the proxy step (`src/proxy.ts`), which Amplify runs as a second server in front of the page. Guest pages and the login and sign-up pages no longer use it. Measured again the same day, 10 requests per page, seconds to the first byte:

| Page | Amplify before | Amplify now | Vercel |
|---|---|---|---|
| A real table menu | not measured | 0.8 (complete in about 0.9) | 0.3 (complete in about 0.9) |
| `/t/<unknown code>` | 1.4 | 0.7 | 0.3 |
| `/login` | 1.8 | 0.9 | 0.3 |
| `/admin/login` | 1.4 | 1.4 | 0.3 |

Later the same day the proxy was removed. The open page now renews its sign-in through `/auth/renew` (`src/components/session-keeper.tsx`), five minutes before it ends or when a phone wakes up. A page opened with an ended sign-in still works: the server renews it in memory, and the page saves it. Measured one after the other, seconds to the first byte:

| Page | With the proxy | Without |
|---|---|---|
| `/admin/login` | 1.4 | 0.7 |
| `/app` and `/admin`, not signed in | 1.35 | 0.7 |

What is left is mostly distance: about one request in five answers in 0.25 s, the others about 0.45 s later, plain files included. That fits a new connection from CloudFront (Mumbai or Singapore) to Sydney. Not measured yet: the site in Tokyo, and signed-in staff pages.

`src/proxy.ts` must not come back without measuring: Amplify runs it as a second server in front of every page it matches.

`servdeck.vercel.app` belongs to Vercel and can't be pointed at Amplify, so step 5 is the "New address" case unless the site moves to its own domain first.

## 1. Create the app

1. Sign in to AWS and choose the region closest to the database (Supabase is in **Tokyo**, `ap-northeast-1`). The Amplify guide doesn't say where its console asks for the region, so check the region shown before you create the app.
2. Open Amplify → **Deploy from GitHub**, allow access to the `servdeck` repository only, and choose it.
3. Production branch: `main`. Root directory: `./`. The build settings come from `amplify.jsonc`.
4. Add the variables from step 2 before the first deployment, then **Create and Deploy**.

## 2. Environment variables

From this Mac: `node scripts/amplify-env.mjs --production` sends them from `.env.local`. By hand: copy them from Vercel (Project → Settings → Environment Variables). Mark the ones with 🔒 as **Secret**. All variables together may be at most 4 KB. A change takes effect at the next deployment.

- `NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY`
- `NEXT_PUBLIC_SITE_URL`: the real public address (QR codes and login links are built from it)
- `SUPABASE_SECRET_KEY` 🔒
- `STAFF_LOGIN_EMAIL_DOMAIN`: exactly as on Vercel, or staff cannot sign in
- `NEXT_PUBLIC_VAPID_PUBLIC_KEY`, `VAPID_PRIVATE_KEY` 🔒, `VAPID_SUBJECT`: as on Vercel if the web address stays the same, or every phone has to turn notifications on again
- `CRON_SECRET` 🔒: the same value `npm run cron:target` uses
- `ADMIN_REQUIRE_2FA`: `true`
- `CLIENT_IP_HOPS` (step 4)

Leave out `SUPABASE_DB_URL` (only for scripts on your computer) and `SERVDECK_FAKE_AI`.

## 3. Check it on the Amplify address

Use one of your own demo restaurants: the site works on the real database.

- Sign in as staff, open Kitchen and Live tables, place a test order from a table's menu and mark it ready.
- Turn on notifications on a phone, call for help from a table, and check that the phone rings.
- Change a dish's price and check that the guest menu shows it at once.
- Print a bill, upload a dish photo, open `/admin`.

## 4. The visitor's address

1. Try to sign in at `/admin/login` on the Amplify address with a wrong password.
2. Amplify → **Logs** → **Runtime** shows `CLIENT_IP_HOPS is not set; x-forwarded-for: …`.
3. Find your own address in that list (search "what is my IP") and count its place from the end: last is `1`, the one before is `2`.
4. Set `CLIENT_IP_HOPS` to that number and redeploy. The next admin sign-in shows your address in the audit log.

## 5. Switch over

Do it outside service hours.

- **Same domain:** Amplify → **Domains** → **Add custom domain**, follow the DNS steps (HTTPS is set up for you). Printed QR codes, sign-ins, the home-screen app and notifications keep working.
- **New address** (for example, from `something.vercel.app` to your own domain): printed QR codes point to the old address, so keep Vercel running and redirecting to the new one, or reprint them. Staff sign in, install the app and turn on notifications again. Also:
  - set `NEXT_PUBLIC_SITE_URL` and redeploy
  - Supabase → Authentication → URL Configuration: the Site URL, and `https://<new address>/auth/recovery` in Redirect URLs
  - `npm run cron:target -- https://<new address>` so unanswered help calls ring again
  - change the address in `capacitor.config.ts` and `mobile/www/*.html`, then rebuild and reinstall the Android and iOS apps: behind a redirect to another host the installed app can't ring

Keep the Vercel project for at least two weeks. **To go back**, point the domain at Vercel again: both use the same database.
