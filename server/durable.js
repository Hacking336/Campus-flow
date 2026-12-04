/**
 * Durable storage for CampusFlow on an ephemeral host (Render free plan).
 *
 * Render's free plan cannot attach a persistent disk, so the SQLite database
 * and uploaded files are mirrored to a private Supabase Storage bucket:
 *
 *   - before the database is opened, the newest mirror is restored to DB_FILE
 *   - after every successful write request the database is checkpointed with
 *     `VACUUM INTO` and re-uploaded (debounced), plus a periodic history copy
 *   - on SIGTERM/SIGINT the latest state is flushed before exit
 *   - uploaded files are written to the local uploads directory and pushed to
 *     the same bucket, then re-downloaded on demand if the container lost them
 *
 * The database schema, every route and every query stay unchanged.
 *
 * Environment:
 *   SUPABASE_URL                 https://<project-ref>.supabase.co
 *   SUPABASE_SERVICE_ROLE_KEY    service-role key (server side only)
 *   SUPABASE_BUCKET              bucket name, default "campusflow"
 *   DB_FILE                      local database file path
 *   DB_OBJECT                    mirror object key, default "db/campusflow.db"
 *   DB_KEEP_SNAPSHOTS            history copies kept, default 14
 *   DB_SNAPSHOT_DEBOUNCE_MS      write debounce, default 800
 *   DB_MIRROR_DISABLED=1         run without mirroring (local development)
 */

import fs from "node:fs";
import path from "node:path";
import { DB_PATH, ROOT, SNAPSHOT_DIR, UPLOADS_DIR, ensureDirs } from "./paths.js";

const SUPABASE_URL = (process.env.SUPABASE_URL || "").replace(/\/+$/, "");
const SERVICE_KEY = process.env.SUPABASE_SERVICE_ROLE_KEY || "";
const BUCKET = process.env.SUPABASE_BUCKET || "campusflow";
const DB_OBJECT = process.env.DB_OBJECT || "db/campusflow.db";
const HISTORY_PREFIX = "db/history/";
const KEEP_SNAPSHOTS = Number(process.env.DB_KEEP_SNAPSHOTS || 14);
const DEBOUNCE_MS = Number(process.env.DB_SNAPSHOT_DEBOUNCE_MS || 800);
const HISTORY_INTERVAL_MS = Number(process.env.DB_HISTORY_INTERVAL_MS || 60 * 60 * 1000);

export const durabilityEnabled =
  Boolean(SUPABASE_URL && SERVICE_KEY) && process.env.DB_MIRROR_DISABLED !== "1";

const state = {
  // Mirroring is skipped while the remote copy must be protected: a restore
  // that failed must never be overwritten by an empty local database.
  blocked: false,
  restoreOk: true,
  restoredFromRemote: false,
  restoredBytes: 0,
  lastUploadAt: 0,
  lastHistoryAt: 0,
  lastError: null,
  uploads: 0,
  // Set when a request arrives while a checkpoint is uploading: the running
  // copy may predate it, so another pass has to follow.
  pending: false,
  pendingReason: null,
};

export function durabilityStatus() {
  return {
    enabled: durabilityEnabled,
    bucket: durabilityEnabled ? BUCKET : null,
    dbFile: DB_PATH,
    object: durabilityEnabled ? DB_OBJECT : null,
    ...state,
  };
}

function log(...args) {
  console.log("[durable]", ...args);
}

function warn(...args) {
  console.warn("[durable]", ...args);
}

function authHeaders(extra = {}) {
  return {
    apikey: SERVICE_KEY,
    authorization: `Bearer ${SERVICE_KEY}`,
    ...extra,
  };
}

function encodeKey(key) {
  return key.split("/").map(encodeURIComponent).join("/");
}

async function storageFetch(pathname, init = {}) {
  const res = await fetch(`${SUPABASE_URL}/storage/v1${pathname}`, {
    ...init,
    headers: authHeaders(init.headers),
  });
  return res;
}

export async function ensureBucket() {
  if (!durabilityEnabled) return false;
  const head = await storageFetch(`/bucket/${encodeURIComponent(BUCKET)}`, { method: "GET" });
  if (head.ok) return true;
  const created = await storageFetch("/bucket", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ id: BUCKET, name: BUCKET, public: false, file_size_limit: 52428800 }),
  });
  if (created.ok) {
    log(`created private bucket "${BUCKET}"`);
    return true;
  }
  const body = await created.text().catch(() => "");
  if (/already exists|duplicate/i.test(body) || created.status === 409) return true;
  throw new Error(`could not create bucket "${BUCKET}" (${created.status}): ${body.slice(0, 200)}`);
}

async function listObjects(prefix, limit = 100) {
  const res = await storageFetch(`/object/list/${encodeURIComponent(BUCKET)}`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({
      prefix,
      limit,
      sortBy: { column: "updated_at", order: "desc" },
    }),
  });
  if (!res.ok) throw new Error(`list ${prefix} failed (${res.status})`);
  return res.json();
}

async function downloadObject(key) {
  const res = await storageFetch(`/object/${encodeURIComponent(BUCKET)}/${encodeKey(key)}`, { method: "GET" });
  if (res.status === 400 || res.status === 404) return null;
  if (!res.ok) throw new Error(`download ${key} failed (${res.status})`);
  return Buffer.from(await res.arrayBuffer());
}

async function uploadObject(key, body, contentType = "application/octet-stream") {
  const res = await storageFetch(`/object/${encodeURIComponent(BUCKET)}/${encodeKey(key)}`, {
    method: "POST",
    headers: { "content-type": contentType, "x-upsert": "true", "cache-control": "no-store" },
    body,
  });
  if (!res.ok) {
    const text = await res.text().catch(() => "");
    throw new Error(`upload ${key} failed (${res.status}): ${text.slice(0, 200)}`);
  }
}

async function removeObject(key) {
  await storageFetch(`/object/${encodeURIComponent(BUCKET)}/${encodeKey(key)}`, { method: "DELETE" });
}

function isSqliteFile(bytes) {
  if (!bytes || bytes.length < 512) return false;
  return bytes.subarray(0, 16).toString("latin1") === "SQLite format 3\u0000";
}

function remoteUpdatedMs(entry) {
  const stamp = entry?.updated_at || entry?.created_at;
  const ms = stamp ? Date.parse(stamp) : NaN;
  return Number.isFinite(ms) ? ms : 0;
}

async function applyRemoteDatabase(entry) {
  const bytes = await downloadObject(DB_OBJECT);
  if (!bytes) return { restored: false, reason: "no-remote-object" };
  if (!isSqliteFile(bytes)) throw new Error("remote snapshot is not a SQLite database");

  if (fs.existsSync(DB_PATH)) {
    const keep = path.join(SNAPSHOT_DIR, `local-before-restore-${Date.now()}.db`);
    fs.copyFileSync(DB_PATH, keep);
    log(`kept previous local database at ${path.relative(ROOT, keep)}`);
  }
  const tmp = `${DB_PATH}.incoming`;
  fs.writeFileSync(tmp, bytes);
  fs.renameSync(tmp, DB_PATH);
  // A restored main file must not be paired with a stale write-ahead log.
  for (const suffix of ["-wal", "-shm"]) {
    try {
      fs.rmSync(DB_PATH + suffix);
    } catch {
      /* nothing to remove */
    }
  }
  state.restoredFromRemote = true;
  state.restoredBytes = bytes.length;
  log(
    `restored database from ${DB_OBJECT} (${bytes.length} bytes, remote updated ${new Date(
      remoteUpdatedMs(entry)
    ).toISOString()})`
  );
  return { restored: true, bytes: bytes.length };
}

/**
 * Restore the mirrored database before the application opens it.
 * Runs twice with a short settle delay so a deploy that overlaps the previous
 * container's final flush still ends up with the newest copy.
 */
export async function restoreDatabase({ settleMs = 2500 } = {}) {
  ensureDirs();
  if (!durabilityEnabled) {
    log("mirroring disabled (SUPABASE_URL / SUPABASE_SERVICE_ROLE_KEY not set) — data is ephemeral");
    return { restored: false, reason: "disabled" };
  }

  try {
    await ensureBucket();

    let result = { restored: false, reason: "no-remote-object" };
    let restoredRemoteMs = 0;
    for (let attempt = 0; attempt < 2; attempt += 1) {
      const entries = await listObjects("db/");
      const entry = entries.find((item) => item.name === "campusflow.db");
      if (!entry || !entry.id) break;

      const remoteMs = remoteUpdatedMs(entry);
      // Only the first pass can compare file times: restoring stamps the local
      // file with "now", so afterwards its mtime says nothing about how old the
      // copy is. The second pass therefore compares the remote stamp with the
      // copy already restored, so the final flush of the outgoing container
      // (uploaded during the settle delay) still wins over a stale restore.
      const localMs =
        result.restored || !fs.existsSync(DB_PATH) ? 0 : fs.statSync(DB_PATH).mtimeMs;
      const remoteIsNewer = result.restored ? remoteMs > restoredRemoteMs : localMs <= remoteMs;
      if (!remoteIsNewer) {
        log(
          result.restored
            ? "the mirror did not advance during the settle delay; keeping the restored copy"
            : "local database is newer than the mirror; keeping it"
        );
        break;
      }
      result = await applyRemoteDatabase(entry);
      restoredRemoteMs = remoteMs;
      if (attempt === 0 && settleMs > 0) await new Promise((r) => setTimeout(r, settleMs));
      else break;
    }

    if (!result.restored) {
      log("no newer remote database to restore; starting from the local database (seeded if empty)");
    }
    return result;
  } catch (err) {
    state.blocked = true;
    state.restoreOk = false;
    state.lastError = err.message;
    warn(`RESTORE FAILED: ${err.message}`);
    warn("mirroring is now disabled for this instance so the remote copy is never overwritten");
    return { restored: false, reason: err.message };
  }
}

let inFlight = null;

/** One checkpoint + upload pass. */
async function snapshotOnce(reason) {
  try {
    const { db } = await import("./db.js");
    const students = db.prepare("SELECT COUNT(*) AS n FROM students").get().n;
    if (!students) {
      warn("refusing to mirror an empty database; the remote snapshot was left untouched");
      return { skipped: true, reason: "empty" };
    }
    ensureDirs();
    const tmp = path.join(SNAPSHOT_DIR, `checkpoint-${process.pid}.db`);
    try {
      fs.rmSync(tmp, { force: true });
      db.exec(`VACUUM INTO '${tmp.replace(/'/g, "''")}'`);
      const bytes = fs.readFileSync(tmp);
      await uploadObject(DB_OBJECT, bytes, "application/vnd.sqlite3");
      state.lastUploadAt = Date.now();
      state.uploads += 1;
      state.lastError = null;

      if (Date.now() - state.lastHistoryAt > HISTORY_INTERVAL_MS) {
        const stamp = new Date().toISOString().replace(/[-:]/g, "").replace(/\..+/, "Z");
        await uploadObject(`${HISTORY_PREFIX}campusflow-${stamp}.db`, bytes, "application/vnd.sqlite3");
        state.lastHistoryAt = Date.now();
        await pruneHistory();
      }
      return { ok: true, bytes: bytes.length, reason };
    } finally {
      fs.rmSync(tmp, { force: true });
    }
  } catch (err) {
    state.lastError = err.message;
    warn(`snapshot failed: ${err.message}`);
    return { ok: false, error: err.message };
  }
}

/**
 * Checkpoint the open database and upload it. Refuses to upload an empty
 * database so a fresh container can never replace real records with seeds.
 *
 * Requests that arrive during an upload are not served by the copy already
 * running (it was checkpointed before their writes landed); they set a pending
 * flag so the newest committed state is uploaded in a further pass. Without
 * this, a write acknowledged while a checkpoint was uploading — including the
 * last one before a restart — never reached the mirror.
 */
export function snapshotDatabase(reason = "scheduled") {
  if (!durabilityEnabled || state.blocked) return Promise.resolve({ skipped: true, reason: "disabled" });
  if (inFlight) {
    state.pending = true;
    state.pendingReason = reason;
    return inFlight;
  }

  const run = (async () => {
    let result;
    let nextReason = reason;
    let passes = 0;
    do {
      state.pending = false;
      result = await snapshotOnce(nextReason);
      nextReason = state.pendingReason;
      passes += 1;
      // Bounded so a shutdown flush can still finish; anything left over is
      // picked up by the next scheduled checkpoint.
    } while (state.pending && !state.blocked && passes < 5);
    return result;
  })();

  inFlight = run;
  run
    .catch(() => {})
    .then(() => {
      if (inFlight === run) inFlight = null;
    });
  return run;
}

async function pruneHistory() {
  try {
    const entries = await listObjects(HISTORY_PREFIX, KEEP_SNAPSHOTS + 50);
    const snapshots = entries
      .filter((item) => item.name && item.name.startsWith("campusflow-") && item.name.endsWith(".db"))
      .sort((a, b) => remoteUpdatedMs(b) - remoteUpdatedMs(a));
    for (const extra of snapshots.slice(KEEP_SNAPSHOTS)) {
      await removeObject(`${HISTORY_PREFIX}${extra.name}`);
    }
  } catch (err) {
    warn(`history prune skipped: ${err.message}`);
  }
}

let timer = null;

/** Debounced checkpoint, called after a successful write request. */
export function scheduleSnapshot(reason = "write") {
  if (!durabilityEnabled || state.blocked) return;
  if (timer) clearTimeout(timer);
  timer = setTimeout(() => {
    timer = null;
    snapshotDatabase(reason);
  }, DEBOUNCE_MS);
  if (typeof timer.unref === "function") timer.unref();
}

export async function flushBeforeExit() {
  if (timer) {
    clearTimeout(timer);
    timer = null;
  }
  if (!durabilityEnabled || state.blocked) return;
  await snapshotDatabase("shutdown");
}

/* ------------------------------------------------------------------ */
/* Uploaded files                                                      */
/* ------------------------------------------------------------------ */

const UPLOAD_OBJECT_PREFIX = "uploads/";

export async function persistUpload(storedName, buffer, mimeType) {
  const local = path.join(UPLOADS_DIR, storedName);
  ensureDirs();
  fs.writeFileSync(local, buffer);
  if (!durabilityEnabled || state.blocked) {
    throw new Error("durable file storage is not configured, so this upload would not survive a restart.");
  }
  await uploadObject(`${UPLOAD_OBJECT_PREFIX}${storedName}`, buffer, mimeType || "application/octet-stream");
  return local;
}

export async function readUpload(storedName) {
  const local = path.join(UPLOADS_DIR, storedName);
  if (fs.existsSync(local)) return fs.readFileSync(local);
  if (!durabilityEnabled) return null;
  const bytes = await downloadObject(`${UPLOAD_OBJECT_PREFIX}${storedName}`);
  if (!bytes) return null;
  try {
    ensureDirs();
    fs.writeFileSync(local, bytes);
  } catch {
    /* caching is best effort */
  }
  return bytes;
}

export async function deleteUpload(storedName) {
  fs.rmSync(path.join(UPLOADS_DIR, storedName), { force: true });
  if (!durabilityEnabled) return;
  await removeObject(`${UPLOAD_OBJECT_PREFIX}${storedName}`);
}
