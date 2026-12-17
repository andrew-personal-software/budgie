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

## Sign-in

Authentik signs you in, like sparrow and crow. Caddy (hawk `AUTH=authentik`) checks the session and sends `X-Authentik-Username`, `X-Authentik-Groups` and `X-Budgie-Proxy-Secret`. Budgie trusts the headers only when the secret matches `BUDGIE_PROXY_SECRET` (`src/core/auth.ts`, `src/proxy.ts`).

- Group `budgie-admin` is the owner: thumbs, Activity, adding and removing sources, and clicks count as reads.
- Group `budgie-user` can read the pages, and keep their own Saved posts and Queue. Other users get 403.
- No sign-in: `/api/version`, `/healthz`, and the email's `/e` and `/re` links (hawk `AUTH_OPEN`). Those links count as the owner's reads. `/re` then opens `/read`, which needs sign-in.
- The phone share sheet sends an Authentik app password (`docs/share-shortcut.md`).
- `/api` writes need the owner (any signed-in user for `/api/progress` and `/api/lists`) and `Content-Type: application/json` (the CSRF guard).

Moving from the old password login (BUDGIE-21), in this order, so nobody is locked out:

1. Authentik: application `budgie`, proxy provider, forward auth (single application), external host `https://budgie.andrewminghanjiang.com`. Make groups `budgie-admin` (you) and `budgie-user`, bind both, and add the app to the embedded outpost.
2. Make a secret (`openssl rand -base64 32`). Put it in `/etc/caddy/caddy.env` and `/etc/budgie/budgie.env` as `BUDGIE_PROXY_SECRET`.
3. Ship the hawk PR (`AUTH=authentik`, `AUTH_OPEN` in `apps/budgie.env`), then `sudo hawk-update` and `sudo hawk setup budgie <checkout>`. The old budgie keeps working behind Authentik. Only the share sheet's old bearer token stops.
4. Change the phone shortcut to the app password (`docs/share-shortcut.md`).
5. Merge this change. Check `/`, `/sources` (Unsubscribe shows), thumbs, Activity, a `/e` link from an old email in a private window, and the share sheet.
6. Remove `APP_PASSWORD_HASH`, `SESSION_SECRET` and `API_TOKEN` from `/etc/budgie/budgie.env`.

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
| `ticket URL... [--parent BUDGIE-N]` | For each URL no adapter can read, file a Sparrow task with a probe report and add the URL to `pending:` in `sources.yaml` |

## Develop

```bash
pnpm install
```

```bash
pnpm dev
```

`pnpm dev` starts the dev Postgres (container `budgie-dev-pg`, pgvector, on `127.0.0.1:55433`), migrates schema `budgie` and runs `next dev`. Put dev secrets in `.env.local` (`LINK_SIGNING_SECRET`). Without `BUDGIE_PROXY_SECRET`, dev treats you as the owner.

Tests: `pnpm test` (needs the dev Postgres; each test gets its own schema).

## History

Budgie was a Python app (FastAPI, SQLite, systemd) until 2.0.0 (2026-12-10). Its SQLite file was copied into Postgres on that deploy; a copy is in `/var/backups/budgie`. Migration design: `docs/superpowers/specs/2026-12-10-ts-migration-design.md`.

## YouTube channels

Add a channel by its URL (`https://www.youtube.com/@handle`, `/channel/UC…`, `/user/…`, or any video URL) in `sources.yaml`, the web UI or the share sheet. Budgie uses the YouTube Data API v3, because YouTube's robots.txt blocks its channel feeds.

1. In the Google Cloud console, turn on **YouTube Data API v3** and make an API key (APIs & Services → Credentials). Limit the key to that API.
2. Put it in `/etc/budgie/budgie.env` as `YOUTUBE_API_KEY=…`, then restart the live slot (`hawk state budgie` names it): `sudo systemctl restart budgie-<slot>`. The jobs read it on their next run.

Each channel costs 2 of the 10,000 free quota units a day per ingest. Videos of 3 min or less (Shorts) are skipped. Live and upcoming videos wait until they end. The page shows each video's thumbnail and running time.

## Podcasts

Add a show by its RSS feed, or by an Apple Podcasts (`podcasts.apple.com/…/id123`), Overcast (`overcast.fm/itunes123/…`) or Spotify (`open.spotify.com/show/…`) link. Budgie finds the show's RSS feed and stores it as an RSS source. Episodes open on their own page, with their running time.

Spotify has no feeds, so budgie finds the show by name and author in Apple's podcast directory (the iTunes Search API; no key). Apple's robots.txt forbids `/search` for crawlers; budgie calls the API once per show you add, so it skips that rule for Apple's API only. Shows only on Spotify have no feed and cannot be added.

To add another podcast app, add a finder to `FINDERS` in `src/core/ingest/podcast.ts`.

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
