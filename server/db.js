import { db, databaseTarget } from "./pg.js";

export { db };
export { DATA_DIR, DB_PATH, ROOT } from "./paths.js";


/* ------------------------------------------------------------------ */
/* MySQL schema                                                        */
/* ------------------------------------------------------------------ */

const SCHEMA = `
CREATE TABLE IF NOT EXISTS settings (
  key VARCHAR(255) PRIMARY KEY,
  value TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS students (
  student_no VARCHAR(64) PRIMARY KEY,
  full_name TEXT NOT NULL,
  program TEXT,
  year_level TEXT,
  section TEXT,
  email TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS users (
  id INT AUTO_INCREMENT PRIMARY KEY,
  username VARCHAR(255) NOT NULL UNIQUE,
  role TEXT NOT NULL CHECK (role IN ('student', 'registrar', 'custodian', 'admin')),
  full_name TEXT NOT NULL,
  email TEXT,
  password_hash TEXT NOT NULL,
  avatar TEXT,
  student_no VARCHAR(64) REFERENCES students(student_no) ON UPDATE CASCADE ON DELETE CASCADE,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);


CREATE TABLE IF NOT EXISTS sessions (
  token_hash VARCHAR(255) PRIMARY KEY,
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  created_at TEXT NOT NULL,
  expires_at TEXT NOT NULL
);

-- Every profile photo ever uploaded, one row per upload. The newest row per
-- user is marked is_current = 1; older rows are kept as history.
CREATE TABLE IF NOT EXISTS profile_pictures (
  id INT AUTO_INCREMENT PRIMARY KEY,
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  student_no VARCHAR(64) REFERENCES students(student_no) ON UPDATE CASCADE ON DELETE CASCADE,
  image_data TEXT NOT NULL,
  mime_type TEXT NOT NULL,
  size_bytes INTEGER NOT NULL,
  uploaded_by TEXT,
  is_current INTEGER NOT NULL DEFAULT 1,
  created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS documents (
  id INT AUTO_INCREMENT PRIMARY KEY,
  student_no VARCHAR(64) NOT NULL REFERENCES students(student_no) ON UPDATE CASCADE ON DELETE CASCADE,
  doc_type TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'requested' CHECK (status IN ('requested', 'processing', 'ready', 'claimed', 'cancelled')),
  date_requested TEXT,
  date_ready TEXT,
  estimated_completion_date TEXT,
  estimated_completion_note TEXT,
  remarks TEXT,
  encoded_by TEXT NOT NULL,
  updated_by TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  qr_token TEXT,
  reminder_sent_at TEXT,
  pickup_appointment_id INTEGER
);

CREATE TABLE IF NOT EXISTS uniform_orders (
  id INT AUTO_INCREMENT PRIMARY KEY,
  student_no VARCHAR(64) NOT NULL REFERENCES students(student_no) ON UPDATE CASCADE ON DELETE CASCADE,
  category TEXT NOT NULL CHECK (category IN ('PE', 'General', 'Nursing')),
  item TEXT,
  size TEXT,
  quantity INTEGER NOT NULL DEFAULT 1,
  status TEXT NOT NULL DEFAULT 'ordered' CHECK (status IN ('ordered', 'ready', 'claimed', 'cancelled')),
  tailoring_status TEXT CHECK (tailoring_status IN ('queued', 'sewing', 'finished')),
  date_ordered TEXT NOT NULL,
  time_ordered TEXT,
  remarks TEXT,
  inventory_deducted INTEGER NOT NULL DEFAULT 0,
  encoded_by TEXT NOT NULL,
  updated_by TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  qr_token TEXT,
  reminder_sent_at TEXT,
  pickup_appointment_id INTEGER
);

CREATE TABLE IF NOT EXISTS pe_inventory (
  item VARCHAR(16) NOT NULL CHECK (item IN ('Pants', 'Shirt')),
  size VARCHAR(8) NOT NULL,
  quantity INTEGER NOT NULL DEFAULT 0 CHECK (quantity >= 0),
  PRIMARY KEY (item, size)
);

CREATE TABLE IF NOT EXISTS activity_log (
  id INT AUTO_INCREMENT PRIMARY KEY,
  actor TEXT NOT NULL,
  action TEXT NOT NULL,
  entity TEXT NOT NULL,
  entity_id TEXT,
  detail TEXT,
  undo_id INTEGER,
  created_at TEXT NOT NULL
);

-- Every status move is stored here, so staff can undo a wrong click.
CREATE TABLE IF NOT EXISTS status_changes (
  id INT AUTO_INCREMENT PRIMARY KEY,
  entity TEXT NOT NULL,
  entity_id TEXT NOT NULL,
  student_no VARCHAR(64) NOT NULL,
  from_status TEXT NOT NULL,
  to_status TEXT NOT NULL,
  actor TEXT NOT NULL,
  undone_at TEXT,
  created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS request_timeline (
  id INT AUTO_INCREMENT PRIMARY KEY,
  entity TEXT NOT NULL,
  entity_id TEXT NOT NULL,
  student_no VARCHAR(64) NOT NULL,
  event_type TEXT NOT NULL,
  title TEXT NOT NULL,
  description TEXT,
  actor TEXT,
  created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS notifications (
  id INT AUTO_INCREMENT PRIMARY KEY,
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  title TEXT NOT NULL,
  message TEXT NOT NULL,
  type TEXT NOT NULL DEFAULT 'info',
  entity TEXT,
  entity_id TEXT,
  read_at TEXT,
  created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS document_requirements (
  id INT AUTO_INCREMENT PRIMARY KEY,
  doc_type TEXT NOT NULL,
  requirement TEXT NOT NULL,
  required INTEGER NOT NULL DEFAULT 1,
  sort_order INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS file_uploads (
  id INT AUTO_INCREMENT PRIMARY KEY,
  student_no VARCHAR(64) NOT NULL REFERENCES students(student_no) ON UPDATE CASCADE ON DELETE CASCADE,
  document_id INTEGER REFERENCES documents(id) ON DELETE SET NULL,
  requirement_id INTEGER REFERENCES document_requirements(id) ON DELETE SET NULL,
  original_name TEXT NOT NULL,
  stored_name TEXT NOT NULL,
  mime_type TEXT NOT NULL,
  size_bytes INTEGER NOT NULL,
  uploaded_by TEXT NOT NULL,
  created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS qr_tokens (
  id INT AUTO_INCREMENT PRIMARY KEY,
  token_hash VARCHAR(255) NOT NULL UNIQUE,
  entity_type TEXT NOT NULL,
  entity_id INTEGER NOT NULL,
  student_no VARCHAR(64) NOT NULL,
  office TEXT NOT NULL DEFAULT 'Registrar''s Office',
  expires_at TEXT NOT NULL,
  used_at TEXT,
  created_at TEXT NOT NULL,
  created_by TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS claim_receipts (
  id INT AUTO_INCREMENT PRIMARY KEY,
  request_id INTEGER NOT NULL,
  student_no VARCHAR(64) NOT NULL,
  entity_type TEXT NOT NULL,
  entity_id INTEGER NOT NULL,
  receipt_number TEXT NOT NULL UNIQUE,
  item_description TEXT NOT NULL,
  office TEXT NOT NULL DEFAULT 'Registrar''s Office',
  released_to TEXT NOT NULL,
  released_by TEXT NOT NULL,
  released_at TEXT NOT NULL,
  created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS pickup_appointments (
  id INT AUTO_INCREMENT PRIMARY KEY,
  office TEXT NOT NULL DEFAULT 'Registrar''s Office',
  date TEXT NOT NULL,
  time_slot TEXT NOT NULL,
  capacity INTEGER NOT NULL DEFAULT 1,
  booked_until TEXT,
  is_active INTEGER NOT NULL DEFAULT 1,
  created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS representative_auths (
  id INT AUTO_INCREMENT PRIMARY KEY,
  student_no VARCHAR(64) NOT NULL,
  representative_name TEXT NOT NULL,
  representative_id_number TEXT,
  document_authorization TEXT,
  id_authorization TEXT,
  status TEXT NOT NULL DEFAULT 'pending',
  approved_by TEXT,
  approved_at TEXT,
  notes TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT
);
`;

if (!process.env.DATABASE_URL) {
  console.warn(
    "[db] DATABASE_URL is not set. The API needs a MySQL connection string, for example mysql://user:pass@127.0.0.1:3306/campusflow_db"
  );
}

db.exec(SCHEMA);

// Indexes are created separately so a duplicate index on a later boot does
// not abort the whole schema load.
for (const statement of [
  "CREATE INDEX idx_profile_pictures_user ON profile_pictures(user_id)",
  "CREATE INDEX idx_profile_pictures_student ON profile_pictures(student_no)",
  "CREATE INDEX idx_status_changes_entity ON status_changes(entity, entity_id)",
  "CREATE INDEX idx_request_timeline_entity ON request_timeline(entity, entity_id)",
  "CREATE INDEX idx_request_timeline_student ON request_timeline(student_no)",
  "CREATE INDEX idx_notifications_user ON notifications(user_id)",
  "CREATE INDEX idx_notifications_read ON notifications(read_at)",
  "CREATE INDEX idx_document_requirements_doc_type ON document_requirements(doc_type)",
  "CREATE INDEX idx_file_uploads_student ON file_uploads(student_no)",
  "CREATE INDEX idx_file_uploads_document ON file_uploads(document_id)",
  "CREATE INDEX idx_qr_tokens_entity ON qr_tokens(entity_type, entity_id)",
  "CREATE INDEX idx_qr_tokens_student ON qr_tokens(student_no)",
  "CREATE INDEX idx_claim_receipts_request ON claim_receipts(request_id)",
  "CREATE INDEX idx_appointments_date ON pickup_appointments(date, time_slot)",
  "CREATE INDEX idx_representative_auths_student ON representative_auths(student_no)",
]) {
  try {
    db.exec(statement);
  } catch (err) {
    if (!/Duplicate key name|already exists|Duplicate index/i.test(String(err?.message || err))) throw err;
  }
}

// Columns added to databases created by an earlier version of this app.
for (const statement of [
  "ALTER TABLE activity_log ADD COLUMN undo_id INT",
  "ALTER TABLE documents ADD COLUMN reminder_sent_at TEXT",
  "ALTER TABLE uniform_orders ADD COLUMN reminder_sent_at TEXT",
]) {
  try {
    db.exec(statement);
  } catch (err) {
    if (!/Duplicate column|already exists/i.test(String(err?.message || err))) throw err;
  }
}
console.log(`[db] connected to MySQL at ${databaseTarget()}`);

/* ------------------------------------------------------------------ */
/* Transactions                                                        */
/* ------------------------------------------------------------------ */

let transactionDepth = 0;

/**
 * Run `fn` inside a single database transaction. Nested calls use savepoints,
 * so helpers that manage their own atomicity can be composed safely. Any throw
 * rolls the whole unit of work back and is re-thrown for the route to report.
 */
export function transaction(fn) {
  const depth = transactionDepth;
  const savepoint = `phase12_sp_${depth}`;
  if (depth === 0) db.exec("BEGIN");
  else db.exec(`SAVEPOINT ${savepoint}`);
  transactionDepth = depth + 1;
  try {
    const result = fn();
    if (typeof result?.then === "function") {
      throw new Error("transaction() needs a synchronous callback");
    }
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
      /* the transaction was already rolled back by the database */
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

/* ------------------------------------------------------------------ */
/* Default rows                                                        */
/* ------------------------------------------------------------------ */

const reqCount = db.prepare("SELECT COUNT(*) AS n FROM document_requirements").get().n;
if (!reqCount) {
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
  const insert = db.prepare(
    `INSERT INTO document_requirements (doc_type, requirement, required, sort_order, created_at) VALUES (?, ?, ?, ?, ?)`
  );
  for (const [docType, req, required, sortOrder] of defaultRequirements) {
    insert.run(docType, req, required, sortOrder, new Date().toISOString());
  }
}

/* ------------------------------------------------------------------ */
/* Settings and helpers                                                */
/* ------------------------------------------------------------------ */

/**
 * Store one uploaded profile photo in `profile_pictures` and make it the
 * current one. Every upload is kept, so a student's photo history is not lost
 * when the picture is replaced. The picture itself is a data URL
 * ("data:image/png;base64,...").
 */
export function saveProfilePicture({ userId, studentNo = null, dataUrl, uploadedBy = null }) {
  const match = /^data:(image\/[a-z+]+);base64,(.+)$/i.exec(String(dataUrl || ""));
  if (!match) return null;
  const [, mimeType, base64] = match;
  const now = new Date().toISOString();
  return transaction(() => {
    db.prepare("UPDATE profile_pictures SET is_current = 0 WHERE user_id = ?").run(userId);
    const info = db
      .prepare(
        `INSERT INTO profile_pictures (user_id, student_no, image_data, mime_type, size_bytes, uploaded_by, is_current, created_at)
         VALUES (?, ?, ?, ?, ?, ?, 1, ?)`
      )
      .run(
        userId,
        studentNo,
        dataUrl,
        mimeType.toLowerCase(),
        Math.round((base64.length * 3) / 4),
        uploadedBy,
        now
      );
    return Number(info.lastInsertRowid);
  });
}

/** Keep history but stop pointing at a photo that was removed. */
export function clearCurrentProfilePicture(userId) {
  db.prepare("UPDATE profile_pictures SET is_current = 0 WHERE user_id = ? AND is_current = 1").run(userId);
}

export function getProfilePictureCount(studentNo) {
  return db.prepare("SELECT COUNT(*) AS n FROM profile_pictures WHERE student_no = ?").get(studentNo).n;
}

export function getSetting(key, fallback = null) {
  const row = db.prepare("SELECT value FROM settings WHERE key = ?").get(key);
  return row ? row.value : fallback;
}

export function setSetting(key, value) {
  db.prepare(
    `INSERT INTO settings (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value`
  ).run(key, String(value));
}

export function getSettings() {
  const out = {};
  for (const row of db.prepare("SELECT key, value FROM settings").all()) out[row.key] = row.value;
  return out;
}

export function logActivity({ actor, action, entity, entityId = null, detail = null, undoId = null }) {
  db.prepare(
    `INSERT INTO activity_log (actor, action, entity, entity_id, detail, undo_id, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)`
  ).run(actor, action, entity, normalizeEntityId(entityId), detail, undoId, new Date().toISOString());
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
  db.prepare(
    `INSERT INTO request_timeline (entity, entity_id, student_no, event_type, title, description, actor, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)`
  ).run(entity, normalizeEntityId(entityId), studentNo, eventType, title, description, actor, new Date().toISOString());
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
  return db
    .prepare(`SELECT * FROM notifications WHERE user_id = ? AND read_at IS NULL ORDER BY created_at DESC`)
    .all(userId);
}

export function markNotificationRead(notificationId) {
  db.prepare("UPDATE notifications SET read_at = ? WHERE id = ?").run(new Date().toISOString(), notificationId);
}

export function markAllNotificationsRead(userId) {
  db.prepare("UPDATE notifications SET read_at = ? WHERE user_id = ? AND read_at IS NULL").run(
    new Date().toISOString(),
    userId
  );
}

export function createNotification({ userId, title, message, type = "info", entity, entityId }) {
  db.prepare(
    `INSERT INTO notifications (user_id, title, message, type, entity, entity_id, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)`
  ).run(userId, title, message, type, entity, normalizeEntityId(entityId), new Date().toISOString());
}

export function getDocumentRequirements(docType) {
  return db.prepare(`SELECT * FROM document_requirements WHERE doc_type = ? ORDER BY sort_order, id`).all(docType);
}

export function getDocumentRequirementStatus(documentId) {
  return db
    .prepare(
      `SELECT dr.requirement, fu.stored_name IS NOT NULL AS uploaded FROM document_requirements dr LEFT JOIN file_uploads fu ON fu.requirement_id = dr.id AND fu.document_id = ? WHERE dr.doc_type = (SELECT doc_type FROM documents WHERE id = ?)`
    )
    .all(documentId, documentId);
}

export function uploadFile({ studentNo, documentId, requirementId, originalName, storedName, mimeType, sizeBytes, uploadedBy }) {
  db.prepare(
    `INSERT INTO file_uploads (student_no, document_id, requirement_id, original_name, stored_name, mime_type, size_bytes, uploaded_by, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`
  ).run(
    studentNo,
    documentId,
    requirementId,
    originalName,
    storedName,
    mimeType,
    sizeBytes,
    uploadedBy,
    new Date().toISOString()
  );
}

/*
 * Photos saved before `profile_pictures` existed only live in users.avatar.
 * Copy each one in once so every student has a row in the picture table.
 */
{
  const rows = db
    .prepare(
      `SELECT u.id, u.student_no, u.avatar FROM users u
        WHERE u.avatar IS NOT NULL
          AND NOT EXISTS (SELECT 1 FROM profile_pictures p WHERE p.user_id = u.id)`
    )
    .all();
  let copied = 0;
  for (const row of rows) {
    if (saveProfilePicture({ userId: row.id, studentNo: row.student_no, dataUrl: row.avatar, uploadedBy: "System" }))
      copied += 1;
  }
  if (copied > 0) console.log(`[db] copied ${copied} existing profile photo(s) into profile_pictures`);
}

/* P.E. stock starts empty; every size gets one row so the counters can move. */
{
  const peCount = db.prepare("SELECT COUNT(*) AS n FROM pe_inventory").get().n;
  if (!peCount) {
    const insert = db.prepare(`INSERT INTO pe_inventory (item, size, quantity) VALUES (?, ?, ?)`);
    const pantsSizes = ["S", "M", "L", "XL", "2XL", "3XL"];
    const shirtSizes = ["XS", "S", "M", "L", "XL", "2XL", "3XL"];
    for (const size of pantsSizes) insert.run("Pants", size, 0);
    for (const size of shirtSizes) insert.run("Shirt", size, 0);
  }
}
