import ExcelJS from 'exceljs';
import { formatDDMMYYYY, todayISO } from './format.ts';
import type {
  AgeingReport,
  CustomerAgeingRow,
  GstSummaryReport,
  MonthlyPnLReport,
  VendorAgeingRow,
} from './reports.ts';

const INR_NUM_FMT = '₹#,##,##0.00;-₹#,##,##0.00;₹0.00';

function styleHeaderRow(row: ExcelJS.Row) {
  row.font = { bold: true };
  row.eachCell((cell) => {
    cell.fill = {
      type: 'pattern',
      pattern: 'solid',
      fgColor: { argb: 'FFF1F5F9' },
    };
    cell.border = {
      bottom: { style: 'thin', color: { argb: 'FFCBD5E1' } },
    };
  });
}

function styleTotalRow(row: ExcelJS.Row) {
  row.font = { bold: true };
  row.eachCell((cell) => {
    cell.fill = {
      type: 'pattern',
      pattern: 'solid',
      fgColor: { argb: 'FFF8FAFC' },
    };
    cell.border = {
      top: { style: 'thin', color: { argb: 'FF94A3B8' } },
      bottom: { style: 'double', color: { argb: 'FF94A3B8' } },
    };
  });
}

function formatCurrencyCells(row: ExcelJS.Row, colIndices: number[]) {
  for (const idx of colIndices) {
    const cell = row.getCell(idx);
    cell.numFmt = INR_NUM_FMT;
    cell.alignment = { horizontal: 'right' };
  }
}

function triggerXlsxDownload(buffer: ArrayBuffer | Uint8Array, filename: string) {
  const bytes = buffer instanceof Uint8Array ? new Uint8Array(buffer) : new Uint8Array(buffer);
  const blob = new Blob([bytes], {
    type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export async function buildMonthlyPnLWorkbook(
  report: MonthlyPnLReport,
  businessName = 'Balaji Enterprises'
): Promise<Uint8Array> {
  const wb = new ExcelJS.Workbook();
  wb.creator = businessName;
  const ws = wb.addWorksheet('Monthly P&L');

  ws.columns = [
    { width: 20 },
    { width: 12 },
    { width: 22 },
    { width: 14 },
    { width: 24 },
    { width: 22 },
  ];

  ws.addRow([`${businessName} — Monthly Profit & Loss (P&L)`]).font = { bold: true, size: 13 };
  ws.addRow([`Period: ${report.periodLabel}`, '', `Generated: ${formatDDMMYYYY(todayISO())}`]);
  ws.addRow([
    'Calculation: Pre-GST Sales (active non-Quote jobs) minus Pre-GST Purchases (active bills). Soft-deleted records excluded.',
  ]);
  ws.addRow([]);

  const header = ws.addRow([
    'Month',
    'Jobs',
    'Sales (Before GST)',
    'Bills',
    'Purchases (Before GST)',
    'Gross Profit',
  ]);
  styleHeaderRow(header);

  for (const r of report.rows) {
    const row = ws.addRow([
      r.label,
      r.jobCount,
      r.salesBeforeGst,
      r.purchaseCount,
      r.purchasesBeforeGst,
      r.grossProfit,
    ]);
    formatCurrencyCells(row, [3, 5, 6]);
  }

  const totalRow = ws.addRow([
    'Total',
    report.totalJobs,
    report.totalSalesBeforeGst,
    report.totalPurchases,
    report.totalPurchasesBeforeGst,
    report.totalGrossProfit,
  ]);
  styleTotalRow(totalRow);
  formatCurrencyCells(totalRow, [3, 5, 6]);

  const raw = await wb.xlsx.writeBuffer();
  return new Uint8Array(raw as ArrayBuffer);
}

export async function exportMonthlyPnLExcel(report: MonthlyPnLReport, businessName?: string) {
  const bytes = await buildMonthlyPnLWorkbook(report, businessName);
  triggerXlsxDownload(bytes, `monthly_pnl_${report.periodKey}_${formatDDMMYYYY(todayISO())}.xlsx`);
}

export async function buildGstSummaryWorkbook(
  report: GstSummaryReport,
  businessName = 'Balaji Enterprises'
): Promise<Uint8Array> {
  const wb = new ExcelJS.Workbook();
  wb.creator = businessName;
  const ws = wb.addWorksheet('GST Summary');

  ws.columns = [{ width: 38 }, { width: 24 }, { width: 30 }];

  ws.addRow([`${businessName} — GST Summary (${report.monthLabel})`]).font = { bold: true, size: 13 };
  ws.addRow(['Notice: Summary for reference, not a GST return']).font = { bold: true, color: { argb: 'FFB45309' } };
  ws.addRow([`Month: ${report.monthLabel}`, `Generated: ${formatDDMMYYYY(todayISO())}`]);
  ws.addRow([
    'Calculation: Active non-Quote jobs (CGST+SGST for intra-state, IGST for inter-state) minus GST paid on active purchase bills. Soft-deleted records excluded.',
  ]);
  ws.addRow([]);

  const header = ws.addRow(['Particulars', 'Amount (INR)', 'Notes']);
  styleHeaderRow(header);

  const items: Array<[string, number, string]> = [
    ['Taxable Sales (Before GST)', report.salesBeforeGst, `${report.jobCount} active non-Quote job(s)`],
    ['CGST Collected on Sales', report.cgstCollected, 'Intra-state (50% of GST)'],
    ['SGST Collected on Sales', report.sgstCollected, 'Intra-state (50% of GST)'],
    ['IGST Collected on Sales', report.igstCollected, 'Inter-state'],
    ['Total GST Collected on Sales', report.totalGstCollected, 'CGST + SGST + IGST'],
    ['Taxable Purchases (Before GST)', report.purchasesBeforeGst, `${report.purchaseCount} active purchase bill(s)`],
    ['GST Paid on Purchases', report.gstPaidOnPurchases, 'Input GST on active bills'],
    [
      'Net GST Difference (Collected - Paid)',
      report.netGstDifference,
      report.netGstDifference >= 0 ? 'Net output exceeds input' : 'Input exceeds output',
    ],
  ];

  items.forEach(([label, val, note], idx) => {
    const row = ws.addRow([label, val, note]);
    formatCurrencyCells(row, [2]);
    if (idx === 4 || idx === 7) {
      styleTotalRow(row);
      formatCurrencyCells(row, [2]);
    }
  });

  const raw = await wb.xlsx.writeBuffer();
  return new Uint8Array(raw as ArrayBuffer);
}

export async function exportGstSummaryExcel(report: GstSummaryReport, businessName?: string) {
  const bytes = await buildGstSummaryWorkbook(report, businessName);
  triggerXlsxDownload(bytes, `gst_summary_${report.month}_${formatDDMMYYYY(todayISO())}.xlsx`);
}

export async function buildCustomerAgeingWorkbook(
  report: AgeingReport<CustomerAgeingRow>,
  businessName = 'Balaji Enterprises'
): Promise<Uint8Array> {
  const wb = new ExcelJS.Workbook();
  wb.creator = businessName;
  const ws = wb.addWorksheet('Receivables Ageing');

  ws.columns = [
    { width: 32 },
    { width: 12 },
    { width: 18 },
    { width: 18 },
    { width: 18 },
    { width: 18 },
    { width: 20 },
  ];

  ws.addRow([`${businessName} — Customer Receivables Ageing`]).font = { bold: true, size: 13 };
  ws.addRow([`As on Date: ${formatDDMMYYYY(report.asOfDate)}`, '', `Generated: ${formatDDMMYYYY(todayISO())}`]);
  ws.addRow([
    'Calculation: Unpaid balance on active non-Quote jobs, aged from Delivery Date (or Job Date if blank). Soft-deleted records excluded.',
  ]);
  ws.addRow([]);

  const header = ws.addRow([
    'Customer',
    'Unpaid Jobs',
    '0–30 Days',
    '31–60 Days',
    '61–90 Days',
    '90+ Days',
    'Total Due',
  ]);
  styleHeaderRow(header);

  for (const r of report.rows) {
    const row = ws.addRow([
      r.customerName,
      r.unpaidJobCount,
      r.bucket0to30,
      r.bucket31to60,
      r.bucket61to90,
      r.bucket90Plus,
      r.totalDue,
    ]);
    formatCurrencyCells(row, [3, 4, 5, 6, 7]);
  }

  const totalRow = ws.addRow([
    'Total',
    report.rows.reduce((s, r) => s + r.unpaidJobCount, 0),
    report.totals.bucket0to30,
    report.totals.bucket31to60,
    report.totals.bucket61to90,
    report.totals.bucket90Plus,
    report.totals.totalDue,
  ]);
  styleTotalRow(totalRow);
  formatCurrencyCells(totalRow, [3, 4, 5, 6, 7]);

  const raw = await wb.xlsx.writeBuffer();
  return new Uint8Array(raw as ArrayBuffer);
}

export async function exportCustomerAgeingExcel(
  report: AgeingReport<CustomerAgeingRow>,
  businessName?: string
) {
  const bytes = await buildCustomerAgeingWorkbook(report, businessName);
  triggerXlsxDownload(bytes, `customer_receivables_ageing_${formatDDMMYYYY(report.asOfDate)}.xlsx`);
}

export async function buildVendorAgeingWorkbook(
  report: AgeingReport<VendorAgeingRow>,
  businessName = 'Balaji Enterprises'
): Promise<Uint8Array> {
  const wb = new ExcelJS.Workbook();
  wb.creator = businessName;
  const ws = wb.addWorksheet('Payables Ageing');

  ws.columns = [
    { width: 32 },
    { width: 12 },
    { width: 18 },
    { width: 18 },
    { width: 18 },
    { width: 18 },
    { width: 20 },
  ];

  ws.addRow([`${businessName} — Vendor Payables Ageing`]).font = { bold: true, size: 13 };
  ws.addRow([`As on Date: ${formatDDMMYYYY(report.asOfDate)}`, '', `Generated: ${formatDDMMYYYY(todayISO())}`]);
  ws.addRow([
    'Calculation: Unpaid balance on active Unpaid purchase bills (Bill Total minus linked payments), aged from Bill Date. Soft-deleted records excluded.',
  ]);
  ws.addRow([]);

  const header = ws.addRow([
    'Vendor',
    'Unpaid Bills',
    '0–30 Days',
    '31–60 Days',
    '61–90 Days',
    '90+ Days',
    'Total Due',
  ]);
  styleHeaderRow(header);

  for (const r of report.rows) {
    const row = ws.addRow([
      r.vendorName,
      r.unpaidBillCount,
      r.bucket0to30,
      r.bucket31to60,
      r.bucket61to90,
      r.bucket90Plus,
      r.totalDue,
    ]);
    formatCurrencyCells(row, [3, 4, 5, 6, 7]);
  }

  const totalRow = ws.addRow([
    'Total',
    report.rows.reduce((s, r) => s + r.unpaidBillCount, 0),
    report.totals.bucket0to30,
    report.totals.bucket31to60,
    report.totals.bucket61to90,
    report.totals.bucket90Plus,
    report.totals.totalDue,
  ]);
  styleTotalRow(totalRow);
  formatCurrencyCells(totalRow, [3, 4, 5, 6, 7]);

  const raw = await wb.xlsx.writeBuffer();
  return new Uint8Array(raw as ArrayBuffer);
}

export async function exportVendorAgeingExcel(
  report: AgeingReport<VendorAgeingRow>,
  businessName?: string
) {
  const bytes = await buildVendorAgeingWorkbook(report, businessName);
  triggerXlsxDownload(bytes, `vendor_payables_ageing_${formatDDMMYYYY(report.asOfDate)}.xlsx`);
}
