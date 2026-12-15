/**
 * Durable storage for uploaded files.
 *
 * Records now live in PostgreSQL, so the database needs no mirror. Uploaded
 * documents and photos are still kept in a private Supabase Storage bucket so
 * a container restart does not lose them:
 *
 *   - uploads are written to the local uploads directory and the bucket
 *   - downloads read local disk first, then fall back to the bucket
 *
 * Environment:
 *   SUPABASE_URL                 https://<project-ref>.supabase.co
 *   SUPABASE_SERVICE_ROLE_KEY    service-role key (server side only)
 *   SUPABASE_BUCKET              bucket name, default "campusflow"
 *   DB_MIRROR_DISABLED=1         run without the bucket (local development)
 */
import fs from "node:fs";
import path from "node:path";
import { ROOT, UPLOADS_DIR, ensureDirs } from "./paths.js";

const SUPABASE_URL = (process.env.SUPABASE_URL || "").replace(/\/+$/, "");
const SERVICE_KEY = process.env.SUPABASE_SERVICE_ROLE_KEY || "";
const BUCKET = process.env.SUPABASE_BUCKET || "campusflow";

export const durabilityEnabled =
  Boolean(SUPABASE_URL && SERVICE_KEY) && process.env.DB_MIRROR_DISABLED !== "1";

export function durabilityStatus() {
  return {
    enabled: durabilityEnabled,
    bucket: durabilityEnabled ? BUCKET : null,
    uploadsDir: path.relative(ROOT, UPLOADS_DIR),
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
  return fetch(`${SUPABASE_URL}/storage/v1${pathname}`, {
    ...init,
    headers: authHeaders(init.headers),
  });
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

/* ------------------------------------------------------------------ */
/* Uploaded files                                                      */
/* ------------------------------------------------------------------ */

const UPLOAD_OBJECT_PREFIX = "uploads/";

export async function persistUpload(storedName, buffer, mimeType) {
  const local = path.join(UPLOADS_DIR, storedName);
  ensureDirs();
  fs.writeFileSync(local, buffer);
  if (!durabilityEnabled) {
    // Local mode (a laptop with no bucket configured): the file stays in the
    // project's data/uploads folder, which is all a single machine needs.
    warn(`saved ${storedName} on this machine only (no bucket configured)`);
    return local;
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

export async function flushBeforeExit() {
  // Records live in PostgreSQL now, so there is nothing to checkpoint on exit.
  return;
}
