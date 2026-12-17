# Search

## Why
Budgie ingests many more posts than it shows in issues. Today there is no way to find a post again, or to find one you never saw. Search makes every ingested post findable by its words and its details.

## Goals
- A `/search` page with one box. It searches every row in `items`, not only posts that were in an issue.
- It matches title, author, site, source name and body text.
- Results are ranked by one score, built from named signals (below).
- Query syntax in the Gmail / GitHub style: words, `"phrase"`, `-word`, `OR`, and `key:value` qualifiers.
- Results reuse the existing post card (`ArticleRow`), with a snippet of the match under the title and meta line.
- A **Search** link in the nav.

## Non-goals
- Semantic search. It comes later as one more signal in the score (see TODO.md, Embeddings).
- Filter controls on the page (dropdowns, chips). Qualifiers cover this for now.
- Typo tolerance, autocomplete and saved searches.
- Search in the email or in the reader.
- Body text past the first 100,000 characters (see the column below).

## Anti-goals
- Ingest must never fail because of the search column. A very long `text` must not overflow the `tsvector` size limit (1 MB).
- The page must not be slow. Snippets are made only for the rows on the shown page.

## Approaches
- **Picked: a generated column.** `items.search` is a stored `tsvector` that Postgres keeps up to date by itself from title, author, site and body. Source names live in `sources`, which a generated column cannot read, so the query joins each post's source-name vector onto `items.search` at search time (below). That table is small (tens of rows), so this is cheap. Nothing can get out of date.
- Rejected: a trigger column that also holds source names. It needs triggers on `items`, `item_sources` and `sources`, and it can go stale if a trigger misses a case.

## Query syntax
Free text goes to Postgres `websearch_to_tsquery('english', …)`, which reads words (all must match), `"phrase"`, `-word` and `OR`.

Qualifiers are parsed in TypeScript before that and removed from the free text:

| Qualifier | Matches |
|---|---|
| `source:x` | any of the post's sources (`item_sources` → `sources`) whose `title` or `site_domain` contains `x` |
| `author:x` | `items.author` contains `x` |
| `site:x` | `items.site_domain` contains `x` |
| `kind:x` | `items.kind` equals `x` (`article`, `video`, `podcast`) |
| `after:YYYY-MM-DD` | published on or after that day (ET) |
| `before:YYYY-MM-DD` | published before that day (ET) |

Rules:
- The format is `key:value` with no space. Use quotes for spaces: `source:"Uber Engineering"`. `key: value` (with a space) is not a qualifier; it is plain text.
- `-key:value` excludes.
- "Contains" is case-insensitive. Escape `%` and `_` in the value.
- Same key twice means OR (`source:uber source:netflix`). Different keys mean AND. This follows GitHub.
- An unknown key (`foo:bar`, `http://…`) is plain text.
- A bad value (`kind:book`, `after:yesterday`) is ignored, and the page shows one line saying so, for example "Ignored kind:book (use article, video or podcast)".
- The publish date is `published_at`, or `first_seen_at` when it is null. *Builder's call: which Postgres date expression.*

## Matching and score
The column (one migration appended to `MIGRATIONS` in `src/core/db.ts`; migrations are append-only, so this must be right the first time):

```sql
ALTER TABLE items ADD COLUMN search tsvector GENERATED ALWAYS AS (
  setweight(to_tsvector('english', title), 'A') ||
  setweight(to_tsvector('english',
    coalesce(author, '') || ' ' || site_domain || ' ' || replace(site_domain, '.', ' ')), 'B') ||
  setweight(to_tsvector('english', left(text, 100000)), 'C')
) STORED;
CREATE INDEX items_search ON items USING gin (search);
```

- The domain is in twice. Postgres reads `blog.cloudflare.com` as one token, so the dotted-to-spaces copy lets the plain word `cloudflare` match.
- The body is capped at 100,000 characters (about 16,000 words). Two reasons: the `tsvector` 1 MB limit, and the 16,383 position limit. Past that limit, phrase matches and `ts_rank_cd` stop working. The longest `text` in dev is about 125,000 characters, so only the tail of the very longest posts is lost.

**The match.** Each post's document is `items.search || src.tsv`, where `src.tsv` is `setweight(to_tsvector('english', string_agg(sources.title, ' ')), 'B')` over the post's sources. A post matches when it passes every qualifier and, if there is free text, `(items.search || src.tsv) @@ q`. Combining the two before the match means `uber kafka` finds a Kafka post from "Uber Engineering", and `-kafka` excludes Kafka posts even when the source name lacks the word. This combined match cannot use the GIN index, so it scans `items`. That is fine at budgie's size (thousands of rows; the `@@` runs on stored vectors and parses nothing). Budget: under 200 ms for a page on prod data. Keep the index: the builder may use `items.search @@ q` as a fast prefilter, or the plan can drop it if it is unused.

Signals, each a number per post, all on the combined document `d`:
- **title**: `ts_rank('{0,0,0,1}', d, q)`, A weight only.
- **meta**: `ts_rank('{0,0,1,0}', d, q)`, B weight only (author, site, source names).
- **body**: `ts_rank_cd('{0,1,0,0}', d, q, 1)`, C weight only. Flag 1 divides by log of length, so long posts do not win only because they are long.
- **recency**: a multiplier from the post's age.

Score:

```
score = (W_TITLE·title + W_META·meta + W_BODY·body) × recency
recency = R_FLOOR + (1 − R_FLOOR) · 0.5^(age_days / HALF_LIFE_DAYS)
```

Start with `W_TITLE = 1.0, W_META = 0.4, W_BODY = 0.2, R_FLOOR = 0.7, HALF_LIFE_DAYS = 365`. The weights are named constants in one place in `src/core/search.ts`, passed into the SQL. Tests pin the behavior, not the numbers:
- A title match ranks above a match only in the body.
- A source-name match ranks above a match only in the body.
- Of two posts that match equally, the newer one ranks first.
- An old post with a strong title match still beats a new post with a weak body match.
- `uber kafka` finds a Kafka post from a source named "Uber Engineering".

Order: `score DESC, publish date DESC, id DESC`. With qualifiers only (no free text), every score is 0, so the date sort gives newest first. With an empty box, the page shows the box and no results.

## The page
- `/search?q=…&page=N`, 20 results a page. The query is in the URL, so bookmarks and the back button work.
- Title "Search". The box is a plain GET form, so it works without JavaScript. On load it is focused and holds the current query.
- A line under the box: "N results" (and any "Ignored …" lines).
- Cards come from `postCards` in `src/core/cards.ts`, in score order, rendered with `ArticleRow` the same way `ListedPosts` does (meta = source, author).
- The snippet goes in `ArticleRow`'s `footer` slot: one `ts_headline` fragment of the body, about 30 words, with matched words in bold. Set `StartSel`/`StopSel` to control characters (by default they are `<b>`/`</b>`), and React splits on them, so post text can never inject HTML. When the body does not match, `ts_headline` gives the start of the body; show that.
- `Pager` keeps `q` in its links (today it builds `?page=` only) and on this page uses "Previous" / "Next".
- With no viewer (signed out), show the cards with no ⋯ menu, no status and no progress, like `src/app/source/[id]/page.tsx` does. `postCards` needs a `Viewer`, so either make it accept none or build the signed-out cards the way the source page does (builder's call).
- Nav order: Budgie, Activity, Saved, Sources, Search.

## Where the code goes
- `src/core/search.ts`: `parseQuery(input)` (pure) and `search(db, viewer, parsed, page)`, which returns item ids, scores, snippets and a total.
- `src/core/search.test.ts`: parser cases, and ranking cases against the test database (`src/core/testdb.ts`).
- `src/app/search/page.tsx`, a small snippet component, and edits to `Nav.tsx`, `Pager.tsx` and `db.ts`.

## Left to the builder
Exact SQL shape (CTEs vs subqueries), the snippet component's markup, how the count query is shared with the page query, and how the "Ignored …" lines read.
