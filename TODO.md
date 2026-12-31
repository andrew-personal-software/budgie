# TODO

## v1 known gaps (from the final review)

- Title + author dedup has no time window, so a recurring title ("Monthly roundup") merges with the first one forever.
- No private-IP guard on URLs followed from feeds and sitemaps.
- No catch-up email if GitHub starts both email runs after 09:00 ET.
- `issues` table is missing from the Parquet export.
- `backup_db` creates an empty DB when the path is wrong.
- Pages with no date metadata get no date (first_seen_at is used). Items ingested by the Python app before 2.0.0 may still carry a guessed date.
- `pnpm budgie ticket` takes URLs one by one; it does not re-check every `sources:` entry, and the web UI's "no feed found" does not file a ticket by itself.
- The listing adapter reads only the first page of the index, so a blog that posts more than a page between runs loses the overflow.

## Aggregators (deferred from v1)

- **engineering.fyi** — `https://www.engineering.fyi/feed.xml` exists but was empty (0 items) on 2026-10-27.
- **engineeringblogs.xyz** — not a post feed; publishes an OPML list of ~406 blog feeds at `https://engineeringblogs.xyz/engblogs.opml`.
- Open questions:
  - Treat aggregators as their own adapter type: resolve each post to the original URL, credit the original site/author, record the "via" source.
  - One-time OPML import vs. manual adds from the list.
  - Use aggregator sightings to suggest new sources ("seen 4× via aggregators, you liked 3 — subscribe?").

## Embeddings

- New items get no embedding since 2.0.0 (the Python embedder was removed). Old vectors are in `embeddings.vector` (pgvector). Add a TypeScript embedder (e.g. transformers.js with `intfloat/e5-base-v2`) if search or a ranker needs them.

## Tags (BUDGIE-22 follow-ups)

- Grow the list from `pnpm budgie tags report` (from the test: advertising, transportation, search, product management, programming languages, finance).
- Tag chips and tag filters in the UI; topic variety within an issue from tags.
- Tag videos, podcasts and short posts (v1 tags articles of 150+ words only).
- Known weak spots: a wrong free tag gives a wrong final tag; some LLM aliases are loose (fix with a manual `tag_aliases` row); one alias applies to every post.

## Ranker (deprecated 2026-12-31)

The ranker, thumbs and the 20-post cap were removed when budgie moved to Vercel: an issue holds every new post, newest first. Old thumbs (`events`), scores (`impressions`) and `ranker_models` are still in the database if it ever comes back.

## Ops (deferred from v1)

- Ingest now runs from GitHub's runners: a site that blocks cloud IPs fails there and shows red on `/sources`.

## Discoverability (deferred from v1)

- Main risk to the product: the feed runs out of interesting ideas because the source set is small and fixed.
- Find and suggest new sources/authors outside current subscriptions (aggregators, outbound links from liked posts, etc.).
