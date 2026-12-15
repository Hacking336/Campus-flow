/**
 * Test database helpers.
 *
 * The API now stores everything in PostgreSQL, so the test suites need a real
 * database. By default they use the throwaway server from
 * `node scripts/start-local-pg.mjs`; set TEST_DATABASE_URL to use another one.
 *
 * Each suite gets its own database, dropped and recreated for a clean run.
 */
import pg from "pg";

export function testDatabaseUrl(name = "campusflow_test") {
  if (process.env.TEST_DATABASE_URL) return process.env.TEST_DATABASE_URL;
  return `postgresql://postgres:postgres@127.0.0.1:55432/${name}`;
}

export async function resetTestDatabase(url) {
  const parsed = new URL(url);
  const database = parsed.pathname.replace(/^\//, "") || "postgres";
  const adminUrl = new URL(url);
  adminUrl.pathname = "/postgres";

  const admin = new pg.Client({ connectionString: adminUrl.toString() });
  await admin.connect();
  try {
    const exists = await admin.query("SELECT 1 FROM pg_database WHERE datname = $1", [database]);
    if (!exists.rowCount) await admin.query(`CREATE DATABASE "${database}"`);
  } finally {
    await admin.end();
  }

  const client = new pg.Client({ connectionString: url });
  await client.connect();
  try {
    const tables = await client.query(
      "SELECT tablename FROM pg_tables WHERE schemaname = 'public'"
    );
    for (const row of tables.rows) {
      await client.query(`DROP TABLE IF EXISTS "${row.tablename}" CASCADE`);
    }
  } finally {
    await client.end();
  }
}
