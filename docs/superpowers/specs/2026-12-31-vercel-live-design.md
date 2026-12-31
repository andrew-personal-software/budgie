# Live budgie on Vercel

Date: 2026-12-31. Status: approved in chat ("go ahead").

## Intent

Run budgie on Vercel and Neon instead of the mini PC, like crow (`crow/docs/superpowers/specs/2026-12-23-vercel-live-design.md`).
Andrew owns it. A few other people browse it as it is arranged today. Nothing is tailored to them.

## Decisions from the chat

- The real app takes over the Vercel project that served the demo. The demo build goes away.
- The jobs run on GitHub Actions. Ingest runs once a day, and the jobs run earlier, so a late GitHub start still makes 07:00.
- Sign-in uses tokens, like crow. The owner can do everything. Users can do everything but add, remove or refetch sources.
- The ranker is deprecated: an issue holds every fresh post, and the email lists all of them (no cap).

## Design

- **Hosting:** Vercel, at `https://budgie.andrewminghanjiang.com` (no basePath). The portfolio's `/budgie` redirects there.
- **Database:** Neon Postgres with pgvector, schema `budgie`, with the role's `search_path` set to `budgie, public` (as on hawk).
  `scripts/import-prod.sh` copies the mini PC's schema into Neon once. A pooled URL turns off prepared statements.
- **Sign-in:** table `users` (username, sha-256 of the token, owner flag). `pnpm budgie user add NAME [--owner]` prints a new
  token; `user remove NAME` and `user list` manage them. `/login` takes the token and sets a signed cookie (HMAC with
  `SESSION_SECRET`, 1 year) that holds the username and owner flag. The API also takes `Authorization: Bearer <token>`
  (the phone share sheet). Usernames stay the Authentik ones, so Saved and Queue carry over.
  Update (same day): anyone can read the pages without signing in. Sign-in moved to an **Admin** link on the right of
  the nav (**Sign out** when signed in). The API routes still check every write.
- **Who can do what:** unchanged from today. Owner only: add, remove and refetch sources, Activity, and clicks count as reads.
- **Ranker:** `rank.ts`, thumbs (UI, `/api/feedback`) and the per-source cap go. An issue holds every post from the last 7 days
  from active sources that no issue showed yet, newest first. Old thumbs, scores and `ranker_models` stay in the database.
- **Jobs** (`.github/workflows/jobs.yml`, cron in UTC):
  - `daily` at 09:30 UTC (04:30 EST, 05:30 EDT): ingest, tag, build, one after the other.
  - `email` at 11:05 and 12:05 UTC: one of them is 07:05 ET. It sends between 07:00 and 09:00 ET, once a day
    (`issues.emailed_at`), so the second run sends only when the first did not.
  - A failed run is a failed workflow, and GitHub emails Andrew (this replaces hawk's Discord alert).
- **Deploy:** on a push to `main`: test, tag a release, migrate Neon, then `vercel build` and `vercel deploy --prebuilt`
  (the Hobby plan cannot build this org's repos). It stops if a key is missing in Vercel.
- **Removed:** the demo build, Authentik headers and `BUDGIE_PROXY_SECRET`, hawk's `deploy/hawk.json` and release job.

## Approaches

- Jobs on GitHub Actions (picked) over Vercel Cron: Hobby cron runs once a day and can be an hour late, and `tag` can wait
  4 minutes for Modal, near the function limit.
- Tokens in a table (picked) over one shared user token: Saved and Queue are per user, so each user needs a name.
- A signed cookie (picked) over a database check on each request: no extra query per page. The cost: a removed user stays
  signed in until the cookie expires or `SESSION_SECRET` changes.

## Left to the builder

The import script's details, test changes, and the README's setup steps.
