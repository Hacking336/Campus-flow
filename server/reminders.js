/**
 * Remind students about ready items they have not collected.
 *
 * A record is reminded once: `reminder_sent_at` is stamped after the notice is
 * written, so a daily job never sends the same student two mails for one item.
 * The job is safe to run by hand and safe to run twice.
 */
import { db, getSetting } from "./db.js";
import { sendReminderNotice } from "./mailer.js";

function notifyStudent(studentNo, { title, message, entity, entityId }) {
  const user = db
    .prepare("SELECT id FROM users WHERE student_no = ? AND role = 'student'")
    .get(studentNo);
  if (!user) return;
  db.prepare(
    `INSERT INTO notifications (user_id, title, message, type, entity, entity_id, created_at)
     VALUES (?, ?, ?, 'warning', ?, ?, ?)`
  ).run(user.id, title, message, entity, String(entityId), new Date().toISOString());
}

function daysBetween(from, to = new Date()) {
  const start = Date.parse(from);
  if (!Number.isFinite(start)) return 0;
  return Math.max(0, Math.floor((to.getTime() - start) / 86_400_000));
}

export function runReminders() {
  const days = Math.max(1, Number(getSetting("reminder_days", "7")) || 7);
  const windowDays = Math.max(1, Number(getSetting("pickup_window_days", "30")) || 30);
  const pickupNote = getSetting("pickup_note");
  const cutoff = new Date(Date.now() - days * 86_400_000);
  const now = new Date().toISOString();

  const documents = db
    .prepare(
      `SELECT d.*, s.full_name, s.email
         FROM documents d
         JOIN students s ON s.student_no = d.student_no
        WHERE d.status = 'ready' AND d.reminder_sent_at IS NULL`
    )
    .all()
    .filter((row) => new Date(row.date_ready || row.updated_at) <= cutoff);

  const uniforms = db
    .prepare(
      `SELECT u.*, s.full_name, s.email
         FROM uniform_orders u
         JOIN students s ON s.student_no = u.student_no
        WHERE u.status = 'ready' AND u.reminder_sent_at IS NULL`
    )
    .all()
    .filter((row) => new Date(row.updated_at) <= cutoff);

  let sent = 0;
  for (const row of documents) {
    const waiting = daysBetween(row.date_ready || row.updated_at);
    notifyStudent(row.student_no, {
      title: "Still ready for pick-up",
      message: `Your ${row.doc_type} has been ready for ${waiting} days. Collect it at the Registrar's Office.`,
      entity: "document",
      entityId: row.id,
    });
    sendReminderNotice({
      to: row.email,
      name: row.full_name,
      item: row.doc_type,
      office: "Registrar's Office",
      waitingDays: waiting,
      pickupNote,
    });
    db.prepare("UPDATE documents SET reminder_sent_at = ? WHERE id = ?").run(now, row.id);
    sent += 1;
  }

  for (const row of uniforms) {
    const label = `${row.category}${row.item ? ` ${row.item}` : ""}${row.size ? ` · ${row.size}` : ""}`;
    const waiting = daysBetween(row.updated_at);
    notifyStudent(row.student_no, {
      title: "Still ready for pick-up",
      message: `Your ${label} has been ready for ${waiting} days. Collect it at the Property Office.`,
      entity: "uniform",
      entityId: row.id,
    });
    sendReminderNotice({
      to: row.email,
      name: row.full_name,
      item: label,
      office: "Property Office",
      waitingDays: waiting,
      pickupNote,
    });
    db.prepare("UPDATE uniform_orders SET reminder_sent_at = ? WHERE id = ?").run(now, row.id);
    sent += 1;
  }

  return { days, window_days: windowDays, checked: documents.length + uniforms.length, reminded: sent };
}
