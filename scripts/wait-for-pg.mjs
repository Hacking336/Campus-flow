/**
 * Wait until a PostgreSQL server accepts connections.
 *
 *   node scripts/wait-for-pg.mjs "postgresql://..."
 *
 * Used by start.sh before the API starts, so the first query never races the
 * database's startup.
 */
import pg from "pg";

const url = process.argv[2] || process.env.DATABASE_URL;
if (!url) {
  console.error("wait-for-pg: pass a DATABASE_URL");
  process.exit(1);
}

const deadline = Date.now() + Number(process.env.PG_WAIT_SECONDS || 90) * 1000;

for (;;) {
  const client = new pg.Client({ connectionString: url, ssl: false });
  try {
    await client.connect();
    await client.query("SELECT 1");
    await client.end();
    process.exit(0);
  } catch {
    await client.end().catch(() => {});
    if (Date.now() > deadline) {
      console.error("wait-for-pg: the database did not start in time");
      process.exit(1);
    }
    await new Promise((resolve) => setTimeout(resolve, 1000));
  }
}
