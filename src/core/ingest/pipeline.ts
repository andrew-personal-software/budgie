import { decodeHTML } from "entities";
import type { Db, Sql } from "../db";
import type { Adapter, RawItem } from "./base";
import { readerResult } from "../reader";
import { wordCount } from "./extract";
import type { PoliteClient } from "./http";
import { findIcon } from "./icon";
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

// Feeds often escape twice (or put entities in CDATA), so a title can still read `Slack&#8217;s` after XML parsing.
const ENTITY = /&(#\d+|#x[\da-f]+|[a-z][a-z\d]*);/i;
const plain = (s: string) => (ENTITY.test(s) ? decodeHTML(s) : s);

/** Decodes entities left in titles and authors saved before `storeRawItem` decoded them. Returns how many items changed. */
export async function decodeStoredTitles(db: Db): Promise<number> {
  const rows = await db<{ id: number; title: string; author: string | null }[]>`
    SELECT id, title, author FROM items WHERE title ~* ${ENTITY.source} OR author ~* ${ENTITY.source}`;
  let changed = 0;
  for (const r of rows) {
    const title = plain(r.title);
    const author = r.author && plain(r.author);
    if (title === r.title && author === r.author) continue;
    await db`UPDATE items SET title = ${title}, author = ${author}, dedup_key = ${dedupKey(title, author)} WHERE id = ${r.id}`;
    changed++;
  }
  return changed;
}

/** Stores a raw post (or finds it by canonical URL, then by title + author) and links it to the source. */
export async function storeRawItem(db: Db, sourceId: number, rawIn: RawItem, now: Date): Promise<{ id: number; created: boolean }> {
  // Postgres text rejects NUL, which scraped pages sometimes carry.
  const clean = (s: string) => s.replace(/\0/g, "");
  const raw = { ...rawIn, url: clean(rawIn.url), title: plain(clean(rawIn.title)), text: clean(rawIn.text), html: rawIn.html && clean(rawIn.html),
    author: rawIn.author && plain(clean(rawIn.author)) };
  const url = canonical(raw);
  const media = raw.image ? { ...(raw.media ?? {}), image_url: raw.image } : (raw.media ?? null);
  const key = dedupKey(raw.title, raw.author);
  let [item] = await db<{ id: number }[]>`SELECT id FROM items WHERE canonical_url = ${url}`;
  if (!item && key) [item] = await db<{ id: number }[]>`SELECT id FROM items WHERE dedup_key = ${key} ORDER BY id LIMIT 1`;
  const created = !item;
  // Relative links resolve against the page they came from, not the canonical URL.
  const { html, reason } = (raw.kind ?? "article") === "article" ? readerResult(raw.html, raw.url, raw.htmlReason) : { html: null, reason: null };
  if (!item) {
    const published = raw.publishedAt && raw.publishedAt > now ? now : raw.publishedAt;
    [item] = await db<{ id: number }[]>`INSERT INTO items
      (canonical_url, url, title, author, site_domain, published_at, first_seen_at, text, word_count, dedup_key, is_teaser, kind, media,
        content_html, html_checked_at, html_reason)
      VALUES (${url}, ${raw.url}, ${raw.title}, ${raw.author}, ${domainOf(url)}, ${published}, ${now}, ${raw.text}, ${wordCount(raw.text)},
        ${key}, ${raw.isTeaser ?? false}, ${raw.kind ?? "article"}, ${media ? db.json(media as never) : null}, ${html}, ${now}, ${reason})
      RETURNING id`;
  } else if (html) {
    // content_html is write-once: a later sighting only fills a NULL.
    await db`UPDATE items SET content_html = ${html}, html_checked_at = ${now}, html_reason = NULL WHERE id = ${item.id} AND content_html IS NULL`;
  }
  await db`INSERT INTO item_sources (item_id, source_id, seen_at, raw_url) VALUES (${item.id}, ${sourceId}, ${now}, ${raw.url})
    ON CONFLICT DO NOTHING`;
  return { id: item.id, created };
}

type SourceRow = {
  id: number; title: string; adapter: string; config: Record<string, unknown>; state: Record<string, unknown>;
  input_url?: string; icon_checked_at?: Date | null;
};

const ICON_MAX_AGE_MS = 30 * 86400_000;

/** Saves the feed's logo, or looks up the site icon when it never did or did over 30 days ago. Never throws. */
async function refreshIcon(db: Sql, s: SourceRow, client: PoliteClient, now: Date, feedIcon?: string): Promise<void> {
  if (feedIcon) {
    await db`UPDATE sources SET icon_url = ${feedIcon}, icon_checked_at = ${now} WHERE id = ${s.id}`;
    return;
  }
  if (!s.input_url || (s.icon_checked_at && now.getTime() - s.icon_checked_at.getTime() < ICON_MAX_AGE_MS)) return;
  try {
    const icon = await findIcon(s.input_url, client);
    // A failed lookup keeps the icon it had; a broken icon shows the letter tile anyway.
    await db`UPDATE sources SET icon_url = coalesce(${icon}, icon_url), icon_checked_at = ${now} WHERE id = ${s.id}`;
  } catch (e) {
    console.warn(`source ${s.id} icon lookup failed: ${e instanceof Error ? e.message : e}`);
  }
}

/** Fetches one source and stores what it found, in one transaction. Returns the number of new items. */
export async function ingestSource(db: Sql, source: SourceRow, client: PoliteClient, adapters: Map<string, Adapter>, now: Date): Promise<number> {
  const adapter = adapters.get(source.adapter);
  if (!adapter) throw new Error(`no adapter named ${source.adapter}`);
  const result = await adapter.fetch(source.config, source.state ?? {}, client);
  const fresh = (await db.begin(async (t) => {
    let fresh = 0;
    for (const raw of result.items) fresh += (await storeRawItem(t, source.id, raw, now)).created ? 1 : 0;
    await t`UPDATE sources SET state = ${t.json(result.state as never)}, last_fetched_at = ${now}, last_success_at = ${now}, last_error = NULL
      WHERE id = ${source.id}`;
    return fresh;
  })) as number;
  await refreshIcon(db, source, client, now, result.icon);
  return fresh;
}

/** New items, or the error (also saved on the source). Never throws. */
async function ingestOrRecord(db: Sql, s: SourceRow, client: PoliteClient, adapters: Map<string, Adapter>, now: Date): Promise<number | string> {
  try {
    return await ingestSource(db, s, client, adapters, now);
  } catch (e) {
    const message = (e instanceof Error ? `${e.name}: ${e.message}` : String(e)).slice(0, ERROR_MAX);
    console.warn(`source ${s.id} (${s.title}) failed: ${message}`);
    await db`UPDATE sources SET last_error = ${message}, last_fetched_at = ${now} WHERE id = ${s.id}`;
    return message;
  }
}

/** Ingests every active source. One failing source never stops the run. */
/**
 * The `ingest` job's exit code: 1 only when every active source failed this run (likely the network or a shared bug),
 * 0 otherwise. Single-source failures stay in `sources.last_error` and the log; they should not alert.
 */
export function ingestExitCode(results: Map<number, number | string>): number {
  const values = [...results.values()];
  return values.length > 0 && values.every((r) => typeof r === "string") ? 1 : 0;
}

export async function ingestAll(db: Sql, client: PoliteClient, adapters: Map<string, Adapter>, now: Date): Promise<Map<number, number | string>> {
  const sources = await db<SourceRow[]>`SELECT id, title, adapter, config, state, input_url, icon_checked_at FROM sources WHERE status = 'active' ORDER BY id`;
  await decodeStoredTitles(db);
  const results = new Map<number, number | string>();
  for (const s of sources) results.set(s.id, await ingestOrRecord(db, s, client, adapters, now));
  return results;
}

// Below the DB pool (5): each source holds a connection while it stores. The client keeps one request at a time per host.
export const REINGEST_CONCURRENCY = 4;

/** Ingests the given sources now (the sources page's re-ingest), several at once. Unknown and unsubscribed ids are skipped. */
export async function ingestSources(db: Sql, client: PoliteClient, adapters: Map<string, Adapter>, now: Date, ids: number[]) {
  if (!ids.length) return [];
  const sources = await db<SourceRow[]>`SELECT id, title, adapter, config, state, input_url, icon_checked_at FROM sources
    WHERE status = 'active' AND id = ANY(${ids}::int[]) ORDER BY id`;
  const out: { id: number; title: string; result: number | string }[] = new Array(sources.length);
  let next = 0;
  const worker = async () => {
    while (next < sources.length) {
      const i = next++;
      out[i] = { id: sources[i].id, title: sources[i].title, result: await ingestOrRecord(db, sources[i], client, adapters, now) };
    }
  };
  await Promise.all(Array.from({ length: Math.min(REINGEST_CONCURRENCY, sources.length) }, worker));
  return out;
}
