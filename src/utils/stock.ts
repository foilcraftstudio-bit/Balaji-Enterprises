import type { StockItem, StockMovement, StockType, StockUnit } from '../types.ts';

export const roundQty = (n: number): number => Math.round((n + Number.EPSILON) * 1000) / 1000;

export const STOCK_IN_SOURCES = [
  'Linked to a Purchase',
  'Linked to an Expense',
  'Opening stock',
] as const;

export const STOCK_OUT_REASONS = [
  'Used on a job',
  'Wastage or damage',
  'Other',
] as const;

export type StockStatusLevel = 'ok' | 'low_stock' | 'out_of_stock';
export type StockStatusFilter =
  | 'all'
  | 'low_or_out'
  | 'low_stock'
  | 'out_of_stock'
  | 'no_reorder'
  | 'ok';

export interface StockItemStatusEvaluation {
  currentStock: number;
  reorderLevel: number;
  status: StockStatusLevel;
  needsReorderLevel: boolean;
}

export interface StockFilterCriteria {
  typeId: string; // 'all' or numeric string
  statusFilter: StockStatusFilter;
  search: string;
}

export interface StockAlertsSummary {
  totalItems: number;
  lowOrOutCount: number;
  lowStockCount: number;
  outOfStockCount: number;
  noReorderLevelCount: number;
}

export interface StockLedgerEntry {
  movement: StockMovement;
  runningBalance: number;
}

export interface StockSummaryRow {
  itemId: number;
  itemName: string;
  typeName: string;
  typeIsHidden: boolean;
  unitName: string;
  openingStock: number;
  totalIn: number;
  totalOut: number;
  adjustments: number;
  closingStock: number;
  reorderLevel: number;
  status: StockStatusLevel;
  needsReorderLevel: boolean;
}

export interface StockSummaryReport {
  fromDate: string;
  toDate: string;
  rows: StockSummaryRow[];
  hasData: boolean;
}

export function resolveStockTypeName(
  item: Pick<StockItem, 'type_id' | 'type_name'>,
  typeMap?: Map<number, StockType>
): string {
  return typeMap?.get(item.type_id)?.name || item.type_name || `Type #${item.type_id}`;
}

export function resolveStockUnitName(
  item: Pick<StockItem, 'unit_id' | 'unit_name'>,
  unitMap?: Map<number, StockUnit>
): string {
  return unitMap?.get(item.unit_id)?.name || item.unit_name || `Unit #${item.unit_id}`;
}

export function evaluateStockItemStatus(
  item: Pick<StockItem, 'current_stock' | 'reorder_level'>
): StockItemStatusEvaluation {
  const currentStock = roundQty(Number(item.current_stock) || 0);
  const reorderLevel = roundQty(Number(item.reorder_level) || 0);
  const needsReorderLevel = reorderLevel <= 0;

  let status: StockStatusLevel = 'ok';
  if (currentStock <= 0) {
    status = 'out_of_stock';
  } else if (reorderLevel > 0 && currentStock <= reorderLevel) {
    status = 'low_stock';
  }

  return {
    currentStock,
    reorderLevel,
    status,
    needsReorderLevel,
  };
}

export function filterStockItems(
  items: StockItem[],
  criteria: StockFilterCriteria,
  types?: StockType[]
): StockItem[] {
  const typeMap = types ? new Map<number, StockType>(types.map((t) => [t.id, t])) : undefined;
  const q = criteria.search.trim().toLowerCase();

  return items.filter((item) => {
    if ((item as any).deleted_at) return false;

    if (criteria.typeId !== 'all' && String(item.type_id) !== String(criteria.typeId)) {
      return false;
    }

    const evalRes = evaluateStockItemStatus(item);
    if (criteria.statusFilter === 'low_or_out') {
      if (evalRes.status !== 'low_stock' && evalRes.status !== 'out_of_stock') return false;
    } else if (criteria.statusFilter === 'low_stock') {
      if (evalRes.status !== 'low_stock') return false;
    } else if (criteria.statusFilter === 'out_of_stock') {
      if (evalRes.status !== 'out_of_stock') return false;
    } else if (criteria.statusFilter === 'no_reorder') {
      if (!evalRes.needsReorderLevel) return false;
    } else if (criteria.statusFilter === 'ok') {
      if (evalRes.status !== 'ok') return false;
    }

    if (q) {
      const typeName = resolveStockTypeName(item, typeMap).toLowerCase();
      const matches =
        item.name.toLowerCase().includes(q) ||
        typeName.includes(q) ||
        (item.location || '').toLowerCase().includes(q) ||
        (item.foil_colour || '').toLowerCase().includes(q);
      if (!matches) return false;
    }

    return true;
  });
}

export function summarizeStockAlerts(items: StockItem[]): StockAlertsSummary {
  let totalItems = 0;
  let lowStockCount = 0;
  let outOfStockCount = 0;
  let noReorderLevelCount = 0;

  for (const item of items) {
    if ((item as any).deleted_at) continue;
    totalItems += 1;
    const ev = evaluateStockItemStatus(item);
    if (ev.status === 'out_of_stock') outOfStockCount += 1;
    if (ev.status === 'low_stock') lowStockCount += 1;
    if (ev.needsReorderLevel) noReorderLevelCount += 1;
  }

  return {
    totalItems,
    lowOrOutCount: lowStockCount + outOfStockCount,
    lowStockCount,
    outOfStockCount,
    noReorderLevelCount,
  };
}

export function computeItemMovementLedger(
  movements: StockMovement[],
  itemId: number
): StockLedgerEntry[] {
  const chronological = movements
    .filter((m) => !(m as any).deleted_at && m.item_id === itemId)
    .slice()
    .sort(
      (a, b) =>
        String(a.movement_date || '').localeCompare(String(b.movement_date || '')) || a.id - b.id
    );

  let balance = 0;
  return chronological.map((m) => {
    balance = roundQty(balance + (Number(m.quantity_delta) || 0));
    return {
      movement: m,
      runningBalance: balance,
    };
  });
}

export function describeMovementLink(m: StockMovement): {
  label: string;
  isDeletedLink: boolean;
} {
  if (m.movement_type === 'in') {
    if (m.source === 'Linked to a Purchase') {
      if (m.purchase_id && m.purchase_deleted_at) {
        return { label: 'Linked bill deleted', isDeletedLink: true };
      }
      if (m.purchase_bill_no) {
        return { label: `Purchase Bill ${m.purchase_bill_no}`, isDeletedLink: false };
      }
      if (m.purchase_id) {
        return { label: `Purchase #${m.purchase_id}`, isDeletedLink: false };
      }
      return { label: 'Linked to a Purchase', isDeletedLink: false };
    }
    if (m.source === 'Linked to an Expense') {
      if (m.expense_id && m.expense_deleted_at) {
        return { label: 'Linked bill deleted', isDeletedLink: true };
      }
      if (m.expense_id) {
        const who = m.expense_paid_to ? ` (${m.expense_paid_to})` : '';
        return { label: `Expense #${m.expense_id}${who}`, isDeletedLink: false };
      }
      return { label: 'Linked to an Expense', isDeletedLink: false };
    }
    return { label: 'Opening stock', isDeletedLink: false };
  }

  if (m.movement_type === 'out') {
    if (m.job_id) {
      if (m.job_deleted_at) {
        return { label: `${m.reason || 'Stock out'} · Linked job deleted`, isDeletedLink: true };
      }
      return { label: `${m.reason || 'Stock out'} · Job ${m.job_no || `#${m.job_id}`}`, isDeletedLink: false };
    }
    return { label: m.reason || 'Stock out', isDeletedLink: false };
  }

  // adjustment
  const counted =
    m.counted_quantity !== null && m.counted_quantity !== undefined
      ? `Counted: ${roundQty(Number(m.counted_quantity))}`
      : 'Physical count';
  return {
    label: m.reason ? `${counted} · ${m.reason}` : counted,
    isDeletedLink: false,
  };
}

export function computeStockSummaryReport(params: {
  items: StockItem[];
  movements: StockMovement[];
  types?: StockType[];
  units?: StockUnit[];
  fromDate: string;
  toDate: string;
}): StockSummaryReport {
  const { items, movements, types, units, fromDate, toDate } = params;
  const typeMap = types ? new Map<number, StockType>(types.map((t) => [t.id, t])) : undefined;
  const unitMap = units ? new Map<number, StockUnit>(units.map((u) => [u.id, u])) : undefined;

  const activeItems = items.filter((i) => !(i as any).deleted_at);
  const rows: StockSummaryRow[] = activeItems.map((item) => {
    let openingStock = 0;
    let totalIn = 0;
    let totalOut = 0;
    let adjustments = 0;

    for (const m of movements) {
      if ((m as any).deleted_at) continue;
      if (m.item_id !== item.id) continue;

      const d = String(m.movement_date || '').slice(0, 10);
      const delta = Number(m.quantity_delta) || 0;

      if (fromDate && d < fromDate) {
        openingStock = roundQty(openingStock + delta);
        continue;
      }
      if (toDate && d > toDate) {
        continue;
      }

      if (m.movement_type === 'in') {
        totalIn = roundQty(totalIn + Math.abs(delta));
      } else if (m.movement_type === 'out') {
        totalOut = roundQty(totalOut + Math.abs(delta));
      } else {
        adjustments = roundQty(adjustments + delta);
      }
    }

    const closingStock = roundQty(openingStock + totalIn - totalOut + adjustments);
    const ev = evaluateStockItemStatus({
      current_stock: closingStock,
      reorder_level: item.reorder_level,
    });
    const tObj = typeMap?.get(item.type_id);

    return {
      itemId: item.id,
      itemName: item.name,
      typeName: resolveStockTypeName(item, typeMap),
      typeIsHidden: tObj ? Boolean(tObj.is_hidden) : Boolean(item.type_is_hidden),
      unitName: resolveStockUnitName(item, unitMap),
      openingStock,
      totalIn,
      totalOut,
      adjustments,
      closingStock,
      reorderLevel: ev.reorderLevel,
      status: ev.status,
      needsReorderLevel: ev.needsReorderLevel,
    };
  });

  rows.sort((a, b) => a.itemName.localeCompare(b.itemName));

  return {
    fromDate,
    toDate,
    rows,
    hasData: rows.length > 0,
  };
}
