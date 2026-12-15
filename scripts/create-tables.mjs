/**
 * Create every table in the local database, without starting the API.
 *
 * The API creates the tables when it boots. Run this after you connect to
 * MySQL when you want to see the tables in MySQL Workbench, or when a fresh
 * database shows no tables.
 *
 *   npm run db:tables
 *
 * Set DATABASE_URL first, for example:
 *   mysql://root:password@127.0.0.1:3306/campusflow_db
 */
if (!process.env.DATABASE_URL) {
  process.env.DATABASE_URL = "mysql://root@127.0.0.1:3306/campusflow_db";
}

const { db } = await import("../server/db.js");
const target = new URL(process.env.DATABASE_URL);

const tables = db
  .prepare(
    "SELECT table_name AS tablename FROM information_schema.tables WHERE table_schema = DATABASE() AND table_type = 'BASE TABLE' ORDER BY table_name"
  )
  .all();

console.log("");
console.log(`Database: ${target.hostname}:${target.port}${target.pathname}`);
console.log(`Tables: ${tables.length}`);
for (const table of tables) console.log(`  - ${table.tablename}`);
console.log("");
console.log("Reload the database in MySQL Workbench to see the tables.");
process.exit(0);