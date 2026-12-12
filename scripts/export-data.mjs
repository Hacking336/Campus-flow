#!/usr/bin/env node
/**
 * Export every table to one JSON file. This is the first step of moving the
 * data to a real database (Postgres or similar), and it doubles as a backup
 * you can keep off the server.
 *
 *   node scripts/export-data.mjs                 # writes data/export-<UTC>.json
 *   node scripts/export-data.mjs backup.json     # writes a chosen path
 *
 * It opens the database read-only, so it cannot change or repair any row.
 */
import fs from "node:fs";
import path from "node:path";
import { DatabaseSync } from "node:sqlite";
import { DB_PATH, DATA_DIR, ensureDirs } from "../server/paths.js";

ensureDirs();

const stamp = new Date().toISOString().replace(/[:.]/g, "-");
const target = path.resolve(process.argv[2] || path.join(DATA_DIR, `export-${stamp}.json`));

const db = new DatabaseSync(DB_PATH, { readOnly: true });
const tables = db
  .prepare("SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%' ORDER BY name")
  .all()
  .map((row) => row.name);

const payload = {
  exported_at: new Date().toISOString(),
  source: DB_PATH,
  tables: {},
};

for (const table of tables) {
  payload.tables[table] = db.prepare(`SELECT * FROM "${table}"`).all();
}

db.close();
fs.writeFileSync(target, JSON.stringify(payload, null, 2));

const rowCount = Object.values(payload.tables).reduce((sum, rows) => sum + rows.length, 0);
console.log(`Exported ${tables.length} tables (${rowCount} rows) to ${target}`);
