import { connect, type Sql } from "@/core/db";

const g = globalThis as { budgieDb?: Sql };

/** One pool per server process (kept across dev reloads). */
export function db(): Sql {
  return (g.budgieDb ??= connect());
}
