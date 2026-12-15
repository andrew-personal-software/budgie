import { existsSync } from "node:fs";
import { DatabaseSync } from "node:sqlite";
import { BACKFILL_SOURCE_EVENTS, type Sql } from "./db";

type Kind = "time" | "bool" | "json" | "jsonOrNull" | "vector";
type Table = { name: string; cols: string[]; kinds?: Record<string, Kind>; identity?: boolean };

// FK order. Column names match the old SQLite schema.
const TABLES: Table[] = [
  { name: "sources", identity: true, cols: ["id", "adapter", "input_url", "config_key", "config", "title", "site_domain", "state", "status", "created_at", "unsubscribed_at", "last_fetched_at", "last_error"],
    kinds: { config: "json", state: "json", created_at: "time", unsubscribed_at: "time", last_fetched_at: "time" } },
  { name: "items", identity: true, cols: ["id", "canonical_url", "url", "title", "author", "site_domain", "published_at", "first_seen_at", "text", "word_count", "dedup_key", "is_teaser", "kind", "media"],
    kinds: { published_at: "time", first_seen_at: "time", is_teaser: "bool", media: "jsonOrNull" } },
  { name: "item_sources", cols: ["item_id", "source_id", "seen_at", "raw_url"], kinds: { seen_at: "time" } },
  { name: "embeddings", cols: ["item_id", "model", "dim", "vector", "created_at"], kinds: { vector: "vector", created_at: "time" } },
  { name: "issues", identity: true, cols: ["id", "issue_date", "built_at", "status", "ranker_version", "error"], kinds: { built_at: "time" } },
  { name: "impressions", identity: true, cols: ["id", "issue_id", "item_id", "slot", "is_wildcard", "score", "features"], kinds: { is_wildcard: "bool", features: "json" } },
  { name: "events", identity: true, cols: ["id", "type", "impression_id", "item_id", "issue_id", "created_at", "user_agent"], kinds: { created_at: "time" } },
  { name: "ranker_models", cols: ["version", "trained_at", "n_labels", "metrics", "artifact_path"], kinds: { trained_at: "time", metrics: "json" } },
];

// Postgres text and jsonb reject NUL; SQLite kept whatever was scraped.
const noNul = (s: string) => s.replace(/\0/g, "");
const json = (v: unknown) => JSON.parse(noNul(v as string).replace(/\\u0000/g, ""));

function convert(kind: Kind | undefined, v: unknown): unknown {
  if (v === null || v === undefined) return null;
  if (!kind) return typeof v === "string" ? noNul(v) : v;
  switch (kind) {
    case "time": return `${v}+00`; // SQLAlchemy stored naive UTC
    case "bool": return Boolean(v);
    case "json": return json(v);
    case "jsonOrNull": return json(v);
    case "vector": {
      const b = v as Uint8Array;
      const f = new Float32Array(b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength));
      return `[${Array.from(f).join(",")}]`;
    }
  }
}

export type Count = { table: string; sqlite: number; postgres: number };

/** One-time copy of the old SQLite DB into an empty, migrated schema. Rolls back unless every count matches. */
export async function importSqlite(file: string, db: Sql): Promise<Count[]> {
  const src = new DatabaseSync(file, { readOnly: true });
  try {
    return (await db.begin(async (t) => {
      const [{ n }] = await t<{ n: number }[]>`SELECT count(*)::int AS n FROM items`;
      if (n > 0) throw new Error("items is not empty; import only into a fresh schema");
      const counts: Count[] = [];
      for (const { name, cols, kinds = {}, identity } of TABLES) {
        const rows = (src.prepare(`SELECT ${cols.join(", ")} FROM ${name} ORDER BY rowid`).all() as Record<string, unknown>[])
          .map((r) => Object.fromEntries(cols.map((c) => [c, convert(kinds[c], r[c])])));
        // Rows go in as one JSON value, so Postgres parses each timestamp itself and keeps its microseconds
        // (postgres.js would send them through a JS Date, which has milliseconds only).
        for (let i = 0; i < rows.length; i += 500) {
          await t`INSERT INTO ${t(name)} (${t(cols)})
            SELECT ${t(cols)} FROM json_populate_recordset(NULL::${t(name)}, ${t.json(rows.slice(i, i + 500) as never)}::json)`;
        }
        const [{ n: got }] = await t<{ n: number }[]>`SELECT count(*)::int AS n FROM ${t(name)}`;
        counts.push({ table: name, sqlite: rows.length, postgres: got });
        if (identity) {
          await t`SELECT setval(pg_get_serial_sequence(${name}, 'id'), (SELECT coalesce(max(id), 0) + 1 FROM ${t(name)}), false)`;
        }
      }
      if (counts.some((c) => c.sqlite !== c.postgres)) throw new Error(`row counts differ: ${JSON.stringify(counts)}`);
      await t.unsafe(BACKFILL_SOURCE_EVENTS);
      return counts;
    })) as Count[];
  } finally {
    src.close();
  }
}

/** Runs the import on a fresh schema (no items yet). Returns log lines; says so when the file is missing. */
export async function importIfFresh(db: Sql, file: string): Promise<string[]> {
  const [{ n }] = await db<{ n: number }[]>`SELECT count(*)::int AS n FROM items`;
  if (n > 0) return [];
  if (!existsSync(file)) return [`no SQLite at ${file}; import skipped`];
  return (await importSqlite(file, db)).map((c) => `imported ${c.table}: ${c.postgres}`);
}
