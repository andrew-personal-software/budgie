import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, expect, test } from "vitest";
import { testDb } from "../testdb";
import type { Adapter, FetchResult, RawItem } from "./base";
import { PoliteClient } from "./http";
import { ingestAll, storeRawItem } from "./pipeline";
import { preview, seedFromYaml, subscribe } from "./sources";

const NOW = new Date("2026-10-27T10:30:00Z");
const client = new PoliteClient({ fetch: (async () => new Response("", { status: 404 })) as typeof fetch });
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
  await t.db`UPDATE sources SET status = 'unsubscribed' WHERE id = ${s!.id}`;
  expect((await subscribe(t.db, "https://n.dev", client, [fake], NOW, { reactivate: false }))?.status).toBe("unsubscribed");
  expect((await subscribe(t.db, "https://n.dev", client, [fake], NOW))?.status).toBe("active");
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
