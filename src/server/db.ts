import { connect, type Sql } from "@/core/db";

const g = globalThis as { budgieDb?: Sql };

/** One pool per server process (kept across dev reloads). */
export function db(): Sql {
  return (g.budgieDb ??= connect());
}

/** Tests point the routes at their own schema. */
export function setDb(sql: Sql): void {
  g.budgieDb = sql;
}
