import { XMLParser } from "fast-xml-parser";
import { type Adapter, capSeen, FIRST_RUN_LIMIT, type FetchResult, type RawItem, type SourceConfig } from "./base";
import { absoluteHttpUrl, fetchAndExtract, firstImage, htmlToText, looksLikeTeaser, parseDocument, wordCount } from "./extract";
import { decode, FetchError, fetchReason, type PoliteClient, raiseForStatus, type Resp } from "./http";
import { domainOf } from "./urls";

const FULL_TEXT_MIN_WORDS = 200;
const SEEN_CAP = 1000;
const COMMON_PATHS = ["/feed", "/feed/", "/rss", "/rss.xml", "/feed.xml", "/atom.xml", "/index.xml"];
const FEED_TYPES = ["application/rss+xml", "application/atom+xml"];
// What a feed writes where it left out part of a post (Cloudflare's feed drops every image): the page has the whole post.
export const DROPPED_BLOCK = /<!--\s*unsupported block/i;

/** `audio` is a podcast episode's audio file; `image` is the episode's own picture (both as written). */
export type Entry = {
  id: string | null; title: string; link: string | null; author: string | null; date: Date | null; html: string;
  audio: { url: string; seconds: number | null } | null; image: string | null;
};
/** `image` is the feed's own logo, as written (maybe relative). */
export type Feed = { title: string | null; link: string | null; image: string | null; entries: Entry[] };

// A logo that says it is smaller than this (WordPress's 32px site icon) is no better than a favicon.
const MIN_LOGO = 64;
// Logos a platform puts on every feed it hosts: they say nothing about the source.
const PLATFORM_LOGO = /^https:\/\/cdn-images-1\.medium\.com\/proxy\/1\*TGH72Nnw24QL3iV9IOm4VA\./;

// An enclosure with no type still counts as audio when its file name says so.
const AUDIO_FILE = /\.(mp3|m4a|aac|ogg|oga|opus|wav)(\?|$)/i;
const CLOCK = /^\d+(?::\d{1,2}){0,2}(?:\.\d+)?$/;

const parser = new XMLParser({
  ignoreAttributes: false,
  attributeNamePrefix: "@_",
  textNodeName: "#text",
  parseTagValue: false,
  trimValues: true,
  isArray: (name) => ["item", "entry", "link", "author", "dc:creator"].includes(name),
});

type Node = Record<string, unknown> | string | undefined;
const text = (v: unknown): string => {
  if (Array.isArray(v)) return text(v[0]);
  if (v && typeof v === "object") return text((v as Record<string, unknown>)["#text"] ?? (v as Record<string, unknown>).name ?? "");
  return v === undefined || v === null ? "" : String(v).trim();
};
const date = (v: unknown): Date | null => {
  const s = text(v);
  const d = s ? new Date(s) : null;
  return d && !Number.isNaN(d.getTime()) ? d : null;
};

function atomLink(v: unknown): string | null {
  const links = (Array.isArray(v) ? v : v ? [v] : []) as Node[];
  const pick = links.find((l) => typeof l === "object" && (!l["@_rel"] || l["@_rel"] === "alternate")) ?? links[0];
  if (typeof pick === "string") return pick.trim() || null;
  return (pick?.["@_href"] as string) ?? (text(pick) || null);
}

function rssLogo(channel: Record<string, unknown>): string | null {
  const img = (Array.isArray(channel.image) ? channel.image[0] : channel.image) as Record<string, unknown> | undefined;
  const width = Number(text(img?.width));
  if (img && !(width && width < MIN_LOGO)) return text(img.url) || null;
  return text((channel["itunes:image"] as Record<string, unknown> | undefined)?.["@_href"]) || null;
}

/** `itunes:duration` as feeds write it (`1:02:03`, `62:03`, `3723`) → seconds. */
export function parseClock(value: string): number | null {
  const s = value.trim();
  if (!CLOCK.test(s)) return null;
  const seconds = Math.round(s.split(":").reduce((acc, part) => acc * 60 + Number(part), 0));
  return seconds > 0 ? seconds : null;
}

function audio(e: Record<string, unknown>): Entry["audio"] {
  const list = (Array.isArray(e.enclosure) ? e.enclosure : e.enclosure ? [e.enclosure] : []) as Record<string, unknown>[];
  const enc = list.find((x) => {
    const url = text(x?.["@_url"]);
    const type = text(x?.["@_type"]).toLowerCase();
    return url && (type.startsWith("audio/") || (!type && AUDIO_FILE.test(url)));
  });
  return enc ? { url: text(enc["@_url"]), seconds: parseClock(text(e["itunes:duration"])) } : null;
}

/** RSS 2.0, RSS 1.0 (RDF) or Atom. Null when the bytes are not a feed. */
export function parseFeed(data: Uint8Array | string, contentType: string | null = null): Feed | null {
  let doc: Record<string, Record<string, unknown>>;
  try {
    doc = parser.parse(typeof data === "string" ? data : decode(data, contentType));
  } catch {
    return null;
  }
  if (doc.feed) {
    const f = doc.feed;
    return {
      title: text(f.title) || null,
      link: atomLink(f.link),
      image: text(f.logo) || text(f.icon) || null,
      entries: ((f.entry as Record<string, unknown>[]) ?? []).map((e) => ({
        id: text(e.id) || null,
        title: text(e.title),
        link: atomLink(e.link),
        author: text(e.author) || null,
        date: date(e.published) ?? date(e.updated),
        html: text(e.content) || text(e.summary),
        audio: null,
        image: null,
      })),
    };
  }
  const root = doc.rss ?? doc["rdf:RDF"];
  if (!root) return null;
  const channel = (root.channel ?? {}) as Record<string, unknown>;
  const items = ((channel.item ?? root.item) as Record<string, unknown>[]) ?? [];
  return {
    title: text(channel.title) || null,
    link: atomLink(channel.link),
    image: rssLogo(channel),
    entries: items.map((e) => ({
      id: text(e.guid) || atomLink(e.link),
      title: text(e.title),
      link: atomLink(e.link),
      author: text(e["dc:creator"]) || text(e.author) || null,
      date: date(e.pubDate) ?? date(e["dc:date"]),
      html: text(e["content:encoded"]) || text(e.description) || text(e["itunes:summary"]),
      audio: audio(e),
      image: text((e["itunes:image"] as Record<string, unknown> | undefined)?.["@_href"]) || null,
    })),
  };
}

/** Substack paid posts: the feed has a preview that ends with a "Read more" link to the post. */
function isPaidPreview(html: string, link: string): boolean {
  if (!html.trim()) return false;
  const links = parseDocument(html).querySelectorAll("a");
  const last = links[links.length - 1];
  return !!last && last.textContent?.trim() === "Read more" && last.getAttribute("href") === link;
}

export class RssAdapter implements Adapter {
  name = "rss";

  private async tryFeed(url: string, client: PoliteClient): Promise<[string, Feed | null, Resp] | null> {
    let r: Resp;
    try {
      r = await client.get(url);
    } catch (e) {
      if (e instanceof FetchError) return null;
      throw e;
    }
    return r.status === 200 ? [r.url, parseFeed(r.bytes, r.headers.get("content-type")), r] : null;
  }

  private config(feedUrl: string, feed: Feed): SourceConfig {
    const site = feed.link || feedUrl;
    return {
      adapter: this.name,
      configKey: `rss:${feedUrl}`,
      config: { feed_url: feedUrl },
      title: feed.title || domainOf(site),
      siteDomain: domainOf(site),
      previewTitles: feed.entries.slice(0, 3).map((e) => e.title),
    };
  }

  private knownPatterns(url: string): string[] {
    const host = domainOf(url);
    const segs = new URL(url).pathname.split("/").filter(Boolean);
    if (host === "substack.com" && segs[0]?.startsWith("@")) return [`https://${segs[0].slice(1)}.substack.com/feed`];
    if (host === "medium.com" && segs[0] && segs[0] !== "feed") return [`https://medium.com/feed/${segs[0]}`];
    return [];
  }

  private commonPaths(url: string): string[] {
    const u = new URL(url);
    const path = u.pathname.replace(/\/+$/, "");
    const out = path ? COMMON_PATHS.map((p) => u.origin + path + p) : [];
    return [...new Set([...out, ...COMMON_PATHS.map((p) => u.origin + p)])];
  }

  private alternateLinks(html: string, base: string): string[] {
    return [...parseDocument(html).querySelectorAll('link[rel="alternate"][href]')]
      .filter((l) => FEED_TYPES.includes((l.getAttribute("type") ?? "").toLowerCase()))
      .map((l) => new URL(l.getAttribute("href")!, base).href);
  }

  async discover(url: string, client: PoliteClient): Promise<SourceConfig | null> {
    const tried = new Set([url]);
    const candidates: string[] = [];
    const first = await this.tryFeed(url, client);
    if (first) {
      const [finalUrl, feed, r] = first;
      if (feed?.entries.length) return this.config(finalUrl, feed);
      if (!feed) candidates.push(...this.alternateLinks(r.text, finalUrl));
    }
    candidates.push(...this.knownPatterns(url), ...this.commonPaths(url));
    for (const c of candidates) {
      if (tried.has(c)) continue;
      tried.add(c);
      const got = await this.tryFeed(c, client);
      if (got?.[1]?.entries.length) return this.config(got[0], got[1]);
    }
    return null;
  }

  async fetch(config: Record<string, unknown>, state: Record<string, unknown>, client: PoliteClient): Promise<FetchResult> {
    const feedUrl = config.feed_url as string;
    const firstRun = !Object.keys(state).length;
    const headers: Record<string, string> = {};
    if (state.etag) headers["If-None-Match"] = state.etag as string;
    if (state.modified) headers["If-Modified-Since"] = state.modified as string;
    const r = await client.get(feedUrl, headers);
    if (r.status === 304) return { items: [], state: { ...state }, ...(state.icon ? { icon: state.icon as string } : {}) };
    raiseForStatus(r);
    const feed = parseFeed(r.bytes, r.headers.get("content-type"));
    if (!feed) throw new Error(`not a feed: ${feedUrl}`);

    const seen = [...((state.seen as string[]) ?? [])];
    const seenSet = new Set(seen);
    const fresh = feed.entries.filter((e) => (e.id ?? e.link) && !seenSet.has((e.id ?? e.link)!));
    let picked = fresh;
    if (firstRun) {
      picked = [...fresh].sort((a, b) => (b.date?.getTime() ?? -Infinity) - (a.date?.getTime() ?? -Infinity)).slice(0, FIRST_RUN_LIMIT);
    }
    const items: RawItem[] = [];
    for (const e of picked) {
      const link = e.link ?? e.audio?.url; // some podcast feeds have no episode page
      if (link) items.push(await this.rawItem(e, link, client));
    }
    seen.push(...fresh.map((e) => (e.id ?? e.link)!));
    const logo = absoluteHttpUrl(feed.image, r.url);
    const icon = logo && !PLATFORM_LOGO.test(logo) ? logo : null;
    return {
      items,
      state: { etag: r.headers.get("etag"), modified: r.headers.get("last-modified"), seen: capSeen(seen, SEEN_CAP), ...(icon ? { icon } : {}) },
      ...(icon ? { icon } : {}),
    };
  }

  private async rawItem(e: Entry, link: string, client: PoliteClient): Promise<RawItem> {
    const text = htmlToText(e.html);
    if (e.audio) return this.episode(e, link, text);
    const item: RawItem = {
      url: link,
      title: e.title.trim() || link,
      author: e.author,
      publishedAt: e.date,
      text,
      html: e.html || null,
      isTeaser: isPaidPreview(e.html, link) || looksLikeTeaser(e.html, text),
      image: firstImage(e.html, link),
    };
    if (wordCount(text) >= FULL_TEXT_MIN_WORDS) return DROPPED_BLOCK.test(e.html) ? this.withPageHtml(item, link, client) : item;
    // A summary is never the reader copy: it would read as the whole post. Only the page's article can be.
    let finalUrl: string;
    let ex;
    try {
      [finalUrl, ex] = await fetchAndExtract(link, client);
    } catch (err) {
      if (err instanceof FetchError) return { ...item, html: null, htmlReason: fetchReason(err) };
      throw err;
    }
    return {
      ...item,
      url: finalUrl,
      text: ex.text || text,
      html: ex.html,
      htmlReason: ex.htmlReason,
      author: item.author || ex.author,
      publishedAt: item.publishedAt ?? ex.publishedAt,
      canonicalLink: ex.canonicalLink,
      isTeaser: item.isTeaser || ex.isTeaser,
      image: ex.image ?? item.image,
    };
  }

  /** A podcast episode: the show notes are its text, and it opens on its own page, like a video. */
  private episode(e: Entry, link: string, text: string): RawItem {
    return {
      url: link,
      title: e.title.trim() || link,
      author: e.author,
      publishedAt: e.date,
      text,
      html: null,
      kind: "podcast",
      media: { audio_url: e.audio!.url, duration_seconds: e.audio!.seconds },
      image: absoluteHttpUrl(e.image, link),
    };
  }

  /** A full-text entry the feed left holes in: the page's article is the reader copy when there is one, else the feed's stays. */
  private async withPageHtml(item: RawItem, link: string, client: PoliteClient): Promise<RawItem> {
    try {
      const [finalUrl, ex] = await fetchAndExtract(link, client);
      return ex.html ? { ...item, url: finalUrl, html: ex.html, canonicalLink: ex.canonicalLink, image: ex.image ?? item.image } : item;
    } catch (err) {
      if (err instanceof FetchError) return item;
      throw err;
    }
  }
}
