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
    "embeddings", "events", "impressions", "issues", "item_sources", "item_tags", "item_tags_open", "items", "list_events", "list_items", "ranker_models", "reading_progress", "schema_version", "source_events", "sources", "tag_aliases", "tags", "users",]);
  const [col] = await t.db`SELECT udt_name FROM information_schema.columns
    WHERE table_schema = ${t.schema} AND table_name = 'embeddings' AND column_name = 'vector'`;
  expect(col.udt_name).toBe("vector");
  const gone = await t.db`SELECT column_name FROM information_schema.columns
    WHERE table_schema = ${t.schema} AND table_name = 'items' AND column_name IN ('content_html', 'html_checked_at', 'html_reason')`;
  expect(gone).toEqual([]);
  expect(await migrate(t.db)).toEqual({ from: 13, to: 13 });
});

test("search column: weights title A, meta B, body C; dotted domain parts; huge text still inserts", async () => {
  await t.db`INSERT INTO items (id, canonical_url, url, title, author, site_domain, first_seen_at, text) VALUES
    (50, 's50', 'https://blog.cloudflare.com/k', 'Kafka tuning', 'Ann Lee', 'blog.cloudflare.com', now(), 'consumer lag')`;
  const [r] = await t.db`SELECT search @@ to_tsquery('english', 'cloudflare') AS dom,
      ts_filter(search, '{a}') @@ to_tsquery('english', 'kafka') AS a,
      ts_filter(search, '{b}') @@ to_tsquery('english', 'lee') AS b,
      ts_filter(search, '{c}') @@ to_tsquery('english', 'lag') AS c
    FROM items WHERE id = 50`;
  expect(r).toEqual({ dom: true, a: true, b: true, c: true });
  const huge = Array.from({ length: 300000 }, (_, i) => `w${i.toString(36)}`).join(" ");
  expect(huge.length).toBeGreaterThan(1_500_000);
  await t.db`INSERT INTO items (id, canonical_url, url, title, site_domain, first_seen_at, text)
    VALUES (51, 's51', 'https://a.dev/huge', 'Huge', 'a.dev', now(), ${huge})`;
  await t.db`DELETE FROM items WHERE id IN (50, 51)`;
});
