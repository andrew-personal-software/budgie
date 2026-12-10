import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { afterEach, beforeEach, expect, test } from "vitest";
import { importSqlite } from "./import-sqlite";
import { testDb } from "./testdb";

// The old alembic schema, as SQLAlchemy wrote it to SQLite.
const DDL = `
CREATE TABLE sources (id INTEGER PRIMARY KEY, adapter VARCHAR(32) NOT NULL, input_url TEXT NOT NULL, config_key TEXT NOT NULL UNIQUE, config JSON NOT NULL, title TEXT NOT NULL, site_domain VARCHAR(255) NOT NULL, state JSON NOT NULL, status VARCHAR(16) NOT NULL, created_at DATETIME NOT NULL, unsubscribed_at DATETIME, last_fetched_at DATETIME, last_error TEXT);
CREATE TABLE items (id INTEGER PRIMARY KEY, canonical_url TEXT NOT NULL UNIQUE, url TEXT NOT NULL, title TEXT NOT NULL, author TEXT, site_domain VARCHAR(255) NOT NULL, published_at DATETIME, first_seen_at DATETIME NOT NULL, text TEXT NOT NULL, word_count INTEGER NOT NULL, dedup_key TEXT, is_teaser BOOLEAN NOT NULL, kind VARCHAR(16) DEFAULT 'article' NOT NULL, media JSON);
CREATE TABLE item_sources (item_id INTEGER NOT NULL, source_id INTEGER NOT NULL, seen_at DATETIME NOT NULL, raw_url TEXT NOT NULL, PRIMARY KEY (item_id, source_id));
CREATE TABLE embeddings (item_id INTEGER NOT NULL, model VARCHAR(255) NOT NULL, dim INTEGER NOT NULL, vector BLOB NOT NULL, created_at DATETIME NOT NULL, PRIMARY KEY (item_id, model));
CREATE TABLE issues (id INTEGER PRIMARY KEY, issue_date DATE NOT NULL UNIQUE, built_at DATETIME NOT NULL, status VARCHAR(16) NOT NULL, ranker_version VARCHAR(64), error TEXT);
CREATE TABLE impressions (id INTEGER PRIMARY KEY, issue_id INTEGER NOT NULL, item_id INTEGER NOT NULL, slot INTEGER NOT NULL, is_wildcard BOOLEAN NOT NULL, score FLOAT NOT NULL, features JSON NOT NULL);
CREATE TABLE events (id INTEGER PRIMARY KEY, type VARCHAR(32) NOT NULL, impression_id INTEGER, item_id INTEGER, issue_id INTEGER, created_at DATETIME NOT NULL, user_agent TEXT);
CREATE TABLE ranker_models (version VARCHAR(64) PRIMARY KEY, trained_at DATETIME NOT NULL, n_labels INTEGER NOT NULL, metrics JSON NOT NULL, artifact_path TEXT);
`;
const AT = "2026-12-01 12:00:00.000000";

function makeSqlite(): string {
  const file = join(mkdtempSync(join(tmpdir(), "budgie-")), "old.sqlite");
  const s = new DatabaseSync(file);
  s.exec(DDL);
  s.prepare("INSERT INTO sources VALUES (3, 'rss', 'https://a.dev', 'rss:a', '{\"feed_url\": \"https://a.dev/feed\"}', 'A', 'a.dev', '{}', 'active', ?, NULL, ?, NULL)").run(AT, AT);
  s.prepare("INSERT INTO items VALUES (7, 'https://a.dev/p', 'https://a.dev/p', 'P', NULL, 'a.dev', ?, ?, 'body', 1, NULL, 1, 'article', 'null')").run(AT, AT);
  s.prepare("INSERT INTO item_sources VALUES (7, 3, ?, 'https://a.dev/p')").run(AT);
  const vec = new Float32Array(768).fill(0.25);
  vec[0] = 0.5;
  s.prepare("INSERT INTO embeddings VALUES (7, 'intfloat/e5-base-v2', 768, ?, ?)").run(new Uint8Array(vec.buffer), AT);
  s.prepare("INSERT INTO issues VALUES (2, '2026-12-01', ?, 'ok', 'rules-v2', NULL)").run(AT);
  s.prepare("INSERT INTO impressions VALUES (5, 2, 7, 1, 0, 0.75, '{\"source_id\": 3}')").run();
  s.prepare("INSERT INTO events VALUES (9, 'click', 5, 7, 2, ?, 'Mozilla')").run(AT);
  s.prepare("INSERT INTO ranker_models VALUES ('rules-v2', ?, 0, '{}', NULL)").run(AT);
  s.close();
  return file;
}

let t: Awaited<ReturnType<typeof testDb>>;
beforeEach(async () => { t = await testDb(); });
afterEach(() => t.drop());

test("imports every table and keeps UTC", async () => {
  const counts = await importSqlite(makeSqlite(), t.db);
  expect(counts.every((c) => c.sqlite === 1 && c.postgres === 1)).toBe(true);
  const [item] = await t.db`SELECT * FROM items`;
  expect(item.first_seen_at.toISOString()).toBe("2026-12-01T12:00:00.000Z");
  expect(item.is_teaser).toBe(true);
  expect(item.media).toBeNull();
  const [imp] = await t.db`SELECT * FROM impressions`;
  expect(imp.features).toEqual({ source_id: 3 });
  expect(imp.is_wildcard).toBe(false);
  const [emb] = await t.db`SELECT (vector::real[])[1] AS first, (vector::real[])[2] AS second FROM embeddings`;
  expect([emb.first, emb.second]).toEqual([0.5, 0.25]);
  const [issue] = await t.db`SELECT issue_date::text AS d FROM issues`;
  expect(issue.d).toBe("2026-12-01");
  const [next] = await t.db`INSERT INTO items (canonical_url, url, title, site_domain, first_seen_at) VALUES ('x', 'x', 'x', 'x', now()) RETURNING id`;
  expect(next.id).toBe(8);
});

test("refuses a non-empty schema", async () => {
  const file = makeSqlite();
  await importSqlite(file, t.db);
  await expect(importSqlite(file, t.db)).rejects.toThrow(/not empty/);
});

test("strips NUL characters, which Postgres text and jsonb reject", async () => {
  const file = makeSqlite();
  const s = new DatabaseSync(file);
  s.prepare("UPDATE items SET text = ?, title = ?, media = ?").run("a\u0000b", "T\u0000", '{"x": "y\\u0000"}');
  s.close();
  await importSqlite(file, t.db);
  const [item] = await t.db`SELECT text, title, media FROM items`;
  expect(item).toEqual({ text: "ab", title: "T", media: { x: "y" } });
});

test("the first migrate says when there is no SQLite file to import", async () => {
  const { importIfFresh } = await import("./import-sqlite");
  expect(await importIfFresh(t.db, "/nonexistent/newsletter.sqlite")).toEqual(["no SQLite at /nonexistent/newsletter.sqlite; import skipped"]);
  const lines = await importIfFresh(t.db, makeSqlite());
  expect(lines[0]).toBe("imported sources: 1");
  expect(await importIfFresh(t.db, makeSqlite())).toEqual([]);
});

test("keeps microseconds", async () => {
  const file = makeSqlite();
  const s = new DatabaseSync(file);
  s.prepare("UPDATE events SET created_at = '2026-12-08 12:01:02.123456'").run();
  s.close();
  await importSqlite(file, t.db);
  const [e] = await t.db`SELECT created_at::text AS at FROM events`;
  expect(e.at).toBe("2026-12-08 12:01:02.123456+00");
});
