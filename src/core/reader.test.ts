import { afterEach, beforeEach, expect, test } from "vitest";
import { isReadable, READER_MIN_WORDS, readableSql, readerHtml, readerPath, sanitizeArticle } from "./reader";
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
