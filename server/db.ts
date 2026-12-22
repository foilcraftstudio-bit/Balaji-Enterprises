import { DatabaseSync } from 'node:sqlite';
import bcrypt from 'bcryptjs';
import fs from 'node:fs';
import path from 'node:path';
import { getBackupsDir } from './backup.ts';
import { nowIST, todayISO } from './utils/format.ts';

export const DATA_DIR = path.resolve(process.cwd(), 'data');
export const DEFAULT_DB_PATH = path.join(DATA_DIR, 'crm.db');

let dbInstance: DatabaseSync | null = null;
let currentDbPath: string = DEFAULT_DB_PATH;

export interface TrackedTableSpec {
  table: string;
  labelField: string;
  trackedColumns: string[];
  hasSoftDelete?: boolean;
}

export const TRACKED_TABLES: TrackedTableSpec[] = [
  {
    table: 'settings',
    labelField: 'business_name',
    hasSoftDelete: false,
    trackedColumns: [
      'business_name',
      'trade_name',
      'gstin',
      'state_code',
      'address',
      'phone',
      'email',
      'default_hsn_sac',
      'bank_details',
      'invoice_terms',
      'gst_bill_due_soon_days',
      'gst_bill_overdue_days',
      'non_gst_bill_due_soon_days',
      'non_gst_bill_overdue_days',
      'gst_credit_risk_days',
    ],
  },
  {
    table: 'customers',
    labelField: 'name',
    trackedColumns: [
      'name',
      'contact_person',
      'phone',
      'email',
      'address',
      'gstin',
      'credit_terms_days',
      'status',
      'notes',
    ],
  },
  {
    table: 'job_orders',
    labelField: 'job_no',
    trackedColumns: [
      'job_no',
      'invoice_no',
      'hsn_sac',
      'place_of_supply',
      'job_date',
      'customer_id',
      'description',
      'product_type',
      'size',
      'material',
      'quantity',
      'rate',
      'amount',
      'gst_percent',
      'gst_amount',
      'total',
      'delivery_date',
      'status',
      'notes',
    ],
  },
  {
    table: 'customer_receipts',
    labelField: 'receipt_no',
    trackedColumns: [
      'receipt_no',
      'job_id',
      'customer_id',
      'amount',
      'receipt_date',
      'mode',
      'reference_no',
      'notes',
    ],
  },
  {
    table: 'vendors',
    labelField: 'name',
    trackedColumns: ['name', 'contact', 'phone', 'gstin', 'category', 'opening_payable', 'notes'],
  },
  {
    table: 'purchases',
    labelField: 'bill_no',
    trackedColumns: [
      'purchase_date',
      'vendor_id',
      'item',
      'category',
      'quantity',
      'rate',
      'amount',
      'gst_percent',
      'gst_amount',
      'total',
      'bill_no',
      'payment_status',
      'notes',
    ],
  },
  {
    table: 'vendor_payments',
    labelField: 'reference_no',
    trackedColumns: ['vendor_id', 'purchase_id', 'amount', 'payment_date', 'mode', 'reference_no', 'notes'],
  },
  {
    table: 'follow_ups',
    labelField: 'title',
    trackedColumns: ['customer_id', 'job_id', 'title', 'due_date', 'status', 'notes'],
  },
  {
    table: 'expense_categories',
    labelField: 'name',
    hasSoftDelete: false,
    trackedColumns: ['name', 'include_in_pnl', 'is_hidden', 'sort_order'],
  },
  {
    table: 'expense_templates',
    labelField: 'name',
    trackedColumns: ['name', 'category_id', 'default_amount', 'due_day', 'payment_mode', 'paid_to', 'notes', 'is_paused'],
  },
  {
    table: 'expenses',
    labelField: 'paid_to',
    trackedColumns: ['expense_date', 'category_id', 'template_id', 'amount', 'gst_amount', 'total', 'payment_mode', 'paid_to', 'notes'],
  },
  {
    table: 'stock_types',
    labelField: 'name',
    hasSoftDelete: false,
    trackedColumns: ['name', 'is_hidden', 'is_foil', 'sort_order'],
  },
  {
    table: 'stock_units',
    labelField: 'name',
    hasSoftDelete: false,
    trackedColumns: ['name', 'is_hidden', 'sort_order'],
  },
  {
    table: 'stock_items',
    labelField: 'name',
    trackedColumns: [
      'name',
      'type_id',
      'unit_id',
      'reorder_level',
      'foil_colour',
      'foil_width_mm',
      'foil_roll_length_m',
      'location',
      'notes',
    ],
  },
  {
    table: 'stock_movements',
    labelField: 'movement_type',
    trackedColumns: [
      'item_id',
      'movement_date',
      'movement_type',
      'quantity',
      'quantity_delta',
      'counted_quantity',
      'source',
      'purchase_id',
      'expense_id',
      'reason',
      'job_id',
      'notes',
    ],
  },
];

export function getDbPath(): string {
  return process.env.CRM_DB_PATH ? path.resolve(process.env.CRM_DB_PATH) : DEFAULT_DB_PATH;
}

export function getDb(): DatabaseSync {
  const targetPath = getDbPath();
  if (!dbInstance || currentDbPath !== targetPath) {
    if (dbInstance) {
      dbInstance.close();
      dbInstance = null;
    }
    const dir = path.dirname(targetPath);
    if (!fs.existsSync(dir)) {
      fs.mkdirSync(dir, { recursive: true });
    }
    dbInstance = new DatabaseSync(targetPath);
    currentDbPath = targetPath;
    dbInstance.exec('PRAGMA journal_mode = WAL;');
    dbInstance.exec('PRAGMA foreign_keys = ON;');
    initSchema(dbInstance);
  }
  return dbInstance;
}

export function closeDb(): void {
  if (dbInstance) {
    dbInstance.close();
    dbInstance = null;
  }
}

function buildAuditTriggersSql(spec: TrackedTableSpec): string {
  const t = spec.table;
  const label = spec.labelField;
  const softDelete = spec.hasSoftDelete !== false;
  const jsonPairs = spec.trackedColumns.map((c) => `'${c}', NEW.${c}`).join(', ');

  const softDeleteGuard = softDelete
    ? `AND NOT (OLD.deleted_at IS NULL AND NEW.deleted_at IS NOT NULL)
      AND NOT (OLD.deleted_at IS NOT NULL AND NEW.deleted_at IS NULL)`
    : '';

  const updateChecks = spec.trackedColumns
    .map(
      (col) => `
    INSERT INTO audit_log (timestamp, user_id, username, table_name, record_id, action, field_name, old_value, new_value, summary)
    SELECT
      COALESCE((SELECT ts FROM _audit_context WHERE id = 1), datetime('now', '+5 hours', '+30 minutes')),
      (SELECT user_id FROM _audit_context WHERE id = 1),
      COALESCE((SELECT username FROM _audit_context WHERE id = 1), 'system'),
      '${t}',
      CAST(NEW.id AS TEXT),
      'update',
      '${col}',
      CAST(OLD.${col} AS TEXT),
      CAST(NEW.${col} AS TEXT),
      'Updated ${col} on ' || COALESCE(CAST(NEW.${label} AS TEXT), '#' || NEW.id)
    WHERE COALESCE((SELECT suppress_triggers FROM _audit_context WHERE id = 1), 0) = 0
      ${softDeleteGuard}
      AND OLD.${col} IS NOT NEW.${col};`
    )
    .join('\n');

  const softDeleteTriggers = softDelete
    ? `
      INSERT INTO audit_log (timestamp, user_id, username, table_name, record_id, action, field_name, old_value, new_value, summary)
      SELECT
        COALESCE((SELECT ts FROM _audit_context WHERE id = 1), datetime('now', '+5 hours', '+30 minutes')),
        (SELECT user_id FROM _audit_context WHERE id = 1),
        COALESCE((SELECT username FROM _audit_context WHERE id = 1), 'system'),
        '${t}',
        CAST(NEW.id AS TEXT),
        'delete',
        'deleted_at',
        NULL,
        NEW.deleted_at,
        'Soft-deleted ${t} ' || COALESCE(NULLIF(CAST(OLD.${label} AS TEXT), ''), '#' || OLD.id)
      WHERE COALESCE((SELECT suppress_triggers FROM _audit_context WHERE id = 1), 0) = 0
        AND OLD.deleted_at IS NULL AND NEW.deleted_at IS NOT NULL;

      INSERT INTO audit_log (timestamp, user_id, username, table_name, record_id, action, field_name, old_value, new_value, summary)
      SELECT
        COALESCE((SELECT ts FROM _audit_context WHERE id = 1), datetime('now', '+5 hours', '+30 minutes')),
        (SELECT user_id FROM _audit_context WHERE id = 1),
        COALESCE((SELECT username FROM _audit_context WHERE id = 1), 'system'),
        '${t}',
        CAST(NEW.id AS TEXT),
        'restore',
        'deleted_at',
        OLD.deleted_at,
        NULL,
        'Restored ${t} ' || COALESCE(NULLIF(CAST(NEW.${label} AS TEXT), ''), '#' || NEW.id)
      WHERE COALESCE((SELECT suppress_triggers FROM _audit_context WHERE id = 1), 0) = 0
        AND OLD.deleted_at IS NOT NULL AND NEW.deleted_at IS NULL;`
    : '';

  const redactedLogoCheck =
    t === 'settings'
      ? `
    INSERT INTO audit_log (timestamp, user_id, username, table_name, record_id, action, field_name, old_value, new_value, summary)
    SELECT
      COALESCE((SELECT ts FROM _audit_context WHERE id = 1), datetime('now', '+5 hours', '+30 minutes')),
      (SELECT user_id FROM _audit_context WHERE id = 1),
      COALESCE((SELECT username FROM _audit_context WHERE id = 1), 'system'),
      'settings',
      CAST(NEW.id AS TEXT),
      'update',
      'logo',
      CASE WHEN COALESCE(OLD.logo_data_url, '') = '' THEN '(none)' ELSE '(previous logo)' END,
      CASE WHEN COALESCE(NEW.logo_data_url, '') = '' THEN 'logo removed' ELSE 'logo updated' END,
      CASE WHEN COALESCE(NEW.logo_data_url, '') = '' THEN 'logo removed' ELSE 'logo updated' END
    WHERE COALESCE((SELECT suppress_triggers FROM _audit_context WHERE id = 1), 0) = 0
      AND OLD.logo_data_url IS NOT NEW.logo_data_url;`
      : '';

  return `
    DROP TRIGGER IF EXISTS trg_${t}_ai;
    CREATE TRIGGER trg_${t}_ai AFTER INSERT ON ${t}
    WHEN COALESCE((SELECT suppress_triggers FROM _audit_context WHERE id = 1), 0) = 0
    BEGIN
      INSERT INTO audit_log (timestamp, user_id, username, table_name, record_id, action, field_name, old_value, new_value, summary)
      VALUES (
        COALESCE((SELECT ts FROM _audit_context WHERE id = 1), datetime('now', '+5 hours', '+30 minutes')),
        (SELECT user_id FROM _audit_context WHERE id = 1),
        COALESCE((SELECT username FROM _audit_context WHERE id = 1), 'system'),
        '${t}',
        CAST(NEW.id AS TEXT),
        'create',
        'record',
        NULL,
        json_object(${jsonPairs}),
        'Created ${t} ' || COALESCE(NULLIF(CAST(NEW.${label} AS TEXT), ''), '#' || NEW.id)
      );
    END;

    DROP TRIGGER IF EXISTS trg_${t}_au;
    CREATE TRIGGER trg_${t}_au AFTER UPDATE ON ${t}
    BEGIN
      ${softDeleteTriggers}
      ${updateChecks}
      ${redactedLogoCheck}
    END;

    DROP TRIGGER IF EXISTS trg_${t}_ad;
    CREATE TRIGGER trg_${t}_ad AFTER DELETE ON ${t}
    WHEN COALESCE((SELECT suppress_triggers FROM _audit_context WHERE id = 1), 0) = 0
    BEGIN
      INSERT INTO audit_log (timestamp, user_id, username, table_name, record_id, action, field_name, old_value, new_value, summary)
      VALUES (
        COALESCE((SELECT ts FROM _audit_context WHERE id = 1), datetime('now', '+5 hours', '+30 minutes')),
        (SELECT user_id FROM _audit_context WHERE id = 1),
        COALESCE((SELECT username FROM _audit_context WHERE id = 1), 'system'),
        '${t}',
        CAST(OLD.id AS TEXT),
        'delete',
        'record',
        json_object('id', OLD.id, '${label}', OLD.${label}),
        NULL,
        'Hard-deleted ${t} #' || OLD.id
      );
    END;
  `;
}

export function initSchema(db: DatabaseSync): void {
  db.exec(`
    CREATE TABLE IF NOT EXISTS _audit_context (
      id INTEGER PRIMARY KEY CHECK (id = 1),
      user_id INTEGER DEFAULT NULL,
      username TEXT NOT NULL DEFAULT 'system',
      ts TEXT DEFAULT NULL,
      suppress_triggers INTEGER NOT NULL DEFAULT 0
    );
    INSERT OR IGNORE INTO _audit_context (id, user_id, username, suppress_triggers) VALUES (1, NULL, 'system', 0);

    CREATE TABLE IF NOT EXISTS users (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      username TEXT NOT NULL UNIQUE,
      full_name TEXT NOT NULL,
      password_hash TEXT NOT NULL,
      role TEXT NOT NULL CHECK (role IN ('Admin', 'Staff')),
      is_active INTEGER NOT NULL DEFAULT 1,
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS sessions (
      token TEXT PRIMARY KEY,
      user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      expires_at TEXT NOT NULL,
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS customers (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      name TEXT NOT NULL,
      contact_person TEXT NOT NULL DEFAULT '',
      phone TEXT NOT NULL DEFAULT '',
      email TEXT NOT NULL DEFAULT '',
      address TEXT NOT NULL DEFAULT '',
      gstin TEXT NOT NULL DEFAULT '',
      credit_terms_days INTEGER NOT NULL DEFAULT 30,
      status TEXT NOT NULL DEFAULT 'Active' CHECK (status IN ('Lead', 'Active', 'Inactive')),
      notes TEXT NOT NULL DEFAULT '',
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL,
      deleted_at TEXT DEFAULT NULL,
      deleted_by TEXT DEFAULT NULL
    );

    CREATE TABLE IF NOT EXISTS settings (
      id INTEGER PRIMARY KEY CHECK (id = 1),
      business_name TEXT NOT NULL DEFAULT 'Balaji Enterprises',
      trade_name TEXT NOT NULL DEFAULT '',
      gstin TEXT NOT NULL DEFAULT '',
      state_code TEXT NOT NULL DEFAULT '27',
      address TEXT NOT NULL DEFAULT '',
      phone TEXT NOT NULL DEFAULT '',
      email TEXT NOT NULL DEFAULT '',
      default_hsn_sac TEXT NOT NULL DEFAULT '',
      bank_details TEXT NOT NULL DEFAULT '',
      invoice_terms TEXT NOT NULL DEFAULT '',
      logo_data_url TEXT NOT NULL DEFAULT '',
      gst_bill_due_soon_days INTEGER NOT NULL DEFAULT 20,
      gst_bill_overdue_days INTEGER NOT NULL DEFAULT 30,
      non_gst_bill_due_soon_days INTEGER NOT NULL DEFAULT 150,
      non_gst_bill_overdue_days INTEGER NOT NULL DEFAULT 180,
      gst_credit_risk_days INTEGER NOT NULL DEFAULT 150,
      updated_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS job_orders (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      job_no TEXT NOT NULL UNIQUE,
      invoice_no TEXT DEFAULT NULL,
      hsn_sac TEXT NOT NULL DEFAULT '',
      place_of_supply TEXT NOT NULL DEFAULT '',
      job_date TEXT NOT NULL,
      customer_id INTEGER NOT NULL REFERENCES customers(id),
      description TEXT NOT NULL,
      product_type TEXT NOT NULL DEFAULT 'Visiting Card' CHECK (product_type IN ('Visiting Card', 'Box', 'Label', 'Foil Stamping', 'Other')),
      size TEXT NOT NULL DEFAULT '',
      material TEXT NOT NULL DEFAULT '',
      quantity REAL NOT NULL DEFAULT 1,
      rate REAL NOT NULL DEFAULT 0,
      amount REAL NOT NULL DEFAULT 0,
      gst_percent REAL NOT NULL DEFAULT 18,
      gst_amount REAL NOT NULL DEFAULT 0,
      total REAL NOT NULL DEFAULT 0,
      delivery_date TEXT NOT NULL,
      status TEXT NOT NULL DEFAULT 'Quote' CHECK (status IN ('Quote', 'In Production', 'Ready', 'Delivered', 'Paid')),
      notes TEXT NOT NULL DEFAULT '',
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL,
      deleted_at TEXT DEFAULT NULL,
      deleted_by TEXT DEFAULT NULL
    );

    CREATE TABLE IF NOT EXISTS customer_receipts (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      receipt_no TEXT NOT NULL UNIQUE,
      job_id INTEGER NOT NULL REFERENCES job_orders(id),
      customer_id INTEGER NOT NULL REFERENCES customers(id),
      amount REAL NOT NULL,
      receipt_date TEXT NOT NULL,
      mode TEXT NOT NULL DEFAULT 'UPI' CHECK (mode IN ('Cash', 'UPI', 'Bank', 'Cheque')),
      reference_no TEXT NOT NULL DEFAULT '',
      notes TEXT NOT NULL DEFAULT '',
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL,
      deleted_at TEXT DEFAULT NULL,
      deleted_by TEXT DEFAULT NULL
    );

    CREATE TABLE IF NOT EXISTS vendors (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      name TEXT NOT NULL,
      contact TEXT NOT NULL DEFAULT '',
      phone TEXT NOT NULL DEFAULT '',
      gstin TEXT NOT NULL DEFAULT '',
      category TEXT NOT NULL DEFAULT 'Paper',
      opening_payable REAL NOT NULL DEFAULT 0,
      notes TEXT NOT NULL DEFAULT '',
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL,
      deleted_at TEXT DEFAULT NULL,
      deleted_by TEXT DEFAULT NULL
    );

    CREATE TABLE IF NOT EXISTS purchases (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      purchase_date TEXT NOT NULL,
      vendor_id INTEGER NOT NULL REFERENCES vendors(id),
      item TEXT NOT NULL,
      category TEXT NOT NULL DEFAULT 'Paper',
      quantity REAL NOT NULL DEFAULT 1,
      rate REAL NOT NULL DEFAULT 0,
      amount REAL NOT NULL DEFAULT 0,
      gst_percent REAL NOT NULL DEFAULT 18,
      gst_amount REAL NOT NULL DEFAULT 0,
      total REAL NOT NULL DEFAULT 0,
      bill_no TEXT NOT NULL DEFAULT '',
      payment_status TEXT NOT NULL DEFAULT 'Unpaid' CHECK (payment_status IN ('Paid', 'Unpaid')),
      notes TEXT NOT NULL DEFAULT '',
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL,
      deleted_at TEXT DEFAULT NULL,
      deleted_by TEXT DEFAULT NULL
    );

    CREATE TABLE IF NOT EXISTS vendor_payments (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      vendor_id INTEGER NOT NULL REFERENCES vendors(id),
      purchase_id INTEGER DEFAULT NULL REFERENCES purchases(id),
      amount REAL NOT NULL,
      payment_date TEXT NOT NULL,
      mode TEXT NOT NULL DEFAULT 'Bank' CHECK (mode IN ('Cash', 'UPI', 'Bank', 'Cheque')),
      reference_no TEXT NOT NULL DEFAULT '',
      notes TEXT NOT NULL DEFAULT '',
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL,
      deleted_at TEXT DEFAULT NULL,
      deleted_by TEXT DEFAULT NULL
    );

    CREATE TABLE IF NOT EXISTS follow_ups (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      customer_id INTEGER DEFAULT NULL REFERENCES customers(id),
      job_id INTEGER DEFAULT NULL REFERENCES job_orders(id),
      title TEXT NOT NULL,
      due_date TEXT NOT NULL,
      status TEXT NOT NULL DEFAULT 'Pending' CHECK (status IN ('Pending', 'Done')),
      notes TEXT NOT NULL DEFAULT '',
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL,
      deleted_at TEXT DEFAULT NULL,
      deleted_by TEXT DEFAULT NULL
    );

    CREATE TABLE IF NOT EXISTS audit_log (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      timestamp TEXT NOT NULL,
      user_id INTEGER DEFAULT NULL,
      username TEXT NOT NULL,
      table_name TEXT NOT NULL,
      record_id TEXT NOT NULL,
      action TEXT NOT NULL CHECK (action IN ('create', 'update', 'delete', 'restore', 'import')),
      field_name TEXT NOT NULL DEFAULT '',
      old_value TEXT DEFAULT NULL,
      new_value TEXT DEFAULT NULL,
      summary TEXT NOT NULL DEFAULT ''
    );

    CREATE INDEX IF NOT EXISTS idx_audit_ts ON audit_log(timestamp DESC, id DESC);
    CREATE INDEX IF NOT EXISTS idx_audit_record ON audit_log(table_name, record_id);
    CREATE INDEX IF NOT EXISTS idx_jobs_cust ON job_orders(customer_id);
    CREATE INDEX IF NOT EXISTS idx_receipts_job ON customer_receipts(job_id);
    CREATE INDEX IF NOT EXISTS idx_purchases_vendor ON purchases(vendor_id);
    CREATE INDEX IF NOT EXISTS idx_followups_due ON follow_ups(due_date, status);
  `);

  // Safe idempotent Item 4 migration for existing pre-Item-4 databases
  const jobCols = db.prepare('PRAGMA table_info(job_orders)').all() as Array<{ name: string }>;
  const hasInvoiceNo = jobCols.some((c) => c.name === 'invoice_no');
  const hasHsnSac = jobCols.some((c) => c.name === 'hsn_sac');
  const hasPlaceOfSupply = jobCols.some((c) => c.name === 'place_of_supply');

  if (!hasInvoiceNo || !hasHsnSac || !hasPlaceOfSupply) {
    const existingCount = (db.prepare('SELECT COUNT(*) as cnt FROM job_orders').get() as { cnt: number }).cnt;
    if (existingCount > 0) {
      const backupsDir = getBackupsDir();
      fs.mkdirSync(backupsDir, { recursive: true });
      const hasPreItem4 = fs.readdirSync(backupsDir).some((f) => f.startsWith('crm-pre-item4'));
      if (!hasPreItem4 && fs.existsSync(getDbPath())) {
        const preBackupPath = path.join(backupsDir, `crm-pre-item4-${todayISO()}.db`);
        try {
          db.exec('PRAGMA wal_checkpoint(TRUNCATE);');
        } catch {
          // ignore if read-only or busy
        }
        fs.copyFileSync(getDbPath(), preBackupPath);
      }
    }
    if (!hasInvoiceNo) {
      db.exec('ALTER TABLE job_orders ADD COLUMN invoice_no TEXT DEFAULT NULL;');
    }
    if (!hasHsnSac) {
      db.exec("ALTER TABLE job_orders ADD COLUMN hsn_sac TEXT NOT NULL DEFAULT '';");
    }
    if (!hasPlaceOfSupply) {
      db.exec("ALTER TABLE job_orders ADD COLUMN place_of_supply TEXT NOT NULL DEFAULT '';");
    }
  }

  db.exec(
    'CREATE UNIQUE INDEX IF NOT EXISTS idx_jobs_invoice_no ON job_orders(invoice_no) WHERE invoice_no IS NOT NULL;'
  );

  // Safe idempotent Item 7 migration: add settings.logo_data_url with pre-item7 backup
  const settingsCols = db.prepare('PRAGMA table_info(settings)').all() as Array<{ name: string }>;
  const hasLogoDataUrl = settingsCols.some((c) => c.name === 'logo_data_url');
  if (!hasLogoDataUrl) {
    const existingSettingsCount = (db.prepare('SELECT COUNT(*) as cnt FROM settings').get() as { cnt: number }).cnt;
    const existingJobsCount = (db.prepare('SELECT COUNT(*) as cnt FROM job_orders').get() as { cnt: number }).cnt;
    if (existingSettingsCount > 0 || existingJobsCount > 0) {
      const backupsDir = getBackupsDir();
      fs.mkdirSync(backupsDir, { recursive: true });
      const hasPreItem7 = fs.readdirSync(backupsDir).some((f) => f.startsWith('crm-pre-item7'));
      if (!hasPreItem7 && fs.existsSync(getDbPath())) {
        const preBackupPath = path.join(backupsDir, `crm-pre-item7-${todayISO()}.db`);
        try {
          db.exec('PRAGMA wal_checkpoint(TRUNCATE);');
        } catch {
          // ignore if read-only or busy
        }
        fs.copyFileSync(getDbPath(), preBackupPath);
      }
    }
    db.exec("ALTER TABLE settings ADD COLUMN logo_data_url TEXT NOT NULL DEFAULT '';");
  }

  // Safe idempotent Item 8b migration: add vendor payment alert threshold columns with pre-item8b backup
  const settingsColsAfter7 = db.prepare('PRAGMA table_info(settings)').all() as Array<{ name: string }>;
  const hasGstDueSoon = settingsColsAfter7.some((c) => c.name === 'gst_bill_due_soon_days');
  const hasGstOverdue = settingsColsAfter7.some((c) => c.name === 'gst_bill_overdue_days');
  const hasNonGstDueSoon = settingsColsAfter7.some((c) => c.name === 'non_gst_bill_due_soon_days');
  const hasNonGstOverdue = settingsColsAfter7.some((c) => c.name === 'non_gst_bill_overdue_days');
  const hasGstCreditRisk = settingsColsAfter7.some((c) => c.name === 'gst_credit_risk_days');

  if (!hasGstDueSoon || !hasGstOverdue || !hasNonGstDueSoon || !hasNonGstOverdue || !hasGstCreditRisk) {
    const existingSettingsCount = (db.prepare('SELECT COUNT(*) as cnt FROM settings').get() as { cnt: number }).cnt;
    const existingJobsCount = (db.prepare('SELECT COUNT(*) as cnt FROM job_orders').get() as { cnt: number }).cnt;
    const existingPurchasesCount = (db.prepare('SELECT COUNT(*) as cnt FROM purchases').get() as { cnt: number }).cnt;
    if (existingSettingsCount > 0 || existingJobsCount > 0 || existingPurchasesCount > 0) {
      const backupsDir = getBackupsDir();
      fs.mkdirSync(backupsDir, { recursive: true });
      const hasPreItem8b = fs.readdirSync(backupsDir).some((f) => f.startsWith('crm-pre-item8b'));
      if (!hasPreItem8b && fs.existsSync(getDbPath())) {
        const preBackupPath = path.join(backupsDir, `crm-pre-item8b-${todayISO()}.db`);
        try {
          db.exec('PRAGMA wal_checkpoint(TRUNCATE);');
        } catch {
          // ignore if read-only or busy
        }
        fs.copyFileSync(getDbPath(), preBackupPath);
      }
    }
    if (!hasGstDueSoon) {
      db.exec('ALTER TABLE settings ADD COLUMN gst_bill_due_soon_days INTEGER NOT NULL DEFAULT 20;');
    }
    if (!hasGstOverdue) {
      db.exec('ALTER TABLE settings ADD COLUMN gst_bill_overdue_days INTEGER NOT NULL DEFAULT 30;');
    }
    if (!hasNonGstDueSoon) {
      db.exec('ALTER TABLE settings ADD COLUMN non_gst_bill_due_soon_days INTEGER NOT NULL DEFAULT 150;');
    }
    if (!hasNonGstOverdue) {
      db.exec('ALTER TABLE settings ADD COLUMN non_gst_bill_overdue_days INTEGER NOT NULL DEFAULT 180;');
    }
    if (!hasGstCreditRisk) {
      db.exec('ALTER TABLE settings ADD COLUMN gst_credit_risk_days INTEGER NOT NULL DEFAULT 150;');
    }
  }

  // Safe idempotent Item 8 migration check BEFORE inserting default settings row on fresh DBs
  const item8Tables = db
    .prepare(
      "SELECT name FROM sqlite_master WHERE type='table' AND name IN ('expense_categories', 'expense_templates', 'expenses')"
    )
    .all() as Array<{ name: string }>;

  if (item8Tables.length < 3) {
    const existingCustomersCount = (db.prepare('SELECT COUNT(*) as cnt FROM customers').get() as { cnt: number }).cnt;
    const existingJobsCount = (db.prepare('SELECT COUNT(*) as cnt FROM job_orders').get() as { cnt: number }).cnt;
    const existingPurchasesCount = (db.prepare('SELECT COUNT(*) as cnt FROM purchases').get() as { cnt: number }).cnt;
    const existingSettingsCount = (db.prepare('SELECT COUNT(*) as cnt FROM settings').get() as { cnt: number }).cnt;
    if (existingCustomersCount > 0 || existingJobsCount > 0 || existingPurchasesCount > 0 || existingSettingsCount > 0) {
      const backupsDir = getBackupsDir();
      fs.mkdirSync(backupsDir, { recursive: true });
      const hasPreItem8 = fs
        .readdirSync(backupsDir)
        .some((f) => f.startsWith('crm-pre-item8') && !f.startsWith('crm-pre-item8b'));
      if (!hasPreItem8 && fs.existsSync(getDbPath())) {
        const preBackupPath = path.join(backupsDir, `crm-pre-item8-${todayISO()}.db`);
        try {
          db.exec('PRAGMA wal_checkpoint(TRUNCATE);');
        } catch {
          // ignore if read-only or busy
        }
        fs.copyFileSync(getDbPath(), preBackupPath);
      }
    }
  }

  // Safe idempotent Item 9 migration check BEFORE inserting default settings row on fresh DBs
  const item9Tables = db
    .prepare(
      "SELECT name FROM sqlite_master WHERE type='table' AND name IN ('stock_types', 'stock_units', 'stock_items', 'stock_movements')"
    )
    .all() as Array<{ name: string }>;

  if (item9Tables.length < 4) {
    const existingCustomersCount = (db.prepare('SELECT COUNT(*) as cnt FROM customers').get() as { cnt: number }).cnt;
    const existingJobsCount = (db.prepare('SELECT COUNT(*) as cnt FROM job_orders').get() as { cnt: number }).cnt;
    const existingPurchasesCount = (db.prepare('SELECT COUNT(*) as cnt FROM purchases').get() as { cnt: number }).cnt;
    const existingSettingsCount = (db.prepare('SELECT COUNT(*) as cnt FROM settings').get() as { cnt: number }).cnt;
    if (existingCustomersCount > 0 || existingJobsCount > 0 || existingPurchasesCount > 0 || existingSettingsCount > 0) {
      const backupsDir = getBackupsDir();
      fs.mkdirSync(backupsDir, { recursive: true });
      const hasPreItem9 = fs.readdirSync(backupsDir).some((f) => f.startsWith('crm-pre-item9'));
      if (!hasPreItem9 && fs.existsSync(getDbPath())) {
        const preBackupPath = path.join(backupsDir, `crm-pre-item9-${todayISO()}.db`);
        try {
          db.exec('PRAGMA wal_checkpoint(TRUNCATE);');
        } catch {
          // ignore if read-only or busy
        }
        fs.copyFileSync(getDbPath(), preBackupPath);
      }
    }
  }

  db.prepare(
    `INSERT OR IGNORE INTO settings (
       id, business_name, trade_name, gstin, state_code, address, phone, email, default_hsn_sac,
       bank_details, invoice_terms, logo_data_url,
       gst_bill_due_soon_days, gst_bill_overdue_days, non_gst_bill_due_soon_days, non_gst_bill_overdue_days, gst_credit_risk_days,
       updated_at
     )
     VALUES (1, 'Balaji Enterprises', '', '', '27', '', '', '', '', '', '', '', 20, 30, 150, 180, 150, ?)`
  ).run(nowIST());

  db.exec(`
    CREATE TABLE IF NOT EXISTS expense_categories (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      name TEXT NOT NULL UNIQUE,
      include_in_pnl INTEGER NOT NULL DEFAULT 1,
      is_hidden INTEGER NOT NULL DEFAULT 0,
      sort_order INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS expense_templates (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      name TEXT NOT NULL,
      category_id INTEGER NOT NULL REFERENCES expense_categories(id),
      default_amount REAL NOT NULL DEFAULT 0,
      due_day INTEGER NOT NULL DEFAULT 1 CHECK (due_day BETWEEN 1 AND 31),
      payment_mode TEXT NOT NULL DEFAULT 'Cash' CHECK (payment_mode IN ('Cash', 'UPI', 'Bank', 'Cheque')),
      paid_to TEXT NOT NULL DEFAULT '',
      notes TEXT NOT NULL DEFAULT '',
      is_paused INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL,
      deleted_at TEXT DEFAULT NULL,
      deleted_by TEXT DEFAULT NULL
    );

    CREATE TABLE IF NOT EXISTS expenses (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      expense_date TEXT NOT NULL,
      category_id INTEGER NOT NULL REFERENCES expense_categories(id),
      template_id INTEGER DEFAULT NULL REFERENCES expense_templates(id),
      amount REAL NOT NULL,
      gst_amount REAL NOT NULL DEFAULT 0,
      total REAL NOT NULL,
      payment_mode TEXT NOT NULL DEFAULT 'Cash' CHECK (payment_mode IN ('Cash', 'UPI', 'Bank', 'Cheque')),
      paid_to TEXT NOT NULL DEFAULT '',
      notes TEXT NOT NULL DEFAULT '',
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL,
      deleted_at TEXT DEFAULT NULL,
      deleted_by TEXT DEFAULT NULL
    );

    CREATE INDEX IF NOT EXISTS idx_expenses_date ON expenses(expense_date);
    CREATE INDEX IF NOT EXISTS idx_expenses_cat ON expenses(category_id);
    CREATE INDEX IF NOT EXISTS idx_expenses_tpl ON expenses(template_id);
  `);

  const existingCategoryCount = (
    db.prepare('SELECT COUNT(*) as cnt FROM expense_categories').get() as { cnt: number }
  ).cnt;
  if (existingCategoryCount === 0) {
    const defaultCategories = [
      'Rent',
      'Electricity',
      'Paper and Materials',
      'Foil Rolls',
      'Dies and Blocks',
      'Packing Material',
      'Outsourced Job Work',
      'Machine Repair and Maintenance',
      'Transport and Delivery',
      'Office and Stationery',
      'Tea and Food',
      'Telephone and Internet',
      'Salary and Wages',
      'Other',
    ];
    const now = nowIST();
    const insertCat = db.prepare(
      `INSERT INTO expense_categories (name, include_in_pnl, is_hidden, sort_order, created_at, updated_at)
       VALUES (?, 1, 0, ?, ?, ?)`
    );
    defaultCategories.forEach((catName, idx) => {
      insertCat.run(catName, idx + 1, now, now);
    });
  }

  db.exec(`
    CREATE TABLE IF NOT EXISTS stock_types (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      name TEXT NOT NULL UNIQUE,
      is_hidden INTEGER NOT NULL DEFAULT 0,
      is_foil INTEGER NOT NULL DEFAULT 0,
      sort_order INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS stock_units (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      name TEXT NOT NULL UNIQUE,
      is_hidden INTEGER NOT NULL DEFAULT 0,
      sort_order INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS stock_items (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      name TEXT NOT NULL,
      type_id INTEGER NOT NULL REFERENCES stock_types(id),
      unit_id INTEGER NOT NULL REFERENCES stock_units(id),
      reorder_level REAL NOT NULL DEFAULT 0,
      foil_colour TEXT NOT NULL DEFAULT '',
      foil_width_mm REAL DEFAULT NULL,
      foil_roll_length_m REAL DEFAULT NULL,
      location TEXT NOT NULL DEFAULT '',
      notes TEXT NOT NULL DEFAULT '',
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL,
      deleted_at TEXT DEFAULT NULL,
      deleted_by TEXT DEFAULT NULL
    );

    CREATE UNIQUE INDEX IF NOT EXISTS idx_stock_items_active_name
      ON stock_items(LOWER(name)) WHERE deleted_at IS NULL;

    CREATE TABLE IF NOT EXISTS stock_movements (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      item_id INTEGER NOT NULL REFERENCES stock_items(id),
      movement_date TEXT NOT NULL,
      movement_type TEXT NOT NULL CHECK (movement_type IN ('in', 'out', 'adjustment')),
      quantity REAL NOT NULL,
      quantity_delta REAL NOT NULL,
      counted_quantity REAL DEFAULT NULL,
      source TEXT NOT NULL DEFAULT '',
      purchase_id INTEGER DEFAULT NULL REFERENCES purchases(id),
      expense_id INTEGER DEFAULT NULL REFERENCES expenses(id),
      reason TEXT NOT NULL DEFAULT '',
      job_id INTEGER DEFAULT NULL REFERENCES job_orders(id),
      notes TEXT NOT NULL DEFAULT '',
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL,
      deleted_at TEXT DEFAULT NULL,
      deleted_by TEXT DEFAULT NULL
    );

    CREATE INDEX IF NOT EXISTS idx_stock_items_type ON stock_items(type_id);
    CREATE INDEX IF NOT EXISTS idx_stock_movements_item_date ON stock_movements(item_id, movement_date);
  `);

  const existingStockTypeCount = (
    db.prepare('SELECT COUNT(*) as cnt FROM stock_types').get() as { cnt: number }
  ).cnt;
  if (existingStockTypeCount === 0) {
    const defaultStockTypes: Array<{ name: string; isFoil: number }> = [
      { name: 'Foil', isFoil: 1 },
      { name: 'Paper and Board', isFoil: 0 },
      { name: 'Ink and Chemicals', isFoil: 0 },
      { name: 'Consumables', isFoil: 0 },
      { name: 'Dies and Blocks', isFoil: 0 },
      { name: 'Machine Parts', isFoil: 0 },
      { name: 'Assets (peripherals and tools)', isFoil: 0 },
    ];
    const now = nowIST();
    const insertType = db.prepare(
      `INSERT INTO stock_types (name, is_hidden, is_foil, sort_order, created_at, updated_at)
       VALUES (?, 0, ?, ?, ?, ?)`
    );
    defaultStockTypes.forEach((st, idx) => {
      insertType.run(st.name, st.isFoil, idx + 1, now, now);
    });
  }

  const existingStockUnitCount = (
    db.prepare('SELECT COUNT(*) as cnt FROM stock_units').get() as { cnt: number }
  ).cnt;
  if (existingStockUnitCount === 0) {
    const defaultUnits = [
      'Piece',
      'Item',
      'Roll',
      'Metre',
      'Sheet',
      'Kg',
      'Litre',
      'Box',
      'Packet',
      'Set',
    ];
    const now = nowIST();
    const insertUnit = db.prepare(
      `INSERT INTO stock_units (name, is_hidden, sort_order, created_at, updated_at)
       VALUES (?, 0, ?, ?, ?)`
    );
    defaultUnits.forEach((unitName, idx) => {
      insertUnit.run(unitName, idx + 1, now, now);
    });
  }

  for (const spec of TRACKED_TABLES) {
    db.exec(buildAuditTriggersSql(spec));
  }

  ensureDefaultUsers(db);
}

export function ensureDefaultUsers(db: DatabaseSync): void {
  const count = (db.prepare('SELECT COUNT(*) as cnt FROM users').get() as { cnt: number }).cnt;
  if (count > 0) return;

  const now = nowIST();
  const adminHash = bcrypt.hashSync(process.env.ADMIN_DEFAULT_PASSWORD || 'admin123', 10);
  const staffHash = bcrypt.hashSync(process.env.STAFF_DEFAULT_PASSWORD || 'staff123', 10);

  const stmt = db.prepare(
    'INSERT INTO users (username, full_name, password_hash, role, is_active, created_at) VALUES (?, ?, ?, ?, 1, ?)'
  );
  stmt.run('admin', 'Murugan Admin', adminHash, 'Admin', now);
  stmt.run('staff', 'Operator Staff', staffHash, 'Staff', now);
}
