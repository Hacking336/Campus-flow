/**
 * Phase 12 — entity_id normalisation and duplicate-index checks.
 *
 * Runs against a throwaway database file so the working copy under data/ is
 * never touched.
 */
import { after, before, test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "campusflow-entity-"));
process.env.DB_FILE = path.join(tmpDir, "campusflow.db");
process.env.DB_MIRROR_DISABLED = "1";

let db;
let normalizeEntityId;
let logTimelineEvent;
let getTimelineEvents;
let normalizeLegacyEntityIds;

before(async () => {
  const mod = await import("../server/db.js");
  db = mod.db;
  normalizeEntityId = mod.normalizeEntityId;
  logTimelineEvent = mod.logTimelineEvent;
  getTimelineEvents = mod.getTimelineEvents;
  normalizeLegacyEntityIds = mod.normalizeLegacyEntityIds;
});

after(() => {
  db?.close();
  fs.rmSync(tmpDir, { recursive: true, force: true });
});

test("normalizeEntityId returns one canonical form per id", () => {
  assert.equal(normalizeEntityId(16), "16");
  assert.equal(normalizeEntityId(16.0), "16");
  assert.equal(normalizeEntityId("16"), "16");
  assert.equal(normalizeEntityId("16.0"), "16");
  assert.equal(normalizeEntityId(" 16.000 "), "16");
  assert.equal(normalizeEntityId("+7"), "7");
  assert.equal(normalizeEntityId(0), "0");
});

test("normalizeEntityId keeps non-numeric ids and empty input intact", () => {
  assert.equal(normalizeEntityId(null), null);
  assert.equal(normalizeEntityId(undefined), null);
  assert.equal(normalizeEntityId(""), null);
  assert.equal(normalizeEntityId("   "), null);
  assert.equal(normalizeEntityId("Pants M"), "Pants M");
  assert.equal(normalizeEntityId("2024-00101"), "2024-00101");
  assert.equal(normalizeEntityId("16.5"), "16.5");
});

test("timeline writes store the integer id, never a decimal", () => {
  const base = {
    entity: "document",
    studentNo: "2024-00101",
    eventType: "submitted",
    title: "numeric",
    description: null,
    actor: "test",
  };

  logTimelineEvent({ ...base, entityId: 16 });
  logTimelineEvent({ ...base, entityId: 16.0 });
  logTimelineEvent({ ...base, entityId: "16.0" });
  logTimelineEvent({ ...base, entityId: "16" });

  const rows = db
    .prepare("SELECT entity_id FROM request_timeline WHERE title = 'numeric' ORDER BY id")
    .all()
    .map((row) => row.entity_id);
  assert.deepEqual(rows, ["16", "16", "16", "16"]);
});

test("existing legacy rows stay reachable and are repaired in place", () => {
  const insert = db.prepare(
    `INSERT INTO request_timeline (entity, entity_id, student_no, event_type, title, description, actor, created_at)
     VALUES ('uniform', '21.0', '2024-00101', 'claimed', 'legacy row', NULL, 'test', ?)`
  );
  const before = Date.now();
  insert.run(new Date().toISOString());

  // Lookup by the canonical id still finds the legacy row.
  const found = getTimelineEvents({ entity: "uniform", entityId: 21 });
  assert.equal(found.length, 1);
  assert.equal(found[0].title, "legacy row");

  // ...and the boot migration rewrites it so future lookups match the index.
  const repaired = normalizeLegacyEntityIds();
  assert.ok(repaired >= 1);
  const row = db.prepare("SELECT entity_id FROM request_timeline WHERE title = 'legacy row'").get();
  assert.equal(row.entity_id, "21");
  assert.equal(getTimelineEvents({ entity: "uniform", entityId: "21" }).length, 1);
  assert.ok(Date.now() - before < 5000);
});

test("non-numeric entity ids keep working end to end", () => {
  logTimelineEvent({
    entity: "inventory",
    entityId: "Pants M",
    studentNo: "2024-00101",
    eventType: "adjusted",
    title: "keyed by item and size",
    description: null,
    actor: "test",
  });
  assert.equal(getTimelineEvents({ entity: "inventory", entityId: "Pants M" }).length, 1);
});

test("duplicate indexes are gone and the unique index serves the lookup", () => {
  const indexes = db
    .prepare("SELECT name, tbl_name FROM sqlite_master WHERE type = 'index'")
    .all();
  const names = indexes.map((row) => row.name);
  assert.ok(!names.includes("idx_qr_tokens_hash"), "idx_qr_tokens_hash should be dropped");
  assert.ok(!names.includes("idx_claim_receipts_number"), "idx_claim_receipts_number should be dropped");
  assert.ok(names.includes("sqlite_autoindex_qr_tokens_1"), "the UNIQUE index on token_hash must remain");
  assert.ok(names.includes("sqlite_autoindex_claim_receipts_1"), "the UNIQUE index on receipt_number must remain");
  // Neither query loses its index.
  const qrPlan = db
    .prepare("EXPLAIN QUERY PLAN SELECT id FROM qr_tokens WHERE token_hash = ?")
    .all("abc")
    .map((row) => row.detail)
    .join(" | ");
  assert.match(qrPlan, /sqlite_autoindex_qr_tokens_1/);
  const receiptPlan = db
    .prepare("EXPLAIN QUERY PLAN SELECT id FROM claim_receipts WHERE receipt_number = ?")
    .all("R-1")
    .map((row) => row.detail)
    .join(" | ");
  assert.match(receiptPlan, /sqlite_autoindex_claim_receipts_1/);
});

test("initialisation is idempotent", () => {
  // Re-running the migration helpers must be a no-op the second time.
  assert.equal(normalizeLegacyEntityIds(), 0);
});
