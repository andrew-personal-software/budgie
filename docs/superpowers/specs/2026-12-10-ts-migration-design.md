# Budgie on TypeScript, Next.js, Tailwind and Postgres — Design

Status: draft, 2026-12-10

## Intent

Move budgie off Python (FastAPI, Jinja, SQLite) onto the stack the owner's other apps use: TypeScript, Next.js (App Router), Tailwind and the shared Postgres. Why: the owner wants to put more work into the web app, and that is easier in the stack sparrow, crow and dodo already use. One language and one deploy shape across the apps.

The end state is all TypeScript. The web app moves first, so UI work can start early. The Python ingest, build and email code keeps running on Postgres until it is ported.

## Goals

- Same product: same pages, same daily schedule (ingest 06:00 and 18:00 ET, build 06:30, email 07:00), same ranker, same email.
- The web app is Next.js + Tailwind, and the same look as now (the same colors, a one-column layout, the same type scale).
- Data moves from SQLite to budgie's schema in the shared Postgres, with no loss: every table, every row, every embedding.
- Embeddings live in a pgvector column.
- budgie becomes a hawk `RUNTIME=podman` app, set up like dodo.
- Links in emails that were already sent keep working.
- At the end there is no Python in the repo.

## Non-goals

- A redesign. Polish comes after the migration, as its own work.
- Making new embeddings. The ranker does not read them. Existing vectors move; new items get none until a later task adds a TypeScript embedder (for example transformers.js running `intfloat/e5-base-v2`).
- The learned ranker and other `TODO.md` items.
- Authentik. budgie keeps its own password login (see Auth).

## Anti-goals

- The daily email or page breaks during the move, or a day is missed.
- Feedback history (events, impressions) is lost or changed. It is the training data.
- Extraction quality drops without anyone seeing it. The TS ingest must be checked against the Python output before Python is removed.
- Two languages for good.

## Constraints

- Mini PC, tailnet only, deployed by hawk. Podman apps get: `DATABASE_URL` (own role and schema in database `apps`), `PORT=3000`, `/var/lib/budgie` at `/data`, a read-only root, `envFiles` only under `/etc/budgie/`.
- The shared Postgres image is `docker.io/library/postgres:17`. It has no pgvector.
- `CREATE EXTENSION` needs the `postgres` superuser. App roles cannot run it.
- hawk already backs up each podman app's schema (`pg_dump` at 03:15, and before each migrate). budgie's own backup code goes away.
- hawk jobs are systemd timers (`OnCalendar`, `Persistent=true`). A missed run (box off) runs at boot.
- Conventional commits, PRs only, squash merged (as in the other repos).

## Approaches

1. **All TypeScript, web first (picked).** Postgres and the Next.js web app first. The Python jobs run in the same image on Postgres. Then port the jobs one by one, then delete Python. Early UI payoff, one language at the end. Cost: one image with Node and Python for a while.
2. **Keep the Python ingest for good.** Only the web moves. Keeps trafilatura's extraction quality. Cost: two languages and toolchains for good, against the reason for the move.
3. **Port the backend first, then the web.** Lowest risk to the email, but the UI work the owner wants waits until the end.

The owner picked 1.

## Design

### Stack

Copy dodo: Next.js 16 App Router, React 19, Tailwind v4 (`@tailwindcss/postcss`), the `postgres` npm package (raw SQL, no ORM), vitest, tsup for the job and CLI entry points, pnpm, Node 24. `Containerfile` and `deploy/hawk.json` like dodo's.

### Schema and migrations

TypeScript owns the schema from the first PR, with dodo-style migrations (`src/core/db.ts`, a `schema_version` table, `dist/migrate.js` run by hawk). Alembic is retired.

Tables and columns keep their current names, so the SQLAlchemy models still work in phase 1:
`sources, items, item_sources, embeddings, issues, impressions, events, ranker_models`. Datetimes become `timestamptz`; JSON becomes `jsonb`; `embeddings.vector` becomes `vector(768)`. The SQLAlchemy `Embedding` model changes its `vector` column to match, or is removed (Python stops embedding in phase 1).

### pgvector (a hawk change, done first)

In the hawk repo: change the image to a pgvector Postgres 17 image and add `CREATE EXTENSION IF NOT EXISTS vector` next to the existing `pg_trgm` line in `install.sh`. This restarts the shared Postgres, so every podman app has a short outage. The extension sits in `public`, which is on every app's `search_path`.

- Pin a tag on the same Debian release as the image the box runs now (check with `podman image inspect`; for bookworm, a `pgvector/pgvector:<ver>-pg17-bookworm` tag). A different glibc changes text sort order and can break unique text indexes in every app.
- After the switch, run `REINDEX DATABASE apps` once as a safety step. (Builder's call.)

### Jobs (replace APScheduler)

| Job | Schedule (`OnCalendar`) | Does |
|---|---|---|
| `ingest` | `*-*-* 06,18:00:00 America/New_York` | seed new `sources.yaml` entries, then fetch all active sources |
| `build` | `*-*-* 06:30:00 America/New_York` | build today's issue (safe to re-run; replaces a failed one) |
| `email` | `*-*-* 07:00:00 America/New_York` | send today's email |

- `Persistent=true` runs missed timers at boot, all at once and in no order. To keep the old worker's behavior (`misfire_grace_time` of 1 hour, and `catch_up`):
  - The `email` job first builds today's issue if it is missing or failed (build is idempotent), then sends.
  - The `email` job does nothing after 08:00 ET.
  - The `build` job is safe to run at any time. Ingest at boot is fine.
- Seeding moves from "worker start" to "start of each ingest". A source added in `sources.yaml` shows up at the next ingest, not at deploy. (Builder's call; see below.)
- The backup job goes away (hawk does it).
- Commands run by hand become `sudo systemctl start budgie-<job>`. The `budgie` wrapper script goes away.

### Phase 1: Postgres + Next.js web (Python jobs still run)

1. Migrations for the full schema.
2. One-time import (like dodo's `src/cli/import-sqlite.ts`): read the SQLite file with `node:sqlite`, copy each table in id order, turn embedding blobs (little-endian float32) into vectors, reset the sequences, and roll back unless every row count matches. **It runs inside `dist/migrate.js`**: after the migrations, if `items` is empty and `/data/newsletter.sqlite` exists, import it. So it runs before the web slot and timers start, and a re-run does nothing. hawk has no command for one-off containers, so this is the simplest place for it.
3. Next.js pages: `/`, `/issue/[day]`, `/history`, `/archive`, `/sources`, `/login`. Server components read Postgres. Client components only for thumbs, add source and unsubscribe.
4. Routes: `/c/[token]`, `/e/[token]` (click logging and redirect), `/api/feedback`, `/api/sources/preview`, `/api/sources` (POST), `/api/sources/[id]` (DELETE), `/api/version` (public, for hawk), `/healthz`. Same JSON shapes and status codes as now, so the share-sheet shortcut keeps working.
5. Source preview and subscribe need adapter discovery, which is still Python in phase 1. The web route runs the Python CLI as a child process (a new `newsletter preview URL --json` and `subscribe` command) until phase 2 ports discovery.
6. Image: Node 24 slim plus Python 3.12 and the Python package installed into a venv at build time (no onnxruntime, no torch). hawk jobs run the Python CLI from the venv.
7. Python on Postgres:
   - Add a Postgres driver (`psycopg`). Turn hawk's `postgres://` URL into `postgresql+psycopg://` in `config.py`.
   - Set the session time zone to UTC on connect, so `UTCDateTime` stays right on `timestamptz`.
   - Drop `embed.py` and the embed step from the ingest job.
8. Env: `deploy/hawk.json` lists `envFiles: ["/etc/budgie/budgie.env"]` only. **Not** `/etc/budgie/paths.env`: its SQLite `DATABASE_URL` would override hawk's. Before cutover, remove the single quotes around `APP_PASSWORD_HASH` in `budgie.env` (podman env files keep quotes as part of the value).

### How phase 1 lands

Every push to `main` deploys budgie, and the box runs the systemd runtime until cutover. So phase 1 is built on a long branch, `ts-migration`, with its own PRs into that branch. Merging it to `main` (as a `feat!:` PR) is the cutover deploy.

Cutover on the box, one night after 18:00 ET and well before 06:00 ET (so no ingest runs on an empty schema):

1. Stop `budgie-web` and `budgie-worker`. Disable them.
2. In the hawk repo, set `RUNTIME=podman` in `apps/budgie.env` (drop `SERVICES`). Merge, then `sudo hawk-update` on the box.
3. `sudo hawk setup budgie <checkout of ts-migration>`. It makes the role, schema, units and Caddy site.
4. Fix `/etc/budgie/budgie.env` (quotes, above).
5. Merge `ts-migration` to `main`. The release migrates, imports `/var/lib/budgie/newsletter.sqlite` (already there), then starts the web and the timers.
6. Check `/`, `/archive`, `/history`, `/sources`, thumbs, login with the old password, and a link from an old email.
7. Clean up: remove the old units, `/opt/budgie`, `/etc/budgie/paths.env` and `/var/lib/budgie/hf/`. Move the SQLite file to `/var/backups/budgie/`, so hawk's nightly tar of `/var/lib/budgie` stays small.

Rollback: stop the podman app, set `RUNTIME` back in hawk, start the old units. The SQLite file was not changed.

### Auth

Superseded by BUDGIE-21: Authentik signs you in (README, Sign-in). Link signing below is unchanged.

Keep budgie's own login, ported:

- Password: scrypt with the same format (`scrypt$<salt hex>$<hash hex>`, N=2^14, r=8, p=1, 32 bytes), so `APP_PASSWORD_HASH` stays the same. Node's `crypto.scrypt` handles it.
- Session cookie: a new HMAC cookie format. The owner logs in once after the cutover.
- Bearer `API_TOKEN` for the share sheet: same.
- Click and email links: port itsdangerous `Signer` byte for byte (HMAC-SHA1, key derived as `sha1(salt + "signer" + secret)`, base64url without padding, `.` separator, salts `nl-click` and `nl-email-click`). Old email links must still work. A test checks a link signed by the Python code.
- Login limiter (10 failures an hour), and the JSON content-type check on `/api` writes as the CSRF guard: same.

### Phase 2: port the jobs to TypeScript, one PR each

Order: email, build (ranker and issue compose), sources and discovery, ingest adapters (RSS, sitemap, listing, YouTube). Each PR changes that job's `hawk.json` command from Python to Node.

- `PoliteClient`: browser User-Agent, robots.txt, one request at a time per domain with a delay.
- Feeds: an XML feed parser (RSS 2.0 and Atom, `content:encoded`).
- Extraction (replaces trafilatura): `@mozilla/readability` on a DOM (`linkedom` or `jsdom`) for text; author and date from JSON-LD, `article:*` meta tags, `<time>`, then readability's byline. Do not guess today's date when no date is found (a known v1 gap).
- Sitemaps: own small parser for sitemap indexes, gzip and `<lastmod>`.
- **Parity check before switching ingest:** run the TS extractor on the URLs of the last ~200 items, and compare title, author, published date (same day) and word count (within 20%) with what Python stored. Write a report. Switch only when the owner has read it and agrees.
- Port the test fixtures in `tests/fixtures/` and the tests for adapters, URL canonicalizing and dedup, the ranker, issue compose, the email and the signer. Skip most route tests (the house style is few tests).

### Phase 3: remove Python

Delete `src/newsletter`, `tests/*.py`, `migrations/`, `alembic.ini`, `pyproject.toml`, `uv.lock`, the old `deploy/` files, the Python parts of the `Containerfile`, and the `uv` steps in CI. Port `newsletter ticket` (runs on the laptop, calls the `sparrow` CLI) to a TS CLI entry (`pnpm budgie ticket URL`). Update `README.md`, `docs/design.md` and `TODO.md`.

### Export

The Parquet export is dropped. Training code can read Postgres directly (for example pandas or polars `read_database`). (Builder's call; owner can override.)

## Before starting

- Merge the changes not yet committed on `main` (`emailer.py`, the templates, `tests/test_emailer.py`).

## Left to the builder

- Which feed parser and DOM library to use.
- Date and time-zone code (ET issue dates, 07:00 go-live).
- Tailwind setup details: the current colors become theme tokens.
- How the phase 1 web route calls the Python CLI for preview and subscribe.
