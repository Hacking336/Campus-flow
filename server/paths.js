import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

export const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
export const DATA_DIR = path.join(ROOT, "data");
export const DB_PATH = process.env.DB_FILE || path.join(DATA_DIR, "campusflow.db");
export const UPLOADS_DIR = path.join(DATA_DIR, "uploads");
export const SNAPSHOT_DIR = path.join(DATA_DIR, "snapshots");

export function ensureDirs() {
  for (const dir of [DATA_DIR, UPLOADS_DIR, SNAPSHOT_DIR, path.dirname(DB_PATH)]) {
    fs.mkdirSync(dir, { recursive: true });
  }
}
