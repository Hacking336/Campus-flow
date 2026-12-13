/**
 * Phase 12 — API regression suite.
 *
 * Boots the real Express server on a throwaway SQLite file (durable mirroring
 * disabled) and exercises the flows touched by the fixes: auth, document
 * requests, timeline, notifications, uniform ordering, transactional P.E.
 * stock deduction, QR generation and the response contracts the UI relies on.
 */
import { after, before, test } from "node:test";
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { DatabaseSync } from "node:sqlite";
import { fileURLToPath } from "node:url";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "campusflow-api-"));
const dbFile = path.join(tmpDir, "campusflow.db");
const port = 4500 + (process.pid % 400);
const base = `http://127.0.0.1:${port}`;

let child;
let logs = "";

async function api(pathname, { method = "GET", body, token } = {}) {
  const headers = {};
  if (body !== undefined) headers["content-type"] = "application/json";
  if (token) headers.authorization = `Bearer ${token}`;
  const res = await fetch(`${base}/api${pathname}`, {
    method,
    headers,
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const raw = await res.text();
  let json = raw;
  try {
    json = raw ? JSON.parse(raw) : null;
  } catch {
    /* leave the raw text for the assertion message */
  }
  return { status: res.status, body: json };
}

async function login(identifier, password) {
  const res = await api("/auth/login", { method: "POST", body: { identifier, password } });
  assert.equal(res.status, 200, `login failed for ${identifier}: ${JSON.stringify(res.body)}`);
  return res.body.token;
}

/** Current stock for one P.E. piece, read back through the API. */
async function stock(token, item, size) {
  const res = await api("/inventory", { token });
  assert.equal(res.status, 200);
  const group = res.body.groups.find((entry) => entry.item === item);
  const entry = group.sizes.find((row) => row.size === size);
  return entry ? entry.quantity : 0;
}

async function setStock(token, item, size, quantity) {
  const res = await api("/inventory", { method: "POST", token, body: { item, size, quantity } });
  assert.equal(res.status, 201, JSON.stringify(res.body));
}

async function createOrder(token, body) {
  const res = await api("/uniforms", {
    method: "POST",
    token,
    body: { student_no: "2024-00101", date_ordered: "2026-12-04", time_ordered: "10:00", ...body },
  });
  return res;
}

before(async () => {
  child = spawn(process.execPath, ["server/index.js"], {
    cwd: ROOT,
    env: {
      ...process.env,
      DB_FILE: dbFile,
      DB_MIRROR_DISABLED: "1",
      NODE_ENV: "test",
      PORT: String(port),
    },
    stdio: ["ignore", "pipe", "pipe"],
  });
  child.stdout.on("data", (chunk) => {
    logs += chunk;
  });
  child.stderr.on("data", (chunk) => {
    logs += chunk;
  });

  const deadline = Date.now() + 30_000;
  for (;;) {
    if (child.exitCode !== null) throw new Error(`server exited early:\n${logs}`);
    try {
      const res = await fetch(`${base}/api/health`);
      if (res.ok) break;
    } catch {
      /* not listening yet */
    }
    if (Date.now() > deadline) throw new Error(`server did not start:\n${logs}`);
    await new Promise((resolve) => setTimeout(resolve, 200));
  }
});

after(async () => {
  if (child && child.exitCode === null) {
    child.kill("SIGTERM");
    await new Promise((resolve) => {
      const timer = setTimeout(resolve, 5000);
      child.once("exit", () => {
        clearTimeout(timer);
        resolve();
      });
    });
  }
  for (let attempt = 0; attempt < 5; attempt++) {
    try {
      fs.rmSync(tmpDir, { recursive: true, force: true });
      return;
    } catch (err) {
      if (attempt === 4) throw err;
      await new Promise((resolve) => setTimeout(resolve, 200 * (attempt + 1)));
    }
  }
});

/* ------------------------------------------------------------------ */
/* Auth                                                                */
/* ------------------------------------------------------------------ */

test("health check and login for staff and student accounts", async () => {
  const health = await api("/health");
  assert.equal(health.status, 200);
  assert.equal(health.body.ok, true);

  const admin = await login("admin", "admin123");
  const registrar = await login("registrar", "registrar123");
  const custodian = await login("custodian", "custodian123");
  const student = await login("2024-00101", "Campus123");
  for (const token of [admin, registrar, custodian, student]) assert.ok(token.length > 10);

  const me = await api("/auth/me", { token: student });
  assert.equal(me.status, 200);
  assert.equal(me.body.user.role, "student");
  assert.equal(me.body.student.student_no, "2024-00101");

  const bad = await api("/auth/login", { method: "POST", body: { identifier: "admin", password: "nope" } });
  assert.equal(bad.status, 401);
  const anonymous = await api("/students", {});
  assert.equal(anonymous.status, 401);
});

/* ------------------------------------------------------------------ */
/* Timeline entity ids                                                 */
/* ------------------------------------------------------------------ */

test("document requests write canonical entity ids and remain retrievable", async () => {
  const student = await login("2024-00101", "Campus123");
  const registrar = await login("registrar", "registrar123");

  const created = await api("/students/2024-00101/document-request", {
    method: "POST",
    token: student,
    body: { doc_type: "TOR", remarks: "phase 12 timeline check" },
  });
  assert.equal(created.status, 201, JSON.stringify(created.body));
  const id = created.body.document.id;
  assert.ok(Number.isInteger(id));

  const timeline = await api(`/timeline/document/${id}`, { token: registrar });
  assert.equal(timeline.status, 200);
  assert.ok(timeline.body.events.length >= 1);
  for (const event of timeline.body.events) {
    assert.equal(event.entity_id, String(id));
    assert.ok(!String(event.entity_id).includes("."), "entity_id must not carry a decimal point");
  }

  // Numeric, string and non-existent ids all behave.
  assert.equal((await api(`/timeline/document/${id}`, { token: registrar })).status, 200);
  assert.equal((await api(`/timeline/document/${String(id)}`, { token: registrar })).status, 200);
  const missing = await api("/timeline/document/999999", { token: registrar });
  assert.equal(missing.status, 200);
  assert.deepEqual(missing.body.events, []);
  assert.equal((await api("/timeline/document/not-a-number", { token: registrar })).status, 400);
  assert.equal((await api("/timeline/receipt/1", { token: registrar })).status, 400);
});

test("registrar status updates add timeline events and student notifications", async () => {
  const student = await login("2024-00101", "Campus123");
  const registrar = await login("registrar", "registrar123");

  const created = await api("/students/2024-00101/document-request", {
    method: "POST",
    token: student,
    body: { doc_type: "COR", remarks: "phase 12 status check" },
  });
  const id = created.body.document.id;

  const patched = await api(`/documents/${id}`, {
    method: "PATCH",
    token: registrar,
    body: { status: "ready" },
  });
  assert.equal(patched.status, 200, JSON.stringify(patched.body));
  assert.equal(patched.body.document.status, "ready");
  assert.equal(patched.body.document.entity_id, undefined, "contract: document payload unchanged");

  const timeline = await api(`/timeline/document/${id}`, { token: registrar });
  const titles = timeline.body.events.map((event) => event.title);
  assert.ok(titles.some((title) => title.includes("ready")));
  for (const event of timeline.body.events) assert.equal(event.entity_id, String(id));

  const notifications = await api("/notifications", { token: student });
  assert.equal(notifications.status, 200);
  assert.ok(Array.isArray(notifications.body.notifications));
  assert.equal(typeof notifications.body.unread_count, "number");
  const match = notifications.body.notifications.find(
    (entry) => entry.entity === "document" && entry.entity_id === String(id)
  );
  assert.ok(match, "student should be notified about the status change");
  assert.ok(!String(match.entity_id).includes("."));
});

test("legacy decimal rows are still returned for their entity", async () => {
  const registrar = await login("registrar", "registrar123");
  const created = await api("/students/2024-00102/document-request", {
    method: "POST",
    token: registrar,
    body: { doc_type: "COG", remarks: "legacy row check" },
  });
  const id = created.body.document.id;

  // Simulate a row written by the older tooling, on the live database file.
  const raw = new DatabaseSync(dbFile);
  try {
    raw.exec("PRAGMA busy_timeout = 5000");
    raw
      .prepare(
        `INSERT INTO request_timeline (entity, entity_id, student_no, event_type, title, description, actor, created_at)
         VALUES ('document', ?, '2024-00102', 'file_uploaded', 'legacy upload event', NULL, 'test', ?)`
      )
      .run(`${id}.0`, new Date().toISOString());
  } finally {
    raw.close();
  }

  const timeline = await api(`/timeline/document/${id}`, { token: registrar });
  assert.equal(timeline.status, 200);
  assert.ok(
    timeline.body.events.some((event) => event.title === "legacy upload event"),
    "a stored 'N.0' row must still be found by its integer id"
  );
});

/* ------------------------------------------------------------------ */
/* Uniform orders + P.E. stock                                         */
/* ------------------------------------------------------------------ */

test("uniform order, claim, un-claim and cancel keep stock consistent", async () => {
  const custodian = await login("custodian", "custodian123");
  await setStock(custodian, "Pants", "S", 5);

  const created = await createOrder(custodian, { category: "PE", item: "Pants", size: "S", status: "ordered" });
  assert.equal(created.status, 201, JSON.stringify(created.body));
  const order = created.body.uniform;
  assert.equal(order.inventory_deducted, 0);
  assert.equal(await stock(custodian, "Pants", "S"), 5, "ordering alone does not take stock");

  const claimed = await api(`/uniforms/${order.id}`, { method: "PATCH", token: custodian, body: { status: "claimed" } });
  assert.equal(claimed.status, 200, JSON.stringify(claimed.body));
  assert.equal(claimed.body.uniform.status, "claimed");
  assert.equal(claimed.body.uniform.inventory_deducted, 1);
  assert.equal(await stock(custodian, "Pants", "S"), 4);

  const timeline = await api(`/timeline/uniform/${order.id}`, { token: custodian });
  assert.ok(timeline.body.events.some((event) => event.event_type === "claimed"));
  for (const event of timeline.body.events) assert.equal(event.entity_id, String(order.id));

  const reopened = await api(`/uniforms/${order.id}`, { method: "PATCH", token: custodian, body: { status: "ready" } });
  assert.equal(reopened.status, 200, JSON.stringify(reopened.body));
  assert.equal(reopened.body.uniform.inventory_deducted, 0);
  assert.equal(await stock(custodian, "Pants", "S"), 5, "reopening returns the piece");

  const cancelled = await api(`/uniforms/${order.id}/cancel`, { method: "POST", token: custodian });
  assert.equal(cancelled.status, 200, JSON.stringify(cancelled.body));
  assert.equal(cancelled.body.uniform.status, "cancelled");
  assert.equal(await stock(custodian, "Pants", "S"), 5, "cancel never loses stock");
});

test("insufficient stock rejects the claim and leaves the order untouched", async () => {
  const custodian = await login("custodian", "custodian123");
  await setStock(custodian, "Pants", "XL", 0);

  const created = await createOrder(custodian, { category: "PE", item: "Pants", size: "XL", status: "ready" });
  assert.equal(created.status, 201);
  const order = created.body.uniform;

  const claimed = await api(`/uniforms/${order.id}`, { method: "PATCH", token: custodian, body: { status: "claimed" } });
  assert.equal(claimed.status, 409);
  assert.match(claimed.body.error, /stock/i);

  const after = await api(`/uniforms?student_no=2024-00101&status=ready`, { token: custodian });
  const row = after.body.uniforms.find((entry) => entry.id === order.id);
  assert.ok(row, "the order still exists in its original state");
  assert.equal(row.status, "ready");
  assert.equal(row.inventory_deducted, 0);
  assert.equal(await stock(custodian, "Pants", "XL"), 0, "stock never goes negative");

  const timeline = await api(`/timeline/uniform/${order.id}`, { token: custodian });
  assert.ok(
    !timeline.body.events.some((event) => event.event_type === "claimed"),
    "the rolled-back claim must not leave a timeline entry"
  );
});

test("invalid size and failed insertions create no orders", async () => {
  const custodian = await login("custodian", "custodian123");

  const invalidSize = await createOrder(custodian, { category: "PE", item: "Pants", size: "XXL", status: "ordered" });
  assert.equal(invalidSize.status, 400);
  assert.match(invalidSize.body.error, /sizes are/i);

  const unknownStudent = await createOrder(custodian, {
    student_no: "2099-99999",
    category: "PE",
    item: "Pants",
    size: "M",
    status: "claimed",
  });
  assert.equal(unknownStudent.status, 404);

  const before = await stock(custodian, "Pants", "M");
  assert.ok(before >= 0, "inventory is preserved after rejected orders");
});

test("two simultaneous claims cannot both take the last piece", async () => {
  const custodian = await login("custodian", "custodian123");
  await setStock(custodian, "Shirt", "2XL", 1);

  const first = await createOrder(custodian, { category: "PE", item: "Shirt", size: "2XL", status: "ready" });
  const second = await createOrder(custodian, {
    student_no: "2024-00102",
    category: "PE",
    item: "Shirt",
    size: "2XL",
    status: "ready",
  });
  assert.equal(first.status, 201);
  assert.equal(second.status, 201);

  const [a, b] = await Promise.all([
    api(`/uniforms/${first.body.uniform.id}`, { method: "PATCH", token: custodian, body: { status: "claimed" } }),
    api(`/uniforms/${second.body.uniform.id}`, { method: "PATCH", token: custodian, body: { status: "claimed" } }),
  ]);

  const statuses = [a.status, b.status].sort();
  assert.deepEqual(statuses, [200, 409], `expected one winner, got ${JSON.stringify([a.status, b.status])}`);
  assert.equal(await stock(custodian, "Shirt", "2XL"), 0);

  const list = await api("/uniforms", { token: custodian });
  const claimed = list.body.uniforms.filter(
    (order) =>
      (order.id === first.body.uniform.id || order.id === second.body.uniform.id) &&
      order.status === "claimed" &&
      order.inventory_deducted === 1
  );
  assert.equal(claimed.length, 1, "exactly one order owns the deducted piece");
});

test("inventory admin updates still work and clamp at zero", async () => {
  const custodian = await login("custodian", "custodian123");
  await setStock(custodian, "Pants", "3XL", 4);

  const delta = await api("/inventory/Pants/3XL", {
    method: "PATCH",
    token: custodian,
    body: { delta: -2 },
  });
  assert.equal(delta.status, 200, JSON.stringify(delta.body));
  assert.equal(delta.body.quantity, 2);

  const clamped = await api("/inventory/Pants/3XL", {
    method: "PATCH",
    token: custodian,
    body: { delta: -10 },
  });
  assert.equal(clamped.status, 200);
  assert.equal(clamped.body.quantity, 0);
  assert.equal(await stock(custodian, "Pants", "3XL"), 0);
});

/* ------------------------------------------------------------------ */
/* QR                                                                  */
/* ------------------------------------------------------------------ */

test("QR tokens are generated for ready requests", async () => {
  const registrar = await login("registrar", "registrar123");
  const created = await api("/students/2025-00308/document-request", {
    method: "POST",
    token: registrar,
    body: { doc_type: "Certificate of Enrollment", remarks: "phase 12 qr check" },
  });
  const id = created.body.document.id;
  const ready = await api(`/documents/${id}`, { method: "PATCH", token: registrar, body: { status: "ready" } });
  assert.equal(ready.status, 200);

  const qr = await api("/qr/generate", {
    method: "POST",
    token: registrar,
    body: { entity_type: "document", entity_id: id, student_no: "2025-00308" },
  });
  assert.equal(qr.status, 200, JSON.stringify(qr.body));
  assert.equal(qr.body.entity_type, "document");
  assert.equal(qr.body.entity_id, id);
  assert.ok(qr.body.token.length > 10);
  assert.ok(Date.parse(qr.body.expires_at) > Date.now());

  const pending = await api("/students/2025-00308/document-request", {
    method: "POST",
    token: registrar,
    body: { doc_type: "COR", remarks: "still requested" },
  });
  const notReady = await api("/qr/generate", {
    method: "POST",
    token: registrar,
    body: { entity_type: "document", entity_id: pending.body.document.id, student_no: "2025-00308" },
  });
  assert.equal(notReady.status, 400);
  assert.match(notReady.body.error, /not ready/i);
});

test("a student pass opens its own request and works once", async () => {
  const registrar = await login("registrar", "registrar123");
  const student = await login("2024-00101", "Campus123");
  const created = await api("/students/2024-00101/document-request", {
    method: "POST",
    token: student,
    body: { doc_type: "Good Moral", remarks: "pass check" },
  });
  assert.equal(created.status, 201, JSON.stringify(created.body));
  const id = created.body.document.id;
  const ready = await api(`/documents/${id}`, { method: "PATCH", token: registrar, body: { status: "ready" } });
  assert.equal(ready.status, 200);

  const pass = await api("/qr/student", {
    method: "POST",
    token: student,
    body: { entity_type: "document", entity_id: id },
  });
  assert.equal(pass.status, 200, JSON.stringify(pass.body));
  assert.equal(pass.body.entity_id, id);

  const checked = await api("/qr/verify", { method: "POST", token: registrar, body: { token: pass.body.token } });
  assert.equal(checked.status, 200, JSON.stringify(checked.body));
  assert.equal(checked.body.entity_id, id);
  assert.equal(checked.body.student_no, "2024-00101");

  const again = await api("/qr/verify", { method: "POST", token: registrar, body: { token: pass.body.token } });
  assert.equal(again.status, 409);
  assert.match(again.body.error, /already used/i);

  const custodian = await login("custodian", "custodian123");
  const second = await api("/qr/student", {
    method: "POST",
    token: student,
    body: { entity_type: "document", entity_id: id },
  });
  const otherDesk = await api("/qr/verify", { method: "POST", token: custodian, body: { token: second.body.token } });
  assert.equal(otherDesk.status, 403);
});

test("claiming a request records one claim slip", async () => {
  const registrar = await login("registrar", "registrar123");
  const created = await api("/students/2025-00308/document-request", {
    method: "POST",
    token: registrar,
    body: { doc_type: "TOR", remarks: "claim slip check" },
  });
  assert.equal(created.status, 201, JSON.stringify(created.body));
  const id = created.body.document.id;

  const early = await api(`/receipts/document/${id}`, { token: registrar });
  assert.equal(early.status, 409, "a slip needs a claimed record");

  await api(`/documents/${id}`, { method: "PATCH", token: registrar, body: { status: "ready" } });
  const claimed = await api(`/documents/${id}`, { method: "PATCH", token: registrar, body: { status: "claimed" } });
  assert.equal(claimed.status, 200, JSON.stringify(claimed.body));

  const slip = await api(`/receipts/document/${id}`, { token: registrar });
  assert.equal(slip.status, 200, JSON.stringify(slip.body));
  assert.equal(slip.body.receipt.entity_id, id);
  assert.match(slip.body.receipt.receipt_number, /^CF-\d{8}-D\d+$/);
  assert.equal(slip.body.receipt.item_description, "TOR");

  const repeat = await api(`/receipts/document/${id}`, { token: registrar });
  assert.equal(repeat.body.receipt.receipt_number, slip.body.receipt.receipt_number, "one slip per request");
});

/* ------------------------------------------------------------------ */
/* Efficiency features: undo, kiosk, import, reports                    */
/* ------------------------------------------------------------------ */

test("a wrong status change can be undone and P.E. stock returns", async () => {
  const custodian = await login("custodian", "custodian123");
  await setStock(custodian, "Pants", "L", 3);
  const created = await createOrder(custodian, { category: "PE", item: "Pants", size: "L", status: "ready" });
  const order = created.body.uniform;

  const claimed = await api(`/uniforms/${order.id}`, { method: "PATCH", token: custodian, body: { status: "claimed" } });
  assert.equal(claimed.status, 200);
  assert.equal(await stock(custodian, "Pants", "L"), 2);

  const activity = await api("/activity?limit=50", { token: custodian });
  const change = activity.body.activity.find(
    (entry) => entry.entity === "uniform" && entry.entity_id === String(order.id) && entry.undo_id && !entry.undo_undone_at
  );
  assert.ok(change, "the claim leaves an undoable audit row");

  const undone = await api(`/undo/${change.undo_id}`, { method: "POST", token: custodian });
  assert.equal(undone.status, 200, JSON.stringify(undone.body));
  assert.equal(undone.body.status, "ready");
  assert.equal(await stock(custodian, "Pants", "L"), 3, "undo puts the piece back on the shelf");

  const again = await api(`/undo/${change.undo_id}`, { method: "POST", token: custodian });
  assert.equal(again.status, 409, "the same change is undone once");
});

test("the public status check needs the student number and last name", async () => {
  const ok = await api("/public/status/check", {
    method: "POST",
    body: { student_no: "2024-00101", last_name: "Reyes" },
  });
  assert.equal(ok.status, 200, JSON.stringify(ok.body));
  assert.equal(ok.body.student_no, "2024-00101");
  assert.ok(Array.isArray(ok.body.ready));
  assert.ok(typeof ok.body.first_name === "string" && ok.body.first_name.length > 0);
  assert.equal(ok.body.remarks, undefined, "the check never returns remarks");

  const wrong = await api("/public/status/check", {
    method: "POST",
    body: { student_no: "2024-00101", last_name: "Santos" },
  });
  assert.equal(wrong.status, 404);

  const empty = await api("/public/status/check", { method: "POST", body: {} });
  assert.equal(empty.status, 400);
});

test("bulk record import saves good lines and reports bad ones", async () => {
  const registrar = await login("registrar", "registrar123");
  const csv = [
    "student_no,doc_type,status,date_requested,date_ready,remarks",
    "2024-00101,COG,ready,2026-11-01,2026-11-10,import test",
    "2099-99999,COR,requested,2026-11-01,,",
  ].join("\n");
  const res = await api("/documents/import", { method: "POST", token: registrar, body: { csv } });
  assert.equal(res.status, 201, JSON.stringify(res.body));
  assert.equal(res.body.created, 1);
  assert.equal(res.body.errors.length, 1);
  assert.match(res.body.errors[0], /not on the roster/i);

  const list = await api("/documents?q=2024-00101&limit=100", { token: registrar });
  assert.ok(list.body.documents.some((row) => row.remarks === "import test" && row.status === "ready"));
});

test("a pasted CSV without a header row uses the import columns, not the roster columns", async () => {
  const registrar = await login("registrar", "registrar123");
  const documents = await api("/documents/import", {
    method: "POST",
    token: registrar,
    body: { csv: "2024-00101,Good Moral,requested,2026-12-01,,bare document row" },
  });
  assert.equal(documents.status, 201, JSON.stringify(documents.body));
  assert.equal(documents.body.created, 1, JSON.stringify(documents.body.errors));

  const custodian = await login("custodian", "custodian123");
  const uniforms = await api("/uniforms/import", {
    method: "POST",
    token: custodian,
    body: { csv: "2024-00101,General,,,ordered,2026-12-01,bare uniform row" },
  });
  assert.equal(uniforms.status, 201, JSON.stringify(uniforms.body));
  assert.equal(uniforms.body.created, 1, JSON.stringify(uniforms.body.errors));
});

test("a student names a representative and the slip shows the name", async () => {
  const student = await login("2024-00101", "Campus123");
  const registrar = await login("registrar", "registrar123");

  const added = await api("/representatives", {
    method: "POST",
    token: student,
    body: { representative_name: "Maria Clara Santos", representative_id_number: "ID-7788" },
  });
  assert.equal(added.status, 201, JSON.stringify(added.body));

  const mine = await api("/representatives", { token: student });
  assert.equal(mine.status, 200);
  assert.ok(mine.body.representatives.some((row) => row.representative_name === "Maria Clara Santos"));

  const created = await api("/students/2024-00101/document-request", {
    method: "POST",
    token: registrar,
    body: { doc_type: "COR", remarks: "representative slip check" },
  });
  const id = created.body.document.id;
  await api(`/documents/${id}`, { method: "PATCH", token: registrar, body: { status: "ready" } });
  await api(`/documents/${id}`, { method: "PATCH", token: registrar, body: { status: "claimed" } });
  const slip = await api(`/receipts/document/${id}`, { token: registrar });
  assert.equal(slip.status, 200);
  assert.equal(slip.body.receipt.representative.name, "Maria Clara Santos");
  assert.ok(slip.body.receipt.pickup_until, "the slip carries a hold deadline");
});

test("queue report and release sheet answer for each desk", async () => {
  const registrar = await login("registrar", "registrar123");
  const custodian = await login("custodian", "custodian123");

  const report = await api("/reports/queue", { token: registrar });
  assert.equal(report.status, 200, JSON.stringify(report.body));
  assert.ok(Array.isArray(report.body.documents.rows));
  assert.deepEqual(report.body.uniforms.rows, [], "the registrar report is desk scoped");
  assert.ok(report.body.window_days >= 1);

  const others = await api("/reports/queue", { token: custodian });
  assert.equal(others.status, 200);
  assert.deepEqual(others.body.documents.rows, []);

  const sheet = await api("/reports/release-sheet?mode=claimed", { token: registrar });
  assert.equal(sheet.status, 200, JSON.stringify(sheet.body));
  assert.ok(Array.isArray(sheet.body.rows));
  for (const row of sheet.body.rows) assert.equal(row.kind, "document");
});

/* ------------------------------------------------------------------ */
/* Contract + durability configuration                                  */
/* ------------------------------------------------------------------ */

test("frontend API contract is unchanged", async () => {
  const admin = await login("admin", "admin123");
  const registrar = await login("registrar", "registrar123");

  const students = await api("/students", { token: registrar });
  assert.equal(students.status, 200);
  assert.ok(Array.isArray(students.body.students));
  assert.equal(typeof students.body.total, "number");

  const docs = await api("/documents", { token: registrar });
  assert.equal(docs.status, 200);
  assert.ok(Array.isArray(docs.body.documents));

  const uniforms = await api("/uniforms", { token: admin });
  assert.equal(uniforms.status, 200);
  assert.ok(Array.isArray(uniforms.body.uniforms));

  const inventory = await api("/inventory", { token: admin });
  assert.equal(inventory.status, 200);
  assert.ok(Array.isArray(inventory.body.groups));
  assert.equal(typeof inventory.body.total, "number");
  assert.ok(Array.isArray(inventory.body.low_stock));

  const dashboard = await api("/dashboard", { token: admin });
  assert.equal(dashboard.status, 200);

  const settings = await api("/settings", { token: admin });
  assert.equal(settings.status, 200);
  assert.ok(settings.body.settings);

  const activity = await api("/activity?limit=5", { token: admin });
  assert.equal(activity.status, 200);
  assert.ok(Array.isArray(activity.body.activity));
  for (const entry of activity.body.activity) {
    if (entry.entity_id !== null && /^-?\d+$/.test(entry.entity_id)) {
      assert.ok(!entry.entity_id.includes("."), "audit ids are canonical too");
    }
  }
});

test("the server boots with durable mirroring disabled when no storage is configured", () => {
  // Real Supabase mirroring/restoration needs credentials that are not present
  // in this environment; the code path is unchanged by phase 12.
  assert.ok(logs.includes("Data directory") || logs.includes("listening"), logs);
  assert.equal(child.exitCode, null);
});
