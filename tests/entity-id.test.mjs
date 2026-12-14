/**
 * Phase 12 — entity_id normalisation and index checks.
 *
 * Runs against a throwaway PostgreSQL database, so the working database is
 * never touched.
 */
import { after, before, test } from "node:test";
import assert from "node:assert/strict";
import { resetTestDatabase, testDatabaseUrl } from "./helpers/pg.mjs";

const databaseUrl = testDatabaseUrl("campusflow_test_entity");
process.env.DATABASE_URL = databaseUrl;
process.env.DB_MIRROR_DISABLED = "1";

let db;
let query;
let normalizeEntityId;
let logTimelineEvent;
let getTimelineEvents;
let normalizeLegacyEntityIds;

before(async () => {
  await resetTestDatabase(databaseUrl);
  const mod = await import("../server/db.js");
  const pgMod = await import("../server/pg.js");
  db = mod.db;
  query = pgMod.query;
  normalizeEntityId = mod.normalizeEntityId;
  logTimelineEvent = mod.logTimelineEvent;
  getTimelineEvents = mod.getTimelineEvents;
  normalizeLegacyEntityIds = mod.normalizeLegacyEntityIds;
});

after(() => {
  db?.close();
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

test("token and receipt lookups keep their unique indexes", async () => {
  const rows = query("SELECT indexname, indexdef FROM pg_indexes WHERE schemaname = 'public'").rows;
  const byName = new Map(rows.map((row) => [row.indexname, row.indexdef]));
  assert.ok(!byName.has("idx_qr_tokens_hash"), "idx_qr_tokens_hash should not exist");
  assert.ok(!byName.has("idx_claim_receipts_number"), "idx_claim_receipts_number should not exist");
  assert.match(
    [...byName.values()].find((def) => /UNIQUE/i.test(def) && /token_hash/i.test(def)) || "",
    /unique/i
  );
  assert.match(
    [...byName.values()].find((def) => /UNIQUE/i.test(def) && /receipt_number/i.test(def)) || "",
    /unique/i
  );
});

test("initialisation is idempotent", () => {
  // Re-running the migration helpers must be a no-op the second time.
  assert.equal(normalizeLegacyEntityIds(), 0);
});
