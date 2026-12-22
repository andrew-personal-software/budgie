import { once } from "node:events";
import { connect as tcp } from "node:net";
import postgres from "postgres";
import { lastIngestDue, lastLiveDate } from "@/core/clock";
import { MIGRATIONS, type Sql } from "@/core/db";
import { demoRows } from "./data";

type Query = (sql: string, params?: unknown[]) => Promise<unknown>;

// Each table's rows go in as one JSON array, read back with json_populate_recordset.
const from = (table: string, cols: string) => `INSERT INTO ${table} (${cols}) SELECT ${cols} FROM json_populate_recordset(NULL::${table}, $1)`;

/** Writes `demoRows(now)` into a migrated, empty database. */
export async function seed(query: Query, now: Date): Promise<void> {
  const r = demoRows(now);
  const put = (sql: string, rows: object[]) => query(sql, [JSON.stringify(rows)]);
  await put(from("sources", "id, adapter, input_url, config_key, title, site_domain, status, created_at, unsubscribed_at, last_fetched_at, last_success_at, icon_url"), r.sources);
  await put(from("items", "id, canonical_url, url, title, author, site_domain, published_at, first_seen_at, text, word_count, kind, media"), r.items);
  await put(`INSERT INTO item_sources (item_id, source_id, seen_at, raw_url)
    SELECT id, source_id, first_seen_at, url FROM json_to_recordset($1) AS x(id int, source_id int, first_seen_at timestamptz, url text)`, r.items);
  await put(from("issues", "id, issue_date, built_at, status, ranker_version"), r.issues);
  await put(`INSERT INTO impressions (id, issue_id, item_id, slot, score, features)
    SELECT id, issue_id, item_id, slot, score, jsonb_build_object('source_id', source_id)
    FROM json_to_recordset($1) AS x(id int, issue_id int, item_id int, slot int, score float8, source_id int)`, r.impressions);
  await put(from("events", "type, item_id, created_at"), r.clicks);
  await put(`WITH x AS (${from("list_items", "username, list, item_id, added_at")} RETURNING *)
    INSERT INTO list_events (username, list, item_id, type, at) SELECT username, list, item_id, 'added', added_at FROM x`, r.lists);
  await put(`${from("source_events", "source_id, type, at")} ORDER BY at`, r.sourceEvents);
  // Ids were given above, so move each sequence past them.
  for (const t of ["sources", "items", "issues", "impressions"]) await query(`SELECT setval(pg_get_serial_sequence('${t}', 'id'), (SELECT max(id) FROM ${t}))`);
}

/** PGlite in memory with the schema and the sample data, behind a Postgres socket server on a free local port. */
async function start(now: Date): Promise<{ port: number; stop: () => Promise<void> }> {
  const [{ PGlite }, { vector }, { PGLiteSocketServer }] = await Promise.all([
    import("@electric-sql/pglite"), import("@electric-sql/pglite-pgvector"), import("@electric-sql/pglite-socket"),
  ]);
  const pg = await PGlite.create({ extensions: { vector } });
  await pg.exec("CREATE EXTENSION vector");
  for (const m of MIGRATIONS) await pg.exec(m);
  await seed((sql, params) => pg.query(sql, params), now);
  const server = new PGLiteSocketServer({ db: pg, port: 0, host: "127.0.0.1" });
  await server.start();
  return { port: Number(server.getServerConn().split(":").at(-1)), stop: async () => { await server.stop(); await pg.close(); } };
}

/** Rebuilt when the real database would have moved on: a new issue went live, or a scheduled ingest ran (sources would look stale). */
const outdated = (seededAt: Date, now: Date) => lastLiveDate(now) !== lastLiveDate(seededAt) || lastIngestDue(now) > seededAt;

type Demo = { sql: Sql; seededAt: Date; stop: () => Promise<void> };
const g = globalThis as { budgieDemo?: Demo };

/**
 * The demo's sample database. The app's own queries run on it unchanged, through `overlay` (src/server/db.ts), which keeps it
 * read-only and each visitor's changes in their own browser.
 */
export function demoDb(now = new Date()): Sql {
  const old = g.budgieDemo;
  if (old && !outdated(old.seededAt, now)) return old.sql;
  if (old) void old.sql.end({ timeout: 5 }).then(old.stop, old.stop);
  const ready = start(now);
  // PGlite is one session, so one connection. `socket` (in postgres.js, not in its types) waits for the seed.
  const sql = postgres({
    max: 1, username: "postgres", password: "postgres", database: "postgres", onnotice: () => {},
    transform: { undefined: null }, connection: { TimeZone: "UTC" },
    socket: async () => {
      const s = tcp((await ready).port, "127.0.0.1");
      await once(s, "connect");
      return s;
    },
  } as postgres.Options<Record<string, never>>);
  g.budgieDemo = { sql, seededAt: now, stop: async () => (await ready).stop() };
  return sql;
}

/** The issue date the demo's sample data was built for. */
export const demoDay = () => lastLiveDate(g.budgieDemo?.seededAt ?? new Date());
