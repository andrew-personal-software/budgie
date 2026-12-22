import type postgres from "postgres";
import type { Sql } from "@/core/db";

// The tables a visitor changes by using the app, with the columns kept and their order. `sources` is updated in place
// (unsubscribe); the others are replaced. Page views are left out: they show nowhere.
const TABLES = {
  list_items: { cols: "username, list, item_id, added_at", order: "added_at" },
  list_events: { cols: "username, list, item_id, type, at", order: "id" },
  reading_progress: { cols: "username, item_id, position, updated_at", order: "updated_at" },
  events: { cols: "type, impression_id, item_id, issue_id, created_at", order: "id", where: "type <> 'page_view'" },
  source_events: { cols: "source_id, type, at", order: "id" },
  sources: { cols: "id, status, unsubscribed_at", order: "id" },
} as const;

export type Tables = Record<keyof typeof TABLES, Record<string, unknown>[]>;

/** Where one visitor's tables live between requests. `get` is null until they change something. */
export type Store = { get: () => Promise<Tables | null>; put: (t: Tables) => Promise<void> };

type Tx = postgres.TransactionSql;

const CAPTURE = `SELECT json_build_object(${Object.entries(TABLES).map(([t, s]) =>
  `'${t}', (SELECT coalesce(json_agg(x), '[]') FROM (SELECT ${s.cols} FROM ${t} ${"where" in s ? `WHERE ${s.where}` : ""} ORDER BY ${s.order}) x)`).join(", ")}) AS tables`;

async function apply(t: Tx, tables: Tables): Promise<void> {
  for (const [name, s] of Object.entries(TABLES)) {
    const rows = JSON.stringify(tables[name as keyof Tables] ?? []);
    if (name === "sources") {
      await t.unsafe(`UPDATE sources s SET status = x.status, unsubscribed_at = x.unsubscribed_at
        FROM json_populate_recordset(NULL::sources, $1::text::json) x WHERE s.id = x.id`, [rows]);
      continue;
    }
    await t.unsafe(`DELETE FROM ${name}`);
    await t.unsafe(`INSERT INTO ${name} (${s.cols}) SELECT ${s.cols} FROM json_populate_recordset(NULL::${name}, $1::text::json)`, [rows]);
  }
}

const WRITE = /^\s*(insert|update|delete|with)\b/i;

class Rollback {
  constructor(public result: unknown) {}
}

/**
 * `base`, with each query run as one visitor: in a transaction that first loads their tables from `store()` and is always
 * rolled back, so `base` stays the shared sample data. After a write, the visitor's tables go back to the store. Without a
 * store (no visitor), reads see the sample data and writes are dropped.
 */
export function overlay(base: Sql, store: () => Promise<Store | null>): Sql {
  async function run(strings: TemplateStringsArray, args: unknown[]): Promise<unknown> {
    const s = await store();
    const tables = s && (await s.get());
    const write = WRITE.test(strings[0]);
    if (!tables && !write) return base(strings, ...(args as never[]));
    try {
      await base.begin(async (t) => {
        if (tables) await apply(t, tables);
        const result = await t(strings, ...(args as never[]));
        if (write && s) await s.put((await t.unsafe(CAPTURE))[0].tables as Tables);
        throw new Rollback(result);
      });
    } catch (err) {
      if (err instanceof Rollback) return err.result;
      throw err;
    }
    throw new Error("unreachable: the transaction always rolls back");
  }
  // postgres.js runs a query through its `handler` when it is awaited; a query nested in another as a fragment never runs.
  function sql(strings: TemplateStringsArray, ...args: unknown[]) {
    const q = base(strings, ...(args as never[]));
    if (Array.isArray(strings) && "raw" in strings) {
      const query = q as unknown as { handler: (x: unknown) => void; resolve: (v: unknown) => void; reject: (e: unknown) => void };
      query.handler = () => void run(strings, args).then(query.resolve, query.reject);
    }
    return q;
  }
  return Object.assign(sql, base) as unknown as Sql;
}
