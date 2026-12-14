import { afterEach, beforeEach, expect, test } from "vitest";
import { isReadable, READER_MIN_WORDS, readableSql, readerCoverage, readerHtml, readerItem, readerResult, readerPath, sanitizeArticle } from "./reader";
import { testDb } from "./testdb";

const BASE = "https://blog.example.com/posts/a";

test("keeps structure, demotes h1, strips everything unsafe", () => {
  const out = sanitizeArticle(`<h1>T</h1><p class="x" style="color:red" onclick="x()">Hi <a href="javascript:alert(1)">bad</a> <a href="/b">ok</a></p>
    <script>x()</script><iframe src="https://e.com"></iframe><img src="a.png" onerror="x()"><pre><code>let a = 1;</code></pre>`, BASE);
  expect(out).toContain("<h2>T</h2>");
  expect(out).not.toMatch(/script|iframe|onclick|onerror|style=|class=|javascript:/);
  expect(out).toContain('href="https://blog.example.com/b"');
  expect(out).toContain('rel="noopener noreferrer"');
  expect(out).toContain('target="_blank"');
  expect(out).toContain('src="https://blog.example.com/posts/a.png"');
  expect(out).toContain('loading="lazy"');
  expect(out).toContain('referrerpolicy="no-referrer"');
  expect(out).toContain("<pre><code>let a = 1;</code></pre>");
});

test("lazy-load images use data-src and data-srcset", () => {
  const out = sanitizeArticle(`<img src="data:image/gif;base64,R0lGOD" data-src="/real.jpg" data-srcset="/r1.jpg 1x, /r2.jpg 2x">`, BASE);
  expect(out).toContain('src="https://blog.example.com/real.jpg"');
  expect(out).toContain("https://blog.example.com/r2.jpg 2x");
  expect(out).not.toContain("data:image");
});

test("readerHtml: null below the minimum, idempotent above it", () => {
  expect(readerHtml(null, BASE)).toBeNull();
  expect(readerHtml("<p>too short</p>", BASE)).toBeNull();
  const long = `<p>${"word ".repeat(READER_MIN_WORDS)}</p><img src="/i.png"><a href="/x">x</a>`;
  const once = readerHtml(long, BASE)!;
  expect(sanitizeArticle(once, BASE)).toBe(once);
});

test("isReadable and readerPath", () => {
  expect(isReadable({ kind: "article", is_teaser: false, content_html: "<p>x</p>" })).toBe(true);
  expect(isReadable({ kind: "video", is_teaser: false, content_html: "<p>x</p>" })).toBe(false);
  expect(isReadable({ kind: "article", is_teaser: true, content_html: "<p>x</p>" })).toBe(false);
  expect(isReadable({ kind: "article", is_teaser: false, content_html: null })).toBe(false);
  expect(readerPath(7)).toBe("/read/7");
});

let t: Awaited<ReturnType<typeof testDb>>;
beforeEach(async () => {
  t = await testDb();
});
afterEach(() => t.drop());

test("migration 2 adds nullable content_html and html_checked_at; readableSql matches isReadable", async () => {
  const cols = await t.db`SELECT column_name, data_type, is_nullable FROM information_schema.columns
    WHERE table_schema = ${t.schema} AND table_name = 'items' AND column_name IN ('content_html', 'html_checked_at') ORDER BY column_name`;
  expect(cols.map((c) => ({ ...c }))).toEqual([
    { column_name: "content_html", data_type: "text", is_nullable: "YES" },
    { column_name: "html_checked_at", data_type: "timestamp with time zone", is_nullable: "YES" },
  ]);
  await t.db`INSERT INTO items (id, canonical_url, url, title, site_domain, first_seen_at, kind, content_html) VALUES
    (1, 'a', 'a', 'A', 'a', now(), 'article', '<p>x</p>'), (2, 'b', 'b', 'B', 'b', now(), 'video', '<p>x</p>'), (3, 'c', 'c', 'C', 'c', now(), 'article', NULL)`;
  const rows = await t.db`SELECT i.id, i.kind, i.is_teaser, i.content_html, ${readableSql(t.db)} AS r FROM items i ORDER BY i.id`;
  expect(rows.map((r) => r.r)).toEqual(rows.map((r) => isReadable(r as never)));
  expect(rows.map((r) => r.r)).toEqual([true, false, false]);
});

test("readerItem: latest impression and thumb, none for an item never in an issue, null for unknown", async () => {
  await t.db`INSERT INTO sources (id, adapter, input_url, config_key, title, site_domain, created_at) VALUES (1, 'rss', 'x', 'x', 'Blog', 'a.dev', now())`;
  await t.db`INSERT INTO items (id, canonical_url, url, title, author, site_domain, first_seen_at, published_at, word_count, content_html) VALUES
    (1, 'a', 'https://a.dev/1', 'One', 'Ada', 'a.dev', now(), '2026-12-01T00:00:00Z', 500, '<p>x</p>'),
    (2, 'b', 'https://a.dev/2', 'Two', NULL, 'a.dev', now(), NULL, 50, NULL)`;
  await t.db`INSERT INTO item_sources (item_id, source_id, seen_at, raw_url) VALUES (1, 1, now(), 'x'), (2, 1, now(), 'y')`;
  await t.db`INSERT INTO issues (id, issue_date, built_at, status) VALUES (1, '2026-12-01', now(), 'ok'), (2, '2026-12-02', now(), 'ok')`;
  const [, { id: latest }] = await t.db`INSERT INTO impressions (issue_id, item_id, slot, score) VALUES (1, 1, 1, 0), (2, 1, 1, 0) RETURNING id`;
  await t.db`INSERT INTO events (type, impression_id, item_id, issue_id, created_at) VALUES ('thumb_up', ${latest}, 1, 2, now())`;

  expect(await readerItem(t.db, 1)).toEqual({
    id: 1, url: "https://a.dev/1", title: "One", author: "Ada", source: "Blog", publishedAt: new Date("2026-12-01T00:00:00Z"),
    length: "3 min", readable: true, contentHtml: "<p>x</p>", impressionId: latest, thumb: "up",
  });
  expect(await readerItem(t.db, 2)).toMatchObject({ readable: false, contentHtml: null, impressionId: null, thumb: null, source: "Blog" });
  expect(await readerItem(t.db, 99)).toBeNull();
});

test("readerCoverage: newest 20 checked articles per source; unchecked, videos and teasers don't count", async () => {
  await t.db`INSERT INTO sources (id, adapter, input_url, config_key, title, site_domain, created_at) VALUES
    (1, 'rss', 'x', 'x', 'A', 'a.dev', now()), (2, 'rss', 'y', 'y', 'B', 'b.dev', now())`;
  const base = new Date("2026-12-01T00:00:00Z").getTime();
  const at = (i: number) => new Date(base + i * 60_000);
  // 25 checked articles, oldest first. Of the newest 20 (i = 5..24), the ones with i % 10 >= 8 are unreadable: 4 of them.
  for (let i = 0; i < 25; i++) {
    await t.db`INSERT INTO items (id, canonical_url, url, title, site_domain, first_seen_at, content_html, html_checked_at)
      VALUES (${100 + i}, ${"a" + i}, 'u', 'T', 'a.dev', ${at(i)}, ${i % 10 >= 8 ? null : "<p>x</p>"}, ${at(i)})`;
    if (i === 19) await t.db`UPDATE items SET html_reason = 'HTTP 404' WHERE id = 119`;
  }
  await t.db`INSERT INTO items (id, canonical_url, url, title, site_domain, first_seen_at, kind, is_teaser, content_html, html_checked_at) VALUES
    (200, 'unchecked', 'u', 'T', 'a.dev', ${at(30)}, 'article', false, NULL, NULL),
    (201, 'video', 'u', 'T', 'a.dev', ${at(31)}, 'video', false, NULL, ${at(31)}),
    (202, 'teaser', 'u', 'T', 'a.dev', ${at(32)}, 'article', true, NULL, ${at(32)}),
    (300, 'b-unchecked', 'u', 'T', 'b.dev', ${at(1)}, 'article', false, NULL, NULL)`;
  await t.db`INSERT INTO item_sources (item_id, source_id, seen_at, raw_url) SELECT id, CASE WHEN id = 300 THEN 2 ELSE 1 END, now(), 'r' FROM items`;
  const failing = [19, 18, 9, 8].map((i) => ({ id: 100 + i, title: "T", url: "u", checkedAt: at(i), reason: i === 19 ? "HTTP 404" : null })); // newest first
  expect(await readerCoverage(t.db)).toEqual(new Map([[1, { readable: 16, checked: 20, failing }]]));
});

test("srcset URLs with commas (Substack, Cloudinary) stay whole", () => {
  const a = "https://substackcdn.com/image/fetch/w_424,c_limit,f_webp,q_auto:good/https%3A%2F%2Fx.png";
  const b = "https://substackcdn.com/image/fetch/w_848,c_limit,f_webp,q_auto:good/https%3A%2F%2Fx.png";
  const out = sanitizeArticle(`<img src="${a}" srcset="${a} 424w, ${b} 848w,/rel.png 1200w">`, BASE);
  expect(out).toContain(`srcset="${a} 424w, ${b} 848w, https://blog.example.com/rel.png 1200w"`);
});

test("readerResult: the HTML, or why there is none", () => {
  const long = `<p>${"word ".repeat(READER_MIN_WORDS)}</p>`;
  expect(readerResult(long, BASE)).toEqual({ html: readerHtml(long, BASE), reason: null });
  expect(readerResult("<p>too short here</p>", BASE)).toEqual({ html: null, reason: "too short: 3 words" });
  expect(readerResult(null, BASE)).toEqual({ html: null, reason: "no article found" });
  expect(readerResult(null, BASE, "HTTP 404")).toEqual({ html: null, reason: "HTTP 404" });
});
