import { afterEach, beforeEach, expect, test } from "vitest";
import { legacyReaderPath, opensInReader, readerItem, readerPath } from "./reader";
import { testDb } from "./testdb";

test("readerPath and legacyReaderPath", () => {
  expect(readerPath(7, "Stratechery by Ben Thompson")).toBe("/read/stratechery-by-ben-thompson/7");
  expect(readerPath(7, "www.theverge.com")).toBe("/read/theverge/7");
  expect(readerPath(7, "Café Ünïcode — Notes!")).toBe("/read/cafe-unicode-notes/7");
  expect(readerPath(7, "One Very Long Newsletter Title That Keeps Going")).toBe("/read/one-very-long-newsletter-title/7");
  expect(readerPath(7, null)).toBe("/read/post/7");
  expect(legacyReaderPath(7)).toBe("/read/7");
});

test("opensInReader: articles only", () => {
  expect(opensInReader("article")).toBe(true);
  expect(opensInReader("video")).toBe(false);
  expect(opensInReader("podcast")).toBe(false);
});

let t: Awaited<ReturnType<typeof testDb>>;
beforeEach(async () => {
  t = await testDb();
});
afterEach(() => t.drop());

test("readerItem: thumb, source from the latest impression, null for unknown", async () => {
  await t.db`INSERT INTO sources (id, adapter, input_url, config_key, title, site_domain, created_at) VALUES
    (1, 'rss', 'x', 'x', 'Blog', 'a.dev', now()), (2, 'rss', 'y', 'y', 'Digest', 'b.dev', now())`;
  await t.db`INSERT INTO items (id, canonical_url, url, title, site_domain, first_seen_at) VALUES
    (1, 'a', 'https://a.dev/1', 'One', 'a.dev', now()),
    (2, 'b', 'https://a.dev/2', 'Two', 'a.dev', now()),
    (3, 'c', 'https://c.dev/3', 'Three', 'c.dev', now())`;
  await t.db`INSERT INTO item_sources (item_id, source_id, seen_at, raw_url) VALUES (1, 1, now(), 'x'), (2, 1, now(), 'y')`;
  await t.db`INSERT INTO issues (id, issue_date, built_at, status) VALUES (1, '2026-12-01', now(), 'ok'), (2, '2026-12-02', now(), 'ok')`;
  const [, { id: latest }] = await t.db`INSERT INTO impressions (issue_id, item_id, slot, score, features) VALUES
    (1, 1, 1, 0, ${t.db.json({ source_id: 1 })}), (2, 1, 1, 0, ${t.db.json({ source_id: 2 })}) RETURNING id`;
  await t.db`INSERT INTO events (type, impression_id, item_id, issue_id, created_at) VALUES ('thumb_up', ${latest}, 1, 2, now())`;

  expect(await readerItem(t.db, 1)).toEqual({ id: 1, url: "https://a.dev/1", title: "One", source: "Digest", thumb: "up" });
  expect(await readerItem(t.db, 2)).toEqual({ id: 2, url: "https://a.dev/2", title: "Two", source: "Blog", thumb: null });
  expect((await readerItem(t.db, 3))?.source).toBe("c.dev");
  await t.db`INSERT INTO events (type, item_id, created_at) VALUES ('thumb_down', 2, now())`;
  expect((await readerItem(t.db, 2))?.thumb).toBe("down");
  expect(await readerItem(t.db, 99)).toBeNull();
});
