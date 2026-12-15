/**
 * Create every table in the local database, without starting the API.
 *
 * The API creates the tables when it boots. Run this after `npm run db:local`
 * when you want to see the tables in the VS Code PostgreSQL panel, or when a
 * fresh database shows no tables.
 *
 *   npm run db:tables
 */
const port = Number(process.env.PG_LOCAL_PORT || 55432);

if (!process.env.DATABASE_URL) {
  process.env.DATABASE_URL = `postgresql://postgres:postgres@127.0.0.1:${port}/campusflow`;
}

const { db } = await import("../server/db.js");
const target = new URL(process.env.DATABASE_URL);

const tables = db
  .prepare(
    "SELECT tablename FROM pg_tables WHERE schemaname = 'public' ORDER BY tablename"
  )
  .all();

console.log("");
console.log(`Database: ${target.hostname}:${target.port}${target.pathname}`);
console.log(`Tables: ${tables.length}`);
for (const table of tables) console.log(`  - ${table.tablename}`);
console.log("");
console.log("Reload the database in the VS Code PostgreSQL panel to see the tables.");
process.exit(0);
