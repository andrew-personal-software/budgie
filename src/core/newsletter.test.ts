import { afterAll, beforeAll, expect, test } from "vitest";
import { pageParam, pastDay, pastIssues, sourceArticles } from "./newsletter";
import { BACKFILL_SOURCE_EVENTS } from "./db";
import { testDb } from "./testdb";

let t: Awaited<ReturnType<typeof testDb>>;
const now = new Date("2026-12-15T18:00:00Z");
beforeAll(async () => {
  t = await testDb();
  await t.db`INSERT INTO sources (id, adapter, input_url, config_key, title, site_domain, status, created_at, unsubscribed_at) VALUES
    (1, 'rss', 'https://a.dev/feed', 'a', 'A', 'a.dev', 'active', '2026-12-10T15:00:00Z', NULL),
    (2, 'rss', 'https://b.dev/feed', 'b', 'B', 'b.dev', 'unsubscribed', '2026-12-10T16:00:00Z', '2026-12-14T03:00:00Z'),
    (3, 'rss', 'https://c.dev/feed', 'c', 'C', 'c.dev', 'active', '2026-12-16T15:00:00Z', NULL)`;
  await t.db.unsafe(BACKFILL_SOURCE_EVENTS);
  await t.db`INSERT INTO items (id, canonical_url, url, title, site_domain, first_seen_at, published_at, kind, content_html) VALUES
    (1, 'p1', 'https://a.dev/1', 'Old', 'a.dev', '2026-12-11T00:00:00Z', '2026-12-01T00:00:00Z', 'article', NULL),
    (2, 'p2', 'https://a.dev/2', 'New', 'a.dev', '2026-12-11T00:00:00Z', NULL, 'article', '<p>x</p>')`;
  await t.db`INSERT INTO item_sources (item_id, source_id, seen_at, raw_url) VALUES (1, 1, now(), 'r1'), (2, 1, now(), 'r2')`;
  await t.db`INSERT INTO issues (id, issue_date, built_at, status) VALUES
    (1, '2026-12-11', now(), 'ok'), (2, '2026-12-12', now(), 'failed'), (3, '2026-12-16', now(), 'ok'), (4, '2026-12-14', now(), 'ok')`;
  await t.db`INSERT INTO impressions (issue_id, item_id, slot, score) VALUES (1, 1, 1, 0), (1, 2, 2, 0)`;
});
afterAll(() => t.drop());

test("pageParam", () => {
  expect([pageParam(undefined), pageParam("3"), pageParam("0"), pageParam("x"), pageParam(["2", "5"])]).toEqual([1, 3, 1, 1, 2]);
});

test("past days: live ok issues with posts before the day, newest first, with post counts", async () => {
  // The failed issue, the issue with no posts (12-14) and the future issue are left out.
  expect((await pastIssues(t.db, now, "2026-12-15", 5)).map((i) => [i.issue_date, i.postCount])).toEqual([["2026-12-11", 2]]);
  expect(await pastIssues(t.db, now, "2026-12-11", 5)).toEqual([]);
});

test("past day: a live ok issue's posts and the past day before it", async () => {
  expect(await pastDay(t.db, now, "2026-12-14", "secret")).toEqual({ posts: [], next: expect.objectContaining({ issue_date: "2026-12-11", postCount: 2 }) });
  const day = await pastDay(t.db, now, "2026-12-11", "secret");
  expect([day?.posts.map((p) => p.title), day?.next]).toEqual([["Old", "New"], null]);
  for (const d of ["2026-12-12", "2026-12-16", "2026-12-13"]) expect(await pastDay(t.db, now, d, "secret")).toBeNull();
});

test("source page: any source, its articles newest first, with reader links", async () => {
  const found = await sourceArticles(t.db, 1, 1);
  expect(found?.source).toMatchObject({ title: "A", url: "https://a.dev/feed", status: "active", removedAt: null });
  expect(found?.articles.rows.map((a) => [a.title, a.readerHref])).toEqual([["New", "/read/2"], ["Old", null]]);
  expect((await sourceArticles(t.db, 2, 1))?.source.status).toBe("unsubscribed");
  expect(await sourceArticles(t.db, 99, 1)).toBeNull();
  expect((await sourceArticles(t.db, 1, 2, 1))?.articles).toMatchObject({ page: 2, pages: 2, total: 2 });
});
