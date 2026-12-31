# Newsletter

A daily page of tech posts from sources you pick. The page is ready at 7:00 a.m. US Eastern. An email with links to it and to each post goes out at the same time. Each day's page holds every new post, newest first: nothing ranks or caps them. An LLM tags each article with topics; it does not summarize or rewrite posts.

Spec: `docs/design.md`. Hosting on Vercel: `docs/superpowers/specs/2026-12-31-vercel-live-design.md`. Migration to TypeScript: `docs/superpowers/specs/2026-12-10-ts-migration-design.md`. Deferred work: `TODO.md`.

## How it runs

Vercel serves the site at `https://budgie.andrewminghanjiang.com`. The portfolio's `/budgie` redirects there.

- **Web:** Next.js (`src/app`), Tailwind, the `postgres` package. Rows are in schema `budgie` on Neon (with pgvector). The Neon role's `search_path` is `budgie, public`.
- **Jobs:** GitHub Actions (`.github/workflows/jobs.yml`), cron in UTC:
  - `daily` at 09:30 UTC (04:30 EST, 05:30 EDT): subscribes to new `sources.yaml` entries and fetches every active source, then LLM tags for new articles (see Tags), then builds today's issue. Tag and build run even when ingest failed.
  - `email` at 11:05 and 12:05 UTC: one of them is about 07:05 ET in any season. It builds the issue first if it is missing, then sends. It sends once a day (`issues.emailed_at`), and only between 07:00 and 09:00 ET.
  - Run one now: **Actions** → **jobs** → **Run workflow**, or `gh workflow run jobs.yml -f job=daily`.
  - GitHub turns off scheduled workflows in a public repo after 60 days with no commits. Turn it on again under **Actions**.
- **Alerts:** a failed step fails the run, and GitHub emails you. That happens when:
  - `ingest` crashes (DB down, a bug) or **every** active source failed in the run. One or a few failing sources do not fail it: they show red on `/sources` (`last_error`) and in the log as `FAILED <title>: <error>`.
  - `tag`: the inference service is not ready 4 minutes after the wake call, it stops answering, or every call failed. The next run picks up the untagged posts.
  - `build` fails to build the issue.
  - `email` fails to send (Resend error, missing env).
- **Jobs code:** `node dist/jobs.js <command>` (`src/cli/jobs.ts`), the same CLI you run by hand.
- **Deploy:** every push to `main` runs the tests, tags a release, migrates Neon (`node dist/migrate.js`), then `vercel build` and `vercel deploy --prebuilt` with a token (the Hobby plan can't build this org's repos). It stops if a key is missing in Vercel.
- **Backups:** Neon's history (point-in-time restore).

### Keys

| Where | Keys |
|---|---|
| Vercel (Production) | `DATABASE_URL` (pooled), `LINK_SIGNING_SECRET`, `SESSION_SECRET`, `BASE_URL`, `YOUTUBE_API_KEY` |
| GitHub secrets | `DATABASE_URL` (direct), `LINK_SIGNING_SECRET`, `YOUTUBE_API_KEY`, `RESEND_API_KEY`, `EMAIL_TO`, `INFERENCE_KEY`, `INFERENCE_SECRET`, `VERCEL_TOKEN` |
| GitHub variables | `BASE_URL`, `EMAIL_FROM`, `INFERENCE_URL`, `VERCEL_ORG_ID`, `VERCEL_PROJECT_ID` |

`.env.example` says what each one is. Keep `LINK_SIGNING_SECRET` the same as on the mini PC, so old email links still work.

## Sign-in

Anyone can open the site and read every page, without signing in. **Admin** on the right of the nav opens `/login`; signed in, it reads **Sign out**.

Each person who signs in has a token. `pnpm budgie user add NAME` prints a new one (`--owner` for you); send it to them. They paste it at `/login`, and a signed cookie keeps them in for a year. The API also takes `Authorization: Bearer <token>` (the phone's share sheet, `docs/share-shortcut.md`).

- The owner: adds, removes and refetches sources, sees Activity, and their clicks count as reads.
- Other signed-in users also keep their own Saved posts and Queue.
- Visitors read only: no Saved or Queue, and their clicks are not reads. The email's `/e` and `/re` links count as the owner's reads.
- `/api` writes need the owner (any signed-in user for `/api/lists`) and `Content-Type: application/json` (the CSRF guard).
- `user remove NAME` stops new sign-ins with that token. Browsers already signed in stay in until you change `SESSION_SECRET` (that signs everyone out).

Run user commands against Neon: `DATABASE_URL='<direct URL>' pnpm budgie user add ann`.

## Moving from the mini PC

In this order:

1. Neon: make a project (Postgres 17, AWS us-east-1, near Vercel's `iad1`). Copy the direct and the pooled connection URLs.
2. On the mini PC, stop the timers: `sudo systemctl stop budgie-ingest.timer budgie-tag.timer budgie-build.timer budgie-email.timer`.
3. Copy the data: `NEON_URL='<direct URL>' scripts/import-prod.sh`. It prints the row counts.
4. Make your user with your Authentik username, so your Saved and Queue carry over: `DATABASE_URL='<direct URL>' pnpm budgie user add <username> --owner`. Make one for each other user the same way (without `--owner`).
5. Vercel: in the demo's project, set the Vercel keys above, and add the domain `budgie.andrewminghanjiang.com`. GitHub: set the secrets and variables above.
6. Merge this change. The deploy migrates Neon and ships the site.
7. DNS: point `budgie.andrewminghanjiang.com` at Vercel (Vercel's domain page shows the record). Take budgie off the tailnet Caddy.
8. Check: sign in at `/login`, `/`, `/sources` (Unsubscribe shows), Saved and Queue, Activity, a `/e` link from an old email in a private window, and the share sheet (new token, `docs/share-shortcut.md`). Run `daily` and `email` once from **Actions**.
9. On the mini PC: stop and disable budgie in hawk, and drop schema `budgie` from hawk's Postgres once you trust Neon. Take the budgie app out of Authentik.

## Commands

Run a job now: `gh workflow run jobs.yml -f job=daily` (or `email`). Logs: the run's page under **Actions**.

On your laptop: `pnpm budgie <command>`. It uses the dev DB (schema `budgie`) unless `DATABASE_URL` is set.

| Command | What it does |
|---|---|
| `seed PATH` | Subscribe to every URL in a YAML file (`sources: [url, ...]`; an entry can also be `{url, title, adapter, include, ticket}`; `title` is the display name). Brings back unsubscribed sources. |
| `ingest [--seed PATH]` | Fetch new posts from all active sources |
| `build [--date YYYY-MM-DD]` | Build an issue (safe to re-run; replaces a failed one) |
| `email [--job]` | Send today's email now (`--job`: what the schedule runs: once a day, 07:00-09:00 ET) |
| `preview URL` / `subscribe URL` | Find a source's feed, or subscribe to it (JSON out) |
| `tag [--all]` | LLM tags for untagged articles of 150+ words (newest 100; `--all`: every one) |
| `tags report` | Free tags the LLM mapped to none, by posts: candidates for new list tags |
| `tags add TAG` | Add a list tag and rebuild `item_tags` (no stage 1 calls; the next `tag` run re-asks the none aliases) |
| `user add NAME [--owner]` / `user remove NAME` / `user list` | Make a user (prints their token), take one away, or list them |
| `ticket URL... [--parent BUDGIE-N]` | For each URL no adapter can read, file a Sparrow task with a probe report and add the URL to `pending:` in `sources.yaml` |

## Tags

Each article of 150+ words gets 1-5 tags from a fixed list (table `tags`, seeded with 72), kept for tag chips and filters later. They were features for a ranker, which was deprecated when budgie moved to Vercel. Nothing on the page uses them yet.

1. **Stage 1:** one LLM call per post (title, site, first 6000 chars) writes 2-5 free tags in the model's own words (`item_tags_open`).
2. **Stage 2:** each free tag goes through `tag_aliases`: a manual row (drop list -> none, synonym -> tag) wins, then an exact list match, then an `llm` row. A free tag with no row gets one LLM call ("which list tag, or none"), stored for good.
3. `item_tags` is rebuilt from both, so a list change needs no new stage 1 calls.

The model is Gemma 4 12B on the inference service (TASK-14, app `inference` on Modal, one L4, scales to zero). Its code is in `deploy/modal/`; deploy it by hand (see its README). The `tag` job wakes it, polls `/health` every 5 s for up to 4 minutes, then sends at most 4 calls at a time. Settings: `INFERENCE_URL`, `INFERENCE_KEY`, `INFERENCE_SECRET` (Modal proxy auth token), in GitHub (see Keys).

To grow the list: `pnpm budgie tags report`, then `pnpm budgie tags add <tag>`. To fix a loose alias, update its `tag_aliases` row and set `origin = 'manual'`.

On the laptop, run `llama-server` with the same GGUF and `--jinja`, and set `INFERENCE_URL=http://127.0.0.1:8080` with no key. A 404 on `/wake` counts as awake.

## Develop

```bash
pnpm install
```

```bash
pnpm dev
```

`pnpm dev` starts the dev Postgres (container `budgie-dev-pg`, pgvector, on `127.0.0.1:55433`), migrates schema `budgie` and runs `next dev`. Put dev secrets in `.env.local` (`LINK_SIGNING_SECRET`). Without `SESSION_SECRET`, dev treats you as the owner.

Tests: `pnpm test` (needs the dev Postgres; each test gets its own schema).

## History

Budgie was a Python app (FastAPI, SQLite, systemd) until 2.0.0 (2026-12-10). Its SQLite file was copied into Postgres on that deploy; a copy is in `/var/backups/budgie`. Migration design: `docs/superpowers/specs/2026-12-10-ts-migration-design.md`.

## YouTube channels

Add a channel by its URL (`https://www.youtube.com/@handle`, `/channel/UC…`, `/user/…`, or any video URL) in `sources.yaml`, the web UI or the share sheet. Budgie uses the YouTube Data API v3, because YouTube's robots.txt blocks its channel feeds.

1. In the Google Cloud console, turn on **YouTube Data API v3** and make an API key (APIs & Services → Credentials). Limit the key to that API.
2. Put it in Vercel and in GitHub secrets as `YOUTUBE_API_KEY` (see Keys), then redeploy. The jobs read it on their next run.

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
