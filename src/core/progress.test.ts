import { afterAll, beforeAll, expect, test } from "vitest";
import { readingPosition, readingPositions, saveReadingPosition } from "./progress";
import { testDb } from "./testdb";

let t: Awaited<ReturnType<typeof testDb>>;
beforeAll(async () => {
  t = await testDb();
  await t.db`INSERT INTO items (id, canonical_url, url, title, site_domain, first_seen_at) VALUES (1, 'u', 'https://a.dev/p', 'P', 'a.dev', now())`;
});
afterAll(() => t.drop());

test("saves per user, overwrites, clamps, and refuses unknown items", async () => {
  const now = new Date();
  expect(await readingPosition(t.db, "a", 1)).toBe(0);
  expect(await saveReadingPosition(t.db, "a", 1, 0.25, now)).toBe(true);
  expect(await saveReadingPosition(t.db, "a", 1, 0.5, now)).toBe(true);
  expect(await readingPosition(t.db, "a", 1)).toBe(0.5);
  expect(await readingPosition(t.db, "b", 1)).toBe(0);
  await saveReadingPosition(t.db, "b", 1, 7, now);
  expect(await readingPosition(t.db, "b", 1)).toBe(1);
  expect(await saveReadingPosition(t.db, "a", 999, 0.5, now)).toBe(false);
});

test("readingPositions: only the user's started items", async () => {
  await t.db`INSERT INTO items (id, canonical_url, url, title, site_domain, first_seen_at) VALUES (2, 'u2', 'https://a.dev/q', 'Q', 'a.dev', now())`;
  await saveReadingPosition(t.db, "c", 1, 0.4, new Date());
  await saveReadingPosition(t.db, "c", 2, 0, new Date());
  expect([...(await readingPositions(t.db, "c", [1, 2, 3]))].map(([id, p]) => [id, Math.round(p * 10) / 10])).toEqual([[1, 0.4]]);
  expect((await readingPositions(t.db, "c", [])).size).toBe(0);
});
