import type { BusinessSettings, Purchase, Vendor } from '../types.ts';
import { todayISO } from './format.ts';

const round2 = (n: number): number => Math.round((n + Number.EPSILON) * 100) / 100;

export interface VendorAlertSettings {
  gst_bill_due_soon_days: number;
  gst_bill_overdue_days: number;
  non_gst_bill_due_soon_days: number;
  non_gst_bill_overdue_days: number;
  gst_credit_risk_days: number;
}

export const DEFAULT_VENDOR_ALERT_SETTINGS: VendorAlertSettings = {
  gst_bill_due_soon_days: 20,
  gst_bill_overdue_days: 30,
  non_gst_bill_due_soon_days: 150,
  non_gst_bill_overdue_days: 180,
  gst_credit_risk_days: 150,
};

export type VendorBillAlertLevel = 'none' | 'due_soon' | 'overdue';
export type PurchaseAlertFilter = 'all' | 'due_soon' | 'overdue';

export interface PurchaseAlertEvaluation {
  isPaidOrDeleted: boolean;
  isGstBill: boolean;
  daysSinceBill: number;
  unpaidBalance: number;
  alertLevel: VendorBillAlertLevel;
  gstCreditAtRisk: boolean;
}

export interface VendorAlertsSummary {
  asOfDate: string;
  dueSoonCount: number;
  dueSoonBalance: number;
  overdueCount: number;
  overdueBalance: number;
  creditRiskCount: number;
}

function positiveIntOrDefault(val: unknown, fallback: number): number {
  const n = Number(val);
  return Number.isFinite(n) && Number.isInteger(n) && n >= 1 ? n : fallback;
}

export function resolveVendorAlertSettings(
  settings?: Partial<BusinessSettings> | null
): VendorAlertSettings {
  return {
    gst_bill_due_soon_days: positiveIntOrDefault(
      settings?.gst_bill_due_soon_days,
      DEFAULT_VENDOR_ALERT_SETTINGS.gst_bill_due_soon_days
    ),
    gst_bill_overdue_days: positiveIntOrDefault(
      settings?.gst_bill_overdue_days,
      DEFAULT_VENDOR_ALERT_SETTINGS.gst_bill_overdue_days
    ),
    non_gst_bill_due_soon_days: positiveIntOrDefault(
      settings?.non_gst_bill_due_soon_days,
      DEFAULT_VENDOR_ALERT_SETTINGS.non_gst_bill_due_soon_days
    ),
    non_gst_bill_overdue_days: positiveIntOrDefault(
      settings?.non_gst_bill_overdue_days,
      DEFAULT_VENDOR_ALERT_SETTINGS.non_gst_bill_overdue_days
    ),
    gst_credit_risk_days: positiveIntOrDefault(
      settings?.gst_credit_risk_days,
      DEFAULT_VENDOR_ALERT_SETTINGS.gst_credit_risk_days
    ),
  };
}

function diffDaysUtcISO(fromIso: string, toIso: string): number {
  const m1 = String(fromIso || '').match(/^(\d{4})-(\d{2})-(\d{2})/);
  const m2 = String(toIso || '').match(/^(\d{4})-(\d{2})-(\d{2})/);
  if (!m1 || !m2) return 0;
  const utc1 = Date.UTC(Number(m1[1]), Number(m1[2]) - 1, Number(m1[3]));
  const utc2 = Date.UTC(Number(m2[1]), Number(m2[2]) - 1, Number(m2[3]));
  return Math.floor((utc2 - utc1) / 86400000);
}

/**
 * Computes remaining unpaid balance on a purchase bill.
 * Paid or soft-deleted bills always have 0 alertable balance.
 */
export function getPurchaseRemainingBalance(purchase: Purchase): number {
  if ((purchase as any).deleted_at) return 0;
  if (purchase.payment_status === 'Paid') return 0;
  const total = Number(purchase.total) || 0;
  const paidAgainstBill = Number(purchase.paid_against_bill) || 0;
  return Math.max(0, round2(total - paidAgainstBill));
}

export function isGstPurchaseBill(purchase: Purchase): boolean {
  return (Number(purchase.gst_amount) || 0) > 0;
}

/**
 * Evaluates due-soon, overdue, and 180-day GST credit risk alerts for a purchase bill.
 */
export function evaluatePurchaseAlert(
  purchase: Purchase,
  settings?: Partial<BusinessSettings> | null,
  asOfDate: string = todayISO()
): PurchaseAlertEvaluation {
  const cfg = resolveVendorAlertSettings(settings);
  const daysSinceBill = Math.max(0, diffDaysUtcISO(purchase.purchase_date, asOfDate));
  const isGstBill = isGstPurchaseBill(purchase);
  const unpaidBalance = getPurchaseRemainingBalance(purchase);

  if (Boolean((purchase as any).deleted_at) || purchase.payment_status === 'Paid' || unpaidBalance <= 0) {
    return {
      isPaidOrDeleted: true,
      isGstBill,
      daysSinceBill,
      unpaidBalance: 0,
      alertLevel: 'none',
      gstCreditAtRisk: false,
    };
  }

  const dueSoonThreshold = isGstBill ? cfg.gst_bill_due_soon_days : cfg.non_gst_bill_due_soon_days;
  const overdueThreshold = isGstBill ? cfg.gst_bill_overdue_days : cfg.non_gst_bill_overdue_days;

  let alertLevel: VendorBillAlertLevel = 'none';
  if (daysSinceBill > overdueThreshold) {
    alertLevel = 'overdue';
  } else if (daysSinceBill > dueSoonThreshold) {
    alertLevel = 'due_soon';
  }

  const gstCreditAtRisk = isGstBill && daysSinceBill >= cfg.gst_credit_risk_days;

  return {
    isPaidOrDeleted: false,
    isGstBill,
    daysSinceBill,
    unpaidBalance,
    alertLevel,
    gstCreditAtRisk,
  };
}

export function summarizeVendorAlerts(params: {
  purchases: Purchase[];
  vendors?: Vendor[];
  settings?: Partial<BusinessSettings> | null;
  asOfDate?: string;
  vendorId?: number | null;
}): VendorAlertsSummary {
  const { purchases, vendors, settings, asOfDate = todayISO(), vendorId = null } = params;
  const activeVendorIds = vendors ? new Set(vendors.map((v) => v.id)) : null;

  let dueSoonCount = 0;
  let dueSoonBalance = 0;
  let overdueCount = 0;
  let overdueBalance = 0;
  let creditRiskCount = 0;

  for (const p of purchases) {
    if (activeVendorIds && !activeVendorIds.has(p.vendor_id)) continue;
    if (vendorId !== null && p.vendor_id !== vendorId) continue;

    const evalResult = evaluatePurchaseAlert(p, settings, asOfDate);
    if (evalResult.isPaidOrDeleted) continue;

    if (evalResult.alertLevel === 'due_soon') {
      dueSoonCount += 1;
      dueSoonBalance = round2(dueSoonBalance + evalResult.unpaidBalance);
    } else if (evalResult.alertLevel === 'overdue') {
      overdueCount += 1;
      overdueBalance = round2(overdueBalance + evalResult.unpaidBalance);
    }

    if (evalResult.gstCreditAtRisk) {
      creditRiskCount += 1;
    }
  }

  return {
    asOfDate,
    dueSoonCount,
    dueSoonBalance,
    overdueCount,
    overdueBalance,
    creditRiskCount,
  };
}
