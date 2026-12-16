import { afterAll, beforeAll, expect, test } from "vitest";
import { listed, listEvents, listsOf, openInReader, setListed } from "./lists";
import { testDb } from "./testdb";

let t: Awaited<ReturnType<typeof testDb>>;
beforeAll(async () => {
  t = await testDb();
  await t.db`INSERT INTO items (id, canonical_url, url, title, site_domain, first_seen_at) VALUES
    (1, 'p1', 'https://a.dev/1', 'One', 'a.dev', now()), (2, 'p2', 'https://a.dev/2', 'Two', 'a.dev', now())`;
  await t.db`INSERT INTO reading_progress (username, item_id, position, updated_at) VALUES ('u', 2, 0.3, now())`;
});
afterAll(() => t.drop());

test("lists: per user, newest first, a change logged only when it changes something, unknown items refused", async () => {
  const at = (h: number) => new Date(Date.UTC(2026, 11, 15, h));
  expect(await setListed(t.db, "u", 1, "saved", true, at(15))).toEqual(["saved"]);
  expect(await setListed(t.db, "u", 1, "saved", true, at(16))).toEqual(["saved"]);
  expect(await setListed(t.db, "u", 1, "queue", true, at(17))).toEqual(["queue", "saved"]);
  expect(await setListed(t.db, "u", 2, "queue", true, at(18))).toEqual(["queue"]);
  expect(await setListed(t.db, "u", 1, "saved", false, at(19))).toEqual(["queue"]);
  expect(await setListed(t.db, "u", 1, "saved", false, at(20))).toEqual(["queue"]);
  expect(await setListed(t.db, "other", 2, "saved", true, at(20))).toEqual(["saved"]);
  expect(await setListed(t.db, "u", 999, "saved", true, at(20))).toBeNull();

  expect((await listed(t.db, { username: "u", owner: true }, "queue")).map((r) => [r.title, r.lists, r.position])).toEqual([["Two", ["queue"], 0.3], ["One", ["queue"], undefined]]);
  expect(await listed(t.db, { username: "u", owner: true }, "saved")).toEqual([]);
  expect(await listsOf(t.db, "u", [1, 2])).toEqual(new Map([[1, ["queue"]], [2, ["queue"]]]));

  // 15:00 to 20:00 UTC on Dec 15 is all Dec 15 in ET; the future one is left out.
  const days = await listEvents(t.db, "u", at(18));
  expect([...days.keys()]).toEqual(["2026-12-15"]);
  expect(days.get("2026-12-15")!.map((e) => [e.type, e.list, e.itemId])).toEqual([["added", "saved", 1], ["added", "queue", 1], ["added", "queue", 2]]);
  expect((await listEvents(t.db, "u", at(23))).get("2026-12-15")!.at(-1)).toMatchObject({ type: "removed", list: "saved", itemId: 1 });
});

test("opening a post in the reader takes it off the Queue, unlogged, and keeps its place in Continue reading", async () => {
  const at = new Date("2026-12-16T15:00:00Z");
  await setListed(t.db, "q", 1, "queue", true, at);
  await setListed(t.db, "q", 1, "saved", true, at);
  await openInReader(t.db, "q", 1, at);
  expect(await listsOf(t.db, "q", [1])).toEqual(new Map([[1, ["saved"]]]));
  expect((await listEvents(t.db, "q", at)).get("2026-12-16")!.map((e) => e.type)).toEqual(["added", "added"]);
  const progress = async () => (await t.db`SELECT position FROM reading_progress WHERE username = 'q' AND item_id = 1`)[0].position;
  expect(await progress()).toBe(0);
  await t.db`UPDATE reading_progress SET position = 0.5 WHERE username = 'q'`;
  await openInReader(t.db, "q", 1, new Date("2026-12-16T16:00:00Z"));
  expect(await progress()).toBe(0.5);
});
