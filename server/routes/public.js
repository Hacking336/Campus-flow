/**
 * Routes that need no login: the front-door status check and the reminder job.
 *
 * The status check only answers "is something ready", and only when the student
 * number and the last name both match. It never returns marks, remarks or other
 * records. Lookups are rate limited per address so the roster cannot be guessed
 * quickly.
 */
import { Router } from "express";
import { db, getSetting } from "../db.js";
import { runReminders } from "../reminders.js";

const router = Router();

const LIMIT = 12;
const WINDOW_MS = 60_000;
const hits = new Map();

function limited(key) {
  const now = Date.now();
  const entry = hits.get(key);
  if (!entry || entry.reset < now) {
    hits.set(key, { count: 1, reset: now + WINDOW_MS });
    return false;
  }
  entry.count += 1;
  return entry.count > LIMIT;
}

function readyUntil(dateValue) {
  const days = Math.max(1, Number(getSetting("pickup_window_days", "30")) || 30);
  const start = Date.parse(dateValue);
  if (!Number.isFinite(start)) return null;
  return new Date(start + days * 86_400_000).toISOString().slice(0, 10);
}

function label(row) {
  return row.category
    ? `${row.category}${row.item ? ` ${row.item}` : ""}${row.size ? ` · ${row.size}` : ""}`
    : row.doc_type;
}

router.post("/status/check", (req, res) => {
  const key = req.ip || req.socket?.remoteAddress || "unknown";
  if (limited(key)) {
    return res.status(429).json({ error: "Too many checks. Wait one minute and try again." });
  }

  const studentNo = String(req.body?.student_no ?? "").trim();
  const lastName = String(req.body?.last_name ?? "").trim().toLowerCase();
  if (!studentNo || !lastName) {
    return res.status(400).json({ error: "Enter your student number and your last name." });
  }

  const student = db
    .prepare("SELECT * FROM students WHERE student_no = ? COLLATE NOCASE")
    .get(studentNo);
  const matches =
    student && String(student.full_name || "").trim().toLowerCase().split(/\s+/).pop() === lastName;
  if (!matches) {
    return res.status(404).json({ error: "No record matched that student number and last name." });
  }

  const documents = db
    .prepare(
      `SELECT id, doc_type, date_ready, updated_at FROM documents
        WHERE student_no = ? AND status = 'ready' ORDER BY COALESCE(date_ready, updated_at)`
    )
    .all(student.student_no);
  const uniforms = db
    .prepare(
      `SELECT id, category, item, size, updated_at FROM uniform_orders
        WHERE student_no = ? AND status = 'ready' ORDER BY updated_at`
    )
    .all(student.student_no);
  const pendingDocuments = db
    .prepare(
      "SELECT COUNT(*) AS n FROM documents WHERE student_no = ? AND status IN ('requested', 'processing')"
    )
    .get(student.student_no).n;
  const pendingUniforms = db
    .prepare("SELECT COUNT(*) AS n FROM uniform_orders WHERE student_no = ? AND status = 'ordered'")
    .get(student.student_no).n;

  const ready = [
    ...documents.map((row) => ({
      kind: "document",
      item: label(row),
      office: "Registrar's Office",
      ready_since: row.date_ready || row.updated_at,
      pickup_until: readyUntil(row.date_ready || row.updated_at),
    })),
    ...uniforms.map((row) => ({
      kind: "uniform",
      item: label(row),
      office: "Property Office",
      ready_since: row.updated_at,
      pickup_until: readyUntil(row.updated_at),
    })),
  ];

  const firstName = String(student.full_name || "").trim().split(/\s+/)[0];
  res.json({
    student_no: student.student_no,
    first_name: firstName,
    program: student.program || null,
    ready,
    pending: Number(pendingDocuments) + Number(pendingUniforms),
    office_hours: getSetting("office_hours", "Mon–Fri · 8:00 AM – 4:30 PM"),
    pickup_note: getSetting("pickup_note", ""),
  });
});

/* The daily reminder job. GitHub Actions calls it with a shared key, so the
   schedule works without a staff session. Without REMINDER_KEY the route stays
   closed instead of becoming a way to send mail to everyone. */
router.post("/reminders/run", (req, res) => {
  const expected = (process.env.REMINDER_KEY || "").trim();
  const provided = String(req.headers["x-reminder-key"] || "").trim();
  if (!expected || provided !== expected) {
    return res.status(401).json({ error: "Reminder key required." });
  }
  const result = runReminders();
  res.json(result);
});

export default router;
