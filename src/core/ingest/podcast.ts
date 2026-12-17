// Podcast app links (Apple Podcasts, Overcast, Spotify). Each platform has a finder that turns its link into the show's
// RSS feed; the RSS adapter does the rest, and the source is stored as an "rss" source. To add a platform, add a finder.
import { type Adapter, type SourceConfig } from "./base";
import { parseDocument } from "./extract";
import { FetchError, fetchReason, type PoliteClient, raiseForStatus } from "./http";
import { RssAdapter } from "./rss";

const APPLE_API = "https://itunes.apple.com";
const SEARCH_LIMIT = 10;

type Json = Record<string, any>; // eslint-disable-line @typescript-eslint/no-explicit-any

export type FeedFinder = {
  name: string;
  matches(url: URL): boolean;
  /** The show's RSS feed URL, or null when the show has none in public (a platform exclusive). */
  findFeed(url: URL, client: PoliteClient): Promise<string | null>;
};

const hostIs = (url: URL, ...hosts: string[]) => hosts.includes(url.hostname.toLowerCase().replace(/^www\./, ""));
/** Lowercase letters and digits only, so "The Daily" and "the daily." compare equal. */
const norm = (s: string) => s.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, "");

// Apple's robots.txt forbids /search. That rule is for crawlers; this is Apple's documented Search API, called once
// when someone adds a show. So these calls skip robots.txt.
async function appleJson(client: PoliteClient, path: string, params: Record<string, string | number>): Promise<Json[]> {
  const qs = new URLSearchParams(Object.entries(params).map(([k, v]) => [k, String(v)]));
  const r = raiseForStatus(await client.get(`${APPLE_API}/${path}?${qs}`, undefined, { skipRobots: true }));
  return JSON.parse(r.text).results ?? [];
}

/** The feed of the Apple Podcasts show with this ID. */
export async function appleFeed(id: string, client: PoliteClient): Promise<string | null> {
  const [show] = await appleJson(client, "lookup", { id, entity: "podcast" });
  return show?.feedUrl ?? null;
}

/** Searches Apple's podcast directory for a show with exactly this title; the author picks between shows that share it. */
export async function searchFeed(title: string, author: string | null, client: PoliteClient): Promise<string | null> {
  const results = await appleJson(client, "search", { media: "podcast", entity: "podcast", limit: SEARCH_LIMIT, term: title });
  const same = results.filter((r) => r.feedUrl && norm(r.collectionName ?? "") === norm(title));
  const byAuthor = author ? same.find((r) => norm(r.artistName ?? "").includes(norm(author))) : undefined;
  return (byAuthor ?? same[0])?.feedUrl ?? null;
}

const appleId = (url: URL) => /\/id(\d+)/.exec(url.pathname)?.[1] ?? null;

export const apple: FeedFinder = {
  name: "apple",
  matches: (url) => hostIs(url, "podcasts.apple.com", "itunes.apple.com") && appleId(url) !== null,
  findFeed: (url, client) => appleFeed(appleId(url)!, client),
};

// Overcast show links carry the Apple ID (overcast.fm/itunes123/name). Its pages need a login, so the URL is all there is.
const overcastId = (url: URL) => /^\/itunes(\d+)/.exec(url.pathname)?.[1] ?? null;

export const overcast: FeedFinder = {
  name: "overcast",
  matches: (url) => hostIs(url, "overcast.fm") && overcastId(url) !== null,
  findFeed: (url, client) => appleFeed(overcastId(url)!, client),
};

// Spotify has no feeds. The show page names the show (og:title) and its author ("Podcast · Author · ..."),
// which find the same show in Apple's directory. Its oEmbed title is the latest episode, so it is no use here.
// A browser UA gets the bare web player with no tags, so this one fetch says what it is.
export const APP_UA = "Mozilla/5.0 (compatible; budgie; feed reader)";

export const spotify: FeedFinder = {
  name: "spotify",
  matches: (url) => hostIs(url, "open.spotify.com") && /^\/show\/\w+/.test(url.pathname),
  async findFeed(url, client) {
    const doc = parseDocument(raiseForStatus(await client.get(url.href, { "User-Agent": APP_UA })).text);
    const meta = (p: string) => doc.querySelector(`meta[property="${p}"]`)?.getAttribute("content")?.trim() ?? "";
    const title = meta("og:title");
    if (!title) return null;
    const [kind, author] = meta("og:description").split(" · ");
    return searchFeed(title, kind === "Podcast" && author ? author : null, client);
  },
};

export const FINDERS: FeedFinder[] = [apple, overcast, spotify];

export class PodcastAdapter implements Adapter {
  name = "podcast";
  private rss = new RssAdapter();
  constructor(private finders: FeedFinder[] = FINDERS) {}

  private finder(url: string): FeedFinder | undefined {
    let u: URL;
    try {
      u = new URL(url.trim());
    } catch {
      return undefined;
    }
    return this.finders.find((f) => f.matches(u));
  }

  /** A podcast app link is this adapter's alone: with no feed found, no other adapter should scrape the app's page. */
  owns(url: string): boolean {
    return this.finder(url) !== undefined;
  }

  async discover(url: string, client: PoliteClient): Promise<SourceConfig | null> {
    const finder = this.finder(url);
    if (!finder) return null;
    let feed: string | null;
    try {
      feed = await finder.findFeed(new URL(url.trim()), client);
    } catch (e) {
      if (!(e instanceof FetchError)) throw e;
      console.warn(`${finder.name}: no feed for ${url} (${fetchReason(e)})`);
      return null;
    }
    return feed ? this.rss.discover(feed, client) : null;
  }

  // Sources are stored as "rss", so ingest never calls this; it is here for the Adapter contract.
  fetch(...args: Parameters<RssAdapter["fetch"]>) {
    return this.rss.fetch(...args);
  }
}
