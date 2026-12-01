#!/usr/bin/env bash
# Applies all migrations to a scratch PostgreSQL database and runs the RLS/queue checks.
# Usage: DATABASE_URL=postgres://postgres@localhost:5432/postgres scripts/verify-db.sh
# WARNING: use a throwaway database — the script creates schemas/tables.
set -euo pipefail
: "${DATABASE_URL:?DATABASE_URL is required (scratch database!)}"
cd "$(dirname "$0")/.."
psql "$DATABASE_URL" -v ON_ERROR_STOP=1 -q -f supabase/tests/supabase_stubs.sql
for f in supabase/migrations/*.sql; do
  echo "applying $f"
  psql "$DATABASE_URL" -v ON_ERROR_STOP=1 -q -f "$f"
done
psql "$DATABASE_URL" -v ON_ERROR_STOP=1 -q -f supabase/tests/rls_and_queue.sql
