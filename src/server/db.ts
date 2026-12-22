import { connect, type Sql } from "@/core/db";
import { demoDay, demoDb } from "@/demo/db";
import { DEMO } from "@/demo/flag";
import { overlay } from "@/demo/overlay";
import { visitorStore } from "@/demo/visitor";

const g = globalThis as { budgieDb?: Sql };

/** One pool per server process (kept across dev reloads). The demo build runs on sample data, with each visitor's changes apart. */
export function db(): Sql {
  if (DEMO && !g.budgieDb) return overlay(demoDb(), () => visitorStore(demoDay()));
  return (g.budgieDb ??= connect());
}

/** Tests point the routes at their own schema. */
export function setDb(sql: Sql): void {
  g.budgieDb = sql;
}
