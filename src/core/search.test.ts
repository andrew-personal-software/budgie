import { afterAll, beforeAll, beforeEach, describe, expect, test } from "vitest";
import { parseQuery, search, searchSources } from "./search";
import { testDb } from "./testdb";

describe("parseQuery", () => {
  test("a qualifier leaves the text", () => {
    expect(parseQuery("kafka source:uber")).toEqual({ text: "kafka", filters: [{ key: "source", value: "uber", negate: false }], ignored: [] });
  });

  test("quoted values and negation", () => {
    expect(parseQuery('source:"Uber Engineering" -author:bob lag').filters).toEqual([
      { key: "source", value: "Uber Engineering", negate: false }, { key: "author", value: "bob", negate: true }]);
  });

  test("a space after the colon is plain text", () => {
    expect(parseQuery("source: uber")).toEqual({ text: "source: uber", filters: [], ignored: [] });
  });

  test("unknown keys are plain text", () => {
    expect(parseQuery("foo:bar http://x.com").text).toBe("foo:bar http://x.com");
  });

  test("keys are case-insensitive and kind is lowercased", () => {
    expect(parseQuery("Kind:Video").filters).toEqual([{ key: "kind", value: "video", negate: false }]);
  });

  test("web search syntax passes through", () => {
    expect(parseQuery('"exact phrase" -word a OR b')).toEqual({ text: '"exact phrase" -word a OR b', filters: [], ignored: [] });
  });

  test("bad values are ignored with a reason", () => {
    expect(parseQuery("kind:book after:yesterday before:2026-02-30 x")).toEqual({ text: "x", filters: [], ignored: [
      "Ignored kind:book (use article, video or podcast)", "Ignored after:yesterday (use YYYY-MM-DD from 1900 on)", "Ignored before:2026-02-30 (use YYYY-MM-DD from 1900 on)"] });
  });

  test("dates before 1900 are ignored", () => {
    expect(parseQuery("after:1800-01-01 before:0000-01-01 x")).toEqual({ text: "x", filters: [], ignored: [
      "Ignored after:1800-01-01 (use YYYY-MM-DD from 1900 on)", "Ignored before:0000-01-01 (use YYYY-MM-DD from 1900 on)"] });
  });

  test("dates and negated kinds", () => {
    expect(parseQuery("after:2026-01-01 -kind:podcast").filters).toEqual([
      { key: "after", value: "2026-01-01", negate: false }, { key: "kind", value: "podcast", negate: true }]);
  });

  test("junk does not throw", () => {
    for (const junk of ['"unclosed', "-", "OR", 'source:""', ":x", "   "]) expect(() => parseQuery(junk)).not.toThrow();
  });
});

describe("search", () => {
  let t: Awaited<ReturnType<typeof testDb>>;
  let nextId = 1;
  const now = new Date("2026-12-17T12:00:00Z");
  beforeAll(async () => { t = await testDb(); });
  afterAll(() => t.drop());
  beforeEach(async () => {
    await t.db`DELETE FROM item_sources; DELETE FROM items; DELETE FROM sources`.simple();
    await t.db`INSERT INTO sources (id, adapter, input_url, config_key, title, site_domain, created_at) VALUES
      (1, 'rss', 'https://eng.uber.com/feed', 'uber', 'Uber Engineering', 'eng.uber.com', now()),
      (2, 'rss', 'https://netflixtechblog.com/feed', 'netflix', 'Netflix Tech Blog', 'netflixtechblog.com', now())`;
  });

  type Post = { title: string; text?: string; author?: string; site?: string; kind?: string; published?: string | null; seen?: string; sources?: number[] };
  async function post(p: Post): Promise<number> {
    const id = nextId++;
    const seen = p.seen ?? "2026-12-01T12:00:00Z";
    const published = p.published === undefined ? seen : p.published;
    await t.db`INSERT INTO items (id, canonical_url, url, title, author, site_domain, kind, published_at, first_seen_at, text)
      VALUES (${id}, ${`c${id}`}, ${`https://a.dev/${id}`}, ${p.title}, ${p.author ?? null}, ${p.site ?? "a.dev"}, ${p.kind ?? "article"},
        ${published}, ${seen}, ${p.text ?? ""})`;
    for (const s of p.sources ?? []) await t.db`INSERT INTO item_sources (item_id, source_id, seen_at, raw_url) VALUES (${id}, ${s}, ${seen}, 'x')`;
    return id;
  }
  const run = (q: string, page = 1) => search(t.db, parseQuery(q), page, now);
  const ids = async (q: string, page = 1) => (await run(q, page))!.rows.map((h) => h.itemId);

  test("title match beats body-only match", async () => {
    const body = await post({ title: "Notes", text: "we use kafka daily" });
    const title = await post({ title: "Kafka internals", text: "x" });
    expect(await ids("kafka")).toEqual([title, body]);
  });

  test("source-name match beats body-only match", async () => {
    const body = await post({ title: "Other", text: "uber rides home", sources: [2] });
    const src = await post({ title: "Notes on queues", text: "consumers", sources: [1] });
    expect(await ids("uber")).toEqual([src, body]);
  });

  test("equal match: newer first", async () => {
    const newer = await post({ title: "Kafka", published: "2026-12-01T12:00:00Z" });
    const older = await post({ title: "Kafka", published: "2025-12-01T12:00:00Z" });
    expect(await ids("kafka")).toEqual([newer, older]);
  });

  test("old strong title beats new weak body", async () => {
    const weak = await post({ title: "Weekly notes", text: "a long post about many things, one of them kafka, and more", published: "2026-12-16T12:00:00Z" });
    const strong = await post({ title: "Kafka", published: "2022-01-01T12:00:00Z" });
    expect(await ids("kafka")).toEqual([strong, weak]);
  });

  test("words match across post and source name", async () => {
    const hit = await post({ title: "Kafka at scale", text: "partitions", sources: [1] });
    await post({ title: "Kafka", text: "no source here" });
    expect(await ids("uber kafka")).toEqual([hit]);
  });

  test("negation sees the whole post", async () => {
    await post({ title: "Kafka", sources: [2] });
    await post({ title: "Notes", text: "kafka again", sources: [2] });
    const keep = await post({ title: "Postgres", sources: [2] });
    expect(await ids("-kafka")).toEqual([keep]);
  });

  test("cloudflare matches blog.cloudflare.com", async () => {
    const hit = await post({ title: "Edge", site: "blog.cloudflare.com" });
    await post({ title: "Other" });
    expect(await ids("cloudflare")).toEqual([hit]);
  });

  test("qualifiers", async () => {
    const p1 = await post({ title: "One", text: "hello", sources: [1], author: "Ann Lee", site: "eng.uber.com", published: "2026-12-10T12:00:00Z" });
    const p2 = await post({ title: "Two", sources: [2], kind: "podcast", author: "Bob", site: "netflixtechblog.com", published: "2026-12-01T03:00:00Z" });
    const p3 = await post({ title: "Three", sources: [1], kind: "podcast", site: "blog.cloudflare.com", published: null, seen: "2026-12-05T15:00:00Z" });
    const p4 = await post({ title: "Four", kind: "video", published: "2026-11-01T12:00:00Z" });
    expect(await ids("source:uber")).toEqual([p1, p3]);
    expect(await ids("source:netflixtech")).toEqual([p2]);
    expect(await ids("source:uber source:netflix")).toEqual([p1, p3, p2]);
    expect(await ids("source:uber kind:podcast")).toEqual([p3]);
    expect(await ids("-source:uber")).toEqual([p2, p4]);
    expect(await ids("author:lee")).toEqual([p1]);
    expect(await ids("-author:lee kind:video")).toEqual([p4]);
    expect(await ids("site:cloudflare")).toEqual([p3]);
    expect(await ids("kind:video")).toEqual([p4]);
    expect(await ids("before:2026-12-01")).toEqual([p2, p4]);
    expect(await ids("after:2026-12-01")).toEqual([p1, p3]);
    expect(await ids("after:2026-12-06")).toEqual([p1]);
    const only = (await run("source:uber"))!;
    expect(only.rows.map((h) => h.score)).toEqual([0, 0]);
    expect(only.rows[0].snippet).toBe("hello");
  });

  test("LIKE wildcards are literal", async () => {
    await post({ title: "One", author: "Ann Lee" });
    expect(await ids("author:%")).toEqual([]);
    expect(await ids("author:_")).toEqual([]);
  });

  test("nothing to search", async () => {
    const p = await post({ title: "The one", sources: [1] });
    expect(await run("")).toBeNull();
    expect(await run("the")).toBeNull();
    expect(await ids("the source:uber")).toEqual([p]);
  });

  test("old dates do not throw", async () => {
    await post({ title: "One" });
    await expect(run("after:1800-01-01 one")).resolves.not.toBeNull();
  });

  test("junk text does not throw", async () => {
    await post({ title: "One" });
    for (const q of ['"unclosed', "-", "OR"]) await expect(run(q)).resolves.not.toThrow();
  });

  test("snippet marks the match", async () => {
    await post({ title: "Brokers", text: "consumer lag grows when brokers stall" });
    expect((await run("lag"))!.rows[0].snippet).toContain("\u0002lag\u0003");
  });

  test("pages", async () => {
    for (let i = 0; i < 25; i++) await post({ title: `Kafka ${i}` });
    const one = (await run("kafka"))!;
    expect([one.rows.length, one.total, one.pages, one.page]).toEqual([20, 25, 2, 1]);
    expect((await run("kafka", 2))!.rows.length).toBe(5);
    const past = (await run("kafka", 9))!;
    expect([past.rows, past.total, past.pages]).toEqual([[], 25, 2]);
  });

  describe("sources", () => {
    const srcIds = async (q: string) => (await searchSources(t.db, parseQuery(q))).map((s) => s.id);

    test("name and site words match", async () => {
      expect(await srcIds("uber")).toEqual([1]);
      expect(await srcIds("netflixtechblog")).toEqual([2]);
      expect(await srcIds("engineering")).toEqual([1]);
      expect(await srcIds("tech blog")).toEqual([2]);
      expect(await srcIds("kafka")).toEqual([]);
    });

    test("removed sources are left out", async () => {
      await t.db`UPDATE sources SET status = 'unsubscribed' WHERE id = 1`;
      expect(await srcIds("uber")).toEqual([]);
    });

    test("source and site qualifiers apply; post-only qualifiers match no source", async () => {
      expect(await srcIds("blog source:netflix")).toEqual([2]);
      expect(await srcIds("blog -source:netflix")).toEqual([]);
      expect(await srcIds("uber site:uber.com")).toEqual([1]);
      expect(await srcIds("uber author:ann")).toEqual([]);
      expect(await srcIds("uber kind:video")).toEqual([]);
    });

    test("nothing to search", async () => {
      expect(await srcIds("")).toEqual([]);
      expect(await srcIds("source:uber")).toEqual([]);
      expect(await srcIds("the")).toEqual([]);
    });

    test("hit fields", async () => {
      expect(await searchSources(t.db, parseQuery("uber"))).toEqual([
        { id: 1, title: "Uber Engineering", url: "https://eng.uber.com/feed", domain: "eng.uber.com", adapter: "rss", icon: null }]);
    });
  });
});
