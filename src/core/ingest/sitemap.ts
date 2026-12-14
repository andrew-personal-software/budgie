import { gunzipSync } from "node:zlib";
import { XMLParser } from "fast-xml-parser";
import { type Adapter, capSeen, FIRST_RUN_LIMIT, type FetchResult, type RawItem, type SourceConfig } from "./base";
import { type Extracted, fetchAndExtract, parseDatetime } from "./extract";
import { decode, FetchError, type PoliteClient, raiseForStatus } from "./http";
import { domainOf, slugTitle } from "./urls";

const MAX_DEPTH = 3;
const SEEN_CAP = 20000;
export const MAX_DISCOVER_FETCHES = 40;
export const MAX_FETCH_PER_RUN = 20;
const STALE_AFTER_MS = 7 * 86400e3;

const parser = new XMLParser({ removeNSPrefix: true, parseTagValue: false, trimValues: true, isArray: (n) => n === "url" || n === "sitemap" });

export type Page = [string, Date | null];

/** [child sitemap URLs, page URLs with lastmod]. Gzip is detected by magic bytes. Throws on bad XML. */
export function parseSitemap(data: Uint8Array): [string[], Page[]] {
  const bytes = data[0] === 0x1f && data[1] === 0x8b ? gunzipSync(data) : data;
  const doc = parser.parse(decode(bytes, null), true);
  const loc = (el: Record<string, unknown>) => (typeof el?.loc === "string" ? el.loc.trim() : "");
  if (doc.sitemapindex) return [(doc.sitemapindex.sitemap ?? []).map(loc).filter(Boolean), []];
  if (doc.urlset) {
    const pages = (doc.urlset.url ?? []).filter(loc).map((u: Record<string, unknown>): Page => [loc(u), parseDatetime(u.lastmod as string)]);
    return [[], pages];
  }
  throw new Error("not a sitemap");
}

async function robotsSitemaps(site: string, client: PoliteClient): Promise<string[]> {
  try {
    const r = await client.get(`${site}/robots.txt`);
    return r.status === 200 ? [...r.text.matchAll(/^\s*sitemap:\s*(\S+)/gim)].map((m) => m[1]) : [];
  } catch (e) {
    if (e instanceof FetchError) return [];
    throw e;
  }
}

/** How much a child sitemap's name looks like the prefix; later segments weigh more. */
function relevance(sitemapUrl: string, prefix: string): number {
  const tokens = new Set(new URL(sitemapUrl).pathname.toLowerCase().split(/[^a-z0-9]+/));
  return prefix.replace(/^\/+|\/+$/g, "").toLowerCase().split("/").reduce((sum, seg, i) => sum + (tokens.has(seg) ? i + 1 : 0), 0);
}

// Newest first; a missing lastmod sorts last.
const byLastmod = (pages: Map<string, Date | null>) => (a: string, b: string) =>
  (pages.get(b)?.getTime() ?? -Infinity) - (pages.get(a)?.getTime() ?? -Infinity);

export class SitemapAdapter implements Adapter {
  name = "sitemap";

  /**
   * Page URLs on `host` strictly under `prefix` (with lastmod), and the leaf sitemaps that held them.
   * `budget` caps sitemap requests; children that look related to `prefix` go first, and once
   * matches are found the unrelated children are skipped.
   */
  private async collect(sitemaps: string[], host: string, prefix: string, client: PoliteClient, strict: boolean, budget?: number) {
    const found = new Map<string, Date | null>();
    const leaves: string[] = [];
    const visited = new Set<string>();
    const stack: [string, number, boolean][] = [...sitemaps].reverse().map((s) => [s, 1, true]);
    while (stack.length) {
      const [url, depth, isRoot] = stack.pop()!;
      if (visited.has(url) || depth > MAX_DEPTH || (budget !== undefined && visited.size >= budget)) continue;
      visited.add(url);
      let children: string[];
      let pages: Page[];
      try {
        [children, pages] = parseSitemap(raiseForStatus(await client.get(url)).bytes);
      } catch (e) {
        if (strict && isRoot) throw e;
        continue;
      }
      let matched = false;
      for (const [loc, lastmod] of pages) {
        let path: string;
        try {
          path = new URL(loc).pathname;
        } catch {
          continue;
        }
        if (domainOf(loc) === host && path.startsWith(prefix) && path !== prefix) {
          if (!found.has(loc)) found.set(loc, lastmod);
          matched = true;
        }
      }
      if (matched) leaves.push(url);
      let ranked = [...children].sort((a, b) => relevance(b, prefix) - relevance(a, prefix));
      if (budget !== undefined && found.size) ranked = ranked.filter((c) => relevance(c, prefix) > 0);
      stack.push(...[...ranked].reverse().map((c): [string, number, boolean] => [c, depth + 1, false]));
    }
    return { found, leaves };
  }

  async discover(url: string, client: PoliteClient): Promise<SourceConfig | null> {
    let u: URL;
    try {
      u = new URL(url);
    } catch {
      return null;
    }
    const path = u.pathname.replace(/\/+$/, "");
    if (!path) return null;
    const site = u.origin;
    const prefix = path + "/";
    const sitemaps = (await robotsSitemaps(site, client));
    const host = domainOf(url);
    const { found, leaves } = await this.collect(sitemaps.length ? sitemaps : [`${site}/sitemap.xml`], host, prefix, client, false, MAX_DISCOVER_FETCHES);
    if (!found.size) return null;
    return {
      adapter: this.name,
      configKey: `sitemap:${site}${prefix}`,
      config: { site, sitemaps: leaves, prefix },
      title: `${host}${path}`,
      siteDomain: host,
      previewTitles: [...found.keys()].sort(byLastmod(found)).slice(0, 3).map(slugTitle),
    };
  }

  async fetch(config: Record<string, unknown>, state: Record<string, unknown>, client: PoliteClient): Promise<FetchResult> {
    const firstRun = !Object.keys(state).length;
    const { found: pages } = await this.collect(config.sitemaps as string[], domainOf(config.site as string), config.prefix as string, client, true);
    const seen = [...((state.seen as string[]) ?? [])];
    const seenSet = new Set(seen);
    const fresh = [...pages.keys()].filter((u) => !seenSet.has(u)).sort(byLastmod(pages));
    let toFetch: string[];
    if (firstRun) {
      toFetch = fresh.slice(0, FIRST_RUN_LIMIT);
      seen.push(...fresh.slice(FIRST_RUN_LIMIT));
    } else {
      // Old URLs that resurface (a child sitemap that failed before) are marked seen unfetched;
      // the rest drain at most MAX_FETCH_PER_RUN per run.
      const cutoff = Date.now() - STALE_AFTER_MS;
      const stale = new Set(fresh.filter((u) => pages.get(u) && pages.get(u)!.getTime() < cutoff));
      seen.push(...stale);
      toFetch = fresh.filter((u) => !stale.has(u)).slice(0, MAX_FETCH_PER_RUN);
    }
    const items: RawItem[] = [];
    for (const url of toFetch) {
      let finalUrl: string;
      let ex: Extracted;
      try {
        [finalUrl, ex] = await fetchAndExtract(url, client);
      } catch (e) {
        if (e instanceof FetchError) continue; // retried next run
        throw e;
      }
      items.push({
        url: finalUrl,
        title: ex.title?.trim() || slugTitle(url),
        author: ex.author,
        publishedAt: ex.publishedAt ?? pages.get(url) ?? null,
        text: ex.text,
        html: ex.html,
        htmlReason: ex.htmlReason,
        canonicalLink: ex.canonicalLink,
        isTeaser: ex.isTeaser,
        image: ex.image,
      });
      seen.push(url);
    }
    return { items, state: { seen: capSeen(seen, SEEN_CAP) } };
  }
}
