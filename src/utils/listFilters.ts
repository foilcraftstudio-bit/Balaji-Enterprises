import type { BusinessSettings, Customer, JobOrder, Purchase, Vendor } from '../types.ts';
import { evaluatePurchaseAlert, type PurchaseAlertFilter } from './vendorAlerts.ts';

const round2 = (n: number): number => Math.round((n + Number.EPSILON) * 100) / 100;

export type DatePresetKey = 'today' | 'this_month' | 'last_month' | 'this_fy' | 'all_time';

export const DATE_PRESETS: Array<{ key: DatePresetKey; label: string }> = [
  { key: 'this_month', label: 'This month' },
  { key: 'last_month', label: 'Last month' },
  { key: 'this_fy', label: 'This financial year' },
  { key: 'all_time', label: 'All time' },
];

export const EXPENSE_DATE_PRESETS: Array<{ key: DatePresetKey; label: string }> = [
  { key: 'today', label: 'Today' },
  { key: 'this_month', label: 'This month' },
  { key: 'last_month', label: 'Last month' },
  { key: 'this_fy', label: 'This financial year' },
  { key: 'all_time', label: 'All time' },
];

export function getDatePresetRange(
  preset: DatePresetKey,
  referenceIsoDate: string
): { fromDate: string; toDate: string } {
  if (preset === 'all_time') {
    return { fromDate: '', toDate: '' };
  }

  const m = String(referenceIsoDate || '').match(/^(\d{4})-(\d{2})-(\d{2})/);
  if (!m) return { fromDate: '', toDate: '' };
  const year = Number(m[1]);
  const month = Number(m[2]);

  if (preset === 'today') {
    return { fromDate: referenceIsoDate, toDate: referenceIsoDate };
  }

  if (preset === 'this_month') {
    const lastDay = new Date(Date.UTC(year, month, 0)).getUTCDate();
    const ym = `${year}-${String(month).padStart(2, '0')}`;
    return {
      fromDate: `${ym}-01`,
      toDate: `${ym}-${String(lastDay).padStart(2, '0')}`,
    };
  }

  if (preset === 'last_month') {
    const prevYear = month === 1 ? year - 1 : year;
    const prevMonth = month === 1 ? 12 : month - 1;
    const lastDay = new Date(Date.UTC(prevYear, prevMonth, 0)).getUTCDate();
    const ym = `${prevYear}-${String(prevMonth).padStart(2, '0')}`;
    return {
      fromDate: `${ym}-01`,
      toDate: `${ym}-${String(lastDay).padStart(2, '0')}`,
    };
  }

  // this_fy: April to March
  const startYear = month >= 4 ? year : year - 1;
  return {
    fromDate: `${startYear}-04-01`,
    toDate: `${startYear + 1}-03-31`,
  };
}

export function detectDatePreset(
  fromDate: string,
  toDate: string,
  referenceIsoDate: string,
  presets: Array<{ key: DatePresetKey; label: string }> = DATE_PRESETS
): DatePresetKey | null {
  for (const p of presets) {
    const range = getDatePresetRange(p.key, referenceIsoDate);
    if (range.fromDate === fromDate && range.toDate === toDate) {
      return p.key;
    }
  }
  return null;
}

export type JobDateField = 'job_date' | 'delivery_date';

export interface JobFilterCriteria {
  search: string;
  dateField: JobDateField;
  fromDate: string;
  toDate: string;
  status: string; // 'all' or JobOrder['status']
  hideQuotes: boolean;
}

export interface JobFilteredTotals {
  count: number;
  amountBeforeGst: number;
  gstAmount: number;
  grandTotal: number;
  balanceDue: number;
}

export function filterJobs(
  jobs: JobOrder[],
  criteria: JobFilterCriteria,
  activeCustomers?: Customer[]
): JobOrder[] {
  const activeCustomerIds = activeCustomers ? new Set(activeCustomers.map((c) => c.id)) : null;
  const q = criteria.search.trim().toLowerCase();

  return jobs.filter((j) => {
    if (activeCustomerIds && !activeCustomerIds.has(j.customer_id)) return false;

    if (q) {
      const matchesQ =
        j.job_no.toLowerCase().includes(q) ||
        (j.customer_name || '').toLowerCase().includes(q) ||
        j.description.toLowerCase().includes(q) ||
        j.material.toLowerCase().includes(q);
      if (!matchesQ) return false;
    }

    if (criteria.hideQuotes && j.status === 'Quote') return false;

    if (criteria.status !== 'all' && j.status !== criteria.status) return false;

    const rawDate = criteria.dateField === 'delivery_date' ? j.delivery_date || j.job_date : j.job_date;
    const dateIso = String(rawDate || '').slice(0, 10);
    if (criteria.fromDate && (!dateIso || dateIso < criteria.fromDate)) return false;
    if (criteria.toDate && (!dateIso || dateIso > criteria.toDate)) return false;

    return true;
  });
}

export function computeJobsTotals(jobs: JobOrder[]): JobFilteredTotals {
  let amountBeforeGst = 0;
  let gstAmount = 0;
  let grandTotal = 0;
  let balanceDue = 0;

  for (const j of jobs) {
    amountBeforeGst = round2(amountBeforeGst + (Number(j.amount) || 0));
    gstAmount = round2(gstAmount + (Number(j.gst_amount) || 0));
    grandTotal = round2(grandTotal + (Number(j.total) || 0));
    const bal =
      j.balance_due !== undefined
        ? Math.max(0, Number(j.balance_due) || 0)
        : Math.max(0, round2((Number(j.total) || 0) - (Number(j.amount_paid) || 0)));
    balanceDue = round2(balanceDue + bal);
  }

  return {
    count: jobs.length,
    amountBeforeGst,
    gstAmount,
    grandTotal,
    balanceDue,
  };
}

export interface PurchaseFilterCriteria {
  fromDate: string;
  toDate: string;
  paymentStatus: 'all' | 'Paid' | 'Unpaid';
  alertFilter?: PurchaseAlertFilter;
  alertSettings?: Partial<BusinessSettings> | null;
  asOfDate?: string;
}

export interface PurchaseFilteredTotals {
  count: number;
  amountBeforeGst: number;
  gstAmount: number;
  grandTotal: number;
  unpaidBalance: number;
}

export function getPurchaseUnpaidBalance(p: Purchase): number {
  if (p.payment_status === 'Paid') return 0;
  const total = Number(p.total) || 0;
  const paidAgainstBill = Number(p.paid_against_bill) || 0;
  return Math.max(0, round2(total - paidAgainstBill));
}

export function filterPurchases(
  purchases: Purchase[],
  criteria: PurchaseFilterCriteria,
  activeVendors?: Vendor[]
): Purchase[] {
  const activeVendorIds = activeVendors ? new Set(activeVendors.map((v) => v.id)) : null;
  const alertFilter = criteria.alertFilter || 'all';

  return purchases.filter((p) => {
    if ((p as any).deleted_at) return false;
    if (activeVendorIds && !activeVendorIds.has(p.vendor_id)) return false;

    if (criteria.paymentStatus !== 'all' && p.payment_status !== criteria.paymentStatus) {
      return false;
    }

    if (alertFilter !== 'all') {
      const alert = evaluatePurchaseAlert(p, criteria.alertSettings, criteria.asOfDate);
      if (alert.isPaidOrDeleted || alert.alertLevel !== alertFilter) {
        return false;
      }
    }

    const dateIso = String(p.purchase_date || '').slice(0, 10);
    if (criteria.fromDate && (!dateIso || dateIso < criteria.fromDate)) return false;
    if (criteria.toDate && (!dateIso || dateIso > criteria.toDate)) return false;

    return true;
  });
}

export function computePurchasesTotals(purchases: Purchase[]): PurchaseFilteredTotals {
  let amountBeforeGst = 0;
  let gstAmount = 0;
  let grandTotal = 0;
  let unpaidBalance = 0;

  for (const p of purchases) {
    amountBeforeGst = round2(amountBeforeGst + (Number(p.amount) || 0));
    gstAmount = round2(gstAmount + (Number(p.gst_amount) || 0));
    grandTotal = round2(grandTotal + (Number(p.total) || 0));
    unpaidBalance = round2(unpaidBalance + getPurchaseUnpaidBalance(p));
  }

  return {
    count: purchases.length,
    amountBeforeGst,
    gstAmount,
    grandTotal,
    unpaidBalance,
  };
}
