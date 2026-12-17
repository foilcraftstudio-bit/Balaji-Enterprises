import ExcelJS from 'exceljs';
import type { JobOrder, Purchase } from '../types.ts';
import { formatDDMMYYYY, formatINR, todayISO } from './format.ts';
import { computeJobsTotals, computePurchasesTotals, getPurchaseUnpaidBalance } from './listFilters.ts';

const INR_NUM_FMT = '₹#,##,##0.00;-₹#,##,##0.00;₹0.00';

function csvEscape(val: unknown): string {
  const s = val === null || val === undefined ? '' : String(val);
  if (/[",\n\r]/.test(s)) {
    return `"${s.replace(/"/g, '""')}"`;
  }
  return s;
}

function triggerDownload(blob: Blob, filename: string) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export function buildFilteredJobsCsv(jobs: JobOrder[]): string {
  const headers = [
    'Job No',
    'Invoice No',
    'Job Date',
    'Delivery Date',
    'Customer',
    'Description',
    'Product Type',
    'Size',
    'Material',
    'Quantity',
    'Rate',
    'Amount (Before GST)',
    'GST %',
    'GST Amount',
    'Grand Total',
    'Paid',
    'Balance Due',
    'Status',
    'Notes',
  ];

  const rows = jobs.map((j) => [
    j.job_no,
    j.invoice_no || '',
    formatDDMMYYYY(j.job_date),
    formatDDMMYYYY(j.delivery_date),
    j.customer_name || '',
    j.description,
    j.product_type,
    j.size,
    j.material,
    j.quantity,
    formatINR(j.rate),
    formatINR(j.amount),
    `${j.gst_percent}%`,
    formatINR(j.gst_amount),
    formatINR(j.total),
    formatINR(j.amount_paid || 0),
    formatINR(j.balance_due ?? Math.max(0, j.total - (j.amount_paid || 0))),
    j.status,
    j.notes || '',
  ]);

  const lines = [
    headers.map(csvEscape).join(','),
    ...rows.map((r) => r.map(csvEscape).join(',')),
  ];
  return '\uFEFF' + lines.join('\r\n');
}

export async function buildFilteredJobsWorkbook(jobs: JobOrder[]): Promise<Uint8Array> {
  const wb = new ExcelJS.Workbook();
  wb.creator = 'Murugan Enterprise CRM';
  const ws = wb.addWorksheet('Filtered Job Orders');

  ws.columns = [
    { width: 16 },
    { width: 16 },
    { width: 13 },
    { width: 13 },
    { width: 24 },
    { width: 30 },
    { width: 15 },
    { width: 12 },
    { width: 18 },
    { width: 10 },
    { width: 14 },
    { width: 18 },
    { width: 9 },
    { width: 16 },
    { width: 18 },
    { width: 16 },
    { width: 18 },
    { width: 15 },
    { width: 24 },
  ];

  const header = ws.addRow([
    'Job No',
    'Invoice No',
    'Job Date',
    'Delivery Date',
    'Customer',
    'Description',
    'Product Type',
    'Size',
    'Material',
    'Qty',
    'Rate',
    'Amount (Before GST)',
    'GST %',
    'GST Amount',
    'Grand Total',
    'Paid',
    'Balance Due',
    'Status',
    'Notes',
  ]);
  header.font = { bold: true };
  header.eachCell((cell) => {
    cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFF1F5F9' } };
  });

  for (const j of jobs) {
    const paid = Number(j.amount_paid) || 0;
    const due = j.balance_due !== undefined ? Math.max(0, Number(j.balance_due) || 0) : Math.max(0, j.total - paid);
    const row = ws.addRow([
      j.job_no,
      j.invoice_no || '',
      formatDDMMYYYY(j.job_date),
      formatDDMMYYYY(j.delivery_date),
      j.customer_name || '',
      j.description,
      j.product_type,
      j.size,
      j.material,
      Number(j.quantity) || 0,
      Number(j.rate) || 0,
      Number(j.amount) || 0,
      Number(j.gst_percent) || 0,
      Number(j.gst_amount) || 0,
      Number(j.total) || 0,
      paid,
      due,
      j.status,
      j.notes || '',
    ]);
    for (const idx of [11, 12, 14, 15, 16, 17]) {
      row.getCell(idx).numFmt = INR_NUM_FMT;
    }
  }

  const totals = computeJobsTotals(jobs);
  const totalRow = ws.addRow([
    `Total (${totals.count} jobs)`,
    '',
    '',
    '',
    '',
    '',
    '',
    '',
    '',
    '',
    '',
    totals.amountBeforeGst,
    '',
    totals.gstAmount,
    totals.grandTotal,
    '',
    totals.balanceDue,
    '',
    '',
  ]);
  totalRow.font = { bold: true };
  for (const idx of [12, 14, 15, 17]) {
    totalRow.getCell(idx).numFmt = INR_NUM_FMT;
  }

  const raw = await wb.xlsx.writeBuffer();
  return new Uint8Array(raw as ArrayBuffer);
}

export function exportFilteredJobsCsv(jobs: JobOrder[]) {
  const csv = buildFilteredJobsCsv(jobs);
  triggerDownload(
    new Blob([csv], { type: 'text/csv;charset=utf-8;' }),
    `job_orders_filtered_${formatDDMMYYYY(todayISO())}.csv`
  );
}

export async function exportFilteredJobsExcel(jobs: JobOrder[]) {
  const bytes = await buildFilteredJobsWorkbook(jobs);
  triggerDownload(
    new Blob([new Uint8Array(bytes)], {
      type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    }),
    `job_orders_filtered_${formatDDMMYYYY(todayISO())}.xlsx`
  );
}

export function buildFilteredPurchasesCsv(purchases: Purchase[]): string {
  const headers = [
    'Purchase Date',
    'Bill No',
    'Vendor',
    'Item',
    'Category',
    'Quantity',
    'Rate',
    'Amount (Before GST)',
    'GST %',
    'GST Amount',
    'Grand Total',
    'Paid Against Bill',
    'Unpaid Balance',
    'Status',
    'Notes',
  ];

  const rows = purchases.map((p) => [
    formatDDMMYYYY(p.purchase_date),
    p.bill_no || `#${p.id}`,
    p.vendor_name || '',
    p.item,
    p.category,
    p.quantity,
    formatINR(p.rate),
    formatINR(p.amount),
    `${p.gst_percent}%`,
    formatINR(p.gst_amount),
    formatINR(p.total),
    formatINR(p.paid_against_bill || 0),
    formatINR(getPurchaseUnpaidBalance(p)),
    p.payment_status,
    p.notes || '',
  ]);

  const lines = [
    headers.map(csvEscape).join(','),
    ...rows.map((r) => r.map(csvEscape).join(',')),
  ];
  return '\uFEFF' + lines.join('\r\n');
}

export async function buildFilteredPurchasesWorkbook(purchases: Purchase[]): Promise<Uint8Array> {
  const wb = new ExcelJS.Workbook();
  wb.creator = 'Murugan Enterprise CRM';
  const ws = wb.addWorksheet('Filtered Purchases');

  ws.columns = [
    { width: 14 },
    { width: 16 },
    { width: 24 },
    { width: 28 },
    { width: 14 },
    { width: 10 },
    { width: 14 },
    { width: 18 },
    { width: 9 },
    { width: 16 },
    { width: 18 },
    { width: 16 },
    { width: 18 },
    { width: 12 },
    { width: 24 },
  ];

  const header = ws.addRow([
    'Purchase Date',
    'Bill No',
    'Vendor',
    'Item',
    'Category',
    'Qty',
    'Rate',
    'Amount (Before GST)',
    'GST %',
    'GST Amount',
    'Grand Total',
    'Paid Against Bill',
    'Unpaid Balance',
    'Status',
    'Notes',
  ]);
  header.font = { bold: true };
  header.eachCell((cell) => {
    cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFF1F5F9' } };
  });

  for (const p of purchases) {
    const row = ws.addRow([
      formatDDMMYYYY(p.purchase_date),
      p.bill_no || `#${p.id}`,
      p.vendor_name || '',
      p.item,
      p.category,
      Number(p.quantity) || 0,
      Number(p.rate) || 0,
      Number(p.amount) || 0,
      Number(p.gst_percent) || 0,
      Number(p.gst_amount) || 0,
      Number(p.total) || 0,
      Number(p.paid_against_bill) || 0,
      getPurchaseUnpaidBalance(p),
      p.payment_status,
      p.notes || '',
    ]);
    for (const idx of [7, 8, 10, 11, 12, 13]) {
      row.getCell(idx).numFmt = INR_NUM_FMT;
    }
  }

  const totals = computePurchasesTotals(purchases);
  const totalRow = ws.addRow([
    `Total (${totals.count} bills)`,
    '',
    '',
    '',
    '',
    '',
    '',
    totals.amountBeforeGst,
    '',
    totals.gstAmount,
    totals.grandTotal,
    '',
    totals.unpaidBalance,
    '',
    '',
  ]);
  totalRow.font = { bold: true };
  for (const idx of [8, 10, 11, 13]) {
    totalRow.getCell(idx).numFmt = INR_NUM_FMT;
  }

  const raw = await wb.xlsx.writeBuffer();
  return new Uint8Array(raw as ArrayBuffer);
}

export function exportFilteredPurchasesCsv(purchases: Purchase[]) {
  const csv = buildFilteredPurchasesCsv(purchases);
  triggerDownload(
    new Blob([csv], { type: 'text/csv;charset=utf-8;' }),
    `purchases_filtered_${formatDDMMYYYY(todayISO())}.csv`
  );
}

export async function exportFilteredPurchasesExcel(purchases: Purchase[]) {
  const bytes = await buildFilteredPurchasesWorkbook(purchases);
  triggerDownload(
    new Blob([new Uint8Array(bytes)], {
      type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    }),
    `purchases_filtered_${formatDDMMYYYY(todayISO())}.xlsx`
  );
}
