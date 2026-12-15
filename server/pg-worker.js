/**
 * Postgres worker thread.
 *
 * The route code is synchronous (it was written for node:sqlite), so every
 * statement is executed here, on a worker, and the main thread blocks on a
 * shared flag until this worker posts the result back. One connection is used,
 * which also keeps BEGIN/COMMIT blocks and savepoints on a single session.
 */
import { workerData } from "node:worker_threads";
import pg from "pg";

const port = workerData.port;
const signal = new Int32Array(workerData.signal);

// bigint and numeric come back as strings in pg; the old SQLite layer returned
// numbers, and the API contract the frontend reads expects numbers.
pg.types.setTypeParser(20, (value) => (value === null ? null : Number(value)));
pg.types.setTypeParser(1700, (value) => (value === null ? null : Number(value)));

const rawConnectionString = process.env.DATABASE_URL || "";
// Strip sslmode from the string handed to pg: pg applies its own certificate
// validation when sslmode is present, which fails against Supabase's chain.
// TLS is controlled by the `ssl` option below instead.
const connectionString = rawConnectionString.replace(/[?&]sslmode=[^&]*/gi, "").replace(/\?$/, "");
const sslMode = (process.env.DATABASE_SSL || "").toLowerCase();
const useSsl =
  sslMode === "require" ||
  sslMode === "1" ||
  /sslmode=require/i.test(rawConnectionString) ||
  (!/localhost|127\.0\.0\.1/.test(connectionString) && process.env.DATABASE_SSL !== "disable");

const client = new pg.Client({
  connectionString,
  ssl: useSsl ? { rejectUnauthorized: false } : undefined,
  ...(process.env.DATABASE_SSL === "disable" ? { ssl: false } : {}),
});

let connecting = null;

function connect() {
  if (!connecting) {
    connecting = client.connect().catch((err) => {
      connecting = null;
      throw err;
    });
  }
  return connecting;
}

port.on("message", async (message) => {
  let reply;
  try {
    if (message.type === "close") {
      await connect().catch(() => {});
      await client.end().catch(() => {});
      reply = { ok: true, result: { rows: [], rowCount: 0 } };
    } else {
      await connect();
      const values = Array.isArray(message.values) && message.values.length ? message.values : null;
      // No values -> simple protocol, which is what makes multi-statement
      // schema batches work.
      const res = values ? await client.query(message.text, values) : await client.query(message.text);
      reply = {
        ok: true,
        result: {
          rows: Array.isArray(res) ? [] : res.rows,
          rowCount: Array.isArray(res) ? 0 : res.rowCount ?? 0,
        },
      };
    }
  } catch (err) {
    reply = { ok: false, error: err?.message || String(err) };
  }
  port.postMessage({ ...reply, id: message.id });
  Atomics.store(signal, 0, 1);
  Atomics.notify(signal, 0);
});
