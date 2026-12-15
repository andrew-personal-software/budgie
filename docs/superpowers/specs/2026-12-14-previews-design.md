# Post and source previews

## Why
Daily posts and sources are text-only lists. A small picture beside each title makes them faster to scan.

## Goals
- A 64px rounded square on the left of each daily post title and each source title, image cropped to fill.
- Post picture, first found: YouTube thumbnail, the article's `og:image`, the source's icon, a letter tile.
- Source picture: the site icon, else a letter tile (first letter of the title).

## Non-goals
- No re-fetch of old articles for `og:image`; old posts fall back to the source icon.
- No change to the email layout.
- No image proxy or caching; pictures load from the other site with `referrerPolicy="no-referrer"`, like YouTube thumbnails today.

## Approaches
- **Picked: save the image URL at ingest.** `extractPage` reads `og:image`/`twitter:image` into `items.media.image_url`. Ingest finds the source icon on the homepage (`apple-touch-icon`, then `icon`, then `/favicon.ico`) and saves it in a new `sources.icon_url` column.
- Rejected: a third-party favicon service. It leaks every source domain to that service.
- Rejected: backfilling `og:image` for old items. It re-fetches many pages for little gain, since the source icon covers them.

## Left to the builder
Where the icon lookup runs in the ingest flow, and the letter tile's colors (use the existing theme tokens).
