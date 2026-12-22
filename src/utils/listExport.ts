import ExcelJS from 'exceljs';
import type { Expense, ExpenseCategory, JobOrder, Purchase, StockItem, StockType, StockUnit } from '../types.ts';
import { computeExpensesTotals, resolveExpenseCategoryName } from './expenses.ts';
import { formatDDMMYYYY, formatINR, todayISO } from './format.ts';
import { computeJobsTotals, computePurchasesTotals, getPurchaseUnpaidBalance } from './listFilters.ts';
import { evaluateStockItemStatus, resolveStockTypeName, resolveStockUnitName } from './stock.ts';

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

export function buildFilteredExpensesCsv(
  expenses: Expense[],
  categories?: ExpenseCategory[]
): string {
  const catMap = categories ? new Map<number, ExpenseCategory>(categories.map((c) => [c.id, c])) : undefined;
  const headers = [
    'Date',
    'Category',
    'Paid To',
    'Mode',
    'Amount (Before GST)',
    'GST Amount',
    'Total',
    'Recurring Template',
    'Notes',
  ];

  const rows = expenses.map((e) => [
    formatDDMMYYYY(e.expense_date),
    resolveExpenseCategoryName(e, catMap),
    e.paid_to || '',
    e.payment_mode,
    formatINR(e.amount),
    formatINR(e.gst_amount),
    formatINR(e.total),
    e.template_name || '',
    e.notes || '',
  ]);

  const lines = [
    headers.map(csvEscape).join(','),
    ...rows.map((r) => r.map(csvEscape).join(',')),
  ];
  return '\uFEFF' + lines.join('\r\n');
}

export async function buildFilteredExpensesWorkbook(
  expenses: Expense[],
  categories?: ExpenseCategory[]
): Promise<Uint8Array> {
  const catMap = categories ? new Map<number, ExpenseCategory>(categories.map((c) => [c.id, c])) : undefined;
  const wb = new ExcelJS.Workbook();
  wb.creator = 'Murugan Enterprise CRM';
  const ws = wb.addWorksheet('Filtered Expenses');

  ws.columns = [
    { width: 14 },
    { width: 28 },
    { width: 24 },
    { width: 12 },
    { width: 18 },
    { width: 16 },
    { width: 18 },
    { width: 22 },
    { width: 28 },
  ];

  const header = ws.addRow([
    'Date',
    'Category',
    'Paid To',
    'Mode',
    'Amount (Before GST)',
    'GST Amount',
    'Total',
    'Recurring Template',
    'Notes',
  ]);
  header.font = { bold: true };
  header.eachCell((cell) => {
    cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFF1F5F9' } };
  });

  for (const e of expenses) {
    const row = ws.addRow([
      formatDDMMYYYY(e.expense_date),
      resolveExpenseCategoryName(e, catMap),
      e.paid_to || '',
      e.payment_mode,
      Number(e.amount) || 0,
      Number(e.gst_amount) || 0,
      Number(e.total) || 0,
      e.template_name || '',
      e.notes || '',
    ]);
    for (const idx of [5, 6, 7]) {
      row.getCell(idx).numFmt = INR_NUM_FMT;
    }
  }

  const totals = computeExpensesTotals(expenses, categories);
  const totalRow = ws.addRow([
    `Total (${totals.count} entries)`,
    '',
    '',
    '',
    totals.amountBeforeGst,
    totals.gstAmount,
    totals.grandTotal,
    '',
    '',
  ]);
  totalRow.font = { bold: true };
  for (const idx of [5, 6, 7]) {
    totalRow.getCell(idx).numFmt = INR_NUM_FMT;
  }

  const raw = await wb.xlsx.writeBuffer();
  return new Uint8Array(raw as ArrayBuffer);
}

export function exportFilteredExpensesCsv(
  expenses: Expense[],
  categories?: ExpenseCategory[]
) {
  const csv = buildFilteredExpensesCsv(expenses, categories);
  triggerDownload(
    new Blob([csv], { type: 'text/csv;charset=utf-8;' }),
    `expenses_filtered_${formatDDMMYYYY(todayISO())}.csv`
  );
}

export async function exportFilteredExpensesExcel(
  expenses: Expense[],
  categories?: ExpenseCategory[]
) {
  const bytes = await buildFilteredExpensesWorkbook(expenses, categories);
  triggerDownload(
    new Blob([new Uint8Array(bytes)], {
      type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    }),
    `expenses_filtered_${formatDDMMYYYY(todayISO())}.xlsx`
  );
}

export function buildStockListCsv(
  items: StockItem[],
  types?: StockType[],
  units?: StockUnit[]
): string {
  const typeMap = types ? new Map<number, StockType>(types.map((t) => [t.id, t])) : undefined;
  const unitMap = units ? new Map<number, StockUnit>(units.map((u) => [u.id, u])) : undefined;

  const headers = [
    'Item Name',
    'Type',
    'Unit',
    'Current Stock',
    'Reorder Level',
    'Status',
    'Foil Colour',
    'Foil Width (mm)',
    'Roll Length (m)',
    'Location',
    'Notes',
  ];

  const rows = items.map((item) => {
    const ev = evaluateStockItemStatus(item);
    const statusText =
      ev.status === 'out_of_stock'
        ? 'Out of stock'
        : ev.status === 'low_stock'
          ? 'Low stock'
          : 'OK';
    const fullStatus = ev.needsReorderLevel ? `${statusText} (Set reorder level)` : statusText;
    return [
      item.name,
      resolveStockTypeName(item, typeMap),
      resolveStockUnitName(item, unitMap),
      ev.currentStock,
      ev.reorderLevel,
      fullStatus,
      item.foil_colour || '',
      item.foil_width_mm ?? '',
      item.foil_roll_length_m ?? '',
      item.location || '',
      item.notes || '',
    ];
  });

  const lines = [
    headers.map(csvEscape).join(','),
    ...rows.map((r) => r.map(csvEscape).join(',')),
  ];
  return '\uFEFF' + lines.join('\r\n');
}

export async function buildStockListWorkbook(
  items: StockItem[],
  types?: StockType[],
  units?: StockUnit[]
): Promise<Uint8Array> {
  const typeMap = types ? new Map<number, StockType>(types.map((t) => [t.id, t])) : undefined;
  const unitMap = units ? new Map<number, StockUnit>(units.map((u) => [u.id, u])) : undefined;

  const wb = new ExcelJS.Workbook();
  wb.creator = 'Murugan Enterprise CRM';
  const ws = wb.addWorksheet('Stock List');

  ws.columns = [
    { width: 28 },
    { width: 22 },
    { width: 12 },
    { width: 16 },
    { width: 16 },
    { width: 24 },
    { width: 14 },
    { width: 15 },
    { width: 15 },
    { width: 20 },
    { width: 26 },
  ];

  const header = ws.addRow([
    'Item Name',
    'Type',
    'Unit',
    'Current Stock',
    'Reorder Level',
    'Status',
    'Foil Colour',
    'Foil Width (mm)',
    'Roll Length (m)',
    'Location',
    'Notes',
  ]);
  header.font = { bold: true };
  header.eachCell((cell) => {
    cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFF1F5F9' } };
  });

  for (const item of items) {
    const ev = evaluateStockItemStatus(item);
    const statusText =
      ev.status === 'out_of_stock'
        ? 'Out of stock'
        : ev.status === 'low_stock'
          ? 'Low stock'
          : 'OK';
    const fullStatus = ev.needsReorderLevel ? `${statusText} (Set reorder level)` : statusText;
    ws.addRow([
      item.name,
      resolveStockTypeName(item, typeMap),
      resolveStockUnitName(item, unitMap),
      ev.currentStock,
      ev.reorderLevel,
      fullStatus,
      item.foil_colour || '',
      item.foil_width_mm ?? '',
      item.foil_roll_length_m ?? '',
      item.location || '',
      item.notes || '',
    ]);
  }

  const raw = await wb.xlsx.writeBuffer();
  return new Uint8Array(raw as ArrayBuffer);
}

export function exportStockListCsv(items: StockItem[], types?: StockType[], units?: StockUnit[]) {
  const csv = buildStockListCsv(items, types, units);
  triggerDownload(
    new Blob([csv], { type: 'text/csv;charset=utf-8;' }),
    `stock_list_${formatDDMMYYYY(todayISO())}.csv`
  );
}

export async function exportStockListExcel(items: StockItem[], types?: StockType[], units?: StockUnit[]) {
  const bytes = await buildStockListWorkbook(items, types, units);
  triggerDownload(
    new Blob([new Uint8Array(bytes)], {
      type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    }),
    `stock_list_${formatDDMMYYYY(todayISO())}.xlsx`
  );
}
