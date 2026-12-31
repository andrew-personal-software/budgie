import { afterEach, beforeEach, expect, test } from "vitest";
import { buildIssue, issuePicks } from "./issue";
import { testDb } from "./testdb";

const NOW = new Date("2026-10-27T10:30:00Z");

let t: Awaited<ReturnType<typeof testDb>>;
beforeEach(async () => {
  t = await testDb();
  await t.db`INSERT INTO sources (id, adapter, input_url, config_key, title, site_domain, created_at, status) VALUES
    (1, 'rss', 'a', 'a', 'A', 'a.dev', ${NOW}, 'active'), (2, 'rss', 'b', 'b', 'B', 'b.dev', ${NOW}, 'unsubscribed')`;
  const old = new Date(NOW.getTime() - 8 * 86400e3);
  await t.db`INSERT INTO items (id, canonical_url, url, title, site_domain, published_at, first_seen_at, word_count, kind, media) VALUES
    (1, '1', '1', 'fresh', 'a.dev', ${NOW}, ${NOW}, 900, 'article', NULL),
    (2, '2', '2', 'no date', 'a.dev', NULL, ${new Date(NOW.getTime() - 86400e3)}, 100, 'video', '{"duration_seconds": 300}'),
    (3, '3', '3', 'old', 'a.dev', ${old}, ${NOW}, 100, 'article', NULL),
    (4, '4', '4', 'unsubscribed', 'b.dev', ${NOW}, ${NOW}, 100, 'article', NULL)`;
  await t.db`INSERT INTO item_sources (item_id, source_id, seen_at, raw_url) VALUES (1, 1, ${NOW}, 'x'), (2, 1, ${NOW}, 'x'), (3, 1, ${NOW}, 'x'), (4, 2, ${NOW}, 'x')`;
  await t.db`INSERT INTO events (type, item_id, created_at) VALUES ('thumb_up', 3, ${NOW}), ('click', 1, ${NOW})`;
});
afterEach(() => t.drop());

test("picks: every fresh post from an active source that no issue showed, newest first", async () => {
  await t.db`INSERT INTO items (id, canonical_url, url, title, site_domain, published_at, first_seen_at) VALUES
    (5, '5', '5', 'newer', 'a.dev', ${new Date(NOW.getTime() - 3600e3)}, ${NOW})`;
  await t.db`INSERT INTO item_sources (item_id, source_id, seen_at, raw_url) VALUES (5, 1, ${NOW}, 'x')`;
  expect(await issuePicks(t.db, NOW)).toEqual([{ item_id: 1, source_id: 1 }, { item_id: 5, source_id: 1 }, { item_id: 2, source_id: 1 }]);
});

test("picks: no cap on the number of posts or posts per source", async () => {
  const items = Array.from({ length: 30 }, (_, i) => i + 10);
  for (const id of items) {
    await t.db`INSERT INTO items (id, canonical_url, url, title, site_domain, published_at, first_seen_at) VALUES
      (${id}, ${String(id)}, ${String(id)}, 'p', 'a.dev', ${NOW}, ${NOW})`;
    await t.db`INSERT INTO item_sources (item_id, source_id, seen_at, raw_url) VALUES (${id}, 1, ${NOW}, 'x')`;
  }
  expect((await issuePicks(t.db, NOW)).length).toBe(32);
});

test("build is idempotent, keeps the source for each post, and shows a post once", async () => {
  const day = "2026-10-27";
  const ok = await buildIssue(t.db, day, NOW);
  expect(ok.status).toBe("ok");
  const again = await buildIssue(t.db, day, NOW);
  expect(again.id).toBe(ok.id);
  const imps = await t.db`SELECT item_id, slot, score, features FROM impressions WHERE issue_id = ${ok.id} ORDER BY slot`;
  expect(imps.map((m) => [m.item_id, m.slot, m.score, m.features])).toEqual([[1, 1, null, { source_id: 1 }], [2, 2, null, { source_id: 1 }]]);
  const next = await buildIssue(t.db, "2026-10-28", new Date(NOW.getTime() + 86400e3));
  const [{ n }] = await t.db`SELECT count(*)::int AS n FROM impressions WHERE issue_id = ${next.id}`;
  expect(n).toBe(0);
});

test("build records a failure, then replaces it", async () => {
  const day = "2026-10-27";
  await t.db`INSERT INTO issues (issue_date, built_at, status, error) VALUES (${day}, ${NOW}, 'failed', 'boom')`;
  const ok = await buildIssue(t.db, day, NOW);
  expect(ok.status).toBe("ok");
  const [{ n }] = await t.db`SELECT count(*)::int AS n FROM issues`;
  expect(n).toBe(1);
});
