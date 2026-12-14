import type { Db, Sql } from "../db";
import type { Adapter, RawItem } from "./base";
import { readerHtml } from "../reader";
import { wordCount } from "./extract";
import type { PoliteClient } from "./http";
import { canonicalizeUrl, dedupKey, domainOf } from "./urls";

const ERROR_MAX = 500;

// A canonical link that points at a site root (a common CMS mistake) would merge every post into one item.
function canonical(raw: RawItem): string {
  let link = raw.canonicalLink ?? null;
  const path = (u: string) => {
    try {
      return new URL(u, raw.url).pathname.replace(/^\/+|\/+$/g, "");
    } catch {
      return "";
    }
  };
  if (link && !path(link) && path(raw.url)) link = null;
  return canonicalizeUrl(raw.url, link);
}

/** Stores a raw post (or finds it by canonical URL, then by title + author) and links it to the source. */
export async function storeRawItem(db: Db, sourceId: number, rawIn: RawItem, now: Date): Promise<{ id: number; created: boolean }> {
  // Postgres text rejects NUL, which scraped pages sometimes carry.
  const clean = (s: string) => s.replace(/\0/g, "");
  const raw = { ...rawIn, url: clean(rawIn.url), title: clean(rawIn.title), text: clean(rawIn.text), html: rawIn.html && clean(rawIn.html), author: rawIn.author && clean(rawIn.author) };
  const url = canonical(raw);
  const key = dedupKey(raw.title, raw.author);
  let [item] = await db<{ id: number }[]>`SELECT id FROM items WHERE canonical_url = ${url}`;
  if (!item && key) [item] = await db<{ id: number }[]>`SELECT id FROM items WHERE dedup_key = ${key} ORDER BY id LIMIT 1`;
  const created = !item;
  // Relative links resolve against the page they came from, not the canonical URL.
  const html = (raw.kind ?? "article") === "article" ? readerHtml(raw.html, raw.url) : null;
  if (!item) {
    const published = raw.publishedAt && raw.publishedAt > now ? now : raw.publishedAt;
    [item] = await db<{ id: number }[]>`INSERT INTO items
      (canonical_url, url, title, author, site_domain, published_at, first_seen_at, text, word_count, dedup_key, is_teaser, kind, media,
        content_html, html_checked_at)
      VALUES (${url}, ${raw.url}, ${raw.title}, ${raw.author}, ${domainOf(url)}, ${published}, ${now}, ${raw.text}, ${wordCount(raw.text)},
        ${key}, ${raw.isTeaser ?? false}, ${raw.kind ?? "article"}, ${raw.media ? db.json(raw.media) : null}, ${html}, ${now})
      RETURNING id`;
  } else if (html) {
    // content_html is write-once: a later sighting only fills a NULL.
    await db`UPDATE items SET content_html = ${html}, html_checked_at = ${now} WHERE id = ${item.id} AND content_html IS NULL`;
  }
  await db`INSERT INTO item_sources (item_id, source_id, seen_at, raw_url) VALUES (${item.id}, ${sourceId}, ${now}, ${raw.url})
    ON CONFLICT DO NOTHING`;
  return { id: item.id, created };
}

type SourceRow = { id: number; title: string; adapter: string; config: Record<string, unknown>; state: Record<string, unknown> };

/** Fetches one source and stores what it found, in one transaction. Returns the number of new items. */
export async function ingestSource(db: Sql, source: SourceRow, client: PoliteClient, adapters: Map<string, Adapter>, now: Date): Promise<number> {
  const adapter = adapters.get(source.adapter);
  if (!adapter) throw new Error(`no adapter named ${source.adapter}`);
  const result = await adapter.fetch(source.config, source.state ?? {}, client);
  return (await db.begin(async (t) => {
    let fresh = 0;
    for (const raw of result.items) fresh += (await storeRawItem(t, source.id, raw, now)).created ? 1 : 0;
    await t`UPDATE sources SET state = ${t.json(result.state as never)}, last_fetched_at = ${now}, last_error = NULL WHERE id = ${source.id}`;
    return fresh;
  })) as number;
}

/** Ingests every active source. One failing source never stops the run. */
export async function ingestAll(db: Sql, client: PoliteClient, adapters: Map<string, Adapter>, now: Date): Promise<Map<number, number | string>> {
  const sources = await db<SourceRow[]>`SELECT id, title, adapter, config, state FROM sources WHERE status = 'active' ORDER BY id`;
  const results = new Map<number, number | string>();
  for (const s of sources) {
    try {
      results.set(s.id, await ingestSource(db, s, client, adapters, now));
    } catch (e) {
      const message = (e instanceof Error ? `${e.name}: ${e.message}` : String(e)).slice(0, ERROR_MAX);
      console.warn(`source ${s.id} (${s.title}) failed: ${message}`);
      await db`UPDATE sources SET last_error = ${message}, last_fetched_at = ${now} WHERE id = ${s.id}`;
      results.set(s.id, message);
    }
  }
  return results;
}
