# Servdeck

QR table ordering for restaurants. Design: `docs/superpowers/specs/2026-11-26-servdeck-design.md`.

## Setup

Servdeck develops against a hosted Supabase project. Docker is not required.

1. Create a Supabase project used only for development.
2. `cp .env.example .env.local` and fill in the values from the dashboard:
   - `NEXT_PUBLIC_SUPABASE_URL`: Project Settings → Data API → Project URL
   - `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY` / `SUPABASE_SECRET_KEY`: Project Settings → API Keys → Publishable key / Secret key
   - `SUPABASE_DB_URL`: Connect → Session pooler connection string (URL-encode special characters in the password)
3. In Authentication, turn OFF "Confirm email", raise the sign-up/sign-in rate limit to about 1000, and set Site URL to `http://localhost:3000`.
4. `npm install`
5. `npm run db:push` — applies the migrations in `supabase/migrations` to the dev project.
6. `npm run dev` — http://localhost:3000

## Scripts

| Script | What it does |
|---|---|
| `npm run dev` | Next.js dev server |
| `npm test` | Unit tests (Vitest) |
| `npm run test:db` | Database / RLS tests (pgTAP) against the hosted dev database |
| `npm run test:e2e` | End-to-end tests (Playwright) — needs the dev server's Supabase project configured |
| `npm run db:push` | Apply migrations to the hosted dev database |
| `npm run db:types` | Regenerate `src/lib/supabase/database.types.ts` from the hosted dev database |
