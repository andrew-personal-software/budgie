import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, expect, test } from "vitest";
import { unsubscribe } from "../posts";
import { testDb } from "../testdb";
import type { Adapter, FetchResult, RawItem } from "./base";
import { PoliteClient } from "./http";
import { decodeStoredTitles, ingestAll, ingestSources, REINGEST_CONCURRENCY, storeRawItem } from "./pipeline";
import { dedupKey } from "./urls";
import { preview, seedFromYaml, subscribe } from "./sources";

const NOW = new Date("2026-10-27T10:30:00Z");
const client = new PoliteClient({ fetch: (async () => new Response("", { status: 404 })) as typeof fetch });
// A 64px PNG header: enough for the icon lookup to measure it.
const iconPng = () => new Response(new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10, 0, 0, 0, 13, 73, 72, 68, 82, 0, 0, 0, 64, 0, 0, 0, 64]),
  { headers: { "content-type": "image/png" } });
const raw = (url: string, o: Partial<RawItem> = {}): RawItem => ({ url, title: "A Post", author: null, publishedAt: null, text: "word ".repeat(300), html: null, ...o });

/** discover() knows the URLs in `known`; fetch() returns items[config.url], or throws the error stored there. */
class FakeAdapter implements Adapter {
  name = "fake";
  calls: Record<string, unknown>[] = [];
  constructor(private known: string[] = [], private items: Record<string, RawItem[] | Error> = {}) {}
  async discover(url: string) {
    return this.known.includes(url)
      ? { adapter: "fake", configKey: `fake:${url}`, config: { url }, title: "Fake Blog", siteDomain: "fake.example.com", previewTitles: ["One"] }
      : null;
  }
  async fetch(config: Record<string, unknown>, state: Record<string, unknown>): Promise<FetchResult> {
    this.calls.push(state);
    const got = this.items[config.url as string] ?? [];
    if (got instanceof Error) throw got;
    return { items: got, state: { seen: got.map((i) => i.url) } };
  }
}

let t: Awaited<ReturnType<typeof testDb>>;
beforeEach(async () => {
  t = await testDb();
  await t.db`INSERT INTO sources (id, adapter, input_url, config_key, config, title, site_domain, created_at, status) VALUES
    (1, 'fake', 'a', 'a', '{"url": "https://a.dev"}', 'A', 'a.dev', ${NOW}, 'active'),
    (2, 'fake', 'b', 'b', '{"url": "https://b.dev"}', 'B', 'b.dev', ${NOW}, 'active'),
    (3, 'fake', 'c', 'c', '{"url": "https://c.dev"}', 'C', 'c.dev', ${NOW}, 'unsubscribed')`;
  await t.db`SELECT setval(pg_get_serial_sequence('sources', 'id'), 4, false)`;
});
afterEach(() => t.drop());

test("store: new items, duplicates across sources, cross-posts, root canonical links, future dates", async () => {
  const first = await storeRawItem(t.db, 1, raw("https://www.a.dev/p/?utm_source=x", { author: "Jane", publishedAt: new Date("2027-01-01T00:00:00Z") }), NOW);
  expect(first.created).toBe(true);
  const [item] = await t.db`SELECT * FROM items WHERE id = ${first.id}`;
  expect(item).toMatchObject({ canonical_url: "https://a.dev/p", site_domain: "a.dev", word_count: 300, dedup_key: "a post|jane", kind: "article" });
  expect(item.published_at).toEqual(NOW);
  expect(await storeRawItem(t.db, 2, raw("https://a.dev/p"), NOW)).toEqual({ id: first.id, created: false });
  expect(await storeRawItem(t.db, 2, raw("https://medium.com/x/a-post", { author: "Jane" }), NOW)).toEqual({ id: first.id, created: false });
  expect(await storeRawItem(t.db, 1, raw("https://a.dev/p"), NOW)).toEqual({ id: first.id, created: false });
  const [{ n }] = await t.db`SELECT count(*)::int AS n FROM item_sources WHERE item_id = ${first.id}`;
  expect(n).toBe(2);
  const other = await storeRawItem(t.db, 1, raw("https://a.dev/q", { canonicalLink: "https://a.dev/" }), NOW);
  expect(other.created).toBe(true);
  const video = await storeRawItem(t.db, 1, raw("https://youtube.com/watch?v=x", { kind: "video", media: { video_id: "x", duration_seconds: 60, thumbnail_url: null } }), NOW);
  const [v] = await t.db`SELECT kind, media FROM items WHERE id = ${video.id}`;
  expect(v).toEqual({ kind: "video", media: { video_id: "x", duration_seconds: 60, thumbnail_url: null } });
});

test("ingest all: saves state, isolates failures, skips unsubscribed", async () => {
  const fake = new FakeAdapter([], { "https://a.dev": [raw("https://a.dev/1")], "https://b.dev": new Error("x".repeat(600)) });
  const results = await ingestAll(t.db, client, new Map([["fake", fake]]), NOW);
  expect(results.get(1)).toBe(1);
  expect(String(results.get(2))).toMatch(/^Error: x+/);
  expect(results.has(3)).toBe(false);
  const rows = await t.db`SELECT id, state, last_error, last_fetched_at FROM sources ORDER BY id`;
  expect(rows[0]).toMatchObject({ state: { seen: ["https://a.dev/1"] }, last_error: null, last_fetched_at: NOW });
  expect(rows[1].last_error.length).toBe(500);
});

test("subscribe: idempotent, reactivates unless told not to, rejects non-http", async () => {
  const fake = new FakeAdapter(["https://n.dev"]);
  const s = await subscribe(t.db, "https://n.dev", client, [fake], NOW);
  expect(s).toMatchObject({ title: "Fake Blog", adapter: "fake", status: "active" });
  expect((await subscribe(t.db, "https://n.dev", client, [fake], NOW))?.id).toBe(s!.id);
  const later = new Date(NOW.getTime() + 60_000);
  expect(await unsubscribe(t.db, s!.id, NOW)).toBe(true);
  expect(await unsubscribe(t.db, s!.id, later)).toBe(true); // already removed: no second event
  expect((await subscribe(t.db, "https://n.dev", client, [fake], NOW, { reactivate: false }))?.status).toBe("unsubscribed");
  expect((await subscribe(t.db, "https://n.dev", client, [fake], later))?.status).toBe("active");
  expect((await subscribe(t.db, "https://n.dev", client, [fake], later))?.status).toBe("active"); // already active: no event
  // The removal stays after the source comes back.
  expect(await t.db`SELECT type, at FROM source_events WHERE source_id = ${s!.id} ORDER BY at, id`).toEqual([
    { type: "added", at: NOW }, { type: "removed", at: NOW }, { type: "added", at: later }]);
  expect(await subscribe(t.db, "https://nothing.dev", client, [fake], NOW)).toBeNull();
  expect(await subscribe(t.db, "ftp://n.dev", client, [fake], NOW)).toBeNull();
  await expect(preview("https://n.dev", client, [fake], null, { include: "x" })).rejects.toThrow(/pinned adapter/);
  expect(await preview("https://n.dev", client, [fake], "listing")).toBeNull();
});

test("seed from YAML: titles, pins, options, pending skipped, failures reported", async () => {
  const fake = new FakeAdapter(["https://n.dev", "https://m.dev"]);
  const file = join(mkdtempSync(join(tmpdir(), "budgie-")), "sources.yaml");
  writeFileSync(file, `sources:
  - https://n.dev
  - {url: https://m.dev, title: Em, adapter: fake, ticket: BUDGIE-1}
  - https://nothing.dev
pending:
  - url: https://pending.dev
`);
  const results = await seedFromYaml(t.db, file, client, [fake], NOW);
  expect(results.map(([u, s]) => [u, s?.title ?? null])).toEqual([["https://n.dev", "Fake Blog"], ["https://m.dev", "Em"], ["https://nothing.dev", null]]);
  writeFileSync(file, "sources:\n  - {url: https://m.dev, title: Emm}\n");
  expect((await seedFromYaml(t.db, file, client, [fake], NOW))[0][1]?.title).toBe("Emm");
});

test("store strips NUL characters", async () => {
  const { id } = await storeRawItem(t.db, 1, raw("https://a.dev/nul", { title: "T\u0000", text: "a\u0000 b", author: "J\u0000" }), NOW);
  const [item] = await t.db`SELECT title, text, author FROM items WHERE id = ${id}`;
  expect(item).toEqual({ title: "T", text: "a b", author: "J" });
});

test("store decodes HTML entities in titles and authors", async () => {
  const { id } = await storeRawItem(t.db, 1, raw("https://a.dev/ent", { title: "Against &#8220;Handover&#8217;&#8221; &amp; more", author: "Ana &amp; Bo" }), NOW);
  const [item] = await t.db`SELECT title, author, dedup_key FROM items WHERE id = ${id}`;
  expect(item).toEqual({ title: "Against \u201cHandover\u2019\u201d & more", author: "Ana & Bo", dedup_key: dedupKey("Against \u201cHandover\u2019\u201d & more", "Ana & Bo") });
});

test("decodeStoredTitles fixes rows saved before decoding, and leaves the rest", async () => {
  await t.db`INSERT INTO items (id, canonical_url, url, title, author, site_domain, first_seen_at, dedup_key) VALUES
    (901, 'e1', 'https://a.dev/e1', 'Slack&#8217;s EMR', 'Jo &amp; Al', 'a.dev', now(), 'slack8217s emr|jo amp al'),
    (902, 'e2', 'https://a.dev/e2', 'AT&T news', null, 'a.dev', now(), null)`;
  expect(await decodeStoredTitles(t.db)).toBe(1);
  const rows = await t.db`SELECT id, title, author, dedup_key FROM items WHERE id IN (901, 902) ORDER BY id`;
  expect(rows).toEqual([
    { id: 901, title: "Slack\u2019s EMR", author: "Jo & Al", dedup_key: dedupKey("Slack\u2019s EMR", "Jo & Al") },
    { id: 902, title: "AT&T news", author: null, dedup_key: null },
  ]);
  expect(await decodeStoredTitles(t.db)).toBe(0);
});

test("store: content_html is sanitized, write-once, fills NULLs", async () => {
  const long = (w: string) => `<p onclick="x()">${`${w} `.repeat(150)}</p><img src="/a.png">`;
  const row = async (id: number) => (await t.db`SELECT content_html, html_checked_at FROM items WHERE id = ${id}`)[0];

  const a = await storeRawItem(t.db, 1, raw("https://a.dev/html", { title: "H", html: long("alpha") }), NOW);
  const first = await row(a.id);
  expect(first.content_html).toContain("alpha");
  expect(first.content_html).not.toContain("onclick");
  expect(first.content_html).toContain('src="https://a.dev/a.png"');
  expect(first.html_checked_at).toEqual(NOW);
  await storeRawItem(t.db, 2, raw("https://a.dev/html", { title: "H", html: long("beta") }), new Date(NOW.getTime() + 1000));
  expect(await row(a.id)).toEqual(first);

  const b = await storeRawItem(t.db, 1, raw("https://a.dev/short", { title: "S", html: "<p>short</p>" }), NOW);
  expect(await row(b.id)).toEqual({ content_html: null, html_checked_at: NOW });
  const later = new Date(NOW.getTime() + 5000);
  await storeRawItem(t.db, 2, raw("https://a.dev/short", { title: "S", html: long("gamma") }), later);
  expect(await row(b.id)).toMatchObject({ html_checked_at: later });
  expect((await row(b.id)).content_html).toContain("gamma");

  const v = await storeRawItem(t.db, 1, raw("https://youtube.com/watch?v=y", { title: "V", kind: "video", html: long("delta") }), NOW);
  expect((await row(v.id)).content_html).toBeNull();
});

test("ingest sources: only the given active sources, failures recorded and returned", async () => {
  const fake = new FakeAdapter([], { "https://a.dev": [raw("https://a.dev/1")], "https://b.dev": new Error("boom"), "https://c.dev": [raw("https://c.dev/1")] });
  await t.db`UPDATE sources SET last_error = 'old failure' WHERE id = 1`;
  expect(await ingestSources(t.db, client, new Map([["fake", fake]]), NOW, [1, 2, 3, 99])).toEqual([
    { id: 1, title: "A", result: 1 },
    { id: 2, title: "B", result: "Error: boom" },
  ]);
  const rows = await t.db`SELECT id, last_error, last_fetched_at FROM sources ORDER BY id`;
  expect(rows.map((r) => ({ ...r }))).toEqual([
    { id: 1, last_error: null, last_fetched_at: NOW },
    { id: 2, last_error: "Error: boom", last_fetched_at: NOW },
    { id: 3, last_error: null, last_fetched_at: null },
  ]);
  expect(await ingestSources(t.db, client, new Map([["fake", fake]]), NOW, [])).toEqual([]);
});

test("ingest sources: several at once, at most REINGEST_CONCURRENCY, results in id order", async () => {
  await t.db`INSERT INTO sources (id, adapter, input_url, config_key, config, title, site_domain, created_at, status)
    SELECT g, 'slow', 's' || g, 's' || g, '{}', 'S' || g, 's.dev', ${NOW}, 'active' FROM generate_series(10, 17) g`;
  let inflight = 0;
  let peak = 0;
  const slow: Adapter = {
    name: "slow",
    discover: async () => null,
    fetch: async () => {
      peak = Math.max(peak, ++inflight);
      await new Promise((r) => setTimeout(r, 20));
      inflight--;
      return { items: [], state: {} };
    },
  };
  const ids = [17, 10, 11, 12, 13, 14, 15, 16];
  const results = await ingestSources(t.db, client, new Map([["slow", slow]]), NOW, ids);
  expect(results.map((r) => r.id)).toEqual([10, 11, 12, 13, 14, 15, 16, 17]);
  expect(peak).toBeGreaterThan(1);
  expect(peak).toBeLessThanOrEqual(REINGEST_CONCURRENCY);
});

test("store: html_reason says why there is no reader HTML, and clears when it is filled", async () => {
  const reason = async (id: number) => (await t.db`SELECT html_reason FROM items WHERE id = ${id}`)[0].html_reason;
  const a = await storeRawItem(t.db, 1, raw("https://a.dev/r1", { title: "R1", html: "<p>three words here</p>" }), NOW);
  expect(await reason(a.id)).toBe("too short: 3 words");
  const b = await storeRawItem(t.db, 1, raw("https://a.dev/r2", { title: "R2", html: null, htmlReason: "HTTP 404" }), NOW);
  expect(await reason(b.id)).toBe("HTTP 404");
  const c = await storeRawItem(t.db, 1, raw("https://a.dev/r3", { title: "R3", html: null }), NOW);
  expect(await reason(c.id)).toBe("no article found");
  await storeRawItem(t.db, 2, raw("https://a.dev/r2", { title: "R2", html: `<p>${"word ".repeat(150)}</p>` }), NOW);
  expect(await reason(b.id)).toBeNull();
  const v = await storeRawItem(t.db, 1, raw("https://youtube.com/watch?v=z", { title: "V", kind: "video", html: null }), NOW);
  expect(await reason(v.id)).toBeNull();
});

test("last_success_at moves only when a fetch works", async () => {
  const later = new Date(NOW.getTime() + 60_000);
  const fake = new FakeAdapter([], { "https://a.dev": [], "https://b.dev": new Error("down") });
  await ingestSources(t.db, client, new Map([["fake", fake]]), NOW, [1, 2]);
  await t.db`UPDATE sources SET config = '{"url": "https://b.dev"}' WHERE id = 1`; // now source 1 fails too
  await ingestSources(t.db, client, new Map([["fake", fake]]), later, [1]);
  const rows = await t.db`SELECT id, last_success_at, last_fetched_at FROM sources WHERE id IN (1, 2) ORDER BY id`;
  expect(rows.map((r) => ({ ...r }))).toEqual([
    { id: 1, last_success_at: NOW, last_fetched_at: later },
    { id: 2, last_success_at: null, last_fetched_at: NOW },
  ]);
});

test("store: the item image goes in media.image_url, next to other media", async () => {
  const a = await storeRawItem(t.db, 1, raw("https://a.dev/img", { image: "https://a.dev/a.png" }), NOW);
  const b = await storeRawItem(t.db, 1, raw("https://youtube.com/watch?v=y", { kind: "video", media: { video_id: "y" }, image: "https://a.dev/b.png" }), NOW);
  const c = await storeRawItem(t.db, 1, raw("https://a.dev/none"), NOW);
  const media = async (id: number) => (await t.db`SELECT media FROM items WHERE id = ${id}`)[0].media;
  expect(await media(a.id)).toEqual({ image_url: "https://a.dev/a.png" });
  expect(await media(b.id)).toEqual({ video_id: "y", image_url: "https://a.dev/b.png" });
  expect(await media(c.id)).toBeNull();
});

test("ingest saves the source icon, and looks again only after 30 days", async () => {
  const fake = new FakeAdapter(["https://a.dev"], { "https://a.dev": [] });
  const adapters = new Map([["fake", fake as Adapter]]);
  const homepages: string[] = [];
  const web = new PoliteClient({ sleep: async () => {}, fetch: (async (input: string | URL | Request) => {
    const u = String(input);
    if (u === "https://a.dev/") homepages.push(u);
    if (u === "https://a.dev/i.png") return iconPng();
    return u === "https://a.dev/" ? new Response('<link rel="icon" href="/i.png">') : new Response("", { status: 404 });
  }) as typeof fetch });
  await subscribe(t.db, "https://a.dev", web, [fake], NOW);
  await ingestAll(t.db, web, adapters, NOW);
  const [s] = await t.db`SELECT icon_url, icon_checked_at FROM sources WHERE id = 4`;
  expect(s).toEqual({ icon_url: "https://a.dev/i.png", icon_checked_at: NOW });
  await ingestAll(t.db, web, adapters, new Date(NOW.getTime() + 29 * 86400_000));
  expect(homepages).toHaveLength(1);
  await ingestAll(t.db, web, adapters, new Date(NOW.getTime() + 31 * 86400_000));
  expect(homepages).toHaveLength(2);
});

test("a failed icon recheck keeps the old icon", async () => {
  const fake = new FakeAdapter(["https://a.dev"], { "https://a.dev": [] });
  const adapters = new Map([["fake", fake as Adapter]]);
  let up = true;
  const web = new PoliteClient({ sleep: async () => {}, fetch: (async (input: string | URL | Request) =>
    String(input) === "https://a.dev/i.png" ? iconPng()
      : String(input) === "https://a.dev/" && up ? new Response('<link rel="icon" href="/i.png">') : new Response("", { status: 503 })) as typeof fetch });
  await subscribe(t.db, "https://a.dev", web, [fake], NOW);
  await ingestAll(t.db, web, adapters, NOW);
  up = false;
  const later = new Date(NOW.getTime() + 31 * 86400_000);
  await ingestAll(t.db, web, adapters, later);
  const [s] = await t.db`SELECT icon_url, icon_checked_at FROM sources WHERE id = 4`;
  expect(s).toEqual({ icon_url: "https://a.dev/i.png", icon_checked_at: later });
});

test("a feed's logo is saved as the icon without a homepage lookup", async () => {
  class LogoAdapter extends FakeAdapter {
    async fetch(config: Record<string, unknown>, state: Record<string, unknown>): Promise<FetchResult> {
      return { ...(await super.fetch(config, state)), icon: "https://a.dev/logo.png" };
    }
  }
  const fake = new LogoAdapter(["https://a.dev"], { "https://a.dev": [] });
  const requests: string[] = [];
  const web = new PoliteClient({ sleep: async () => {}, fetch: (async (input: string | URL | Request) => {
    requests.push(String(input));
    return new Response("", { status: 404 });
  }) as typeof fetch });
  await subscribe(t.db, "https://a.dev", web, [fake], NOW);
  await ingestAll(t.db, web, new Map([["fake", fake as Adapter]]), NOW);
  const [s] = await t.db`SELECT icon_url, icon_checked_at FROM sources WHERE id = 4`;
  expect(s).toEqual({ icon_url: "https://a.dev/logo.png", icon_checked_at: NOW });
  expect(requests).not.toContain("https://a.dev/");
});
