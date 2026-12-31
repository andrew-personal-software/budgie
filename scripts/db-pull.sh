#!/usr/bin/env bash
# Replaces the dev schema (budgie in budgie-dev-pg) with prod's last N days, default 3: pnpm db:pull [days]
# Prod is only read: a pg_dump of schema budgie over ssh. Keeps issues from the last N ET days, items first seen in the last
# N days or in those issues, and events from the last N days. Sources, tags and old ranker models are kept whole.
set -euo pipefail

HOST=${BUDGIE_HOST:-root@andrewsserver}
DAYS=${1:-3}
[[ $DAYS =~ ^[1-9][0-9]*$ ]] || { echo "error: days must be a positive whole number" >&2; exit 1; }
RT=$(command -v podman || command -v docker)

"$(dirname "$0")/dev.sh" --db-only
dump=$(mktemp -t budgie-prod)
trap 'rm -f "$dump"' EXIT
ssh "$HOST" 'podman exec postgres pg_dump -Fc -U postgres -d apps -n budgie' >"$dump"
[[ -s $dump ]] || { echo "error: the prod dump is empty" >&2; exit 1; }

psql() { "$RT" exec -i budgie-dev-pg psql -q -v ON_ERROR_STOP=1 -U postgres "$@"; }
psql -c 'DROP SCHEMA IF EXISTS budgie CASCADE'
"$RT" exec -i budgie-dev-pg pg_restore -U postgres -d postgres --no-owner --no-privileges <"$dump"

psql -v days="$DAYS" <<'SQL'
SET search_path = budgie;
BEGIN;
CREATE TEMP TABLE keep_issues AS
  SELECT id FROM issues WHERE issue_date > (now() AT TIME ZONE 'America/New_York')::date - :days;
CREATE TEMP TABLE keep_items AS
  SELECT id FROM items WHERE first_seen_at > now() - make_interval(days => :days)
  UNION SELECT item_id FROM impressions WHERE issue_id IN (SELECT id FROM keep_issues);
DELETE FROM events WHERE created_at <= now() - make_interval(days => :days)
  OR issue_id NOT IN (SELECT id FROM keep_issues) OR item_id NOT IN (SELECT id FROM keep_items)
  OR impression_id IN (SELECT id FROM impressions WHERE issue_id NOT IN (SELECT id FROM keep_issues));
DELETE FROM impressions WHERE issue_id NOT IN (SELECT id FROM keep_issues);
DELETE FROM issues WHERE id NOT IN (SELECT id FROM keep_issues);
DELETE FROM item_sources WHERE item_id NOT IN (SELECT id FROM keep_items);
DELETE FROM embeddings WHERE item_id NOT IN (SELECT id FROM keep_items);
DELETE FROM items WHERE id NOT IN (SELECT id FROM keep_items);
COMMIT;
\pset footer off
SELECT (SELECT count(*) FROM issues) AS issues, (SELECT count(*) FROM items) AS items,
  (SELECT count(DISTINCT item_id) FROM item_tags) AS tagged_items;
SQL
