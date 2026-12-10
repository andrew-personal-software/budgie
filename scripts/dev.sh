#!/usr/bin/env bash
# Starts the dev Postgres (container budgie-dev-pg, pgvector, on 127.0.0.1:55433), migrates schema budgie, then runs next dev.
# Tests use the same server (a fresh schema per test).
set -euo pipefail
RT=$(command -v podman || command -v docker || true)
[[ -n $RT ]] || { echo "error: install podman or docker" >&2; exit 1; }
if [[ -z $("$RT" ps -q --filter name=^budgie-dev-pg$) ]]; then
  "$RT" start budgie-dev-pg >/dev/null 2>&1 ||
    "$RT" run -d --name budgie-dev-pg -p 127.0.0.1:55433:5432 -e POSTGRES_PASSWORD=dev docker.io/pgvector/pgvector:pg17 >/dev/null
fi
for _ in $(seq 1 30); do "$RT" exec budgie-dev-pg pg_isready -q -U postgres && break; sleep 1; done
"$RT" exec budgie-dev-pg psql -q -U postgres -c 'CREATE EXTENSION IF NOT EXISTS vector' -c 'CREATE SCHEMA IF NOT EXISTS budgie'
[[ ${1:-} == --db-only ]] && exit 0
pnpm exec tsup --silent
node dist/migrate.js
exec pnpm exec next dev "$@"
