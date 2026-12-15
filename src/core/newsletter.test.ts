import { afterAll, beforeAll, expect, test } from "vitest";
import { newsletterDays, pageParam, sourceArticles } from "./newsletter";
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
    (1, '2026-12-11', now(), 'ok'), (2, '2026-12-12', now(), 'failed'), (3, '2026-12-16', now(), 'ok')`;
  await t.db`INSERT INTO impressions (issue_id, item_id, slot, score) VALUES (1, 1, 1, 0), (1, 2, 2, 0)`;
});
afterAll(() => t.drop());

test("pageParam", () => {
  expect([pageParam(undefined), pageParam("3"), pageParam("0"), pageParam("x"), pageParam(["2", "5"])]).toEqual([1, 3, 1, 1, 2]);
});

test("newsletter: live issues and source events by ET day, newest first, paged", async () => {
  const { rows, pages, total } = await newsletterDays(t.db, now, "secret", 1);
  // 12-13 ET holds the removal (03:00Z on the 14th). The failed issue, the future issue and the future source are left out.
  expect(rows.map((r) => r.day)).toEqual(["2026-12-13", "2026-12-11", "2026-12-10"]);
  expect([pages, total]).toEqual([1, 3]);
  const [removed, issue, added] = rows;
  expect(removed.issue).toBeNull();
  expect(removed.events).toMatchObject([{ type: "removed", sourceId: 2, title: "B" }]);
  expect(issue.posts.map((p) => p.title)).toEqual(["Old", "New"]);
  expect(issue.events).toEqual([]);
  expect(added.events.map((e) => [e.type, e.sourceId])).toEqual([["added", 1], ["added", 2]]);

  const p2 = await newsletterDays(t.db, now, "secret", 2, 2);
  expect([p2.rows.map((r) => r.day), p2.pages]).toEqual([["2026-12-10"], 2]);
});

test("source page: any source, its articles newest first, with reader links", async () => {
  const found = await sourceArticles(t.db, 1, 1);
  expect(found?.source).toMatchObject({ title: "A", url: "https://a.dev/feed", status: "active", removedAt: null });
  expect(found?.articles.rows.map((a) => [a.title, a.readerHref])).toEqual([["New", "/read/2"], ["Old", null]]);
  expect((await sourceArticles(t.db, 2, 1))?.source.status).toBe("unsubscribed");
  expect(await sourceArticles(t.db, 99, 1)).toBeNull();
  expect((await sourceArticles(t.db, 1, 2, 1))?.articles).toMatchObject({ page: 2, pages: 2, total: 2 });
});

test("newsletter: a removal stays on its day after the source is added back", async () => {
  await t.db`INSERT INTO source_events (source_id, type, at) VALUES (2, 'added', '2026-12-15T15:00:00Z')`;
  const { rows } = await newsletterDays(t.db, now, "secret", 1);
  expect(rows.map((r) => [r.day, r.events.map((e) => e.type)])).toEqual([
    ["2026-12-15", ["added"]], ["2026-12-13", ["removed"]], ["2026-12-11", []], ["2026-12-10", ["added", "added"]]]);
});
