import { afterEach, beforeEach, expect, test } from "vitest";
import { opensInReader } from "../reader";
import { testDb } from "../testdb";
import type { Adapter } from "./base";
import { episodeFeed, FakeWeb, rss } from "./fakeweb";
import { PoliteClient } from "./http";
import { ListingAdapter } from "./listing";
import { PodcastAdapter } from "./podcast";
import { RssAdapter } from "./rss";
import { SitemapAdapter } from "./sitemap";
import { defaultAdapters } from "./sources";
import { storeRawItem } from "./pipeline";
import { YoutubeAdapter } from "./youtube";
import type { Sql } from "../db";
import type { RawItem } from "./base";

type Stored = { kind: string; is_teaser: boolean; word_count: number; text: string | null; raw: RawItem };

/** discover → fetch (first run) → store, the way a real subscribe + ingest does. */
async function pipeline(db: Sql, adapter: Adapter, url: string, client: PoliteClient): Promise<Stored[]> {
  const cfg = await adapter.discover(url, client);
  expect(cfg, `${adapter.name} discovers ${url}`).not.toBeNull();
  const [{ id }] = await db`INSERT INTO sources (adapter, input_url, config_key, config, title, site_domain, created_at)
    VALUES (${cfg!.adapter}, ${url}, ${cfg!.configKey}, ${db.json(cfg!.config as never)}, ${cfg!.title}, ${cfg!.siteDomain}, now()) RETURNING id`;
  const { items } = await adapter.fetch(cfg!.config, {}, client);
  const out: Stored[] = [];
  for (const raw of items) {
    const { id: itemId } = await storeRawItem(db, id, raw, new Date());
    const [row] = await db<Omit<Stored, "raw">[]>`SELECT kind, is_teaser, word_count, text FROM items WHERE id = ${itemId}`;
    out.push({ ...row, raw });
  }
  return out;
}

// The reader guarantee: every adapter budgie runs either delivers articles (which open in budgie's reader) with their full
// text, or says plainly (kind not "article") that its items open their own players. A new adapter fails the first test until
// it has a case here.

type Case = { adapter: () => Adapter; url: string; client: () => PoliteClient; reader: boolean };

const SITE = "https://blog.example.com";
const prose = `<p>${"Engineers build reliable systems with care and patience over many years. ".repeat(30)}</p>`;
const page = (t: string) => `<html><head><title>${t}</title></head><body><nav><a href="/">Home</a></nav><article><h1>${t}</h1>${prose}${prose}</article></body></html>`;
const posts = [1, 2, 3].map((i) => `${SITE}/blog/post-${i}`);
const card = (href: string, i: number) => `<article><time>Oct ${10 + i}, 2026</time><h3><a href="${href}">Post ${i}</a></h3></article>`;
const urlset = (urls: string[]) =>
  `<?xml version="1.0"?><urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">${urls.map((u) => `<url><loc>${u}</loc></url>`).join("")}</urlset>`;
const pages = Object.fromEntries(posts.map((u, i) => [u, page(`Post ${i + 1}`)]));

/** Answers the three YouTube Data API calls with one video. */
function youtubeClient(): PoliteClient {
  const json = (v: unknown) => new Response(JSON.stringify(v));
  const video = { id: "v1", snippet: { title: "V", description: "About v1.", publishedAt: "2026-10-26T12:00:00Z", liveBroadcastContent: "none", thumbnails: {} },
    contentDetails: { duration: "PT15M" } };
  return new PoliteClient({
    sleep: async () => {},
    fetch: (async (input: string | URL | Request) => {
      const u = new URL(String(input));
      if (u.pathname === "/robots.txt") return new Response("", { status: 404 });
      const path = u.pathname.replace("/youtube/v3/", "");
      if (path === "channels") return json({ items: [{ id: "UC1", snippet: { title: "T" }, contentDetails: { relatedPlaylists: { uploads: "UU1" } } }] });
      if (path === "playlistItems") return json({ items: [{ snippet: { title: "V" }, contentDetails: { videoId: "v1" } }] });
      if (path === "videos") return json({ items: [video] });
      return new Response("{}", { status: 404 });
    }) as typeof fetch,
  });
}

const CASES: Record<string, Case> = {
  youtube: { adapter: () => new YoutubeAdapter("k"), url: "https://www.youtube.com/@talks", client: youtubeClient, reader: false },
  podcast: {
    adapter: () => new PodcastAdapter(),
    url: "https://podcasts.apple.com/us/podcast/the-daily/id1200361736",
    client: () => new FakeWeb({
      "https://itunes.apple.com/lookup?id=1200361736&entity=podcast": JSON.stringify({ results: [{ collectionName: "The Daily", feedUrl: "https://feeds.example.com/daily" }] }),
      "https://feeds.example.com/daily": episodeFeed,
    }).client(),
    reader: false,
  },
  rss: {
    adapter: () => new RssAdapter(),
    url: `${SITE}/feed.xml`,
    client: () => new FakeWeb({
      [`${SITE}/feed.xml`]: rss(posts.map((link, i) => ({ id: link, title: `Post ${i + 1}`, link, date: "Thu, 01 Oct 2026 10:00:00 GMT", body: `<![CDATA[${prose}]]>` }))),
    }).client(),
    reader: true,
  },
  sitemap: {
    adapter: () => new SitemapAdapter(),
    url: `${SITE}/blog`,
    client: () => new FakeWeb({ [`${SITE}/robots.txt`]: `Sitemap: ${SITE}/sitemap.xml\n`, [`${SITE}/sitemap.xml`]: urlset(posts), ...pages }).client(),
    reader: true,
  },
  listing: {
    adapter: () => new ListingAdapter(),
    url: `${SITE}/blog`,
    client: () => new FakeWeb({ [`${SITE}/blog`]: `<html><body><main>${posts.map((u, i) => card(u, i + 1)).join("")}</main></body></html>`, ...pages }).client(),
    reader: true,
  },
};

test("every adapter has a contract case", () => {
  expect(Object.keys(CASES).sort()).toEqual(defaultAdapters().map((a) => a.name).sort());
});

let t: Awaited<ReturnType<typeof testDb>>;
beforeEach(async () => {
  t = await testDb();
});
afterEach(() => t.drop());

test.each(Object.entries(CASES))("%s: discover, fetch and store meet the reader contract", async (name, c) => {
  const adapter = c.adapter();
  expect(adapter.name).toBe(name);
  const rows = await pipeline(t.db, adapter, c.url, c.client());
  expect(rows.length).toBeGreaterThan(0);
  if (c.reader) {
    expect(rows.every((r) => opensInReader(r.kind))).toBe(true);
    expect(rows.some((r) => !r.is_teaser && r.word_count >= 300 && r.text?.includes("Engineers build"))).toBe(true);
  } else {
    expect(rows.every((r) => r.kind !== "article" && !opensInReader(r.kind))).toBe(true);
  }
});
