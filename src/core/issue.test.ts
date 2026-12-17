import { afterEach, beforeEach, expect, test } from "vitest";
import { buildIssue, composeIssue, getCandidates, seededRandom } from "./issue";
import type { Candidate } from "./rank";
import { testDb } from "./testdb";

const NOW = new Date("2026-10-27T10:30:00Z");
const cand = (i: number, source_id = i, clicks = 0): Candidate => ({
  item_id: i, source_id, author: null, word_count: 500, is_teaser: false, age_hours: 1,
  source_ups: 0, source_downs: 0, clicks, kind: "article", duration_seconds: null, tags: [],
});

test("a small pool takes all, no wildcards", () => {
  const picks = composeIssue([0, 1, 2, 3, 4].map((i) => cand(i)), [5, 4, 3, 2, 1], seededRandom(0));
  expect(picks.map((p) => [p.item_id, p.slot, p.is_wildcard])).toEqual([[0, 1, false], [1, 2, false], [2, 3, false], [3, 4, false], [4, 5, false]]);
});

test("ties go to clicks; 3 per source", () => {
  expect(composeIssue([cand(1), cand(2, 2, 3)], [1, 1], seededRandom(0)).map((p) => p.item_id)).toEqual([2, 1]);
  const cands = [...[0, 1, 2, 3, 4, 5].map((i) => cand(i, 1)), cand(10, 2), cand(11, 2)];
  const picks = composeIssue(cands, cands.map((_, i) => 10 - i), seededRandom(0));
  expect(picks.length).toBe(5);
  expect(picks.filter((p) => p.features.source_id === 1).length).toBe(3);
});

test("a large pool has 2 or 3 wildcards from below the cut", () => {
  const cands = Array.from({ length: 40 }, (_, i) => cand(i, Math.floor(i / 2)));
  for (const seed of [1, 2, 3, 4]) {
    const picks = composeIssue(cands, cands.map((_, i) => 40 - i), seededRandom(seed));
    const wild = picks.filter((p) => p.is_wildcard);
    expect(picks.length).toBe(20);
    expect([2, 3]).toContain(wild.length);
    const top = new Set(Array.from({ length: 20 - wild.length }, (_, i) => i));
    expect(wild.every((p) => !top.has(p.item_id))).toBe(true);
    expect(new Set(picks.filter((p) => !p.is_wildcard).map((p) => p.item_id))).toEqual(top);
    expect(picks.map((p) => p.slot).sort((a, b) => a - b)).toEqual(Array.from({ length: 20 }, (_, i) => i + 1));
  }
});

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

test("candidates: fresh, active and not shown; counts thumbs and clicks", async () => {
  const cands = await getCandidates(t.db, NOW);
  expect(cands.map((c) => c.item_id).sort()).toEqual([1, 2]);
  const byId = new Map(cands.map((c) => [c.item_id, c]));
  expect(byId.get(1)).toMatchObject({ source_ups: 1, source_downs: 0, clicks: 1, age_hours: 0 });
  expect(byId.get(2)).toMatchObject({ kind: "video", duration_seconds: 300, age_hours: 24, tags: [] });
});

test("candidates carry their LLM tags, sorted", async () => {
  await t.db`INSERT INTO item_tags (item_id, tag) VALUES (1, 'rust'), (1, 'databases')`;
  const byId = new Map((await getCandidates(t.db, NOW)).map((c) => [c.item_id, c]));
  expect(byId.get(1)?.tags).toEqual(["databases", "rust"]);
});

test("build is idempotent, records a failure, and retries it", async () => {
  const day = "2026-10-27";
  const failed = await buildIssue(t.db, day, NOW, seededRandom(0), () => { throw new Error("ranker exploded"); });
  expect(failed).toMatchObject({ status: "failed", error: "Error: ranker exploded" });
  const ok = await buildIssue(t.db, day, NOW, seededRandom(0));
  expect(ok.status).toBe("ok");
  const again = await buildIssue(t.db, day, NOW, seededRandom(0));
  expect(again.id).toBe(ok.id);
  const imps = await t.db`SELECT item_id, slot, features FROM impressions WHERE issue_id = ${ok.id} ORDER BY slot`;
  expect(imps.length).toBe(2);
  expect(Object.keys(imps[0].features).sort()).toEqual(
    ["age_hours", "author", "clicks", "duration_seconds", "is_teaser", "kind", "source_downs", "source_id", "source_ups", "tags", "word_count"]);
  const [{ n }] = await t.db`SELECT count(*)::int AS n FROM issues`;
  expect(n).toBe(1);
});
