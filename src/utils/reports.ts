import type { BusinessSettings, Customer, Expense, ExpenseCategory, JobOrder, Purchase, Vendor } from '../types.ts';
import { resolveExpenseCategoryName } from './expenses.ts';
import { formatMonthLabel, isValidIndianStateCode } from './format.ts';
import { evaluatePurchaseAlert } from './vendorAlerts.ts';

const round2 = (n: number): number => Math.round((n + Number.EPSILON) * 100) / 100;

export type PnLPeriodMode = 'fy' | 'month';

export interface PnLMonthRow {
  month: string; // YYYY-MM
  label: string;
  jobCount: number;
  purchaseCount: number;
  expenseCount: number;
  salesBeforeGst: number;
  purchasesBeforeGst: number;
  grossProfit: number;
  operatingExpenses: number;
  netProfit: number;
}

export interface MonthlyPnLReport {
  mode: PnLPeriodMode;
  periodKey: string; // e.g. '2026-27' for FY or '2026-12' for month
  periodLabel: string;
  rows: PnLMonthRow[];
  totalSalesBeforeGst: number;
  totalPurchasesBeforeGst: number;
  totalGrossProfit: number;
  totalOperatingExpenses: number;
  totalNetProfit: number;
  totalJobs: number;
  totalPurchases: number;
  totalExpenses: number;
  hasData: boolean;
}

export interface MonthlyExpenseCategoryRow {
  categoryId: number;
  categoryName: string;
  includeInPnl: boolean;
  isHidden: boolean;
  entryCount: number;
  amountBeforeGst: number;
  gstAmount: number;
  total: number;
}

export interface MonthlyExpensesByCategoryReport {
  month: string; // YYYY-MM
  monthLabel: string;
  rows: MonthlyExpenseCategoryRow[];
  totalEntries: number;
  totalAmountBeforeGst: number;
  totalGstAmount: number;
  totalPaid: number;
  pnlIncludedTotal: number;
  hasData: boolean;
}

export interface GstSummaryReport {
  month: string; // YYYY-MM
  monthLabel: string;
  jobCount: number;
  purchaseCount: number;
  salesBeforeGst: number;
  cgstCollected: number;
  sgstCollected: number;
  igstCollected: number;
  totalGstCollected: number;
  purchasesBeforeGst: number;
  gstPaidOnPurchases: number;
  netGstDifference: number;
  ownStateCode: string;
  hasData: boolean;
}

export interface AgeingBuckets {
  bucket0to30: number;
  bucket31to60: number;
  bucket61to90: number;
  bucket90Plus: number;
  totalDue: number;
}

export interface CustomerAgeingRow extends AgeingBuckets {
  customerId: number;
  customerName: string;
  unpaidJobCount: number;
}

export interface VendorAgeingRow extends AgeingBuckets {
  vendorId: number;
  vendorName: string;
  unpaidBillCount: number;
  overdueBillCount: number;
}

export interface AgeingReport<T> {
  asOfDate: string; // YYYY-MM-DD
  rows: T[];
  totals: AgeingBuckets;
}

/**
 * Returns Indian Financial Year key "YYYY-YY" (April to March) for an ISO date "YYYY-MM-DD".
 */
export function getFinancialYearForDate(isoDate: string): string {
  const year = Number(isoDate.slice(0, 4));
  const month = Number(isoDate.slice(5, 7));
  if (!Number.isFinite(year) || !Number.isFinite(month)) return '';
  const startYear = month >= 4 ? year : year - 1;
  const endYY = String((startYear + 1) % 100).padStart(2, '0');
  return `${startYear}-${endYY}`;
}

export function formatFinancialYearLabel(fyKey: string): string {
  const m = fyKey.match(/^(\d{4})-(\d{2})$/);
  if (!m) return fyKey;
  const startYear = Number(m[1]);
  const endYear = startYear + 1;
  return `FY ${fyKey} (Apr ${startYear} – Mar ${endYear})`;
}

export function getMonthsInFinancialYear(fyKey: string): string[] {
  const m = fyKey.match(/^(\d{4})-(\d{2})$/);
  if (!m) return [];
  const startYear = Number(m[1]);
  const months: string[] = [];
  for (let i = 0; i < 12; i++) {
    const monthNum = ((3 + i) % 12) + 1; // 4..12 then 1..3
    const year = monthNum >= 4 ? startYear : startYear + 1;
    months.push(`${year}-${String(monthNum).padStart(2, '0')}`);
  }
  return months;
}

export function diffDaysISO(fromIso: string, toIso: string): number {
  const m1 = String(fromIso || '').match(/^(\d{4})-(\d{2})-(\d{2})/);
  const m2 = String(toIso || '').match(/^(\d{4})-(\d{2})-(\d{2})/);
  if (!m1 || !m2) return 0;
  const utc1 = Date.UTC(Number(m1[1]), Number(m1[2]) - 1, Number(m1[3]));
  const utc2 = Date.UTC(Number(m2[1]), Number(m2[2]) - 1, Number(m2[3]));
  return Math.floor((utc2 - utc1) / 86400000);
}

function emptyBuckets(): AgeingBuckets {
  return {
    bucket0to30: 0,
    bucket31to60: 0,
    bucket61to90: 0,
    bucket90Plus: 0,
    totalDue: 0,
  };
}

function addToBucket(target: AgeingBuckets, days: number, amount: number): void {
  if (days <= 30) {
    target.bucket0to30 = round2(target.bucket0to30 + amount);
  } else if (days <= 60) {
    target.bucket31to60 = round2(target.bucket31to60 + amount);
  } else if (days <= 90) {
    target.bucket61to90 = round2(target.bucket61to90 + amount);
  } else {
    target.bucket90Plus = round2(target.bucket90Plus + amount);
  }
  target.totalDue = round2(target.totalDue + amount);
}

export function getAvailablePeriods(
  jobs: JobOrder[],
  purchases: Purchase[],
  customers: Customer[],
  vendors: Vendor[],
  referenceIsoDate: string,
  expenses: Expense[] = []
): { months: string[]; financialYears: string[] } {
  const activeCustomerIds = new Set(customers.map((c) => c.id));
  const activeVendorIds = new Set(vendors.map((v) => v.id));

  const monthSet = new Set<string>();
  const fySet = new Set<string>();

  const refMonth = referenceIsoDate.slice(0, 7);
  if (/^\d{4}-\d{2}$/.test(refMonth)) monthSet.add(refMonth);
  const refFy = getFinancialYearForDate(referenceIsoDate);
  if (refFy) fySet.add(refFy);

  for (const j of jobs) {
    if (j.status === 'Quote') continue;
    if (customers.length > 0 && !activeCustomerIds.has(j.customer_id)) continue;
    const ym = String(j.job_date || '').slice(0, 7);
    if (/^\d{4}-\d{2}$/.test(ym)) {
      monthSet.add(ym);
      const fy = getFinancialYearForDate(j.job_date);
      if (fy) fySet.add(fy);
    }
  }

  for (const p of purchases) {
    if (vendors.length > 0 && !activeVendorIds.has(p.vendor_id)) continue;
    const ym = String(p.purchase_date || '').slice(0, 7);
    if (/^\d{4}-\d{2}$/.test(ym)) {
      monthSet.add(ym);
      const fy = getFinancialYearForDate(p.purchase_date);
      if (fy) fySet.add(fy);
    }
  }

  for (const e of expenses) {
    if ((e as any).deleted_at) continue;
    const ym = String(e.expense_date || '').slice(0, 7);
    if (/^\d{4}-\d{2}$/.test(ym)) {
      monthSet.add(ym);
      const fy = getFinancialYearForDate(e.expense_date);
      if (fy) fySet.add(fy);
    }
  }

  return {
    months: Array.from(monthSet).sort().reverse(),
    financialYears: Array.from(fySet).sort().reverse(),
  };
}

export function computeMonthlyPnL(params: {
  jobs: JobOrder[];
  purchases: Purchase[];
  customers?: Customer[];
  vendors?: Vendor[];
  expenses?: Expense[];
  expenseCategories?: ExpenseCategory[];
  mode: PnLPeriodMode;
  periodKey: string;
}): MonthlyPnLReport {
  const { jobs, purchases, customers, vendors, expenses = [], expenseCategories, mode, periodKey } = params;
  const activeCustomerIds = customers ? new Set(customers.map((c) => c.id)) : null;
  const activeVendorIds = vendors ? new Set(vendors.map((v) => v.id)) : null;
  const catMap = expenseCategories
    ? new Map<number, ExpenseCategory>(expenseCategories.map((c) => [c.id, c]))
    : null;

  const targetMonths = mode === 'fy' ? getMonthsInFinancialYear(periodKey) : [periodKey];
  const monthMap = new Map<string, PnLMonthRow>();

  for (const ym of targetMonths) {
    monthMap.set(ym, {
      month: ym,
      label: formatMonthLabel(ym),
      jobCount: 0,
      purchaseCount: 0,
      expenseCount: 0,
      salesBeforeGst: 0,
      purchasesBeforeGst: 0,
      grossProfit: 0,
      operatingExpenses: 0,
      netProfit: 0,
    });
  }

  for (const j of jobs) {
    if (j.status === 'Quote') continue;
    if (activeCustomerIds && !activeCustomerIds.has(j.customer_id)) continue;
    const ym = String(j.job_date || '').slice(0, 7);
    const bucket = monthMap.get(ym);
    if (!bucket) continue;
    bucket.jobCount += 1;
    bucket.salesBeforeGst = round2(bucket.salesBeforeGst + (Number(j.amount) || 0));
  }

  for (const p of purchases) {
    if (activeVendorIds && !activeVendorIds.has(p.vendor_id)) continue;
    const ym = String(p.purchase_date || '').slice(0, 7);
    const bucket = monthMap.get(ym);
    if (!bucket) continue;
    bucket.purchaseCount += 1;
    bucket.purchasesBeforeGst = round2(bucket.purchasesBeforeGst + (Number(p.amount) || 0));
  }

  for (const e of expenses) {
    if ((e as any).deleted_at) continue;
    const cat = catMap?.get(e.category_id);
    const includeInPnl = cat ? Boolean(cat.include_in_pnl) : e.category_include_in_pnl !== 0;
    if (!includeInPnl) continue;
    const ym = String(e.expense_date || '').slice(0, 7);
    const bucket = monthMap.get(ym);
    if (!bucket) continue;
    bucket.expenseCount += 1;
    bucket.operatingExpenses = round2(bucket.operatingExpenses + (Number(e.amount) || 0));
  }

  const rows: PnLMonthRow[] = [];
  let totalSalesBeforeGst = 0;
  let totalPurchasesBeforeGst = 0;
  let totalOperatingExpenses = 0;
  let totalJobs = 0;
  let totalPurchases = 0;
  let totalExpenses = 0;

  for (const row of monthMap.values()) {
    row.grossProfit = round2(row.salesBeforeGst - row.purchasesBeforeGst);
    row.netProfit = round2(row.grossProfit - row.operatingExpenses);
    rows.push(row);
    totalSalesBeforeGst = round2(totalSalesBeforeGst + row.salesBeforeGst);
    totalPurchasesBeforeGst = round2(totalPurchasesBeforeGst + row.purchasesBeforeGst);
    totalOperatingExpenses = round2(totalOperatingExpenses + row.operatingExpenses);
    totalJobs += row.jobCount;
    totalPurchases += row.purchaseCount;
    totalExpenses += row.expenseCount;
  }

  const totalGrossProfit = round2(totalSalesBeforeGst - totalPurchasesBeforeGst);
  const totalNetProfit = round2(totalGrossProfit - totalOperatingExpenses);
  const periodLabel = mode === 'fy' ? formatFinancialYearLabel(periodKey) : formatMonthLabel(periodKey);

  return {
    mode,
    periodKey,
    periodLabel,
    rows,
    totalSalesBeforeGst,
    totalPurchasesBeforeGst,
    totalGrossProfit,
    totalOperatingExpenses,
    totalNetProfit,
    totalJobs,
    totalPurchases,
    totalExpenses,
    hasData: totalJobs > 0 || totalPurchases > 0 || totalExpenses > 0,
  };
}

export function computeMonthlyExpensesByCategory(params: {
  expenses: Expense[];
  categories?: ExpenseCategory[];
  month: string; // YYYY-MM
}): MonthlyExpensesByCategoryReport {
  const { expenses, categories, month } = params;
  const catMap = categories ? new Map<number, ExpenseCategory>(categories.map((c) => [c.id, c])) : undefined;
  const grouped = new Map<number, MonthlyExpenseCategoryRow>();

  for (const e of expenses) {
    if ((e as any).deleted_at) continue;
    if (String(e.expense_date || '').slice(0, 7) !== month) continue;

    const amt = round2(Number(e.amount) || 0);
    const gst = round2(Number(e.gst_amount) || 0);
    const tot = round2(Number(e.total) || amt + gst);
    const cat = catMap?.get(e.category_id);
    const includeInPnl = cat ? Boolean(cat.include_in_pnl) : e.category_include_in_pnl !== 0;
    const isHidden = cat ? Boolean(cat.is_hidden) : Boolean(e.category_is_hidden);

    let row = grouped.get(e.category_id);
    if (!row) {
      row = {
        categoryId: e.category_id,
        categoryName: resolveExpenseCategoryName(e, catMap),
        includeInPnl,
        isHidden,
        entryCount: 0,
        amountBeforeGst: 0,
        gstAmount: 0,
        total: 0,
      };
      grouped.set(e.category_id, row);
    }

    row.entryCount += 1;
    row.amountBeforeGst = round2(row.amountBeforeGst + amt);
    row.gstAmount = round2(row.gstAmount + gst);
    row.total = round2(row.total + tot);
  }

  const rows = Array.from(grouped.values()).sort(
    (a, b) => b.amountBeforeGst - a.amountBeforeGst || a.categoryName.localeCompare(b.categoryName)
  );

  let totalEntries = 0;
  let totalAmountBeforeGst = 0;
  let totalGstAmount = 0;
  let totalPaid = 0;
  let pnlIncludedTotal = 0;

  for (const r of rows) {
    totalEntries += r.entryCount;
    totalAmountBeforeGst = round2(totalAmountBeforeGst + r.amountBeforeGst);
    totalGstAmount = round2(totalGstAmount + r.gstAmount);
    totalPaid = round2(totalPaid + r.total);
    if (r.includeInPnl) {
      pnlIncludedTotal = round2(pnlIncludedTotal + r.amountBeforeGst);
    }
  }

  return {
    month,
    monthLabel: formatMonthLabel(month),
    rows,
    totalEntries,
    totalAmountBeforeGst,
    totalGstAmount,
    totalPaid,
    pnlIncludedTotal,
    hasData: totalEntries > 0,
  };
}

function resolvePlaceOfSupply(job: JobOrder, customer: Customer | undefined): string {
  if (job.place_of_supply && isValidIndianStateCode(job.place_of_supply)) {
    return job.place_of_supply.trim();
  }
  const gstin = (customer?.gstin || job.customer_gstin || '').trim();
  if (gstin.length >= 2) {
    const prefix = gstin.slice(0, 2);
    if (isValidIndianStateCode(prefix)) {
      return prefix;
    }
  }
  return '27';
}

export function computeGstSummary(params: {
  jobs: JobOrder[];
  purchases: Purchase[];
  customers?: Customer[];
  vendors?: Vendor[];
  settings?: BusinessSettings | null;
  month: string; // YYYY-MM
}): GstSummaryReport {
  const { jobs, purchases, customers, vendors, settings, month } = params;
  const activeCustomerIds = customers ? new Set(customers.map((c) => c.id)) : null;
  const customerById = new Map<number, Customer>((customers || []).map((c) => [c.id, c]));
  const activeVendorIds = vendors ? new Set(vendors.map((v) => v.id)) : null;

  const ownStateCode = isValidIndianStateCode(settings?.state_code) ? settings!.state_code.trim() : '';

  let jobCount = 0;
  let salesBeforeGst = 0;
  let cgstCollected = 0;
  let sgstCollected = 0;
  let igstCollected = 0;

  for (const j of jobs) {
    if (j.status === 'Quote') continue;
    if (activeCustomerIds && !activeCustomerIds.has(j.customer_id)) continue;
    if (String(j.job_date || '').slice(0, 7) !== month) continue;

    jobCount += 1;
    salesBeforeGst = round2(salesBeforeGst + (Number(j.amount) || 0));

    const pos = resolvePlaceOfSupply(j, customerById.get(j.customer_id));
    const isIntraState = ownStateCode ? pos === ownStateCode : true;
    const gstAmt = round2(Number(j.gst_amount) || 0);

    if (isIntraState) {
      const cgst = round2(gstAmt / 2);
      const sgst = round2(gstAmt - cgst);
      cgstCollected = round2(cgstCollected + cgst);
      sgstCollected = round2(sgstCollected + sgst);
    } else {
      igstCollected = round2(igstCollected + gstAmt);
    }
  }

  let purchaseCount = 0;
  let purchasesBeforeGst = 0;
  let gstPaidOnPurchases = 0;

  for (const p of purchases) {
    if (activeVendorIds && !activeVendorIds.has(p.vendor_id)) continue;
    if (String(p.purchase_date || '').slice(0, 7) !== month) continue;

    purchaseCount += 1;
    purchasesBeforeGst = round2(purchasesBeforeGst + (Number(p.amount) || 0));
    gstPaidOnPurchases = round2(gstPaidOnPurchases + (Number(p.gst_amount) || 0));
  }

  const totalGstCollected = round2(cgstCollected + sgstCollected + igstCollected);
  const netGstDifference = round2(totalGstCollected - gstPaidOnPurchases);

  return {
    month,
    monthLabel: formatMonthLabel(month),
    jobCount,
    purchaseCount,
    salesBeforeGst,
    cgstCollected,
    sgstCollected,
    igstCollected,
    totalGstCollected,
    purchasesBeforeGst,
    gstPaidOnPurchases,
    netGstDifference,
    ownStateCode,
    hasData: jobCount > 0 || purchaseCount > 0,
  };
}

export function computeCustomerReceivablesAgeing(params: {
  jobs: JobOrder[];
  customers: Customer[];
  asOfDate: string; // YYYY-MM-DD
}): AgeingReport<CustomerAgeingRow> {
  const { jobs, customers, asOfDate } = params;
  const customerById = new Map<number, Customer>(customers.map((c) => [c.id, c]));
  const grouped = new Map<number, CustomerAgeingRow>();

  for (const j of jobs) {
    if (j.status === 'Quote') continue;
    const cust = customerById.get(j.customer_id);
    if (!cust) continue; // excludes soft-deleted customers

    const total = Number(j.total) || 0;
    const paid = Number(j.amount_paid) || 0;
    const due = j.balance_due !== undefined ? Math.max(0, round2(Number(j.balance_due))) : Math.max(0, round2(total - paid));
    if (due <= 0) continue;

    const refDate = (j.delivery_date || '').trim() || j.job_date;
    const days = diffDaysISO(refDate, asOfDate);

    let row = grouped.get(cust.id);
    if (!row) {
      row = {
        customerId: cust.id,
        customerName: cust.name,
        unpaidJobCount: 0,
        ...emptyBuckets(),
      };
      grouped.set(cust.id, row);
    }

    row.unpaidJobCount += 1;
    addToBucket(row, days, due);
  }

  const rows = Array.from(grouped.values()).sort((a, b) => b.totalDue - a.totalDue || a.customerName.localeCompare(b.customerName));
  const totals = emptyBuckets();
  for (const r of rows) {
    totals.bucket0to30 = round2(totals.bucket0to30 + r.bucket0to30);
    totals.bucket31to60 = round2(totals.bucket31to60 + r.bucket31to60);
    totals.bucket61to90 = round2(totals.bucket61to90 + r.bucket61to90);
    totals.bucket90Plus = round2(totals.bucket90Plus + r.bucket90Plus);
    totals.totalDue = round2(totals.totalDue + r.totalDue);
  }

  return { asOfDate, rows, totals };
}

export function computeVendorPayablesAgeing(params: {
  purchases: Purchase[];
  vendors: Vendor[];
  asOfDate: string; // YYYY-MM-DD
  settings?: Partial<BusinessSettings> | null;
}): AgeingReport<VendorAgeingRow> {
  const { purchases, vendors, asOfDate, settings } = params;
  const vendorById = new Map<number, Vendor>(vendors.map((v) => [v.id, v]));
  const grouped = new Map<number, VendorAgeingRow>();

  for (const p of purchases) {
    if ((p as any).deleted_at) continue;
    if (p.payment_status === 'Paid') continue;
    const vend = vendorById.get(p.vendor_id);
    if (!vend) continue; // excludes soft-deleted vendors

    const total = Number(p.total) || 0;
    const paidAgainstBill = Number(p.paid_against_bill) || 0;
    const unpaid = Math.max(0, round2(total - paidAgainstBill));
    if (unpaid <= 0) continue;

    const days = diffDaysISO(p.purchase_date, asOfDate);
    const alert = evaluatePurchaseAlert(p, settings, asOfDate);

    let row = grouped.get(vend.id);
    if (!row) {
      row = {
        vendorId: vend.id,
        vendorName: vend.name,
        unpaidBillCount: 0,
        overdueBillCount: 0,
        ...emptyBuckets(),
      };
      grouped.set(vend.id, row);
    }

    row.unpaidBillCount += 1;
    if (!alert.isPaidOrDeleted && alert.alertLevel === 'overdue') {
      row.overdueBillCount += 1;
    }
    addToBucket(row, days, unpaid);
  }

  const rows = Array.from(grouped.values()).sort((a, b) => b.totalDue - a.totalDue || a.vendorName.localeCompare(b.vendorName));
  const totals = emptyBuckets();
  for (const r of rows) {
    totals.bucket0to30 = round2(totals.bucket0to30 + r.bucket0to30);
    totals.bucket31to60 = round2(totals.bucket31to60 + r.bucket31to60);
    totals.bucket61to90 = round2(totals.bucket61to90 + r.bucket61to90);
    totals.bucket90Plus = round2(totals.bucket90Plus + r.bucket90Plus);
    totals.totalDue = round2(totals.totalDue + r.totalDue);
  }

  return { asOfDate, rows, totals };
}
