/**
 * Start CampusFlow's local PostgreSQL server and keep it running.
 *
 *   node scripts/start-local-pg.mjs
 *
 * Then start the app with the printed DATABASE_URL. `npm run dev` starts this
 * server by itself when DATABASE_URL is not set.
 */
import { LOCAL_PG_URL, startLocalDatabase } from "./local-db.mjs";

const { instance } = await startLocalDatabase();
console.log(`Local PostgreSQL ready. DATABASE_URL=${LOCAL_PG_URL}`);

if (!instance) {
  // Another process already owns the port; nothing to stop here.
  process.exit(0);
}

const stop = async () => {
  await instance.stop().catch(() => {});
  process.exit(0);
};
process.on("SIGINT", stop);
process.on("SIGTERM", stop);
