const Database = require('node:sqlite');
const path = require('path');

const root = path.resolve(path.dirname(require.resolve('./server/db.js')), '..');
const DB_PATH = path.join(root, 'data', 'campusflow.db');
const db = new Database(DB_PATH, { readonly: false });

// 1. Create qr_tokens table
db.exec(`
  CREATE TABLE IF NOT EXISTS qr_tokens (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    token_hash TEXT NOT NULL UNIQUE,
    entity_type TEXT NOT NULL,
    entity_id INTEGER NOT NULL,
    student_no TEXT NOT NULL,
    office TEXT NOT NULL DEFAULT 'Registrar\'s Office',
    expires_at TEXT NOT NULL,
    used_at TEXT,
    created_at TEXT NOT NULL,
    created_by TEXT NOT NULL
  );
  CREATE INDEX IF NOT EXISTS idx_qr_tokens_hash ON qr_tokens(token_hash);
  CREATE INDEX IF NOT EXISTS idx_qr_tokens_entity ON qr_tokens(entity_type, entity_id);
  CREATE INDEX IF NOT EXISTS idx_qr_tokens_student ON qr_tokens(student_no);
`);

// 2. Create claim_receipts table
db.exec(`
  CREATE TABLE IF NOT EXISTS claim_receipts (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    request_id INTEGER NOT NULL,
    student_no TEXT NOT NULL,
    entity_type TEXT NOT NULL,
    entity_id INTEGER NOT NULL,
    receipt_number TEXT NOT NULL UNIQUE,
    item_description TEXT NOT NULL,
    office TEXT NOT NULL DEFAULT 'Registrar\'s Office',
    released_to TEXT NOT NULL,
    released_by TEXT NOT NULL,
    released_at TEXT NOT NULL,
    created_at TEXT NOT NULL
  );
  CREATE INDEX IF NOT EXISTS idx_claim_receipts_number ON claim_receipts(receipt_number);
  CREATE INDEX IF NOT EXISTS idx_claim_receipts_request ON claim_receipts(request_id);
`);

// 3. Create pickup_appointments table
db.exec(`
  CREATE TABLE IF NOT EXISTS pickup_appointments (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    office TEXT NOT NULL DEFAULT 'Registrar\'s Office',
    date TEXT NOT NULL,
    time_slot TEXT NOT NULL,
    capacity INTEGER NOT NULL DEFAULT 1,
    booked_until TEXT,
    is_active INTEGER NOT NULL DEFAULT 1,
    created_at TEXT NOT NULL
  );
  CREATE INDEX IF NOT EXISTS idx_appointments_date ON pickup_appointments(date, time_slot);
`);

// 4. Create representative_auths table
db.exec(`
  CREATE TABLE IF NOT EXISTS representative_auths (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    student_no TEXT NOT NULL,
    representative_name TEXT NOT NULL,
    representative_id_number TEXT,
    document_authorization TEXT,
    id_authorization TEXT,
    status TEXT NOT NULL DEFAULT 'pending',
    approved_by TEXT,
    approved_at TEXT,
    notes TEXT,
    created_at TEXT NOT NULL,
    updated_at TEXT
  );
  CREATE INDEX IF NOT EXISTS idx_representative_auths_student ON representative_auths(student_no);
`);

// 5. Add qr_token column to documents table if not exists
const docColumns = db.prepare('PRAGMA table_info(documents)').all().map(c => c.name);
if (!docColumns.includes('qr_token')) {
  db.exec('ALTER TABLE documents ADD COLUMN qr_token TEXT;');
}
if (!docColumns.includes('pickup_appointment_id')) {
  db.exec('ALTER TABLE documents ADD COLUMN pickup_appointment_id INTEGER;');
}
if (!docColumns.includes('estimated_completion_date')) {
  db.exec('ALTER TABLE documents ADD COLUMN estimated_completion_date TEXT;');
}
if (!docColumns.includes('estimated_completion_note')) {
  db.exec('ALTER TABLE documents ADD COLUMN estimated_completion_note TEXT;');
}

// 6. Add qr_token column to uniform_orders table if not exists
const uniformColumns = db.prepare('PRAGMA table_info(uniform_orders)').all().map(c => c.name);
if (!uniformColumns.includes('qr_token')) {
  db.exec('ALTER TABLE uniform_orders ADD COLUMN qr_token TEXT;');
}
if (!uniformColumns.includes('pickup_appointment_id')) {
  db.exec('ALTER TABLE uniform_orders ADD COLUMN pickup_appointment_id INTEGER;');
}

console.log('Phase 2 database schema migration complete');
db.close();
