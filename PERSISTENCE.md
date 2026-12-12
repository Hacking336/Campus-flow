# CampusFlow persistence and recovery

CampusFlow runs on Render's **free** web instance, which has an ephemeral
filesystem and **cannot** attach a persistent disk (Render documents this: disks
require paid compute). Nothing is upgraded or billed for the setup below.

Instead the SQLite database and every uploaded file are mirrored to a private
Supabase Storage bucket. The application code is unchanged: same SQLite schema,
same routes, same queries.

* **Database:** `data/campusflow.db` inside the container (override with `DB_FILE`)
* **Uploads:** `data/uploads/` inside the container
* **Mirror bucket:** `campusflow` (private) in the Supabase project `CampusCare`
  (`npxbvroeczduclahafli`, region `eu-west-1`)
* **Mirror objects:** `db/campusflow.db`, `db/history/campusflow-<UTC>.db`,
  `uploads/<stored-name>`

## How it works

1. `server/main.js` restores the newest mirror to `DB_FILE` **before**
   `server/db.js` opens the database, so routes never see a half-restored file.
   It runs the check twice, 2.5 s apart, so a deploy that overlaps the previous
   container's final flush still ends with the newest copy. An existing local
   file that is newer than the mirror is kept.
2. `server/index.js` schedules a checkpoint after every successful write
   (`POST`/`PUT`/`PATCH`/`DELETE`), debounced by 800 ms. The checkpoint is a
   `VACUUM INTO` snapshot, so it is consistent while the database stays open.
3. `SIGTERM`/`SIGINT` flush the latest checkpoint before exiting, which covers
   redeploys, manual restarts and Render's 15-minute idle spin-down.
4. Uploads are written locally **and** pushed to the bucket in the same request;
   the response fails if the durable copy cannot be written. Downloads stream
   from local disk, falling back to the bucket if the container lost the file.
5. A history copy is kept at most once per hour; the newest 14 are retained.

Safety rules built into `server/durable.js`:

* an **empty** database is never uploaded, so seeds can never replace records;
* if the restore fails while a remote copy exists, mirroring is disabled for
  that instance instead of risking an overwrite;
* a local file replaced by a restore is first copied to `data/snapshots/`.

Recovery point objective: a write acknowledged by the API is on the mirror
within roughly one second (the debounce), or immediately on shutdown.

## Environment variables (Render)

| Key | Value |
| --- | --- |
| `SUPABASE_URL` | `https://npxbvroeczduclahafli.supabase.co` |
| `SUPABASE_SERVICE_ROLE_KEY` | service-role key (server-side only, never in the frontend) |
| `SUPABASE_BUCKET` | `campusflow` |
| `DB_FILE` | optional, defaults to `data/campusflow.db`; set it to `/data/campusflow.db` if a persistent disk is ever attached |
| `DB_MIRROR_DISABLED` | `1` disables mirroring (local development only) |

Local development does not need any of these: without them the API runs exactly
as before against the local SQLite file.

## Restore a backup

1. In Supabase → Storage → `campusflow` → `db/history/`, download the chosen
   `campusflow-<UTC>.db` (or `db/campusflow.db` for the latest state).
2. Verify it opens:

   ```bash
   node -e 'const {DatabaseSync}=require("node:sqlite");const d=new DatabaseSync(process.argv[1],{readOnly:true});console.log(d.prepare("PRAGMA integrity_check").get(),d.prepare("SELECT COUNT(*) n FROM students").get())' file.db
   ```

3. Copy it over the mirrored object `db/campusflow.db` (Storage → upload, keep
   the same path). The next boot restores it, or restart with

   ```bash
   node server/main.js
   ```

The pre-cutover exports stay in `backups/`:
`render-java-export-20261203T110027Z.json` (Java backend) and
`render-node-export-*.json` (Node backend, taken before this change).

## Rollback

* **Code:** `git revert` the persistence commit and redeploy; the API behaves as
  before (ephemeral data, same schema).
* **Back to the Java backend:** set the Render service `rootDir` to
  `campusflow-java`, then deploy. The Java app re-seeds and deletes rows on boot.
* **Restore data:** follow "Restore a backup" above with the snapshot taken
  before the change.

## Move to a real database (planned)

The mirrored SQLite file allows one writer only. Before the app serves more than
one office at a time, move the data to Postgres. This is not done yet, and it is
a rewrite of the data layer, not a settings change.

Step 1 is already available: export every table to JSON.

```bash
node scripts/export-data.mjs            # data/export-<UTC>.json
node scripts/export-data.mjs backup.json
```

The script opens the database read-only, so it cannot change a row. Use the file
as the import source and as an off-server backup.

Step 2 is the code change: `server/db.js` and the routes use the synchronous
`node:sqlite` API (`prepare().get/all/run`). Postgres needs an async client and a
compatible helper layer, plus a rewrite of `transaction()`.

Step 3 is the cutover: stop writes, export, import, verify counts per table, then
point `DB_FILE` consumers at the new client. Keep the SQLite export until the new
store has answered one full working day.

## Known limits

* The mirror is an object store, not a block device: a hard kill between two
  checkpoints can lose the last write (bounded by the 800 ms debounce).
* One Render instance only. If the service is ever scaled above one instance,
  move to a real database instead; concurrent container writers are not safe.
* Free Render instances spin down after 15 minutes idle; the first request after
  that waits for the boot restore (~3 s).
* Avatars are stored as data URLs inside `users.avatar`, so they persist with the
  mirrored database and need no separate object.
* The unused `pickup_appointments` table and its two columns were dropped at
  startup; databases from before that change are cleaned automatically.
* Ready-item emails are optional. Without `RESEND_API_KEY` the server sends
  nothing and behaves exactly as before.
