#!/usr/bin/env bash
# Copies prod (schema budgie in hawk's Postgres on the mini PC) into Neon, once. Stop budgie's timers on the mini PC first.
#   NEON_URL='postgres://…' scripts/import-prod.sh
# NEON_URL: Neon's direct URL (no "-pooler" in the host). It refuses if Neon already has a budgie schema.
# Then it sets the role's search_path to `budgie, public`, which src/core/db.ts relies on.
set -euo pipefail

HOST=${BUDGIE_HOST:-root@andrewsserver}
: "${NEON_URL:?set NEON_URL to the Neon direct connection URL}"
RT=$(command -v podman || command -v docker)
# Postgres 17 tools, the same image as the dev and CI databases.
pg() { "$RT" run --rm -i -e NEON_URL docker.io/pgvector/pgvector:pg17 "$@"; }

if [[ -n $(pg psql "$NEON_URL" -tAc "SELECT 1 FROM pg_namespace WHERE nspname = 'budgie'") ]]; then
  echo "error: Neon already has a budgie schema" >&2
  exit 1
fi

dump=$(mktemp -t budgie-prod)
trap 'rm -f "$dump"' EXIT
ssh "$HOST" 'podman exec postgres pg_dump -Fc -U postgres -d apps -n budgie' >"$dump"
[[ -s $dump ]] || { echo "error: the prod dump is empty" >&2; exit 1; }

pg psql "$NEON_URL" -v ON_ERROR_STOP=1 -qc 'CREATE EXTENSION IF NOT EXISTS vector'
pg sh -c 'pg_restore --no-owner --no-privileges --exit-on-error -d "$NEON_URL"' <"$dump"
pg psql "$NEON_URL" -v ON_ERROR_STOP=1 -q <<'SQL'
ALTER ROLE CURRENT_USER SET search_path = budgie, public;
\pset footer off
SELECT (SELECT v FROM budgie.schema_version) AS migration, (SELECT count(*) FROM budgie.sources) AS sources,
  (SELECT count(*) FROM budgie.items) AS items, (SELECT count(*) FROM budgie.issues) AS issues,
  (SELECT count(*) FROM budgie.list_items) AS listed;
SQL
