import { DatabaseSync } from "node:sqlite";
import { DATA_DIR, DB_PATH, ROOT, ensureDirs } from "./paths.js";

export { DATA_DIR, DB_PATH, ROOT };
ensureDirs();

export const db = new DatabaseSync(DB_PATH);

// Phase 1: Core tables

// Single process writer: WAL keeps readers unblocked while a checkpoint or a
// VACUUM INTO mirror snapshot runs, and busy_timeout rides out short locks.
db.exec("PRAGMA journal_mode = WAL");
db.exec("PRAGMA foreign_keys = ON");
db.exec("PRAGMA busy_timeout = 5000");

db.exec(`CREATE TABLE IF NOT EXISTS settings (key TEXT PRIMARY KEY, value TEXT NOT NULL)`);

db.exec(`CREATE TABLE IF NOT EXISTS students (student_no TEXT PRIMARY KEY, full_name TEXT NOT NULL, program TEXT, year_level TEXT, section TEXT, email TEXT, created_at TEXT NOT NULL, updated_at TEXT NOT NULL)`);

db.exec(`CREATE TABLE IF NOT EXISTS users (id INTEGER PRIMARY KEY AUTOINCREMENT, username TEXT NOT NULL UNIQUE COLLATE NOCASE, role TEXT NOT NULL CHECK (role IN ('student', 'registrar', 'custodian', 'admin')), full_name TEXT NOT NULL, email TEXT, password_hash TEXT NOT NULL, avatar TEXT, student_no TEXT REFERENCES students(student_no) ON DELETE CASCADE, created_at TEXT NOT NULL, updated_at TEXT NOT NULL)`);

db.exec(`CREATE TABLE IF NOT EXISTS sessions (token_hash TEXT PRIMARY KEY, user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE, created_at TEXT NOT NULL, expires_at TEXT NOT NULL)`);

db.exec(`CREATE TABLE IF NOT EXISTS documents (id INTEGER PRIMARY KEY AUTOINCREMENT, student_no TEXT NOT NULL REFERENCES students(student_no) ON DELETE CASCADE, doc_type TEXT NOT NULL, status TEXT NOT NULL DEFAULT 'requested' CHECK (status IN ('requested', 'processing', 'ready', 'claimed', 'cancelled')), date_requested TEXT, date_ready TEXT, estimated_completion_date TEXT, estimated_completion_note TEXT, remarks TEXT, encoded_by TEXT NOT NULL, updated_by TEXT, created_at TEXT NOT NULL, updated_at TEXT NOT NULL)`);

db.exec(`CREATE TABLE IF NOT EXISTS uniform_orders (id INTEGER PRIMARY KEY AUTOINCREMENT, student_no TEXT NOT NULL REFERENCES students(student_no) ON DELETE CASCADE, category TEXT NOT NULL CHECK (category IN ('PE', 'General', 'Nursing')), item TEXT, size TEXT, quantity INTEGER NOT NULL DEFAULT 1, status TEXT NOT NULL DEFAULT 'ordered' CHECK (status IN ('ordered', 'ready', 'claimed', 'cancelled')), tailoring_status TEXT CHECK (tailoring_status IN ('queued', 'sewing', 'finished')), date_ordered TEXT NOT NULL, time_ordered TEXT, remarks TEXT, inventory_deducted INTEGER NOT NULL DEFAULT 0, encoded_by TEXT NOT NULL, updated_by TEXT, created_at TEXT NOT NULL, updated_at TEXT NOT NULL)`);

db.exec(`CREATE TABLE IF NOT EXISTS pe_inventory (item TEXT NOT NULL CHECK (item IN ('Pants', 'Shirt')), size TEXT NOT NULL, quantity INTEGER NOT NULL DEFAULT 0 CHECK (quantity >= 0), PRIMARY KEY (item, size))`);

db.exec(`CREATE TABLE IF NOT EXISTS activity_log (id INTEGER PRIMARY KEY AUTOINCREMENT, actor TEXT NOT NULL, action TEXT NOT NULL, entity TEXT NOT NULL, entity_id TEXT, detail TEXT, created_at TEXT NOT NULL)`);

// Every status move is also stored here, so staff can undo a wrong click. The
// audit row points at its undo row through activity_log.undo_id.
db.exec(`CREATE TABLE IF NOT EXISTS status_changes (id INTEGER PRIMARY KEY AUTOINCREMENT, entity TEXT NOT NULL, entity_id TEXT NOT NULL, student_no TEXT NOT NULL, from_status TEXT NOT NULL, to_status TEXT NOT NULL, actor TEXT NOT NULL, undone_at TEXT, created_at TEXT NOT NULL)`);

db.exec(`CREATE INDEX IF NOT EXISTS idx_status_changes_entity ON status_changes(entity, entity_id)`);

// Phase 1: request timeline

db.exec(`CREATE TABLE IF NOT EXISTS request_timeline (id INTEGER PRIMARY KEY AUTOINCREMENT, entity TEXT NOT NULL, entity_id TEXT NOT NULL, student_no TEXT NOT NULL, event_type TEXT NOT NULL, title TEXT NOT NULL, description TEXT, actor TEXT, created_at TEXT NOT NULL)`);

db.exec(`CREATE INDEX IF NOT EXISTS idx_request_timeline_entity ON request_timeline(entity, entity_id)`);
db.exec(`CREATE INDEX IF NOT EXISTS idx_request_timeline_student ON request_timeline(student_no)`);

// Phase 1: notifications

db.exec(`CREATE TABLE IF NOT EXISTS notifications (id INTEGER PRIMARY KEY AUTOINCREMENT, user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE, title TEXT NOT NULL, message TEXT NOT NULL, type TEXT NOT NULL DEFAULT 'info', entity TEXT, entity_id TEXT, read_at TEXT, created_at TEXT NOT NULL)`);

db.exec(`CREATE INDEX IF NOT EXISTS idx_notifications_user ON notifications(user_id)`);
db.exec(`CREATE INDEX IF NOT EXISTS idx_notifications_read ON notifications(read_at)`);

// Phase 1: document requirements

db.exec(`CREATE TABLE IF NOT EXISTS document_requirements (id INTEGER PRIMARY KEY AUTOINCREMENT, doc_type TEXT NOT NULL, requirement TEXT NOT NULL, required INTEGER NOT NULL DEFAULT 1, sort_order INTEGER NOT NULL DEFAULT 0, created_at TEXT NOT NULL)`);

db.exec(`CREATE INDEX IF NOT EXISTS idx_document_requirements_doc_type ON document_requirements(doc_type)`);

// Phase 1: file uploads

db.exec(`CREATE TABLE IF NOT EXISTS file_uploads (id INTEGER PRIMARY KEY AUTOINCREMENT, student_no TEXT NOT NULL REFERENCES students(student_no) ON DELETE CASCADE, document_id INTEGER REFERENCES documents(id) ON DELETE SET NULL, requirement_id INTEGER REFERENCES document_requirements(id) ON DELETE SET NULL, original_name TEXT NOT NULL, stored_name TEXT NOT NULL, mime_type TEXT NOT NULL, size_bytes INTEGER NOT NULL, uploaded_by TEXT NOT NULL, created_at TEXT NOT NULL)`);

db.exec(`CREATE INDEX IF NOT EXISTS idx_file_uploads_student ON file_uploads(student_no)`);
db.exec(`CREATE INDEX IF NOT EXISTS idx_file_uploads_document ON file_uploads(document_id)`);

// Phase 2: New tables

db.exec(`CREATE TABLE IF NOT EXISTS qr_tokens (id INTEGER PRIMARY KEY AUTOINCREMENT, token_hash TEXT NOT NULL UNIQUE, entity_type TEXT NOT NULL, entity_id INTEGER NOT NULL, student_no TEXT NOT NULL, office TEXT NOT NULL DEFAULT 'Registrar''s Office', expires_at TEXT NOT NULL, used_at TEXT, created_at TEXT NOT NULL, created_by TEXT NOT NULL)`);

// Phase 12: `token_hash` is declared UNIQUE, so SQLite already maintains a
// unique index (sqlite_autoindex_qr_tokens_1) on exactly that column. The extra
// idx_qr_tokens_hash index was a second copy of the same lookup structure.
db.exec(`DROP INDEX IF EXISTS idx_qr_tokens_hash`);
db.exec(`CREATE INDEX IF NOT EXISTS idx_qr_tokens_entity ON qr_tokens(entity_type, entity_id)`);
db.exec(`CREATE INDEX IF NOT EXISTS idx_qr_tokens_student ON qr_tokens(student_no)`);

db.exec(`CREATE TABLE IF NOT EXISTS claim_receipts (id INTEGER PRIMARY KEY AUTOINCREMENT, request_id INTEGER NOT NULL, student_no TEXT NOT NULL, entity_type TEXT NOT NULL, entity_id INTEGER NOT NULL, receipt_number TEXT NOT NULL UNIQUE, item_description TEXT NOT NULL, office TEXT NOT NULL DEFAULT 'Registrar''s Office', released_to TEXT NOT NULL, released_by TEXT NOT NULL, released_at TEXT NOT NULL, created_at TEXT NOT NULL)`);

// Phase 12: `receipt_number` is declared UNIQUE, so its unique index already
// covers this lookup; idx_claim_receipts_number was a duplicate.
db.exec(`DROP INDEX IF EXISTS idx_claim_receipts_number`);
db.exec(`CREATE INDEX IF NOT EXISTS idx_claim_receipts_request ON claim_receipts(request_id)`);

// Pickup appointments were never built (no route and no page used them), so the
// table is gone. The drop for older databases is further down with the columns.

db.exec(`CREATE TABLE IF NOT EXISTS representative_auths (id INTEGER PRIMARY KEY AUTOINCREMENT, student_no TEXT NOT NULL, representative_name TEXT NOT NULL, representative_id_number TEXT, document_authorization TEXT, id_authorization TEXT, status TEXT NOT NULL DEFAULT 'pending', approved_by TEXT, approved_at TEXT, notes TEXT, created_at TEXT NOT NULL, updated_at TEXT)`);

db.exec(`CREATE INDEX IF NOT EXISTS idx_representative_auths_student ON representative_auths(student_no)`);

/* ------------------------------------------------------------------ */
/* Phase 12: transactions and entity-id normalisation                  */
/* ------------------------------------------------------------------ */

let transactionDepth = 0;

/**
 * Run `fn` inside a single SQLite transaction. Nested calls use savepoints, so
 * helpers that manage their own atomicity can be composed safely. Any throw
 * rolls the whole unit of work back and is re-thrown for the route to report.
 *
 * The callback must be synchronous: node:sqlite is synchronous, and awaiting
 * inside a transaction would let other requests interleave with it.
 */
export function transaction(fn) {
  const depth = transactionDepth;
  const savepoint = `phase12_sp_${depth}`;
  if (depth === 0) db.exec("BEGIN IMMEDIATE");
  else db.exec(`SAVEPOINT ${savepoint}`);
  transactionDepth = depth + 1;
  try {
    const result = fn();
    if (depth === 0) db.exec("COMMIT");
    else db.exec(`RELEASE ${savepoint}`);
    return result;
  } catch (err) {
    try {
      if (depth === 0) db.exec("ROLLBACK");
      else {
        db.exec(`ROLLBACK TO ${savepoint}`);
        db.exec(`RELEASE ${savepoint}`);
      }
    } catch {
      /* the transaction was already rolled back by SQLite */
    }
    throw err;
  } finally {
    transactionDepth = depth;
  }
}

/**
 * Canonical form of every `entity_id` we store: an integer id is written as
 * "16", never "16.0" or 16. Non-numeric ids (inventory keys such as
 * "Pants M", student numbers, usernames) are trimmed and kept as they are.
 */
export function normalizeEntityId(value) {
  if (value === null || value === undefined) return null;
  if (typeof value === "number") {
    return Number.isFinite(value) ? String(Math.trunc(value)) : null;
  }
  const raw = String(value).trim();
  if (!raw) return null;
  const numeric = raw.match(/^([+-]?\d+)(?:\.0+)?$/);
  if (numeric) return String(Number.parseInt(numeric[1], 10));
  return raw;
}

/**
 * Rewrite legacy `"16.0"` entity ids in place so old timeline, notification and
 * audit rows stay reachable. Idempotent: only values that change are written.
 */
export function normalizeLegacyEntityIds() {
  let repaired = 0;
  transaction(() => {
    for (const table of ["request_timeline", "notifications", "activity_log"]) {
      const rows = db.prepare(`SELECT id, entity_id FROM ${table} WHERE entity_id LIKE '%.%'`).all();
      const update = db.prepare(`UPDATE ${table} SET entity_id = ? WHERE id = ?`);
      for (const row of rows) {
        const canonical = normalizeEntityId(row.entity_id);
        if (canonical !== null && canonical !== row.entity_id) {
          update.run(canonical, row.id);
          repaired += 1;
        }
      }
    }
  });
  return repaired;
}

const repairedEntityIds = normalizeLegacyEntityIds();
if (repairedEntityIds > 0) {
  console.log(`[db] normalised ${repairedEntityIds} legacy entity_id value(s)`);
}

// Column additions to existing tables

const docColumns = db.prepare("PRAGMA table_info(documents)").all().map((c) => c.name);
if (!docColumns.includes("qr_token")) {
  db.exec("ALTER TABLE documents ADD COLUMN qr_token TEXT;");
}
if (!docColumns.includes("estimated_completion_date")) {
  db.exec("ALTER TABLE documents ADD COLUMN estimated_completion_date TEXT;");
}
if (!docColumns.includes("estimated_completion_note")) {
  db.exec("ALTER TABLE documents ADD COLUMN estimated_completion_note TEXT;");
}

const activityColumns = db.prepare("PRAGMA table_info(activity_log)").all().map((c) => c.name);
if (!activityColumns.includes("undo_id")) {
  db.exec("ALTER TABLE activity_log ADD COLUMN undo_id INTEGER;");
}

// One reminder per ready record, so a daily job never mails the same student twice.
for (const table of ["documents", "uniform_orders"]) {
  const columns = db.prepare(`PRAGMA table_info(${table})`).all().map((c) => c.name);
  if (!columns.includes("reminder_sent_at")) {
    db.exec(`ALTER TABLE ${table} ADD COLUMN reminder_sent_at TEXT;`);
  }
}

const uniformColumns = db.prepare("PRAGMA table_info(uniform_orders)").all().map((c) => c.name);
if (!uniformColumns.includes("qr_token")) {
  db.exec("ALTER TABLE uniform_orders ADD COLUMN qr_token TEXT;");
}
if (!uniformColumns.includes("quantity")) {
  db.exec("ALTER TABLE uniform_orders ADD COLUMN quantity INTEGER NOT NULL DEFAULT 1;");
}

// Phase 13: remove the unused pickup-appointment schema from databases made
// before this change. If SQLite refuses to drop a column, the table is still
// gone and only a harmless unused column remains.
try {
  db.exec("DROP TABLE IF EXISTS pickup_appointments");
  for (const table of ["documents", "uniform_orders"]) {
    const columns = db.prepare(`PRAGMA table_info(${table})`).all().map((c) => c.name);
    if (columns.includes("pickup_appointment_id")) {
      db.exec(`ALTER TABLE ${table} DROP COLUMN pickup_appointment_id`);
    }
  }
} catch (error) {
  console.warn(`[db] could not remove the pickup appointment schema: ${error.message}`);
}

// Seed initial document requirements if table is empty

const reqCount = db.prepare("SELECT COUNT(*) AS n FROM document_requirements").get().n;
if (reqCount === 0) {
  const defaultRequirements = [
    ["COR", "Valid student ID", 1, 1],
    ["COR", "Registrar approval signature", 1, 2],
    ["COR", "Reason for request (remarks)", 1, 3],
    ["COG", "Valid student ID", 1, 1],
    ["COG", "No disciplinary record", 1, 2],
    ["COG", "Registrar approval signature", 1, 3],
    ["TOR", "Valid student ID", 1, 1],
    ["TOR", "Program coordinator signature", 1, 2],
    ["TOR", "Transcript request form", 1, 3],
    ["Certification", "Valid student ID", 1, 1],
    ["Certification", "Enrollment verification", 1, 2],
    ["Certification", "Registrar approval signature", 1, 3],
    ["Other", "Valid student ID", 1, 1],
    ["Other", "Request type specified in remarks", 1, 2],
  ];
  const insert = db.prepare(`INSERT INTO document_requirements (doc_type, requirement, required, sort_order, created_at) VALUES (?, ?, ?, ?, ?)`);
  for (const [docType, req, required, sortOrder] of defaultRequirements) {
    insert.run(docType, req, required, sortOrder, new Date().toISOString());
  }
}

// Older PE inventory split

{
  const columns = db.prepare("PRAGMA table_info(pe_inventory)").all();
  if (columns.length > 0 && !columns.some((column) => column.name === "item") && columns.length > 0) {
    const legacy = db.prepare("SELECT size, quantity FROM pe_inventory").all();
    db.exec("DROP TABLE pe_inventory");
    db.exec("CREATE TABLE IF NOT EXISTS pe_inventory (item TEXT NOT NULL CHECK (item IN ('Pants', 'Shirt')), size TEXT NOT NULL, quantity INTEGER NOT NULL DEFAULT 0 CHECK (quantity >= 0), PRIMARY KEY (item, size))");
    const insert = db.prepare(`INSERT INTO pe_inventory (item, size, quantity) VALUES (?, ?, ?) ON CONFLICT(item, size) DO UPDATE SET quantity = excluded.quantity`);
    for (const row of legacy) {
      insert.run("Pants", row.size, row.quantity);
      insert.run("Shirt", row.size, row.quantity);
    }
  }
}

export function getSetting(key, fallback = null) {
  const row = db.prepare("SELECT value FROM settings WHERE key = ?").get(key);
  return row ? row.value : fallback;
}

export function setSetting(key, value) {
  db.prepare(`INSERT INTO settings (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value`).run(key, String(value));
}

export function getSettings() {
  const out = {};
  for (const row of db.prepare("SELECT key, value FROM settings").all()) out[row.key] = row.value;
  return out;
}

export function logActivity({ actor, action, entity, entityId = null, detail = null, undoId = null }) {
  db.prepare(`INSERT INTO activity_log (actor, action, entity, entity_id, detail, undo_id, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)`).run(
    actor,
    action,
    entity,
    normalizeEntityId(entityId),
    detail,
    undoId,
    new Date().toISOString()
  );
}

/** Store one status move and return its row, so the audit entry can undo it. */
export function recordStatusChange({ entity, entityId, studentNo, fromStatus, toStatus, actor }) {
  const info = db
    .prepare(
      `INSERT INTO status_changes (entity, entity_id, student_no, from_status, to_status, actor, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?)`
    )
    .run(entity, normalizeEntityId(entityId), studentNo, fromStatus, toStatus, actor, new Date().toISOString());
  return db.prepare("SELECT * FROM status_changes WHERE id = ?").get(info.lastInsertRowid);
}

/* ---------- Phase 1 CRUD helpers ---------- */

export function logTimelineEvent({ entity, entityId, studentNo, eventType, title, description, actor }) {
  db.prepare(`INSERT INTO request_timeline (entity, entity_id, student_no, event_type, title, description, actor, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)`).run(entity, normalizeEntityId(entityId), studentNo, eventType, title, description, actor, new Date().toISOString());
}

export function getTimelineEvents({ entity, entityId, studentNo }) {
  const where = [];
  const params = [];
  if (studentNo) {
    where.push("student_no = ?");
    params.push(studentNo);
  }
  if (entity) {
    where.push("entity = ?");
    params.push(entity);
  }
  if (entityId !== null && entityId !== undefined && entityId !== "") {
    const canonical = normalizeEntityId(entityId);
    if (canonical !== null && /^-?\d+$/.test(canonical)) {
      // Match the canonical id and, defensively, a legacy "16.0" row that a
      // previous write managed to store (the boot migration repairs those).
      where.push("(entity_id = ? OR entity_id = ?)");
      params.push(canonical, `${canonical}.0`);
    } else {
      where.push("entity_id = ?");
      params.push(canonical ?? String(entityId));
    }
  }
  const clause = where.length ? `WHERE ${where.join(" AND ")}` : "";
  return db.prepare(`SELECT * FROM request_timeline ${clause} ORDER BY created_at DESC, id DESC`).all(...params);
}

export function getUnreadNotifications(userId) {
  return db.prepare(`SELECT * FROM notifications WHERE user_id = ? AND read_at IS NULL ORDER BY created_at DESC`).all(userId);
}

export function markNotificationRead(notificationId) {
  db.prepare("UPDATE notifications SET read_at = ? WHERE id = ?").run(new Date().toISOString(), notificationId);
}

export function markAllNotificationsRead(userId) {
  db.prepare("UPDATE notifications SET read_at = ? WHERE user_id = ? AND read_at IS NULL").run(new Date().toISOString(), userId);
}

export function createNotification({ userId, title, message, type = "info", entity, entityId }) {
  db.prepare(`INSERT INTO notifications (user_id, title, message, type, entity, entity_id, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)`).run(userId, title, message, type, entity, normalizeEntityId(entityId), new Date().toISOString());
}

export function getDocumentRequirements(docType) {
  return db.prepare(`SELECT * FROM document_requirements WHERE doc_type = ? ORDER BY sort_order, id`).all(docType);
}

export function getDocumentRequirementStatus(documentId) {
  const rows = db.prepare(`SELECT dr.requirement, fu.stored_name IS NOT NULL AS uploaded FROM document_requirements dr LEFT JOIN file_uploads fu ON fu.requirement_id = dr.id AND fu.document_id = ? WHERE dr.doc_type = (SELECT doc_type FROM documents WHERE id = ?)`).all(documentId, documentId);
  return rows;
}

export function uploadFile({ studentNo, documentId, requirementId, originalName, storedName, mimeType, sizeBytes, uploadedBy }) {
  db.prepare(`INSERT INTO file_uploads (student_no, document_id, requirement_id, original_name, stored_name, mime_type, size_bytes, uploaded_by, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`).run(studentNo, documentId, requirementId, originalName, storedName, mimeType, sizeBytes, uploadedBy, new Date().toISOString());
}

/* Seed default PE inventory rows if table is empty and data dir has seed data */
{
  const peCount = db.prepare("SELECT COUNT(*) AS n FROM pe_inventory").get().n;
  if (peCount === 0) {
    const insert = db.prepare(`INSERT INTO pe_inventory (item, size, quantity) VALUES (?, ?, ?)`);
    const pantsSizes = ["S", "M", "L", "XL", "2XL", "3XL"];
    const shirtSizes = ["XS", "S", "M", "L", "XL", "2XL", "3XL"];
    for (const size of pantsSizes) insert.run("Pants", size, 0);
    for (const size of shirtSizes) insert.run("Shirt", size, 0);
  }
}
