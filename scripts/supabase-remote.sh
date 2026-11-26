#!/usr/bin/env bash
# Run a Supabase CLI command against the hosted dev database in .env.local.
# Usage: scripts/supabase-remote.sh <supabase args...>   (e.g. db push)
# Every subcommand we use (db push, test db, gen types) takes --remote=<db-url>.
set -euo pipefail

cd "$(dirname "$0")/.."
if [ ! -f .env.local ]; then
  echo "scripts/supabase-remote.sh: .env.local not found (copy .env.example)" >&2
  exit 1
fi
set -a; . ./.env.local; set +a

if [ -z "${SUPABASE_DB_URL:-}" ]; then
  echo "scripts/supabase-remote.sh: SUPABASE_DB_URL is empty in .env.local" >&2
  exit 1
fi

# --yes: the user approved unattended changes to the servdeck-dev project (2026-11-26).
# Never point SUPABASE_DB_URL at a database with real data.
exec npx supabase "$@" --remote="$SUPABASE_DB_URL" --yes
