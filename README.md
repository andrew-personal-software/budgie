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
- **Alerts:** a job that exits non-zero fails its unit, and hawk posts to Discord (`OnFailure=hawk-notify@`). That happens when:
  - `ingest` crashes (DB down, a bug) or **every** active source failed in the run. One or a few failing sources do not alert: they show red on `/sources` (`last_error`) and in the log as `FAILED <title>: <error>`. `sources.yaml` entries no adapter reads are logged as `FAILED <url>` and do not alert either.
  - `build` fails to build the issue.
  - `email` fails to send (Resend error, missing env). Outside 07:00–08:00 it exits 0 without sending.
- **Jobs code:** `node dist/jobs.js <command>` (`src/cli/jobs.ts`), the same CLI you run by hand.
- **Migrate:** each deploy runs `node dist/migrate.js`. On the first deploy it also copies `/data/newsletter.sqlite` (the old DB) into Postgres.
- **Backups:** hawk dumps the schema at 03:15 and before each migrate, in `/var/backups/budgie`.

Secrets are in `/etc/budgie/budgie.env` (`.env.example`). Every push to `main` deploys through hawk.

## Commands

On the mini PC, run a job now: `sudo systemctl start budgie-ingest` (or `budgie-build`, `budgie-email`). Logs: `journalctl -u budgie-ingest`.

On your laptop: `pnpm budgie <command>`. It uses the dev DB (schema `budgie`) unless `DATABASE_URL` is set.

| Command | What it does |
|---|---|
| `seed PATH` | Subscribe to every URL in a YAML file (`sources: [url, ...]`; an entry can also be `{url, title, adapter, include, ticket}`; `title` is the display name). Brings back unsubscribed sources. |
| `ingest [--seed PATH]` | Fetch new posts from all active sources |
| `build [--date YYYY-MM-DD]` | Build an issue (safe to re-run; replaces a failed one) |
| `email [--job]` | Send today's email now |
| `preview URL` / `subscribe URL` | Find a source's feed, or subscribe to it (JSON out) |
| `hash-password` | Print a password hash for `APP_PASSWORD_HASH` |
| `ticket URL... [--parent BUDGIE-N]` | For each URL no adapter can read, file a Sparrow task with a probe report and add the URL to `pending:` in `sources.yaml` |

## Develop

```bash
pnpm install
```

```bash
pnpm dev
```

`pnpm dev` starts the dev Postgres (container `budgie-dev-pg`, pgvector, on `127.0.0.1:55433`), migrates schema `budgie` and runs `next dev`. Put dev secrets in `.env.local` (`APP_PASSWORD_HASH` with each `$` escaped as `\$`, `SESSION_SECRET`, `LINK_SIGNING_SECRET`, `API_TOKEN`).

Tests: `pnpm test` (needs the dev Postgres; each test gets its own schema).

## History

Budgie was a Python app (FastAPI, SQLite, systemd) until 2.0.0 (2026-12-10). Its SQLite file was copied into Postgres on that deploy; a copy is in `/var/backups/budgie`. Migration design: `docs/superpowers/specs/2026-12-10-ts-migration-design.md`.

## YouTube channels

Add a channel by its URL (`https://www.youtube.com/@handle`, `/channel/UC…`, `/user/…`, or any video URL) in `sources.yaml`, the web UI or the share sheet. Budgie uses the YouTube Data API v3, because YouTube's robots.txt blocks its channel feeds.

1. In the Google Cloud console, turn on **YouTube Data API v3** and make an API key (APIs & Services → Credentials). Limit the key to that API.
2. Put it in `/etc/budgie/budgie.env` as `YOUTUBE_API_KEY=…`, then restart the live slot (`hawk state budgie` names it): `sudo systemctl restart budgie-<slot>`. The jobs read it on their next run.

Each channel costs 2 of the 10,000 free quota units a day per ingest. Videos of 3 min or less (Shorts) are skipped. Live and upcoming videos wait until they end. The page shows each video's thumbnail and running time.

## When no feed is found

1. Run `pnpm budgie ticket URL` on your laptop (it needs the `sparrow` CLI; set `SPARROW_BIN` if it is not on `PATH`). Use the URLs from the ingest log's `FAILED` lines or from a "no feed found" in the web UI.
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
