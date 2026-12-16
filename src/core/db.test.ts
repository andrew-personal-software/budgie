import { afterAll, beforeAll, expect, test } from "vitest";
import { MIGRATIONS, migrate } from "./db";
import { testDb } from "./testdb";

let t: Awaited<ReturnType<typeof testDb>>;
beforeAll(async () => { t = await testDb(); });
afterAll(() => t.drop());

test("migrate creates every table", async () => {
  const rows = await t.db<{ table_name: string }[]>`
    SELECT table_name FROM information_schema.tables WHERE table_schema = ${t.schema} ORDER BY table_name`;
  expect(rows.map((r) => r.table_name)).toEqual([
    "embeddings", "events", "impressions", "issues", "item_sources", "items", "list_events", "list_items", "ranker_models", "reading_progress", "schema_version", "source_events", "sources",
  ]);
  const [col] = await t.db`SELECT udt_name FROM information_schema.columns
    WHERE table_schema = ${t.schema} AND table_name = 'embeddings' AND column_name = 'vector'`;
  expect(col.udt_name).toBe("vector");
  expect(await migrate(t.db)).toEqual({ from: 9, to: 9 });
});

test("migration 6 unchecks Cloudflare reader copies the backfill refills, and nothing else", async () => {
  await t.db`INSERT INTO items (id, canonical_url, url, title, site_domain, first_seen_at, text, content_html, html_checked_at) VALUES
    (1, 'cf1', 'https://blog.cloudflare.com/a/', 'Shown', 'blog.cloudflare.com', now(), 't', '<p>a</p>', now()),
    (2, 'cf2', 'https://blog.cloudflare.com/b/', 'Never shown, not recent', 'blog.cloudflare.com', now(), 't', '<p>b</p>', now()),
    (3, 'other', 'https://a.dev/c', 'Other site', 'a.dev', now(), 't', '<p>c</p>', now())`;
  await t.db`INSERT INTO issues (id, issue_date, built_at, status) VALUES (1, '2026-12-01', now(), 'ok')`;
  await t.db`INSERT INTO impressions (issue_id, item_id, slot, score) VALUES (1, 1, 1, 0), (1, 3, 2, 0)`;
  await t.db.unsafe(MIGRATIONS[5]);
  const rows = await t.db<{ id: number; content_html: string | null; checked: boolean }[]>`
    SELECT id, content_html, html_checked_at IS NOT NULL AS checked FROM items ORDER BY id`;
  expect(rows).toEqual([
    { id: 1, content_html: null, checked: false },
    { id: 2, content_html: "<p>b</p>", checked: true },
    { id: 3, content_html: "<p>c</p>", checked: true },
  ]);
  await t.db`DELETE FROM impressions; DELETE FROM issues; DELETE FROM items`.simple();
});
