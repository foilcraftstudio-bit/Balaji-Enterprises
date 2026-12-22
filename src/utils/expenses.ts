import type { Expense, ExpenseCategory, ExpenseTemplate } from '../types.ts';
import { todayISO } from './format.ts';

const round2 = (n: number): number => Math.round((n + Number.EPSILON) * 100) / 100;

export const EXPENSE_PAYMENT_MODES = ['Cash', 'UPI', 'Bank', 'Cheque'] as const;

export const CATEGORY_NOTES: Record<string, string> = {
  'Foil Rolls':
    'Only foil bought WITHOUT a GST bill and paid on the spot goes here. Foil with a GST bill, or bought on credit, goes in Purchases.',
  'Salary and Wages':
    'For casual payments only. Regular staff salary will be tracked in the Staff module (coming later); do not enter it twice.',
};

export const GENERAL_EXPENSE_NOTE =
  'If you owe the vendor money later, record it in Purchases. Do not enter the same bill in both Purchases and Expenses.';

export interface ExpenseFilterCriteria {
  fromDate: string;
  toDate: string;
  categoryId: string; // 'all' or numeric string
  paymentMode: string; // 'all' or Cash/UPI/Bank/Cheque
}

export interface ExpenseCategorySubtotal {
  categoryId: number;
  categoryName: string;
  includeInPnl: boolean;
  isHidden: boolean;
  count: number;
  amountBeforeGst: number;
  gstAmount: number;
  total: number;
}

export interface ExpenseFilteredTotals {
  count: number;
  amountBeforeGst: number;
  gstAmount: number;
  grandTotal: number;
  byCategory: ExpenseCategorySubtotal[];
}

export interface DueExpenseTemplateItem {
  template: ExpenseTemplate;
  effectiveDueDate: string; // YYYY-MM-DD (clamped for 29/30/31 in shorter months)
  isOverdueInMonth: boolean;
  isDueToday: boolean;
}

export function resolveExpenseCategoryName(
  expense: Pick<Expense, 'category_id' | 'category_name'>,
  categoryMap?: Map<number, ExpenseCategory>
): string {
  return categoryMap?.get(expense.category_id)?.name || expense.category_name || `Category #${expense.category_id}`;
}

export function filterExpenses(
  expenses: Expense[],
  criteria: ExpenseFilterCriteria
): Expense[] {
  return expenses.filter((e) => {
    if ((e as any).deleted_at) return false;

    if (criteria.categoryId !== 'all' && String(e.category_id) !== String(criteria.categoryId)) {
      return false;
    }

    if (criteria.paymentMode !== 'all' && e.payment_mode !== criteria.paymentMode) {
      return false;
    }

    const dateIso = String(e.expense_date || '').slice(0, 10);
    if (criteria.fromDate && (!dateIso || dateIso < criteria.fromDate)) return false;
    if (criteria.toDate && (!dateIso || dateIso > criteria.toDate)) return false;

    return true;
  });
}

export function computeExpensesTotals(
  expenses: Expense[],
  categories?: ExpenseCategory[]
): ExpenseFilteredTotals {
  const catMap = categories ? new Map<number, ExpenseCategory>(categories.map((c) => [c.id, c])) : undefined;
  const byCat = new Map<number, ExpenseCategorySubtotal>();

  let amountBeforeGst = 0;
  let gstAmount = 0;
  let grandTotal = 0;

  for (const e of expenses) {
    if ((e as any).deleted_at) continue;
    const amt = round2(Number(e.amount) || 0);
    const gst = round2(Number(e.gst_amount) || 0);
    const tot = round2(Number(e.total) || amt + gst);

    amountBeforeGst = round2(amountBeforeGst + amt);
    gstAmount = round2(gstAmount + gst);
    grandTotal = round2(grandTotal + tot);

    const cat = catMap?.get(e.category_id);
    const existing = byCat.get(e.category_id);
    if (existing) {
      existing.count += 1;
      existing.amountBeforeGst = round2(existing.amountBeforeGst + amt);
      existing.gstAmount = round2(existing.gstAmount + gst);
      existing.total = round2(existing.total + tot);
    } else {
      byCat.set(e.category_id, {
        categoryId: e.category_id,
        categoryName: resolveExpenseCategoryName(e, catMap),
        includeInPnl: cat ? Boolean(cat.include_in_pnl) : e.category_include_in_pnl !== 0,
        isHidden: cat ? Boolean(cat.is_hidden) : Boolean(e.category_is_hidden),
        count: 1,
        amountBeforeGst: amt,
        gstAmount: gst,
        total: tot,
      });
    }
  }

  const byCategory = Array.from(byCat.values()).sort(
    (a, b) => b.total - a.total || a.categoryName.localeCompare(b.categoryName)
  );

  return {
    count: expenses.filter((e) => !(e as any).deleted_at).length,
    amountBeforeGst,
    gstAmount,
    grandTotal,
    byCategory,
  };
}

/**
 * Returns YYYY-MM-DD in the given month ("YYYY-MM"), clamping day 29/30/31 to the month's last day.
 */
export function getEffectiveDueDateForMonth(dueDay: number, monthYm: string): string {
  const m = String(monthYm || '').match(/^(\d{4})-(\d{2})$/);
  if (!m) return '';
  const year = Number(m[1]);
  const month = Number(m[2]);
  const lastDayOfMonth = new Date(Date.UTC(year, month, 0)).getUTCDate();
  const clampedDay = Math.min(Math.max(1, Math.trunc(Number(dueDay) || 1)), lastDayOfMonth);
  return `${monthYm}-${String(clampedDay).padStart(2, '0')}`;
}

/**
 * Lists active (non-paused, non-deleted) recurring templates that have not yet been recorded
 * in the month of `asOfDate` (either directly via template_id or manually in the same category).
 */
export function getDueTemplatesForMonth(params: {
  templates: ExpenseTemplate[];
  expenses: Expense[];
  asOfDate?: string;
}): DueExpenseTemplateItem[] {
  const { templates, expenses, asOfDate = todayISO() } = params;
  const currentMonth = String(asOfDate || '').slice(0, 7);
  if (!/^\d{4}-\d{2}$/.test(currentMonth)) return [];

  const recordedTemplateIds = new Set<number>();
  const recordedCategoryIds = new Set<number>();

  for (const e of expenses) {
    if ((e as any).deleted_at) continue;
    if (String(e.expense_date || '').slice(0, 7) !== currentMonth) continue;
    if (e.template_id !== null && e.template_id !== undefined) {
      recordedTemplateIds.add(e.template_id);
    }
    recordedCategoryIds.add(e.category_id);
  }

  const dueItems: DueExpenseTemplateItem[] = [];
  for (const tpl of templates) {
    if ((tpl as any).deleted_at) continue;
    if (tpl.is_paused) continue;
    if (recordedTemplateIds.has(tpl.id) || recordedCategoryIds.has(tpl.category_id)) {
      continue;
    }

    const effectiveDueDate = getEffectiveDueDateForMonth(tpl.due_day, currentMonth);
    dueItems.push({
      template: tpl,
      effectiveDueDate,
      isOverdueInMonth: Boolean(effectiveDueDate && effectiveDueDate < asOfDate),
      isDueToday: Boolean(effectiveDueDate && effectiveDueDate === asOfDate),
    });
  }

  return dueItems.sort(
    (a, b) =>
      a.effectiveDueDate.localeCompare(b.effectiveDueDate) || a.template.id - b.template.id
  );
}

export function summarizeCurrentMonthExpenses(params: {
  expenses: Expense[];
  templates: ExpenseTemplate[];
  asOfDate?: string;
}): {
  month: string;
  count: number;
  amountBeforeGst: number;
  totalSpent: number;
  dueTemplateCount: number;
} {
  const { expenses, templates, asOfDate = todayISO() } = params;
  const month = String(asOfDate || '').slice(0, 7);
  let count = 0;
  let amountBeforeGst = 0;
  let totalSpent = 0;

  for (const e of expenses) {
    if ((e as any).deleted_at) continue;
    if (String(e.expense_date || '').slice(0, 7) !== month) continue;
    count += 1;
    amountBeforeGst = round2(amountBeforeGst + (Number(e.amount) || 0));
    totalSpent = round2(totalSpent + (Number(e.total) || Number(e.amount) || 0));
  }

  const dueTemplates = getDueTemplatesForMonth({ templates, expenses, asOfDate });
  return {
    month,
    count,
    amountBeforeGst,
    totalSpent,
    dueTemplateCount: dueTemplates.length,
  };
}
