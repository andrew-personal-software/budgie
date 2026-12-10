import { existsSync } from "node:fs";
import { connect, migrate } from "../core/db";
import { importSqlite } from "../core/import-sqlite";

// Applies pending migrations to DATABASE_URL: `node dist/migrate.js`. Each deploy runs it before the new slot starts.
// On the first deploy it also copies the old SQLite DB in (BUDGIE_SQLITE, default /data/newsletter.sqlite).
async function main() {
  const sql = connect();
  try {
    const { from, to } = await migrate(sql);
    console.log(`budgie: migration ${from} -> ${to}`);
    const file = process.env.BUDGIE_SQLITE ?? "/data/newsletter.sqlite";
    const [{ n }] = await sql<{ n: number }[]>`SELECT count(*)::int AS n FROM items`;
    if (n === 0 && existsSync(file)) {
      for (const c of await importSqlite(file, sql)) console.log(`budgie: imported ${c.table}: ${c.postgres}`);
    }
  } finally {
    await sql.end();
  }
}
main().catch((err) => {
  console.error(err instanceof Error ? err.message : err);
  process.exit(1);
});
