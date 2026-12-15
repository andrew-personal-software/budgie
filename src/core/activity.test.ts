import { afterAll, beforeAll, expect, test } from "vitest";
import { activityDays } from "./activity";
import { BACKFILL_SOURCE_EVENTS } from "./db";
import { testDb } from "./testdb";

let t: Awaited<ReturnType<typeof testDb>>;
const now = new Date("2026-12-15T18:00:00Z");
beforeAll(async () => {
  t = await testDb();
  await t.db`INSERT INTO sources (id, adapter, input_url, config_key, title, site_domain, status, created_at, unsubscribed_at) VALUES
    (1, 'rss', 'https://a.dev/feed', 'a', 'A', 'a.dev', 'unsubscribed', '2026-12-10T15:00:00Z', '2026-12-12T15:00:00Z'),
    (2, 'rss', 'https://b.dev/feed', 'b', 'B', 'b.dev', 'active', '2026-12-16T15:00:00Z', NULL)`;
  await t.db.unsafe(BACKFILL_SOURCE_EVENTS);
  await t.db`INSERT INTO items (id, canonical_url, url, title, site_domain, first_seen_at) VALUES
    (1, 'p1', 'https://a.dev/1', 'Started', 'a.dev', now()), (2, 'p2', 'https://a.dev/2', 'Clicked', 'a.dev', now())`;
  await t.db`INSERT INTO events (type, item_id, created_at) VALUES
    ('click', 1, '2026-12-12T16:00:00Z'), ('click', 2, '2026-12-14T16:00:00Z')`;
  await t.db`INSERT INTO reading_progress (username, item_id, position, updated_at) VALUES ('u', 1, 0.4, now()), ('other', 2, 0.9, now())`;
});
afterAll(() => t.drop());

test("activity: reads with the user's progress, and source changes, by ET day, newest first", async () => {
  const days = await activityDays(t.db, "u", now);
  // The future source is left out.
  expect(days.map((d) => d.day)).toEqual(["2026-12-14", "2026-12-12", "2026-12-10"]);
  const [clicked, both, added] = days;
  expect(clicked.events).toEqual([]);
  expect(clicked.reads.map((r) => [r.title, r.position])).toEqual([["Clicked", undefined]]);
  expect(both.events).toMatchObject([{ type: "removed", sourceId: 1 }]);
  expect(both.reads.map((r) => [r.title, r.position])).toEqual([["Started", 0.4]]);
  expect(added.reads).toEqual([]);
  expect(added.events).toMatchObject([{ type: "added", sourceId: 1, title: "A" }]);
});
