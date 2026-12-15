import { Router } from "express";
import { createHash, randomBytes } from "node:crypto";
import {
  createNotification,
  db,
  getDocumentRequirements,
  getSetting,
  getSettings,
  getTimelineEvents,
  getUnreadNotifications,
  logActivity,
  logTimelineEvent,
  markAllNotificationsRead,
  markNotificationRead,
  recordStatusChange,
  setSetting,
  transaction,
  uploadFile,
} from "../db.js";
import { persistUpload, readUpload } from "../durable.js";
import { sendReadyNotice } from "../mailer.js";
import { hashPassword } from "../security.js";
import {
  actorName,
  assert,
  dateValue,
  isValidRole,
  looksLikeRealName,
  nowTimeString,
  requireAuth,
  requireRole,
  requireStaff,
  text,
  timeValue,
  todayString,
} from "../util.js";

const router = Router();

export const DOC_TYPES = [
  "COR",
  "COG",
  "TOR",
  "Authentication",
  "Good Moral",
  "Certificate of Enrollment",
  "Certificate of Completion",
  "Other",
];

const DOC_STATUSES = ["requested", "processing", "ready", "claimed", "cancelled"];
const UNIFORM_STATUSES = ["ordered", "ready", "claimed", "cancelled"];
const CATEGORIES = ["PE", "General", "Nursing"];
const TAILORING_STATUSES = ["queued", "sewing", "finished"];

const ALLOWED_UPLOAD_TYPES = {
  "application/pdf": "pdf",
  "image/png": "png",
  "image/jpeg": "jpg",
  "image/webp": "webp",
};
const MAX_UPLOAD_BYTES = 5 * 1024 * 1024;
const asyncRoute = (handler) => (req, res, next) => Promise.resolve(handler(req, res, next)).catch(next);

function fileRow(row) {
  return {
    id: row.id,
    document_id: row.document_id,
    requirement_id: row.requirement_id,
    original_name: row.original_name,
    mime_type: row.mime_type,
    size_bytes: row.size_bytes,
    uploaded_by: row.uploaded_by,
    created_at: row.created_at,
    url: `/api/files/${row.id}`,
  };
}

function canAccessDocumentFiles(user, document) {
  if (user.role === "student") return user.student_no === document.student_no;
  return ["registrar", "custodian", "admin"].includes(user.role);
}

/* ------------------------------------------------------------------ */
/* Timeline & notification helpers                                     */
/* ------------------------------------------------------------------ */

const TIMELINE_EVENT_TYPES = {
  requested: "submitted",
  ordered: "received",
  processing: "processing_started",
  ready: "ready",
  claimed: "claimed",
  cancelled: "cancelled",
};

function logStatusTimeline({ entity, entityId, studentNo, status, title, description = null, actor }) {
  logTimelineEvent({
    entity,
    entityId: String(entityId),
    studentNo,
    eventType: TIMELINE_EVENT_TYPES[status] ?? status,
    title,
    description,
    actor,
  });
}

function notifyStudent(studentNo, { title, message, type = "info", entity = null, entityId = null }) {
  const user = db.prepare("SELECT id FROM users WHERE student_no = ? AND role = 'student'").get(studentNo);
  if (!user) return;
  createNotification({
    userId: user.id,
    title,
    message,
    type,
    entity,
    entityId: entityId === null ? null : String(entityId),
  });
}

// Notify every staff user with the given role (registrar, custodian or admin).
function notifyRole(role, { title, message, type = "info", entity = null, entityId = null }) {
  const users = db.prepare("SELECT id FROM users WHERE role = ?").all(role);
  for (const user of users) {
    createNotification({
      userId: user.id,
      title,
      message,
      type,
      entity,
      entityId: entityId === null ? null : String(entityId),
    });
  }
}

/* A claim slip gives the office a receipt number and proof of who released the
   item. One slip per request: re-claiming the same request keeps the first one. */
function createClaimReceipt({ entityType, requestId, studentNo, itemDescription, office, releasedBy }) {
  const student = db.prepare("SELECT full_name FROM students WHERE student_no = ?").get(studentNo);
  const day = todayString().replace(/-/g, "");
  const prefix = entityType === "document" ? "D" : "U";
  const receiptNumber = `CF-${day}-${prefix}${requestId}`;
  const now = new Date().toISOString();
  db.prepare(
    `INSERT INTO claim_receipts
       (request_id, student_no, entity_type, entity_id, receipt_number, item_description, office, released_to, released_by, released_at, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
     ON CONFLICT(receipt_number) DO NOTHING`
  ).run(
    requestId,
    studentNo,
    entityType,
    requestId,
    receiptNumber,
    itemDescription,
    office,
    student?.full_name || studentNo,
    releasedBy,
    now,
    now
  );
  return db.prepare("SELECT * FROM claim_receipts WHERE receipt_number = ?").get(receiptNumber);
}

/* P.E. Pants and P.E. Shirt are counted separately, each with its own sizes. */
const PE_ITEM_SIZES = {
  Pants: ["S", "M", "L", "XL", "2XL", "3XL"],
  Shirt: ["XS", "S", "M", "L", "XL", "2XL", "3XL"],
};
const PE_ITEM_NAMES = ["Pants", "Shirt"];

function sizeRangeLabel(item) {
  const sizes = PE_ITEM_SIZES[item];
  return `${sizes[0]}–${sizes[sizes.length - 1]}`;
}

function stockRow(item, size) {
  return db.prepare("SELECT * FROM pe_inventory WHERE item = ? AND size = ?").get(item, size);
}

/* Stock moves are conditional single statements, so two callers racing for the
   last piece cannot both succeed: the second UPDATE matches no row and raises a
   409 that rolls the surrounding order transaction back. */
function deductStock(item, size, quantity = 1) {
  const qty = Math.max(1, Number(quantity) || 1);
  const row = db.prepare("SELECT quantity FROM pe_inventory WHERE item = ? AND size = ?").get(item, size);
  const available = row ? Number(row.quantity) : 0;
  assert(available >= qty, 409, `Only ${available} P.E. ${item} size ${size} left in stock.`);
  const info = db
    .prepare("UPDATE pe_inventory SET quantity = quantity - ? WHERE item = ? AND size = ? AND quantity >= ?")
    .run(qty, item, size, qty);
  assert(Number(info.changes) === 1, 409, `No P.E. ${item} size ${size} is left in stock.`);
}

function restockStock(item, size, quantity = 1) {
  const qty = Math.max(1, Number(quantity) || 1);
  const info = db.prepare("UPDATE pe_inventory SET quantity = quantity + ? WHERE item = ? AND size = ?").run(qty, item, size);
  if (Number(info.changes) === 0) {
    db.prepare(
      `INSERT INTO pe_inventory (item, size, quantity) VALUES (?, ?, ?)
       ON CONFLICT(item, size) DO UPDATE SET quantity = quantity + ?`
    ).run(item, size, qty, qty);
  }
}

function inventoryGroups() {
  return PE_ITEM_NAMES.map((item) => {
    const rows = db.prepare("SELECT * FROM pe_inventory WHERE item = ?").all(item);
    const known = PE_ITEM_SIZES[item];
    const sizes = known.map((size) => {
      const row = rows.find((entry) => entry.size === size);
      return { item, size, quantity: row ? row.quantity : 0 };
    });
    for (const row of rows) {
      if (!known.includes(row.size)) sizes.push({ item, size: row.size, quantity: row.quantity });
    }
    return {
      item,
      size_range: sizeRangeLabel(item),
      sizes,
      total: sizes.reduce((sum, entry) => sum + entry.quantity, 0),
    };
  });
}

function lowStockRows() {
  return inventoryGroups().flatMap((group) => group.sizes.filter((entry) => entry.quantity <= 3));
}

/* Claims over the last 30 days give a simple run rate per piece and size. The
   warning is a guide, not a promise: it says how long today's stock lasts at
   that rate. */
function claimRateByPiece(days = 30) {
  const cutoff = new Date(Date.now() - days * 86400000).toISOString().slice(0, 10);
  const rows = db
    .prepare(
      `SELECT item, size, SUM(quantity) AS qty
         FROM uniform_orders
        WHERE category = 'PE' AND status = 'claimed'
          AND LEFT(updated_at, 10) >= ?
        GROUP BY item, size`
    )
    .all(cutoff);
  return new Map(rows.map((row) => [`${row.item}|${row.size}`, Number(row.qty) || 0]));
}

function inventoryForecast(groups) {
  const days = 30;
  const claims = claimRateByPiece(days);
  return groups.map((group) => ({
    ...group,
    sizes: group.sizes.map((entry) => {
      const claimed = claims.get(`${entry.item}|${entry.size}`) || 0;
      const perDay = claimed / days;
      const daysLeft = perDay > 0 ? Math.round((entry.quantity / perDay) * 10) / 10 : null;
      return {
        ...entry,
        claimed_30d: claimed,
        days_left: daysLeft,
        reorder: daysLeft !== null && daysLeft <= 14,
      };
    }),
  }));
}

/* Registrar staff work the document desk and the Property Office works
   uniforms. Each staff payload is scoped to the caller's desk; admin sees both. */
function deskScope(role) {
  if (role === "registrar") return "documents";
  if (role === "custodian") return "uniforms";
  return "all";
}

const STUDENT_COLUMNS = `
  s.*,
  (SELECT COUNT(*) FROM documents d WHERE d.student_no = s.student_no AND d.status = 'ready') AS ready_documents,
  (SELECT COUNT(*) FROM uniform_orders u WHERE u.student_no = s.student_no AND u.status = 'ready') AS ready_uniforms,
  (SELECT COUNT(*) FROM documents d WHERE d.student_no = s.student_no AND d.status IN ('requested', 'processing')) AS pending_documents,
  (SELECT COUNT(*) FROM uniform_orders u WHERE u.student_no = s.student_no AND u.status = 'ordered') AS pending_uniforms,
  EXISTS(SELECT 1 FROM users u WHERE u.student_no = s.student_no) AS has_account,
  (SELECT u.avatar FROM users u WHERE u.student_no = s.student_no LIMIT 1) AS avatar
`;

function findStudent(studentNo) {
  return db.prepare("SELECT * FROM students WHERE student_no = ? COLLATE NOCASE").get(studentNo);
}

function requireStudent(studentNo, user) {
  const student = findStudent(studentNo);
  assert(student, 404, "Student record not found.");
  if (user.role === "student") {
    assert(student.student_no === user.student_no, 403, "You can only view your own records.");
  }
  return student;
}

function getDocuments(studentNo) {
  return db
    .prepare(
      `SELECT d.*, s.full_name, s.program
         FROM documents d
         JOIN students s ON s.student_no = d.student_no
        WHERE d.student_no = ?
        ORDER BY
          CASE d.status WHEN 'ready' THEN 0 WHEN 'processing' THEN 1 WHEN 'requested' THEN 2 ELSE 3 END,
          COALESCE(d.date_requested, '') DESC, d.id DESC`
    )
    .all(studentNo);
}

function getUniforms(studentNo) {
  return db
    .prepare(
      `SELECT u.*, s.full_name, s.program
         FROM uniform_orders u
         JOIN students s ON s.student_no = u.student_no
        WHERE u.student_no = ?
        ORDER BY
          CASE u.status WHEN 'ready' THEN 0 WHEN 'ordered' THEN 1 ELSE 2 END,
          u.date_ordered DESC, u.id DESC`
    )
    .all(studentNo);
}

function accountSummary(studentNo) {
  const user = db
    .prepare("SELECT username, avatar, created_at FROM users WHERE student_no = ?")
    .get(studentNo);
  return user ? { has_account: 1, ...user } : { has_account: 0 };
}

function settingsFor(role) {
  const all = getSettings();
  if (role === "student") {
    const allowed = [
      "school_year",
      "semester",
      "tailoring_open",
      "pickup_note",
      "office_hours",
      "pickup_window_days",
    ];
    return Object.fromEntries(allowed.filter((k) => all[k] !== undefined).map((k) => [k, all[k]]));
  }
  if (role !== "admin") delete all.default_student_password;
  return all;
}

/* How long a ready item is held before staff should follow it up. One number,
   used by the student pages, the printed slip and the reminder job. */
function pickupWindowDays() {
  return Math.max(1, Number(getSetting("pickup_window_days", "30")) || 30);
}

function pickupDeadline(dateValue) {
  const start = Date.parse(dateValue);
  if (!Number.isFinite(start)) return null;
  return new Date(start + pickupWindowDays() * 86_400_000).toISOString().slice(0, 10);
}

function representativesFor(studentNo) {
  return db
    .prepare(
      `SELECT id, student_no, representative_name, representative_id_number, notes, status, created_at
         FROM representative_auths
        WHERE student_no = ? AND status = 'approved'
        ORDER BY id DESC`
    )
    .all(studentNo);
}

/* ------------------------------------------------------------------ */
/* Student overview (student's own home)                               */
/* ------------------------------------------------------------------ */

/* Students see the same per-size counts the Property Office records, so they
   can tell at a glance whether their size is worth ordering right now. */
function studentStockView() {
  return inventoryGroups().map((group) => ({
    item: group.item,
    size_range: group.size_range,
    total_quantity: group.sizes.reduce((sum, entry) => sum + entry.quantity, 0),
    available_count: group.sizes.filter((entry) => entry.quantity > 0).length,
    sizes: group.sizes.map((entry) => ({
      item: entry.item,
      size: entry.size,
      quantity: entry.quantity,
      available: entry.quantity > 0,
      low: entry.quantity > 0 && entry.quantity <= 3,
    })),
  }));
}

router.use(requireAuth);

router.get("/me/overview", (req, res) => {
  assert(req.user.role === "student" && req.user.student_no, 403, "This view is for student accounts.");
  const student = findStudent(req.user.student_no);
  assert(student, 404, "Student record not found.");
  const documents = getDocuments(student.student_no);
  const uniforms = getUniforms(student.student_no);
  const readyDocuments = documents.filter((d) => d.status === "ready");
  const readyUniforms = uniforms.filter((u) => u.status === "ready");
  res.json({
    student,
    documents,
    uniforms,
    account: accountSummary(student.student_no),
    summary: {
      ready_documents: readyDocuments.length,
      ready_uniforms: readyUniforms.length,
      ready_total: readyDocuments.length + readyUniforms.length,
      pending_documents: documents.filter((d) => ["requested", "processing"].includes(d.status)).length,
      pending_uniforms: uniforms.filter((u) => u.status === "ordered").length,
      tailoring: uniforms.filter((u) => u.category !== "PE" && u.status === "ordered").map((u) => ({
        id: u.id,
        category: u.category,
        tailoring_status: u.tailoring_status,
      })),
    },
    pe_stock: studentStockView(),
    representatives: representativesFor(student.student_no),
    pickup_window_days: pickupWindowDays(),
    settings: settingsFor("student"),
  });
});

/* ------------------------------------------------------------------ */
/* Students                                                            */
/* ------------------------------------------------------------------ */

router.get("/students", requireStaff, (req, res) => {
  const q = text(req.query.q, 80);
  const limit = Math.min(Number(req.query.limit) || 60, 200);
  const offset = Math.max(0, Number(req.query.offset) || 0);
  const params = [];
  let where = "";
  if (q) {
    where = "WHERE s.student_no LIKE ? OR s.full_name LIKE ? OR s.program LIKE ?";
    params.push(`%${q}%`, `%${q}%`, `%${q}%`);
  }
  const totalRow = db
    .prepare(`SELECT COUNT(*) AS n FROM students s ${where}`)
    .get(...params);
  const rows = db
    .prepare(
      `SELECT ${STUDENT_COLUMNS}
         FROM students s
         ${where}
        ORDER BY s.full_name
        LIMIT ? OFFSET ?`
    )
    .all(...params, limit, offset);
  const scope = deskScope(req.user.role);
  const scoped = rows.map((row) =>
    scope === "documents"
      ? { ...row, ready_uniforms: 0, pending_uniforms: 0 }
      : scope === "uniforms"
        ? { ...row, ready_documents: 0, pending_documents: 0 }
        : row
  );
  res.json({ students: scoped, total: totalRow?.n ?? scoped.length });
});

router.get("/students/:studentNo", (req, res) => {
  const student = requireStudent(req.params.studentNo, req.user);
  // A student always sees their own mixed record; staff only see their desk.
  const scope = req.user.role === "student" ? "all" : deskScope(req.user.role);
  res.json({
    student,
    documents: scope === "uniforms" ? [] : getDocuments(student.student_no),
    uniforms: scope === "documents" ? [] : getUniforms(student.student_no),
    account: accountSummary(student.student_no),
    representatives: representativesFor(student.student_no),
    can_manage: req.user.role !== "student",
    scope,
  });
});

// The Property Office files a roster entry for a walk-in student who is only
// ordering a uniform; logins stay with the registrar.
router.post("/students", requireRole("registrar", "custodian", "admin"), (req, res) => {
  const studentNo = text(req.body?.student_no, 40);
  const fullName = text(req.body?.full_name, 80);
  assert(studentNo, 400, "Student number is required.");
  assert(/^[A-Za-z0-9-]+$/.test(studentNo), 400, "Student number may only contain letters, numbers and dashes.");
  assert(fullName, 400, "Full name is required.");
  assert(
    looksLikeRealName(fullName),
    400,
    "Enter a real full name with a first name and a last name. Random letters are not accepted."
  );
  assert(!findStudent(studentNo), 409, "A student with that student number already exists.");

  if (req.body?.create_account && req.user.role !== "custodian") {
    const exists = db.prepare("SELECT id FROM users WHERE username = ? COLLATE NOCASE").get(studentNo);
    assert(!exists, 409, "An account with that username already exists.");
    const nameTaken = db.prepare("SELECT id FROM users WHERE full_name = ? COLLATE NOCASE").get(fullName);
    assert(!nameTaken, 409, "An account with that name already exists.");
    const password = String(req.body?.password || getSetting("default_student_password", "Campus123"));
    assert(password.length >= 6, 400, "Default password must be at least 6 characters.");
  }

  const now = new Date().toISOString();
  const email = text(req.body?.email, 120);
  const info = db
    .prepare(
      `INSERT INTO students (student_no, full_name, program, year_level, section, email, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?)`
    )
    .run(
      studentNo,
      fullName,
      text(req.body?.program, 80),
      text(req.body?.year_level, 20),
      text(req.body?.section, 20),
      email,
      now,
      now
    );

  let account = null;
  if (req.body?.create_account && req.user.role !== "custodian") {
    const password = String(req.body?.password || getSetting("default_student_password", "Campus123"));
    db.prepare(
      `INSERT INTO users (username, role, full_name, email, password_hash, avatar, student_no, created_at, updated_at)
       VALUES (?, 'student', ?, ?, ?, NULL, ?, ?, ?)`
    ).run(studentNo, fullName, email, hashPassword(password), studentNo, now, now);
    account = { username: studentNo, has_account: 1 };
  }

  logActivity({
    actor: actorName(req.user),
    action: "added student",
    entity: "student",
    entityId: studentNo,
    detail: fullName,
  });
  const student = db.prepare("SELECT * FROM students WHERE student_no = ?").get(studentNo);
  res.status(201).json({ student, account, id: Number(info.lastInsertRowid) });
});

router.patch("/students/:studentNo", requireRole("registrar", "admin"), (req, res) => {
  const student = requireStudent(req.params.studentNo, req.user);
  const fullName = req.body?.full_name !== undefined ? text(req.body.full_name, 80) : student.full_name;
  assert(fullName, 400, "Full name cannot be empty.");
  assert(
    looksLikeRealName(fullName),
    400,
    "Enter a real full name with a first name and a last name. Random letters are not accepted."
  );
  const email = req.body?.email !== undefined ? text(req.body.email, 120) : student.email;
  if (email) assert(/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email), 400, "Enter a valid email address.");

  // The student number can be corrected after enrollment (typos, or a number
  // assigned by the registrar later), so it is editable rather than fixed.
  const studentNo = req.body?.student_no !== undefined ? text(req.body.student_no, 40) : student.student_no;
  assert(studentNo, 400, "Student number cannot be empty.");
  assert(
    /^[A-Za-z0-9-]+$/.test(studentNo),
    400,
    "Student number may only contain letters, numbers and dashes."
  );
  const renaming = studentNo !== student.student_no;
  if (renaming) {
    assert(!findStudent(studentNo), 409, "A student with that student number already exists.");
    const usernameTaken = db
      .prepare("SELECT id FROM users WHERE username = ? COLLATE NOCASE AND (student_no IS NULL OR student_no <> ?)")
      .get(studentNo, student.student_no);
    assert(!usernameTaken, 409, "Another account already uses that student number as a username.");
  }

  const now = new Date().toISOString();
  db.exec("BEGIN");
  try {
    if (renaming) {
      // Child rows reference students(student_no), so defer the foreign-key
      // checks to COMMIT while every reference is moved to the new number.
      db.exec("PRAGMA defer_foreign_keys = ON");
      db.prepare(
        `UPDATE users
            SET student_no = ?, updated_at = ?,
                username = CASE WHEN role = 'student' AND username = ? COLLATE NOCASE THEN ? ELSE username END
          WHERE student_no = ?`
      ).run(studentNo, now, student.student_no, studentNo, student.student_no);
      db.prepare("UPDATE documents SET student_no = ? WHERE student_no = ?").run(studentNo, student.student_no);
      db.prepare("UPDATE uniform_orders SET student_no = ? WHERE student_no = ?").run(studentNo, student.student_no);
    }
    db.prepare(
      `UPDATE students SET student_no = ?, full_name = ?, program = ?, year_level = ?, section = ?, email = ?, updated_at = ?
        WHERE student_no = ?`
    ).run(
      studentNo,
      fullName,
      req.body?.program !== undefined ? text(req.body.program, 80) : student.program,
      req.body?.year_level !== undefined ? text(req.body.year_level, 20) : student.year_level,
      req.body?.section !== undefined ? text(req.body.section, 20) : student.section,
      email,
      now,
      student.student_no
    );
    db.prepare(
      "UPDATE users SET full_name = ?, email = ?, updated_at = ? WHERE student_no = ?"
    ).run(fullName, email, now, studentNo);
    db.exec("COMMIT");
  } catch (err) {
    db.exec("ROLLBACK");
    throw err;
  }

  logActivity({
    actor: actorName(req.user),
    action: renaming ? "changed student number" : "updated student",
    entity: "student",
    entityId: studentNo,
    detail: renaming ? `${student.student_no} → ${studentNo} · ${fullName}` : fullName,
  });
  res.json({ student: findStudent(studentNo) });
});

router.delete("/students/:studentNo", requireRole("registrar", "custodian", "admin"), (req, res) => {
  const student = requireStudent(req.params.studentNo, req.user);
  // Documents, uniform orders and the student login (plus its sessions) go with
  // the student through ON DELETE CASCADE, so one statement removes the record.
  const counts = db
    .prepare(
      `SELECT (SELECT COUNT(*) FROM documents WHERE student_no = ?) AS documents,
              (SELECT COUNT(*) FROM uniform_orders WHERE student_no = ?) AS uniforms,
              (SELECT COUNT(*) FROM users WHERE student_no = ?) AS logins`
    )
    .get(student.student_no, student.student_no, student.student_no);
  db.prepare("DELETE FROM students WHERE student_no = ?").run(student.student_no);
  logActivity({
    actor: actorName(req.user),
    action: "deleted student",
    entity: "student",
    entityId: student.student_no,
    detail: `${student.full_name} · ${counts.documents} document(s), ${counts.uniforms} uniform order(s), ${counts.logins} login(s)`,
  });
  res.json({
    ok: true,
    removed: {
      student_no: student.student_no,
      documents: Number(counts.documents),
      uniforms: Number(counts.uniforms),
      logins: Number(counts.logins),
    },
  });
});

router.post("/students/:studentNo/account", requireRole("registrar", "admin"), (req, res) => {
  const student = requireStudent(req.params.studentNo, req.user);
  const password = String(req.body?.password || getSetting("default_student_password", "Campus123"));
  assert(password.length >= 6, 400, "Password must be at least 6 characters.");
  const existing = db.prepare("SELECT id FROM users WHERE username = ? COLLATE NOCASE").get(student.student_no);
  const now = new Date().toISOString();
  if (!existing) {
    const nameTaken = db.prepare("SELECT id FROM users WHERE full_name = ? COLLATE NOCASE").get(student.full_name);
    assert(!nameTaken, 409, "An account with that name already exists.");
  }
  if (existing) {
    db.prepare("UPDATE users SET password_hash = ?, updated_at = ? WHERE id = ?").run(
      hashPassword(password),
      now,
      existing.id
    );
    db.prepare("DELETE FROM sessions WHERE user_id = ?").run(existing.id);
  } else {
    db.prepare(
      `INSERT INTO users (username, role, full_name, email, password_hash, avatar, student_no, created_at, updated_at)
       VALUES (?, 'student', ?, ?, ?, NULL, ?, ?, ?)`
    ).run(student.student_no, student.full_name, student.email, hashPassword(password), student.student_no, now, now);
  }
  logActivity({
    actor: actorName(req.user),
    action: existing ? "reset student password" : "created student account",
    entity: "account",
    entityId: student.student_no,
    detail: student.full_name,
  });
  res.json({ ok: true, has_account: 1, username: student.student_no, was_reset: Boolean(existing) });
});

router.post("/students/import", requireRole("registrar", "admin"), (req, res) => {
  const csv = String(req.body?.csv ?? "");
  assert(csv.trim(), 400, "Paste CSV rows or choose a CSV file first.");
  const createAccounts = Boolean(req.body?.create_accounts);
  const defaultPassword = String(req.body?.default_password || getSetting("default_student_password", "Campus123"));
  assert(defaultPassword.length >= 6, 400, "Default password must be at least 6 characters.");

  const rows = parseCsv(csv);
  assert(rows.length > 0, 400, "No data rows were found.");
  assert(rows.length <= 1500, 400, "Please import at most 1,500 students at a time.");

  const errors = [];
  let created = 0;
  let updated = 0;
  let accountsCreated = 0;
  const now = new Date().toISOString();

  db.exec("BEGIN");
  try {
    for (const [index, row] of rows.entries()) {
      const line = index + 2;
      const studentNo = text(row.student_no, 40);
      const fullName = text(row.full_name, 80);
      if (!studentNo || !fullName) {
        errors.push(`Line ${line}: student_no and full_name are required.`);
        continue;
      }
      if (!looksLikeRealName(fullName)) {
        errors.push(`Line ${line}: enter a real full name with a first name and a last name.`);
        continue;
      }
      const existing = findStudent(studentNo);
      if (existing) {
        db.prepare(
          `UPDATE students SET full_name = ?, program = COALESCE(?, program), year_level = COALESCE(?, year_level),
             section = COALESCE(?, section), email = COALESCE(?, email), updated_at = ?
           WHERE student_no = ?`
        ).run(
          fullName,
          text(row.program, 80),
          text(row.year_level, 20),
          text(row.section, 20),
          text(row.email, 120),
          now,
          existing.student_no
        );
        db.prepare("UPDATE users SET full_name = ?, updated_at = ? WHERE student_no = ?").run(
          fullName,
          now,
          existing.student_no
        );
        updated += 1;
      } else {
        db.prepare(
          `INSERT INTO students (student_no, full_name, program, year_level, section, email, created_at, updated_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?)`
        ).run(
          studentNo,
          fullName,
          text(row.program, 80),
          text(row.year_level, 20),
          text(row.section, 20),
          text(row.email, 120),
          now,
          now
        );
        created += 1;
      }

      if (createAccounts) {
        const hasUser = db
          .prepare("SELECT id FROM users WHERE username = ? COLLATE NOCASE")
          .get(studentNo);
        const nameTaken = db
          .prepare("SELECT id FROM users WHERE full_name = ? COLLATE NOCASE")
          .get(fullName);
        if (!hasUser && !nameTaken) {
          const student = findStudent(studentNo);
          db.prepare(
            `INSERT INTO users (username, role, full_name, email, password_hash, avatar, student_no, created_at, updated_at)
             VALUES (?, 'student', ?, ?, ?, NULL, ?, ?, ?)`
          ).run(
            student.student_no,
            student.full_name,
            student.email,
            hashPassword(defaultPassword),
            student.student_no,
            now,
            now
          );
          accountsCreated += 1;
        }
      }
    }
    db.exec("COMMIT");
  } catch (error) {
    db.exec("ROLLBACK");
    throw error;
  }

  logActivity({
    actor: actorName(req.user),
    action: "imported students",
    entity: "student",
    detail: `${created} added, ${updated} updated, ${accountsCreated} accounts created`,
  });
  res.status(201).json({ created, updated, accounts_created: accountsCreated, errors, default_password: createAccounts ? defaultPassword : null });
});

/* ------------------------------------------------------------------ */
/* Documents                                                           */
/* ------------------------------------------------------------------ */

router.get("/documents", requireRole("registrar", "admin"), (req, res) => {
  const q = text(req.query.q, 80);
  const status = text(req.query.status, 20);
  const studentNo = text(req.query.student_no, 40);
  const type = text(req.query.type, 60);
  const limit = Math.min(Number(req.query.limit) || 200, 1000);
  const offset = Math.max(0, Number(req.query.offset) || 0);

  const where = [];
  const params = [];
  if (q) {
    where.push("(d.student_no LIKE ? OR s.full_name LIKE ?)");
    params.push(`%${q}%`, `%${q}%`);
  }
  if (status && DOC_STATUSES.includes(status)) {
    where.push("d.status = ?");
    params.push(status);
  }
  if (studentNo) {
    where.push("d.student_no = ?");
    params.push(studentNo);
  }
  if (type) {
    where.push("d.doc_type = ?");
    params.push(type);
  }

  const whereSql = where.length ? `WHERE ${where.join(" AND ")}` : "";
  const totalRow = db
    .prepare(
      `SELECT COUNT(*) AS n
         FROM documents d
         JOIN students s ON s.student_no = d.student_no
        ${whereSql}`
    )
    .get(...params);
  const rows = db
    .prepare(
      `SELECT d.*, s.full_name, s.program
         FROM documents d
         JOIN students s ON s.student_no = d.student_no
        ${whereSql}
        ORDER BY COALESCE(d.date_requested, '') DESC, d.id DESC
        LIMIT ? OFFSET ?`
    )
    .all(...params, limit, offset);
  res.json({ documents: rows, total: totalRow?.n ?? rows.length });
});

router.get("/documents/:id", requireRole("registrar", "admin"), (req, res) => {
  const row = db
    .prepare(
      `SELECT d.*, s.full_name, s.program
         FROM documents d
         JOIN students s ON s.student_no = d.student_no
        WHERE d.id = ?`
    )
    .get(req.params.id);
  assert(row, 404, "Document record not found.");
  res.json({ document: row });
});

function readDocumentBody(body, current = {}) {
  const docType = body.doc_type !== undefined ? text(body.doc_type, 60) : current.doc_type;
  assert(docType, 400, "Choose a document type.");
  assert(DOC_TYPES.includes(docType), 400, "Choose a valid document type.");

  const status = body.status !== undefined ? text(body.status, 20) : current.status || "requested";
  assert(DOC_STATUSES.includes(status), 400, "Choose a valid document status.");
  assert(
    !(current.status === "claimed" && status === "cancelled"),
    409,
    "A claimed document cannot be cancelled — the student already picked it up."
  );

  let dateRequested = body.date_requested !== undefined ? dateValue(body.date_requested, "Date requested") : current.date_requested ?? null;
  let dateReady = body.date_ready !== undefined ? dateValue(body.date_ready, "Date ready") : current.date_ready ?? null;

  if (["ready", "claimed"].includes(status) && !dateReady) dateReady = todayString();
  if (status === "requested" && !dateRequested) dateRequested = todayString();
  assert(
    !dateRequested || !dateReady || dateReady >= dateRequested,
    400,
    "Date ready cannot be before the date requested."
  );

  return { docType, status, dateRequested, dateReady, remarks: body.remarks !== undefined ? text(body.remarks, 500) : current.remarks ?? null };
}

/* One place changes a document, so a normal update and an undo behave the same
   way: same timeline row, same student notice, same stock-free rules. */
function applyDocumentPatch(user, id, body) {
  const current = db.prepare("SELECT * FROM documents WHERE id = ?").get(id);
  assert(current, 404, "Document record not found.");
  const data = readDocumentBody(body || {}, current);
  const now = new Date().toISOString();
  const actor = actorName(user);
  db.prepare(
    `UPDATE documents
        SET doc_type = ?, status = ?, date_requested = ?, date_ready = ?, remarks = ?, updated_by = ?, updated_at = ?
      WHERE id = ?`
  ).run(data.docType, data.status, data.dateRequested, data.dateReady, data.remarks, actor, now, current.id);
  if (current.status !== data.status) {
    const change = recordStatusChange({
      entity: "document",
      entityId: current.id,
      studentNo: current.student_no,
      fromStatus: current.status,
      toStatus: data.status,
      actor,
    });
    logActivity({
      actor,
      action: `marked document ${data.status}`,
      entity: "document",
      entityId: current.id,
      detail: `${current.student_no} · ${data.docType}`,
      undoId: change.id,
    });
    logStatusTimeline({
      entity: "document",
      entityId: current.id,
      studentNo: current.student_no,
      status: data.status,
      title: `${data.docType}: ${data.status}`,
      description: data.remarks,
      actor,
    });
    notifyStudent(current.student_no, {
      title: `Document ${data.status}`,
      message: `Your ${data.docType} request is now marked ${data.status}.`,
      type: data.status === "ready" ? "success" : data.status === "cancelled" ? "warning" : "info",
      entity: "document",
      entityId: current.id,
    });
    if (data.status === "ready") {
      const student = db.prepare("SELECT full_name, email FROM students WHERE student_no = ?").get(current.student_no);
      sendReadyNotice({
        to: student?.email,
        name: student?.full_name,
        item: data.docType,
        office: "Registrar's Office",
        pickupNote: getSetting("pickup_note"),
      });
    }
    if (data.status === "claimed") {
      createClaimReceipt({
        entityType: "document",
        requestId: current.id,
        studentNo: current.student_no,
        itemDescription: data.docType,
        office: "Registrar's Office",
        releasedBy: actor,
      });
    }
  }
  return db.prepare("SELECT * FROM documents WHERE id = ?").get(current.id);
}

router.patch("/documents/:id", requireRole("registrar", "admin"), (req, res) => {
  res.json({ document: applyDocumentPatch(req.user, req.params.id, req.body) });
});

// Cancelling is its own action so registrar staff can withdraw a request without
// editing the record (and without being able to touch a claimed one).
router.post("/documents/:id/cancel", requireRole("registrar", "admin"), (req, res) => {
  const current = db.prepare("SELECT * FROM documents WHERE id = ?").get(req.params.id);
  assert(current, 404, "Document record not found.");
  assert(current.status !== "claimed", 409, "A claimed document cannot be cancelled — the student already picked it up.");
  assert(current.status !== "cancelled", 409, "This document request is already cancelled.");
  const now = new Date().toISOString();
  const actor = actorName(req.user);
  db.prepare("UPDATE documents SET status = 'cancelled', updated_by = ?, updated_at = ? WHERE id = ?").run(
    actor,
    now,
    current.id
  );
  const change = recordStatusChange({
    entity: "document",
    entityId: current.id,
    studentNo: current.student_no,
    fromStatus: current.status,
    toStatus: "cancelled",
    actor,
  });
  logActivity({
    actor,
    action: "cancelled document record",
    entity: "document",
    entityId: current.id,
    detail: `${current.student_no} · ${current.doc_type}`,
    undoId: change.id,
  });
  logStatusTimeline({
    entity: "document",
    entityId: current.id,
    studentNo: current.student_no,
    status: "cancelled",
    title: `${current.doc_type}: cancelled`,
    description: current.remarks,
    actor: actorName(req.user),
  });
  notifyStudent(current.student_no, {
    title: "Document request cancelled",
    message: `Your ${current.doc_type} request was cancelled by the Registrar's Office.`,
    type: "warning",
    entity: "document",
    entityId: current.id,
  });
  res.json({ document: db.prepare("SELECT * FROM documents WHERE id = ?").get(current.id) });
});

/* ------------------------------------------------------------------ */
/* Uniform orders                                                      */
/* ------------------------------------------------------------------ */

router.get("/uniforms", requireRole("custodian", "admin"), (req, res) => {
  const q = text(req.query.q, 80);
  const status = text(req.query.status, 20);
  const category = text(req.query.category, 20);
  const studentNo = text(req.query.student_no, 40);
  const limit = Math.min(Number(req.query.limit) || 200, 1000);
  const offset = Math.max(0, Number(req.query.offset) || 0);

  const where = [];
  const params = [];
  if (q) {
    where.push("(u.student_no LIKE ? OR s.full_name LIKE ?)");
    params.push(`%${q}%`, `%${q}%`);
  }
  if (status && UNIFORM_STATUSES.includes(status)) {
    where.push("u.status = ?");
    params.push(status);
  }
  if (category && CATEGORIES.includes(category)) {
    where.push("u.category = ?");
    params.push(category);
  }
  if (studentNo) {
    where.push("u.student_no = ?");
    params.push(studentNo);
  }

  const whereSql = where.length ? `WHERE ${where.join(" AND ")}` : "";
  const totalRow = db
    .prepare(
      `SELECT COUNT(*) AS n
         FROM uniform_orders u
         JOIN students s ON s.student_no = u.student_no
        ${whereSql}`
    )
    .get(...params);
  const rows = db
    .prepare(
      `SELECT u.*, s.full_name, s.program
         FROM uniform_orders u
         JOIN students s ON s.student_no = u.student_no
        ${whereSql}
        ORDER BY
          CASE u.status WHEN 'ready' THEN 0 WHEN 'ordered' THEN 1 ELSE 2 END,
          u.date_ordered DESC, u.id DESC
        LIMIT ? OFFSET ?`
    )
    .all(...params, limit, offset);
  res.json({ uniforms: rows, total: totalRow?.n ?? rows.length });
});

router.get("/uniforms/:id", requireRole("custodian", "admin"), (req, res) => {
  const row = db
    .prepare(
      `SELECT u.*, s.full_name, s.program
         FROM uniform_orders u
         JOIN students s ON s.student_no = u.student_no
        WHERE u.id = ?`
    )
    .get(req.params.id);
  assert(row, 404, "Uniform order not found.");
  res.json({ uniform: row });
});

function readUniformBody(body, current = {}) {
  const category = body.category !== undefined ? text(body.category, 20) : current.category;
  assert(CATEGORIES.includes(category), 400, "Choose PE, General, or Nursing uniform.");

  const status = body.status !== undefined ? text(body.status, 20) : current.status || "ordered";
  assert(UNIFORM_STATUSES.includes(status), 400, "Choose a valid uniform status.");
  assert(
    !(current.status === "claimed" && status === "cancelled"),
    409,
    "A claimed uniform cannot be cancelled — the student already picked it up."
  );

  let item = null;
  let size = null;
  let tailoring = null;

  if (category === "PE") {
    item = body.item !== undefined ? text(body.item, 20) : current.item;
    size = body.size !== undefined ? text(body.size, 10) : current.size;
    assert(PE_ITEM_NAMES.includes(item), 400, "Choose P.E. Pants or P.E. Shirt.");
    assert(
      PE_ITEM_SIZES[item].includes(size),
      400,
      `P.E. ${item} sizes are ${sizeRangeLabel(item)} only.`
    );
  } else {
    tailoring = body.tailoring_status !== undefined ? text(body.tailoring_status, 20) : current.tailoring_status || "queued";
    assert(TAILORING_STATUSES.includes(tailoring), 400, "Choose a valid tailoring status.");
  }

  const dateOrdered = body.date_ordered !== undefined ? dateValue(body.date_ordered, "Date ordered") : current.date_ordered || todayString();
  const timeOrdered = body.time_ordered !== undefined ? timeValue(body.time_ordered, "Time ordered") : current.time_ordered || nowTimeString();

  const quantity = body.quantity !== undefined
    ? Number(body.quantity)
    : (current.quantity !== undefined ? Number(current.quantity) : 1);
  assert(Number.isInteger(quantity) && quantity >= 1, 400, "Quantity must be a positive whole number.");

  return {
    category,
    item,
    size,
    tailoring,
    status,
    quantity,
    dateOrdered,
    timeOrdered,
    remarks: body.remarks !== undefined ? text(body.remarks, 500) : current.remarks ?? null,
  };
}

/* The Property Office records an order at the counter when a student walks in:
   the uniform type, the P.E. piece and size, or the tailoring track. */
router.post("/uniforms", requireRole("custodian", "admin"), (req, res) => {
  const studentNo = text(req.body?.student_no, 40);
  assert(studentNo, 400, "Choose the student ordering the uniform.");
  const student = db.prepare("SELECT * FROM students WHERE student_no = ? COLLATE NOCASE").get(studentNo);
  assert(student, 404, "That student is not on the list yet. Add the student first, then record the order.");

  const data = readUniformBody(req.body);
  const now = new Date().toISOString();

  // A counter order can be recorded as already handed over. The piece then
  // leaves the shelf in the same transaction as the order row: if the stock is
  // gone the order is never created, and if the insert fails the stock returns.
  const created = transaction(() => {
    const deducts = data.category === "PE" && data.status === "claimed" && Boolean(data.item && data.size);
    if (deducts) deductStock(data.item, data.size, data.quantity);

    const info = db
      .prepare(
        `INSERT INTO uniform_orders
          (student_no, category, item, size, quantity, status, tailoring_status, date_ordered, time_ordered,
           remarks, encoded_by, updated_by, inventory_deducted, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, NULL, ?, ?, ?)`
      )
      .run(
        student.student_no,
        data.category,
        data.item,
        data.size,
        data.quantity,
        data.status,
        data.tailoring,
        data.dateOrdered,
        data.timeOrdered,
        data.remarks,
        actorName(req.user),
        deducts ? 1 : 0,
        now,
        now
      );

    logActivity({
      actor: actorName(req.user),
      action: "recorded uniform order",
      entity: "uniform",
      entityId: Number(info.lastInsertRowid),
      detail: `${student.student_no} · ${data.category}${data.item ? ` ${data.item}` : ""}${data.size ? ` · ${data.size}` : ""}`,
    });

    return db
      .prepare(
        `SELECT u.*, s.full_name, s.program
           FROM uniform_orders u
           JOIN students s ON s.student_no = u.student_no
          WHERE u.id = ?`
      )
      .get(info.lastInsertRowid);
  });
  res.status(201).json({ uniform: created });
});

function applyUniformPatch(user, id, body) {
  // The shelf and the order row move together: a rejected deduction must not
  // leave an order marked as handed over, and a failed update must not leave
  // the stock short.
  return transaction(() => {
    const current = db.prepare("SELECT * FROM uniform_orders WHERE id = ?").get(id);
    assert(current, 404, "Uniform order not found.");
    const data = readUniformBody(body || {}, current);
    const now = new Date().toISOString();
    const actor = actorName(user);

    const wasDeducted = Boolean(current.inventory_deducted);
    const oldQuantity = Math.max(1, Number(current.quantity) || 1);
    const newQuantity = Math.max(1, Number(data.quantity) || 1);
    const wantedPiece =
      data.category === "PE" && data.item && data.size ? { item: data.item, size: data.size } : null;
    const heldPiece =
      current.category === "PE" && current.item && current.size
        ? { item: current.item, size: current.size }
        : null;
    const pieceChanged =
      !wantedPiece || !heldPiece || wantedPiece.item !== heldPiece.item || wantedPiece.size !== heldPiece.size;
    const holdsStock = Boolean(wantedPiece) && data.status === "claimed";

    let deducted = wasDeducted ? 1 : 0;
    if (holdsStock) {
      if (wasDeducted && heldPiece) {
        if (pieceChanged) {
          restockStock(heldPiece.item, heldPiece.size, oldQuantity);
          deductStock(wantedPiece.item, wantedPiece.size, newQuantity);
        } else if (newQuantity !== oldQuantity) {
          const delta = newQuantity - oldQuantity;
          if (delta > 0) deductStock(wantedPiece.item, wantedPiece.size, delta);
          else if (delta < 0) restockStock(wantedPiece.item, wantedPiece.size, -delta);
        }
      } else {
        deductStock(wantedPiece.item, wantedPiece.size, newQuantity);
      }
      deducted = 1;
    } else if (!holdsStock && wasDeducted) {
      if (heldPiece) restockStock(heldPiece.item, heldPiece.size, oldQuantity);
      deducted = 0;
    }

    db.prepare(
      `UPDATE uniform_orders
          SET category = ?, item = ?, size = ?, quantity = ?, status = ?, tailoring_status = ?, date_ordered = ?,
              time_ordered = ?, remarks = ?, inventory_deducted = ?, updated_by = ?, updated_at = ?
        WHERE id = ?`
    ).run(
      data.category,
      data.item,
      data.size,
      newQuantity,
      data.status,
      data.tailoring,
      data.dateOrdered,
      data.timeOrdered,
      data.remarks,
      deducted,
      actor,
      now,
      current.id
    );

    if (current.status !== data.status || current.tailoring_status !== data.tailoring) {
      const change =
        current.status !== data.status
          ? recordStatusChange({
              entity: "uniform",
              entityId: current.id,
              studentNo: current.student_no,
              fromStatus: current.status,
              toStatus: data.status,
              actor,
            })
          : null;
      logActivity({
        actor,
        action:
          current.status !== data.status
            ? `marked uniform ${data.status}`
            : `tailoring ${data.tailoring}`,
        entity: "uniform",
        entityId: current.id,
        detail: `${current.student_no} · ${data.category}${data.item ? ` ${data.item}` : ""}`,
        undoId: change ? change.id : null,
      });
      if (current.status !== data.status) {
        logStatusTimeline({
          entity: "uniform",
          entityId: current.id,
          studentNo: current.student_no,
          status: data.status,
          title: `${data.category}${data.item ? ` ${data.item}` : ""}: ${data.status}`,
          description: data.remarks,
          actor,
        });
        notifyStudent(current.student_no, {
          title: `Uniform order ${data.status}`,
          message: `Your ${data.category}${data.item ? ` ${data.item}` : ""} order is now marked ${data.status}.`,
          type: data.status === "ready" ? "success" : data.status === "cancelled" ? "warning" : "info",
          entity: "uniform",
          entityId: current.id,
        });
        if (data.status === "ready") {
          const student = db.prepare("SELECT full_name, email FROM students WHERE student_no = ?").get(current.student_no);
          sendReadyNotice({
            to: student?.email,
            name: student?.full_name,
            item: `${data.category}${data.item ? ` ${data.item}` : ""}`,
            office: "Property Office",
            pickupNote: getSetting("pickup_note"),
          });
        }
        if (data.status === "claimed") {
          createClaimReceipt({
            entityType: "uniform",
            requestId: current.id,
            studentNo: current.student_no,
            itemDescription: `${data.category}${data.item ? ` ${data.item}` : ""}${data.size ? ` · ${data.size}` : ""}`,
            office: "Property Office",
            releasedBy: actor,
          });
        }
      }
    }

    return db.prepare("SELECT * FROM uniform_orders WHERE id = ?").get(current.id);
  });
}

router.patch("/uniforms/:id", requireRole("custodian", "admin"), (req, res) => {
  res.json({ uniform: applyUniformPatch(req.user, req.params.id, req.body) });
});

router.post("/uniforms/:id/cancel", requireRole("custodian", "admin"), (req, res) => {
  const current = db.prepare("SELECT * FROM uniform_orders WHERE id = ?").get(req.params.id);
  assert(current, 404, "Uniform order not found.");
  assert(current.status !== "claimed", 409, "A claimed uniform cannot be cancelled — the student already picked it up.");
  assert(current.status !== "cancelled", 409, "This uniform order is already cancelled.");
  const now = new Date().toISOString();
  const actor = actorName(req.user);
  const uniform = transaction(() => {
    // If the cancelled order was still holding a P.E. piece, it goes back on
    // the shelf in the same unit of work as the status change.
    if (current.inventory_deducted && current.category === "PE" && current.item && current.size) {
      restockStock(current.item, current.size, current.quantity || 1);
    }
    db.prepare(
      "UPDATE uniform_orders SET status = 'cancelled', tailoring_status = NULL, inventory_deducted = 0, updated_by = ?, updated_at = ? WHERE id = ?"
    ).run(actor, now, current.id);
    const change = recordStatusChange({
      entity: "uniform",
      entityId: current.id,
      studentNo: current.student_no,
      fromStatus: current.status,
      toStatus: "cancelled",
      actor,
    });
    logActivity({
      actor,
      action: "cancelled uniform order",
      entity: "uniform",
      entityId: current.id,
      detail: `${current.student_no} · ${current.category}${current.item ? ` ${current.item}` : ""}${current.size ? ` · ${current.size}` : ""}`,
      undoId: change.id,
    });
    logStatusTimeline({
      entity: "uniform",
      entityId: current.id,
      studentNo: current.student_no,
      status: "cancelled",
      title: `${current.category}${current.item ? ` ${current.item}` : ""}: cancelled`,
      description: current.remarks,
      actor,
    });
    notifyStudent(current.student_no, {
      title: "Uniform order cancelled",
      message: `Your ${current.category}${current.item ? ` ${current.item}` : ""} order was cancelled by the Property Office.`,
      type: "warning",
      entity: "uniform",
      entityId: current.id,
    });
    return db.prepare("SELECT * FROM uniform_orders WHERE id = ?").get(current.id);
  });
  res.json({ uniform });
});

/* ------------------------------------------------------------------ */
/* PE inventory & tailoring toggle                                     */
/* ------------------------------------------------------------------ */

function readInventoryTarget(req) {
  const item = text(req.body?.item ?? req.params.item, 20);
  assert(PE_ITEM_NAMES.includes(item), 400, "Choose P.E. Pants or P.E. Shirt.");
  const size = text(req.body?.size ?? req.params.size, 10).toUpperCase();
  assert(size, 400, "Size is required.");
  assert(PE_ITEM_SIZES[item].includes(size), 400, `P.E. ${item} sizes are ${sizeRangeLabel(item)} only.`);
  return { item, size };
}

router.get("/inventory", requireRole("custodian", "admin"), (_req, res) => {
  const groups = inventoryForecast(inventoryGroups());
  const total = groups.reduce((sum, group) => sum + group.total, 0);
  res.json({
    groups,
    total,
    low_stock: lowStockRows(),
    reorder: groups.flatMap((group) => group.sizes.filter((entry) => entry.reorder)),
    settings: settingsFor("admin"),
  });
});

router.post("/inventory", requireRole("custodian", "admin"), (req, res) => {
  const { item, size } = readInventoryTarget(req);
  const quantity = Number(req.body?.quantity);
  assert(Number.isInteger(quantity) && quantity >= 0, 400, "Quantity must be a whole number of zero or more.");
  db.prepare(
    `INSERT INTO pe_inventory (item, size, quantity) VALUES (?, ?, ?)
     ON CONFLICT(item, size) DO UPDATE SET quantity = excluded.quantity`
  ).run(item, size, quantity);
  logActivity({
    actor: actorName(req.user),
    action: "set PE inventory",
    entity: "inventory",
    entityId: `${item} ${size}`,
    detail: `${quantity} pcs`,
  });
  res.status(201).json({ item, size, quantity });
});

router.patch("/inventory/:item/:size", requireRole("custodian", "admin"), (req, res) => {
  const { item, size } = readInventoryTarget(req);
  const current = stockRow(item, size);
  assert(current, 404, `P.E. ${item} size ${size} is not in the inventory yet.`);
  let quantity;
  if (req.body?.delta !== undefined) {
    const delta = Number(req.body.delta);
    assert(Number.isInteger(delta), 400, "Adjustment must be a whole number.");
    quantity = Math.max(0, current.quantity + delta);
  } else {
    quantity = Number(req.body?.quantity);
    assert(Number.isInteger(quantity) && quantity >= 0, 400, "Quantity must be a whole number of zero or more.");
  }
  db.prepare("UPDATE pe_inventory SET quantity = ? WHERE item = ? AND size = ?").run(quantity, item, size);
  logActivity({
    actor: actorName(req.user),
    action: "updated PE inventory",
    entity: "inventory",
    entityId: `${item} ${size}`,
    detail: `${current.quantity} → ${quantity}`,
  });
  res.json({ item, size, quantity });
});

router.patch("/settings/tailoring", requireRole("custodian", "admin"), (req, res) => {
  const open = Boolean(req.body?.open);
  setSetting("tailoring_open", open ? "1" : "0");
  logActivity({
    actor: actorName(req.user),
    action: open ? "opened tailoring" : "closed tailoring",
    entity: "settings",
    detail: "Tailoring acceptance toggled",
  });
  res.json({ settings: settingsFor("admin") });
});

/* ------------------------------------------------------------------ */
/* Dashboard & activity                                                */
/* ------------------------------------------------------------------ */

router.get("/dashboard", requireStaff, (req, res) => {
  const scope = deskScope(req.user.role);
  const countBy = (table, column) => {
    const out = {};
    for (const row of db.prepare(`SELECT ${column} AS key, COUNT(*) AS n FROM ${table} GROUP BY ${column}`).all()) {
      out[row.key] = row.n;
    }
    return out;
  };

  const docCounts = countBy("documents", "status");
  const uniformCounts = countBy("uniform_orders", "status");
  const tailoringCounts = countBy("uniform_orders", "tailoring_status");
  delete tailoringCounts.null;

  const inventory = scope === "documents" ? [] : inventoryGroups();

  const readyDocuments =
    scope === "uniforms"
      ? []
      : db
          .prepare(
            `SELECT d.*, s.full_name FROM documents d JOIN students s ON s.student_no = d.student_no
              WHERE d.status = 'ready' ORDER BY COALESCE(d.date_ready, d.updated_at) DESC LIMIT 6`
          )
          .all();
  const readyUniforms =
    scope === "documents"
      ? []
      : db
          .prepare(
            `SELECT u.*, s.full_name FROM uniform_orders u JOIN students s ON s.student_no = u.student_no
              WHERE u.status = 'ready' ORDER BY u.updated_at DESC LIMIT 6`
          )
          .all();

  // The activity feed follows the same split, so a registrar never reads a
  // Property Office note (and the other way round).
  const hiddenEntity = scope === "documents" ? "uniform" : scope === "uniforms" ? "document" : null;
  const recentActivity = db
    .prepare("SELECT * FROM activity_log ORDER BY id DESC LIMIT ?")
    .all(hiddenEntity ? 40 : 8)
    .filter((entry) => !hiddenEntity || entry.entity !== hiddenEntity)
    .slice(0, 8);

  const claimedToday = db
    .prepare(
      `SELECT
         (SELECT COUNT(*) FROM documents WHERE status = 'claimed' AND date(updated_at, 'localtime') = date('now', 'localtime')) AS documents,
         (SELECT COUNT(*) FROM uniform_orders WHERE status = 'claimed' AND date(updated_at, 'localtime') = date('now', 'localtime')) AS uniforms`
    )
    .get();

  const totals = {
    documents_ready: scope === "uniforms" ? 0 : docCounts.ready || 0,
    uniforms_ready: scope === "documents" ? 0 : uniformCounts.ready || 0,
    documents_pending: scope === "uniforms" ? 0 : (docCounts.requested || 0) + (docCounts.processing || 0),
    uniforms_pending: scope === "documents" ? 0 : uniformCounts.ordered || 0,
    tailoring_active: scope === "documents" ? 0 : (tailoringCounts.queued || 0) + (tailoringCounts.sewing || 0),
    claimed_today:
      scope === "documents"
        ? Number(claimedToday.documents) || 0
        : scope === "uniforms"
          ? Number(claimedToday.uniforms) || 0
          : (Number(claimedToday.documents) || 0) + (Number(claimedToday.uniforms) || 0),
    students: db.prepare("SELECT COUNT(*) AS n FROM students").get().n,
    accounts: db.prepare("SELECT COUNT(*) AS n FROM users").get().n,
  };

  res.json({
    scope,
    totals,
    documents: scope === "uniforms" ? {} : docCounts,
    uniforms: scope === "documents" ? {} : uniformCounts,
    tailoring: scope === "documents" ? {} : tailoringCounts,
    inventory,
    low_stock: scope === "documents" ? [] : lowStockRows(),
    readyDocuments,
    readyUniforms,
    recentActivity,
    settings: settingsFor(req.user.role),
  });
});

router.get("/activity", requireStaff, (req, res) => {
  const limit = Math.min(Number(req.query.limit) || 40, 200);
  const scope = deskScope(req.user.role);
  const hiddenEntity = scope === "documents" ? "uniform" : scope === "uniforms" ? "document" : null;
  const rows = db
    .prepare(
      `SELECT a.*, sc.undone_at AS undo_undone_at
         FROM activity_log a
         LEFT JOIN status_changes sc ON sc.id = a.undo_id
        ORDER BY a.id DESC LIMIT ?`
    )
    .all(hiddenEntity ? 200 : limit)
    .filter((entry) => !hiddenEntity || entry.entity !== hiddenEntity)
    .slice(0, limit);
  res.json({ activity: rows });
});

/* ------------------------------------------------------------------ */
/* Settings                                                            */
/* ------------------------------------------------------------------ */

router.get("/settings", (req, res) => {
  res.json({ settings: settingsFor(req.user.role) });
});

router.patch("/settings", requireRole("admin"), (req, res) => {
  const allowed = [
    "school_year",
    "semester",
    "tailoring_open",
    "default_student_password",
    "pickup_note",
    "office_hours",
    "pickup_window_days",
    "reminder_days",
  ];
  const updates = [];
  for (const key of allowed) {
    if (req.body?.[key] === undefined) continue;
    const value = String(req.body[key]).trim();
    if (key === "default_student_password") assert(value.length >= 6, 400, "Default password must be at least 6 characters.");
    if (key === "pickup_window_days" || key === "reminder_days") {
      const n = Number(value);
      assert(Number.isInteger(n) && n >= 1 && n <= 365, 400, "Day counts must be between 1 and 365.");
      setSetting(key, String(n));
    } else if (key === "tailoring_open") {
      assert(["0", "1", "true", "false"].includes(value), 400, "Toggle values must be true or false.");
      setSetting(key, value === "1" || value === "true" ? "1" : "0");
    } else {
      setSetting(key, value.slice(0, 240));
    }
    updates.push(key);
  }
  assert(updates.length > 0, 400, "No settings were provided.");
  logActivity({
    actor: actorName(req.user),
    action: "updated settings",
    entity: "settings",
    detail: updates.join(", "),
  });
  res.json({ settings: settingsFor(req.user.role) });
});

/* ------------------------------------------------------------------ */
/* Staff accounts                                                      */
/* ------------------------------------------------------------------ */

router.get("/users", requireRole("admin"), (req, res) => {
  const role = text(req.query.role, 20);
  const q = text(req.query.q, 80);
  const where = [];
  const params = [];
  if (role === "student" || isValidRole(role)) {
    where.push("u.role = ?");
    params.push(role);
  }
  if (q) {
    where.push("(u.username LIKE ? OR u.full_name LIKE ?)");
    params.push(`%${q}%`, `%${q}%`);
  }
  const users = db
    .prepare(
      `SELECT u.id, u.username, u.role, u.full_name, u.email, u.avatar, u.student_no, u.created_at, u.updated_at,
              s.program, s.year_level
         FROM users u
         LEFT JOIN students s ON s.student_no = u.student_no
         ${where.length ? `WHERE ${where.join(" AND ")}` : ""}
        ORDER BY CASE u.role WHEN 'admin' THEN 0 WHEN 'registrar' THEN 1 WHEN 'custodian' THEN 2 ELSE 3 END, u.full_name`
    )
    .all(...params);
  res.json({ users });
});

router.post("/users", requireRole("admin"), (req, res) => {
  const username = text(req.body?.username, 40);
  const fullName = text(req.body?.full_name, 80);
  const role = text(req.body?.role, 20);
  const password = String(req.body?.password ?? "");
  assert(username, 400, "Username is required.");
  assert(/^[A-Za-z0-9._-]{3,40}$/.test(username), 400, "Username must be 3–40 letters, numbers, dots, dashes or underscores.");
  assert(fullName, 400, "Full name is required.");
  assert(role && ["registrar", "custodian", "admin"].includes(role), 400, "Choose a staff role.");
  assert(password.length >= 6, 400, "Password must be at least 6 characters.");
  const existing = db.prepare("SELECT id FROM users WHERE username = ? COLLATE NOCASE").get(username);
  assert(!existing, 409, "That username is already taken.");
  const existingName = db.prepare("SELECT id FROM users WHERE full_name = ? COLLATE NOCASE").get(fullName);
  assert(!existingName, 409, "An account with that name already exists.");
  const email = text(req.body?.email, 120);
  if (email) assert(/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email), 400, "Enter a valid email address.");
  const now = new Date().toISOString();
  const info = db
    .prepare(
      `INSERT INTO users (username, role, full_name, email, password_hash, avatar, student_no, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, NULL, NULL, ?, ?)`
    )
    .run(username.toLowerCase(), role, fullName, email, hashPassword(password), now, now);
  logActivity({
    actor: actorName(req.user),
    action: "created staff account",
    entity: "user",
    entityId: info.lastInsertRowid,
    detail: `${fullName} · ${role}`,
  });
  const user = db.prepare("SELECT id, username, role, full_name, email, avatar, student_no, created_at, updated_at FROM users WHERE id = ?").get(info.lastInsertRowid);
  res.status(201).json({ user });
});

router.patch("/users/:id", requireRole("admin"), (req, res) => {
  const target = db.prepare("SELECT * FROM users WHERE id = ?").get(req.params.id);
  assert(target, 404, "Account not found.");
  const fullName = req.body?.full_name !== undefined ? text(req.body.full_name, 80) : target.full_name;
  assert(fullName, 400, "Full name cannot be empty.");
  if (fullName.toLowerCase() !== String(target.full_name || "").toLowerCase()) {
    const nameTaken = db.prepare("SELECT id FROM users WHERE full_name = ? COLLATE NOCASE AND id <> ?").get(fullName, target.id);
    assert(!nameTaken, 409, "An account with that name already exists.");
  }
  const email = req.body?.email !== undefined ? text(req.body.email, 120) : target.email;
  if (email) assert(/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email), 400, "Enter a valid email address.");

  let role = target.role;
  if (req.body?.role !== undefined && target.role !== "student") {
    role = text(req.body.role, 20);
    assert(["registrar", "custodian", "admin"].includes(role), 400, "Choose a valid staff role.");
    if (target.id === req.user.id) assert(role === "admin", 400, "You cannot remove your own admin access.");
  }

  const now = new Date().toISOString();
  let passwordHash = target.password_hash;
  if (req.body?.password) {
    const password = String(req.body.password);
    assert(password.length >= 6, 400, "Password must be at least 6 characters.");
    passwordHash = hashPassword(password);
    db.prepare("DELETE FROM sessions WHERE user_id = ?").run(target.id);
  }

  db.prepare(
    "UPDATE users SET full_name = ?, email = ?, role = ?, password_hash = ?, updated_at = ? WHERE id = ?"
  ).run(fullName, email, role, passwordHash, now, target.id);
  if (target.student_no) {
    db.prepare("UPDATE students SET full_name = ?, email = ?, updated_at = ? WHERE student_no = ?").run(
      fullName,
      email,
      now,
      target.student_no
    );
  }
  logActivity({
    actor: actorName(req.user),
    action: req.body?.password ? "reset account password" : "updated account",
    entity: "user",
    entityId: target.id,
    detail: target.username,
  });
  const user = db.prepare("SELECT id, username, role, full_name, email, avatar, student_no, created_at, updated_at FROM users WHERE id = ?").get(target.id);
  res.json({ user });
});

router.delete("/users/:id", requireRole("admin"), (req, res) => {
  const target = db.prepare("SELECT * FROM users WHERE id = ?").get(req.params.id);
  assert(target, 404, "Account not found.");
  assert(target.id !== req.user.id, 400, "You cannot remove your own account while signed in.");
  db.prepare("DELETE FROM users WHERE id = ?").run(target.id);
  logActivity({
    actor: actorName(req.user),
    action: "removed account",
    entity: "user",
    entityId: target.id,
    detail: `${target.username} · ${target.role}`,
  });
  res.json({ ok: true });
});

/* ------------------------------------------------------------------ */
/* CSV helper                                                          */
/* ------------------------------------------------------------------ */

const ROSTER_COLUMNS = ["student_no", "full_name", "program", "year_level", "section", "email"];
const DOCUMENT_IMPORT_COLUMNS = ["student_no", "doc_type", "status", "date_requested", "date_ready", "remarks"];
const UNIFORM_IMPORT_COLUMNS = ["student_no", "category", "item", "size", "status", "date_ordered", "remarks"];

/* Rows without a header row are read in the order the import screen shows,
   so a pasted table of bare rows still lands in the right columns. */
function parseCsv(input, fallbackColumns = ROSTER_COLUMNS) {
  const rows = [];
  let row = [];
  let field = "";
  let quoted = false;

  for (let i = 0; i < input.length; i += 1) {
    const char = input[i];
    if (quoted) {
      if (char === '"' && input[i + 1] === '"') {
        field += '"';
        i += 1;
      } else if (char === '"') {
        quoted = false;
      } else {
        field += char;
      }
    } else if (char === '"') {
      quoted = true;
    } else if (char === ",") {
      row.push(field);
      field = "";
    } else if (char === "\n" || char === "\r") {
      if (char === "\r" && input[i + 1] === "\n") i += 1;
      row.push(field);
      if (row.some((cell) => cell.trim() !== "")) rows.push(row);
      row = [];
      field = "";
    } else {
      field += char;
    }
  }
  row.push(field);
  if (row.some((cell) => cell.trim() !== "")) rows.push(row);

  if (rows.length === 0) return [];

  const header = rows[0].map((h) => h.trim().toLowerCase().replace(/\s+/g, "_"));
  const hasHeader = header.some((h) => ["student_no", "student_number"].includes(h));
  const columns = hasHeader
    ? header.map((h) => (h === "student_number" ? "student_no" : h))
    : fallbackColumns;
  const dataRows = hasHeader ? rows.slice(1) : rows;

  return dataRows.map((cells) => {
    const record = {};
    columns.forEach((key, index) => {
      record[key] = cells[index]?.trim() ?? "";
    });
    return record;
  });
}


/* ------------------------------------------------------------------ */
/* Notifications                                                       */
/* ------------------------------------------------------------------ */

router.get("/notifications", requireAuth, (req, res) => {
  const notifications = db
    .prepare("SELECT * FROM notifications WHERE user_id = ? ORDER BY created_at DESC, id DESC LIMIT 100")
    .all(req.user.id);
  res.json({ notifications, unread_count: getUnreadNotifications(req.user.id).length });
});

router.patch("/notifications/read-all", requireAuth, (req, res) => {
  markAllNotificationsRead(req.user.id);
  res.json({ ok: true });
});

router.patch("/notifications/:id/read", requireAuth, (req, res) => {
  const id = Number(req.params.id);
  assert(Number.isInteger(id) && id > 0, 400, "Invalid notification.");
  const row = db.prepare("SELECT * FROM notifications WHERE id = ?").get(id);
  assert(row, 404, "Notification not found.");
  assert(row.user_id === req.user.id, 403, "That notification belongs to another account.");
  markNotificationRead(id);
  res.json({ ok: true });
});

/* ------------------------------------------------------------------ */
/* Request timeline                                                    */
/* ------------------------------------------------------------------ */

router.get("/timeline/:entity/:entityId", requireAuth, (req, res) => {
  const entity = String(req.params.entity);
  assert(["document", "uniform"].includes(entity), 400, "Timelines exist for documents and uniforms only.");
  const entityId = Number(req.params.entityId);
  assert(Number.isInteger(entityId) && entityId > 0, 400, "Invalid request id.");
  const studentNo = req.user.role === "student" ? req.user.student_no : null;
  const events = getTimelineEvents({ entity, entityId: String(entityId), studentNo });
  res.json({ events });
});

/* ------------------------------------------------------------------ */
/* Document requirements & student requests                            */
/* ------------------------------------------------------------------ */

router.get("/document-requirements/:docType", requireAuth, (req, res) => {
  res.json({ requirements: getDocumentRequirements(String(req.params.docType)) });
});

router.post("/students/:studentNo/document-request", requireAuth, (req, res) => {
  const studentNo = String(req.params.studentNo);
  const student = findStudent(studentNo);
  assert(student, 404, "Student record not found.");
  if (req.user.role === "student") {
    assert(req.user.student_no === studentNo, 403, "You can only request documents for your own account.");
  } else {
    assert(["registrar", "custodian", "admin"].includes(req.user.role), 403, "Staff access required.");
  }

  const docType = text(req.body?.doc_type, 80);
  assert(DOC_TYPES.includes(docType), 400, "Choose a valid document type.");
  const remarks = text(req.body?.remarks, 500) || null;
  const actor = actorName(req.user);
  const now = new Date().toISOString();

  const info = db
    .prepare(
      `INSERT INTO documents (student_no, doc_type, status, date_requested, date_ready, remarks, encoded_by, updated_by, created_at, updated_at)
       VALUES (?, ?, 'requested', ?, NULL, ?, ?, NULL, ?, ?)`
    )
    .run(studentNo, docType, todayString(), remarks, actor, now, now);
  const id = Number(info.lastInsertRowid);

  logActivity({
    actor,
    action: "created document request",
    entity: "document",
    entityId: id,
    detail: `${studentNo} · ${docType}`,
  });
  logStatusTimeline({
    entity: "document",
    entityId: id,
    studentNo,
    status: "requested",
    title: `${docType}: requested`,
    description: remarks,
    actor,
  });
  notifyStudent(studentNo, {
    title: "Document request received",
    message: `Your ${docType} request was submitted and is waiting for the Registrar's Office.`,
    entity: "document",
    entityId: id,
  });
  notifyRole("registrar", {
    title: "New document request",
    message: `${student.full_name || studentNo} requested ${docType}.`,
    type: "info",
    entity: "document",
    entityId: id,
  });
  notifyRole("admin", {
    title: "New document request",
    message: `${student.full_name || studentNo} requested ${docType}.`,
    type: "info",
    entity: "document",
    entityId: id,
  });

  res.status(201).json({ document: db.prepare("SELECT * FROM documents WHERE id = ?").get(id) });
});

router.patch("/documents/:id/estimate", requireRole("registrar", "admin"), (req, res) => {
  const current = db.prepare("SELECT * FROM documents WHERE id = ?").get(req.params.id);
  assert(current, 404, "Document record not found.");
  const date =
    req.body?.estimated_completion_date !== undefined
      ? dateValue(req.body.estimated_completion_date, "Estimated completion date")
      : current.estimated_completion_date;
  const note =
    req.body?.estimated_completion_note !== undefined
      ? text(req.body.estimated_completion_note, 300)
      : current.estimated_completion_note;

  db.prepare(
    "UPDATE documents SET estimated_completion_date = ?, estimated_completion_note = ?, updated_by = ?, updated_at = ? WHERE id = ?"
  ).run(date, note, actorName(req.user), new Date().toISOString(), current.id);

  logActivity({
    actor: actorName(req.user),
    action: "updated estimated completion",
    entity: "document",
    entityId: current.id,
    detail: `${current.student_no} · ${current.doc_type}${date ? ` · ${date}` : ""}`,
  });

  res.json({ document: db.prepare("SELECT * FROM documents WHERE id = ?").get(current.id) });
});

/* ------------------------------------------------------------------ */
/* Supporting document uploads (durable file storage)                  */
/* ------------------------------------------------------------------ */

router.post(
  "/documents/:id/files",
  requireAuth,
  asyncRoute(async (req, res) => {
    const document = db.prepare("SELECT * FROM documents WHERE id = ?").get(req.params.id);
    assert(document, 404, "Document record not found.");
    assert(canAccessDocumentFiles(req.user, document), 403, "You cannot attach files to this document.");

    const fileName = text(req.body?.file_name, 160);
    const mimeType = text(req.body?.mime_type, 100) || "";
    const base64 = typeof req.body?.data_base64 === "string" ? req.body.data_base64.replace(/^data:[^,]+,/, "") : "";
    assert(fileName, 400, "Choose a file to upload.");
    assert(ALLOWED_UPLOAD_TYPES[mimeType], 400, "Upload a PDF, PNG, JPG or WebP file.");
    assert(base64, 400, "The upload was empty.");

    const buffer = Buffer.from(base64, "base64");
    assert(buffer.length > 0, 400, "The upload was empty.");
    assert(buffer.length <= MAX_UPLOAD_BYTES, 413, "Files must be 5 MB or smaller.");

    let requirementId = null;
    if (req.body?.requirement_id !== undefined && req.body?.requirement_id !== null) {
      requirementId = Number(req.body.requirement_id);
      const requirement = db.prepare("SELECT id FROM document_requirements WHERE id = ?").get(requirementId);
      assert(requirement, 404, "That document requirement was not found.");
    }

    const storedName = `${Date.now()}-${randomBytes(8).toString("hex")}.${ALLOWED_UPLOAD_TYPES[mimeType]}`;
    await persistUpload(storedName, buffer, mimeType);

    uploadFile({
      studentNo: document.student_no,
      documentId: document.id,
      requirementId,
      originalName: fileName,
      storedName,
      mimeType,
      sizeBytes: buffer.length,
      uploadedBy: actorName(req.user),
    });

    const row = db.prepare("SELECT * FROM file_uploads WHERE stored_name = ?").get(storedName);
    logActivity({
      actor: actorName(req.user),
      action: "uploaded document file",
      entity: "document",
      entityId: document.id,
      detail: `${document.student_no} · ${fileName}`,
    });
    logTimelineEvent({
      entity: "document",
      entityId: document.id,
      studentNo: document.student_no,
      eventType: "file_uploaded",
      title: `Supporting file uploaded: ${fileName}`,
      description: null,
      actor: actorName(req.user),
    });

    res.status(201).json({ file: fileRow(row) });
  })
);

router.get("/documents/:id/files", requireAuth, (req, res) => {
  const document = db.prepare("SELECT * FROM documents WHERE id = ?").get(req.params.id);
  assert(document, 404, "Document record not found.");
  assert(canAccessDocumentFiles(req.user, document), 403, "You cannot view files for this document.");
  const rows = db
    .prepare("SELECT * FROM file_uploads WHERE document_id = ? ORDER BY created_at DESC, id DESC")
    .all(document.id);
  res.json({ files: rows.map(fileRow) });
});

router.get(
  "/files/:id",
  requireAuth,
  asyncRoute(async (req, res) => {
    const row = db.prepare("SELECT * FROM file_uploads WHERE id = ?").get(req.params.id);
    assert(row, 404, "File not found.");
    const allowed =
      req.user.role === "student"
        ? req.user.student_no === row.student_no
        : ["registrar", "custodian", "admin"].includes(req.user.role);
    assert(allowed, 403, "You cannot access this file.");

    const bytes = await readUpload(row.stored_name);
    assert(bytes, 404, "That file is no longer available.");
    res.setHeader("Content-Type", row.mime_type);
    res.setHeader("Content-Disposition", `attachment; filename="${row.original_name.replace(/["\\\r\n]/g, "_")}"`);
    res.setHeader("Cache-Control", "private, no-store");
    res.send(bytes);
  })
);

/* ------------------------------------------------------------------ */
/* Claim slips                                                         */
/* ------------------------------------------------------------------ */

router.get("/receipts/:entity/:id", requireStaff, (req, res) => {
  const entity = String(req.params.entity);
  assert(["document", "uniform"].includes(entity), 400, "Claim slips exist for documents and uniforms only.");
  const scope = deskScope(req.user.role);
  assert(
    scope === "all" || (scope === "documents" && entity === "document") || (scope === "uniforms" && entity === "uniform"),
    403,
    "That claim slip belongs to the other office."
  );
  let row = db
    .prepare("SELECT * FROM claim_receipts WHERE entity_type = ? AND entity_id = ? ORDER BY id DESC LIMIT 1")
    .get(entity, req.params.id);

  // Items claimed before claim slips existed still deserve a slip. Build one
  // from the record itself, once, instead of making staff mark it Claimed again.
  if (!row) {
    const id = Number(req.params.id);
    const record =
      entity === "document"
        ? db.prepare("SELECT * FROM documents WHERE id = ?").get(id)
        : db.prepare("SELECT * FROM uniform_orders WHERE id = ?").get(id);
    assert(record, 404, "Record not found.");
    assert(record.status === "claimed", 409, "Mark this record Claimed first, then print the slip.");
    row = createClaimReceipt({
      entityType: entity,
      requestId: id,
      studentNo: record.student_no,
      itemDescription:
        entity === "document"
          ? record.doc_type
          : `${record.category}${record.item ? ` ${record.item}` : ""}${record.size ? ` · ${record.size}` : ""}`,
      office: entity === "document" ? "Registrar's Office" : "Property Office",
      releasedBy: record.updated_by || record.encoded_by || "Staff",
    });
  }
  // The slip also carries the hold deadline and the person on file, so the
  // counter can check both without opening another screen.
  const record =
    entity === "document"
      ? db.prepare("SELECT date_ready, updated_at FROM documents WHERE id = ?").get(row.entity_id)
      : db.prepare("SELECT updated_at FROM uniform_orders WHERE id = ?").get(row.entity_id);
  const representative = representativesFor(row.student_no)[0] || null;
  res.json({
    receipt: {
      ...row,
      pickup_until: pickupDeadline(record?.date_ready || record?.updated_at || row.released_at),
      representative: representative
        ? { name: representative.representative_name, id_number: representative.representative_id_number }
        : null,
    },
  });
});

/* ------------------------------------------------------------------ */
/* QR Token Generation                                                 */
/* ------------------------------------------------------------------ */

function generateQrToken() {
  const rawToken = randomBytes(32).toString('hex');
  const tokenHash = createHash('sha256').update(String(rawToken)).digest('hex');
  return { rawToken, tokenHash };
}

// POST /api/qr/student - Student generates QR for their own ready request
router.post('/qr/student', requireAuth, (req, res) => {
  const studentNo = req.user.student_no;
  assert(studentNo, 403, 'Student identity required.');

  // A student can have several ready items, so the request may name one. With
  // no target the newest ready record is used, which is the old behaviour.
  const wantedType = text(req.body?.entity_type, 20);
  const wantedId = Number(req.body?.entity_id) || null;
  let request = null;
  let entityType = null;

  if (wantedType || wantedId) {
    assert(['document', 'uniform'].includes(wantedType), 400, 'Choose a document or uniform pass.');
    assert(wantedId, 400, 'Choose the ready item for this pass.');
    entityType = wantedType;
    request =
      wantedType === 'document'
        ? db.prepare('SELECT * FROM documents WHERE id = ? AND student_no = ?').get(wantedId, studentNo)
        : db.prepare('SELECT * FROM uniform_orders WHERE id = ? AND student_no = ?').get(wantedId, studentNo);
    assert(request, 404, 'That request is not on your account.');
    assert(request.status === 'ready', 400, 'That item is not ready for pick-up yet.');
  } else {
    // Check documents first
    const doc = db.prepare("SELECT * FROM documents WHERE student_no = ? AND status = 'ready' ORDER BY id DESC").get(studentNo);
    if (doc) {
      request = doc;
      entityType = 'document';
    } else {
      // Check uniforms
      const uniform = db.prepare("SELECT * FROM uniform_orders WHERE student_no = ? AND status = 'ready' ORDER BY id DESC").get(studentNo);
      if (uniform) {
        request = uniform;
        entityType = 'uniform';
      }
    }
  }

  if (!request) {
    return res.status(400).json({ error: 'No request is currently ready for pick-up.' });
  }

  // Verify the request belongs to the authenticated student
  const student = findStudent(studentNo);
  assert(student, 404, 'Student record not found.');
  if (request.student_no !== studentNo) {
    return res.status(403).json({ error: 'Request does not belong to this student.' });
  }

  const { rawToken, tokenHash } = generateQrToken();
  const expiresAt = new Date(Date.now() + 24 * 60 * 60 * 1000).toISOString(); // 24 hours

  // Retire the previous active pass first: doing it after the insert would
  // also mark the brand-new token as used, because it is still unused then.
  db.prepare("UPDATE qr_tokens SET used_at = ? WHERE entity_type = ? AND entity_id = ? AND used_at IS NULL").run(new Date().toISOString(), entityType, request.id);

  db.prepare(
    `INSERT INTO qr_tokens (token_hash, entity_type, entity_id, student_no, office, expires_at, created_at, created_by) VALUES (?, ?, ?, ?, ?, ?, ?, ?)`
  ).run(tokenHash, entityType, request.id, studentNo, entityType === 'uniform' ? 'Property Office' : "Registrar's Office", expiresAt, new Date().toISOString(), actorName(req.user));

  logActivity({
    actor: actorName(req.user),
    action: 'generated QR token',
    entity: entityType,
    entityId: String(request.id),
    detail: `${entityType} · ${studentNo} · ${request.doc_type || request.category}`,
  });

  res.json({ token: rawToken, expires_at: expiresAt, entity_type: entityType, entity_id: request.id });
});

// POST /api/qr/generate - Generate QR token (staff only, for any eligible request)
router.post('/qr/generate', requireStaff, (req, res) => {
  const entityType = text(req.body?.entity_type, 20);
  assert(entityType, 400, 'Entity type is required.');
  assert(['document', 'uniform'].includes(entityType), 400, "Choose 'document' or 'uniform'.");
  const entityId = Number(text(req.body?.entity_id, 20));
  assert(entityId, 400, 'Entity ID is required.');
  const studentNo = text(req.body?.student_no, 40);
  assert(studentNo, 400, 'Student number is required.');
  const student = findStudent(studentNo);
  assert(student, 404, 'Student record not found.');

  // Verify the request is in a ready state
  let request;
  if (entityType === 'document') {
    request = db.prepare('SELECT * FROM documents WHERE id = ?').get(entityId);
    assert(request, 404, 'Document not found.');
    assert(request.student_no === studentNo, 403, 'Document does not belong to this student.');
    assert(request.status === 'ready', 400, 'Document is not ready for pick-up.');
  } else {
    request = db.prepare('SELECT * FROM uniform_orders WHERE id = ?').get(entityId);
    assert(request, 404, 'Uniform order not found.');
    assert(request.student_no === studentNo, 403, 'Uniform order does not belong to this student.');
    assert(request.status === 'ready', 400, 'Uniform order is not ready for pick-up.');
  }

  const { rawToken, tokenHash } = generateQrToken();
  const expiresAt = new Date(Date.now() + 24 * 60 * 60 * 1000).toISOString(); // 24 hours

  db.prepare(
    `INSERT INTO qr_tokens (token_hash, entity_type, entity_id, student_no, office, expires_at, created_at, created_by) VALUES (?, ?, ?, ?, ?, ?, ?, ?)`
  ).run(tokenHash, entityType, entityId, studentNo, entityType === 'uniform' ? 'Property Office' : "Registrar's Office", expiresAt, new Date().toISOString(), actorName(req.user));

  logActivity({
    actor: actorName(req.user),
    action: 'generated QR token',
    entity: entityType,
    entityId: String(entityId),
    detail: `${entityType} · ${studentNo} · ${request.doc_type || request.category}`,
  });

  res.json({ token: rawToken, expires_at: expiresAt, entity_type: entityType, entity_id: entityId });
});

/* ------------------------------------------------------------------ */
/* Pick-up pass checking (the staff side of the QR pass)               */
/* ------------------------------------------------------------------ */

// A student pass is a random token. Only its hash is stored, so a leaked
// database cannot be turned back into working passes.
function tokenHashOf(raw) {
  return createHash('sha256').update(String(raw)).digest('hex');
}

/* POST /api/qr/verify - a staff member checks a student's pass, then the
   normal record screen opens and the usual Claimed action releases the item.
   The pass is single use: a second scan is refused. */
router.post('/qr/verify', requireStaff, (req, res) => {
  const raw = text(req.body?.token, 200);
  assert(raw, 400, 'Scan or paste the student pass code.');

  const row = db.prepare('SELECT * FROM qr_tokens WHERE token_hash = ?').get(tokenHashOf(raw));
  assert(row, 404, 'That pick-up pass is not valid.');
  assert(!row.used_at, 409, 'That pick-up pass was already used.');
  assert(Date.parse(row.expires_at) > Date.now(), 409, 'That pick-up pass has expired. Ask the student to show a new pass.');

  // Each desk only releases its own work, the same rule the list routes use.
  const scope = deskScope(req.user.role);
  assert(
    scope === 'all' || (scope === 'documents' && row.entity_type === 'document') || (scope === 'uniforms' && row.entity_type === 'uniform'),
    403,
    'That pass belongs to the other office.'
  );

  const record =
    row.entity_type === 'document'
      ? db
          .prepare(
            `SELECT d.*, s.full_name, s.program FROM documents d
               JOIN students s ON s.student_no = d.student_no WHERE d.id = ?`
          )
          .get(row.entity_id)
      : db
          .prepare(
            `SELECT u.*, s.full_name, s.program FROM uniform_orders u
               JOIN students s ON s.student_no = u.student_no WHERE u.id = ?`
          )
          .get(row.entity_id);

  assert(record, 404, 'The request on this pass no longer exists.');
  assert(record.status === 'ready', 409, 'That item is not ready for pick-up any more.');

  db.prepare('UPDATE qr_tokens SET used_at = ? WHERE id = ?').run(new Date().toISOString(), row.id);
  logActivity({
    actor: actorName(req.user),
    action: 'checked QR pass',
    entity: row.entity_type,
    entityId: String(row.entity_id),
    detail: `${row.student_no} · pass checked, ready to release`,
  });

  res.json({
    entity_type: row.entity_type,
    entity_id: row.entity_id,
    student_no: row.student_no,
    full_name: record.full_name,
    record,
  });
});

/* ------------------------------------------------------------------ */
/* Authorized representatives                                          */
/* ------------------------------------------------------------------ */

// A student can name the person who may collect an item for them. The counter
// sees that name on the record and on the printed slip.
router.get("/representatives", (req, res) => {
  const studentNo =
    req.user.role === "student" ? req.user.student_no : text(req.query.student_no, 40);
  assert(studentNo, 400, "Choose a student.");
  requireStudent(studentNo, req.user);
  res.json({ representatives: representativesFor(studentNo) });
});

router.post("/representatives", (req, res) => {
  const studentNo =
    req.user.role === "student" ? req.user.student_no : text(req.body?.student_no, 40);
  assert(studentNo, 400, "Choose a student.");
  if (req.user.role === "student") {
    assert(req.user.student_no === studentNo, 403, "You can only add a person to your own account.");
  } else {
    assert(["registrar", "custodian", "admin"].includes(req.user.role), 403, "Staff access required.");
  }
  const student = findStudent(studentNo);
  assert(student, 404, "Student record not found.");

  const name = text(req.body?.representative_name, 80);
  assert(name, 400, "Enter the representative's full name.");
  assert(
    looksLikeRealName(name),
    400,
    "Enter the representative's real full name, with a first name and a last name."
  );
  const idNumber = text(req.body?.representative_id_number, 60) || null;
  const notes = text(req.body?.notes, 200) || null;
  const now = new Date().toISOString();
  const info = db
    .prepare(
      `INSERT INTO representative_auths
        (student_no, representative_name, representative_id_number, status, notes, created_at, updated_at)
       VALUES (?, ?, ?, 'approved', ?, ?, ?)`
    )
    .run(student.student_no, name, idNumber, notes, now, now);
  const representative = db
    .prepare("SELECT * FROM representative_auths WHERE id = ?")
    .get(info.lastInsertRowid);
  logActivity({
    actor: actorName(req.user),
    action: "named a representative",
    entity: "student",
    entityId: student.student_no,
    detail: `${student.full_name} · ${name}`,
  });
  res.status(201).json({ representative });
});

router.delete("/representatives/:id", (req, res) => {
  const row = db.prepare("SELECT * FROM representative_auths WHERE id = ?").get(req.params.id);
  assert(row, 404, "That representative was not found.");
  if (req.user.role === "student") {
    assert(row.student_no === req.user.student_no, 403, "You can only remove a person from your own account.");
  }
  db.prepare("DELETE FROM representative_auths WHERE id = ?").run(row.id);
  logActivity({
    actor: actorName(req.user),
    action: "removed a representative",
    entity: "student",
    entityId: row.student_no,
    detail: row.representative_name,
  });
  res.json({ ok: true });
});

/* ------------------------------------------------------------------ */
/* Bulk record import                                                  */
/* ------------------------------------------------------------------ */

/* One paste creates many records at once, the same way the roster import works.
   A bad line is reported and skipped; it never blocks the good lines. */
router.post("/documents/import", requireRole("registrar", "admin"), (req, res) => {
  const csv = String(req.body?.csv ?? "");
  assert(csv.trim(), 400, "Paste CSV rows or choose a CSV file first.");
  const rows = parseCsv(csv, DOCUMENT_IMPORT_COLUMNS);
  assert(rows.length > 0, 400, "No data rows were found.");
  assert(rows.length <= 500, 400, "Import at most 500 records at a time.");

  const errors = [];
  let created = 0;
  const actor = actorName(req.user);
  const now = new Date().toISOString();

  db.exec("BEGIN");
  try {
    for (const [index, row] of rows.entries()) {
      const line = index + 2;
      const studentNo = text(row.student_no, 40);
      const student = studentNo ? findStudent(studentNo) : null;
      if (!student) {
        errors.push(`Line ${line}: student ${studentNo || "(blank)"} is not on the roster.`);
        continue;
      }
      const docType = text(row.doc_type, 60);
      if (!DOC_TYPES.includes(docType)) {
        errors.push(`Line ${line}: doc_type must be one of ${DOC_TYPES.join(", ")}.`);
        continue;
      }
      const status = (text(row.status, 20) || "requested").toLowerCase();
      if (!DOC_STATUSES.includes(status)) {
        errors.push(`Line ${line}: status must be one of ${DOC_STATUSES.join(", ")}.`);
        continue;
      }
      let dateRequested;
      let dateReady;
      try {
        dateRequested = row.date_requested ? dateValue(row.date_requested, "Date requested") : todayString();
        dateReady = row.date_ready ? dateValue(row.date_ready, "Date ready") : null;
      } catch (err) {
        errors.push(`Line ${line}: ${err.message}`);
        continue;
      }
      if (dateReady && dateReady < dateRequested) {
        errors.push(`Line ${line}: date ready is before date requested.`);
        continue;
      }
      if (["ready", "claimed"].includes(status) && !dateReady) dateReady = todayString();
      const info = db
        .prepare(
          `INSERT INTO documents
            (student_no, doc_type, status, date_requested, date_ready, remarks, encoded_by, updated_by, created_at, updated_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
        )
        .run(
          student.student_no,
          docType,
          status,
          dateRequested,
          dateReady,
          text(row.remarks, 500) || null,
          actor,
          actor,
          now,
          now
        );
      const id = Number(info.lastInsertRowid);
      logActivity({
        actor,
        action: "imported document record",
        entity: "document",
        entityId: id,
        detail: `${student.student_no} · ${docType} · ${status}`,
      });
      logStatusTimeline({
        entity: "document",
        entityId: id,
        studentNo: student.student_no,
        status,
        title: `${docType}: ${status} (imported)`,
        actor,
      });
      if (status === "claimed") {
        createClaimReceipt({
          entityType: "document",
          requestId: id,
          studentNo: student.student_no,
          itemDescription: docType,
          office: "Registrar's Office",
          releasedBy: actor,
        });
      }
      created += 1;
    }
    db.exec("COMMIT");
  } catch (error) {
    db.exec("ROLLBACK");
    throw error;
  }

  logActivity({
    actor,
    action: "imported document records",
    entity: "document",
    detail: `${created} added, ${errors.length} skipped`,
  });
  res.status(201).json({ created, errors });
});

router.post("/uniforms/import", requireRole("custodian", "admin"), (req, res) => {
  const csv = String(req.body?.csv ?? "");
  assert(csv.trim(), 400, "Paste CSV rows or choose a CSV file first.");
  const rows = parseCsv(csv, UNIFORM_IMPORT_COLUMNS);
  assert(rows.length > 0, 400, "No data rows were found.");
  assert(rows.length <= 500, 400, "Import at most 500 records at a time.");

  const errors = [];
  let created = 0;
  const actor = actorName(req.user);
  const now = new Date().toISOString();
  // Imported orders never move stock: a past claim is already counted in the
  // shelf total. New orders and ready items are the useful rows here.
  const allowedStatuses = ["ordered", "ready", "cancelled"];

  db.exec("BEGIN");
  try {
    for (const [index, row] of rows.entries()) {
      const line = index + 2;
      const studentNo = text(row.student_no, 40);
      const student = studentNo ? findStudent(studentNo) : null;
      if (!student) {
        errors.push(`Line ${line}: student ${studentNo || "(blank)"} is not on the roster.`);
        continue;
      }
      const category = text(row.category, 20);
      if (!CATEGORIES.includes(category)) {
        errors.push(`Line ${line}: category must be PE, General or Nursing.`);
        continue;
      }
      const status = (text(row.status, 20) || "ordered").toLowerCase();
      if (!allowedStatuses.includes(status)) {
        errors.push(`Line ${line}: status must be ordered, ready or cancelled.`);
        continue;
      }
      let item = null;
      let size = null;
      if (category === "PE") {
        item = text(row.item, 20);
        size = text(row.size, 10).toUpperCase();
        if (!PE_ITEM_NAMES.includes(item)) {
          errors.push(`Line ${line}: item must be Pants or Shirt.`);
          continue;
        }
        if (!PE_ITEM_SIZES[item].includes(size)) {
          errors.push(`Line ${line}: ${item} sizes are ${sizeRangeLabel(item)} only.`);
          continue;
        }
      }
      let dateOrdered;
      let timeOrdered;
      try {
        dateOrdered = row.date_ordered ? dateValue(row.date_ordered, "Date ordered") : todayString();
        timeOrdered = row.time_ordered ? timeValue(row.time_ordered, "Time ordered") : nowTimeString();
      } catch (err) {
        errors.push(`Line ${line}: ${err.message}`);
        continue;
      }
      const info = db
        .prepare(
          `INSERT INTO uniform_orders
            (student_no, category, item, size, quantity, status, tailoring_status, date_ordered, time_ordered,
             remarks, encoded_by, updated_by, inventory_deducted, created_at, updated_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 0, ?, ?)`
        )
        .run(
          student.student_no,
          category,
          item,
          size,
          1,
          status,
          category === "PE" ? null : "queued",
          dateOrdered,
          timeOrdered,
          text(row.remarks, 500) || null,
          actor,
          actor,
          now,
          now
        );
      const id = Number(info.lastInsertRowid);
      logActivity({
        actor,
        action: "imported uniform order",
        entity: "uniform",
        entityId: id,
        detail: `${student.student_no} · ${category}${item ? ` ${item}` : ""} · ${status}`,
      });
      logStatusTimeline({
        entity: "uniform",
        entityId: id,
        studentNo: student.student_no,
        status,
        title: `${category}${item ? ` ${item}` : ""}: ${status} (imported)`,
        actor,
      });
      created += 1;
    }
    db.exec("COMMIT");
  } catch (error) {
    db.exec("ROLLBACK");
    throw error;
  }

  logActivity({
    actor,
    action: "imported uniform orders",
    entity: "uniform",
    detail: `${created} added, ${errors.length} skipped`,
  });
  res.status(201).json({ created, errors });
});

/* ------------------------------------------------------------------ */
/* Queue report and daily release sheet                                */
/* ------------------------------------------------------------------ */

router.get("/reports/queue", requireStaff, (req, res) => {
  const scope = deskScope(req.user.role);
  const windowDays = pickupWindowDays();

  const documentRows =
    scope === "uniforms"
      ? []
      : db
          .prepare(
            `SELECT doc_type AS key,
                    COUNT(*) AS total,
                    SUM(CASE WHEN status = 'ready' THEN 1 ELSE 0 END) AS ready,
                    SUM(CASE WHEN status = 'claimed' THEN 1 ELSE 0 END) AS claimed,
                    SUM(CASE WHEN status IN ('requested', 'processing') THEN 1 ELSE 0 END) AS pending,
                    ROUND(AVG(CASE WHEN status IN ('ready', 'claimed') AND date_requested IS NOT NULL
                        THEN DATEDIFF(LEFT(COALESCE(date_ready, updated_at), 10), LEFT(date_requested, 10)) END), 1) AS avg_days_to_ready,
                    ROUND(AVG(CASE WHEN status = 'claimed' AND date_ready IS NOT NULL
                        THEN DATEDIFF(LEFT(updated_at, 10), LEFT(date_ready, 10)) END), 1) AS avg_days_to_claim
               FROM documents GROUP BY doc_type ORDER BY doc_type`
          )
          .all();

  const uniformRows =
    scope === "documents"
      ? []
      : db
          .prepare(
            `SELECT category AS key,
                    COUNT(*) AS total,
                    SUM(CASE WHEN status = 'ready' THEN 1 ELSE 0 END) AS ready,
                    SUM(CASE WHEN status = 'claimed' THEN 1 ELSE 0 END) AS claimed,
                    SUM(CASE WHEN status = 'ordered' THEN 1 ELSE 0 END) AS pending,
                    ROUND(AVG(CASE WHEN status IN ('ready', 'claimed')
                        THEN DATEDIFF(LEFT(COALESCE(updated_at, date_ordered), 10), LEFT(date_ordered, 10)) END), 1) AS avg_days_to_ready,
                    ROUND(AVG(CASE WHEN status = 'claimed'
                        THEN DATEDIFF(LEFT(updated_at, 10), LEFT(date_ordered, 10)) END), 1) AS avg_days_to_claim
               FROM uniform_orders GROUP BY category ORDER BY category`
          )
          .all();

  const readyRows = [];
  if (scope !== "uniforms") {
    readyRows.push(
      ...db
        .prepare(
          `SELECT 'document' AS kind, d.id, d.student_no, s.full_name, d.doc_type AS item,
                  COALESCE(d.date_ready, d.updated_at) AS ready_since
             FROM documents d JOIN students s ON s.student_no = d.student_no
            WHERE d.status = 'ready'`
        )
        .all()
        .map((row) => ({ ...row, office: "Registrar's Office" }))
    );
  }
  if (scope !== "documents") {
    readyRows.push(
      ...db
        .prepare(
          `SELECT 'uniform' AS kind, u.id, u.student_no, s.full_name,
                  u.category || COALESCE(' ' || u.item, '') || COALESCE(' · ' || u.size, '') AS item,
                  u.updated_at AS ready_since
             FROM uniform_orders u JOIN students s ON s.student_no = u.student_no
            WHERE u.status = 'ready'`
        )
        .all()
        .map((row) => ({ ...row, office: "Property Office" }))
    );
  }

  const day = 86_400_000;
  const oldest = readyRows
    .map((row) => {
      const waited = Math.max(0, Math.floor((Date.now() - Date.parse(row.ready_since)) / day));
      return { ...row, days_waiting: waited, pickup_until: pickupDeadline(row.ready_since), overdue: waited > windowDays };
    })
    .sort((a, b) => b.days_waiting - a.days_waiting)
    .slice(0, 10);

  const totalsFor = (rows) =>
    rows.reduce(
      (sum, row) => ({
        total: sum.total + Number(row.total || 0),
        ready: sum.ready + Number(row.ready || 0),
        claimed: sum.claimed + Number(row.claimed || 0),
        pending: sum.pending + Number(row.pending || 0),
      }),
      { total: 0, ready: 0, claimed: 0, pending: 0 }
    );

  res.json({
    scope,
    window_days: windowDays,
    documents: { rows: documentRows, totals: totalsFor(documentRows) },
    uniforms: { rows: uniformRows, totals: totalsFor(uniformRows) },
    oldest,
    overdue: oldest.filter((row) => row.overdue).length,
    generated_at: new Date().toISOString(),
  });
});

router.get("/reports/release-sheet", requireStaff, (req, res) => {
  const scope = deskScope(req.user.role);
  const mode = text(req.query.mode, 10) === "ready" ? "ready" : "claimed";
  const date = dateValue(req.query.date || todayString(), "Date") || todayString();
  const rows = [];

  if (mode === "claimed") {
    const receipts = db
      .prepare(
        `SELECT r.entity_type, r.student_no, s.full_name, r.item_description AS item, r.office,
                r.receipt_number AS reference, r.released_by, r.released_at AS at
           FROM claim_receipts r JOIN students s ON s.student_no = r.student_no
          WHERE substring(r.released_at, 1, 10) = ?
          ORDER BY r.released_at`
      )
      .all(date);
    for (const row of receipts) {
      const kind = row.entity_type === "document" ? "document" : "uniform";
      if (kind === "document" && scope === "uniforms") continue;
      if (kind === "uniform" && scope === "documents") continue;
      rows.push({ ...row, kind });
    }
  } else {
    if (scope !== "uniforms") {
      rows.push(
        ...db
          .prepare(
            `SELECT 'document' AS kind, d.student_no, s.full_name, d.doc_type AS item,
                    'Registrar''s Office' AS office, NULL AS reference, NULL AS released_by,
                    COALESCE(d.date_ready, d.updated_at) AS at
               FROM documents d JOIN students s ON s.student_no = d.student_no
              WHERE d.status = 'ready'
                AND substring(COALESCE(d.date_ready, d.updated_at), 1, 10) = ?
              ORDER BY s.full_name`
          )
          .all(date)
      );
    }
    if (scope !== "documents") {
      rows.push(
        ...db
          .prepare(
            `SELECT 'uniform' AS kind, u.student_no, s.full_name,
                    u.category || COALESCE(' ' || u.item, '') || COALESCE(' · ' || u.size, '') AS item,
                    'Property Office' AS office, NULL AS reference, NULL AS released_by,
                    u.updated_at AS at
               FROM uniform_orders u JOIN students s ON s.student_no = u.student_no
              WHERE u.status = 'ready' AND substring(u.updated_at, 1, 10) = ?
              ORDER BY s.full_name`
          )
          .all(date)
      );
    }
  }

  res.json({
    mode,
    date,
    window_days: pickupWindowDays(),
    rows: rows.map((row) => ({ ...row, pickup_until: mode === "ready" ? pickupDeadline(row.at) : null })),
  });
});

/* ------------------------------------------------------------------ */
/* Undo a status change                                                */
/* ------------------------------------------------------------------ */

// Restoring the previous status goes through the same update path as a normal
// change, so the timeline, student notice and P.E. stock all stay correct.
router.post("/undo/:id", requireStaff, (req, res) => {
  const change = db.prepare("SELECT * FROM status_changes WHERE id = ?").get(Number(req.params.id));
  assert(change, 404, "That change was not found.");
  assert(!change.undone_at, 409, "That change was already undone.");
  const scope = deskScope(req.user.role);
  assert(
    scope === "all" ||
      (scope === "documents" && change.entity === "document") ||
      (scope === "uniforms" && change.entity === "uniform"),
    403,
    "That change belongs to the other office."
  );
  const latest = db
    .prepare(
      "SELECT id FROM status_changes WHERE entity = ? AND entity_id = ? ORDER BY id DESC LIMIT 1"
    )
    .get(change.entity, change.entity_id);
  assert(latest && latest.id === change.id, 409, "Undo the newest change for this record first.");

  const updated =
    change.entity === "document"
      ? applyDocumentPatch(req.user, change.entity_id, { status: change.from_status })
      : applyUniformPatch(req.user, change.entity_id, { status: change.from_status });
  db.prepare("UPDATE status_changes SET undone_at = ? WHERE id = ?").run(
    new Date().toISOString(),
    change.id
  );

  res.json({ ok: true, entity: change.entity, entity_id: change.entity_id, status: updated.status });
});

/* ------------------------------------------------------------------ */
/* Database browser (admin only)                                        */
/* ------------------------------------------------------------------ */

// The admin sees the real MySQL tables and their rows. A table name from
// the URL is checked against information_schema first, so it is safe to quote
// it into the SQL text.
function checkedTableName(name) {
  const found = db
    .prepare(
      "SELECT table_name AS tablename FROM information_schema.tables WHERE table_schema = DATABASE() AND table_name = ?"
    )
    .get(String(name));
  assert(found, 404, "That table was not found.");
  return found.tablename;
}

// Long values (profile photos are stored as text) would make the page slow, so
// the browser shows a shortened copy.
function shortValue(value) {
  if (value === null || value === undefined) return null;
  if (value instanceof Date) return value.toISOString();
  if (typeof value === "object") return JSON.stringify(value);
  if (typeof value === "string" && value.length > 120) {
    return `${value.slice(0, 120)}… (${value.length} characters)`;
  }
  return value;
}

router.get("/database/tables", requireRole("admin"), (_req, res) => {
  const tables = db
    .prepare(
      "SELECT table_name AS tablename FROM information_schema.tables WHERE table_schema = DATABASE() AND table_type = 'BASE TABLE' ORDER BY table_name"
    )
    .all();
  res.json({
    tables: tables.map(({ tablename }) => {
      const counted = db.prepare(`SELECT count(*) AS total FROM \`${tablename}\``).get();
      return { name: tablename, rows: Number(counted?.total ?? 0) };
    }),
  });
});

router.get("/database/tables/:name", requireRole("admin"), (req, res) => {
  const table = checkedTableName(req.params.name);
  const asked = Number(req.query.limit);
  const limit = Number.isFinite(asked) && asked > 0 ? Math.min(Math.floor(asked), 200) : 50;
  const columns = db
    .prepare(
      "SELECT column_name, data_type FROM information_schema.columns WHERE table_schema = DATABASE() AND table_name = ? ORDER BY ordinal_position"
    )
    .all(table);
  const rows = db.prepare(`SELECT * FROM \`${table}\` LIMIT ${limit}`).all();
  res.json({
    table,
    limit,
    columns: columns.map((column) => ({ name: column.column_name, type: column.data_type })),
    rows: rows.map((row) => {
      const out = {};
      for (const [key, value] of Object.entries(row)) out[key] = shortValue(value);
      return out;
    }),
  });
});

export default router;
