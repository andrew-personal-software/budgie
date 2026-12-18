import { afterAll, beforeAll, expect, test } from "vitest";
import { doneItems, postCards } from "./cards";
import { markRead } from "./lists";
import { testDb } from "./testdb";

let t: Awaited<ReturnType<typeof testDb>>;
beforeAll(async () => {
  t = await testDb();
  await t.db`INSERT INTO items (id, canonical_url, url, title, site_domain, first_seen_at, kind, is_teaser) VALUES
    (1, 'a', 'https://a.dev/1', 'Opened in the reader', 'a.dev', now(), 'article', false),
    (2, 'b', 'https://a.dev/2', 'Halfway', 'a.dev', now(), 'article', false),
    (3, 'c', 'https://a.dev/3', 'Clicked article', 'a.dev', now(), 'article', false),
    (4, 'd', 'https://a.dev/4', 'Clicked video', 'a.dev', now(), 'video', false),
    (5, 'e', 'https://a.dev/5', 'Untouched teaser', 'a.dev', now(), 'article', true),
    (6, 'f', 'https://a.dev/6', 'Untouched podcast', 'a.dev', now(), 'podcast', false)`;
  await markRead(t.db, "u", 1, new Date());
  await t.db`INSERT INTO reading_progress (username, item_id, position, updated_at) VALUES ('u', 2, 0.5, now())`;
  await t.db`INSERT INTO events (type, item_id, created_at) VALUES ('click', 3, now()), ('click', 4, now())`;
});
afterAll(() => t.drop());

test("done: opened in the reader, or opened at all (owner clicks only)", async () => {
  const all = [1, 2, 3, 4, 5, 6];
  expect([...(await doneItems(t.db, { username: "u", owner: true }, all))].sort()).toEqual([1, 3, 4]);
  // Clicks are the owner's; another user is done only with what they opened in the reader.
  expect([...(await doneItems(t.db, { username: "u", owner: false }, all))]).toEqual([1]);
  expect(await doneItems(t.db, { username: "u", owner: true }, [])).toEqual(new Set());
  const cards = await postCards(t.db, { username: "u", owner: true }, all);
  expect([...cards.values()].map((c) => [c.itemId, c.done, c.originalHref])).toEqual(expect.arrayContaining([[1, true, "/o/1"], [2, false, "/o/2"]]));
});

test("Read on budgie: every article, teasers too; null for videos and podcasts", async () => {
  const cards = await postCards(t.db, null, [1, 4, 5, 6]);
  expect([...cards.values()].map((c) => [c.itemId, c.readerHref]).sort())
    .toEqual([[1, "/read/a/1"], [4, null], [5, "/read/a/5"], [6, null]]);
});

test("no viewer: no lists, nothing done", async () => {
  await t.db`INSERT INTO list_items (username, list, item_id, added_at) VALUES ('u', 'saved', 1, now())`;
  const cards = await postCards(t.db, null, [1, 2]);
  expect([...cards.values()].map((c) => [c.itemId, c.lists, c.done]).sort())
    .toEqual([[1, [], false], [2, [], false]]);
  expect((await postCards(t.db, { username: "u", owner: true }, [1])).get(1)!.lists).toEqual(["saved"]);
});
