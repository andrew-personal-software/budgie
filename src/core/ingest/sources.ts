import { readFileSync } from "node:fs";
import { parse } from "yaml";
import type { Sql } from "../db";
import { type Adapter, discoverSource, type Options, type SourceConfig } from "./base";
import type { PoliteClient } from "./http";
import { ListingAdapter } from "./listing";
import { PodcastAdapter } from "./podcast";
import { RssAdapter } from "./rss";
import { SitemapAdapter } from "./sitemap";
import { YoutubeAdapter } from "./youtube";

// YouTube goes first: a channel page links a feed that robots.txt forbids. Podcast apps come before RSS: their pages have no feed.
export const defaultAdapters = (): Adapter[] =>
  [
    new YoutubeAdapter(process.env.YOUTUBE_API_KEY ?? ""),
    new PodcastAdapter(),
    new RssAdapter(),
    new SitemapAdapter(),
    new ListingAdapter(),
  ];

/** `adapter` pins discovery to one adapter. `options` (like a listing `include` rule) are for that adapter, so they need the pin. */
export async function preview(url: string, client: PoliteClient, adapters: Adapter[], adapter?: string | null, options?: Options): Promise<SourceConfig | null> {
  if (options && Object.keys(options).length && !adapter) throw new Error(`options ${Object.keys(options).sort()} need a pinned adapter`);
  const u = url.trim();
  if (!/^https?:\/\//i.test(u)) return null;
  const list = adapter ? adapters.filter((a) => a.name === adapter) : adapters;
  return discoverSource(u, client, list, options);
}

export type Subscribed = { id: number; title: string; adapter: string; status: string };

/**
 * Discovers and subscribes; the first fetch is the next ingest. With `reactivate` false, an unsubscribed
 * source stays unsubscribed. `title` is the display name; without it a new source uses the feed's title
 * and an existing one keeps its name.
 */
export async function subscribe(db: Sql, url: string, client: PoliteClient, adapters: Adapter[], now: Date,
  o: { adapter?: string | null; options?: Options; reactivate?: boolean; title?: string | null } = {}): Promise<Subscribed | null> {
  const cfg = await preview(url, client, adapters, o.adapter, o.options);
  if (!cfg) return null;
  const [found] = await db<Subscribed[]>`SELECT id, title, adapter, status FROM sources WHERE config_key = ${cfg.configKey}`;
  if (found && o.reactivate === false && found.status === "unsubscribed") return found;
  if (found) {
    // Picks up an edited rule on re-seed.
    const back = found.status === "unsubscribed";
    const [s] = await db<Subscribed[]>`WITH s AS (UPDATE sources SET status = 'active', unsubscribed_at = NULL, config = ${db.json(cfg.config as never)},
        title = ${o.title || found.title} WHERE id = ${found.id} RETURNING id, title, adapter, status),
      e AS (INSERT INTO source_events (source_id, type, at) SELECT id, 'added', ${now} FROM s WHERE ${back})
      SELECT * FROM s`;
    return s;
  }
  const [s] = await db<Subscribed[]>`WITH s AS (INSERT INTO sources (adapter, input_url, config_key, config, title, site_domain, state, status, created_at)
      VALUES (${cfg.adapter}, ${url.trim()}, ${cfg.configKey}, ${db.json(cfg.config as never)}, ${o.title || cfg.title}, ${cfg.siteDomain}, '{}', 'active', ${now})
      RETURNING id, title, adapter, status),
    e AS (INSERT INTO source_events (source_id, type, at) SELECT id, 'added', ${now} FROM s)
    SELECT * FROM s`;
  return s;
}

type Entry = string | { url: string; adapter?: string; ticket?: string; title?: string; [k: string]: unknown };

/** Each entry is a URL or `{url, adapter, title, ticket, ...options}`. The `pending` list is not seeded. */
export async function seedFromYaml(db: Sql, path: string, client: PoliteClient, adapters: Adapter[], now: Date, reactivate = true) {
  const entries: Entry[] = parse(readFileSync(path, "utf8"))?.sources ?? [];
  const out: [string, Subscribed | null][] = [];
  for (const raw of entries) {
    const { url, adapter, ticket: _t, title, ...options } = typeof raw === "string" ? { url: raw } : raw;
    try {
      out.push([url, await subscribe(db, url, client, adapters, now, { adapter, options, reactivate, title })]);
    } catch (e) {
      console.error(`seed failed for ${url}:`, e);
      out.push([url, null]);
    }
  }
  return out;
}
