# Reader — Design

Status: draft, 2026-12-14

## Intent

Let the owner read articles inside budgie instead of on the original site. Why: budgie can only do more with a post (save it, save snippets of it, track progress through it, keep a read history) if the post is shown on a budgie page. This design builds that page. Saves, snippets and progress are later designs that build on it.

The owner's hard requirement: budgie must stay compatible with every source type it ingests, now and in the future. A new source type must never leave a post with no way to read it, and must never quietly ship without reader support.

## Goals

- A reader page that shows an article's content (text, headings, links, images, code, lists, quotes, tables) in budgie's look.
- Every readable post gets a second link, **"Read on budgie"**, next to the normal link. The normal link (title → original site) stays as it is.
- Opening a post in the reader counts as a read in History, the same way a click does today.
- A guarantee, enforced by types and tests, that every adapter delivers readable HTML for its articles or says plainly that it can't.
- A view of reader coverage per source, so a site that changes its markup and breaks extraction is visible.

## Non-goals

- Videos (YouTube items) and paywalled teasers (`is_teaser`). They keep linking to the original only.
- Saves, snippets, reading progress. Each is its own design after this one.
- An image proxy. Images load from the original site.
- Per-site extraction rules.
- Offline reading, editing or annotating content.

## Anti-goals

- A post that opens today stops opening (a dead end or an empty page).
- The reader shows a broken page (empty, or nav and cookie-banner junk) instead of falling back to the original.
- Stored HTML runs a script or loads anything other than images in budgie's pages.
- A new adapter ships with no reader support and nobody notices.

## Current state

- Adapters: `youtube`, `rss`, `sitemap`, `listing` (`src/core/ingest/sources.ts`). Each returns `RawItem`s (`src/core/ingest/base.ts`). `storeRawItem` (`src/core/ingest/pipeline.ts`) writes them to `items`.
- `items.text` is plain text, one line per block. HTML is thrown away:
  - `rss`: uses the feed's `content:encoded` / `description` HTML when it has ≥ 200 words. Otherwise it fetches the page and extracts it.
  - `sitemap`, `listing`: always fetch and extract the page (`fetchAndExtract` → `extractPage` in `src/core/ingest/extract.ts`). `extractPage` runs Readability, then `htmlToText` on `article.content`. When Readability fails it falls back to the whole `<body>`.
  - `youtube`: `kind: "video"`, text is the description.
- Links: issue page titles go to `/c/<signLink(impressionId)>`. Email links go to `/e/<signEmailLink(impressionId)>`. Both call `recordClick` (logs a `click` event under the owner/scanner/grace rules), then 302 to `items.url`.
- History (`readHistory` in `src/core/posts.ts`) and the ranker's click tiebreaker (`src/core/issue.ts`) both read `click` events.

## Approaches

1. **Store clean HTML at ingest (picked).** Keep the HTML ingest already has, sanitize it, store it on the item. The reader shows the stored copy. Old items get it from a one-time backfill. Fast, works when the original site is down, and the content never changes under the reader, which later snippet anchors need. This is also how feed readers and read-later apps (Miniflux, Instapaper, Readwise Reader) do it.
2. **Fetch at read time.** Extract when the reader opens, then cache. No ingest change, but slow, fails when the site is down, and the page can change after reading, which breaks snippets. Rejected by the owner.
3. **Frame or proxy the original page.** Many sites refuse framing, and budgie would not own the content, so saves and snippets would be impossible. Dropped.

## Design

### Data

Migration 2 (append to `MIGRATIONS` in `src/core/db.ts`):

```sql
ALTER TABLE items ADD COLUMN content_html text;
ALTER TABLE items ADD COLUMN html_checked_at timestamptz;
```

- `content_html` holds sanitized article HTML, or NULL.
- `html_checked_at` is set whenever ingest or the backfill tried to produce `content_html`, whether or not it succeeded. NULL means "never tried" (items from before the reader). The coverage view and the backfill both use it.
- **Write once.** Once set, it is never overwritten (not by dedup, re-ingest or backfill). Later snippet anchors depend on it staying the same. Filling a NULL later is allowed.
- **Readable** = `kind = 'article' AND NOT is_teaser AND content_html IS NOT NULL`. This rule lives in one TS function and one SQL fragment in `src/core/reader.ts`. Every page that decides whether to show "Read on budgie" uses them.

### Adapter contract (the guarantee)

1. `RawItem` gets a **required** field `html: string | null`. It is required, not optional, so TypeScript stops any adapter, current or new, until its author decides what to put there. `null` means "this item can't be read in budgie" and is always allowed (videos return `null`).
2. `Extracted` (from `extractPage`) gets `html: string | null`. It is Readability's `article.content` when Readability succeeds. It is `null` when Readability fails, because the whole-body fallback is junk for reading, though still fine for `text`.
3. `rss` passes the feed HTML when it uses the feed text, and the extracted HTML when it fetches the page. `sitemap` and `listing` pass `ex.html`. `youtube` passes `null`.
4. `storeRawItem` sanitizes `raw.html` (below) and stores it as `content_html`. It stores NULL when the sanitized result has fewer than a minimum number of words (builder sets the number; start near 100), so empty or near-empty extractions fall back to the original.
5. **Contract test** `src/core/ingest/contract.test.ts`:
   - Holds a table of cases keyed by adapter name. Each case is a fixture site run through `fakeweb.ts`, plus what the adapter must produce.
   - Fails if the set of adapter names in `defaultAdapters()` differs from the table's keys. A new adapter breaks the build until someone writes its case.
   - For an article adapter, the case must yield at least one item that is readable after `storeRawItem`.
   - For a non-article adapter (`youtube`), the case asserts `html` is `null` and `kind` is not `article`.
6. The `add-source` skill (`.claude/skills/add-source/SKILL.md`) and the adapter comment in `base.ts` say that a new adapter needs a contract case.

### Sanitizing

- My call: use `sanitize-html` (server-side, no DOM needed), wrapped in one function `sanitizeArticle(html, baseUrl)` in `src/core/reader.ts`.
- Allow-list only: text structure (`p`, `h2`–`h6`, `ul`, `ol`, `li`, `blockquote`, `pre`, `code`, `em`, `strong`, `b`, `i`, `sup`, `sub`, `br`, `hr`), `a[href]`, `img[src, srcset, alt, width, height]`, `figure`, `figcaption`, tables. Demote `h1` to `h2` (the page title is the `h1`).
- Drop everything else: scripts, styles, `class`, `style`, `on*`, iframes, forms, embeds, SVG.
- URL schemes: `http`, `https`, `mailto` for links; `http`, `https` for images. Resolve relative URLs against the item's URL. Treat common lazy-load attributes (`data-src`, `data-srcset`) as `src`/`srcset`.
- Links open in a new tab with `rel="noopener noreferrer"`.
- The reader page runs the stored HTML through `sanitizeArticle` again before it renders it. This costs a few milliseconds and protects against old or bad rows.
- Images get `loading="lazy"` and `referrerpolicy="no-referrer"`, like thumbnails today.

### Routes and links

- **`/read/[itemId]`**, the reader page. It is visible to the same people as issue pages.
  - Header: title (`h1`), source, author, published date, length label, a "Read the original" link, and thumbs (tied to the item's latest impression; hidden if it has none).
  - Body: the sanitized HTML.
  - If the item is not readable, it 302s to `items.url`, so a reader link can never dead-end. If the item does not exist, it returns 404.
- **`/r/[token]`** (issue page) and **`/re/[token]`** (email): signed like `/c` and `/e`, with their own salts. They call `recordClick` with the same owner rules, then 302 to `/read/<itemId>`. An open in the reader logs a normal `click` event, so History and the ranker keep working with no query changes. (My call: reuse `click` instead of a new event type. Where the read happened is not needed yet. The progress design can add reader-specific events.)
- **Issue page** (`IssueView`): readable posts get a "Read on budgie" link on the meta line. `Post` gets `readerHref` and `readerEmailHref` (null when not readable).
- **Email** (`src/core/email.ts`): readable posts get the same link, using the email token (my call).
- **History**: readable rows get a "Read on budgie" link to `/read/<itemId>`. Opening from History does not log another click.

### Coverage view

- The sources page shows reader coverage per source: of the source's last 20 article items (not teasers) with `html_checked_at` set, how many are readable. For example, "reader 18/20". Items from before the reader don't count, so most of them never being backfilled does not cause false alarms. A source with no checked items yet shows nothing.
- A source at 0 stands out. This catches what the contract test can't: a real site changing its markup.
- This replaces the earlier idea of a "reader: yes/no" in the add-source preview. Preview reads titles only and does not extract posts, and adding extraction there would slow it down.

### Backfill

- A CLI job `pnpm budgie backfill-html` (`src/cli/jobs.ts`).
- It covers items that have an impression (they were in an issue), are `kind = 'article'`, are not teasers, and have `html_checked_at IS NULL`.
- For each item it fetches `items.url` with the polite client, runs `extractPage`, sanitizes, stores, and sets `html_checked_at`. It never touches `text`, `title` or other fields.
- A failed extraction leaves `content_html` NULL but sets `html_checked_at`, so re-runs don't fetch it again. A network failure leaves both NULL, so a re-run retries it. The job is safe to re-run. It takes `--limit`.
- Run it once after the deploy.

## Left to the builder

- The reader's styling: readable line length, image max width, code blocks that scroll sideways, dark mode that follows the site. Use `@tailwindcss/typography` or hand-written prose styles.
- The exact allow-list details and the minimum word count.
- Fixtures for the contract test. Reuse `tests/fixtures/` where possible.
- Wording and placement of "Read on budgie" in the page, email and History, within the decisions above.

## Calls made without the owner

Marked "my call" above: `sanitize-html`; reuse the `click` event; the link in email; coverage on the sources page instead of the preview; backfill covers only items that were in an issue; coverage counts only items ingest or the backfill has checked (`html_checked_at`).
