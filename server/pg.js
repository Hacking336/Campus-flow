/**
 * MySQL access layer.
 *
 * The application was written against node:sqlite, whose API is synchronous.
 * MySQL clients are asynchronous, so this module keeps a worker thread
 * (server/mysql-worker.js) that owns one connection and answers each statement.
 * The main thread posts the statement, then blocks on a shared flag until the
 * worker has posted the result. The rest of the server therefore stays
 * synchronous and unchanged.
 *
 * SQL is written in the SQLite/MySQL dialect the routes already use. The few
 * differences that matter are translated here:
 *   - `COLLATE NOCASE` is removed (MySQL collations are case-insensitive by
 *     default)
 *   - `LIKE` stays `LIKE` (case-insensitive with the default collation)
 *   - `BEGIN IMMEDIATE` becomes `BEGIN`
 *   - `PRAGMA defer_foreign_keys = ON` is dropped
 *   - SQLite `date(..., 'localtime')` comparisons use `DATE(...)` / `CURDATE()`
 *   - `ON CONFLICT(key) DO UPDATE` is rewritten to `ON DUPLICATE KEY UPDATE`
 *   - for tables with an auto-increment `id`, `lastInsertRowid` comes from the
 *     worker's `insertId`, so no `RETURNING` clause is needed
 */
import { MessageChannel, Worker, receiveMessageOnPort } from "node:worker_threads";

const STATEMENT_TIMEOUT_MS = Number(process.env.MYSQL_STATEMENT_TIMEOUT_MS || 60_000);

const signalBuffer = new SharedArrayBuffer(4);
const signal = new Int32Array(signalBuffer);

const { port1, port2 } = new MessageChannel();
const worker = new Worker(new URL("./mysql-worker.js", import.meta.url), {
  workerData: { signal: signalBuffer, port: port2 },
  transferList: [port2],
});

let nextId = 0;

function send(text, values) {
  const id = (nextId += 1);
  Atomics.store(signal, 0, 0);
  port1.postMessage({ id, text, values });

  for (;;) {
    const waited = Atomics.wait(signal, 0, 0, STATEMENT_TIMEOUT_MS);
    if (waited === "timed-out") {
      throw new Error(
        `Database statement timed out after ${STATEMENT_TIMEOUT_MS} ms. Check DATABASE_URL and the database status.`
      );
    }
    const received = receiveMessageOnPort(port1);
    if (!received) continue;
    const reply = received.message;
    if (!reply || reply.id !== id) continue;
    if (!reply.ok) throw new Error(reply.error || "Database statement failed.");
    return reply.result;
  }
}

function translate(raw) {
  let sql = String(raw);
  sql = sql.replace(/\\s+COLLATE\\s+NOCASE/gi, "");
  sql = sql.replace(/\\bBEGIN\\s+IMMEDIATE\\b/gi, "BEGIN");
  sql = sql.replace(/\\bPRAGMA\\s+defer_foreign_keys\\s*=\\s*ON\\b/gi, "");
  sql = sql.replace(
    /date\\(\\s*([a-z_][\\w.]*)\\s*,\\s*'localtime'\\s*\\)\\s*=\\s*date\\(\\s*'now'\\s*,\\s*'localtime'\\s*\\)/gi,
    "DATE($1) = CURDATE()"
  );
  sql = sql.replace(
    /INSERT\\s+INTO\\s+settings\\s*\\(\\s*key\\s*,\\s*value\\s*\\)\\s*VALUES\\s*\\(\\s*\\?\\s*,\\s*\\?\\s*\\)\\s*ON\\s+CONFLICT\\(key\\)\\s*DO\\s+UPDATE\\s+SET\\s+value\\s*=\\s*excluded\\.value/gi,
    "INSERT INTO settings (key, value) VALUES (?, ?) ON DUPLICATE KEY UPDATE value = VALUES(value)"
  );
  return sql;
}

/** MySQL uses `?` placeholders already, so keep them as-is. */
function numberPlaceholders(sql) {
  return { text: sql, count: 0 };
}

const prepared = new Map();

function compile(raw) {
  const cached = prepared.get(raw);
  if (cached) return cached;
  const translated = translate(raw);
  const compiled = { text: translated, count: 0 };
  prepared.set(raw, compiled);
  return compiled;
}

export function query(text, values = []) {
  const compiled = compile(text);
  return send(compiled.text, Array.isArray(values) ? values : [values]);
}

class Statement {
  constructor(raw) {
    this.raw = raw;
  }

  all(...params) {
    const compiled = compile(this.raw);
    return send(compiled.text, params).rows;
  }

  get(...params) {
    const compiled = compile(this.raw);
    return send(compiled.text, params).rows[0];
  }

  run(...params) {
    const compiled = compile(this.raw);
    const result = send(compiled.text, params);
    return {
      changes: result.rowCount ?? 0,
      lastInsertRowid: result.insertId ?? null,
    };
  }
}

export const db = {
  prepare(raw) {
    return new Statement(raw);
  },
  exec(raw) {
    const compiled = { text: translate(String(raw)), count: 0 };
    return send(compiled.text, []).rows;
  },
  close() {
    send("SELECT 1", []);
    worker.terminate();
  },
};

export function databaseTarget() {
  const url = process.env.DATABASE_URL || "";
  if (!url) return "(DATABASE_URL is not set)";
  try {
    const parsed = new URL(url);
    return `${parsed.hostname}:${parsed.port || 3306}${parsed.pathname}`;
  } catch {
    return "(unparseable DATABASE_URL)";
  }
}

let transactionDepth = 0;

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