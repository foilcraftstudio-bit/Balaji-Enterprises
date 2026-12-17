import { DatabaseSync } from 'node:sqlite';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { after, before, describe, test } from 'node:test';
import ExcelJS from 'exceljs';
import type { AddressInfo } from 'node:net';
import { createApp } from '../server/app.ts';
import { listBackups, pruneOldBackups, runDailyBackup } from '../server/backup.ts';
import { closeDb, getDb, initSchema } from '../server/db.ts';
import { seedDatabase } from '../server/seed.ts';

const tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'murugan-crm-test-'));
const testDbPath = path.join(tmpRoot, 'data', 'crm.db');
const testBackupsDir = path.join(tmpRoot, 'backups');
const testImportDir = path.join(tmpRoot, 'import');

fs.mkdirSync(testBackupsDir, { recursive: true });
fs.mkdirSync(testImportDir, { recursive: true });

process.env.CRM_DB_PATH = testDbPath;
process.env.CRM_BACKUPS_DIR = testBackupsDir;
process.env.CRM_IMPORT_DIR = testImportDir;

let baseUrl = '';
let server: ReturnType<ReturnType<typeof createApp>['listen']>;

async function loginAs(username: string, password: string): Promise<string> {
  const res = await fetch(`${baseUrl}/api/auth/login`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ username, password }),
  });
  assert.equal(res.status, 200, `Login failed for ${username}`);
  const setCookie = res.headers.get('set-cookie') || '';
  const cookie = setCookie.split(';')[0];
  assert.ok(cookie.includes('murugan_crm_session='), 'Expected session cookie');
  return cookie;
}

async function apiJson(pathname: string, cookie: string, init?: RequestInit) {
  const res = await fetch(`${baseUrl}${pathname}`, {
    ...init,
    headers: {
      'Content-Type': 'application/json',
      Cookie: cookie,
      ...(init?.headers || {}),
    },
  });
  const text = await res.text();
  let body: any = null;
  try {
    body = JSON.parse(text);
  } catch {
    body = text;
  }
  return { status: res.status, headers: res.headers, body };
}

before(async () => {
  const app = createApp();
  await new Promise<void>((resolve) => {
    server = app.listen(0, '127.0.0.1', () => {
      const addr = server.address() as AddressInfo;
      baseUrl = `http://127.0.0.1:${addr.port}`;
      resolve();
    });
  });
});

after(() => {
  server?.close();
  closeDb();
  fs.rmSync(tmpRoot, { recursive: true, force: true });
});

describe('Murugan Enterprise CRM — Full 4-Phase Verification', () => {
  let adminCookie = '';
  let staffCookie = '';

  test('Phase 1: DB init, bcrypt auth, role access (Admin vs Staff), GSTIN validation', async () => {
    const unauth = await fetch(`${baseUrl}/api/customers`);
    assert.equal(unauth.status, 401);

    const badLogin = await fetch(`${baseUrl}/api/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ username: 'admin', password: 'wrong' }),
    });
    assert.equal(badLogin.status, 401);

    adminCookie = await loginAs('admin', 'admin123');
    staffCookie = await loginAs('staff', 'staff123');

    const meAdmin = await apiJson('/api/auth/me', adminCookie);
    assert.equal(meAdmin.body.user.role, 'Admin');

    const meStaff = await apiJson('/api/auth/me', staffCookie);
    assert.equal(meStaff.body.user.role, 'Staff');

    // Staff cannot access Admin-only endpoints
    const staffTrash = await apiJson('/api/trash', staffCookie);
    assert.equal(staffTrash.status, 403);
    const staffExport = await apiJson('/api/export/customers?format=csv', staffCookie);
    assert.equal(staffExport.status, 403);
    const staffBackups = await apiJson('/api/backups', staffCookie);
    assert.equal(staffBackups.status, 403);

    // Invalid GSTIN should fail with clear 400 error
    const badGst = await apiJson('/api/customers', staffCookie, {
      method: 'POST',
      body: JSON.stringify({ name: 'Test Printer', gstin: 'INVALID123' }),
    });
    assert.equal(badGst.status, 400);
    assert.match(badGst.body.error, /15 characters/i);
  });

  test('Phase 2: Seeder (10 customers, 15 jobs, 8 vendors) & core CRUD calculations', async () => {
    const seedRes = seedDatabase({ force: true });
    assert.equal(seedRes.seeded, true);

    const custs = await apiJson('/api/customers', staffCookie);
    assert.equal(custs.body.length, 10);
    const jobs = await apiJson('/api/jobs', staffCookie);
    assert.equal(jobs.body.length, 15);
    const vendors = await apiJson('/api/vendors', staffCookie);
    assert.equal(vendors.body.length, 8);

    // Create customer as Staff
    const cRes = await apiJson('/api/customers', staffCookie, {
      method: 'POST',
      body: JSON.stringify({
        name: 'Jain Foil Works',
        contact_person: 'Manish Jain',
        phone: '9820001122',
        gstin: '27AAACJ1234F1Z2',
        credit_terms_days: 15,
        status: 'Active',
      }),
    });
    assert.equal(cRes.status, 201);
    const customerId = cRes.body.id;

    // Create job order -> verify auto GST & total calculation
    const jRes = await apiJson('/api/jobs', staffCookie, {
      method: 'POST',
      body: JSON.stringify({
        customer_id: customerId,
        job_date: '10-12-2026',
        delivery_date: '15-12-2026',
        description: 'Gold Foil Box Sleeves',
        product_type: 'Foil Stamping',
        size: '10x4 in',
        material: '350 GSM Ivory',
        quantity: 1000,
        rate: 12,
        gst_percent: 18,
        status: 'In Production',
      }),
    });
    assert.equal(jRes.status, 201);
    const jobId = jRes.body.id;

    const allJobs = await apiJson('/api/jobs', staffCookie);
    const createdJob = allJobs.body.find((j: any) => j.id === jobId);
    assert.equal(createdJob.amount, 12000);
    assert.equal(createdJob.gst_amount, 2160);
    assert.equal(createdJob.total, 14160);
    assert.equal(createdJob.balance_due, 14160);

    // Record partial receipt -> verify balance_due updates automatically
    const rRes = await apiJson('/api/receipts', staffCookie, {
      method: 'POST',
      body: JSON.stringify({
        job_id: jobId,
        amount: 5000,
        receipt_date: '10-12-2026',
        mode: 'UPI',
        reference_no: 'UPI-TEST-01',
      }),
    });
    assert.equal(rRes.status, 201);

    const allReceipts = await apiJson('/api/receipts', staffCookie);
    const createdRcp = allReceipts.body.find((r: any) => r.id === rRes.body.id);
    assert.equal(createdRcp.balance_due, 9160);
  });

  test('Phase 3: Automatic triggers, field diff, live SSE stream, soft delete & Admin restore', async () => {
    // Open SSE connection
    const abort = new AbortController();
    const sseRes = await fetch(`${baseUrl}/api/activity/stream`, {
      headers: { Cookie: adminCookie },
      signal: abort.signal,
    });
    assert.equal(sseRes.status, 200);
    const reader = sseRes.body!.getReader();
    const decoder = new TextDecoder();
    let sseBuffer = '';

    const readUntil = async (needle: string) => {
      const deadline = Date.now() + 4000;
      while (Date.now() < deadline) {
        const { value, done } = await reader.read();
        if (done) break;
        sseBuffer += decoder.decode(value, { stream: true });
        if (sseBuffer.includes(needle)) return true;
      }
      return false;
    };

    // Create and update a customer as Staff
    const cRes = await apiJson('/api/customers', staffCookie, {
      method: 'POST',
      body: JSON.stringify({ name: 'Audit Test Client', phone: '9999900000', status: 'Lead' }),
    });
    const custId = cRes.body.id;

    await apiJson(`/api/customers/${custId}`, staffCookie, {
      method: 'PUT',
      body: JSON.stringify({ phone: '9888877777', status: 'Active' }),
    });

    // Verify SSE received live update event without page refresh
    const gotSse = await readUntil('9888877777');
    abort.abort();
    assert.equal(gotSse, true, 'Expected live SSE stream to push updated phone value');

    // Staff cannot delete
    const staffDel = await apiJson(`/api/customers/${custId}`, staffCookie, { method: 'DELETE' });
    assert.equal(staffDel.status, 403);

    // Admin soft-deletes -> moves to Trash -> restores
    const adminDel = await apiJson(`/api/customers/${custId}`, adminCookie, { method: 'DELETE' });
    assert.equal(adminDel.status, 200);

    const trashRes = await apiJson('/api/trash', adminCookie);
    assert.ok(trashRes.body.some((t: any) => t.table_name === 'customers' && t.id === custId));

    const restoreRes = await apiJson(`/api/trash/customers/${custId}/restore`, adminCookie, { method: 'POST' });
    assert.equal(restoreRes.status, 200);

    // Verify record history timeline has create -> update (phone, status) -> delete -> restore
    const histRes = await apiJson(`/api/history/customers/${custId}`, adminCookie);
    const actions = histRes.body.map((h: any) => h.action);
    assert.ok(actions.includes('create'));
    assert.ok(actions.includes('update'));
    assert.ok(actions.includes('delete'));
    assert.ok(actions.includes('restore'));

    const phoneDiff = histRes.body.find((h: any) => h.field_name === 'phone');
    assert.equal(phoneDiff.old_value, '9999900000');
    assert.equal(phoneDiff.new_value, '9888877777');
    assert.equal(phoneDiff.username, 'staff');
  });

  test('Phase 4: Dashboard KPIs, Excel Import (inspect -> preview -> duplicate check -> single audit), Exports & 30-Backup Retention', async () => {
    // 1. Dashboard check
    const dash = await apiJson('/api/dashboard', adminCookie);
    assert.equal(dash.status, 200);
    assert.ok(dash.body.summary.totalJobs >= 16);
    assert.ok(dash.body.summary.pendingReceivables > 0);
    assert.ok(dash.body.summary.pendingPayables > 0);

    // 2. Create sample multi-sheet Excel workbook in ./import/
    const wb = new ExcelJS.Workbook();
    const wsJan = wb.addWorksheet('Jan 2025');
    wsJan.addRow(['Date', 'Customer Name', 'Job Description', 'Product Type', 'Qty', 'Rate', 'GST %']);
    wsJan.addRow(['15-01-2025', 'Excel Import Co', 'Foil Stamped Box Batch 1', 'Box', 500, 20, 18]);
    // Intentional duplicate row inside workbook
    wsJan.addRow(['15-01-2025', 'Excel Import Co', 'Foil Stamped Box Batch 1', 'Box', 500, 20, 18]);

    const wsFeb = wb.addWorksheet('Feb 2025');
    wsFeb.addRow(['Date', 'Customer Name', 'Job Description', 'Product Type', 'Qty', 'Rate', 'GST %']);
    wsFeb.addRow(['10-02-2025', 'Bombay Mithai House', 'Imported Foil Sleeves', 'Foil Stamping', 1000, 10, 18]);

    await wb.xlsx.writeFile(path.join(testImportDir, 'master_jobs.xlsx'));

    const inspect = await apiJson('/api/import/inspect', adminCookie);
    assert.equal(inspect.status, 200);
    assert.equal(inspect.body.files[0], 'master_jobs.xlsx');
    assert.equal(inspect.body.sheets.length, 2);

    const mapping = inspect.body.proposedMapping;
    const sheets = inspect.body.sheets.map((s: any) => s.name);

    const preview = await apiJson('/api/import/preview', adminCookie, {
      method: 'POST',
      body: JSON.stringify({ filename: 'master_jobs.xlsx', sheets, mapping }),
    });
    assert.equal(preview.status, 200);
    assert.equal(preview.body.validRows.length, 2);
    assert.equal(preview.body.duplicateRows.length, 1);

    const commit = await apiJson('/api/import/commit', adminCookie, {
      method: 'POST',
      body: JSON.stringify({ filename: 'master_jobs.xlsx', sheets, mapping }),
    });
    assert.equal(commit.status, 201);
    assert.equal(commit.body.importedJobs, 2);
    assert.equal(commit.body.skippedDuplicates, 1);

    // Confirm import logged as ONE audit entry
    const importLogs = await apiJson('/api/audit-log?action=import', adminCookie);
    assert.equal(importLogs.body.rows.length, 1);
    assert.match(importLogs.body.rows[0].summary, /Imported 2 jobs/);

    // 3. CSV and Excel export
    const csvRes = await fetch(`${baseUrl}/api/export/audit_log?format=csv`, {
      headers: { Cookie: adminCookie },
    });
    assert.equal(csvRes.status, 200);
    const csvText = await csvRes.text();
    assert.ok(csvText.includes('timestamp,username,table_name'));

    const xlsxRes = await fetch(`${baseUrl}/api/export/job_orders?format=xlsx`, {
      headers: { Cookie: adminCookie },
    });
    assert.equal(xlsxRes.status, 200);
    const xlsxBuf = Buffer.from(await xlsxRes.arrayBuffer());
    assert.ok(xlsxBuf.length > 500);

    // 4. Backup & 30-file retention check
    const db = getDb();
    for (let i = 1; i <= 33; i++) {
      const fakeName = `crm-2026-01-${String(i).padStart(2, '0')}.db`;
      fs.writeFileSync(path.join(testBackupsDir, fakeName), 'dummy');
    }
    const bRes = await runDailyBackup(db, { force: true, maxKeep: 30 });
    assert.equal(bRes.created, true);
    const remaining = listBackups();
    assert.equal(remaining.length, 30);
  });

  test('Item 4: Business settings (Admin-only edit + audit), FY invoice_no assignment & lock, Place of supply', async () => {
    // 1. Default settings check
    const staffGet = await apiJson('/api/settings', staffCookie);
    assert.equal(staffGet.status, 200);
    assert.equal(staffGet.body.business_name, 'Balaji Enterprises');
    assert.equal(staffGet.body.state_code, '27');
    assert.equal(staffGet.body.default_hsn_sac, '');

    // Staff cannot update settings
    const staffPut = await apiJson('/api/settings', staffCookie, {
      method: 'PUT',
      body: JSON.stringify({ business_name: 'Hacked Name' }),
    });
    assert.equal(staffPut.status, 403);

    // Admin updates settings -> audit logged
    const adminPut = await apiJson('/api/settings', adminCookie, {
      method: 'PUT',
      body: JSON.stringify({
        business_name: 'Balaji Enterprises',
        trade_name: 'Balaji Print & Foil',
        state_code: '27',
        default_hsn_sac: '4911',
      }),
    });
    assert.equal(adminPut.status, 200);
    assert.equal(adminPut.body.trade_name, 'Balaji Print & Foil');
    assert.equal(adminPut.body.default_hsn_sac, '4911');

    const settingsHist = await apiJson('/api/history/settings/1', adminCookie);
    assert.equal(settingsHist.status, 200);
    assert.ok(settingsHist.body.some((h: any) => h.field_name === 'trade_name' && h.new_value === 'Balaji Print & Foil'));

    // 2. Existing jobs do not get backfilled with invoice_no
    const jobsRes = await apiJson('/api/jobs', staffCookie);
    assert.equal(jobsRes.status, 200);
    assert.ok(jobsRes.body.length >= 2);
    assert.equal(jobsRes.body.every((j: any) => j.invoice_no === null), true);

    const job1 = jobsRes.body[0];
    const job2 = jobsRes.body[1];

    // 3. Assign FY invoice number sequentially on first Print Invoice click
    const assign1 = await apiJson(`/api/jobs/${job1.id}/assign-invoice`, staffCookie, { method: 'POST' });
    assert.equal(assign1.status, 200);
    assert.equal(assign1.body.assigned, true);
    assert.match(assign1.body.invoice_no, /^INV\/\d{2}-\d{2}\/0001$/);
    assert.ok(assign1.body.invoice_no.length <= 16);

    // Second call on same job returns existing invoice_no without incrementing
    const assign1Again = await apiJson(`/api/jobs/${job1.id}/assign-invoice`, staffCookie, { method: 'POST' });
    assert.equal(assign1Again.status, 200);
    assert.equal(assign1Again.body.assigned, false);
    assert.equal(assign1Again.body.invoice_no, assign1.body.invoice_no);

    // Second job gets 0002
    const assign2 = await apiJson(`/api/jobs/${job2.id}/assign-invoice`, staffCookie, { method: 'POST' });
    assert.equal(assign2.status, 200);
    assert.equal(assign2.body.assigned, true);
    assert.match(assign2.body.invoice_no, /^INV\/\d{2}-\d{2}\/0002$/);

    // 4. Assigned invoice_no is locked for Staff, editable by Admin (audit logged), duplicate blocked
    const staffEditInv = await apiJson(`/api/jobs/${job1.id}`, staffCookie, {
      method: 'PUT',
      body: JSON.stringify({ invoice_no: 'INV/26-27/9999' }),
    });
    assert.equal(staffEditInv.status, 403);

    const dupAdminInv = await apiJson(`/api/jobs/${job1.id}`, adminCookie, {
      method: 'PUT',
      body: JSON.stringify({ invoice_no: assign2.body.invoice_no }),
    });
    assert.equal(dupAdminInv.status, 409);

    const adminEditInv = await apiJson(`/api/jobs/${job1.id}`, adminCookie, {
      method: 'PUT',
      body: JSON.stringify({ invoice_no: 'INV/26-27/0099', place_of_supply: '24', hsn_sac: '491110' }),
    });
    assert.equal(adminEditInv.status, 200);

    const updatedJobsRes = await apiJson('/api/jobs', adminCookie);
    const updatedJob1 = updatedJobsRes.body.find((j: any) => j.id === job1.id);
    assert.equal(updatedJob1.invoice_no, 'INV/26-27/0099');
    assert.equal(updatedJob1.place_of_supply, '24');
    assert.equal(updatedJob1.hsn_sac, '491110');

    const job1Hist = await apiJson(`/api/history/job_orders/${job1.id}`, adminCookie);
    assert.ok(job1Hist.body.some((h: any) => h.field_name === 'place_of_supply' && h.new_value === '24'));
    assert.ok(job1Hist.body.some((h: any) => h.field_name === 'invoice_no' && h.new_value === 'INV/26-27/0099'));
  });

  test('Item 4: Safe idempotent pre-item4 migration creates pre-item4 backup & preserves existing data', () => {
    const legacyRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'murugan-crm-legacy-'));
    const legacyDataDir = path.join(legacyRoot, 'data');
    const legacyBackupsDir = path.join(legacyRoot, 'backups');
    const legacyDbPath = path.join(legacyDataDir, 'crm.db');
    fs.mkdirSync(legacyDataDir, { recursive: true });
    fs.mkdirSync(legacyBackupsDir, { recursive: true });

    const prevDbEnv = process.env.CRM_DB_PATH;
    const prevBackupsEnv = process.env.CRM_BACKUPS_DIR;

    try {
      // Seed a legacy pre-Item-4 database WITHOUT settings table or invoice_no/hsn_sac/place_of_supply columns
      const setupDb = new DatabaseSync(legacyDbPath);
      setupDb.exec(`
        CREATE TABLE customers (
          id INTEGER PRIMARY KEY AUTOINCREMENT,
          name TEXT NOT NULL,
          contact_person TEXT NOT NULL DEFAULT '',
          phone TEXT NOT NULL DEFAULT '',
          email TEXT NOT NULL DEFAULT '',
          address TEXT NOT NULL DEFAULT '',
          gstin TEXT NOT NULL DEFAULT '',
          credit_terms_days INTEGER NOT NULL DEFAULT 30,
          status TEXT NOT NULL DEFAULT 'Active',
          notes TEXT NOT NULL DEFAULT '',
          created_at TEXT NOT NULL,
          updated_at TEXT NOT NULL,
          deleted_at TEXT DEFAULT NULL,
          deleted_by TEXT DEFAULT NULL
        );
        CREATE TABLE job_orders (
          id INTEGER PRIMARY KEY AUTOINCREMENT,
          job_no TEXT NOT NULL UNIQUE,
          job_date TEXT NOT NULL,
          customer_id INTEGER NOT NULL REFERENCES customers(id),
          description TEXT NOT NULL,
          product_type TEXT NOT NULL DEFAULT 'Foil Stamping',
          size TEXT NOT NULL DEFAULT '',
          material TEXT NOT NULL DEFAULT '',
          quantity REAL NOT NULL DEFAULT 1,
          rate REAL NOT NULL DEFAULT 0,
          amount REAL NOT NULL DEFAULT 0,
          gst_percent REAL NOT NULL DEFAULT 18,
          gst_amount REAL NOT NULL DEFAULT 0,
          total REAL NOT NULL DEFAULT 0,
          delivery_date TEXT NOT NULL DEFAULT '',
          status TEXT NOT NULL DEFAULT 'Quote',
          notes TEXT NOT NULL DEFAULT '',
          created_at TEXT NOT NULL,
          updated_at TEXT NOT NULL,
          deleted_at TEXT DEFAULT NULL,
          deleted_by TEXT DEFAULT NULL
        );
      `);
      setupDb
        .prepare(
          `INSERT INTO customers (name, phone, gstin, created_at, updated_at) VALUES ('Legacy Print Co', '9820011223', '27ABCDE1234F1Z5', '2026-01-01', '2026-01-01')`
        )
        .run();
      setupDb
        .prepare(
          `INSERT INTO job_orders (job_no, job_date, customer_id, description, quantity, rate, amount, gst_percent, gst_amount, total, delivery_date, status, created_at, updated_at)
           VALUES ('JOB-0001', '2026-01-02', 1, 'Legacy Foil Box', 100, 10, 1000, 18, 180, 1180, '2026-01-10', 'Delivered', '2026-01-02', '2026-01-02')`
        )
        .run();
      setupDb.close();

      closeDb();
      process.env.CRM_DB_PATH = legacyDbPath;
      process.env.CRM_BACKUPS_DIR = legacyBackupsDir;

      // Run migration first time via getDb() -> initSchema()
      const migratedDb = getDb();
      // Run migration a SECOND time on the same DB to verify idempotency
      initSchema(migratedDb);

      // Verify pre-item4 backup was automatically created
      const preBackups = fs.readdirSync(legacyBackupsDir).filter((f) => f.startsWith('crm-pre-item4'));
      assert.equal(preBackups.length, 1);

      // Verify existing data untouched and invoice_no NOT backfilled
      const legacyJob = migratedDb
        .prepare('SELECT job_no, description, total, invoice_no, hsn_sac, place_of_supply FROM job_orders WHERE id = 1')
        .get() as any;
      assert.equal(legacyJob.job_no, 'JOB-0001');
      assert.equal(legacyJob.description, 'Legacy Foil Box');
      assert.equal(legacyJob.total, 1180);
      assert.equal(legacyJob.invoice_no, null);
      assert.equal(legacyJob.hsn_sac, '');
      assert.equal(legacyJob.place_of_supply, '');

      // Verify settings seeded with Balaji Enterprises & state_code 27
      const settingsRow = migratedDb.prepare('SELECT * FROM settings WHERE id = 1').get() as any;
      assert.equal(settingsRow.business_name, 'Balaji Enterprises');
      assert.equal(settingsRow.state_code, '27');

      // Verify pruneOldBackups never deletes crm-pre-item4 backups even when > 30 daily backups exist
      for (let i = 1; i <= 32; i++) {
        fs.writeFileSync(path.join(legacyBackupsDir, `crm-2026-01-${String(i).padStart(2, '0')}.db`), 'dummy');
      }
      pruneOldBackups(30);
      const preStillExists = fs.readdirSync(legacyBackupsDir).some((f) => f.startsWith('crm-pre-item4'));
      assert.equal(preStillExists, true);
    } finally {
      closeDb();
      process.env.CRM_DB_PATH = prevDbEnv;
      process.env.CRM_BACKUPS_DIR = prevBackupsEnv;
      fs.rmSync(legacyRoot, { recursive: true, force: true });
    }
  });
});
