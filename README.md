# CampusFlow

A campus pick-up tracker for **student documents** and **uniforms**. Students see exactly what is ready before travelling to school; registrar and property staff encode records and update statuses from one dashboard.

Built with React + TypeScript (Vite) on the front end, Express on the back end, and PostgreSQL (hosted on Supabase) for storage. Every record — students, accounts, documents, uniform orders, P.E. stock, settings — is read from and written to the database.

![Student home](screenshots/student-home.png)

## Install

### Windows

1. Install **Node.js 22.5 or newer** from https://nodejs.org/ (the LTS button). Do not skip this step.
2. Download the project: open https://github.com/Hacking336/Campus-flow/archive/refs/heads/main.zip in your browser and save it.
3. Right-click the zip file, choose **Extract All**, and open the new folder.
4. Double-click **`start.bat`**.

`start.bat` does the rest by itself:

- installs the npm packages (`npm ci`)
- unpacks the local PostgreSQL server into `.pgdata/`
- installs the VS Code PostgreSQL extension, when VS Code is on your PATH
- starts the database, the API and the website
- opens http://localhost:3000 in your browser

Step 1 and the first start need internet. After that the app runs with no internet.

The first start takes a few minutes. Do not close the windows that open. Run `stop.bat` to stop the database.

If `start.bat` closes at once: open Command Prompt in the project folder, type `start.bat`, and read the last lines. The launcher also stops when Node.js is older than 22.5, or when a port it needs is busy.

### Manual install (optional)

In the project folder:

```bash
npm ci              # install the npm packages
npm run dev         # starts the local database, the API and the website
```

The website is on http://localhost:3000. `npm run db:local` starts only the database.

macOS / Linux use `./start.sh` instead. It does the same steps.

### Quick start

```bash
./start.sh
```

That starts the database, the API (`http://localhost:4318`) and the Vite dev server. Open **http://localhost:3000**.

The launcher uses the project-local Node runtime in `.tools/` when present, otherwise `node` from your PATH (Node **22.5+**).

### Database (Supabase)

CampusFlow uses a Supabase (PostgreSQL) database.

1. Create a Supabase project (or use an existing one).
2. Open **Project Settings -> Database -> Connection string** and copy the **URI** value.
3. Set it as `DATABASE_URL` before you start the app. Put it in a `.env` file or export it in your shell:

```bash
DATABASE_URL=postgresql://postgres:your-db-password@db.<project-ref>.supabase.co:5432/postgres?sslmode=require
```

4. Run `npm run dev` (or `start.bat` / `./start.sh`). Tables are created automatically on boot, and demo records are seeded when the `students` table is empty.
5. View the tables in the Supabase dashboard under **Table Editor**, or with any PostgreSQL client using the same connection string.

CampusFlow needs PostgreSQL. Set the connection string before you start:

```bash
DATABASE_URL=postgresql://user:password@host:5432/campusflow npm run dev
```

Tables are created automatically on boot, and demo records are seeded when the `students` table is empty.

### See the tables in Supabase (hosted database)

CampusFlow stores its records in a Supabase (PostgreSQL) database. To view them:

1. Open your Supabase project dashboard.
2. Go to **Table Editor** to browse tables and rows.
3. Or use any PostgreSQL client (DBeaver, pgAdmin, psql) with the connection string from **Project Settings -> Database -> Connection string (URI)**.

DBeaver Community also works for PostgreSQL.

1. Download the Windows installer: https://dbeaver.io/files/dbeaver-ce-latest-x86_64-setup.exe
2. Install it, and open **DBeaver**.
3. Start the database first: `start.bat` or `npm run db:local`.
4. In DBeaver, click **New Database Connection** and choose **PostgreSQL**.
5. Type these values:

   | Field | Value |
   | --- | --- |
   | Host | `127.0.0.1` |
   | Port | `55432` |
   | Database | `campusflow` |
   | Username | `postgres` |
   | Password | `postgres` |

6. Click **Test Connection**, then **Finish**. The first test needs internet, because DBeaver downloads the PostgreSQL driver (about 1 MB). After that it works offline.
7. Open **Databases → campusflow → Schemas → public → Tables**. Double-click a table to see its rows.

### VS Code extension for the live database

- **PostgreSQL** by Microsoft — id `ms-ossdata.vscode-pgsql`
- Optional: **SQLTools** (`mtxr.sqltools`) with **SQLTools PostgreSQL/Cockroach Driver** (`mtxr.sqltools-driver-pg`)

`start.bat` installs the Microsoft extension for you when VS Code is on your PATH.

### Connection values

The app prints the live connection string when it starts. Use these values:

| Run mode | Host | Port | User | Password | Database |
| --- | --- | --- | --- | --- | --- |
| Local, no `DATABASE_URL` (`.pgdata/`) | `127.0.0.1` | `55432` | `postgres` | `postgres` | `campusflow` |
| Your own `DATABASE_URL` | from the URL | from the URL | from the URL | from the URL | from the URL |

Full local string:

```
postgresql://postgres:postgres@127.0.0.1:55432/campusflow
```

The extension shows no tables while the database is stopped. Start it first (see below).

### The database is empty, or the panel shows no tables

The tables are created when the API boots. So an empty database stays empty until you start the API.

Do these steps in order:

1. Start the database: `npm run db:local`. Leave that window open.
2. In the VS Code PostgreSQL panel, choose the database **`campusflow`** in the database list. The panel opens the `postgres` database by default, and that one has no tables.
3. Create the tables without the API: `npm run db:tables`. This prints every table name. `start.bat` and `npm run dev` also do this step.
4. Right-click the connection and choose **Refresh**.

`npm run db:tables` prints the table count. You should see 18 tables, including `students` and `profile_pictures`.

### See the tables inside the app

You do not need VS Code to read the database. The app has a built-in table viewer.

1. Start the app with `start.bat`.
2. Sign in as **admin** (`admin` / `admin123`).
3. Open **Database** in the left menu.

Every table is listed with its number of records. Click a table to read its rows. The page is read only, so you cannot change data there. Only the admin can open it.

### Commands to start the database

Run these in the project folder. The database command is the same on every system.

| What you want | Windows (Command Prompt) | macOS / Linux |
| --- | --- | --- |
| Database only | `npm run db:local` | `npm run db:local` |
| Database + API + website | `start.bat` | `./start.sh` |
| Stop the database | `stop.bat` | `Ctrl+C` in the database window |

`npm run db:local` prints the connection string and keeps running. Leave that window open.

The database needs Node.js 22.5 or newer. The first start needs internet, because npm installs `embedded-postgres` and unpacks its PostgreSQL files. After that it runs with no internet.

If the database is on another computer or a hosted service, use the host, port, user and password from its dashboard instead.

`DATABASE_URL` may contain a password. Do not put it in a file that you commit.

Other tools that also work: **pgAdmin**, **DBeaver**, or the `psql` command line.

### Running with no internet

`npm run dev` and `./start.sh` start a PostgreSQL server from the project itself when `DATABASE_URL` is not set. Nothing leaves the computer: the database file is in `.pgdata/`, and uploaded files are in `data/uploads/`. The packaged PostgreSQL binary is unpacked on the first start, so install the dependencies once while the machine is online; after that the app runs fully offline.

```bash
./start.sh          # local database + API + app on http://localhost:3000
./start.sh --prod   # build once, then serve everything on http://localhost:4318
```

To use a database you already have instead, set it before you start:

```bash
DATABASE_URL=postgresql://user:password@127.0.0.1:5432/campusflow ./start.sh
```

`npm run db:local` starts only the local database and prints its `DATABASE_URL`.

Production-style run (builds the front end and serves everything from the API port):

```bash
./start.sh --prod     # then open http://localhost:4318
```

### Opening the folder from Finder

`index.html` is the app's entry point, but it is not a page that works when double-clicked: browsers refuse to run module scripts and reach `localhost` from a `file://` address, so Chrome shows an empty tab. Two ways in:

- **macOS** — double-click **`Start CampusFlow.command`**. It starts the server, waits until it answers, then opens http://localhost:4317 by itself. Keep the Terminal window open while you use the app; `Ctrl+C` (or closing the window) stops it.
- **Any platform** — run `./start.sh` in this folder and open http://localhost:4317.

Opening `index.html` from disk now shows a short launcher page that explains this and links to the running app, instead of a blank tab.

### Demo accounts

| Role | Username | Password |
| --- | --- | --- |
| Student | `2024-00101` | `Campus123` |
| Student | `2024-00102` | `Campus123` |
| Registrar staff | `registrar` | `registrar123` |
| Property custodian | `custodian` | `custodian123` |
| Administrator | `admin` | `admin123` |

Student accounts exist for six seeded students; the rest of the roster is intentionally left without logins so you can try bulk import and single-account creation.

## What each role can do

| Capability | Student | Registrar | Custodian | Admin |
| --- | :---: | :---: | :---: | :---: |
| Sign in / sign out | ✓ | ✓ | ✓ | ✓ |
| Home summary of ready items | own records | — | — | — |
| View/search student records | own only | ✓ | ✓ | ✓ |
| See the other desk's data (uniforms vs documents) | — | — | — | ✓ |
| Update document records | — | ✓ | — | ✓ |
| Update uniform records | — | — | ✓ | ✓ |
| Cancel a document request (keeps the record) | — | ✓ | — | ✓ |
| Cancel a uniform order (keeps the record) | — | ✓ | ✓ | ✓ |
| PE Pants / PE Shirt stock per size | counts on home | view only | ✓ | ✓ |
| Tailoring open/closed toggle | sees status | — | ✓ | ✓ |
| Add students / import roster / student logins | — | ✓ | — | ✓ |
| Correct a student number (moves records + login) | — | ✓ | — | ✓ |
| Delete a student (with their records and login) | — | ✓ | ✓ | ✓ |
| Staff accounts & settings | — | — | — | ✓ |

## The account question — decided

**Primary onboarding: staff import.** The registrar (or admin) adds students one at a time with **Students → Add student**, or imports the registrar's student list (CSV paste or file) with **Students → Import list**. Optionally tick *Create logins*: every new student without an account receives the **default student password** (`Campus123` by default). Students then change their password from **Profile**.

Students cannot create their own accounts: the sign-in page has no registration form, and the API has no register route. Staff create every login, so a student number can never be claimed by the wrong person. Password resets are available per student from the student record or the Accounts page.

A student number is never locked once saved: **Edit info** on a student record lets the registrar replace it with the ID the registrar's office actually uses. The change moves the student's documents, uniform orders and student login (username plus link) to the new number in one transaction, so old and new never coexist.

CSV columns:

```csv
student_no,full_name,program,year_level,section,email
2026-00001,Maria Clara Lopez,BS Information Technology,1st Year,A,maria.lopez@campus.edu.ph
```

Rows without `student_no` or `full_name` are skipped and reported; existing students are updated rather than duplicated.

## Records and statuses

Every record is linked to `students.student_no` — never to a display name — and carries:

- `remarks` — free-text notes such as “Bring ID” or “Pick-up until Oct 30”
- `encoded_by` — who created the record
- `updated_by` — who last changed it
- `updated_at` / `created_at` — ISO timestamps

### Document records

Types: COR, COG, TOR, Authentication, Good Moral, Certificate of Enrollment, Certificate of Completion, Other.

The app tracks documents; it does not create requests. There is no “Add document” action and no create endpoint: staff correct an existing record, move it through its statuses, or cancel it.

Statuses: **Requested → Processing → Ready for pick-up → Claimed** (or Cancelled). Marking a document ready fills **Date ready** automatically. The student's home page highlights ready documents and shows remarks, office, and date.

**Claim slip.** Marking a document or uniform **Claimed** records one slip with a receipt number (`CF-<date>-D<id>` or `-U<id>`). The Slip button on a claimed row opens a printable page with the student, the item, the staff member who released it, and two signature lines. A record claimed before this feature existed gets its slip the first time the button is used.

Both desks show a **progress strip** on every record — Requested → Processing → Ready → Claimed for documents, Ordered → Ready → Claimed for uniforms — so the finished steps, the current stage, and what is still outstanding are visible at a glance in the staff tables, a student's record, and the student's own screens.

### Uniform orders

Uniforms are **tracked, not ordered from the app**. There is no order form and no create endpoint: staff can update, correct, or cancel an existing uniform order, but nothing new can be added.

- **P.E. uniform** — separate **Pants** and **Shirt** records, each with an item, size, order date, and order time. P.E. Pants come in **S–3XL** and P.E. Shirt in **XS–3XL**.
- **General / Nursing uniform** — no size; tracked through tailoring: **In queue → Being sewn → Sewing finished**.

Statuses: **Ordered → Ready for pick-up → Claimed** (or Cancelled).

### PE inventory

Stock is counted **per piece**: a **P.E. Pants** panel (S–3XL) and a separate **P.E. Shirt** panel (XS–3XL), each showing one card per size. ± buttons adjust stock quickly; “Set exact quantity” records a physical count. **Marking a P.E. order as Claimed deducts one piece from that piece and size**, and moving it back out of Claimed restores it — a P.E. Pants claim never touches Shirt stock. Low stock (≤ 3) is flagged on the dashboard and on the matching size card.

**Students see the counts on their home page.** A **P.E. stock** card on the student home lists the sizes that are currently on hand — P.E. Pants and P.E. Shirt — with the number of pieces and a running total per piece. Sizes with no stock are not listed, and sizes with three pieces or fewer turn amber. Chips for the student's own uniform sizes are outlined in violet. The card is a reference: there is nothing to order from it. It reads the same stock the custodian edits, so a claim or recount is reflected on the next load.

### Tailoring toggle

Custodian and admin can mark the tailoring desk open or closed with the **Accepting tailoring orders** switch on the dashboard, inventory page, or Settings. Students see the current availability on their home page as information, since the app does not take orders.

## Student experience

- **Home** — greeting, count of ready items, ready document/uniform cards with remarks and pick-up location, in-progress list, tailoring availability, office hours and pick-up reminder.
- **My records** — tabbed document and uniform tables including status, dates, tailoring, remarks, and who last updated each record.
- **P.E. stock card** — the P.E. Pants and P.E. Shirt sizes currently on hand, with pieces left, the student's own sizes outlined, and low stock in amber — reference only, no ordering.
- **Pick-up pass** — every ready item has a **Show pick-up pass** button. It shows a QR code for that one item. Staff scan it at the counter, the matching request opens, and the pass stops working after one use or 24 hours.
- **Profile** — profile photo upload with a crop step (drag, zoom, rotate, then save; exported at 320×320), name and email, student enrollment details, password change, and light / dark / system theme.

![Student records](screenshots/student-records.png)

## Staff experience

- **Overview** — ready counters, today's claims, quick student search, ready queues, tailoring toggle, low-stock alert, recent activity.
- **Students** — search by student number/name/program, ready and pending counts, account status; **Add student** and **Import list** (registrar and admin); tap any student to open their record.
- **Student record** — everything for one student: documents, uniform records, account controls, and add/edit dialogs.
- **Document records / Uniform orders** — filterable queues with a per-record progress strip, status chips, remarks, last-updater, and role-appropriate editing. Tick several rows to **Mark ready** or **Mark claimed** in one step, **Export CSV** downloads what is filtered, **Import CSV** adds many records from a pasted list, **Check pass** reads a student's QR code, and **Slip** prints the claim slip of a claimed record.
- **Reports** — average days from request to ready and from ready to claimed, per document type and uniform type; the oldest ready items; and a printable **daily release sheet** for any day.
- **Audit log** — every status change has an **Undo** button. Undo goes through the normal update path, so the timeline, student notice and P.E. stock stay correct. Only the newest change for a record can be undone.
- **PE inventory** — one panel per piece (P.E. Pants S–3XL, P.E. Shirt XS–3XL) with a card per size, ± controls, low-stock highlighting, and the tailoring toggle. Each size also shows a 30-day claim rate and warns **Reorder** when stock covers 14 days or less.
- **Accounts** — staff logins (create/edit/reset/remove) and student logins (reset/remove). Removing a login never deletes records.
- **Settings** — school year, semester, office hours, pick-up reminder, hold window in days, first-reminder delay, default student password, tailoring availability.

### Student helpers

- **Authorized person** — a student can name the person who may collect an item for them, with an ID number. Staff see the name on the student record, and the printed claim slip lists it.
- **Hold deadline** — every ready item shows “Collect by …”, calculated from the hold window in Settings. The same date appears on the pass, the claim slip and the release sheet.
- **Front-door check** — `/status` needs no login. A student enters the student number and last name and sees only whether an item is ready, the office and the hold date. Lookups are rate limited and never return remarks or other records.
- **Reminders** — a daily job (`.github/workflows/reminders.yml`) marks one reminder per ready item after the delay in Settings, as an in-app notice and an email when email is on.
- **Weak signal** — the last loaded page is kept on the phone. When the network fails, the page shows saved data with an offline banner instead of an error screen.

![Staff overview](screenshots/staff-overview.png)

## Data model

```
students (student_no PK, full_name, program, year_level, section, email, timestamps)
users (username, role, password_hash, avatar, student_no FK, timestamps)
sessions (token_hash, user_id, expires_at)

profile_pictures (user_id FK, student_no FK, image_data, mime_type,
                  size_bytes, uploaded_by, is_current, created_at)

documents (student_no FK, doc_type, status, date_requested, date_ready,
           remarks, encoded_by, updated_by, timestamps)

uniform_orders (student_no FK, category, item, size, status, tailoring_status,
                date_ordered, time_ordered, remarks, inventory_deducted,
                encoded_by, updated_by, timestamps)

pe_inventory (item PK, size PK, quantity)  -- item is 'Pants' or 'Shirt'
settings (key, value)
activity_log (actor, action, entity, entity_id, detail, created_at)
qr_tokens (token_hash PK, entity_type, entity_id, student_no, expires_at, used_at, ...)
claim_receipts (receipt_number UNIQUE, entity_type, entity_id, student_no, item_description,
                office, released_to, released_by, released_at)
status_changes (entity, entity_id, student_no, from_status, to_status, actor, undone_at)
representative_auths (student_no, representative_name, representative_id_number, status)
```

`documents` and `uniform_orders` also carry `reminder_sent_at`, so the daily reminder job never mails the same student twice for one item.

Each desk only sees its own work: the registrar's overview, student records and activity feed show document requests, and the Property Office's show uniform orders and P.E. stock. Only the administrator sees both. This is enforced in the API (a registrar calling `/uniforms` gets 403, and student records return an empty uniform list for them), not just in the interface.

Every uploaded profile picture is a row in `profile_pictures`, stored with the student number so each student has their own pictures. A new upload becomes the current one (`is_current = 1`) and the older rows stay as history. Removing a photo keeps the history and clears the current flag. Photos saved before this table existed are copied in on the first start.

Passwords use `scrypt` with per-user salts. Sessions are stored as SHA-256 hashes of random 256-bit tokens and expire after 7 days. Sign-in attempts are throttled. Students can only read their own records; staff reads are limited to signed-in staff; mutations are role-gated on the server, not just hidden in the UI.

## Scripts

| Command | Purpose |
| --- | --- |
| `./start.sh` | Install if needed, then run API + Vite dev server |
| `start.bat` (Windows) | Install if needed, start the local database, install the VS Code database extension, run API + front end |
| `Start CampusFlow.command` | macOS: double-click to start the server and open the app |
| `./start.sh --prod` | Build and serve the app from the API server |
| `npm run dev` | Same dev setup via npm (requires Node on PATH) |
| `npm run build` | Production front-end build into `dist/` |
| `npm start` | Serve `dist/` + API on port 4318 |
| `npm run typecheck` | TypeScript check |
| `npm run seed` | Delete and reload demo data (restart the app afterwards) |

### Ports

- `55432` — local PostgreSQL (only when `DATABASE_URL` is not set)
- `4317` — Vite dev server (proxies `/api` to 4318)
- `4318` — Express API and, when `dist/` exists, the built app

Override the API port with `PORT=…`; Vite's proxy target is configured in `vite.config.ts`.

## Project layout

```
server/            Express API, PostgreSQL schema, seed data, auth
src/pages/         Student pages and staff workspace
src/components/    App shell, UI primitives, record dialogs
src/context/       Auth, theme and toast providers
src/lib/           API client, types, formatting, image helper
data/              Uploaded files (ignored by git)
scripts/           Dev launcher and demo-data reset
```

## Notes for real deployment

This is designed as a self-contained capstone/demo system running on one machine. Before using it in production:

- Put it behind HTTPS and a reverse proxy, and change all demo passwords.
- Point `DATABASE_URL` at a managed PostgreSQL instance with backups (the API creates and seeds its tables on boot).
- Add institutional single sign-on if the campus already has it.
- Remove or gate the demo account shortcuts on the sign-in screen.
- Review data privacy rules for storing student records and profile photos (photos are stored in the `profile_pictures` table).
- Optional email notices are off unless `RESEND_API_KEY` (and `MAIL_FROM`) are set on the server. A ready item then emails the student's address on file. A failed send never blocks the staff save.
- A GitHub Actions job pings `/api/health` every 10 minutes during office hours to keep the free Render instance awake.
- The reminder job needs `REMINDER_KEY` in the Render environment and as a GitHub repository secret of the same name. Without the key the route stays closed.
- API deploys can be automatic: add the Render deploy hook as the secret `RENDER_DEPLOY_HOOK_URL`. `.github/workflows/deploy-api.yml` then posts to it on every push to `main`, and does nothing while the secret is missing. Without the secret, open the service in Render and use **Manual Deploy → Deploy latest commit**; the new API routes stay missing until that deploy runs.
- All records live in PostgreSQL; `scripts/export-data.mjs` dumps every table to JSON for a backup.
- Student accounts are made by staff only. The sign-in page has no create-account and no password reset link.
