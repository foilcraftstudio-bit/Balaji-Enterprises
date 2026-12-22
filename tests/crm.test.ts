import { DatabaseSync } from 'node:sqlite';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { after, before, describe, test } from 'node:test';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import ExcelJS from 'exceljs';
import type { AddressInfo } from 'node:net';
import { createApp } from '../server/app.ts';
import { listBackups, pruneOldBackups, runDailyBackup } from '../server/backup.ts';
import { closeDb, getDb, initSchema } from '../server/db.ts';
import { seedDatabase } from '../server/seed.ts';
import { PrintableJobDocuments } from '../src/components/PrintableJobDocuments.tsx';
import { JOB_STATUS_STYLES } from '../src/utils/statusStyles.ts';
import {
  buildFilteredJobsCsv,
  buildFilteredJobsWorkbook,
  buildFilteredPurchasesCsv,
  buildFilteredPurchasesWorkbook,
} from '../src/utils/listExport.ts';
import {
  computeJobsTotals,
  computePurchasesTotals,
  filterJobs,
  filterPurchases,
  getDatePresetRange,
} from '../src/utils/listFilters.ts';
import {
  buildCustomerAgeingWorkbook,
  buildGstSummaryWorkbook,
  buildMonthlyPnLWorkbook,
  buildVendorAgeingWorkbook,
} from '../src/utils/reportExport.ts';
import {
  computeCustomerReceivablesAgeing,
  computeGstSummary,
  computeMonthlyPnL,
  computeVendorPayablesAgeing,
} from '../src/utils/reports.ts';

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

  test('Item 5: Reports calculations (P&L, GST Summary, Receivables & Payables Ageing, Quote & soft-delete exclusion, Excel export)', async () => {
    // Reset transactional data in test DB to a clean small known dataset
    const db = getDb();
    db.exec(`
      DELETE FROM follow_ups;
      DELETE FROM vendor_payments;
      DELETE FROM purchases;
      DELETE FROM vendors;
      DELETE FROM customer_receipts;
      DELETE FROM job_orders;
      DELETE FROM customers;
    `);

    await apiJson('/api/settings', adminCookie, {
      method: 'PUT',
      body: JSON.stringify({ business_name: 'Balaji Enterprises', state_code: '27' }),
    });

    // Customers
    const cAlpha = await apiJson('/api/customers', adminCookie, {
      method: 'POST',
      body: JSON.stringify({ name: 'Alpha Print', gstin: '27AAACA1111A1Z5', status: 'Active' }),
    });
    const cBeta = await apiJson('/api/customers', adminCookie, {
      method: 'POST',
      body: JSON.stringify({ name: 'Beta Packaging', gstin: '24AAACB2222B1Z5', status: 'Active' }),
    });
    const cDeleted = await apiJson('/api/customers', adminCookie, {
      method: 'POST',
      body: JSON.stringify({ name: 'SoftDeleted Customer', gstin: '27AAACS3333C1Z5', status: 'Active' }),
    });

    // Jobs (asOfDate = 2026-12-17)
    // 1. Alpha Job 1: 10,000 + 1,800 GST = 11,800 (Nov 2026, delivery 2026-11-15 -> 32 days -> 31-60 bucket), paid 4,000 -> due 7,800
    const jAlpha1 = await apiJson('/api/jobs', adminCookie, {
      method: 'POST',
      body: JSON.stringify({
        customer_id: cAlpha.body.id,
        job_date: '2026-11-10',
        delivery_date: '2026-11-15',
        description: 'Alpha Nov Job',
        quantity: 100,
        rate: 100,
        gst_percent: 18,
        place_of_supply: '27',
        status: 'Delivered',
      }),
    });
    await apiJson('/api/receipts', adminCookie, {
      method: 'POST',
      body: JSON.stringify({ job_id: jAlpha1.body.id, amount: 4000, receipt_date: '2026-11-20', mode: 'UPI' }),
    });

    // 2. Alpha Job 2: 5,000 + 900 GST = 5,900 (Dec 2026, delivery 2026-12-05 -> 12 days -> 0-30 bucket), due 5,900
    await apiJson('/api/jobs', adminCookie, {
      method: 'POST',
      body: JSON.stringify({
        customer_id: cAlpha.body.id,
        job_date: '2026-12-05',
        delivery_date: '2026-12-05',
        description: 'Alpha Dec Job',
        quantity: 50,
        rate: 100,
        gst_percent: 18,
        place_of_supply: '27',
        status: 'In Production',
      }),
    });

    // 3. Alpha Job 4: 2,000 + 240 GST = 2,240 (Oct 2026, delivery 2026-10-05 -> 73 days -> 61-90 bucket), due 2,240
    await apiJson('/api/jobs', adminCookie, {
      method: 'POST',
      body: JSON.stringify({
        customer_id: cAlpha.body.id,
        job_date: '2026-10-01',
        delivery_date: '2026-10-05',
        description: 'Alpha Oct Job',
        quantity: 10,
        rate: 200,
        gst_percent: 12,
        place_of_supply: '27',
        status: 'Delivered',
      }),
    });

    // 4. Beta Job 1: 20,000 + 3,600 IGST = 23,600 (Sep 2026, delivery 2026-09-10 -> 98 days -> 90+ bucket), paid 3,600 -> due 20,000
    const jBeta1 = await apiJson('/api/jobs', adminCookie, {
      method: 'POST',
      body: JSON.stringify({
        customer_id: cBeta.body.id,
        job_date: '2026-09-01',
        delivery_date: '2026-09-10',
        description: 'Beta Sep Inter-state Job',
        quantity: 200,
        rate: 100,
        gst_percent: 18,
        place_of_supply: '24',
        status: 'Ready',
      }),
    });
    await apiJson('/api/receipts', adminCookie, {
      method: 'POST',
      body: JSON.stringify({ job_id: jBeta1.body.id, amount: 3600, receipt_date: '2026-09-15', mode: 'Bank' }),
    });

    // 5. Quote Job (MUST NOT BE COUNTED in P&L, GST, or Receivables Ageing!)
    await apiJson('/api/jobs', adminCookie, {
      method: 'POST',
      body: JSON.stringify({
        customer_id: cBeta.body.id,
        job_date: '2026-12-10',
        delivery_date: '2026-12-12',
        description: 'Large Quote Must Exclude',
        quantity: 1000,
        rate: 100,
        gst_percent: 18,
        place_of_supply: '24',
        status: 'Quote',
      }),
    });

    // 6. Soft-deleted job (MUST NOT BE COUNTED)
    const jDeleted = await apiJson('/api/jobs', adminCookie, {
      method: 'POST',
      body: JSON.stringify({
        customer_id: cAlpha.body.id,
        job_date: '2026-12-01',
        delivery_date: '2026-12-02',
        description: 'Soft Deleted Job',
        quantity: 10,
        rate: 1000,
        gst_percent: 18,
        status: 'Delivered',
      }),
    });
    await apiJson(`/api/jobs/${jDeleted.body.id}`, adminCookie, { method: 'DELETE' });

    // 7. Job under soft-deleted customer (MUST NOT BE COUNTED)
    await apiJson('/api/jobs', adminCookie, {
      method: 'POST',
      body: JSON.stringify({
        customer_id: cDeleted.body.id,
        job_date: '2026-12-02',
        delivery_date: '2026-12-03',
        description: 'Job of Soft Deleted Customer',
        quantity: 5,
        rate: 1000,
        gst_percent: 18,
        status: 'Delivered',
      }),
    });
    await apiJson(`/api/customers/${cDeleted.body.id}`, adminCookie, { method: 'DELETE' });

    // Vendors & Purchases
    const vPaper = await apiJson('/api/vendors', adminCookie, {
      method: 'POST',
      body: JSON.stringify({ name: 'Paper Supplier', category: 'Paper' }),
    });
    const vFoil = await apiJson('/api/vendors', adminCookie, {
      method: 'POST',
      body: JSON.stringify({ name: 'Foil Supplier', category: 'Foil' }),
    });

    // Purchase 1: Dec 2026, 8,000 + 960 GST = 8,960, Unpaid (16 days -> 0-30 bucket), part payment 1,960 -> due 7,000
    const pPaperUnpaid = await apiJson('/api/purchases', adminCookie, {
      method: 'POST',
      body: JSON.stringify({
        vendor_id: vPaper.body.id,
        purchase_date: '2026-12-01',
        item: 'Ivory Board',
        quantity: 8,
        rate: 1000,
        gst_percent: 12,
        bill_no: 'PAP-01',
        payment_status: 'Unpaid',
      }),
    });
    await apiJson('/api/vendor-payments', adminCookie, {
      method: 'POST',
      body: JSON.stringify({
        vendor_id: vPaper.body.id,
        purchase_id: pPaperUnpaid.body.id,
        amount: 1960,
        payment_date: '2026-12-05',
        mode: 'Bank',
      }),
    });

    // Purchase 2: Oct 2026, 4,000 + 720 GST = 4,720, Paid (excluded from payables ageing, included in P&L)
    await apiJson('/api/purchases', adminCookie, {
      method: 'POST',
      body: JSON.stringify({
        vendor_id: vPaper.body.id,
        purchase_date: '2026-10-10',
        item: 'Art Card',
        quantity: 4,
        rate: 1000,
        gst_percent: 18,
        bill_no: 'PAP-02',
        payment_status: 'Paid',
      }),
    });

    // Purchase 3: Sep 2026, 10,000 + 1,800 GST = 11,800, Unpaid (107 days -> 90+ bucket)
    await apiJson('/api/purchases', adminCookie, {
      method: 'POST',
      body: JSON.stringify({
        vendor_id: vFoil.body.id,
        purchase_date: '2026-09-01',
        item: 'Gold Foil Rolls',
        quantity: 10,
        rate: 1000,
        gst_percent: 18,
        bill_no: 'FOIL-01',
        payment_status: 'Unpaid',
      }),
    });

    // Purchase 4: Soft-deleted purchase (MUST NOT BE COUNTED)
    const pDeleted = await apiJson('/api/purchases', adminCookie, {
      method: 'POST',
      body: JSON.stringify({
        vendor_id: vFoil.body.id,
        purchase_date: '2026-12-03',
        item: 'Deleted Foil',
        quantity: 3,
        rate: 1000,
        gst_percent: 18,
        bill_no: 'FOIL-DEL',
        payment_status: 'Unpaid',
      }),
    });
    await apiJson(`/api/purchases/${pDeleted.body.id}`, adminCookie, { method: 'DELETE' });

    // Fetch via existing read-only endpoints (same endpoints ReportsPage uses)
    const [jobsRes, custsRes, purchasesRes, vendorsRes, settingsRes] = await Promise.all([
      apiJson('/api/jobs', adminCookie),
      apiJson('/api/customers', adminCookie),
      apiJson('/api/purchases', adminCookie),
      apiJson('/api/vendors', adminCookie),
      apiJson('/api/settings', adminCookie),
    ]);

    // 1. Monthly P&L (FY 2026-27)
    const pnlFy = computeMonthlyPnL({
      jobs: jobsRes.body,
      purchases: purchasesRes.body,
      customers: custsRes.body,
      vendors: vendorsRes.body,
      mode: 'fy',
      periodKey: '2026-27',
    });
    assert.equal(pnlFy.hasData, true);
    assert.equal(pnlFy.totalJobs, 4); // excludes Quote, soft-deleted job, soft-deleted customer's job
    assert.equal(pnlFy.totalPurchases, 3); // excludes soft-deleted purchase
    assert.equal(pnlFy.totalSalesBeforeGst, 37000);
    assert.equal(pnlFy.totalPurchasesBeforeGst, 22000);
    assert.equal(pnlFy.totalGrossProfit, 15000);

    const decRow = pnlFy.rows.find((r) => r.month === '2026-12');
    assert.ok(decRow);
    assert.equal(decRow.salesBeforeGst, 5000); // Quote 100,000 must NOT be counted
    assert.equal(decRow.purchasesBeforeGst, 8000);
    assert.equal(decRow.grossProfit, -3000);

    // Monthly P&L empty period check
    const pnlEmpty = computeMonthlyPnL({
      jobs: jobsRes.body,
      purchases: purchasesRes.body,
      customers: custsRes.body,
      vendors: vendorsRes.body,
      mode: 'month',
      periodKey: '2025-05',
    });
    assert.equal(pnlEmpty.hasData, false);
    assert.equal(pnlEmpty.totalSalesBeforeGst, 0);

    // 2. GST Summary (Dec 2026 intra-state, Sep 2026 inter-state)
    const gstDec = computeGstSummary({
      jobs: jobsRes.body,
      purchases: purchasesRes.body,
      customers: custsRes.body,
      vendors: vendorsRes.body,
      settings: settingsRes.body,
      month: '2026-12',
    });
    assert.equal(gstDec.hasData, true);
    assert.equal(gstDec.cgstCollected, 450);
    assert.equal(gstDec.sgstCollected, 450);
    assert.equal(gstDec.igstCollected, 0);
    assert.equal(gstDec.totalGstCollected, 900); // Quote's 18,000 GST must NOT be counted
    assert.equal(gstDec.gstPaidOnPurchases, 960);
    assert.equal(gstDec.netGstDifference, -60);

    const gstSep = computeGstSummary({
      jobs: jobsRes.body,
      purchases: purchasesRes.body,
      customers: custsRes.body,
      vendors: vendorsRes.body,
      settings: settingsRes.body,
      month: '2026-09',
    });
    assert.equal(gstSep.cgstCollected, 0);
    assert.equal(gstSep.sgstCollected, 0);
    assert.equal(gstSep.igstCollected, 3600);
    assert.equal(gstSep.gstPaidOnPurchases, 1800);
    assert.equal(gstSep.netGstDifference, 1800);

    // 3. Customer Receivables Ageing (asOfDate = 2026-12-17)
    const recAgeing = computeCustomerReceivablesAgeing({
      jobs: jobsRes.body,
      customers: custsRes.body,
      asOfDate: '2026-12-17',
    });
    assert.equal(recAgeing.rows.length, 2);
    const alphaRow = recAgeing.rows.find((r) => r.customerId === cAlpha.body.id)!;
    assert.equal(alphaRow.bucket0to30, 5900);
    assert.equal(alphaRow.bucket31to60, 7800);
    assert.equal(alphaRow.bucket61to90, 2240);
    assert.equal(alphaRow.bucket90Plus, 0);
    assert.equal(alphaRow.totalDue, 15940);

    const betaRow = recAgeing.rows.find((r) => r.customerId === cBeta.body.id)!;
    assert.equal(betaRow.bucket90Plus, 20000);
    assert.equal(betaRow.totalDue, 20000); // Quote 118,000 must NOT be counted

    assert.equal(recAgeing.totals.bucket0to30, 5900);
    assert.equal(recAgeing.totals.bucket31to60, 7800);
    assert.equal(recAgeing.totals.bucket61to90, 2240);
    assert.equal(recAgeing.totals.bucket90Plus, 20000);
    assert.equal(recAgeing.totals.totalDue, 35940);

    // Fallback check: when delivery_date is blank, count days from job_date
    const fallbackAgeing = computeCustomerReceivablesAgeing({
      customers: [custsRes.body.find((c: any) => c.id === cAlpha.body.id)],
      jobs: [
        {
          ...jobsRes.body[0],
          customer_id: cAlpha.body.id,
          job_date: '2026-11-01', // 46 days before 2026-12-17 -> 31-60 bucket
          delivery_date: '',
          total: 1000,
          amount_paid: 0,
          balance_due: 1000,
          status: 'Delivered',
        },
      ],
      asOfDate: '2026-12-17',
    });
    assert.equal(fallbackAgeing.totals.bucket31to60, 1000);

    // 4. Vendor Payables Ageing (asOfDate = 2026-12-17)
    const payAgeing = computeVendorPayablesAgeing({
      purchases: purchasesRes.body,
      vendors: vendorsRes.body,
      asOfDate: '2026-12-17',
    });
    assert.equal(payAgeing.rows.length, 2);
    const paperRow = payAgeing.rows.find((r) => r.vendorId === vPaper.body.id)!;
    assert.equal(paperRow.bucket0to30, 7000);
    assert.equal(paperRow.totalDue, 7000);
    const foilRow = payAgeing.rows.find((r) => r.vendorId === vFoil.body.id)!;
    assert.equal(foilRow.bucket90Plus, 11800);
    assert.equal(foilRow.totalDue, 11800);
    assert.equal(payAgeing.totals.totalDue, 18800);

    // 5. Excel Export workbooks verification (load back via ExcelJS)
    const pnlXlsx = await buildMonthlyPnLWorkbook(pnlFy, 'Balaji Enterprises');
    const gstXlsx = await buildGstSummaryWorkbook(gstDec, 'Balaji Enterprises');
    const recXlsx = await buildCustomerAgeingWorkbook(recAgeing, 'Balaji Enterprises');
    const payXlsx = await buildVendorAgeingWorkbook(payAgeing, 'Balaji Enterprises');

    for (const [bytes, sheetName] of [
      [pnlXlsx, 'Monthly P&L'],
      [gstXlsx, 'GST Summary'],
      [recXlsx, 'Receivables Ageing'],
      [payXlsx, 'Payables Ageing'],
    ] as const) {
      const wb = new ExcelJS.Workbook();
      await wb.xlsx.load(Buffer.from(bytes) as any);
      const ws = wb.getWorksheet(sheetName);
      assert.ok(ws, `Expected worksheet ${sheetName}`);
      assert.match(String(ws.getCell('A1').value), /Balaji Enterprises/);
    }

    const gstWb = new ExcelJS.Workbook();
    await gstWb.xlsx.load(Buffer.from(gstXlsx) as any);
    const gstWs = gstWb.getWorksheet('GST Summary')!;
    assert.match(String(gstWs.getCell('A2').value), /Summary for reference, not a GST return/);
  });

  test('Item 5b: Job Orders & Purchases date/status/Hide Quote filters, totals, soft-delete exclusion & filtered exports', async () => {
    // Date presets sanity checks (including Jan boundary)
    assert.deepEqual(getDatePresetRange('this_month', '2026-12-17'), {
      fromDate: '2026-12-01',
      toDate: '2026-12-31',
    });
    assert.deepEqual(getDatePresetRange('last_month', '2026-12-17'), {
      fromDate: '2026-11-01',
      toDate: '2026-11-30',
    });
    assert.deepEqual(getDatePresetRange('last_month', '2026-01-10'), {
      fromDate: '2025-12-01',
      toDate: '2025-12-31',
    });
    assert.deepEqual(getDatePresetRange('this_fy', '2026-12-17'), {
      fromDate: '2026-04-01',
      toDate: '2027-03-31',
    });
    assert.deepEqual(getDatePresetRange('this_fy', '2026-02-10'), {
      fromDate: '2025-04-01',
      toDate: '2026-03-31',
    });
    assert.deepEqual(getDatePresetRange('all_time', '2026-12-17'), {
      fromDate: '',
      toDate: '',
    });

    // Reset transactional data to a clean small known dataset
    const db = getDb();
    db.exec(`
      DELETE FROM follow_ups;
      DELETE FROM vendor_payments;
      DELETE FROM purchases;
      DELETE FROM vendors;
      DELETE FROM customer_receipts;
      DELETE FROM job_orders;
      DELETE FROM customers;
    `);

    const cust = await apiJson('/api/customers', adminCookie, {
      method: 'POST',
      body: JSON.stringify({ name: 'Filter Test Customer', gstin: '27AAACF1111A1Z5', status: 'Active' }),
    });

    // Job 1: Dec job date, Dec delivery date, Delivered -> 5,000 + 900 = 5,900
    await apiJson('/api/jobs', adminCookie, {
      method: 'POST',
      body: JSON.stringify({
        customer_id: cust.body.id,
        job_date: '2026-12-05',
        delivery_date: '2026-12-10',
        description: 'Dec Delivered Job',
        quantity: 50,
        rate: 100,
        gst_percent: 18,
        status: 'Delivered',
      }),
    });

    // Job 2: Nov job date, Dec delivery date, In Production -> 10,000 + 1,800 = 11,800, paid 4,000 -> due 7,800
    const jNov = await apiJson('/api/jobs', adminCookie, {
      method: 'POST',
      body: JSON.stringify({
        customer_id: cust.body.id,
        job_date: '2026-11-15',
        delivery_date: '2026-12-15',
        description: 'Nov Job Dec Delivery',
        quantity: 100,
        rate: 100,
        gst_percent: 18,
        status: 'In Production',
      }),
    });
    await apiJson('/api/receipts', adminCookie, {
      method: 'POST',
      body: JSON.stringify({ job_id: jNov.body.id, amount: 4000, receipt_date: '2026-11-20', mode: 'UPI' }),
    });

    // Job 3: Quote job -> 100,000 + 18,000 = 118,000 (MUST NOT be counted when Hide Quote is on)
    await apiJson('/api/jobs', adminCookie, {
      method: 'POST',
      body: JSON.stringify({
        customer_id: cust.body.id,
        job_date: '2026-12-10',
        delivery_date: '2026-12-12',
        description: 'Big Quote Job',
        quantity: 1000,
        rate: 100,
        gst_percent: 18,
        status: 'Quote',
      }),
    });

    // Job 4: Soft-deleted job -> 10,000 + 1,800 = 11,800 (MUST NEVER be counted)
    const jDel = await apiJson('/api/jobs', adminCookie, {
      method: 'POST',
      body: JSON.stringify({
        customer_id: cust.body.id,
        job_date: '2026-12-01',
        delivery_date: '2026-12-02',
        description: 'Deleted Job Must Exclude',
        quantity: 100,
        rate: 100,
        gst_percent: 18,
        status: 'Delivered',
      }),
    });
    await apiJson(`/api/jobs/${jDel.body.id}`, adminCookie, { method: 'DELETE' });

    const vend = await apiJson('/api/vendors', adminCookie, {
      method: 'POST',
      body: JSON.stringify({ name: 'Filter Test Vendor', category: 'Paper' }),
    });

    // Purchase 1: Dec, Unpaid -> 8,000 + 960 = 8,960, part-paid 1,960 -> unpaid 7,000
    const pDec = await apiJson('/api/purchases', adminCookie, {
      method: 'POST',
      body: JSON.stringify({
        vendor_id: vend.body.id,
        purchase_date: '2026-12-01',
        item: 'Dec Paper',
        quantity: 8,
        rate: 1000,
        gst_percent: 12,
        bill_no: 'BILL-DEC',
        payment_status: 'Unpaid',
      }),
    });
    await apiJson('/api/vendor-payments', adminCookie, {
      method: 'POST',
      body: JSON.stringify({
        vendor_id: vend.body.id,
        purchase_id: pDec.body.id,
        amount: 1960,
        payment_date: '2026-12-05',
        mode: 'Bank',
      }),
    });

    // Purchase 2: Nov, Paid -> 4,000 + 720 = 4,720, unpaid 0
    await apiJson('/api/purchases', adminCookie, {
      method: 'POST',
      body: JSON.stringify({
        vendor_id: vend.body.id,
        purchase_date: '2026-11-10',
        item: 'Nov Card',
        quantity: 4,
        rate: 1000,
        gst_percent: 18,
        bill_no: 'BILL-NOV',
        payment_status: 'Paid',
      }),
    });

    // Purchase 3: Soft-deleted -> MUST NEVER be counted
    const pDel = await apiJson('/api/purchases', adminCookie, {
      method: 'POST',
      body: JSON.stringify({
        vendor_id: vend.body.id,
        purchase_date: '2026-12-03',
        item: 'Deleted Bill',
        quantity: 3,
        rate: 1000,
        gst_percent: 18,
        bill_no: 'BILL-DEL',
        payment_status: 'Unpaid',
      }),
    });
    await apiJson(`/api/purchases/${pDel.body.id}`, adminCookie, { method: 'DELETE' });

    const [jobsRes, custsRes, purchasesRes, vendorsRes] = await Promise.all([
      apiJson('/api/jobs', adminCookie),
      apiJson('/api/customers', adminCookie),
      apiJson('/api/purchases', adminCookie),
      apiJson('/api/vendors', adminCookie),
    ]);

    // A. Jobs: All time, Hide Quote OFF -> 3 jobs (deleted excluded, Quote included)
    const allJobsNoHide = filterJobs(
      jobsRes.body,
      { search: '', dateField: 'job_date', fromDate: '', toDate: '', status: 'all', hideQuotes: false },
      custsRes.body
    );
    const totNoHide = computeJobsTotals(allJobsNoHide);
    assert.equal(totNoHide.count, 3);
    assert.equal(totNoHide.amountBeforeGst, 115000);
    assert.equal(totNoHide.gstAmount, 20700);
    assert.equal(totNoHide.grandTotal, 135700);
    assert.equal(totNoHide.balanceDue, 131700);

    // B. Jobs: All time, Hide Quote ON -> 2 jobs (Quote + deleted excluded)
    const allJobsHideQuote = filterJobs(
      jobsRes.body,
      { search: '', dateField: 'job_date', fromDate: '', toDate: '', status: 'all', hideQuotes: true },
      custsRes.body
    );
    const totHideQuote = computeJobsTotals(allJobsHideQuote);
    assert.equal(totHideQuote.count, 2);
    assert.equal(totHideQuote.amountBeforeGst, 15000);
    assert.equal(totHideQuote.gstAmount, 2700);
    assert.equal(totHideQuote.grandTotal, 17700);
    assert.equal(totHideQuote.balanceDue, 13700);

    // C. Jobs: This month (Dec 2026) by Job Date, Hide Quote ON -> only Job 1
    const decRange = getDatePresetRange('this_month', '2026-12-17');
    const decByJobDate = filterJobs(
      jobsRes.body,
      { search: '', dateField: 'job_date', ...decRange, status: 'all', hideQuotes: true },
      custsRes.body
    );
    const totDecJobDate = computeJobsTotals(decByJobDate);
    assert.equal(totDecJobDate.count, 1);
    assert.equal(totDecJobDate.amountBeforeGst, 5000);
    assert.equal(totDecJobDate.gstAmount, 900);
    assert.equal(totDecJobDate.grandTotal, 5900);
    assert.equal(totDecJobDate.balanceDue, 5900);

    // D. Jobs: This month (Dec 2026) by Delivery Date, Hide Quote ON -> Job 1 + Job 2
    const decByDeliveryDate = filterJobs(
      jobsRes.body,
      { search: '', dateField: 'delivery_date', ...decRange, status: 'all', hideQuotes: true },
      custsRes.body
    );
    const totDecDelivery = computeJobsTotals(decByDeliveryDate);
    assert.equal(totDecDelivery.count, 2);
    assert.equal(totDecDelivery.amountBeforeGst, 15000);
    assert.equal(totDecDelivery.grandTotal, 17700);
    assert.equal(totDecDelivery.balanceDue, 13700);

    // E. Filtered Jobs CSV & Excel export contain ONLY the filtered rows
    const jobsCsv = buildFilteredJobsCsv(allJobsHideQuote);
    assert.ok(jobsCsv.includes('Dec Delivered Job'));
    assert.ok(jobsCsv.includes('Nov Job Dec Delivery'));
    assert.ok(!jobsCsv.includes('Big Quote Job'));
    assert.ok(!jobsCsv.includes('Deleted Job Must Exclude'));
    assert.ok(jobsCsv.includes('05-12-2026')); // DD-MM-YYYY

    const jobsXlsxBytes = await buildFilteredJobsWorkbook(allJobsHideQuote);
    const jobsWb = new ExcelJS.Workbook();
    await jobsWb.xlsx.load(Buffer.from(jobsXlsxBytes) as any);
    const jobsWs = jobsWb.getWorksheet('Filtered Job Orders')!;
    // 1 header + 2 filtered rows + 1 total row = 4 rows
    assert.equal(jobsWs.rowCount, 4);
    assert.equal(jobsWs.getCell('A4').value, 'Total (2 jobs)');
    assert.equal(jobsWs.getCell('L4').value, 15000);

    // F. Purchases: All time, All status (deleted excluded)
    const allPurchases = filterPurchases(
      purchasesRes.body,
      { fromDate: '', toDate: '', paymentStatus: 'all' },
      vendorsRes.body
    );
    const totAllPur = computePurchasesTotals(allPurchases);
    assert.equal(totAllPur.count, 2);
    assert.equal(totAllPur.amountBeforeGst, 12000);
    assert.equal(totAllPur.gstAmount, 1680);
    assert.equal(totAllPur.grandTotal, 13680);
    assert.equal(totAllPur.unpaidBalance, 7000);

    // G. Purchases: This month (Dec 2026), Unpaid -> Purchase 1 only
    const decUnpaidPur = filterPurchases(
      purchasesRes.body,
      { ...decRange, paymentStatus: 'Unpaid' },
      vendorsRes.body
    );
    const totDecUnpaid = computePurchasesTotals(decUnpaidPur);
    assert.equal(totDecUnpaid.count, 1);
    assert.equal(totDecUnpaid.amountBeforeGst, 8000);
    assert.equal(totDecUnpaid.gstAmount, 960);
    assert.equal(totDecUnpaid.grandTotal, 8960);
    assert.equal(totDecUnpaid.unpaidBalance, 7000);

    // H. Filtered Purchases CSV & Excel export
    const purCsv = buildFilteredPurchasesCsv(decUnpaidPur);
    assert.ok(purCsv.includes('BILL-DEC'));
    assert.ok(!purCsv.includes('BILL-NOV'));
    assert.ok(!purCsv.includes('BILL-DEL'));
    assert.ok(purCsv.includes('01-12-2026'));

    const purXlsxBytes = await buildFilteredPurchasesWorkbook(decUnpaidPur);
    const purWb = new ExcelJS.Workbook();
    await purWb.xlsx.load(Buffer.from(purXlsxBytes) as any);
    const purWs = purWb.getWorksheet('Filtered Purchases')!;
    assert.equal(purWs.rowCount, 3); // header + 1 row + total
    assert.equal(purWs.getCell('A3').value, 'Total (1 bills)');
    assert.equal(purWs.getCell('M3').value, 7000);
  });

  test('Item 6: Printed GST Invoice & Job Ticket markup stays white/black and unchanged in dark mode + consistent status styles', () => {
    const sampleJob = {
      id: 1,
      job_no: 'JOB-2026-0001',
      invoice_no: 'INV/26-27/0001',
      hsn_sac: '4911',
      place_of_supply: '27',
      job_date: '2026-12-10',
      customer_id: 1,
      customer_name: 'Bombay Mithai House',
      customer_phone: '9820112233',
      customer_gstin: '27AAACB1234F1Z5',
      description: 'Gold Foil Sweet Box Sleeves',
      product_type: 'Foil Stamping' as const,
      size: '9x4 in',
      material: '350 GSM Art Card',
      quantity: 1000,
      rate: 12,
      amount: 12000,
      gst_percent: 18,
      gst_amount: 2160,
      total: 14160,
      delivery_date: '2026-12-15',
      status: 'Delivered' as const,
      notes: 'Pack in 100s',
    };

    const sampleCustomer = {
      id: 1,
      name: 'Bombay Mithai House',
      contact_person: 'Ramesh Gupta',
      phone: '9820112233',
      email: 'orders@bombaymithai.in',
      address: 'Kalbadevi, Mumbai 400002',
      gstin: '27AAACB1234F1Z5',
      credit_terms_days: 30,
      status: 'Active' as const,
      notes: '',
      created_at: '2026-12-01',
      updated_at: '2026-12-01',
    };

    const sampleSettings = {
      id: 1,
      business_name: 'Balaji Enterprises',
      trade_name: 'Balaji Print & Foil',
      gstin: '27AABCU9603R1ZM',
      state_code: '27',
      address: 'Lower Parel, Mumbai 400013',
      phone: '9820011223',
      email: 'accounts@balajiprint.in',
      default_hsn_sac: '4911',
      bank_details: 'HDFC Bank / A/C 123456',
      invoice_terms: 'Subject to Mumbai jurisdiction.',
      updated_at: '2026-12-16',
    };

    const prevDocument = (globalThis as any).document;
    try {
      // Simulate Light Mode
      (globalThis as any).document = {
        documentElement: { classList: { contains: () => false } },
      };
      const lightInvoiceHtml = renderToStaticMarkup(
        React.createElement(PrintableJobDocuments, {
          mode: 'invoice',
          job: sampleJob,
          customer: sampleCustomer,
          settings: sampleSettings,
          invoiceDateIso: '2026-12-18',
        })
      );
      const lightTicketHtml = renderToStaticMarkup(
        React.createElement(PrintableJobDocuments, {
          mode: 'ticket',
          job: sampleJob,
          customer: sampleCustomer,
          settings: sampleSettings,
          invoiceDateIso: '2026-12-18',
        })
      );

      // Simulate Dark Mode ON (<html class="dark">)
      (globalThis as any).document = {
        documentElement: { classList: { contains: (cls: string) => cls === 'dark' } },
      };
      const darkInvoiceHtml = renderToStaticMarkup(
        React.createElement(PrintableJobDocuments, {
          mode: 'invoice',
          job: sampleJob,
          customer: sampleCustomer,
          settings: sampleSettings,
          invoiceDateIso: '2026-12-18',
        })
      );
      const darkTicketHtml = renderToStaticMarkup(
        React.createElement(PrintableJobDocuments, {
          mode: 'ticket',
          job: sampleJob,
          customer: sampleCustomer,
          settings: sampleSettings,
          invoiceDateIso: '2026-12-18',
        })
      );

      // Printed invoice & ticket markup must be byte-for-byte identical whether dark mode is on or off
      assert.equal(darkInvoiceHtml, lightInvoiceHtml);
      assert.equal(darkTicketHtml, lightTicketHtml);

      // Printed markup must stay white background + dark text with zero dark: overrides
      assert.ok(darkInvoiceHtml.includes('bg-white'));
      assert.ok(darkInvoiceHtml.includes('text-slate-900'));
      assert.ok(darkInvoiceHtml.includes('Tax Invoice'));
      assert.ok(darkInvoiceHtml.includes('BALAJI ENTERPRISES') || darkInvoiceHtml.includes('Balaji Enterprises'));
      assert.ok(darkInvoiceHtml.includes('INV/26-27/0001'));
      assert.equal(darkInvoiceHtml.includes('dark:'), false);
      assert.equal(darkTicketHtml.includes('dark:'), false);

      // Verify @media print CSS forces white background & black text even when html.dark is active
      const indexCss = fs.readFileSync(path.resolve(process.cwd(), 'src/index.css'), 'utf8');
      assert.match(indexCss, /@custom-variant dark/);
      assert.match(indexCss, /@media print/);
      assert.match(indexCss, /html\.dark[\s\S]*background:\s*#ffffff\s*!important/);
      assert.match(indexCss, /color:\s*#000000\s*!important/);

      // Verify consistent status colour tokens
      assert.match(JOB_STATUS_STYLES.Quote.badge, /slate/);
      assert.match(JOB_STATUS_STYLES['In Production'].badge, /blue/);
      assert.match(JOB_STATUS_STYLES.Ready.badge, /amber/);
      assert.match(JOB_STATUS_STYLES.Delivered.badge, /emerald/);
      assert.match(JOB_STATUS_STYLES.Paid.badge, /green-700/);
    } finally {
      (globalThis as any).document = prevDocument;
    }
  });

  test('Item 7: Admin-only logo upload/delete, header-byte & 300KB checks, zero image data in audit_log/SSE, and invoice/ticket markup with & without logo', async () => {
    // 1x1 valid PNG bytes (magic header + valid IHDR/IDAT/IEND or valid PNG signature + payload)
    const pngBytes = Buffer.concat([
      Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
      Buffer.from('ITEM7_PNG_MARKER_PAYLOAD_123456'),
    ]);
    const pngB64 = pngBytes.toString('base64');
    const pngDataUrl = `data:image/png;base64,${pngB64}`;

    const jpgBytes = Buffer.concat([
      Buffer.from([0xff, 0xd8, 0xff, 0xe0]),
      Buffer.from('ITEM7_JPG_MARKER_PAYLOAD_987654'),
    ]);
    const jpgB64 = jpgBytes.toString('base64');
    const jpgDataUrl = `data:image/jpeg;base64,${jpgB64}`;

    // 1. Staff cannot upload or remove logo
    const staffUpload = await apiJson('/api/settings/logo', staffCookie, {
      method: 'PUT',
      body: JSON.stringify({ logo_data_url: pngDataUrl }),
    });
    assert.equal(staffUpload.status, 403);

    const staffDelete = await apiJson('/api/settings/logo', staffCookie, {
      method: 'DELETE',
    });
    assert.equal(staffDelete.status, 403);

    // 2. Reject fake PNG header bytes and > 300 KB files
    const fakePng = `data:image/png;base64,${Buffer.from('NOT_A_REAL_PNG_FILE').toString('base64')}`;
    const badHeaderRes = await apiJson('/api/settings/logo', adminCookie, {
      method: 'PUT',
      body: JSON.stringify({ logo_data_url: fakePng }),
    });
    assert.equal(badHeaderRes.status, 400);

    const oversizedBytes = Buffer.concat([
      Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
      Buffer.alloc(300 * 1024 + 1, 0x41),
    ]);
    const oversizedRes = await apiJson('/api/settings/logo', adminCookie, {
      method: 'PUT',
      body: JSON.stringify({ logo_data_url: `data:image/png;base64,${oversizedBytes.toString('base64')}` }),
    });
    assert.equal(oversizedRes.status, 400);

    // 3. Open Live SSE stream to verify logo audit events broadcast with username & no image data
    const abort = new AbortController();
    const sseRes = await fetch(`${baseUrl}/api/activity/stream`, {
      headers: { Cookie: adminCookie },
      signal: abort.signal,
    });
    assert.equal(sseRes.status, 200);
    const reader = sseRes.body!.getReader();
    const decoder = new TextDecoder();
    let sseBuffer = '';

    const readSseUntil = async (needle: string) => {
      const deadline = Date.now() + 4000;
      while (Date.now() < deadline) {
        const { value, done } = await reader.read();
        if (done) break;
        sseBuffer += decoder.decode(value, { stream: true });
        if (sseBuffer.includes(needle)) return true;
      }
      return false;
    };

    // 4. Upload PNG logo -> verify GET /api/settings returns it + SSE receives 'logo updated'
    const up1 = await apiJson('/api/settings/logo', adminCookie, {
      method: 'PUT',
      body: JSON.stringify({ logo_data_url: pngDataUrl }),
    });
    assert.equal(up1.status, 200);
    assert.equal(up1.body.logo_data_url, pngDataUrl);

    const gotSseLogo = await readSseUntil('logo updated');
    abort.abort();
    assert.equal(gotSseLogo, true);
    assert.equal(sseBuffer.includes(pngB64), false);
    assert.equal(sseBuffer.includes('data:image'), false);

    // 5. Replace with JPG logo
    const up2 = await apiJson('/api/settings/logo', adminCookie, {
      method: 'PUT',
      body: JSON.stringify({ logo_data_url: jpgDataUrl }),
    });
    assert.equal(up2.status, 200);
    assert.equal(up2.body.logo_data_url, jpgDataUrl);

    // 6. Save other settings while logo exists -> logo remains intact & trigger does NOT log image data
    const saveOther = await apiJson('/api/settings', adminCookie, {
      method: 'PUT',
      body: JSON.stringify({
        business_name: 'Balaji Enterprises',
        phone: '+91 98200 55555',
        state_code: '27',
      }),
    });
    assert.equal(saveOther.status, 200);
    assert.equal(saveOther.body.logo_data_url, jpgDataUrl);

    const getRes = await apiJson('/api/settings', staffCookie);
    assert.equal(getRes.status, 200);
    assert.equal(getRes.body.logo_data_url, jpgDataUrl);

    // 7. Remove logo
    const delRes = await apiJson('/api/settings/logo', adminCookie, { method: 'DELETE' });
    assert.equal(delRes.status, 200);
    assert.equal(delRes.body.logo_data_url, '');

    // 8. Verify audit_log has 'logo updated' and 'logo removed' by 'admin' and NEVER contains any image data
    const db = getDb();
    const allAuditRows = db.prepare('SELECT * FROM audit_log ORDER BY id ASC').all() as Array<any>;
    for (const row of allAuditRows) {
      const joined = `${row.old_value ?? ''}|${row.new_value ?? ''}|${row.summary ?? ''}`;
      assert.equal(joined.includes('data:image'), false, 'audit_log must never contain data URL');
      assert.equal(joined.includes(pngB64), false, 'audit_log must never contain PNG base64');
      assert.equal(joined.includes(jpgB64), false, 'audit_log must never contain JPG base64');
    }

    const logoHistory = await apiJson('/api/history/settings/1', adminCookie);
    const logoEntries = logoHistory.body.filter((h: any) => h.field_name === 'logo');
    assert.equal(logoEntries.length, 3); // upload PNG, replace JPG, remove
    assert.ok(logoEntries.every((e: any) => e.username === 'admin'));
    assert.equal(logoEntries[0].new_value, 'logo removed');
    assert.equal(logoEntries[1].new_value, 'logo updated');
    assert.equal(logoEntries[2].new_value, 'logo updated');

    // 9. Invoice & Job Ticket markup WITH and WITHOUT logo (and unchanged in dark mode)
    const sampleJob = {
      id: 1,
      job_no: 'JOB-2026-0001',
      invoice_no: 'INV/26-27/0001',
      hsn_sac: '4911',
      place_of_supply: '27',
      job_date: '2026-12-10',
      customer_id: 1,
      customer_name: 'Bombay Mithai House',
      customer_phone: '9820112233',
      customer_gstin: '27AAACB1234F1Z5',
      description: 'Gold Foil Sweet Box Sleeves',
      product_type: 'Foil Stamping' as const,
      size: '9x4 in',
      material: '350 GSM Art Card',
      quantity: 1000,
      rate: 12,
      amount: 12000,
      gst_percent: 18,
      gst_amount: 2160,
      total: 14160,
      delivery_date: '2026-12-15',
      status: 'Delivered' as const,
      notes: '',
    };

    const settingsNoLogo = {
      id: 1,
      business_name: 'Balaji Enterprises',
      trade_name: '',
      gstin: '27AABCU9603R1ZM',
      state_code: '27',
      address: 'Mumbai',
      phone: '9820011223',
      email: 'info@balaji.in',
      default_hsn_sac: '4911',
      bank_details: 'HDFC',
      invoice_terms: 'Terms',
      logo_data_url: '',
      updated_at: '2026-12-21',
    };

    const settingsWithLogo = { ...settingsNoLogo, logo_data_url: pngDataUrl };

    const invWithoutLogo = renderToStaticMarkup(
      React.createElement(PrintableJobDocuments, {
        mode: 'invoice',
        job: sampleJob,
        customer: null,
        settings: settingsNoLogo,
        invoiceDateIso: '2026-12-21',
      })
    );
    const invWithLogo = renderToStaticMarkup(
      React.createElement(PrintableJobDocuments, {
        mode: 'invoice',
        job: sampleJob,
        customer: null,
        settings: settingsWithLogo,
        invoiceDateIso: '2026-12-21',
      })
    );
    const ticketWithoutLogo = renderToStaticMarkup(
      React.createElement(PrintableJobDocuments, {
        mode: 'ticket',
        job: sampleJob,
        customer: null,
        settings: settingsNoLogo,
        invoiceDateIso: '2026-12-21',
      })
    );
    const ticketWithLogo = renderToStaticMarkup(
      React.createElement(PrintableJobDocuments, {
        mode: 'ticket',
        job: sampleJob,
        customer: null,
        settings: settingsWithLogo,
        invoiceDateIso: '2026-12-21',
      })
    );

    assert.equal(invWithoutLogo.includes('<img'), false);
    assert.equal(ticketWithoutLogo.includes('<img'), false);
    assert.ok(invWithLogo.includes('<img'));
    assert.ok(invWithLogo.includes(pngDataUrl));
    assert.ok(invWithLogo.includes('max-h-[25mm]'));
    assert.ok(invWithLogo.includes('Balaji Enterprises'));
    assert.equal(invWithLogo.includes('dark:'), false);
    assert.ok(ticketWithLogo.includes('<img'));
    assert.ok(ticketWithLogo.includes(pngDataUrl));
    assert.ok(ticketWithLogo.includes('max-h-[25mm]'));
    assert.equal(ticketWithLogo.includes('dark:'), false);

    // 10. Safe idempotent pre-item7 migration test
    const pre7Root = fs.mkdtempSync(path.join(os.tmpdir(), 'murugan-crm-pre7-'));
    const pre7DataDir = path.join(pre7Root, 'data');
    const pre7BackupsDir = path.join(pre7Root, 'backups');
    const pre7DbPath = path.join(pre7DataDir, 'crm.db');
    fs.mkdirSync(pre7DataDir, { recursive: true });
    fs.mkdirSync(pre7BackupsDir, { recursive: true });

    const prevDbEnv = process.env.CRM_DB_PATH;
    const prevBackupsEnv = process.env.CRM_BACKUPS_DIR;
    try {
      const legacyDb = new DatabaseSync(pre7DbPath);
      legacyDb.exec(`
        CREATE TABLE settings (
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
          updated_at TEXT NOT NULL
        );
        INSERT INTO settings (id, business_name, trade_name, state_code, updated_at)
        VALUES (1, 'Balaji Enterprises', 'Legacy Trade', '27', '2026-12-16');
      `);
      legacyDb.close();

      closeDb();
      process.env.CRM_DB_PATH = pre7DbPath;
      process.env.CRM_BACKUPS_DIR = pre7BackupsDir;

      const migrated = getDb();
      initSchema(migrated); // run twice to confirm idempotency

      const pre7Backups = fs.readdirSync(pre7BackupsDir).filter((f) => f.startsWith('crm-pre-item7'));
      assert.equal(pre7Backups.length, 1);

      const row = migrated.prepare('SELECT business_name, trade_name, logo_data_url FROM settings WHERE id = 1').get() as any;
      assert.equal(row.business_name, 'Balaji Enterprises');
      assert.equal(row.trade_name, 'Legacy Trade');
      assert.equal(row.logo_data_url, '');

      for (let i = 1; i <= 32; i++) {
        fs.writeFileSync(path.join(pre7BackupsDir, `crm-2026-02-${String(i).padStart(2, '0')}.db`), 'dummy');
      }
      pruneOldBackups(30);
      assert.equal(fs.readdirSync(pre7BackupsDir).some((f) => f.startsWith('crm-pre-item7')), true);
    } finally {
      closeDb();
      process.env.CRM_DB_PATH = prevDbEnv;
      process.env.CRM_BACKUPS_DIR = prevBackupsEnv;
      fs.rmSync(pre7Root, { recursive: true, force: true });
    }
  });
});
