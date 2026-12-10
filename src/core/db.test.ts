import { afterAll, beforeAll, expect, test } from "vitest";
import { migrate } from "./db";
import { testDb } from "./testdb";

let t: Awaited<ReturnType<typeof testDb>>;
beforeAll(async () => { t = await testDb(); });
afterAll(() => t.drop());

test("migrate creates every table", async () => {
  const rows = await t.db<{ table_name: string }[]>`
    SELECT table_name FROM information_schema.tables WHERE table_schema = ${t.schema} ORDER BY table_name`;
  expect(rows.map((r) => r.table_name)).toEqual([
    "embeddings", "events", "impressions", "issues", "item_sources", "items", "ranker_models", "schema_version", "sources",
  ]);
  const [col] = await t.db`SELECT udt_name FROM information_schema.columns
    WHERE table_schema = ${t.schema} AND table_name = 'embeddings' AND column_name = 'vector'`;
  expect(col.udt_name).toBe("vector");
  expect(await migrate(t.db)).toEqual({ from: 1, to: 1 });
});
