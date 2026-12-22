import { afterAll, expect, test } from "vitest";
import { listed, setListed } from "@/core/lists";
import { activeSources, unsubscribe } from "@/core/posts";
import { search, parseQuery } from "@/core/search";
import { DEMO_USER } from "./data";
import { demoDb } from "./db";
import { overlay, type Store, type Tables } from "./overlay";

const now = new Date();
const base = demoDb(now);
afterAll(() => base.end());

const visitor = () => {
  let saved: Tables | null = null;
  const store: Store = { get: async () => saved, put: async (t) => { saved = t; } };
  return { sql: overlay(base, async () => store), tables: () => saved };
};
const viewer = { username: DEMO_USER, owner: true };
const queue = async (sql: typeof base) => (await listed(sql, viewer, "queue")).map((p) => p.itemId).sort();

test("each visitor sees only their own changes, and the sample data never changes", { timeout: 30_000 }, async () => {
  const a = visitor();
  const b = visitor();
  const start = await queue(base);
  await setListed(a.sql, DEMO_USER, 1, "queue", true, now);
  await unsubscribe(a.sql, 1, now);
  expect(await queue(a.sql)).toEqual([1, ...start].sort());
  expect((await activeSources(a.sql)).length).toBe(15);
  expect(await queue(b.sql)).toEqual(start);
  expect((await activeSources(b.sql)).length).toBe(16);
  expect(await queue(base)).toEqual(start);
  expect(b.tables()).toBeNull();

  // A later write keeps the earlier ones.
  await setListed(a.sql, DEMO_USER, 2, "queue", true, now);
  expect(await queue(a.sql)).toEqual([1, 2, ...start].sort());
});

test("without a visitor, writes are dropped", { timeout: 30_000 }, async () => {
  const start = await queue(base);
  await setListed(overlay(base, async () => null), DEMO_USER, 3, "queue", true, now);
  expect(await queue(base)).toEqual(start);
});

test("fragments nested in a query still work", { timeout: 30_000 }, async () => {
  const hits = await search(visitor().sql, parseQuery("neural source:3Blue1Brown"), 1, now);
  expect(hits?.rows.length).toBe(2);
});
