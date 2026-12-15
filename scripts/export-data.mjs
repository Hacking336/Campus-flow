#!/usr/bin/env node
/**
 * Export every table to one JSON file. It doubles as a backup you can keep off
 * the server.
 *
 *   node scripts/export-data.mjs                 # writes data/export-<UTC>.json
 *   node scripts/export-data.mjs backup.json     # writes a chosen path
 *
 * It only reads, so it cannot change any row. Set DATABASE_URL first, or start
 * the local database with `npm run db:local`.
 */
import fs from "node:fs";
import path from "node:path";
import { DATA_DIR, ensureDirs } from "../server/paths.js";
import { databaseTarget, query } from "../server/pg.js";

ensureDirs();

const stamp = new Date().toISOString().replace(/[:.]/g, "-");
const target = path.resolve(process.argv[2] || path.join(DATA_DIR, `export-${stamp}.json`));

const tables = (
  await query(
    `SELECT table_name FROM information_schema.tables
      WHERE table_schema = DATABASE() AND table_type = 'BASE TABLE'
      ORDER BY table_name`
  )
).rows.map((row) => row.table_name);

const payload = {
  exported_at: new Date().toISOString(),
  source: databaseTarget(),
  tables: {},
};

for (const table of tables) {
  payload.tables[table] = (await query(`SELECT * FROM \`${table}\``)).rows;
}

fs.writeFileSync(target, JSON.stringify(payload, null, 2));

const rowCount = Object.values(payload.tables).reduce((sum, rows) => sum + rows.length, 0);
console.log(`Exported ${tables.length} tables (${rowCount} rows) to ${target}`);
