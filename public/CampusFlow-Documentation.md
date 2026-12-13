# CampusFlow — User Guide

CampusFlow is a campus pick-up tracker for **student documents** and **uniforms**.
Students see exactly what is ready before travelling to school. Registrar and
property staff encode records and update statuses from one dashboard.

- Front end: React + TypeScript (Vite)
- Back end: Express on Node.js
- Storage: SQLite (Node's built-in `node:sqlite`)

---

## 1. Quick start

Run the launcher:

```bash
./start.sh
```

This starts the API (`http://localhost:4318`) and the Vite dev server
(`http://localhost:4317`). Open `http://localhost:4317`.

The launcher uses the project-local Node runtime in `.tools/` when present,
otherwise `node` from your PATH. Node **22.5+** is required for `node:sqlite`.
The database is created and seeded automatically at `data/campusflow.db`.

Production-style run (builds the front end and serves everything from the API
port):

```bash
./start.sh --prod     # then open http://localhost:4318
```

### Demo accounts

| Role | Username | Password |
| --- | --- | --- |
| Student | `2024-00101` | `Campus123` |
| Student | `2024-00102` | `Campus123` |
| Registrar staff | `registrar` | `registrar123` |
| Property custodian | `custodian` | `custodian123` |
| Administrator | `admin` | `admin123` |

The sign-in screen also has one-click demo account buttons.

---

## 2. What each role can do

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

---

## 3. Student guide

- **Home** — greeting, count of ready items, ready document/uniform cards with
  remarks and pick-up location, in-progress list, tailoring availability, office
  hours and pick-up reminder.
- **My records** — tabbed document and uniform tables including status, dates,
  tailoring, remarks, and who last updated each record.
- **P.E. stock card** — the P.E. Pants and P.E. Shirt sizes currently on hand,
  with pieces left, the student's own sizes outlined, and low stock in amber.
  Reference only, no ordering.
- **Pick-up pass** — every ready item has a **Show pick-up pass** button. It
  shows a QR code for that one item. Staff scan it at the counter. The pass
  stops working after one use or 24 hours.
- **Profile** — profile photo upload with a crop step (drag, zoom, rotate, then
  save; exported at 320×320), name and email, student enrollment details,
  password change, and light / dark / system theme.

### Front-door check

`/status` needs no login. A student enters the student number and last name and
sees only whether an item is ready, the office and the hold date. Lookups are
rate limited and never return remarks or other records.

---

## 4. Staff guide

- **Overview** — ready counters, today's claims, quick student search, ready
  queues, tailoring toggle, low-stock alert, recent activity.
- **Students** — search by student number/name/program, ready and pending
  counts, account status. **Add student** and **Import list** (registrar and
  admin). Tap any student to open their record.
- **Student record** — everything for one student: documents, uniform records,
  account controls, and add/edit dialogs.
- **Document records / Uniform orders** — filterable queues with a per-record
  progress strip, status chips, remarks, last-updater, and role-appropriate
  editing. Tick several rows to **Mark ready** or **Mark claimed** in one step.
  **Export CSV** downloads what is filtered. **Import CSV** adds many records
  from a pasted list. **Check pass** reads a student's QR code. **Slip** prints
  the claim slip of a claimed record.
- **Reports** — average days from request to ready and from ready to claimed, per
  document type and uniform type; the oldest ready items; and a printable daily
  release sheet for any day.
- **Audit log** — every status change has an **Undo** button. Undo goes through
  the normal update path. Only the newest change for a record can be undone.
- **PE inventory** — one panel per piece (P.E. Pants S–3XL, P.E. Shirt XS–3XL)
  with a card per size, ± controls, low-stock highlighting, and the tailoring
  toggle. Each size also shows a 30-day claim rate and warns **Reorder** when
  stock covers 14 days or less.
- **Accounts** — staff logins (create/edit/reset/remove) and student logins
  (reset/remove). Removing a login never deletes records.
- **Settings** — school year, semester, office hours, pick-up reminder, hold
  window in days, first-reminder delay, default student password,
  self-registration toggle, tailoring availability.

### Student helpers

- **Authorized person** — a student can name the person who may collect an item
  for them, with an ID number. Staff see the name on the student record, and the
  printed claim slip lists it.
- **Hold deadline** — every ready item shows "Collect by …", calculated from the
  hold window in Settings. The same date appears on the pass, the claim slip and
  the release sheet.
- **Reminders** — a daily job marks one reminder per ready item after the delay
  in Settings, as an in-app notice and an email when email is on.
- **Weak signal** — the last loaded page is kept on the phone. When the network
  fails, the page shows saved data with an offline banner instead of an error
  screen.

---

## 5. Records and statuses

Every record is linked to `students.student_no` — never to a display name — and
carries remarks, encoded_by, updated_by, updated_at / created_at.

### Document records

Types: COR, COG, TOR, Authentication, Good Moral, Certificate of Enrollment,
Certificate of Completion, Other.

The app tracks documents; it does not create requests. There is no "Add document"
action and no create endpoint: staff correct an existing record, move it through
its statuses, or cancel it.

Statuses: **Requested → Processing → Ready for pick-up → Claimed** (or
Cancelled). Marking a document ready fills **Date ready** automatically.

**Claim slip.** Marking a document or uniform **Claimed** records one slip with a
receipt number (`CF-<date>-D<id>` or `-U<id>`). The Slip button on a claimed row
opens a printable page with the student, the item, the staff member who released
it, and two signature lines.

Both desks show a **progress strip** on every record.

### Uniform orders

Uniforms are **tracked, not ordered from the app**.

- **P.E. uniform** — separate **Pants** and **Shirt** records, each with an item,
  size, order date, and order time. P.E. Pants come in **S–3XL** and P.E. Shirt
  in **XS–3XL**.
- **General / Nursing uniform** — no size; tracked through tailoring:
  **In queue → Being sewn → Sewing finished**.

Statuses: **Ordered → Ready for pick-up → Claimed** (or Cancelled).

### PE inventory

Stock is counted **per piece**: a **P.E. Pants** panel (S–3XL) and a separate
**P.E. Shirt** panel (XS–3XL), each showing one card per size. ± buttons adjust
stock quickly; "Set exact quantity" records a physical count. Marking a P.E.
order as Claimed deducts one piece from that piece and size, and moving it back
out of Claimed restores it. Low stock (≤ 3) is flagged on the dashboard and on
the matching size card.

Students see the counts on their home page.

### Tailoring toggle

Custodian and admin can mark the tailoring desk open or closed with the
**Accepting tailoring orders** switch on the dashboard, inventory page, or
Settings. Students see the current availability on their home page.

---

## 6. Account and onboarding

**Primary onboarding: staff import.** The registrar (or admin) adds students one
at a time with **Students → Add student**, or imports the registrar's student
list (CSV paste or file) with **Students → Import list**. Optionally tick
*Create logins*: every new student without an account receives the **default
student password** (`Campus123` by default). Students then change their password
from **Profile**.

**Secondary onboarding: verified self-registration.** A student can create an
account only if their student number already exists on the roster. The account
inherits the official name and program from the roster. This can be switched off
in **Settings → Student accounts**.

A student number is never locked once saved: **Edit info** on a student record
lets the registrar replace it with the ID the registrar's office actually uses.
The change moves the student's documents, uniform orders and student login to the
new number in one transaction.

CSV columns:

```csv
student_no,full_name,program,year_level,section,email
2026-00001,Maria Clara Lopez,BS Information Technology,1st Year,A,maria.lopez@campus.edu.ph
```

Rows without `student_no` or `full_name` are skipped and reported; existing
students are updated rather than duplicated.

---

## 7. Data model

```
students (student_no PK, full_name, program, year_level, section, email, timestamps)
users (username, role, password_hash, avatar, student_no FK, timestamps)
sessions (token_hash, user_id, expires_at)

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

Each desk only sees its own work. Only the administrator sees both. This is
enforced in the API.

Passwords use `scrypt` with per-user salts. Sessions are stored as SHA-256 hashes
of random 256-bit tokens and expire after 7 days. Sign-in attempts are
throttled.

---

## 8. Deployment notes

This is designed as a self-contained capstone/demo system running on one
machine. Before using it in production:

- Put it behind HTTPS and a reverse proxy, and change all demo passwords.
- Replace the local SQLite file with a managed database or a scheduled backup
  routine.
- Add institutional single sign-on if the campus already has it.
- Remove or gate the demo account shortcuts on the sign-in screen.
- Review data privacy rules for storing student records and profile photos
  (photos are currently stored as resized data URLs in SQLite).
- Optional email notices are off unless `RESEND_API_KEY` (and `MAIL_FROM`) are
  set on the server.
- A GitHub Actions job pings `/api/health` every 10 minutes during office hours
  to keep the free Render instance awake.
- The reminder job needs `REMINDER_KEY` in the Render environment and as a GitHub
  repository secret of the same name.
- API deploys can be automatic: add the Render deploy hook as the secret
  `RENDER_DEPLOY_HOOK_URL`. `.github/workflows/deploy-api.yml` then posts to it
  on every push to `main`.

---

## 9. Scripts

| Command | Purpose |
| --- | --- |
| `./start.sh` | Install if needed, then run API + Vite dev server |
| `Start CampusFlow.command` | macOS: double-click to start the server and open the app |
| `./start.sh --prod` | Build and serve the app from the API server |
| `npm run dev` | Same dev setup via npm (requires Node on PATH) |
| `npm run build` | Production front-end build into `dist/` |
| `npm start` | Serve `dist/` + API on port 4318 |
| `npm run typecheck` | TypeScript check |
| `npm run seed` | Delete and reload demo data (restart the app afterwards) |

### Ports

- `4317` — Vite dev server (proxies `/api` to 4318)
- `4318` — Express API and, when `dist/` exists, the built app

Override the API port with `PORT=…`.

---

## 10. Data structures used

CampusFlow keeps its data in a SQLite database. The tables below are the
main data structures. Each one has a clear job.

### Core tables

| Table | Job |
| --- | --- |
| `students` | One row per enrolled student. Primary key is `student_no`. Holds name, program, year level, section, email. |
| `users` | Login accounts. Links to `students.student_no` for students. Stores role, password hash, avatar. |
| `sessions` | Active sign-in tokens. Stores a SHA-256 hash of the token, the user, and the expiry time. |
| `settings` | Key/value pairs for school year, semester, office hours, hold window, reminders, and toggles. |

### Record tables

| Table | Job |
| --- | --- |
| `documents` | One row per document request. Tracks type, status, dates, remarks, who encoded and updated it. |
| `uniform_orders` | One row per uniform order. Tracks category, item, size, quantity, status, tailoring status, dates. |
| `pe_inventory` | Stock counts. Primary key is `(item, size)` where item is Pants or Shirt. Quantity must be 0 or more. |

### Support tables

| Table | Job |
| --- | --- |
| `activity_log` | Audit trail of actions. Can point to an undo row through `undo_id`. |
| `status_changes` | One row per status move. Used to undo the newest change for a record. |
| `request_timeline` | History of events for one request (created, moved, claimed). |
| `notifications` | In-app notices for a user. Marked read by `read_at`. |
| `document_requirements` | Checklist items per document type. |
| `file_uploads` | Files attached to a document requirement. |
| `qr_tokens` | Pick-up pass tokens. Stores a hash, expiry, and used time. One use only. |
| `claim_receipts` | One row per claimed item. Holds the receipt number and release details. |
| `representative_auths` | Authorized persons who may collect for a student. |

### In-memory structures

| Structure | Where | Job |
| --- | --- | --- |
| `Map` named `attempts` | Server, `auth.js` | Counts failed sign-in tries per (identifier, IP). Used for throttling. |
| `Map` named `hits` | Server, `public.js` | Counts front-door status checks per IP. Used for rate limiting. |
| `Map` named `docGroups` / `uniformGroups` | Client, `reportFallback.ts` | Groups records by type or category while building reports. |

### Client-side storage

| Store | Job |
| --- | --- |
| `localStorage` | Keeps the sign-in token when "Remember me" is ticked. Also keeps the last loaded page for offline use. |
| `sessionStorage` | Keeps the sign-in token for the current tab only. |

Every record is linked to `students.student_no`, never to a display name. This
keeps records correct even when a student number is corrected.

---

## 11. Algorithms used

### Authentication

- **Password hashing.** `scrypt` with a random 16-byte salt. The stored value
  is `scrypt$salt$hash`. Verification uses a timing-safe compare.
- **Session token.** A random 32-byte (256-bit) token. Only its SHA-256 hash is
  stored. Tokens expire after 7 days.
- **Sign-in throttle.** Up to 8 failed tries per (identifier, IP) in 10
  minutes. After that, the user must wait.

### Access control

- **Role check.** Each route declares which roles may use it. The server
  checks the role on every request, not just in the interface.
- **Desk scoping.** Registrar sees documents. Custodian sees uniforms. Admin sees
  both. Enforced in the API.
- **Student scoping.** A student reads only their own records.

### Records and stock

- **Status flow.** Documents: Requested → Processing → Ready → Claimed (or
  Cancelled). Uniforms: Ordered → Ready → Claimed (or Cancelled).
- **Hold deadline.** Ready date plus the hold window in days. Shown on the pass,
  slip, and release sheet.
- **PE stock accounting.** Claiming a P.E. order deducts one piece from that
  piece and size. Moving it back out of Claimed restores one piece. A Pants claim
  never touches Shirt stock.
- **Undo.** Only the newest status change for a record can be undone. Undo goes
  through the normal update path, so stock, timeline, and notices stay correct.

### Reminders

- **Daily job.** Finds ready items whose ready date is older than the delay in
  Settings. Sends one in-app notice and one email per item. Stamps
  `reminder_sent_at` so the same item is never reminded twice.

### Pick-up pass

- **QR token.** A random token is hashed and stored with an expiry of 24 hours.
  Scanning marks it used. A used or expired token is rejected.

### Reports

- **Grouping.** Records are grouped by document type or uniform category.
- **Averages.** Mean days from request to ready, and from ready to claimed,
  rounded to one decimal place.
- **Oldest ready.** Ready items sorted by days waiting, top 10 shown.
- **Release sheet.** Filters claimed or ready items by the chosen day.

### Validation

- **Name check.** `looksLikeRealName` rejects placeholder text, keyboard runs,
  repeated letters, and names with no vowels. It allows particles, suffixes,
  hyphens, and middle initials.
- **CSV import.** If a pasted list has no header row, the import columns are
  used. Rows without `student_no` or `full_name` are skipped and reported.

### Image crop

- **Cover scale.** The image is scaled to cover a square frame at zoom 1.
- **Clamp offset.** Panning cannot show empty space; offsets are clamped to the
  image bounds.
- **Export.** The cropped image is drawn to a 320×320 canvas and saved as JPEG.

### Durable storage (optional)

- **Restore.** On boot, the newest mirror is downloaded twice with a short
  delay, so a late flush from the old container still wins.
- **Checkpoint.** After a write, the database is checkpointed with `VACUUM INTO`
  and uploaded after a short debounce. A pending flag ensures the newest state
  is uploaded.
- **Safety.** An empty database is never uploaded, so seeds cannot replace real
  records.

### Offline cache

- **Read cache.** Every successful read is saved in `localStorage`. A failed
  read falls back to the saved copy and shows a "saved data" banner.

---

## 12. Tools and libraries used

### Runtime and language

- **Node.js 22.5+** — runs the API. Required for `node:sqlite`.
- **TypeScript 5.8** — types for the front end.
- **JavaScript (ES modules)** — server code.

### Front end

- **React 18** — user interface.
- **React Router 6** — page routing.
- **Vite 5** — dev server and build tool.
- **qrcode** — generates pick-up pass QR codes.
- **Canvas API** — crops profile photos.
- **localStorage / sessionStorage** — token and cache storage.

### Back end

- **Express 4** — HTTP API and routing.
- **cors** — cross-origin requests for the hosted front end.
- **node:sqlite** — built-in SQLite driver. No native addon needed.
- **node:crypto** — scrypt, random bytes, SHA-256.
- **fetch** — calls the Resend email API.

### Storage and email

- **SQLite** — single file database (`data/campusflow.db`). Runs in WAL mode.
- **Supabase Storage** (optional) — mirrors the database and uploads for durable
  hosting on Render's free plan.
- **Resend** (optional) — sends ready and reminder emails via its REST API.

### Build and test

- **npm scripts** — dev, build, start, typecheck, seed, test.
- **node:test** — runs the test files in `tests/`.
- **concurrently** — runs API and Vite together in dev.

### Deployment and operations

- **GitHub Pages** — hosts the front end.
- **Render** — hosts the API.
- **GitHub Actions** — keep-alive ping, daily reminders, and API deploy hook.

---

*End of documentation.*