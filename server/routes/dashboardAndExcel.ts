import ExcelJS from 'exceljs';
import express, { type Request } from 'express';
import fs from 'node:fs';
import path from 'node:path';
import { logImportAuditEntry, withAuditActor } from '../audit.ts';
import { requireAdmin, requireAuth } from '../auth.ts';
import { getBackupsDir, listBackups, runDailyBackup } from '../backup.ts';
import { getDb } from '../db.ts';
import { formatDDMMYYYY, nowIST, parseToIsoDate, todayISO } from '../utils/format.ts';

export const extraRouter = express.Router();
extraRouter.use(requireAuth);

const round2 = (n: number) => Math.round((n + Number.EPSILON) * 100) / 100;

function actorOf(req: Request) {
  return { id: req.user?.id ?? null, username: req.user?.username ?? 'system' };
}

function getImportDir(): string {
  return process.env.CRM_IMPORT_DIR
    ? path.resolve(process.env.CRM_IMPORT_DIR)
    : path.resolve(process.cwd(), 'import');
}

// ============================================================
// 1. DASHBOARD
// ============================================================
extraRouter.get('/dashboard', (req, res) => {
  const db = getDb();
  const today = todayISO();
  const month = String(req.query.month || 'all'); // YYYY-MM or 'all'
  const year = String(req.query.year || 'all'); // YYYY or 'all'
  const customerId = req.query.customerId && req.query.customerId !== 'all' ? Number(req.query.customerId) : null;
  const vendorId = req.query.vendorId && req.query.vendorId !== 'all' ? Number(req.query.vendorId) : null;

  const dateWhere = (col: string) => {
    if (month !== 'all') return { sql: ` AND substr(${col}, 1, 7) = ?`, params: [month] };
    if (year !== 'all') return { sql: ` AND substr(${col}, 1, 4) = ?`, params: [year] };
    return { sql: '', params: [] as any[] };
  };

  // Jobs
  const jDate = dateWhere('j.job_date');
  const jCustSql = customerId ? ' AND j.customer_id = ?' : '';
  const jParams = [...jDate.params, ...(customerId ? [customerId] : [])];

  const jobs = db
    .prepare(
      `SELECT j.*, c.name as customer_name
       FROM job_orders j
       JOIN customers c ON c.id = j.customer_id
       WHERE j.deleted_at IS NULL ${jDate.sql} ${jCustSql}`
    )
    .all(...jParams) as any[];

  const statusOrder = ['Quote', 'In Production', 'Ready', 'Delivered', 'Paid'];
  const jobsByStatus = statusOrder.map((st) => {
    const matching = jobs.filter((j) => j.status === st);
    return {
      status: st,
      count: matching.length,
      total: round2(matching.reduce((s, j) => s + (Number(j.total) || 0), 0)),
    };
  });

  // Receipts in period
  const rDate = dateWhere('r.receipt_date');
  const rCustSql = customerId ? ' AND r.customer_id = ?' : '';
  const rParams = [...rDate.params, ...(customerId ? [customerId] : [])];
  const periodReceipts = (
    db
      .prepare(`SELECT COALESCE(SUM(r.amount), 0) as s FROM customer_receipts r WHERE r.deleted_at IS NULL ${rDate.sql} ${rCustSql}`)
      .get(...rParams) as { s: number }
  ).s;

  // Purchases in period
  const pDate = dateWhere('p.purchase_date');
  const pVendSql = vendorId ? ' AND p.vendor_id = ?' : '';
  const pParams = [...pDate.params, ...(vendorId ? [vendorId] : [])];
  const purchases = db
    .prepare(
      `SELECT p.*, v.name as vendor_name
       FROM purchases p
       JOIN vendors v ON v.id = p.vendor_id
       WHERE p.deleted_at IS NULL ${pDate.sql} ${pVendSql}`
    )
    .all(...pParams) as any[];

  // Vendor payments in period
  const vpDate = dateWhere('vp.payment_date');
  const vpVendSql = vendorId ? ' AND vp.vendor_id = ?' : '';
  const vpParams = [...vpDate.params, ...(vendorId ? [vendorId] : [])];
  const periodVendorPayments = (
    db
      .prepare(`SELECT COALESCE(SUM(vp.amount), 0) as s FROM vendor_payments vp WHERE vp.deleted_at IS NULL ${vpDate.sql} ${vpVendSql}`)
      .get(...vpParams) as { s: number }
  ).s;

  // Overall Pending Receivables (respecting customerId filter)
  const recCustWhere = customerId ? ' AND c.id = ?' : '';
  const recList = db
    .prepare(
      `SELECT c.id, c.name,
        COALESCE((SELECT SUM(j.total) FROM job_orders j WHERE j.customer_id = c.id AND j.deleted_at IS NULL), 0) as billed,
        COALESCE((SELECT SUM(r.amount) FROM customer_receipts r WHERE r.customer_id = c.id AND r.deleted_at IS NULL), 0) as received
       FROM customers c
       WHERE c.deleted_at IS NULL ${recCustWhere}`
    )
    .all(...(customerId ? [customerId] : []))
    .map((r: any) => ({
      id: r.id,
      name: r.name,
      pending: Math.max(0, round2(r.billed - r.received)),
    }))
    .filter((r) => r.pending > 0)
    .sort((a, b) => b.pending - a.pending);

  const pendingReceivables = round2(recList.reduce((s, r) => s + r.pending, 0));

  // Overall Pending Payables (respecting vendorId filter)
  const payVendWhere = vendorId ? ' AND v.id = ?' : '';
  const payList = db
    .prepare(
      `SELECT v.id, v.name, v.opening_payable,
        COALESCE((SELECT SUM(p.total) FROM purchases p WHERE p.vendor_id = v.id AND p.deleted_at IS NULL), 0) as purchased,
        COALESCE((SELECT SUM(vp.amount) FROM vendor_payments vp WHERE vp.vendor_id = v.id AND vp.deleted_at IS NULL), 0) as paid
       FROM vendors v
       WHERE v.deleted_at IS NULL ${payVendWhere}`
    )
    .all(...(vendorId ? [vendorId] : []))
    .map((v: any) => ({
      id: v.id,
      name: v.name,
      pending: Math.max(0, round2(v.opening_payable + v.purchased - v.paid)),
    }))
    .filter((v) => v.pending > 0)
    .sort((a, b) => b.pending - a.pending);

  const pendingPayables = round2(payList.reduce((s, v) => s + v.pending, 0));

  // Today's follow-ups (and overdue pending follow-ups)
  const fCustSql = customerId ? ' AND f.customer_id = ?' : '';
  const todaysFollowUps = db
    .prepare(
      `SELECT f.*, c.name as customer_name, j.job_no
       FROM follow_ups f
       LEFT JOIN customers c ON c.id = f.customer_id
       LEFT JOIN job_orders j ON j.id = f.job_id
       WHERE f.deleted_at IS NULL AND f.status = 'Pending' AND f.due_date <= ? ${fCustSql}
       ORDER BY f.due_date ASC, f.id ASC`
    )
    .all(today, ...(customerId ? [customerId] : []));

  // Totals & GST & P&L
  const salesTaxable = round2(jobs.reduce((s, j) => s + (Number(j.amount) || 0), 0));
  const gstCollected = round2(jobs.reduce((s, j) => s + (Number(j.gst_amount) || 0), 0));
  const totalSales = round2(jobs.reduce((s, j) => s + (Number(j.total) || 0), 0));

  const purchasesTaxable = round2(purchases.reduce((s, p) => s + (Number(p.amount) || 0), 0));
  const gstPaid = round2(purchases.reduce((s, p) => s + (Number(p.gst_amount) || 0), 0));
  const totalPurchases = round2(purchases.reduce((s, p) => s + (Number(p.total) || 0), 0));

  const netGstPayable = round2(gstCollected - gstPaid);
  const netProfitLoss = round2(salesTaxable - purchasesTaxable);

  // Monthly Sales vs Purchases series (respecting customerId/vendorId/year)
  const allMonthRows = db
    .prepare(
      `SELECT DISTINCT substr(d, 1, 7) as m FROM (
        SELECT job_date as d FROM job_orders WHERE deleted_at IS NULL
        UNION SELECT purchase_date as d FROM purchases WHERE deleted_at IS NULL
      ) ORDER BY m ASC`
    )
    .all() as Array<{ m: string }>;

  const availableMonths = allMonthRows.map((r) => r.m).filter(Boolean);
  const availableYears = Array.from(new Set(availableMonths.map((m) => m.slice(0, 4)))).sort().reverse();

  const chartMonths = year !== 'all' ? availableMonths.filter((m) => m.startsWith(year)) : availableMonths;
  const monthlySeries = chartMonths.map((m) => {
    const jRow = db
      .prepare(
        `SELECT COALESCE(SUM(amount), 0) as taxable, COALESCE(SUM(gst_amount), 0) as gst, COALESCE(SUM(total), 0) as total
         FROM job_orders WHERE deleted_at IS NULL AND substr(job_date, 1, 7) = ? ${customerId ? 'AND customer_id = ?' : ''}`
      )
      .get(m, ...(customerId ? [customerId] : [])) as { taxable: number; gst: number; total: number };

    const pRow = db
      .prepare(
        `SELECT COALESCE(SUM(amount), 0) as taxable, COALESCE(SUM(gst_amount), 0) as gst, COALESCE(SUM(total), 0) as total
         FROM purchases WHERE deleted_at IS NULL AND substr(purchase_date, 1, 7) = ? ${vendorId ? 'AND vendor_id = ?' : ''}`
      )
      .get(m, ...(vendorId ? [vendorId] : [])) as { taxable: number; gst: number; total: number };

    return {
      month: m,
      sales: round2(jRow.total),
      purchases: round2(pRow.total),
      salesTaxable: round2(jRow.taxable),
      purchasesTaxable: round2(pRow.taxable),
      gstCollected: round2(jRow.gst),
      gstPaid: round2(pRow.gst),
      profitLoss: round2(jRow.taxable - pRow.taxable),
    };
  });

  res.json({
    summary: {
      totalJobs: jobs.length,
      totalSales,
      salesTaxable,
      gstCollected,
      totalPurchases,
      purchasesTaxable,
      gstPaid,
      netGstPayable,
      netProfitLoss,
      periodReceipts: round2(periodReceipts),
      periodVendorPayments: round2(periodVendorPayments),
      pendingReceivables,
      pendingPayables,
      todaysFollowUpCount: todaysFollowUps.length,
    },
    jobsByStatus,
    todaysFollowUps,
    pendingReceivablesList: recList.slice(0, 8),
    pendingPayablesList: payList.slice(0, 8),
    monthlySeries,
    availableMonths: [...availableMonths].reverse(),
    availableYears,
  });
});

// ============================================================
// 2. CSV / EXCEL EXPORT (ADMIN ONLY)
// ============================================================
const EXPORT_QUERIES: Record<string, { sheetName: string; sql: string }> = {
  customers: {
    sheetName: 'Customers',
    sql: 'SELECT id, name, contact_person, phone, email, address, gstin, credit_terms_days, status, notes, created_at, updated_at FROM customers WHERE deleted_at IS NULL ORDER BY id DESC',
  },
  job_orders: {
    sheetName: 'Job Orders',
    sql: `SELECT j.id, j.job_no, j.job_date, c.name as customer_name, j.description, j.product_type, j.size, j.material, j.quantity, j.rate, j.amount, j.gst_percent, j.gst_amount, j.total, j.delivery_date, j.status, j.notes
          FROM job_orders j JOIN customers c ON c.id = j.customer_id WHERE j.deleted_at IS NULL ORDER BY j.job_date DESC, j.id DESC`,
  },
  customer_receipts: {
    sheetName: 'Customer Receipts',
    sql: `SELECT r.id, r.receipt_no, r.receipt_date, j.job_no, c.name as customer_name, r.amount, r.mode, r.reference_no, r.notes
          FROM customer_receipts r JOIN job_orders j ON j.id = r.job_id JOIN customers c ON c.id = r.customer_id
          WHERE r.deleted_at IS NULL ORDER BY r.receipt_date DESC, r.id DESC`,
  },
  vendors: {
    sheetName: 'Vendors',
    sql: 'SELECT id, name, contact, phone, gstin, category, opening_payable, notes, created_at FROM vendors WHERE deleted_at IS NULL ORDER BY id DESC',
  },
  purchases: {
    sheetName: 'Purchases',
    sql: `SELECT p.id, p.purchase_date, v.name as vendor_name, p.item, p.category, p.quantity, p.rate, p.amount, p.gst_percent, p.gst_amount, p.total, p.bill_no, p.payment_status, p.notes
          FROM purchases p JOIN vendors v ON v.id = p.vendor_id WHERE p.deleted_at IS NULL ORDER BY p.purchase_date DESC, p.id DESC`,
  },
  vendor_payments: {
    sheetName: 'Vendor Payments',
    sql: `SELECT vp.id, vp.payment_date, v.name as vendor_name, p.bill_no, vp.amount, vp.mode, vp.reference_no, vp.notes
          FROM vendor_payments vp JOIN vendors v ON v.id = vp.vendor_id LEFT JOIN purchases p ON p.id = vp.purchase_id
          WHERE vp.deleted_at IS NULL ORDER BY vp.payment_date DESC, vp.id DESC`,
  },
  follow_ups: {
    sheetName: 'Follow-ups',
    sql: `SELECT f.id, f.due_date, f.title, c.name as customer_name, j.job_no, f.status, f.notes
          FROM follow_ups f LEFT JOIN customers c ON c.id = f.customer_id LEFT JOIN job_orders j ON j.id = f.job_id
          WHERE f.deleted_at IS NULL ORDER BY f.due_date ASC`,
  },
  audit_log: {
    sheetName: 'Audit Log',
    sql: 'SELECT id, timestamp, username, table_name, record_id, action, field_name, old_value, new_value, summary FROM audit_log ORDER BY id DESC',
  },
};

function csvEscape(val: unknown): string {
  const s = val === null || val === undefined ? '' : String(val);
  if (/[",\n\r]/.test(s)) {
    return `"${s.replace(/"/g, '""')}"`;
  }
  return s;
}

extraRouter.get('/export/:module', requireAdmin, async (req, res) => {
  const mod = String(req.params.module || '');
  const format = String(req.query.format || 'csv').toLowerCase() === 'xlsx' ? 'xlsx' : 'csv';
  const spec = EXPORT_QUERIES[mod];
  if (!spec) {
    return res.status(400).json({ error: 'Unknown export module.' });
  }

  const db = getDb();
  const rows = db.prepare(spec.sql).all() as Array<Record<string, unknown>>;
  const stamp = todayISO();

  if (format === 'csv') {
    const headers = rows.length > 0 ? Object.keys(rows[0]) : ['empty'];
    const lines = [
      headers.map(csvEscape).join(','),
      ...rows.map((r) => headers.map((h) => csvEscape(r[h])).join(',')),
    ];
    res.setHeader('Content-Type', 'text/csv; charset=utf-8');
    res.setHeader('Content-Disposition', `attachment; filename="murugan_${mod}_${stamp}.csv"`);
    return res.send('\uFEFF' + lines.join('\r\n'));
  }

  const wb = new ExcelJS.Workbook();
  wb.creator = 'Murugan Enterprise CRM';
  const ws = wb.addWorksheet(spec.sheetName);

  if (rows.length > 0) {
    const headers = Object.keys(rows[0]);
    ws.columns = headers.map((h) => ({ header: h, key: h, width: Math.max(14, h.length + 4) }));
    for (const r of rows) {
      ws.addRow(r);
    }
    ws.getRow(1).font = { bold: true };
  } else {
    ws.addRow(['No records']);
  }

  const buffer = await wb.xlsx.writeBuffer();
  res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
  res.setHeader('Content-Disposition', `attachment; filename="murugan_${mod}_${stamp}.xlsx"`);
  res.send(Buffer.from(buffer));
});

// ============================================================
// 3. EXCEL IMPORT FROM ./import/ (ADMIN ONLY)
// ============================================================
const CRM_TARGET_FIELDS = [
  { key: 'job_no', label: 'Job No.' },
  { key: 'job_date', label: 'Job Date' },
  { key: 'customer_name', label: 'Customer Name' },
  { key: 'description', label: 'Job Description' },
  { key: 'product_type', label: 'Product Type' },
  { key: 'size', label: 'Size' },
  { key: 'material', label: 'Paper / Material' },
  { key: 'quantity', label: 'Quantity' },
  { key: 'rate', label: 'Rate' },
  { key: 'amount', label: 'Amount (Taxable)' },
  { key: 'gst_percent', label: 'GST %' },
  { key: 'gst_amount', label: 'GST Amount' },
  { key: 'total', label: 'Total Amount' },
  { key: 'delivery_date', label: 'Delivery Date' },
  { key: 'status', label: 'Status' },
  { key: 'notes', label: 'Notes' },
] as const;

function guessTargetField(header: string): string {
  const h = header.toLowerCase().replace(/[^a-z0-9]/g, '');
  if (!h) return '';
  if (h.includes('jobno') || h === 'job' || h === 'srno' || h === 'orderno' || h === 'billno') return 'job_no';
  if (h.includes('delivery')) return 'delivery_date';
  if (h.includes('date')) return 'job_date';
  if (h.includes('customer') || h.includes('party') || h.includes('client')) return 'customer_name';
  if (h.includes('desc') || h.includes('particular') || h.includes('work') || h.includes('jobname')) return 'description';
  if (h.includes('product') || h.includes('type') || h.includes('category')) return 'product_type';
  if (h.includes('size') || h.includes('dimension')) return 'size';
  if (h.includes('paper') || h.includes('material') || h.includes('gsm') || h.includes('stock')) return 'material';
  if (h.includes('qty') || h.includes('quantity') || h.includes('pcs')) return 'quantity';
  if (h === 'rate' || h.includes('unitrate') || h.includes('price')) return 'rate';
  if (h.includes('gstamount') || h.includes('taxamount')) return 'gst_amount';
  if (h.includes('gst') || h.includes('tax')) return 'gst_percent';
  if (h.includes('total') || h.includes('grandtotal') || h.includes('netamount')) return 'total';
  if (h.includes('amount') || h.includes('value') || h.includes('taxable')) return 'amount';
  if (h.includes('status')) return 'status';
  if (h.includes('note') || h.includes('remark')) return 'notes';
  return '';
}

function cellText(val: ExcelJS.CellValue): string {
  if (val === null || val === undefined) return '';
  if (val instanceof Date) return val.toISOString().slice(0, 10);
  if (typeof val === 'object') {
    if ('result' in val && val.result !== undefined) return cellText(val.result as ExcelJS.CellValue);
    if ('text' in val && typeof val.text === 'string') return val.text.trim();
    if ('richText' in val && Array.isArray(val.richText)) {
      return val.richText.map((t) => t.text).join('').trim();
    }
  }
  return String(val).trim();
}

function readSheetRows(ws: ExcelJS.Worksheet): { headers: string[]; rows: Record<string, string>[] } {
  const headerRow = ws.getRow(1);
  const headers: string[] = [];
  headerRow.eachCell({ includeEmpty: false }, (cell, colNumber) => {
    const text = cellText(cell.value);
    if (text) headers[colNumber - 1] = text;
  });

  const cleanHeaders = headers.filter(Boolean);
  const rows: Record<string, string>[] = [];

  for (let r = 2; r <= ws.rowCount; r++) {
    const row = ws.getRow(r);
    const obj: Record<string, string> = {};
    let hasValue = false;
    headers.forEach((h, idx) => {
      if (!h) return;
      const v = cellText(row.getCell(idx + 1).value);
      if (v !== '') hasValue = true;
      obj[h] = v;
    });
    if (hasValue) rows.push(obj);
  }
  return { headers: cleanHeaders, rows };
}

function resolveImportFile(filename: string): string | null {
  const dir = getImportDir();
  const safeName = path.basename(filename);
  const full = path.resolve(dir, safeName);
  if (!full.startsWith(dir + path.sep) || !fs.existsSync(full)) return null;
  return full;
}

extraRouter.get('/import/inspect', requireAdmin, async (req, res) => {
  const dir = getImportDir();
  if (!fs.existsSync(dir)) {
    fs.mkdirSync(dir, { recursive: true });
  }
  const files = fs
    .readdirSync(dir)
    .filter((f) => /\.(xlsx|xls)$/i.test(f) && !f.startsWith('~$'))
    .sort();

  if (files.length === 0) {
    return res.json({
      importDir: dir,
      files: [],
      selectedFile: null,
      sheets: [],
      headers: [],
      proposedMapping: {},
      targetFields: CRM_TARGET_FIELDS,
      sampleRows: [],
    });
  }

  const requested = typeof req.query.file === 'string' && files.includes(req.query.file) ? req.query.file : files[0];
  const filePath = resolveImportFile(requested);
  if (!filePath) return res.status(404).json({ error: 'Import file not found.' });

  const wb = new ExcelJS.Workbook();
  await wb.xlsx.readFile(filePath);

  const sheets: Array<{ name: string; rowCount: number; headers: string[] }> = [];
  const allHeadersSet = new Set<string>();
  const sampleRows: Array<Record<string, string> & { __sheet: string }> = [];

  for (const ws of wb.worksheets) {
    const { headers, rows } = readSheetRows(ws);
    sheets.push({ name: ws.name, rowCount: rows.length, headers });
    for (const h of headers) allHeadersSet.add(h);
    if (sampleRows.length < 5) {
      for (const r of rows.slice(0, 5 - sampleRows.length)) {
        sampleRows.push({ __sheet: ws.name, ...r });
      }
    }
  }

  const headers = Array.from(allHeadersSet);
  const proposedMapping: Record<string, string> = {};
  for (const h of headers) {
    proposedMapping[h] = guessTargetField(h);
  }

  res.json({
    importDir: dir,
    files,
    selectedFile: requested,
    sheets,
    headers,
    proposedMapping,
    targetFields: CRM_TARGET_FIELDS,
    sampleRows,
  });
});

interface ParsedImportJob {
  sheet: string;
  rowNum: number;
  job_no: string;
  job_date: string;
  customer_name: string;
  description: string;
  product_type: string;
  size: string;
  material: string;
  quantity: number;
  rate: number;
  amount: number;
  gst_percent: number;
  gst_amount: number;
  total: number;
  delivery_date: string;
  status: string;
  notes: string;
  isDuplicate: boolean;
  duplicateReason?: string;
}

async function buildImportPreview(
  filePath: string,
  selectedSheets: string[],
  mapping: Record<string, string>
) {
  const wb = new ExcelJS.Workbook();
  await wb.xlsx.readFile(filePath);

  const reverseMap = new Map<string, string>();
  for (const [excelCol, targetField] of Object.entries(mapping)) {
    if (targetField) reverseMap.set(targetField, excelCol);
  }

  const db = getDb();
  const existingCustomers = db
    .prepare('SELECT id, name FROM customers WHERE deleted_at IS NULL')
    .all() as Array<{ id: number; name: string }>;
  const existingCustomerNames = new Set(existingCustomers.map((c) => c.name.trim().toLowerCase()));

  const existingJobs = db
    .prepare(
      `SELECT j.job_no, j.job_date, j.description, c.name as customer_name
       FROM job_orders j JOIN customers c ON c.id = j.customer_id`
    )
    .all() as Array<{ job_no: string; job_date: string; description: string; customer_name: string }>;

  const existingJobNos = new Set(existingJobs.map((j) => j.job_no.trim().toLowerCase()));
  const existingComposite = new Set(
    existingJobs.map(
      (j) =>
        `${j.job_date}|${j.customer_name.trim().toLowerCase()}|${j.description.trim().toLowerCase()}`
    )
  );

  const seenJobNos = new Set<string>();
  const seenComposite = new Set<string>();

  const validRows: ParsedImportJob[] = [];
  const duplicateRows: ParsedImportJob[] = [];
  const errorRows: Array<{ sheet: string; rowNum: number; error: string; raw: Record<string, string> }> = [];
  const newCustomersSet = new Set<string>();

  const getField = (raw: Record<string, string>, field: string) => {
    const col = reverseMap.get(field);
    return col ? (raw[col] ?? '').trim() : '';
  };

  let seq = 1;
  for (const ws of wb.worksheets) {
    if (selectedSheets.length > 0 && !selectedSheets.includes(ws.name)) continue;
    const { rows } = readSheetRows(ws);

    rows.forEach((raw, idx) => {
      const rowNum = idx + 2;
      const customerName = getField(raw, 'customer_name');
      const description = getField(raw, 'description');
      const rawDate = getField(raw, 'job_date');

      if (!customerName) {
        errorRows.push({ sheet: ws.name, rowNum, error: 'Missing Customer Name', raw });
        return;
      }
      if (!description) {
        errorRows.push({ sheet: ws.name, rowNum, error: 'Missing Job Description', raw });
        return;
      }

      const parsedDate = parseToIsoDate(rawDate || todayISO(), 'Job Date');
      if (parsedDate.error) {
        errorRows.push({ sheet: ws.name, rowNum, error: parsedDate.error, raw });
        return;
      }

      const rawDel = getField(raw, 'delivery_date');
      const parsedDel = rawDel ? parseToIsoDate(rawDel, 'Delivery Date') : { value: parsedDate.value };
      if (parsedDel.error) {
        errorRows.push({ sheet: ws.name, rowNum, error: parsedDel.error, raw });
        return;
      }

      const qty = Number(getField(raw, 'quantity') || '1') || 1;
      const rate = Number(getField(raw, 'rate') || '0') || 0;
      const rawAmount = Number(getField(raw, 'amount') || '');
      const amount = Number.isFinite(rawAmount) && getField(raw, 'amount') !== '' ? round2(rawAmount) : round2(qty * rate);
      const gstPct = Number(getField(raw, 'gst_percent') || '18');
      const safeGstPct = Number.isFinite(gstPct) ? gstPct : 18;
      const rawGstAmt = Number(getField(raw, 'gst_amount') || '');
      const gstAmount =
        Number.isFinite(rawGstAmt) && getField(raw, 'gst_amount') !== ''
          ? round2(rawGstAmt)
          : round2((amount * safeGstPct) / 100);
      const rawTotal = Number(getField(raw, 'total') || '');
      const total =
        Number.isFinite(rawTotal) && getField(raw, 'total') !== '' ? round2(rawTotal) : round2(amount + gstAmount);

      const rawJobNo = getField(raw, 'job_no');
      const jobNo = rawJobNo || `IMP-${parsedDate.value.slice(0, 4)}-${String(seq++).padStart(4, '0')}`;

      const prodRaw = getField(raw, 'product_type');
      const productType = ['Visiting Card', 'Box', 'Label', 'Foil Stamping', 'Other'].includes(prodRaw)
        ? prodRaw
        : 'Other';
      const statusRaw = getField(raw, 'status');
      const status = ['Quote', 'In Production', 'Ready', 'Delivered', 'Paid'].includes(statusRaw)
        ? statusRaw
        : 'Delivered';

      const compKey = `${parsedDate.value}|${customerName.toLowerCase()}|${description.toLowerCase()}`;
      const jobNoKey = jobNo.toLowerCase();

      let duplicateReason = '';
      if (existingJobNos.has(jobNoKey)) duplicateReason = `Job No ${jobNo} already exists in CRM`;
      else if (seenJobNos.has(jobNoKey)) duplicateReason = `Duplicate Job No ${jobNo} inside workbook`;
      else if (existingComposite.has(compKey)) duplicateReason = 'Matching Date + Customer + Description already in CRM';
      else if (seenComposite.has(compKey)) duplicateReason = 'Duplicate Date + Customer + Description inside workbook';

      seenJobNos.add(jobNoKey);
      seenComposite.add(compKey);

      if (!existingCustomerNames.has(customerName.toLowerCase())) {
        newCustomersSet.add(customerName);
      }

      const item: ParsedImportJob = {
        sheet: ws.name,
        rowNum,
        job_no: jobNo,
        job_date: parsedDate.value,
        customer_name: customerName,
        description,
        product_type: productType,
        size: getField(raw, 'size'),
        material: getField(raw, 'material'),
        quantity: qty,
        rate,
        amount,
        gst_percent: safeGstPct,
        gst_amount: gstAmount,
        total,
        delivery_date: parsedDel.value,
        status,
        notes: getField(raw, 'notes'),
        isDuplicate: Boolean(duplicateReason),
        duplicateReason: duplicateReason || undefined,
      };

      if (item.isDuplicate) duplicateRows.push(item);
      else validRows.push(item);
    });
  }

  return {
    validRows,
    duplicateRows,
    errorRows,
    newCustomers: Array.from(newCustomersSet),
  };
}

extraRouter.post('/import/preview', requireAdmin, async (req, res) => {
  const filename = typeof req.body?.filename === 'string' ? req.body.filename : '';
  const sheets = Array.isArray(req.body?.sheets) ? req.body.sheets.map(String) : [];
  const mapping = req.body?.mapping && typeof req.body.mapping === 'object' ? req.body.mapping : {};

  const filePath = resolveImportFile(filename);
  if (!filePath) return res.status(404).json({ error: 'Selected Excel file was not found in ./import/.' });

  const preview = await buildImportPreview(filePath, sheets, mapping);
  res.json(preview);
});

extraRouter.post('/import/commit', requireAdmin, async (req, res) => {
  const filename = typeof req.body?.filename === 'string' ? req.body.filename : '';
  const sheets = Array.isArray(req.body?.sheets) ? req.body.sheets.map(String) : [];
  const mapping = req.body?.mapping && typeof req.body.mapping === 'object' ? req.body.mapping : {};

  const filePath = resolveImportFile(filename);
  if (!filePath) return res.status(404).json({ error: 'Selected Excel file was not found in ./import/.' });

  const preview = await buildImportPreview(filePath, sheets, mapping);
  if (preview.validRows.length === 0) {
    return res.status(400).json({ error: 'No non-duplicate valid rows to import.' });
  }

  const db = getDb();
  const actor = actorOf(req);
  const now = nowIST();

  const summaryStats = withAuditActor(
    db,
    actor,
    () => {
      const custRows = db
        .prepare('SELECT id, name FROM customers WHERE deleted_at IS NULL')
        .all() as Array<{ id: number; name: string }>;
      const custMap = new Map(custRows.map((c) => [c.name.trim().toLowerCase(), c.id]));

      const insCust = db.prepare(
        `INSERT INTO customers (name, status, credit_terms_days, notes, created_at, updated_at)
         VALUES (?, 'Active', 30, 'Auto-created during Excel import', ?, ?)`
      );
      const insJob = db.prepare(
        `INSERT INTO job_orders (job_no, job_date, customer_id, description, product_type, size, material, quantity, rate, amount, gst_percent, gst_amount, total, delivery_date, status, notes, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
      );

      let createdCustomers = 0;
      let importedJobs = 0;

      for (const row of preview.validRows) {
        const key = row.customer_name.trim().toLowerCase();
        let custId = custMap.get(key);
        if (!custId) {
          const info = insCust.run(row.customer_name, now, now);
          custId = Number(info.lastInsertRowid);
          custMap.set(key, custId);
          createdCustomers++;
        }

        insJob.run(
          row.job_no,
          row.job_date,
          custId,
          row.description,
          row.product_type,
          row.size,
          row.material,
          row.quantity,
          row.rate,
          row.amount,
          row.gst_percent,
          row.gst_amount,
          row.total,
          row.delivery_date,
          row.status,
          row.notes,
          now,
          now
        );
        importedJobs++;
      }

      return {
        file: path.basename(filePath),
        importedJobs,
        createdCustomers,
        skippedDuplicates: preview.duplicateRows.length,
        errors: preview.errorRows.length,
      };
    },
    { suppressTriggers: true }
  );

  logImportAuditEntry(
    db,
    actor,
    `Imported ${summaryStats.importedJobs} jobs (${summaryStats.createdCustomers} new customers, ${summaryStats.skippedDuplicates} duplicates skipped) from ${summaryStats.file}`,
    summaryStats
  );

  res.status(201).json({ ok: true, ...summaryStats });
});

// ============================================================
// 4. BACKUPS (ADMIN ONLY)
// ============================================================
extraRouter.get('/backups', requireAdmin, (_req, res) => {
  res.json({
    backupsDir: getBackupsDir(),
    files: listBackups(),
  });
});

extraRouter.post('/backups/run', requireAdmin, async (_req, res) => {
  const db = getDb();
  const result = await runDailyBackup(db, { force: true, maxKeep: 30 });
  res.status(201).json({ ...result, files: listBackups() });
});

extraRouter.get('/backups/download/:filename', requireAdmin, (req, res) => {
  const safeName = path.basename(String(req.params.filename || ''));
  const dir = getBackupsDir();
  const fullPath = path.resolve(dir, safeName);
  if (!fullPath.startsWith(dir + path.sep) || !fs.existsSync(fullPath)) {
    return res.status(404).json({ error: 'Backup file not found.' });
  }
  res.download(fullPath, safeName);
});
