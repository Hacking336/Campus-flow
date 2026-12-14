/**
 * Start a throwaway PostgreSQL server for local development and tests.
 *
 * It downloads a PostgreSQL binary on first use (embedded-postgres) and keeps
 * its data in .pgdata/. Nothing else in the project needs to change: set
 * DATABASE_URL in the shell, for example
 *
 *   node scripts/start-local-pg.mjs &   # listens on 127.0.0.1:55432
 *   export DATABASE_URL=postgresql://postgres:postgres@127.0.0.1:55432/postgres
 *   npm run dev
 */
import EmbeddedPostgres from "embedded-postgres";
import path from "node:path";

const dataDir = path.resolve(".pgdata");
const port = Number(process.env.PG_LOCAL_PORT || 55432);

const pg = new EmbeddedPostgres({
  databaseDir: dataDir,
  user: "postgres",
  password: "postgres",
  port,
  persistent: true,
});

await pg.initialise();
await pg.start();
await pg.createDatabase("campusflow").catch(() => {
  /* already there */
});
console.log(`Local PostgreSQL ready on 127.0.0.1:${port} (database: campusflow)`);
console.log(`DATABASE_URL=postgresql://postgres:postgres@127.0.0.1:${port}/campusflow`);

const stop = async () => {
  await pg.stop().catch(() => {});
  process.exit(0);
};
process.on("SIGINT", stop);
process.on("SIGTERM", stop);
