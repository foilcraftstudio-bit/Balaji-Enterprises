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
import type {
  Expense,
  ExpenseCategory,
  ExpenseTemplate,
  Purchase,
  StockItem,
  StockMovement,
  StockType,
  StockUnit,
  Vendor,
} from '../src/types.ts';
import { JOB_STATUS_STYLES } from '../src/utils/statusStyles.ts';
import {
  computeExpensesTotals,
  filterExpenses,
  getDueTemplatesForMonth,
  getEffectiveDueDateForMonth,
  summarizeCurrentMonthExpenses,
} from '../src/utils/expenses.ts';
import {
  buildFilteredExpensesCsv,
  buildFilteredExpensesWorkbook,
  buildFilteredJobsCsv,
  buildFilteredJobsWorkbook,
  buildFilteredPurchasesCsv,
  buildFilteredPurchasesWorkbook,
  buildStockListCsv,
  buildStockListWorkbook,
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
  buildMonthlyExpensesByCategoryWorkbook,
  buildMonthlyPnLWorkbook,
  buildStockSummaryWorkbook,
  buildVendorAgeingWorkbook,
} from '../src/utils/reportExport.ts';
import {
  computeCustomerReceivablesAgeing,
  computeGstSummary,
  computeMonthlyExpensesByCategory,
  computeMonthlyPnL,
  computeVendorPayablesAgeing,
} from '../src/utils/reports.ts';
import {
  computeItemMovementLedger,
  computeStockSummaryReport,
  describeMovementLink,
  evaluateStockItemStatus,
  filterStockItems,
  summarizeStockAlerts,
} from '../src/utils/stock.ts';
import {
  DEFAULT_VENDOR_ALERT_SETTINGS,
  evaluatePurchaseAlert,
  summarizeVendorAlerts,
} from '../src/utils/vendorAlerts.ts';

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

  test('Item 8b: Vendor payment alert rules, settings isolation & validation, audit log, Ageing overdue column & Excel, pre-item8b migration', async () => {
    const adminCookie = await loginAs('admin', 'admin123');
    const staffCookie = await loginAs('staff', 'staff123');

    const pngBytes = Buffer.from([
      0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a,
      0x00, 0x00, 0x00, 0x0d, 0x49, 0x48, 0x44, 0x52,
      0x00, 0x00, 0x00, 0x01, 0x00, 0x00, 0x00, 0x01,
      0x08, 0x02, 0x00, 0x00, 0x00, 0x90, 0x77, 0x53,
      0xde,
    ]);
    const pngDataUrl = `data:image/png;base64,${pngBytes.toString('base64')}`;

    // 1. Default values from GET /api/settings
    const initSettingsRes = await fetch(`${baseUrl}/api/settings`, {
      headers: { Cookie: adminCookie },
    });
    assert.equal(initSettingsRes.status, 200);
    const initSettings = (await initSettingsRes.json()) as any;
    assert.equal(initSettings.gst_bill_due_soon_days, 20);
    assert.equal(initSettings.gst_bill_overdue_days, 30);
    assert.equal(initSettings.non_gst_bill_due_soon_days, 150);
    assert.equal(initSettings.non_gst_bill_overdue_days, 180);
    assert.equal(initSettings.gst_credit_risk_days, 150);

    // Staff cannot edit settings
    const staffUpdateRes = await fetch(`${baseUrl}/api/settings`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json', Cookie: staffCookie },
      body: JSON.stringify({ gst_bill_due_soon_days: 10 }),
    });
    assert.equal(staffUpdateRes.status, 403);

    // 2. Condition 2 validation checks
    const invalidPayloads = [
      { gst_bill_due_soon_days: 0 },
      { gst_bill_overdue_days: -5 },
      { non_gst_bill_due_soon_days: 12.5 },
      { gst_bill_due_soon_days: 30, gst_bill_overdue_days: 30 },
      { gst_bill_due_soon_days: 35, gst_bill_overdue_days: 30 },
      { non_gst_bill_due_soon_days: 180, non_gst_bill_overdue_days: 180 },
      { non_gst_bill_due_soon_days: 190, non_gst_bill_overdue_days: 180 },
      { gst_credit_risk_days: 180 },
    ];
    for (const payload of invalidPayloads) {
      const badRes = await fetch(`${baseUrl}/api/settings`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json', Cookie: adminCookie },
        body: JSON.stringify(payload),
      });
      assert.equal(badRes.status, 400);
      const errBody = (await badRes.json()) as any;
      assert.ok(typeof errBody.error === 'string' && errBody.error.length > 5);
    }

    // 3. Condition 1: Saving Business details, Logo, and Alert days independently preserves the other two groups
    // Save business details group
    const saveBizRes = await fetch(`${baseUrl}/api/settings`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json', Cookie: adminCookie },
      body: JSON.stringify({
        business_name: 'Balaji Enterprises',
        phone: '+91 98200 55667',
        default_hsn_sac: '4911',
      }),
    });
    assert.equal(saveBizRes.status, 200);

    // Save logo group
    const saveLogoRes = await fetch(`${baseUrl}/api/settings/logo`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json', Cookie: adminCookie },
      body: JSON.stringify({ logo_data_url: pngDataUrl }),
    });
    assert.equal(saveLogoRes.status, 200);
    const afterLogo = (await saveLogoRes.json()) as any;
    assert.equal(afterLogo.phone, '+91 98200 55667');
    assert.equal(afterLogo.gst_bill_due_soon_days, 20);

    // Save alert days group ONLY
    const saveAlertsRes = await fetch(`${baseUrl}/api/settings`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json', Cookie: adminCookie },
      body: JSON.stringify({
        gst_bill_due_soon_days: 15,
        gst_bill_overdue_days: 25,
        non_gst_bill_due_soon_days: 120,
        non_gst_bill_overdue_days: 160,
        gst_credit_risk_days: 140,
      }),
    });
    assert.equal(saveAlertsRes.status, 200);
    const afterAlerts = (await saveAlertsRes.json()) as any;
    assert.equal(afterAlerts.phone, '+91 98200 55667');
    assert.equal(afterAlerts.default_hsn_sac, '4911');
    assert.equal(afterAlerts.logo_data_url, pngDataUrl);
    assert.equal(afterAlerts.gst_bill_due_soon_days, 15);
    assert.equal(afterAlerts.gst_credit_risk_days, 140);

    // Save business details group again -> alert days & logo must stay intact
    const saveBiz2Res = await fetch(`${baseUrl}/api/settings`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json', Cookie: adminCookie },
      body: JSON.stringify({
        business_name: 'Balaji Enterprises',
        phone: '+91 98200 99887',
      }),
    });
    assert.equal(saveBiz2Res.status, 200);
    const afterBiz2 = (await saveBiz2Res.json()) as any;
    assert.equal(afterBiz2.phone, '+91 98200 99887');
    assert.equal(afterBiz2.logo_data_url, pngDataUrl);
    assert.equal(afterBiz2.gst_bill_due_soon_days, 15);
    assert.equal(afterBiz2.gst_bill_overdue_days, 25);
    assert.equal(afterBiz2.non_gst_bill_due_soon_days, 120);
    assert.equal(afterBiz2.non_gst_bill_overdue_days, 160);
    assert.equal(afterBiz2.gst_credit_risk_days, 140);

    // Delete logo -> business details & alert days stay intact
    const delLogoRes = await fetch(`${baseUrl}/api/settings/logo`, {
      method: 'DELETE',
      headers: { Cookie: adminCookie },
    });
    assert.equal(delLogoRes.status, 200);
    const afterDelLogo = (await delLogoRes.json()) as any;
    assert.equal(afterDelLogo.logo_data_url, '');
    assert.equal(afterDelLogo.phone, '+91 98200 99887');
    assert.equal(afterDelLogo.gst_bill_due_soon_days, 15);

    // Audit log captured the alert day edits via existing settings trigger with admin username
    const auditRes = await fetch(`${baseUrl}/api/audit-log?table_name=settings&limit=50`, {
      headers: { Cookie: adminCookie },
    });
    assert.equal(auditRes.status, 200);
    const auditJson = (await auditRes.json()) as { rows: any[] };
    const dueSoonAudit = auditJson.rows.find(
      (r) =>
        r.field_name === 'gst_bill_due_soon_days' &&
        r.old_value === '20' &&
        r.new_value === '15' &&
        r.username === 'admin'
    );
    assert.ok(dueSoonAudit);

    // Restore default alert settings for clean state
    await fetch(`${baseUrl}/api/settings`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json', Cookie: adminCookie },
      body: JSON.stringify(DEFAULT_VENDOR_ALERT_SETTINGS),
    });

    // 4. Known dataset alert tests (asOfDate = '2026-12-22')
    const asOfDate = '2026-12-22';
    const shiftIso = (daysAgo: number) => {
      const d = new Date(Date.UTC(2026, 11, 22 - daysAgo));
      return d.toISOString().slice(0, 10);
    };

    const vendors = [
      { id: 1, name: 'Shree Foil & Paper', contact: '', phone: '', gstin: '', category: 'Paper', opening_payable: 0, notes: '' },
      { id: 2, name: 'Local Kraft Supplier', contact: '', phone: '', gstin: '', category: 'Paper', opening_payable: 0, notes: '' },
    ];

    const knownPurchases: any[] = [
      // GST bill at 19 days -> no alert
      {
        id: 1, purchase_date: shiftIso(19), vendor_id: 1, vendor_name: 'Shree Foil & Paper',
        item: 'GST 19d', category: 'Foil', quantity: 1, rate: 1000, amount: 1000,
        gst_percent: 18, gst_amount: 180, total: 1180, bill_no: 'G-19',
        payment_status: 'Unpaid', paid_against_bill: 0, notes: '',
      },
      // GST bill at 21 days -> Due soon (amber)
      {
        id: 2, purchase_date: shiftIso(21), vendor_id: 1, vendor_name: 'Shree Foil & Paper',
        item: 'GST 21d', category: 'Foil', quantity: 1, rate: 2000, amount: 2000,
        gst_percent: 18, gst_amount: 360, total: 2360, bill_no: 'G-21',
        payment_status: 'Unpaid', paid_against_bill: 0, notes: '',
      },
      // GST bill at 31 days (part-paid: 3540 - 1000 = 2540 balance) -> Overdue (red)
      {
        id: 3, purchase_date: shiftIso(31), vendor_id: 1, vendor_name: 'Shree Foil & Paper',
        item: 'GST 31d Part Paid', category: 'Foil', quantity: 1, rate: 3000, amount: 3000,
        gst_percent: 18, gst_amount: 540, total: 3540, bill_no: 'G-31',
        payment_status: 'Unpaid', paid_against_bill: 1000, notes: '',
      },
      // Non-GST bill at 149 days -> no alert
      {
        id: 4, purchase_date: shiftIso(149), vendor_id: 2, vendor_name: 'Local Kraft Supplier',
        item: 'Non-GST 149d', category: 'Paper', quantity: 1, rate: 1000, amount: 1000,
        gst_percent: 0, gst_amount: 0, total: 1000, bill_no: 'NG-149',
        payment_status: 'Unpaid', paid_against_bill: 0, notes: '',
      },
      // Non-GST bill at 151 days -> Due soon (amber)
      {
        id: 5, purchase_date: shiftIso(151), vendor_id: 2, vendor_name: 'Local Kraft Supplier',
        item: 'Non-GST 151d', category: 'Paper', quantity: 1, rate: 1500, amount: 1500,
        gst_percent: 0, gst_amount: 0, total: 1500, bill_no: 'NG-151',
        payment_status: 'Unpaid', paid_against_bill: 0, notes: '',
      },
      // Non-GST bill at 181 days -> Overdue (red)
      {
        id: 6, purchase_date: shiftIso(181), vendor_id: 2, vendor_name: 'Local Kraft Supplier',
        item: 'Non-GST 181d', category: 'Paper', quantity: 1, rate: 2000, amount: 2000,
        gst_percent: 0, gst_amount: 0, total: 2000, bill_no: 'NG-181',
        payment_status: 'Unpaid', paid_against_bill: 0, notes: '',
      },
      // GST bill at 151 days -> Overdue (red) + GST credit at risk (180-day rule)
      {
        id: 7, purchase_date: shiftIso(151), vendor_id: 1, vendor_name: 'Shree Foil & Paper',
        item: 'GST 151d Risk', category: 'Plates', quantity: 1, rate: 5000, amount: 5000,
        gst_percent: 18, gst_amount: 900, total: 5900, bill_no: 'G-151',
        payment_status: 'Unpaid', paid_against_bill: 0, notes: '',
      },
      // Fully paid bill at 200 days -> never shows an alert
      {
        id: 8, purchase_date: shiftIso(200), vendor_id: 1, vendor_name: 'Shree Foil & Paper',
        item: 'GST 200d Paid', category: 'Foil', quantity: 1, rate: 5000, amount: 5000,
        gst_percent: 18, gst_amount: 900, total: 5900, bill_no: 'G-PAID',
        payment_status: 'Paid', paid_against_bill: 5900, notes: '',
      },
      // Soft-deleted bill at 200 days -> never shows an alert
      {
        id: 9, purchase_date: shiftIso(200), vendor_id: 2, vendor_name: 'Local Kraft Supplier',
        item: 'Deleted 200d', category: 'Paper', quantity: 1, rate: 4000, amount: 4000,
        gst_percent: 18, gst_amount: 720, total: 4720, bill_no: 'G-DEL',
        payment_status: 'Unpaid', paid_against_bill: 0, notes: '',
        deleted_at: '2026-12-20 10:00:00',
      },
    ];

    assert.equal(evaluatePurchaseAlert(knownPurchases[0], DEFAULT_VENDOR_ALERT_SETTINGS, asOfDate).alertLevel, 'none');
    assert.equal(evaluatePurchaseAlert(knownPurchases[0], DEFAULT_VENDOR_ALERT_SETTINGS, asOfDate).daysSinceBill, 19);

    const g21 = evaluatePurchaseAlert(knownPurchases[1], DEFAULT_VENDOR_ALERT_SETTINGS, asOfDate);
    assert.equal(g21.alertLevel, 'due_soon');
    assert.equal(g21.gstCreditAtRisk, false);

    const g31 = evaluatePurchaseAlert(knownPurchases[2], DEFAULT_VENDOR_ALERT_SETTINGS, asOfDate);
    assert.equal(g31.alertLevel, 'overdue');
    assert.equal(g31.unpaidBalance, 2540);
    assert.equal(g31.gstCreditAtRisk, false);

    assert.equal(evaluatePurchaseAlert(knownPurchases[3], DEFAULT_VENDOR_ALERT_SETTINGS, asOfDate).alertLevel, 'none');
    assert.equal(evaluatePurchaseAlert(knownPurchases[4], DEFAULT_VENDOR_ALERT_SETTINGS, asOfDate).alertLevel, 'due_soon');
    assert.equal(evaluatePurchaseAlert(knownPurchases[5], DEFAULT_VENDOR_ALERT_SETTINGS, asOfDate).alertLevel, 'overdue');
    assert.equal(evaluatePurchaseAlert(knownPurchases[5], DEFAULT_VENDOR_ALERT_SETTINGS, asOfDate).gstCreditAtRisk, false);

    const g151 = evaluatePurchaseAlert(knownPurchases[6], DEFAULT_VENDOR_ALERT_SETTINGS, asOfDate);
    assert.equal(g151.alertLevel, 'overdue');
    assert.equal(g151.gstCreditAtRisk, true);

    const gPaid = evaluatePurchaseAlert(knownPurchases[7], DEFAULT_VENDOR_ALERT_SETTINGS, asOfDate);
    assert.equal(gPaid.isPaidOrDeleted, true);
    assert.equal(gPaid.alertLevel, 'none');
    assert.equal(gPaid.gstCreditAtRisk, false);

    const gDel = evaluatePurchaseAlert(knownPurchases[8], DEFAULT_VENDOR_ALERT_SETTINGS, asOfDate);
    assert.equal(gDel.isPaidOrDeleted, true);
    assert.equal(gDel.alertLevel, 'none');

    // Dashboard summary counts & remaining balances
    const summary = summarizeVendorAlerts({
      purchases: knownPurchases,
      vendors,
      settings: DEFAULT_VENDOR_ALERT_SETTINGS,
      asOfDate,
    });
    assert.equal(summary.dueSoonCount, 2); // G-21 (2360) + NG-151 (1500)
    assert.equal(summary.dueSoonBalance, 3860);
    assert.equal(summary.overdueCount, 3); // G-31 (2540) + NG-181 (2000) + G-151 (5900)
    assert.equal(summary.overdueBalance, 10440);
    assert.equal(summary.creditRiskCount, 1);

    // Purchases page filter behavior
    const dueSoonRows = filterPurchases(
      knownPurchases,
      { fromDate: '', toDate: '', paymentStatus: 'all', alertFilter: 'due_soon', asOfDate },
      vendors
    );
    assert.deepEqual(dueSoonRows.map((r) => r.bill_no), ['G-21', 'NG-151']);

    const overdueRows = filterPurchases(
      knownPurchases,
      { fromDate: '', toDate: '', paymentStatus: 'all', alertFilter: 'overdue', asOfDate },
      vendors
    );
    assert.deepEqual(overdueRows.map((r) => r.bill_no), ['G-31', 'NG-181', 'G-151']);

    // Vendor Payables Ageing report & Excel export include Overdue Bills column
    const ageing = computeVendorPayablesAgeing({
      purchases: knownPurchases,
      vendors,
      asOfDate,
      settings: DEFAULT_VENDOR_ALERT_SETTINGS,
    });
    const v1 = ageing.rows.find((r) => r.vendorId === 1)!;
    const v2 = ageing.rows.find((r) => r.vendorId === 2)!;
    assert.equal(v1.unpaidBillCount, 4); // G-19, G-21, G-31, G-151 (G-PAID excluded)
    assert.equal(v1.overdueBillCount, 2); // G-31, G-151
    assert.equal(v2.unpaidBillCount, 3); // NG-149, NG-151, NG-181 (G-DEL excluded)
    assert.equal(v2.overdueBillCount, 1); // NG-181

    const xlsxBytes = await buildVendorAgeingWorkbook(ageing, 'Balaji Enterprises');
    const wb = new ExcelJS.Workbook();
    await wb.xlsx.load(Buffer.from(xlsxBytes) as any);
    const ws = wb.getWorksheet('Payables Ageing')!;
    const headerRow = ws.getRow(5);
    assert.equal(headerRow.getCell(3).value, 'Overdue Bills');
    const totalRow = ws.getRow(8);
    assert.equal(totalRow.getCell(1).value, 'Total');
    assert.equal(totalRow.getCell(2).value, 7);
    assert.equal(totalRow.getCell(3).value, 3);

    // 5. Real API soft-deleted bill is excluded from /api/purchases
    const vendRes = await fetch(`${baseUrl}/api/vendors`, { headers: { Cookie: adminCookie } });
    const realVendors = (await vendRes.json()) as Vendor[];
    const createPurRes = await fetch(`${baseUrl}/api/purchases`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Cookie: adminCookie },
      body: JSON.stringify({
        vendor_id: realVendors[0].id,
        purchase_date: shiftIso(45),
        item: 'Test Overdue Delete Bill',
        quantity: 1,
        rate: 500,
        gst_percent: 18,
        bill_no: 'DEL-OVERDUE-1',
        payment_status: 'Unpaid',
      }),
    });
    assert.equal(createPurRes.status, 201);
    const { id: createdPurId } = (await createPurRes.json()) as { id: number };
    const delPurRes = await fetch(`${baseUrl}/api/purchases/${createdPurId}`, {
      method: 'DELETE',
      headers: { Cookie: adminCookie },
    });
    assert.equal(delPurRes.status, 200);
    const listPurAfterDel = (await (
      await fetch(`${baseUrl}/api/purchases`, { headers: { Cookie: adminCookie } })
    ).json()) as Purchase[];
    assert.equal(listPurAfterDel.some((p) => p.id === createdPurId), false);

    // 6. Safe idempotent pre-item8b migration test
    const pre8bRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'murugan-crm-pre8b-'));
    const pre8bDataDir = path.join(pre8bRoot, 'data');
    const pre8bBackupsDir = path.join(pre8bRoot, 'backups');
    const pre8bDbPath = path.join(pre8bDataDir, 'crm.db');
    fs.mkdirSync(pre8bDataDir, { recursive: true });
    fs.mkdirSync(pre8bBackupsDir, { recursive: true });

    const prevDbEnv = process.env.CRM_DB_PATH;
    const prevBackupsEnv = process.env.CRM_BACKUPS_DIR;
    try {
      const legacyDb = new DatabaseSync(pre8bDbPath);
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
          logo_data_url TEXT NOT NULL DEFAULT '',
          updated_at TEXT NOT NULL
        );
        INSERT INTO settings (id, business_name, trade_name, state_code, logo_data_url, updated_at)
        VALUES (1, 'Balaji Enterprises', 'Legacy Trade', '27', 'data:image/png;base64,AA==', '2026-12-21');
      `);
      legacyDb.close();

      closeDb();
      process.env.CRM_DB_PATH = pre8bDbPath;
      process.env.CRM_BACKUPS_DIR = pre8bBackupsDir;

      const migrated = getDb();
      initSchema(migrated); // run twice to confirm idempotency

      const pre8bBackups = fs.readdirSync(pre8bBackupsDir).filter((f) => f.startsWith('crm-pre-item8b'));
      assert.equal(pre8bBackups.length, 1);

      const row = migrated
        .prepare(
          'SELECT business_name, trade_name, logo_data_url, gst_bill_due_soon_days, gst_bill_overdue_days, non_gst_bill_due_soon_days, non_gst_bill_overdue_days, gst_credit_risk_days FROM settings WHERE id = 1'
        )
        .get() as any;
      assert.equal(row.business_name, 'Balaji Enterprises');
      assert.equal(row.trade_name, 'Legacy Trade');
      assert.equal(row.logo_data_url, 'data:image/png;base64,AA==');
      assert.equal(row.gst_bill_due_soon_days, 20);
      assert.equal(row.gst_bill_overdue_days, 30);
      assert.equal(row.non_gst_bill_due_soon_days, 150);
      assert.equal(row.non_gst_bill_overdue_days, 180);
      assert.equal(row.gst_credit_risk_days, 150);

      for (let i = 1; i <= 32; i++) {
        fs.writeFileSync(path.join(pre8bBackupsDir, `crm-2026-03-${String(i).padStart(2, '0')}.db`), 'dummy');
      }
      pruneOldBackups(30);
      assert.equal(fs.readdirSync(pre8bBackupsDir).some((f) => f.startsWith('crm-pre-item8b')), true);
    } finally {
      closeDb();
      process.env.CRM_DB_PATH = prevDbEnv;
      process.env.CRM_BACKUPS_DIR = prevBackupsEnv;
      fs.rmSync(pre8bRoot, { recursive: true, force: true });
    }
  });

  test('Item 8: Daily expenses, recurring templates, categories, hidden/renamed behavior, P&L & category reports, validation, and pre-item8 migration', async () => {
    const adminCookie = await loginAs('admin', 'admin123');
    const staffCookie = await loginAs('staff', 'staff123');

    const settingsBefore = (await (
      await fetch(`${baseUrl}/api/settings`, { headers: { Cookie: adminCookie } })
    ).json()) as any;

    // 1. Verify 14 default expense categories exist and are included in P&L by default
    const catsRes = await fetch(`${baseUrl}/api/expense-categories`, {
      headers: { Cookie: staffCookie },
    });
    assert.equal(catsRes.status, 200);
    const defaultCats = (await catsRes.json()) as ExpenseCategory[];
    assert.equal(defaultCats.length, 14);
    assert.equal(defaultCats[0].name, 'Rent');
    assert.ok(defaultCats.some((c) => c.name === 'Foil Rolls'));
    assert.ok(defaultCats.some((c) => c.name === 'Salary and Wages'));
    assert.ok(defaultCats.every((c) => c.include_in_pnl === 1 && c.is_hidden === 0));

    // Staff cannot add/edit categories or templates
    const staffCatCreate = await fetch(`${baseUrl}/api/expense-categories`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Cookie: staffCookie },
      body: JSON.stringify({ name: 'Staff Cat' }),
    });
    assert.equal(staffCatCreate.status, 403);

    const rentCat = defaultCats.find((c) => c.name === 'Rent')!;
    const paperCat = defaultCats.find((c) => c.name === 'Paper and Materials')!;
    const otherCat = defaultCats.find((c) => c.name === 'Other')!;
    const teaCat = defaultCats.find((c) => c.name === 'Tea and Food')!;

    // Categories are never hard-deleted (no DELETE endpoint)
    const noDelCat = await fetch(`${baseUrl}/api/expense-categories/${otherCat.id}`, {
      method: 'DELETE',
      headers: { Cookie: adminCookie },
    });
    assert.ok(noDelCat.status === 404 || noDelCat.status === 405);

    // 2. Condition 3 validation checks (amount > 0, gst >= 0, payment_mode valid)
    const badExpensePayloads = [
      { expense_date: '2026-12-10', category_id: teaCat.id, amount: 0, payment_mode: 'Cash' },
      { expense_date: '2026-12-10', category_id: teaCat.id, amount: -100, payment_mode: 'Cash' },
      { expense_date: '2026-12-10', category_id: teaCat.id, amount: 100, gst_amount: -5, payment_mode: 'Cash' },
      { expense_date: '2026-12-10', category_id: teaCat.id, amount: 100, payment_mode: 'Crypto' },
    ];
    for (const payload of badExpensePayloads) {
      const badRes = await fetch(`${baseUrl}/api/expenses`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Cookie: adminCookie },
        body: JSON.stringify(payload),
      });
      assert.equal(badRes.status, 400);
    }

    // 3. Condition 3 due_day 29/30/31 clamping in shorter months & "Due this month"
    assert.equal(getEffectiveDueDateForMonth(31, '2026-02'), '2026-02-28');
    assert.equal(getEffectiveDueDateForMonth(30, '2026-02'), '2026-02-28');
    assert.equal(getEffectiveDueDateForMonth(29, '2026-02'), '2026-02-28');
    assert.equal(getEffectiveDueDateForMonth(29, '2024-02'), '2024-02-29'); // leap year
    assert.equal(getEffectiveDueDateForMonth(31, '2026-04'), '2026-04-30');

    // 4. Recurring template CRUD + due-this-month clearing on record & pause + soft delete/restore
    const tplCreate = await fetch(`${baseUrl}/api/expense-templates`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Cookie: adminCookie },
      body: JSON.stringify({
        name: 'Monthly Workshop Rent',
        category_id: rentCat.id,
        default_amount: 15000,
        due_day: 31,
        payment_mode: 'Bank',
        paid_to: 'Gala Landlord',
        notes: 'Rent',
      }),
    });
    assert.equal(tplCreate.status, 201);
    const { id: rentTplId } = (await tplCreate.json()) as { id: number };

    // Paused template should not show in Due this month
    const tplPausedCreate = await fetch(`${baseUrl}/api/expense-templates`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Cookie: adminCookie },
      body: JSON.stringify({
        name: 'Paused Template',
        category_id: otherCat.id,
        default_amount: 500,
        due_day: 10,
        payment_mode: 'Cash',
        is_paused: 1,
      }),
    });
    assert.equal(tplPausedCreate.status, 201);

    const activeTemplates = (await (
      await fetch(`${baseUrl}/api/expense-templates`, { headers: { Cookie: adminCookie } })
    ).json()) as ExpenseTemplate[];

    // Check Due this month in Feb 2026 before recording any expense
    const dueBeforeFeb = getDueTemplatesForMonth({
      templates: activeTemplates,
      expenses: [],
      asOfDate: '2026-02-28',
    });
    assert.equal(dueBeforeFeb.length, 1);
    assert.equal(dueBeforeFeb[0].template.id, rentTplId);
    assert.equal(dueBeforeFeb[0].effectiveDueDate, '2026-02-28');
    assert.equal(dueBeforeFeb[0].isDueToday, true);

    // Staff records an expense via template in Dec 2026
    const staffExpRes = await fetch(`${baseUrl}/api/expenses`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Cookie: staffCookie },
      body: JSON.stringify({
        expense_date: '2026-12-05',
        category_id: rentCat.id,
        template_id: rentTplId,
        amount: 15000,
        gst_amount: 0,
        payment_mode: 'Bank',
        paid_to: 'Gala Landlord',
        notes: 'Dec rent',
      }),
    });
    assert.equal(staffExpRes.status, 201);
    const { id: rentExpId } = (await staffExpRes.json()) as { id: number };

    // Staff can edit an expense, but cannot delete one
    const staffEditExp = await fetch(`${baseUrl}/api/expenses/${rentExpId}`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json', Cookie: staffCookie },
      body: JSON.stringify({ notes: 'Dec rent verified' }),
    });
    assert.equal(staffEditExp.status, 200);

    const staffDelExp = await fetch(`${baseUrl}/api/expenses/${rentExpId}`, {
      method: 'DELETE',
      headers: { Cookie: staffCookie },
    });
    assert.equal(staffDelExp.status, 403);

    // Audit log recorded staff's create & edit
    const expAuditRes = await fetch(`${baseUrl}/api/audit-log?table_name=expenses&limit=20`, {
      headers: { Cookie: adminCookie },
    });
    const expAuditJson = (await expAuditRes.json()) as { rows: any[] };
    assert.ok(
      expAuditJson.rows.some(
        (r) => r.record_id === String(rentExpId) && r.action === 'create' && r.username === 'staff'
      )
    );
    assert.ok(
      expAuditJson.rows.some(
        (r) =>
          r.record_id === String(rentExpId) &&
          r.action === 'update' &&
          r.field_name === 'notes' &&
          r.username === 'staff'
      )
    );

    // Once saved in Dec 2026, template moves out of "Due this month"
    const liveExpensesAfterRent = (await (
      await fetch(`${baseUrl}/api/expenses`, { headers: { Cookie: adminCookie } })
    ).json()) as Expense[];
    const dueDecAfterSave = getDueTemplatesForMonth({
      templates: activeTemplates,
      expenses: liveExpensesAfterRent,
      asOfDate: '2026-12-22',
    });
    assert.equal(dueDecAfterSave.some((d) => d.template.id === rentTplId), false);

    // Manual entry in the same category and month also clears the template from Due this month
    const internetCat = defaultCats.find((c) => c.name === 'Telephone and Internet')!;
    const internetTplRes = await fetch(`${baseUrl}/api/expense-templates`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Cookie: adminCookie },
      body: JSON.stringify({
        name: 'Office Internet',
        category_id: internetCat.id,
        default_amount: 999,
        due_day: 29,
        payment_mode: 'UPI',
      }),
    });
    const { id: internetTplId } = (await internetTplRes.json()) as { id: number };
    const manualNetExpRes = await fetch(`${baseUrl}/api/expenses`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Cookie: adminCookie },
      body: JSON.stringify({
        expense_date: '2026-12-10',
        category_id: internetCat.id,
        template_id: null,
        amount: 999,
        payment_mode: 'UPI',
        paid_to: 'Airtel',
      }),
    });
    assert.equal(manualNetExpRes.status, 201);
    const updatedTemplatesList = (await (
      await fetch(`${baseUrl}/api/expense-templates`, { headers: { Cookie: adminCookie } })
    ).json()) as ExpenseTemplate[];
    const updatedExpensesList = (await (
      await fetch(`${baseUrl}/api/expenses`, { headers: { Cookie: adminCookie } })
    ).json()) as Expense[];
    const dueDecAfterManual = getDueTemplatesForMonth({
      templates: updatedTemplatesList,
      expenses: updatedExpensesList,
      asOfDate: '2026-12-22',
    });
    assert.equal(dueDecAfterManual.some((d) => d.template.id === internetTplId), false);

    // 5. Condition 2: Hiding & renaming a category preserves old expenses/reports/filters & updates display name
    const oldCatExpRes = await fetch(`${baseUrl}/api/expenses`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Cookie: adminCookie },
      body: JSON.stringify({
        expense_date: '2026-12-11',
        category_id: otherCat.id,
        amount: 300,
        gst_amount: 54,
        payment_mode: 'Cash',
        paid_to: 'Stationery Shop',
      }),
    });
    assert.equal(oldCatExpRes.status, 201);
    const { id: oldCatExpId } = (await oldCatExpRes.json()) as { id: number };

    // Admin renames and hides `otherCat`
    const hideRenameRes = await fetch(`${baseUrl}/api/expense-categories/${otherCat.id}`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json', Cookie: adminCookie },
      body: JSON.stringify({ name: 'Miscellaneous Shop Cash', is_hidden: 1 }),
    });
    assert.equal(hideRenameRes.status, 200);

    const expensesAfterHide = (await (
      await fetch(`${baseUrl}/api/expenses`, { headers: { Cookie: adminCookie } })
    ).json()) as Expense[];
    const foundOld = expensesAfterHide.find((e) => e.id === oldCatExpId);
    assert.ok(foundOld);
    assert.equal(foundOld!.category_name, 'Miscellaneous Shop Cash');
    assert.equal(foundOld!.category_is_hidden, 1);
    assert.equal(foundOld!.total, 354);

    const filteredHidden = filterExpenses(expensesAfterHide, {
      fromDate: '',
      toDate: '',
      categoryId: String(otherCat.id),
      paymentMode: 'all',
    });
    assert.equal(filteredHidden.length, 1);
    assert.equal(filteredHidden[0].id, oldCatExpId);

    // 6. Admin switches OFF `include_in_pnl` on Paper and Materials + creates a soft-deleted expense
    await fetch(`${baseUrl}/api/expense-categories/${paperCat.id}`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json', Cookie: adminCookie },
      body: JSON.stringify({ include_in_pnl: 0 }),
    });
    await fetch(`${baseUrl}/api/expenses`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Cookie: adminCookie },
      body: JSON.stringify({
        expense_date: '2026-12-12',
        category_id: paperCat.id,
        amount: 2500,
        payment_mode: 'Cash',
        paid_to: 'Spot Paper Cash',
      }),
    });
    const toDeleteExpRes = await fetch(`${baseUrl}/api/expenses`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Cookie: adminCookie },
      body: JSON.stringify({
        expense_date: '2026-12-13',
        category_id: teaCat.id,
        amount: 9999,
        payment_mode: 'Cash',
        paid_to: 'Mistake Entry',
      }),
    });
    const { id: deletedExpId } = (await toDeleteExpRes.json()) as { id: number };
    await fetch(`${baseUrl}/api/expenses/${deletedExpId}`, {
      method: 'DELETE',
      headers: { Cookie: adminCookie },
    });

    // Known-dataset check for P&L, Monthly Expenses by Category, Dashboard summary, and Excel exports
    const catsNow = (await (
      await fetch(`${baseUrl}/api/expense-categories`, { headers: { Cookie: adminCookie } })
    ).json()) as ExpenseCategory[];
    const expsNow = (await (
      await fetch(`${baseUrl}/api/expenses`, { headers: { Cookie: adminCookie } })
    ).json()) as Expense[];
    assert.equal(expsNow.some((e) => e.id === deletedExpId), false);

    // Build deterministic small known set including excluded category & soft-deleted item
    const knownCategories: ExpenseCategory[] = [
      { id: 1, name: 'Rent', include_in_pnl: 1, is_hidden: 0, sort_order: 1, created_at: '', updated_at: '' },
      { id: 2, name: 'Paper and Materials', include_in_pnl: 0, is_hidden: 0, sort_order: 2, created_at: '', updated_at: '' },
      { id: 3, name: 'Miscellaneous Shop Cash', include_in_pnl: 1, is_hidden: 1, sort_order: 3, created_at: '', updated_at: '' },
    ];
    const knownExpenses: any[] = [
      {
        id: 1, expense_date: '2026-12-05', category_id: 1, category_name: 'Rent',
        category_include_in_pnl: 1, category_is_hidden: 0, template_id: 10,
        amount: 1000, gst_amount: 180, total: 1180, payment_mode: 'Bank',
        paid_to: 'Landlord', notes: '', created_at: '', updated_at: '',
      },
      {
        id: 2, expense_date: '2026-12-10', category_id: 2, category_name: 'Paper and Materials',
        category_include_in_pnl: 0, category_is_hidden: 0, template_id: null,
        amount: 500, gst_amount: 0, total: 500, payment_mode: 'Cash',
        paid_to: 'Paper Spot', notes: '', created_at: '', updated_at: '',
      },
      {
        id: 3, expense_date: '2026-12-11', category_id: 3, category_name: 'Old Name',
        category_include_in_pnl: 1, category_is_hidden: 1, template_id: null,
        amount: 300, gst_amount: 0, total: 300, payment_mode: 'UPI',
        paid_to: 'Tea & Hidden', notes: '', created_at: '', updated_at: '',
      },
      {
        id: 4, expense_date: '2026-12-12', category_id: 1, category_name: 'Rent',
        category_include_in_pnl: 1, category_is_hidden: 0, template_id: null,
        amount: 9999, gst_amount: 0, total: 9999, payment_mode: 'Cash',
        paid_to: 'Deleted Expense', notes: '', deleted_at: '2026-12-13 10:00:00',
        created_at: '', updated_at: '',
      },
    ];
    const knownJobs: any[] = [
      { id: 1, job_no: 'J-1', job_date: '2026-12-08', customer_id: 1, description: 'Foil Box', product_type: 'Box', size: '', material: '', quantity: 1, rate: 10000, amount: 10000, gst_percent: 18, gst_amount: 1800, total: 11800, delivery_date: '2026-12-09', status: 'Delivered', notes: '' },
    ];
    const knownPurchases: any[] = [
      { id: 1, purchase_date: '2026-12-08', vendor_id: 1, item: 'Board', category: 'Paper', quantity: 1, rate: 4000, amount: 4000, gst_percent: 18, gst_amount: 720, total: 4720, bill_no: 'B1', payment_status: 'Paid', notes: '' },
    ];

    // P&L uses pre-GST amounts and excludes both deleted expense (9999) and P&L-excluded category (500)
    const pnl = computeMonthlyPnL({
      jobs: knownJobs,
      purchases: knownPurchases,
      expenses: knownExpenses,
      expenseCategories: knownCategories,
      mode: 'month',
      periodKey: '2026-12',
    });
    assert.equal(pnl.totalSalesBeforeGst, 10000);
    assert.equal(pnl.totalPurchasesBeforeGst, 4000);
    assert.equal(pnl.totalGrossProfit, 6000);
    assert.equal(pnl.totalOperatingExpenses, 1300); // 1000 (Rent) + 300 (Hidden cat), excludes 500 & 9999
    assert.equal(pnl.totalNetProfit, 4700); // 6000 - 1300

    // Monthly Expenses by Category still includes hidden & P&L-excluded categories (but never deleted)
    const catReport = computeMonthlyExpensesByCategory({
      expenses: knownExpenses,
      categories: knownCategories,
      month: '2026-12',
    });
    assert.equal(catReport.totalEntries, 3);
    assert.equal(catReport.totalAmountBeforeGst, 1800); // 1000 + 500 + 300
    assert.equal(catReport.totalGstAmount, 180);
    assert.equal(catReport.totalPaid, 1980);
    assert.equal(catReport.pnlIncludedTotal, 1300);
    const hiddenRow = catReport.rows.find((r) => r.categoryId === 3)!;
    assert.equal(hiddenRow.categoryName, 'Miscellaneous Shop Cash');
    assert.equal(hiddenRow.isHidden, true);

    // Filtered totals & Dashboard current month summary
    const expTotals = computeExpensesTotals(knownExpenses, knownCategories);
    assert.equal(expTotals.count, 3);
    assert.equal(expTotals.grandTotal, 1980);

    const dashSummary = summarizeCurrentMonthExpenses({
      expenses: knownExpenses,
      templates: [
        { id: 10, name: 'Rent', category_id: 1, default_amount: 1000, due_day: 5, payment_mode: 'Bank', paid_to: '', notes: '', is_paused: 0, created_at: '', updated_at: '' },
        { id: 11, name: 'Elec', category_id: 99, default_amount: 800, due_day: 25, payment_mode: 'UPI', paid_to: '', notes: '', is_paused: 0, created_at: '', updated_at: '' },
      ],
      asOfDate: '2026-12-22',
    });
    assert.equal(dashSummary.count, 3);
    assert.equal(dashSummary.totalSpent, 1980);
    assert.equal(dashSummary.dueTemplateCount, 1);

    // Export workbooks & CSV verification
    const expCsv = buildFilteredExpensesCsv(knownExpenses.slice(0, 3), knownCategories);
    assert.ok(expCsv.includes('Miscellaneous Shop Cash'));
    const expListWb = new ExcelJS.Workbook();
    await expListWb.xlsx.load(Buffer.from(await buildFilteredExpensesWorkbook(knownExpenses.slice(0, 3), knownCategories)) as any);
    assert.equal(expListWb.getWorksheet('Filtered Expenses')!.getRow(1).getCell(1).value, 'Date');

    const catRepWb = new ExcelJS.Workbook();
    await catRepWb.xlsx.load(Buffer.from(await buildMonthlyExpensesByCategoryWorkbook(catReport, 'Balaji Enterprises')) as any);
    assert.equal(catRepWb.getWorksheet('Expenses by Category')!.getRow(5).getCell(1).value, 'Category');

    const pnlWb = new ExcelJS.Workbook();
    await pnlWb.xlsx.load(Buffer.from(await buildMonthlyPnLWorkbook(pnl, 'Balaji Enterprises')) as any);
    assert.equal(pnlWb.getWorksheet('Monthly P&L')!.getRow(5).getCell(8).value, 'Operating Expenses');
    assert.equal(pnlWb.getWorksheet('Monthly P&L')!.getRow(5).getCell(9).value, 'Net Profit');

    // Settings (business details, logo, alert days) remain untouched by expenses/categories/templates
    const settingsAfter = (await (
      await fetch(`${baseUrl}/api/settings`, { headers: { Cookie: adminCookie } })
    ).json()) as any;
    assert.equal(settingsAfter.business_name, settingsBefore.business_name);
    assert.equal(settingsAfter.logo_data_url, settingsBefore.logo_data_url);
    assert.equal(settingsAfter.gst_bill_due_soon_days, settingsBefore.gst_bill_due_soon_days);
    assert.equal(settingsAfter.gst_credit_risk_days, settingsBefore.gst_credit_risk_days);

    // Trash restore works for soft-deleted expense
    const restoreRes = await fetch(`${baseUrl}/api/trash/expenses/${deletedExpId}/restore`, {
      method: 'POST',
      headers: { Cookie: adminCookie },
    });
    assert.equal(restoreRes.status, 200);
    assert.equal(catsNow.length >= 14, true);

    // 7. Safe idempotent pre-item8 migration test (even when crm-pre-item8b backup already exists)
    const pre8Root = fs.mkdtempSync(path.join(os.tmpdir(), 'murugan-crm-pre8-'));
    const pre8DataDir = path.join(pre8Root, 'data');
    const pre8BackupsDir = path.join(pre8Root, 'backups');
    const pre8DbPath = path.join(pre8DataDir, 'crm.db');
    fs.mkdirSync(pre8DataDir, { recursive: true });
    fs.mkdirSync(pre8BackupsDir, { recursive: true });

    const prevDbEnv = process.env.CRM_DB_PATH;
    const prevBackupsEnv = process.env.CRM_BACKUPS_DIR;
    try {
      // Simulate existing crm-pre-item8b backup already present
      fs.writeFileSync(path.join(pre8BackupsDir, 'crm-pre-item8b-2026-12-22.db'), 'pre8b');
      const legacyDb = new DatabaseSync(pre8DbPath);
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
          logo_data_url TEXT NOT NULL DEFAULT '',
          gst_bill_due_soon_days INTEGER NOT NULL DEFAULT 20,
          gst_bill_overdue_days INTEGER NOT NULL DEFAULT 30,
          non_gst_bill_due_soon_days INTEGER NOT NULL DEFAULT 150,
          non_gst_bill_overdue_days INTEGER NOT NULL DEFAULT 180,
          gst_credit_risk_days INTEGER NOT NULL DEFAULT 150,
          updated_at TEXT NOT NULL
        );
        INSERT INTO settings (id, business_name, trade_name, state_code, updated_at)
        VALUES (1, 'Balaji Enterprises', 'Existing Biz', '27', '2026-12-22');
      `);
      legacyDb.close();

      closeDb();
      process.env.CRM_DB_PATH = pre8DbPath;
      process.env.CRM_BACKUPS_DIR = pre8BackupsDir;

      const migrated = getDb();
      initSchema(migrated); // run twice to confirm idempotency

      const pre8Backups = fs
        .readdirSync(pre8BackupsDir)
        .filter((f) => f.startsWith('crm-pre-item8') && !f.startsWith('crm-pre-item8b'));
      assert.equal(pre8Backups.length, 1);

      const catCount = (migrated.prepare('SELECT COUNT(*) as c FROM expense_categories').get() as any).c;
      assert.equal(catCount, 14);
      const bizRow = migrated.prepare('SELECT trade_name FROM settings WHERE id = 1').get() as any;
      assert.equal(bizRow.trade_name, 'Existing Biz');

      for (let i = 1; i <= 32; i++) {
        fs.writeFileSync(path.join(pre8BackupsDir, `crm-2026-04-${String(i).padStart(2, '0')}.db`), 'dummy');
      }
      pruneOldBackups(30);
      assert.equal(
        fs
          .readdirSync(pre8BackupsDir)
          .some((f) => f.startsWith('crm-pre-item8') && !f.startsWith('crm-pre-item8b')),
        true
      );
    } finally {
      closeDb();
      process.env.CRM_DB_PATH = prevDbEnv;
      process.env.CRM_BACKUPS_DIR = prevBackupsEnv;
      fs.rmSync(pre8Root, { recursive: true, force: true });
    }
  });

  test('Item 9: Stock items, movements, negative stock block, purchase/expense deleted link note, reorder=0 alert, hidden/renamed types, report & pre-item9 migration', async () => {
    const adminCookie = await loginAs('admin', 'admin123');
    const staffCookie = await loginAs('staff', 'staff123');

    const settingsBefore = (await (
      await fetch(`${baseUrl}/api/settings`, { headers: { Cookie: adminCookie } })
    ).json()) as any;
    const purchasesCountBefore = (
      (await (await fetch(`${baseUrl}/api/purchases`, { headers: { Cookie: adminCookie } })).json()) as any[]
    ).length;
    const expensesCountBefore = (
      (await (await fetch(`${baseUrl}/api/expenses`, { headers: { Cookie: adminCookie } })).json()) as any[]
    ).length;

    // 1. Default 7 stock types and 10 stock units
    const typesRes = await fetch(`${baseUrl}/api/stock-types`, { headers: { Cookie: staffCookie } });
    assert.equal(typesRes.status, 200);
    const defaultTypes = (await typesRes.json()) as StockType[];
    assert.equal(defaultTypes.length, 7);
    const foilType = defaultTypes.find((t) => t.name === 'Foil')!;
    const paperType = defaultTypes.find((t) => t.name === 'Paper and Board')!;
    assert.equal(foilType.is_foil, 1);

    const unitsRes = await fetch(`${baseUrl}/api/stock-units`, { headers: { Cookie: staffCookie } });
    assert.equal(unitsRes.status, 200);
    const defaultUnits = (await unitsRes.json()) as StockUnit[];
    assert.equal(defaultUnits.length, 10);
    assert.ok(defaultUnits.some((u) => u.name === 'Piece'));
    assert.ok(defaultUnits.some((u) => u.name === 'Item'));
    const rollUnit = defaultUnits.find((u) => u.name === 'Roll')!;
    const sheetUnit = defaultUnits.find((u) => u.name === 'Sheet')!;

    // Staff cannot manage types/units
    const staffAddType = await fetch(`${baseUrl}/api/stock-types`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Cookie: staffCookie },
      body: JSON.stringify({ name: 'Staff Type' }),
    });
    assert.equal(staffAddType.status, 403);

    // 2. Staff can add item, but cannot set non-zero reorder level (defaults to 0)
    const staffItemBadReorder = await fetch(`${baseUrl}/api/stock-items`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Cookie: staffCookie },
      body: JSON.stringify({
        name: 'Gold Foil Roll 640mm',
        type_id: foilType.id,
        unit_id: rollUnit.id,
        opening_stock: 10,
        reorder_level: 5,
      }),
    });
    assert.equal(staffItemBadReorder.status, 403);

    // Condition 3: Foil dimension validation
    const badFoilWidth = await fetch(`${baseUrl}/api/stock-items`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Cookie: adminCookie },
      body: JSON.stringify({
        name: 'Bad Foil',
        type_id: foilType.id,
        unit_id: rollUnit.id,
        foil_width_mm: -10,
      }),
    });
    assert.equal(badFoilWidth.status, 400);

    const badFoilLen = await fetch(`${baseUrl}/api/stock-items`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Cookie: adminCookie },
      body: JSON.stringify({
        name: 'Bad Foil 2',
        type_id: foilType.id,
        unit_id: rollUnit.id,
        foil_roll_length_m: 0,
      }),
    });
    assert.equal(badFoilLen.status, 400);

    // Staff creates Foil item cleanly (reorder_level defaults 0 -> Condition 1 "Set reorder level")
    const staffItemCreate = await fetch(`${baseUrl}/api/stock-items`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Cookie: staffCookie },
      body: JSON.stringify({
        name: '  Gold Foil Roll 640mm  ',
        type_id: foilType.id,
        unit_id: rollUnit.id,
        opening_stock: 10,
        foil_colour: 'Bright Gold',
        foil_width_mm: 640,
        foil_roll_length_m: 120,
        location: 'Rack A1',
      }),
    });
    assert.equal(staffItemCreate.status, 201);
    const { id: foilItemId } = (await staffItemCreate.json()) as { id: number };

    // Condition 3: Trimmed case-insensitive uniqueness check among active items
    const dupItemRes = await fetch(`${baseUrl}/api/stock-items`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Cookie: adminCookie },
      body: JSON.stringify({
        name: 'gold foil roll 640mm',
        type_id: foilType.id,
        unit_id: rollUnit.id,
      }),
    });
    assert.equal(dupItemRes.status, 409);

    // Staff cannot change reorder_level on edit
    const staffReorderEdit = await fetch(`${baseUrl}/api/stock-items/${foilItemId}`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json', Cookie: staffCookie },
      body: JSON.stringify({ reorder_level: 3 }),
    });
    assert.equal(staffReorderEdit.status, 403);

    // 3. Create a real Purchase & Expense for stock-in links, then test movements + Condition 2
    const vendList = (await (
      await fetch(`${baseUrl}/api/vendors`, { headers: { Cookie: adminCookie } })
    ).json()) as Vendor[];
    const expCatList = (await (
      await fetch(`${baseUrl}/api/expense-categories`, { headers: { Cookie: adminCookie } })
    ).json()) as ExpenseCategory[];
    const jobList = (await (
      await fetch(`${baseUrl}/api/jobs`, { headers: { Cookie: adminCookie } })
    ).json()) as any[];

    const purCreate = await fetch(`${baseUrl}/api/purchases`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Cookie: adminCookie },
      body: JSON.stringify({
        vendor_id: vendList[0].id,
        purchase_date: '2026-12-18',
        item: 'Gold Foil Rolls Batch',
        quantity: 5,
        rate: 1200,
        gst_percent: 18,
        bill_no: 'STK-PUR-01',
        payment_status: 'Unpaid',
      }),
    });
    assert.equal(purCreate.status, 201);
    const { id: linkedPurId } = (await purCreate.json()) as { id: number };

    const expCreate = await fetch(`${baseUrl}/api/expenses`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Cookie: adminCookie },
      body: JSON.stringify({
        expense_date: '2026-12-19',
        category_id: expCatList.find((c) => c.name === 'Foil Rolls')!.id,
        amount: 2400,
        payment_mode: 'Cash',
        paid_to: 'Spot Foil Trader',
      }),
    });
    assert.equal(expCreate.status, 201);
    const { id: linkedExpId } = (await expCreate.json()) as { id: number };

    // Stock in (+5) linked to Purchase
    const inPurRes = await fetch(`${baseUrl}/api/stock-movements`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Cookie: staffCookie },
      body: JSON.stringify({
        item_id: foilItemId,
        movement_date: '2026-12-18',
        movement_type: 'in',
        quantity: 5,
        source: 'Linked to a Purchase',
        purchase_id: linkedPurId,
      }),
    });
    assert.equal(inPurRes.status, 201);

    // Stock in (+3) linked to Expense
    const inExpRes = await fetch(`${baseUrl}/api/stock-movements`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Cookie: staffCookie },
      body: JSON.stringify({
        item_id: foilItemId,
        movement_date: '2026-12-19',
        movement_type: 'in',
        quantity: 3,
        source: 'Linked to an Expense',
        expense_id: linkedExpId,
      }),
    });
    assert.equal(inExpRes.status, 201);

    // Quantity validation (<= 0 rejected)
    const zeroQtyRes = await fetch(`${baseUrl}/api/stock-movements`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Cookie: staffCookie },
      body: JSON.stringify({
        item_id: foilItemId,
        movement_date: '2026-12-20',
        movement_type: 'in',
        quantity: 0,
        source: 'Opening stock',
      }),
    });
    assert.equal(zeroQtyRes.status, 400);

    // Stock out (-6) Used on a job (now stock = 10 + 5 + 3 - 6 = 12)
    const outRes = await fetch(`${baseUrl}/api/stock-movements`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Cookie: staffCookie },
      body: JSON.stringify({
        item_id: foilItemId,
        movement_date: '2026-12-20',
        movement_type: 'out',
        quantity: 6,
        reason: 'Used on a job',
        job_id: jobList[0]?.id || null,
      }),
    });
    assert.equal(outRes.status, 201);

    // Blocked negative stock out (-15 when 12 available)
    const negOutRes = await fetch(`${baseUrl}/api/stock-movements`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Cookie: staffCookie },
      body: JSON.stringify({
        item_id: foilItemId,
        movement_date: '2026-12-20',
        movement_type: 'out',
        quantity: 15,
        reason: 'Other',
      }),
    });
    assert.equal(negOutRes.status, 400);

    // Condition 3: Physical count adjustment equal to current stock (12) rejected with clear "no change" message
    const noChangeAdjRes = await fetch(`${baseUrl}/api/stock-movements`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Cookie: staffCookie },
      body: JSON.stringify({
        item_id: foilItemId,
        movement_date: '2026-12-21',
        movement_type: 'adjustment',
        counted_quantity: 12,
        reason: 'Rack check',
      }),
    });
    assert.equal(noChangeAdjRes.status, 400);
    const noChangeErr = (await noChangeAdjRes.json()) as any;
    assert.match(noChangeErr.error, /no change/i);

    // Valid physical count adjustment: counted 15 (+3 adjustment)
    const adjRes = await fetch(`${baseUrl}/api/stock-movements`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Cookie: staffCookie },
      body: JSON.stringify({
        item_id: foilItemId,
        movement_date: '2026-12-21',
        movement_type: 'adjustment',
        counted_quantity: 15,
        reason: 'Found extra 3 rolls',
      }),
    });
    assert.equal(adjRes.status, 201);

    // Soft-deleted movement must NOT be counted
    const extraInRes = await fetch(`${baseUrl}/api/stock-movements`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Cookie: adminCookie },
      body: JSON.stringify({
        item_id: foilItemId,
        movement_date: '2026-12-21',
        movement_type: 'in',
        quantity: 99,
        source: 'Opening stock',
      }),
    });
    const { id: deletedMovId } = (await extraInRes.json()) as { id: number };
    await fetch(`${baseUrl}/api/stock-movements/${deletedMovId}`, {
      method: 'DELETE',
      headers: { Cookie: adminCookie },
    });

    // Condition 2: Soft-delete linked Purchase & linked Expense -> movements stay & keep counting
    await fetch(`${baseUrl}/api/purchases/${linkedPurId}`, {
      method: 'DELETE',
      headers: { Cookie: adminCookie },
    });
    await fetch(`${baseUrl}/api/expenses/${linkedExpId}`, {
      method: 'DELETE',
      headers: { Cookie: adminCookie },
    });

    const itemsAfterMovs = (await (
      await fetch(`${baseUrl}/api/stock-items`, { headers: { Cookie: adminCookie } })
    ).json()) as StockItem[];
    const foilRow = itemsAfterMovs.find((i) => i.id === foilItemId)!;
    assert.equal(foilRow.current_stock, 15); // 10 + 5 + 3 - 6 + 3 = 15 (deleted 99 excluded; deleted bill links still counted!)
    assert.equal(foilRow.reorder_level, 0);

    const foilMovs = (await (
      await fetch(`${baseUrl}/api/stock-movements?itemId=${foilItemId}`, {
        headers: { Cookie: adminCookie },
      })
    ).json()) as StockMovement[];
    assert.equal(foilMovs.some((m) => m.id === deletedMovId), false);
    const purMov = foilMovs.find((m) => m.purchase_id === linkedPurId)!;
    const expMov = foilMovs.find((m) => m.expense_id === linkedExpId)!;
    assert.ok(purMov && expMov);
    assert.equal(describeMovementLink(purMov).label, 'Linked bill deleted');
    assert.equal(describeMovementLink(purMov).isDeletedLink, true);
    assert.equal(describeMovementLink(expMov).label, 'Linked bill deleted');
    assert.equal(describeMovementLink(expMov).isDeletedLink, true);

    // Condition 1: Item with reorder_level = 0 gets "Set reorder level" badge & Dashboard count
    const evalFoilZero = evaluateStockItemStatus(foilRow);
    assert.equal(evalFoilZero.status, 'ok');
    assert.equal(evalFoilZero.needsReorderLevel, true);

    // Low stock threshold check: create Paper item with reorder_level = 10 & stock = 10 (at threshold -> low_stock)
    const paperItemRes = await fetch(`${baseUrl}/api/stock-items`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Cookie: adminCookie },
      body: JSON.stringify({
        name: '350 GSM Art Card',
        type_id: paperType.id,
        unit_id: sheetUnit.id,
        opening_stock: 10,
        reorder_level: 10,
      }),
    });
    assert.equal(paperItemRes.status, 201);
    const { id: paperItemId } = (await paperItemRes.json()) as { id: number };

    // Out of stock item (0 stock, reorder 5)
    const zeroStockRes = await fetch(`${baseUrl}/api/stock-items`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Cookie: adminCookie },
      body: JSON.stringify({
        name: 'Silver Ink Tin',
        type_id: paperType.id,
        unit_id: sheetUnit.id,
        opening_stock: 0,
        reorder_level: 5,
      }),
    });
    assert.equal(zeroStockRes.status, 201);

    // Hidden type & renamed item still show in old history and reports
    await fetch(`${baseUrl}/api/stock-types/${foilType.id}`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json', Cookie: adminCookie },
      body: JSON.stringify({ is_hidden: 1 }),
    });
    await fetch(`${baseUrl}/api/stock-items/${foilItemId}`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json', Cookie: adminCookie },
      body: JSON.stringify({ name: 'Gold Foil Roll 640mm (Renamed)' }),
    });

    const latestItems = (await (
      await fetch(`${baseUrl}/api/stock-items`, { headers: { Cookie: adminCookie } })
    ).json()) as StockItem[];
    const latestTypes = (await (
      await fetch(`${baseUrl}/api/stock-types`, { headers: { Cookie: adminCookie } })
    ).json()) as StockType[];
    const latestUnits = (await (
      await fetch(`${baseUrl}/api/stock-units`, { headers: { Cookie: adminCookie } })
    ).json()) as StockUnit[];
    const latestMovs = (await (
      await fetch(`${baseUrl}/api/stock-movements`, { headers: { Cookie: adminCookie } })
    ).json()) as StockMovement[];

    const renamedFoilMovs = latestMovs.filter((m) => m.item_id === foilItemId);
    assert.ok(renamedFoilMovs.every((m) => m.item_name === 'Gold Foil Roll 640mm (Renamed)'));
    assert.ok(renamedFoilMovs.every((m) => m.type_is_hidden === 1));

    const alerts = summarizeStockAlerts(latestItems);
    assert.equal(alerts.lowStockCount, 1); // Paper item at 10 <= 10
    assert.equal(alerts.outOfStockCount, 1); // Silver Ink Tin at 0
    assert.equal(alerts.lowOrOutCount, 2);
    assert.equal(alerts.noReorderLevelCount, 1); // Foil item has reorder_level 0

    const noReorderFiltered = filterStockItems(latestItems, {
      typeId: 'all',
      statusFilter: 'no_reorder',
      search: '',
    });
    assert.deepEqual(noReorderFiltered.map((i) => i.id), [foilItemId]);

    // Ledger running balance check for foil item
    const ledger = computeItemMovementLedger(latestMovs, foilItemId);
    assert.equal(ledger.length, 5);
    assert.equal(ledger[ledger.length - 1].runningBalance, 15);

    // Stock Summary Report date range (opening before 2026-12-20, in/out/adj 2026-12-20..2026-12-22)
    const summaryRep = computeStockSummaryReport({
      items: latestItems,
      movements: latestMovs,
      types: latestTypes,
      units: latestUnits,
      fromDate: '2026-12-20',
      toDate: '2026-12-22',
    });
    const foilRepRow = summaryRep.rows.find((r) => r.itemId === foilItemId)!;
    assert.equal(foilRepRow.typeIsHidden, true);
    assert.equal(foilRepRow.totalOut, 6);
    assert.equal(foilRepRow.adjustments, 3);
    assert.equal(foilRepRow.closingStock, 15);

    // Exports check
    const listCsv = buildStockListCsv(latestItems, latestTypes, latestUnits);
    assert.ok(listCsv.includes('Set reorder level'));
    const listWb = new ExcelJS.Workbook();
    await listWb.xlsx.load(Buffer.from(await buildStockListWorkbook(latestItems, latestTypes, latestUnits)) as any);
    assert.equal(listWb.getWorksheet('Stock List')!.getRow(1).getCell(1).value, 'Item Name');

    const repWb = new ExcelJS.Workbook();
    await repWb.xlsx.load(Buffer.from(await buildStockSummaryWorkbook(summaryRep, 'Balaji Enterprises')) as any);
    assert.equal(repWb.getWorksheet('Stock Summary')!.getRow(5).getCell(8).value, 'Closing Stock');

    // Audit log recorded stock_items & stock_movements with actor username
    const stAuditRes = await fetch(`${baseUrl}/api/audit-log?table_name=stock_movements&limit=20`, {
      headers: { Cookie: adminCookie },
    });
    const stAuditJson = (await stAuditRes.json()) as { rows: any[] };
    assert.ok(stAuditJson.rows.some((r) => r.username === 'staff' && r.action === 'create'));

    // Restore deleted paper item test
    await fetch(`${baseUrl}/api/stock-items/${paperItemId}`, {
      method: 'DELETE',
      headers: { Cookie: adminCookie },
    });
    const restoreItemRes = await fetch(`${baseUrl}/api/trash/stock_items/${paperItemId}/restore`, {
      method: 'POST',
      headers: { Cookie: adminCookie },
    });
    assert.equal(restoreItemRes.status, 200);

    // Settings, Purchases, and Expenses stay untouched (aside from our temporary deleted Purchase/Expense above)
    const settingsAfter = (await (
      await fetch(`${baseUrl}/api/settings`, { headers: { Cookie: adminCookie } })
    ).json()) as any;
    assert.equal(settingsAfter.business_name, settingsBefore.business_name);
    assert.equal(settingsAfter.logo_data_url, settingsBefore.logo_data_url);
    assert.equal(settingsAfter.gst_bill_due_soon_days, settingsBefore.gst_bill_due_soon_days);
    assert.equal(
      ((await (await fetch(`${baseUrl}/api/purchases`, { headers: { Cookie: adminCookie } })).json()) as any[]).length,
      purchasesCountBefore
    );
    assert.equal(
      ((await (await fetch(`${baseUrl}/api/expenses`, { headers: { Cookie: adminCookie } })).json()) as any[]).length,
      expensesCountBefore
    );

    // 7. Safe idempotent pre-item9 migration test
    const pre9Root = fs.mkdtempSync(path.join(os.tmpdir(), 'murugan-crm-pre9-'));
    const pre9DataDir = path.join(pre9Root, 'data');
    const pre9BackupsDir = path.join(pre9Root, 'backups');
    const pre9DbPath = path.join(pre9DataDir, 'crm.db');
    fs.mkdirSync(pre9DataDir, { recursive: true });
    fs.mkdirSync(pre9BackupsDir, { recursive: true });

    const prevDbEnv = process.env.CRM_DB_PATH;
    const prevBackupsEnv = process.env.CRM_BACKUPS_DIR;
    try {
      const legacyDb = new DatabaseSync(pre9DbPath);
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
          logo_data_url TEXT NOT NULL DEFAULT '',
          gst_bill_due_soon_days INTEGER NOT NULL DEFAULT 20,
          gst_bill_overdue_days INTEGER NOT NULL DEFAULT 30,
          non_gst_bill_due_soon_days INTEGER NOT NULL DEFAULT 150,
          non_gst_bill_overdue_days INTEGER NOT NULL DEFAULT 180,
          gst_credit_risk_days INTEGER NOT NULL DEFAULT 150,
          updated_at TEXT NOT NULL
        );
        INSERT INTO settings (id, business_name, trade_name, state_code, updated_at)
        VALUES (1, 'Balaji Enterprises', 'Pre-9 Trade', '27', '2026-12-22');
      `);
      legacyDb.close();

      closeDb();
      process.env.CRM_DB_PATH = pre9DbPath;
      process.env.CRM_BACKUPS_DIR = pre9BackupsDir;

      const migrated = getDb();
      initSchema(migrated); // run twice to confirm idempotency

      const pre9Backups = fs.readdirSync(pre9BackupsDir).filter((f) => f.startsWith('crm-pre-item9'));
      assert.equal(pre9Backups.length, 1);

      const tCount = (migrated.prepare('SELECT COUNT(*) as c FROM stock_types').get() as any).c;
      const uCount = (migrated.prepare('SELECT COUNT(*) as c FROM stock_units').get() as any).c;
      assert.equal(tCount, 7);
      assert.equal(uCount, 10);

      for (let i = 1; i <= 32; i++) {
        fs.writeFileSync(path.join(pre9BackupsDir, `crm-2026-05-${String(i).padStart(2, '0')}.db`), 'dummy');
      }
      pruneOldBackups(30);
      assert.equal(fs.readdirSync(pre9BackupsDir).some((f) => f.startsWith('crm-pre-item9')), true);
    } finally {
      closeDb();
      process.env.CRM_DB_PATH = prevDbEnv;
      process.env.CRM_BACKUPS_DIR = prevBackupsEnv;
      fs.rmSync(pre9Root, { recursive: true, force: true });
    }
  });
});
