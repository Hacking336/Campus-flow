# CampusFlow storage and recovery

CampusFlow keeps its records in **PostgreSQL** and its uploaded files in a
private Supabase Storage bucket. Nothing is stored in a local database file any
more, so a redeploy or restart cannot lose records.

## Records — PostgreSQL

* Connection string: `DATABASE_URL` (server-side only)
* `DATABASE_SSL` is optional: `require` forces TLS, `disable` turns it off.
  Without it TLS is used for every non-local host.
* `server/db.js` creates every table, index and foreign key on boot
  (`CREATE TABLE IF NOT EXISTS`), so a new empty database is ready after the
  first start.
* Demo data is seeded only when the `students` table is empty.
* All writes go straight to the database: adding a student, creating a login,
  document requests, uniform orders, P.E. stock, settings and notifications.

PostgreSQL clients are asynchronous, but the route code is synchronous. A single
connection lives in a worker thread (`server/pg-worker.js`) and the main thread
waits for each statement, so the API code and its response shapes stay the same.
`server/pg.js` translates the few SQLite spellings the routes still use
(`?` placeholders, `COLLATE NOCASE`, `LIKE`, `BEGIN IMMEDIATE`).

## Uploaded files — Supabase Storage

Render's free plan has an ephemeral disk, so uploaded documents and photos are
written to `data/uploads/` and pushed to a private Supabase Storage bucket.
Downloads read local disk first, then fall back to the bucket. Without
`SUPABASE_URL` and `SUPABASE_SERVICE_ROLE_KEY`, uploads stay on the machine and
the API reports that durable storage is not configured.

## Environment variables (Render)

| Key | Value |
| --- | --- |
| `DATABASE_URL` | PostgreSQL connection string, for example `postgresql://user:pass@host:5432/postgres` |
| `SUPABASE_URL` | `https://<project-ref>.supabase.co` |
| `SUPABASE_SERVICE_ROLE_KEY` | service-role key (server-side only, never in the frontend) |
| `SUPABASE_BUCKET` | `campusflow` |
| `DB_MIRROR_DISABLED` | `1` disables the upload mirror (local development only) |

Local development without PostgreSQL: `npm run db:local` starts a bundled
PostgreSQL server and prints the `DATABASE_URL` to use.

## Restore a backup

Use your PostgreSQL provider's backup or point-in-time restore. After a restore,
start the API as usual; the schema check is idempotent and existing rows are
kept.

For a small deployment, `node scripts/export-data.mjs` writes every table to a
JSON file you can keep off the server.

## Rollback

* **Code:** `git revert` the commit and redeploy; the API behaves as before.
* **Back to the Java backend:** set the Render service `rootDir` to
  `campusflow-java`, then deploy. The Java app re-seeds and deletes rows on boot.
* **Restore data:** follow "Restore a backup" above.

## Known limits

* One API instance only, because the database connection pool belongs to that
  process. To scale, use a managed pool (for example PgBouncer) first.
* Free Render instances spin down after 15 minutes idle; the first request after
  that waits for the boot.
* Ready-item emails are optional. Without `RESEND_API_KEY` the server sends
  nothing and behaves exactly as before.
