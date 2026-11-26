# Servdeck

QR table ordering for restaurants. Design: `docs/superpowers/specs/2026-11-26-servdeck-design.md`.

## Setup

1. Install Node 20+ and Docker (Docker must be running).
2. `npm install`
3. `npm run db:start` — starts local Supabase; note the API URL, Publishable key and Secret key.
4. `cp .env.example .env.local` and fill in the values.
5. `npm run db:reset` — applies migrations.
6. `npm run dev` — http://localhost:3000

## Scripts

| Script | What it does |
|---|---|
| `npm run dev` | Next.js dev server |
| `npm test` | Unit tests (Vitest) |
| `npm run test:db` | Database / RLS tests (pgTAP) — needs Supabase running |
| `npm run test:e2e` | End-to-end tests (Playwright) — needs Supabase running |
| `npm run db:reset` | Recreate the local database from migrations |
| `npm run db:types` | Regenerate `src/lib/supabase/database.types.ts` |
