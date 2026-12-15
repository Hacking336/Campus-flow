/**
 * MySQL worker thread.
 */
import { workerData } from "node:worker_threads";
import mysql from "mysql2/promise";

const port = workerData.port;
const signal = new Int32Array(workerData.signal);

const connectionString = process.env.DATABASE_URL || "";

function parseUrl(url) {
  const parsed = new URL(url);
  return {
    host: parsed.hostname || "127.0.0.1",
    port: Number(parsed.port) || 3306,
    user: decodeURIComponent(parsed.username || "root"),
    password: decodeURIComponent(parsed.password || ""),
    database: (parsed.pathname || "/").replace(/^\//, "") || undefined,
  };
}

const cfg = parseUrl(connectionString);

let connectionPromise = null;
async function ensureDatabase() {
  if (!cfg.database) return;
  const conn = await mysql.createConnection({
    host: cfg.host,
    port: cfg.port,
    user: cfg.user,
    password: cfg.password,
    multipleStatements: true,
    charset: "utf8mb4",
  });
  try {
    await conn.query(
      `CREATE DATABASE IF NOT EXISTS \`${cfg.database}\` CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci`
    );
  } finally {
    await conn.end().catch(() => {});
  }
}

function getConnection() {
  if (!connectionPromise) {
    connectionPromise = (async () => {
      await ensureDatabase();
      return mysql.createConnection({
        host: cfg.host,
        port: cfg.port,
        user: cfg.user,
        password: cfg.password,
        database: cfg.database,
        multipleStatements: true,
        charset: "utf8mb4",
        typeCast: (field, next) => {
          if (field.type === "LONGLONG" || field.type === "NEWDECIMAL") {
            const value = field.string();
            return value === null ? null : Number(value);
          }
          return next();
        },
      });
    })();
  }
  return connectionPromise;
}

port.on("message", async (message) => {
  let reply;
  try {
    if (message.type === "close") {
      const conn = await getConnection().catch(() => null);
      if (conn) await conn.end().catch(() => {});
      reply = { ok: true, result: { rows: [], rowCount: 0, insertId: null } };
    } else {
      const conn = await getConnection();
      const values = Array.isArray(message.values) && message.values.length ? message.values : undefined;
      const [result] = values
        ? await conn.query(message.text, values)
        : await conn.query(message.text);
      if (Array.isArray(result)) {
        reply = { ok: true, result: { rows: result, rowCount: result.length, insertId: null } };
      } else {
        reply = {
          ok: true,
          result: {
            rows: [],
            rowCount: result.affectedRows ?? 0,
            insertId: result.insertId ?? null,
          },
        };
      }
    }
  } catch (err) {
    reply = { ok: false, error: err?.message || String(err) };
  }
  port.postMessage({ ...reply, id: message.id });
  Atomics.store(signal, 0, 1);
  Atomics.notify(signal, 0);
});