/**
 * Local PostgreSQL for a computer without internet.
 *
 * Uses the PostgreSQL binary bundled by the `embedded-postgres` package. The
 * first start unpacks the binary (one time, while the machine still has
 * internet or after `npm install`); after that everything runs offline.
 *
 * Data lives in .pgdata/ inside the project folder.
 */
import fs from "node:fs";
import net from "node:net";
import path from "node:path";
import EmbeddedPostgres from "embedded-postgres";
import pg from "pg";

export const LOCAL_PG_PORT = Number(process.env.PG_LOCAL_PORT || 55432);
export const LOCAL_PG_DATA = path.resolve(".pgdata");
export const LOCAL_PG_URL = `postgresql://postgres:postgres@127.0.0.1:${LOCAL_PG_PORT}/campusflow`;

export function portIsOpen(port = LOCAL_PG_PORT) {
  return new Promise((resolve) => {
    const socket = net.connect({ host: "127.0.0.1", port });
    socket.setTimeout(500);
    socket.on("connect", () => {
      socket.destroy();
      resolve(true);
    });
    socket.on("timeout", () => {
      socket.destroy();
      resolve(false);
    });
    socket.on("error", () => resolve(false));
  });
}

/**
 * Start the local database (or reuse one already listening on the port).
 * Returns the instance so the caller can stop it again.
 */
export async function startLocalDatabase({ port = LOCAL_PG_PORT, quiet = false } = {}) {
  const log = (...args) => {
    if (!quiet) console.log(...args);
  };

  if (await portIsOpen(port)) {
    log(`[local-db] reusing PostgreSQL already listening on 127.0.0.1:${port}`);
    return { instance: null, url: LOCAL_PG_URL };
  }

  const instance = new EmbeddedPostgres({
    databaseDir: LOCAL_PG_DATA,
    user: "postgres",
    password: "postgres",
    port,
    persistent: true,
  });

  if (!fs.existsSync(path.join(LOCAL_PG_DATA, "PG_VERSION"))) {
    log(`[local-db] creating the database folder at ${path.relative(process.cwd(), LOCAL_PG_DATA)}`);
    await instance.initialise();
  }

  log(`[local-db] starting PostgreSQL on 127.0.0.1:${port}`);
  await instance.start();

  // Create the app database only when it is missing, so a normal start prints
  // no "database already exists" error.
  const admin = new pg.Client({
    connectionString: `postgresql://postgres:postgres@127.0.0.1:${port}/postgres`,
    ssl: false,
  });
  await admin.connect();
  try {
    const exists = await admin.query("SELECT 1 FROM pg_database WHERE datname = 'campusflow'");
    if (!exists.rowCount) await admin.query("CREATE DATABASE campusflow");
  } finally {
    await admin.end();
  }

  log("[local-db] ready");
  return { instance, url: LOCAL_PG_URL };
}
