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
  await t.db`INSERT INTO list_events (username, list, item_id, type, at) VALUES
    ('u', 'saved', 2, 'added', '2026-12-13T16:00:00Z'), ('other', 'queue', 2, 'added', '2026-12-11T16:00:00Z')`;
});
afterAll(() => t.drop());

test("activity: by ET day, newest first; each day's actions grouped by post and by source, last touched first", async () => {
  await t.db`INSERT INTO list_events (username, list, item_id, type, at) VALUES ('u', 'queue', 2, 'added', '2026-12-14T15:00:00Z')`;
  const days = await activityDays(t.db, { username: "u", owner: true }, now);
  // The future source and the other user's queue are left out.
  expect(days.map((d) => [d.day, d.count])).toEqual([["2026-12-14", 2], ["2026-12-13", 1], ["2026-12-12", 2], ["2026-12-10", 1]]);
  const [clicked, saved, both, added] = days;
  // Queued at 15:00, then read at 16:00: one card for the post, oldest action first.
  expect(clicked.groups).toMatchObject([{ type: "post", post: { itemId: 2, title: "Clicked" }, actions: ["queued", "read"] }]);
  expect(saved.groups).toMatchObject([{ type: "post", post: { itemId: 2, lists: [] }, actions: ["saved"] }]);
  // Read at 16:00 after the 15:00 removal, so the post comes first; the user's progress rides on its card.
  expect(both.groups.map((g) => [g.type, g.actions])).toEqual([["post", ["read"]], ["source", ["removed"]]]);
  expect(both.groups[0]).toMatchObject({ post: { title: "Started", position: 0.4 } });
  expect(added.groups).toMatchObject([{ type: "source", source: { id: 1, title: "A", domain: "a.dev" }, actions: ["added"] }]);
});
