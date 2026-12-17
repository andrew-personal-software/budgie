import { afterAll, beforeAll, expect, test } from "vitest";
import { doneItems, postCards } from "./cards";
import { testDb } from "./testdb";

let t: Awaited<ReturnType<typeof testDb>>;
beforeAll(async () => {
  t = await testDb();
  const html = "<p>x</p>";
  await t.db`INSERT INTO items (id, canonical_url, url, title, site_domain, first_seen_at, kind, content_html) VALUES
    (1, 'a', 'https://a.dev/1', 'Finished', 'a.dev', now(), 'article', ${html}),
    (2, 'b', 'https://a.dev/2', 'Halfway', 'a.dev', now(), 'article', ${html}),
    (3, 'c', 'https://a.dev/3', 'Clicked readable', 'a.dev', now(), 'article', ${html}),
    (4, 'd', 'https://a.dev/4', 'Clicked elsewhere', 'a.dev', now(), 'article', NULL),
    (5, 'e', 'https://a.dev/5', 'Untouched', 'a.dev', now(), 'article', NULL)`;
  await t.db`INSERT INTO reading_progress (username, item_id, position, updated_at) VALUES ('u', 1, 0.99, now()), ('u', 2, 0.5, now())`;
  await t.db`INSERT INTO events (type, item_id, created_at) VALUES ('click', 3, now()), ('click', 4, now())`;
});
afterAll(() => t.drop());

test("done: finished in the reader, or opened when budgie can't show it (owner clicks only)", async () => {
  const all = [1, 2, 3, 4, 5];
  expect([...(await doneItems(t.db, { username: "u", owner: true }, all))].sort()).toEqual([1, 4]);
  // Clicks are the owner's; another user is done only with what they finished.
  expect([...(await doneItems(t.db, { username: "u", owner: false }, all))]).toEqual([1]);
  expect(await doneItems(t.db, { username: "u", owner: true }, [])).toEqual(new Set());
  const cards = await postCards(t.db, { username: "u", owner: true }, all);
  expect([...cards.values()].map((c) => [c.itemId, c.done, c.originalHref])).toEqual(expect.arrayContaining([[1, true, "/o/1"], [2, false, "/o/2"]]));
});

test("no viewer: no lists, no progress, nothing done", async () => {
  await t.db`INSERT INTO list_items (username, list, item_id, added_at) VALUES ('u', 'saved', 1, now())`;
  const cards = await postCards(t.db, null, [1, 2]);
  expect([...cards.values()].map((c) => [c.itemId, c.lists, c.position, c.done]).sort())
    .toEqual([[1, [], undefined, false], [2, [], undefined, false]]);
  expect((await postCards(t.db, { username: "u", owner: true }, [1])).get(1)!.lists).toEqual(["saved"]);
});
