# Newsletter

A daily page of tech posts from sources you pick. The page is ready at 7:00 a.m. US Eastern. An email with links to it and to each post goes out at the same time. Thumbs up/down train the next ranker. No LLMs.

Spec: `docs/design.md`. Migration to TypeScript: `docs/superpowers/specs/2026-12-10-ts-migration-design.md`. Deferred work: `TODO.md`.

## How it runs

A hawk podman app (like dodo) on the mini PC, served to the tailnet only at `https://budgie.andrewminghanjiang.com`.

- **Web:** Next.js (`src/app`), Tailwind, the `postgres` package. Rows are in budgie's schema in hawk's shared Postgres (with pgvector).
- **Jobs:** hawk timers in `deploy/hawk.json`, all US Eastern:
  - `ingest` at 06:00 and 18:00: subscribes to new `sources.yaml` entries, then fetches every active source.
  - `build` at 06:30: builds today's issue.
  - `email` at 07:00: builds the issue first if it is missing, then sends. It sends nothing outside 07:00–08:00 (for example after a late boot).
- **Python, for now:** `ingest` and source discovery still run the Python CLI (`src/newsletter`), from `/app/.venv` in the same image. `build` and `email` run `node dist/jobs.js`.
- **Migrate:** each deploy runs `node dist/migrate.js`. On the first deploy it also copies `/data/newsletter.sqlite` (the old DB) into Postgres.
- **Backups:** hawk dumps the schema at 03:15 and before each migrate, in `/var/backups/budgie`.

Secrets are in `/etc/budgie/budgie.env` (`.env.example`). Every push to `main` deploys through hawk.

## Commands

On the mini PC, run a job now: `sudo systemctl start budgie-ingest` (or `budgie-build`, `budgie-email`). Logs: `journalctl -u budgie-ingest`.

On your laptop (`uv run newsletter <command>`, with `DATABASE_URL` and `DB_SCHEMA=budgie` for the dev DB):

| Command | What it does |
|---|---|
| `seed PATH` | Subscribe to every URL in a YAML file (`sources: [url, ...]`; an entry can also be `{url, title, adapter, include, ticket}`; `title` is the display name). Brings back unsubscribed sources. |
| `ingest [--seed PATH]` | Fetch new posts from all active sources |
| `build [--date YYYY-MM-DD]` | Build an issue (safe to re-run; replaces a failed one) |
| `email [--job]` | Send today's email now |
| `hash-password` | Print a password hash for `APP_PASSWORD_HASH` |
| `ticket URL... [--parent ID]` | For each URL no adapter can read, file a Sparrow task with a probe report and add the URL to `pending:` in `sources.yaml` |

## Develop

```bash
pnpm install && uv sync
```

```bash
pnpm dev
```

`pnpm dev` starts the dev Postgres (container `budgie-dev-pg`, pgvector, on `127.0.0.1:55433`), migrates schema `budgie` and runs `next dev`. Put dev secrets in `.env.local` (`APP_PASSWORD_HASH` with each `$` escaped as `\$`, `SESSION_SECRET`, `LINK_SIGNING_SECRET`, `API_TOKEN`, and for source discovery `BUDGIE_PYTHON=.venv/bin/newsletter`, `DATABASE_URL`, `DB_SCHEMA=budgie`).

Tests: `pnpm test` (needs the dev Postgres; each test gets its own schema) and `uv run pytest`.

## Cutover from the systemd version (once)

Do this one night after 18:00 ET and well before 06:00 ET, so no ingest runs on an empty schema.

1. On the box, check the Postgres image's Debian release: `sudo podman exec postgres cat /etc/debian_version`. It must be 13.x for hawk's `pgvector` branch (`pgvector/pgvector:pg17-trixie`). Merge that branch, then `sudo hawk-update`.
2. Stop the old app: `sudo systemctl disable --now budgie-web budgie-worker`.
3. In the hawk repo, set `RUNTIME=podman` in `apps/budgie.env` and remove `SERVICES`. Merge, then `sudo hawk-update`.
4. `sudo hawk setup budgie <checkout of this branch>`.
5. In `/etc/budgie/budgie.env`, remove the single quotes around `APP_PASSWORD_HASH` (podman keeps quotes as part of the value). Keep the other secrets as they are, so sessions and old email links keep working.
6. Merge this branch to `main`. The release migrates, imports `/var/lib/budgie/newsletter.sqlite`, then starts the web and the timers. `journalctl -u budgie-migrate` (or the deploy log) shows `imported <table>: <rows>` for each table.
7. Check `/`, `/archive`, `/history`, `/sources`, a thumb, and a link from an old email.
8. Clean up: remove `/etc/systemd/system/budgie-{web,worker,predeploy}.service`, `/opt/budgie`, `/etc/budgie/paths.env`, `/usr/local/bin/budgie` and `/var/lib/budgie/hf/`. Move `/var/lib/budgie/newsletter.sqlite*` to `/var/backups/budgie/`.

Rollback: stop the podman app (`sudo systemctl stop budgie-blue budgie-green`), set `RUNTIME` back in hawk, and start the old units. The SQLite file was not changed.

## YouTube channels

Add a channel by its URL (`https://www.youtube.com/@handle`, `/channel/UC…`, `/user/…`, or any video URL) in `sources.yaml`, the web UI or the share sheet. Budgie uses the YouTube Data API v3, because YouTube's robots.txt blocks its channel feeds.

1. In the Google Cloud console, turn on **YouTube Data API v3** and make an API key (APIs & Services → Credentials). Limit the key to that API.
2. Put it in `/etc/budgie/budgie.env` as `YOUTUBE_API_KEY=…`, then restart the live slot (`hawk state budgie` names it): `sudo systemctl restart budgie-<slot>`. The jobs read it on their next run.

Each channel costs 2 of the 10,000 free quota units a day per ingest. Videos of 3 min or less (Shorts) are skipped. Live and upcoming videos wait until they end. The page shows each video's thumbnail and running time.

## When no feed is found

1. Run `uv run newsletter ticket URL` on your laptop (it needs the `sparrow` CLI; set `SPARROW_BIN` if it is not on `PATH`). Use the URLs from the ingest log's `FAILED` lines or from a "no feed found" in the web UI.
2. The Sparrow task lists what each adapter found and the page's own links. The URL moves to `pending:` in `sources.yaml`, which seeding skips.
3. Find a regex that only post links match. Move the entry to `sources:` with the rule, and keep the ticket:

   ```yaml
   - url: https://example.com/blog
     adapter: listing
     include: ^/blog/\d{4}/   # regex on the link path
     ticket: BUDGIE-7
   ```

4. Merge it: the next ingest seeds it. Check `/sources`, and close the task with `sparrow update BUDGIE-7 --status done`.

Phone share-sheet setup: `docs/share-shortcut.md`.
