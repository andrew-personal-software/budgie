import { connect, migrate } from "../core/db";
import { importIfFresh } from "../core/import-sqlite";

// Applies pending migrations to DATABASE_URL: `node dist/migrate.js`. Each deploy runs it before the new slot starts.
// On the first deploy it also copies the old SQLite DB in (BUDGIE_SQLITE, default /data/newsletter.sqlite).
async function main() {
  const sql = connect();
  try {
    const { from, to } = await migrate(sql);
    console.log(`budgie: migration ${from} -> ${to}`);
    const file = process.env.BUDGIE_SQLITE ?? "/data/newsletter.sqlite";
    for (const line of await importIfFresh(sql, file)) console.log(`budgie: ${line}`);
  } finally {
    await sql.end();
  }
}
main().catch((err) => {
  console.error(err instanceof Error ? err.message : err);
  process.exit(1);
});
