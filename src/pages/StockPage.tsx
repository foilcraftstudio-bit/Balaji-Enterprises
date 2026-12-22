import { useEffect, useMemo, useState } from 'react';
import {
  ArrowDownCircle,
  ArrowUpCircle,
  Boxes,
  Check,
  Download,
  Eye,
  EyeOff,
  History,
  Layers,
  Pencil,
  Plus,
  RotateCcw,
  Scale,
  Search,
  Trash2,
} from 'lucide-react';
import { ConfirmDialog, useConfirmDialog } from '../components/ConfirmDialog.tsx';
import { EmptyState } from '../components/EmptyState.tsx';
import { Modal } from '../components/Modal.tsx';
import { TableSkeleton } from '../components/Skeleton.tsx';
import { useToast } from '../components/ToastProvider.tsx';
import type {
  Expense,
  JobOrder,
  Purchase,
  StockItem,
  StockMovement,
  StockType,
  StockUnit,
  UserRole,
} from '../types.ts';
import { apiFetch } from '../utils/api.ts';
import { formatDDMMYYYY, formatINR, todayISO } from '../utils/format.ts';
import {
  computeItemMovementLedger,
  describeMovementLink,
  evaluateStockItemStatus,
  filterStockItems,
  resolveStockTypeName,
  resolveStockUnitName,
  roundQty,
  STOCK_IN_SOURCES,
  STOCK_OUT_REASONS,
  type StockStatusFilter,
} from '../utils/stock.ts';

type StockTab = 'items' | 'manage';

export function StockPage({
  role,
  refreshTick = 0,
  initialStatusState,
  onOpenHistory,
  onDataChanged,
}: {
  role: UserRole;
  refreshTick?: number;
  initialStatusState?: { status: StockStatusFilter; nonce: number };
  onOpenHistory: (table: string, id: number, label: string) => void;
  onDataChanged?: () => void;
}) {
  const [activeTab, setActiveTab] = useState<StockTab>('items');
  const [items, setItems] = useState<StockItem[]>([]);
  const [movements, setMovements] = useState<StockMovement[]>([]);
  const [types, setTypes] = useState<StockType[]>([]);
  const [units, setUnits] = useState<StockUnit[]>([]);
  const [purchases, setPurchases] = useState<Purchase[]>([]);
  const [expenses, setExpenses] = useState<Expense[]>([]);
  const [jobs, setJobs] = useState<JobOrder[]>([]);
  const [loading, setLoading] = useState(true);
  const [dataLoaded, setDataLoaded] = useState(false);

  // List filters
  const [typeFilter, setTypeFilter] = useState('all');
  const [statusFilter, setStatusFilter] = useState<StockStatusFilter>(
    initialStatusState?.status || 'all'
  );
  const [search, setSearch] = useState('');
  const [exporting, setExporting] = useState(false);

  // Selected item movement history modal
  const [historyItemId, setHistoryItemId] = useState<number | null>(null);

  // New / Edit Stock Item Modal
  const [itemModalOpen, setItemModalOpen] = useState(false);
  const [editItemId, setEditItemId] = useState<number | null>(null);
  const [itemErr, setItemErr] = useState('');
  const [savingItem, setSavingItem] = useState(false);
  const [itemForm, setItemForm] = useState({
    name: '',
    type_id: '',
    unit_id: '',
    opening_stock: '',
    reorder_level: '0',
    foil_colour: '',
    foil_width_mm: '',
    foil_roll_length_m: '',
    location: '',
    notes: '',
  });

  // Movement Modal (Stock In / Stock Out / Adjustment / Edit Movement)
  const [movModalOpen, setMovModalOpen] = useState(false);
  const [editMovId, setEditMovId] = useState<number | null>(null);
  const [movErr, setMovErr] = useState('');
  const [savingMov, setSavingMov] = useState(false);
  const [movForm, setMovForm] = useState({
    item_id: '',
    movement_date: todayISO(),
    movement_type: 'in' as 'in' | 'out' | 'adjustment',
    quantity: '',
    counted_quantity: '',
    source: 'Linked to a Purchase' as (typeof STOCK_IN_SOURCES)[number],
    purchase_id: '',
    expense_id: '',
    reason: 'Used on a job' as string,
    job_id: '',
    notes: '',
  });

  // Manage Types & Units (Admin)
  const [newTypeName, setNewTypeName] = useState('');
  const [newTypeFoil, setNewTypeFoil] = useState(false);
  const [editingTypeId, setEditingTypeId] = useState<number | null>(null);
  const [editingTypeName, setEditingTypeName] = useState('');
  const [newUnitName, setNewUnitName] = useState('');
  const [editingUnitId, setEditingUnitId] = useState<number | null>(null);
  const [editingUnitName, setEditingUnitName] = useState('');

  const { showSuccess, showError } = useToast();
  const { confirmProps, requestConfirm } = useConfirmDialog();

  const load = async () => {
    if (!dataLoaded) setLoading(true);
    try {
      const [itRes, mvRes, tyRes, unRes, purRes, expRes, jobRes] = await Promise.all([
        apiFetch<StockItem[]>('/api/stock-items'),
        apiFetch<StockMovement[]>('/api/stock-movements'),
        apiFetch<StockType[]>('/api/stock-types'),
        apiFetch<StockUnit[]>('/api/stock-units'),
        apiFetch<Purchase[]>('/api/purchases'),
        apiFetch<Expense[]>('/api/expenses'),
        apiFetch<JobOrder[]>('/api/jobs'),
      ]);
      setItems(itRes);
      setMovements(mvRes);
      setTypes(tyRes);
      setUnits(unRes);
      setPurchases(purRes);
      setExpenses(expRes);
      setJobs(jobRes);
      setDataLoaded(true);
    } catch (err: any) {
      showError(`Failed to load stock: ${err?.message || 'Error'}`);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [refreshTick]);

  useEffect(() => {
    if (initialStatusState) {
      setActiveTab('items');
      setStatusFilter(initialStatusState.status);
    }
  }, [initialStatusState?.status, initialStatusState?.nonce]);

  const typeMap = useMemo(() => new Map<number, StockType>(types.map((t) => [t.id, t])), [types]);
  const unitMap = useMemo(() => new Map<number, StockUnit>(units.map((u) => [u.id, u])), [units]);
  const itemMap = useMemo(() => new Map<number, StockItem>(items.map((i) => [i.id, i])), [items]);

  const hasActiveFilters = Boolean(typeFilter !== 'all' || statusFilter !== 'all' || search.trim());
  const clearFilters = () => {
    setTypeFilter('all');
    setStatusFilter('all');
    setSearch('');
  };

  const filteredItems = useMemo(
    () =>
      filterStockItems(
        items,
        { typeId: typeFilter, statusFilter, search },
        types
      ),
    [items, typeFilter, statusFilter, search, types]
  );

  const selectedHistoryItem = historyItemId ? itemMap.get(historyItemId) || null : null;
  const selectedItemLedger = useMemo(() => {
    if (!historyItemId) return [];
    return computeItemMovementLedger(movements, historyItemId).slice().reverse();
  }, [movements, historyItemId]);

  // Stock Item Modal handlers
  const openCreateItem = () => {
    const firstType = types.find((t) => !t.is_hidden) || types[0];
    const firstUnit = units.find((u) => !u.is_hidden) || units[0];
    setEditItemId(null);
    setItemErr('');
    setItemForm({
      name: '',
      type_id: firstType ? String(firstType.id) : '',
      unit_id: firstUnit ? String(firstUnit.id) : '',
      opening_stock: '',
      reorder_level: '0',
      foil_colour: '',
      foil_width_mm: '',
      foil_roll_length_m: '',
      location: '',
      notes: '',
    });
    setItemModalOpen(true);
  };

  const openEditItem = (item: StockItem) => {
    setEditItemId(item.id);
    setItemErr('');
    setItemForm({
      name: item.name,
      type_id: String(item.type_id),
      unit_id: String(item.unit_id),
      opening_stock: '',
      reorder_level: String(item.reorder_level),
      foil_colour: item.foil_colour || '',
      foil_width_mm: item.foil_width_mm ? String(item.foil_width_mm) : '',
      foil_roll_length_m: item.foil_roll_length_m ? String(item.foil_roll_length_m) : '',
      location: item.location || '',
      notes: item.notes || '',
    });
    setItemModalOpen(true);
  };

  const selectedFormType = typeMap.get(Number(itemForm.type_id));
  const isFoilSelected = Boolean(selectedFormType?.is_foil);

  const handleSaveItem = async (e: React.FormEvent) => {
    e.preventDefault();
    setItemErr('');

    const trimmedName = itemForm.name.trim();
    if (!trimmedName) {
      const m = 'Stock item name is required.';
      setItemErr(m);
      showError(m);
      return;
    }

    if (isFoilSelected) {
      if (itemForm.foil_width_mm.trim() !== '') {
        const w = Number(itemForm.foil_width_mm);
        if (!Number.isFinite(w) || w <= 0) {
          const m = 'Foil width must be greater than 0 mm.';
          setItemErr(m);
          showError(m);
          return;
        }
      }
      if (itemForm.foil_roll_length_m.trim() !== '') {
        const len = Number(itemForm.foil_roll_length_m);
        if (!Number.isFinite(len) || len <= 0) {
          const m = 'Foil roll length must be greater than 0 metres.';
          setItemErr(m);
          showError(m);
          return;
        }
      }
    }

    if (!editItemId && itemForm.opening_stock.trim() !== '') {
      const op = Number(itemForm.opening_stock);
      if (!Number.isFinite(op) || op < 0) {
        const m = 'Opening stock cannot be negative.';
        setItemErr(m);
        showError(m);
        return;
      }
    }

    setSavingItem(true);
    try {
      const payload: Record<string, unknown> = {
        name: trimmedName,
        type_id: Number(itemForm.type_id),
        unit_id: Number(itemForm.unit_id),
        foil_colour: isFoilSelected ? itemForm.foil_colour.trim() : '',
        foil_width_mm: isFoilSelected && itemForm.foil_width_mm.trim() !== '' ? Number(itemForm.foil_width_mm) : null,
        foil_roll_length_m:
          isFoilSelected && itemForm.foil_roll_length_m.trim() !== '' ? Number(itemForm.foil_roll_length_m) : null,
        location: itemForm.location.trim(),
        notes: itemForm.notes.trim(),
      };
      if (role === 'Admin') {
        payload.reorder_level = itemForm.reorder_level.trim() === '' ? 0 : Number(itemForm.reorder_level);
      }
      if (!editItemId && itemForm.opening_stock.trim() !== '') {
        payload.opening_stock = Number(itemForm.opening_stock);
      }

      if (editItemId) {
        await apiFetch(`/api/stock-items/${editItemId}`, {
          method: 'PUT',
          body: JSON.stringify(payload),
        });
        showSuccess(`Stock item "${trimmedName}" updated`);
      } else {
        await apiFetch('/api/stock-items', {
          method: 'POST',
          body: JSON.stringify(payload),
        });
        showSuccess(`Stock item "${trimmedName}" saved`);
      }
      setItemModalOpen(false);
      await load();
      onDataChanged?.();
    } catch (err: any) {
      const msg = err?.message || 'Failed to save stock item';
      setItemErr(msg);
      showError(`Failed to save: ${msg}`);
    } finally {
      setSavingItem(false);
    }
  };

  const handleDeleteItem = (item: StockItem) => {
    requestConfirm({
      title: 'Delete Stock Item?',
      message: `Are you sure you want to move stock item "${item.name}" to Trash? Admin can restore it later.`,
      confirmLabel: 'Move to Trash',
      tone: 'danger',
      onConfirm: async () => {
        try {
          await apiFetch(`/api/stock-items/${item.id}`, { method: 'DELETE' });
          showSuccess(`Stock item "${item.name}" moved to Trash`);
          if (historyItemId === item.id) setHistoryItemId(null);
          await load();
          onDataChanged?.();
        } catch (err: any) {
          showError(`Failed to delete: ${err?.message || 'Error'}`);
        }
      },
    });
  };

  // Movement Modal handlers
  const openMovementModal = (
    mType: 'in' | 'out' | 'adjustment',
    presetItem?: StockItem
  ) => {
    const targetItem = presetItem || items[0];
    setEditMovId(null);
    setMovErr('');
    setMovForm({
      item_id: targetItem ? String(targetItem.id) : '',
      movement_date: todayISO(),
      movement_type: mType,
      quantity: '',
      counted_quantity: targetItem ? String(targetItem.current_stock) : '',
      source: 'Linked to a Purchase',
      purchase_id: purchases[0] ? String(purchases[0].id) : '',
      expense_id: expenses[0] ? String(expenses[0].id) : '',
      reason: mType === 'out' ? 'Used on a job' : '',
      job_id: '',
      notes: '',
    });
    setMovModalOpen(true);
  };

  const openEditMovement = (m: StockMovement) => {
    setEditMovId(m.id);
    setMovErr('');
    setMovForm({
      item_id: String(m.item_id),
      movement_date: m.movement_date,
      movement_type: m.movement_type,
      quantity: String(m.quantity),
      counted_quantity: m.counted_quantity !== null ? String(m.counted_quantity) : '',
      source: (m.source as any) || 'Opening stock',
      purchase_id: m.purchase_id ? String(m.purchase_id) : purchases[0] ? String(purchases[0].id) : '',
      expense_id: m.expense_id ? String(m.expense_id) : expenses[0] ? String(expenses[0].id) : '',
      reason: m.reason || '',
      job_id: m.job_id ? String(m.job_id) : '',
      notes: m.notes || '',
    });
    setMovModalOpen(true);
  };

  const handleSaveMovement = async (e: React.FormEvent) => {
    e.preventDefault();
    setMovErr('');

    const payload: Record<string, unknown> = {
      item_id: Number(movForm.item_id),
      movement_date: movForm.movement_date,
      movement_type: movForm.movement_type,
      notes: movForm.notes.trim(),
    };

    if (movForm.movement_type === 'in') {
      const q = Number(movForm.quantity);
      if (!Number.isFinite(q) || q <= 0) {
        const m = 'Quantity must be greater than 0.';
        setMovErr(m);
        showError(m);
        return;
      }
      payload.quantity = q;
      payload.source = movForm.source;
      if (movForm.source === 'Linked to a Purchase') {
        if (!movForm.purchase_id) {
          const m = 'Please select a purchase bill.';
          setMovErr(m);
          showError(m);
          return;
        }
        payload.purchase_id = Number(movForm.purchase_id);
      } else if (movForm.source === 'Linked to an Expense') {
        if (!movForm.expense_id) {
          const m = 'Please select an expense entry.';
          setMovErr(m);
          showError(m);
          return;
        }
        payload.expense_id = Number(movForm.expense_id);
      }
    } else if (movForm.movement_type === 'out') {
      const q = Number(movForm.quantity);
      if (!Number.isFinite(q) || q <= 0) {
        const m = 'Quantity must be greater than 0.';
        setMovErr(m);
        showError(m);
        return;
      }
      payload.quantity = q;
      payload.reason = movForm.reason;
      payload.job_id = movForm.job_id ? Number(movForm.job_id) : null;
    } else {
      const counted = Number(movForm.counted_quantity);
      if (!Number.isFinite(counted) || counted < 0 || movForm.counted_quantity.trim() === '') {
        const m = 'Counted quantity must be 0 or greater.';
        setMovErr(m);
        showError(m);
        return;
      }
      if (!movForm.reason.trim()) {
        const m = 'Reason for physical count adjustment is required.';
        setMovErr(m);
        showError(m);
        return;
      }
      payload.counted_quantity = counted;
      payload.reason = movForm.reason.trim();
    }

    setSavingMov(true);
    try {
      if (editMovId) {
        await apiFetch(`/api/stock-movements/${editMovId}`, {
          method: 'PUT',
          body: JSON.stringify(payload),
        });
        showSuccess('Stock movement updated');
      } else {
        await apiFetch('/api/stock-movements', {
          method: 'POST',
          body: JSON.stringify(payload),
        });
        showSuccess(
          movForm.movement_type === 'in'
            ? 'Stock in recorded'
            : movForm.movement_type === 'out'
              ? 'Stock out recorded'
              : 'Stock adjustment recorded'
        );
      }
      setMovModalOpen(false);
      await load();
      onDataChanged?.();
    } catch (err: any) {
      const msg = err?.message || 'Failed to save movement';
      setMovErr(msg);
      showError(`Failed to save: ${msg}`);
    } finally {
      setSavingMov(false);
    }
  };

  const handleDeleteMovement = (m: StockMovement) => {
    requestConfirm({
      title: 'Delete Stock Movement?',
      message: `Are you sure you want to move this ${m.movement_type.toUpperCase()} movement (${m.quantity} ${m.unit_name || ''} on ${formatDDMMYYYY(m.movement_date)}) to Trash? Admin can restore it later.`,
      confirmLabel: 'Move to Trash',
      tone: 'danger',
      onConfirm: async () => {
        try {
          await apiFetch(`/api/stock-movements/${m.id}`, { method: 'DELETE' });
          showSuccess('Stock movement moved to Trash');
          await load();
          onDataChanged?.();
        } catch (err: any) {
          showError(`Failed to delete: ${err?.message || 'Error'}`);
        }
      },
    });
  };

  // Manage Types & Units (Admin)
  const handleAddType = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newTypeName.trim()) return;
    try {
      await apiFetch('/api/stock-types', {
        method: 'POST',
        body: JSON.stringify({ name: newTypeName.trim(), is_foil: newTypeFoil }),
      });
      setNewTypeName('');
      setNewTypeFoil(false);
      showSuccess('Stock type added');
      await load();
    } catch (err: any) {
      showError(`Failed to add stock type: ${err?.message || 'Error'}`);
    }
  };

  const handleRenameType = async (t: StockType) => {
    if (!editingTypeName.trim()) return;
    try {
      await apiFetch(`/api/stock-types/${t.id}`, {
        method: 'PUT',
        body: JSON.stringify({ name: editingTypeName.trim() }),
      });
      setEditingTypeId(null);
      showSuccess('Stock type renamed');
      await load();
    } catch (err: any) {
      showError(`Failed to rename stock type: ${err?.message || 'Error'}`);
    }
  };

  const toggleHideType = async (t: StockType) => {
    try {
      await apiFetch(`/api/stock-types/${t.id}`, {
        method: 'PUT',
        body: JSON.stringify({ is_hidden: !t.is_hidden }),
      });
      showSuccess(`${t.name}: ${t.is_hidden ? 'Visible' : 'Hidden'}`);
      await load();
    } catch (err: any) {
      showError(`Failed to update stock type: ${err?.message || 'Error'}`);
    }
  };

  const handleAddUnit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newUnitName.trim()) return;
    try {
      await apiFetch('/api/stock-units', {
        method: 'POST',
        body: JSON.stringify({ name: newUnitName.trim() }),
      });
      setNewUnitName('');
      showSuccess('Stock unit added');
      await load();
    } catch (err: any) {
      showError(`Failed to add unit: ${err?.message || 'Error'}`);
    }
  };

  const handleRenameUnit = async (u: StockUnit) => {
    if (!editingUnitName.trim()) return;
    try {
      await apiFetch(`/api/stock-units/${u.id}`, {
        method: 'PUT',
        body: JSON.stringify({ name: editingUnitName.trim() }),
      });
      setEditingUnitId(null);
      showSuccess('Stock unit renamed');
      await load();
    } catch (err: any) {
      showError(`Failed to rename unit: ${err?.message || 'Error'}`);
    }
  };

  const toggleHideUnit = async (u: StockUnit) => {
    try {
      await apiFetch(`/api/stock-units/${u.id}`, {
        method: 'PUT',
        body: JSON.stringify({ is_hidden: !u.is_hidden }),
      });
      showSuccess(`${u.name}: ${u.is_hidden ? 'Visible' : 'Hidden'}`);
      await load();
    } catch (err: any) {
      showError(`Failed to update unit: ${err?.message || 'Error'}`);
    }
  };

  const handleExportCsv = async () => {
    setExporting(true);
    try {
      const { exportStockListCsv } = await import('../utils/listExport.ts');
      exportStockListCsv(filteredItems, types, units);
      showSuccess('Stock list CSV exported');
    } catch (err: any) {
      showError(`Failed to export CSV: ${err?.message || 'Error'}`);
    } finally {
      setExporting(false);
    }
  };

  const handleExportExcel = async () => {
    setExporting(true);
    try {
      const { exportStockListExcel } = await import('../utils/listExport.ts');
      await exportStockListExcel(filteredItems, types, units);
      showSuccess('Stock list Excel exported');
    } catch (err: any) {
      showError(`Failed to export Excel: ${err?.message || 'Error'}`);
    } finally {
      setExporting(false);
    }
  };

  const movTargetItem = itemMap.get(Number(movForm.item_id));
  const adjustmentDiffPreview =
    movForm.movement_type === 'adjustment' && movTargetItem && movForm.counted_quantity.trim() !== ''
      ? roundQty(Number(movForm.counted_quantity) - movTargetItem.current_stock)
      : null;

  const inputCls =
    'w-full px-3 py-1.5 bg-white dark:bg-slate-800 text-slate-900 dark:text-slate-100 border border-slate-300 dark:border-slate-700 rounded-lg';
  const labelCls = 'block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1';

  return (
    <div className="space-y-4">
      {/* Top Bar */}
      <div className="flex flex-wrap items-center justify-between gap-2.5">
        <div className="flex flex-wrap items-center gap-1.5">
          <button
            type="button"
            onClick={() => setActiveTab('items')}
            className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium border transition-colors ${
              activeTab === 'items'
                ? 'bg-indigo-600 text-white border-indigo-600'
                : 'bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-200 border-slate-200 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-800'
            }`}
          >
            <Boxes className="w-3.5 h-3.5" /> Stock Items ({items.length})
          </button>
          {role === 'Admin' && (
            <button
              type="button"
              onClick={() => setActiveTab('manage')}
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium border transition-colors ${
                activeTab === 'manage'
                  ? 'bg-indigo-600 text-white border-indigo-600'
                  : 'bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-200 border-slate-200 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-800'
              }`}
            >
              <Layers className="w-3.5 h-3.5" /> Types &amp; Units
            </button>
          )}
        </div>

        {activeTab === 'items' && (
          <div className="flex flex-wrap items-center gap-1.5">
            {role === 'Admin' && (
              <>
                <button
                  type="button"
                  disabled={exporting}
                  onClick={() => void handleExportCsv()}
                  className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium text-slate-700 dark:text-slate-200 bg-white dark:bg-slate-800 border border-slate-300 dark:border-slate-700 rounded-lg hover:bg-slate-50 dark:hover:bg-slate-700 disabled:opacity-50"
                >
                  <Download className="w-3.5 h-3.5" /> CSV
                </button>
                <button
                  type="button"
                  disabled={exporting}
                  onClick={() => void handleExportExcel()}
                  className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium text-slate-700 dark:text-slate-200 bg-white dark:bg-slate-800 border border-slate-300 dark:border-slate-700 rounded-lg hover:bg-slate-50 dark:hover:bg-slate-700 disabled:opacity-50"
                >
                  <Download className="w-3.5 h-3.5" /> Excel
                </button>
              </>
            )}
            <button
              type="button"
              disabled={items.length === 0}
              onClick={() => openMovementModal('in')}
              className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium text-emerald-800 dark:text-emerald-200 bg-emerald-50 dark:bg-emerald-950/60 border border-emerald-200 dark:border-emerald-800 rounded-lg hover:bg-emerald-100 disabled:opacity-50"
            >
              <ArrowDownCircle className="w-3.5 h-3.5" /> Stock In
            </button>
            <button
              type="button"
              disabled={items.length === 0}
              onClick={() => openMovementModal('out')}
              className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium text-rose-800 dark:text-rose-200 bg-rose-50 dark:bg-rose-950/60 border border-rose-200 dark:border-rose-800 rounded-lg hover:bg-rose-100 disabled:opacity-50"
            >
              <ArrowUpCircle className="w-3.5 h-3.5" /> Stock Out
            </button>
            <button
              type="button"
              disabled={items.length === 0}
              onClick={() => openMovementModal('adjustment')}
              className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium text-slate-700 dark:text-slate-200 bg-white dark:bg-slate-800 border border-slate-300 dark:border-slate-700 rounded-lg hover:bg-slate-50 dark:hover:bg-slate-700 disabled:opacity-50"
            >
              <Scale className="w-3.5 h-3.5" /> Adjustment
            </button>
            <button
              type="button"
              onClick={openCreateItem}
              className="inline-flex items-center gap-1 px-3 py-1.5 text-xs sm:text-sm font-medium text-white bg-indigo-700 rounded-lg hover:bg-indigo-800"
            >
              <Plus className="w-4 h-4" /> New Stock Item
            </button>
          </div>
        )}
      </div>

      {activeTab === 'items' && (
        <>
          {/* Filters */}
          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-3 sm:p-4 grid grid-cols-1 sm:grid-cols-4 gap-2.5 items-end text-xs">
            <div>
              <label className="block text-[11px] font-medium text-slate-600 dark:text-slate-400 mb-1">
                Type
              </label>
              <select
                value={typeFilter}
                onChange={(e) => setTypeFilter(e.target.value)}
                aria-label="Filter Stock Type"
                className="w-full px-2.5 py-1.5 text-xs bg-white dark:bg-slate-800 border border-slate-300 dark:border-slate-700 rounded-lg"
              >
                <option value="all">All Types</option>
                {types.map((t) => (
                  <option key={t.id} value={String(t.id)}>
                    {t.name}{t.is_hidden ? ' (Hidden)' : ''}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="block text-[11px] font-medium text-slate-600 dark:text-slate-400 mb-1">
                Status
              </label>
              <select
                value={statusFilter}
                onChange={(e) => setStatusFilter(e.target.value as StockStatusFilter)}
                aria-label="Filter Stock Status"
                className="w-full px-2.5 py-1.5 text-xs bg-white dark:bg-slate-800 border border-slate-300 dark:border-slate-700 rounded-lg"
              >
                <option value="all">All Statuses</option>
                <option value="low_or_out">Low &amp; Out of stock</option>
                <option value="low_stock">Low stock</option>
                <option value="out_of_stock">Out of stock</option>
                <option value="no_reorder">Set reorder level</option>
                <option value="ok">OK</option>
              </select>
            </div>

            <div className="sm:col-span-2 flex items-end gap-2">
              <div className="flex-1">
                <label className="block text-[11px] font-medium text-slate-600 dark:text-slate-400 mb-1">
                  Search
                </label>
                <div className="relative">
                  <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-2" />
                  <input
                    value={search}
                    onChange={(e) => setSearch(e.target.value)}
                    placeholder="Search item name, colour, location..."
                    className="w-full pl-8 pr-3 py-1.5 text-xs bg-white dark:bg-slate-800 border border-slate-300 dark:border-slate-700 rounded-lg"
                  />
                </div>
              </div>

              {hasActiveFilters && (
                <button
                  type="button"
                  onClick={clearFilters}
                  className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium text-slate-700 dark:text-slate-200 bg-white dark:bg-slate-800 border border-slate-300 dark:border-slate-700 rounded-lg hover:bg-slate-50 dark:hover:bg-slate-700 shrink-0"
                >
                  <RotateCcw className="w-3.5 h-3.5" /> Clear
                </button>
              )}
            </div>
          </div>

          {loading ? (
            <TableSkeleton rows={6} cols={6} />
          ) : items.length === 0 ? (
            <div className="border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden">
              <EmptyState
                icon={<Boxes className="w-5 h-5" />}
                title="No stock items yet"
                description="Add foil rolls, paper sheets, inks, dies, or tools to track quantities."
                actionLabel="+ New Stock Item"
                onAction={openCreateItem}
              />
            </div>
          ) : filteredItems.length === 0 ? (
            <div className="border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden">
              <EmptyState
                icon={<Boxes className="w-5 h-5" />}
                title="No stock items match these filters"
                description="Adjust the type, status, or search filters."
                actionLabel={hasActiveFilters ? 'Clear filters' : '+ New Stock Item'}
                onAction={hasActiveFilters ? clearFilters : openCreateItem}
              />
            </div>
          ) : (
            <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden">
              <div className="overflow-x-auto">
                <table className="w-full min-w-[740px] text-left text-xs">
                  <thead className="bg-slate-50 dark:bg-slate-800/80 border-b border-slate-200 dark:border-slate-800 text-slate-600 dark:text-slate-300 uppercase">
                    <tr>
                      <th className="px-4 py-3">Item</th>
                      <th className="px-4 py-3">Type</th>
                      <th className="px-4 py-3 text-right">Current Stock</th>
                      <th className="px-4 py-3 text-right">Reorder Level</th>
                      <th className="px-4 py-3">Status</th>
                      <th className="px-4 py-3 text-right">Actions</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                    {filteredItems.map((item) => {
                      const ev = evaluateStockItemStatus(item);
                      const typeName = resolveStockTypeName(item, typeMap);
                      const unitName = resolveStockUnitName(item, unitMap);
                      const foilDetails = [
                        item.foil_colour,
                        item.foil_width_mm ? `${item.foil_width_mm} mm` : '',
                        item.foil_roll_length_m ? `${item.foil_roll_length_m} m` : '',
                      ]
                        .filter(Boolean)
                        .join(' · ');

                      return (
                        <tr key={item.id} className="hover:bg-slate-50 dark:hover:bg-slate-800/60">
                          <td className="px-4 py-3">
                            <button
                              type="button"
                              onClick={() => setHistoryItemId(item.id)}
                              className="font-semibold text-indigo-700 dark:text-indigo-300 hover:underline text-left"
                            >
                              {item.name}
                            </button>
                            {(foilDetails || item.location) && (
                              <div className="text-[11px] text-slate-500 dark:text-slate-400">
                                {foilDetails}
                                {foilDetails && item.location ? ' · ' : ''}
                                {item.location ? `Loc: ${item.location}` : ''}
                              </div>
                            )}
                          </td>
                          <td className="px-4 py-3 whitespace-nowrap">
                            {typeName}
                            {Boolean(typeMap.get(item.type_id)?.is_hidden ?? item.type_is_hidden) && (
                              <span className="ml-1.5 px-1.5 py-0.5 rounded text-[10px] bg-slate-100 text-slate-600 dark:bg-slate-800 dark:text-slate-400">
                                Hidden
                              </span>
                            )}
                          </td>
                          <td className="px-4 py-3 text-right font-mono font-semibold whitespace-nowrap">
                            {ev.currentStock} <span className="text-slate-500 dark:text-slate-400 font-normal">{unitName}</span>
                          </td>
                          <td className="px-4 py-3 text-right font-mono whitespace-nowrap text-slate-600 dark:text-slate-300">
                            {ev.reorderLevel} {unitName}
                          </td>
                          <td className="px-4 py-3">
                            <div className="flex flex-wrap items-center gap-1.5">
                              {ev.status === 'out_of_stock' && (
                                <span className="px-2 py-0.5 rounded-full text-[11px] font-semibold bg-red-100 text-red-900 border border-red-300 dark:bg-red-950/80 dark:text-red-200 dark:border-red-700">
                                  Out of stock
                                </span>
                              )}
                              {ev.status === 'low_stock' && (
                                <span className="px-2 py-0.5 rounded-full text-[11px] font-semibold bg-amber-100 text-amber-900 border border-amber-300 dark:bg-amber-950/80 dark:text-amber-200 dark:border-amber-700">
                                  Low stock
                                </span>
                              )}
                              {ev.status === 'ok' && (
                                <span className="px-2 py-0.5 rounded-full text-[11px] font-semibold bg-emerald-100 text-emerald-900 dark:bg-emerald-950/70 dark:text-emerald-200">
                                  OK
                                </span>
                              )}
                              {ev.needsReorderLevel && (
                                <span className="px-2 py-0.5 rounded-full text-[11px] font-medium bg-slate-200 text-slate-700 dark:bg-slate-700 dark:text-slate-200">
                                  Set reorder level
                                </span>
                              )}
                            </div>
                          </td>
                          <td className="px-4 py-3 text-right whitespace-nowrap">
                            <div className="inline-flex items-center gap-1">
                              <button
                                type="button"
                                onClick={() => openMovementModal('in', item)}
                                className="p-1.5 text-emerald-700 dark:text-emerald-400 hover:bg-emerald-50 dark:hover:bg-emerald-950 rounded"
                                title="Stock In"
                              >
                                <ArrowDownCircle className="w-3.5 h-3.5" />
                              </button>
                              <button
                                type="button"
                                onClick={() => openMovementModal('out', item)}
                                className="p-1.5 text-rose-700 dark:text-rose-400 hover:bg-rose-50 dark:hover:bg-rose-950 rounded"
                                title="Stock Out"
                              >
                                <ArrowUpCircle className="w-3.5 h-3.5" />
                              </button>
                              <button
                                type="button"
                                onClick={() => setHistoryItemId(item.id)}
                                className="p-1.5 text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 rounded"
                                title="Movement History"
                              >
                                <History className="w-3.5 h-3.5" />
                              </button>
                              <button
                                type="button"
                                onClick={() => openEditItem(item)}
                                className="p-1.5 text-indigo-700 dark:text-indigo-300 hover:bg-indigo-50 dark:hover:bg-indigo-950 rounded"
                                title="Edit Item"
                              >
                                <Pencil className="w-3.5 h-3.5" />
                              </button>
                              {role === 'Admin' && (
                                <button
                                  type="button"
                                  onClick={() => handleDeleteItem(item)}
                                  className="p-1.5 text-red-600 dark:text-red-400 hover:bg-red-50 dark:hover:bg-red-950 rounded"
                                  title="Soft Delete"
                                >
                                  <Trash2 className="w-3.5 h-3.5" />
                                </button>
                              )}
                            </div>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            </div>
          )}
        </>
      )}

      {/* ADMIN TAB: MANAGE TYPES & UNITS */}
      {activeTab === 'manage' && role === 'Admin' && (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
          {/* Types */}
          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-4 space-y-3">
            <div>
              <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">Stock Types</h3>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                Types are never hard-deleted. Hidden types still show on old items and reports.
              </p>
            </div>
            <form onSubmit={handleAddType} className="flex flex-wrap items-center gap-2 text-xs">
              <input
                required
                value={newTypeName}
                onChange={(e) => setNewTypeName(e.target.value)}
                placeholder="New stock type name"
                className="flex-1 min-w-[160px] px-2.5 py-1.5 bg-white dark:bg-slate-800 border border-slate-300 dark:border-slate-700 rounded-lg"
              />
              <label className="inline-flex items-center gap-1 text-slate-700 dark:text-slate-300">
                <input
                  type="checkbox"
                  checked={newTypeFoil}
                  onChange={(e) => setNewTypeFoil(e.target.checked)}
                />
                Foil fields
              </label>
              <button
                type="submit"
                className="inline-flex items-center gap-1 px-3 py-1.5 bg-indigo-700 text-white rounded-lg font-medium hover:bg-indigo-800"
              >
                <Plus className="w-3.5 h-3.5" /> Add
              </button>
            </form>

            <div className="border border-slate-200 dark:border-slate-800 rounded-lg overflow-hidden">
              <table className="w-full text-left text-xs">
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                  {types.map((t) => (
                    <tr key={t.id}>
                      <td className="px-3 py-2">
                        {editingTypeId === t.id ? (
                          <div className="flex items-center gap-1">
                            <input
                              value={editingTypeName}
                              onChange={(e) => setEditingTypeName(e.target.value)}
                              className="px-2 py-1 text-xs border border-slate-300 dark:border-slate-700 rounded bg-white dark:bg-slate-800"
                            />
                            <button
                              type="button"
                              onClick={() => void handleRenameType(t)}
                              className="p-1 text-emerald-700 hover:bg-emerald-50 rounded"
                            >
                              <Check className="w-3.5 h-3.5" />
                            </button>
                          </div>
                        ) : (
                          <span className="font-medium text-slate-900 dark:text-slate-100">
                            {t.name}
                            {Boolean(t.is_foil) && (
                              <span className="ml-1.5 px-1.5 py-0.5 rounded text-[10px] bg-amber-50 text-amber-800 dark:bg-amber-950/60 dark:text-amber-200">
                                Foil fields
                              </span>
                            )}
                          </span>
                        )}
                      </td>
                      <td className="px-3 py-2 text-right whitespace-nowrap">
                        <div className="inline-flex items-center gap-1">
                          <button
                            type="button"
                            onClick={() => void toggleHideType(t)}
                            className="p-1 text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 rounded"
                            title={t.is_hidden ? 'Show in dropdowns' : 'Hide from new items'}
                          >
                            {t.is_hidden ? <EyeOff className="w-3.5 h-3.5 text-amber-600" /> : <Eye className="w-3.5 h-3.5" />}
                          </button>
                          <button
                            type="button"
                            onClick={() => {
                              setEditingTypeId(t.id);
                              setEditingTypeName(t.name);
                            }}
                            className="p-1 text-indigo-700 dark:text-indigo-300 hover:bg-indigo-50 dark:hover:bg-indigo-950 rounded"
                            title="Rename"
                          >
                            <Pencil className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>

          {/* Units */}
          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-4 space-y-3">
            <div>
              <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">Stock Units</h3>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                Every unit (including Piece and Item) is available for all stock types.
              </p>
            </div>
            <form onSubmit={handleAddUnit} className="flex flex-wrap items-center gap-2 text-xs">
              <input
                required
                value={newUnitName}
                onChange={(e) => setNewUnitName(e.target.value)}
                placeholder="New unit (e.g., Packet, Coil)"
                className="flex-1 min-w-[160px] px-2.5 py-1.5 bg-white dark:bg-slate-800 border border-slate-300 dark:border-slate-700 rounded-lg"
              />
              <button
                type="submit"
                className="inline-flex items-center gap-1 px-3 py-1.5 bg-indigo-700 text-white rounded-lg font-medium hover:bg-indigo-800"
              >
                <Plus className="w-3.5 h-3.5" /> Add
              </button>
            </form>

            <div className="border border-slate-200 dark:border-slate-800 rounded-lg overflow-hidden">
              <table className="w-full text-left text-xs">
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                  {units.map((u) => (
                    <tr key={u.id}>
                      <td className="px-3 py-2">
                        {editingUnitId === u.id ? (
                          <div className="flex items-center gap-1">
                            <input
                              value={editingUnitName}
                              onChange={(e) => setEditingUnitName(e.target.value)}
                              className="px-2 py-1 text-xs border border-slate-300 dark:border-slate-700 rounded bg-white dark:bg-slate-800"
                            />
                            <button
                              type="button"
                              onClick={() => void handleRenameUnit(u)}
                              className="p-1 text-emerald-700 hover:bg-emerald-50 rounded"
                            >
                              <Check className="w-3.5 h-3.5" />
                            </button>
                          </div>
                        ) : (
                          <span className="font-medium text-slate-900 dark:text-slate-100">{u.name}</span>
                        )}
                      </td>
                      <td className="px-3 py-2 text-right whitespace-nowrap">
                        <div className="inline-flex items-center gap-1">
                          <button
                            type="button"
                            onClick={() => void toggleHideUnit(u)}
                            className="p-1 text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 rounded"
                            title={u.is_hidden ? 'Show in dropdowns' : 'Hide from new items'}
                          >
                            {u.is_hidden ? <EyeOff className="w-3.5 h-3.5 text-amber-600" /> : <Eye className="w-3.5 h-3.5" />}
                          </button>
                          <button
                            type="button"
                            onClick={() => {
                              setEditingUnitId(u.id);
                              setEditingUnitName(u.name);
                            }}
                            className="p-1 text-indigo-700 dark:text-indigo-300 hover:bg-indigo-50 dark:hover:bg-indigo-950 rounded"
                            title="Rename"
                          >
                            <Pencil className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      {/* ITEM MOVEMENT HISTORY MODAL */}
      <Modal
        open={Boolean(selectedHistoryItem)}
        onClose={() => setHistoryItemId(null)}
        title={
          selectedHistoryItem
            ? `Movement History — ${selectedHistoryItem.name}`
            : 'Movement History'
        }
        maxWidth="max-w-4xl"
      >
        {selectedHistoryItem && (
          <div className="space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2 p-3 rounded-lg bg-slate-50 dark:bg-slate-800/70 border border-slate-200 dark:border-slate-700 text-xs">
              <div className="space-y-0.5">
                <div>
                  Type: <strong>{resolveStockTypeName(selectedHistoryItem, typeMap)}</strong> · Current Stock:{' '}
                  <strong className="font-mono text-indigo-700 dark:text-indigo-300">
                    {selectedHistoryItem.current_stock} {resolveStockUnitName(selectedHistoryItem, unitMap)}
                  </strong>{' '}
                  · Reorder Level:{' '}
                  <strong className="font-mono">
                    {selectedHistoryItem.reorder_level} {resolveStockUnitName(selectedHistoryItem, unitMap)}
                  </strong>
                </div>
                {selectedHistoryItem.notes && (
                  <div className="text-slate-500 dark:text-slate-400">Notes: {selectedHistoryItem.notes}</div>
                )}
              </div>
              <div className="flex flex-wrap items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => openMovementModal('in', selectedHistoryItem)}
                  className="px-2.5 py-1 text-xs font-medium text-emerald-800 dark:text-emerald-200 bg-emerald-100 dark:bg-emerald-950/70 rounded"
                >
                  + Stock In
                </button>
                <button
                  type="button"
                  onClick={() => openMovementModal('out', selectedHistoryItem)}
                  className="px-2.5 py-1 text-xs font-medium text-rose-800 dark:text-rose-200 bg-rose-100 dark:bg-rose-950/70 rounded"
                >
                  − Stock Out
                </button>
                <button
                  type="button"
                  onClick={() => openMovementModal('adjustment', selectedHistoryItem)}
                  className="px-2.5 py-1 text-xs font-medium text-slate-700 dark:text-slate-200 bg-white dark:bg-slate-700 border border-slate-300 dark:border-slate-600 rounded"
                >
                  Adjust
                </button>
              </div>
            </div>

            {selectedItemLedger.length === 0 ? (
              <div className="py-8 text-center text-xs text-slate-500 dark:text-slate-400">
                No movements recorded for this item yet.
              </div>
            ) : (
              <div className="border border-slate-200 dark:border-slate-800 rounded-lg overflow-hidden">
                <div className="overflow-x-auto">
                  <table className="w-full min-w-[640px] text-left text-xs">
                    <thead className="bg-slate-50 dark:bg-slate-800/80 border-b border-slate-200 dark:border-slate-800 text-slate-600 dark:text-slate-300 uppercase">
                      <tr>
                        <th className="px-3 py-2">Date</th>
                        <th className="px-3 py-2">Type</th>
                        <th className="px-3 py-2">Source / Reason</th>
                        <th className="px-3 py-2 text-right">Change</th>
                        <th className="px-3 py-2 text-right">Balance</th>
                        <th className="px-3 py-2 text-right">Actions</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                      {selectedItemLedger.map(({ movement: m, runningBalance }) => {
                        const linkInfo = describeMovementLink(m);
                        const delta = roundQty(Number(m.quantity_delta) || 0);
                        return (
                          <tr key={m.id} className="hover:bg-slate-50 dark:hover:bg-slate-800/60">
                            <td className="px-3 py-2 font-mono whitespace-nowrap">
                              {formatDDMMYYYY(m.movement_date)}
                            </td>
                            <td className="px-3 py-2 whitespace-nowrap capitalize">
                              <span
                                className={`px-2 py-0.5 rounded-full text-[10px] font-semibold ${
                                  m.movement_type === 'in'
                                    ? 'bg-emerald-100 text-emerald-900 dark:bg-emerald-950 dark:text-emerald-200'
                                    : m.movement_type === 'out'
                                      ? 'bg-rose-100 text-rose-900 dark:bg-rose-950 dark:text-rose-200'
                                      : 'bg-amber-100 text-amber-900 dark:bg-amber-950 dark:text-amber-200'
                                }`}
                              >
                                {m.movement_type === 'in'
                                  ? 'Stock In'
                                  : m.movement_type === 'out'
                                    ? 'Stock Out'
                                    : 'Adjustment'}
                              </span>
                            </td>
                            <td className="px-3 py-2">
                              <span
                                className={
                                  linkInfo.isDeletedLink
                                    ? 'text-amber-700 dark:text-amber-300 font-medium'
                                    : 'text-slate-700 dark:text-slate-300'
                                }
                              >
                                {linkInfo.label}
                              </span>
                              {m.notes && (
                                <div className="text-[11px] text-slate-500 dark:text-slate-400">
                                  {m.notes}
                                </div>
                              )}
                            </td>
                            <td
                              className={`px-3 py-2 text-right font-mono font-semibold whitespace-nowrap ${
                                delta >= 0
                                  ? 'text-emerald-700 dark:text-emerald-400'
                                  : 'text-rose-700 dark:text-rose-400'
                              }`}
                            >
                              {delta >= 0 ? `+${delta}` : delta}
                            </td>
                            <td className="px-3 py-2 text-right font-mono font-bold whitespace-nowrap">
                              {runningBalance}
                            </td>
                            <td className="px-3 py-2 text-right whitespace-nowrap">
                              <div className="inline-flex items-center gap-1">
                                <button
                                  type="button"
                                  onClick={() => onOpenHistory('stock_movements', m.id, `${selectedHistoryItem.name} #${m.id}`)}
                                  className="p-1 text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 rounded"
                                  title="Audit History"
                                >
                                  <History className="w-3.5 h-3.5" />
                                </button>
                                <button
                                  type="button"
                                  onClick={() => openEditMovement(m)}
                                  className="p-1 text-indigo-700 dark:text-indigo-300 hover:bg-indigo-50 dark:hover:bg-indigo-950 rounded"
                                  title="Edit"
                                >
                                  <Pencil className="w-3.5 h-3.5" />
                                </button>
                                {role === 'Admin' && (
                                  <button
                                    type="button"
                                    onClick={() => handleDeleteMovement(m)}
                                    className="p-1 text-red-600 dark:text-red-400 hover:bg-red-50 dark:hover:bg-red-950 rounded"
                                    title="Soft Delete"
                                  >
                                    <Trash2 className="w-3.5 h-3.5" />
                                  </button>
                                )}
                              </div>
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              </div>
            )}
          </div>
        )}
      </Modal>

      {/* NEW / EDIT STOCK ITEM MODAL */}
      <Modal
        open={itemModalOpen}
        onClose={() => setItemModalOpen(false)}
        title={editItemId ? 'Edit Stock Item' : 'New Stock Item'}
      >
        {itemErr && (
          <div className="mb-3 p-2.5 bg-red-50 dark:bg-red-950/60 border border-red-200 dark:border-red-800 text-xs text-red-700 dark:text-red-200 rounded-lg">
            {itemErr}
          </div>
        )}
        <form onSubmit={handleSaveItem} className="space-y-3 text-sm">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div className="sm:col-span-2">
              <label className={labelCls}>Item Name *</label>
              <input
                required
                value={itemForm.name}
                onChange={(e) => setItemForm({ ...itemForm, name: e.target.value })}
                placeholder="e.g., Gold Foil Roll 300mm / 350 GSM Art Card"
                className={inputCls}
              />
            </div>

            <div>
              <label className={labelCls}>Type *</label>
              <select
                required
                value={itemForm.type_id}
                onChange={(e) => setItemForm({ ...itemForm, type_id: e.target.value })}
                className={inputCls}
              >
                {types
                  .filter((t) => !t.is_hidden || t.id === Number(itemForm.type_id))
                  .map((t) => (
                    <option key={t.id} value={t.id}>
                      {t.name}{t.is_hidden ? ' (Hidden)' : ''}
                    </option>
                  ))}
              </select>
            </div>

            <div>
              <label className={labelCls}>Unit *</label>
              <select
                required
                value={itemForm.unit_id}
                onChange={(e) => setItemForm({ ...itemForm, unit_id: e.target.value })}
                className={inputCls}
              >
                {units
                  .filter((u) => !u.is_hidden || u.id === Number(itemForm.unit_id))
                  .map((u) => (
                    <option key={u.id} value={u.id}>
                      {u.name}{u.is_hidden ? ' (Hidden)' : ''}
                    </option>
                  ))}
              </select>
            </div>

            {!editItemId ? (
              <div>
                <label className={labelCls}>Opening Stock</label>
                <input
                  type="number"
                  step="any"
                  min="0"
                  value={itemForm.opening_stock}
                  onChange={(e) => setItemForm({ ...itemForm, opening_stock: e.target.value })}
                  placeholder="0"
                  className={`${inputCls} font-mono`}
                />
              </div>
            ) : (
              <div>
                <label className={labelCls}>Current Stock (from movement history)</label>
                <input
                  disabled
                  value={String(itemMap.get(editItemId)?.current_stock ?? 0)}
                  className={`${inputCls} font-mono opacity-70`}
                />
              </div>
            )}

            <div>
              <label className={labelCls}>
                Reorder Level {role !== 'Admin' ? '(Admin only)' : ''}
              </label>
              <input
                type="number"
                step="any"
                min="0"
                disabled={role !== 'Admin'}
                value={itemForm.reorder_level}
                onChange={(e) => setItemForm({ ...itemForm, reorder_level: e.target.value })}
                className={`${inputCls} font-mono ${role !== 'Admin' ? 'opacity-60' : ''}`}
              />
            </div>

            {isFoilSelected && (
              <>
                <div>
                  <label className={labelCls}>Foil Colour</label>
                  <input
                    value={itemForm.foil_colour}
                    onChange={(e) => setItemForm({ ...itemForm, foil_colour: e.target.value })}
                    placeholder="e.g., Bright Gold / Silver / Copper"
                    className={inputCls}
                  />
                </div>
                <div>
                  <label className={labelCls}>Foil Width (mm)</label>
                  <input
                    type="number"
                    step="any"
                    min="0.01"
                    value={itemForm.foil_width_mm}
                    onChange={(e) => setItemForm({ ...itemForm, foil_width_mm: e.target.value })}
                    placeholder="e.g., 640"
                    className={`${inputCls} font-mono`}
                  />
                </div>
                <div>
                  <label className={labelCls}>Roll Length (metres)</label>
                  <input
                    type="number"
                    step="any"
                    min="0.01"
                    value={itemForm.foil_roll_length_m}
                    onChange={(e) =>
                      setItemForm({ ...itemForm, foil_roll_length_m: e.target.value })
                    }
                    placeholder="e.g., 120"
                    className={`${inputCls} font-mono`}
                  />
                </div>
              </>
            )}

            <div>
              <label className={labelCls}>Location (optional)</label>
              <input
                value={itemForm.location}
                onChange={(e) => setItemForm({ ...itemForm, location: e.target.value })}
                placeholder="e.g., Rack A2 / Foil Shelf"
                className={inputCls}
              />
            </div>

            <div className="sm:col-span-2">
              <label className={labelCls}>Notes</label>
              <input
                value={itemForm.notes}
                onChange={(e) => setItemForm({ ...itemForm, notes: e.target.value })}
                placeholder="Optional note"
                className={inputCls}
              />
            </div>
          </div>

          <div className="flex justify-end gap-2 pt-2 border-t border-slate-200 dark:border-slate-700">
            <button
              type="button"
              onClick={() => setItemModalOpen(false)}
              className="px-3 py-1.5 text-xs font-medium border border-slate-300 dark:border-slate-600 rounded-lg"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={savingItem}
              className="px-4 py-1.5 text-xs font-medium text-white bg-indigo-700 rounded-lg hover:bg-indigo-800"
            >
              {savingItem ? 'Saving...' : 'Save Item'}
            </button>
          </div>
        </form>
      </Modal>

      {/* MOVEMENT MODAL */}
      <Modal
        open={movModalOpen}
        onClose={() => setMovModalOpen(false)}
        title={
          editMovId
            ? 'Edit Stock Movement'
            : movForm.movement_type === 'in'
              ? 'Record Stock In'
              : movForm.movement_type === 'out'
                ? 'Record Stock Out'
                : 'Physical Count Stock Adjustment'
        }
      >
        {movErr && (
          <div className="mb-3 p-2.5 bg-red-50 dark:bg-red-950/60 border border-red-200 dark:border-red-800 text-xs text-red-700 dark:text-red-200 rounded-lg">
            {movErr}
          </div>
        )}
        <form onSubmit={handleSaveMovement} className="space-y-3 text-sm">
          {movForm.movement_type === 'in' && (
            <div className="p-2.5 rounded-lg bg-slate-50 dark:bg-slate-800/70 border border-slate-200 dark:border-slate-700 text-xs text-slate-600 dark:text-slate-300">
              Quantity only — the bill cost remains in Purchases or Expenses so nothing is counted twice.
            </div>
          )}

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div className="sm:col-span-2">
              <label className={labelCls}>Stock Item *</label>
              <select
                required
                disabled={Boolean(editMovId)}
                value={movForm.item_id}
                onChange={(e) => setMovForm({ ...movForm, item_id: e.target.value })}
                className={inputCls}
              >
                {items.map((it) => (
                  <option key={it.id} value={it.id}>
                    {it.name} (Available: {it.current_stock} {resolveStockUnitName(it, unitMap)})
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className={labelCls}>Date *</label>
              <input
                type="date"
                required
                value={movForm.movement_date}
                onChange={(e) => setMovForm({ ...movForm, movement_date: e.target.value })}
                className={inputCls}
              />
            </div>

            {movForm.movement_type === 'adjustment' ? (
              <div>
                <label className={labelCls}>
                  Counted Quantity ({movTargetItem ? resolveStockUnitName(movTargetItem, unitMap) : 'Qty'}) *
                </label>
                <input
                  type="number"
                  step="any"
                  min="0"
                  required
                  value={movForm.counted_quantity}
                  onChange={(e) => setMovForm({ ...movForm, counted_quantity: e.target.value })}
                  className={`${inputCls} font-mono`}
                />
                {movTargetItem && adjustmentDiffPreview !== null && (
                  <div className="text-[11px] text-slate-500 dark:text-slate-400 mt-1">
                    Current: {movTargetItem.current_stock} → Diff:{' '}
                    <strong className="font-mono">
                      {adjustmentDiffPreview >= 0
                        ? `+${adjustmentDiffPreview}`
                        : adjustmentDiffPreview}
                    </strong>
                  </div>
                )}
              </div>
            ) : (
              <div>
                <label className={labelCls}>
                  Quantity ({movTargetItem ? resolveStockUnitName(movTargetItem, unitMap) : 'Qty'}) *
                </label>
                <input
                  type="number"
                  step="any"
                  min="0.001"
                  required
                  value={movForm.quantity}
                  onChange={(e) => setMovForm({ ...movForm, quantity: e.target.value })}
                  className={`${inputCls} font-mono`}
                />
              </div>
            )}

            {movForm.movement_type === 'in' && (
              <>
                <div className="sm:col-span-2">
                  <label className={labelCls}>Source *</label>
                  <select
                    value={movForm.source}
                    onChange={(e) =>
                      setMovForm({
                        ...movForm,
                        source: e.target.value as (typeof STOCK_IN_SOURCES)[number],
                      })
                    }
                    className={inputCls}
                  >
                    {STOCK_IN_SOURCES.map((s) => (
                      <option key={s} value={s}>{s}</option>
                    ))}
                  </select>
                </div>

                {movForm.source === 'Linked to a Purchase' && (
                  <div className="sm:col-span-2">
                    <label className={labelCls}>Purchase Bill *</label>
                    <select
                      required
                      value={movForm.purchase_id}
                      onChange={(e) => setMovForm({ ...movForm, purchase_id: e.target.value })}
                      className={inputCls}
                    >
                      <option value="">Select purchase bill...</option>
                      {purchases.map((p) => (
                        <option key={p.id} value={p.id}>
                          {formatDDMMYYYY(p.purchase_date)} · {p.bill_no || `#${p.id}`} · {p.vendor_name} · {p.item} ({formatINR(p.total)})
                        </option>
                      ))}
                    </select>
                  </div>
                )}

                {movForm.source === 'Linked to an Expense' && (
                  <div className="sm:col-span-2">
                    <label className={labelCls}>Expense Entry *</label>
                    <select
                      required
                      value={movForm.expense_id}
                      onChange={(e) => setMovForm({ ...movForm, expense_id: e.target.value })}
                      className={inputCls}
                    >
                      <option value="">Select expense...</option>
                      {expenses.map((ex) => (
                        <option key={ex.id} value={ex.id}>
                          {formatDDMMYYYY(ex.expense_date)} · #{ex.id} · {ex.category_name} · {ex.paid_to || 'Expense'} ({formatINR(ex.total)})
                        </option>
                      ))}
                    </select>
                  </div>
                )}
              </>
            )}

            {movForm.movement_type === 'out' && (
              <>
                <div>
                  <label className={labelCls}>Reason *</label>
                  <select
                    value={movForm.reason}
                    onChange={(e) => setMovForm({ ...movForm, reason: e.target.value })}
                    className={inputCls}
                  >
                    {STOCK_OUT_REASONS.map((r) => (
                      <option key={r} value={r}>{r}</option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className={labelCls}>Link to Job (optional)</label>
                  <select
                    value={movForm.job_id}
                    onChange={(e) => setMovForm({ ...movForm, job_id: e.target.value })}
                    className={inputCls}
                  >
                    <option value="">None</option>
                    {jobs.map((j) => (
                      <option key={j.id} value={j.id}>
                        {j.job_no} · {j.customer_name} · {j.description}
                      </option>
                    ))}
                  </select>
                </div>
              </>
            )}

            {movForm.movement_type === 'adjustment' && (
              <div className="sm:col-span-2">
                <label className={labelCls}>Reason for Count Difference *</label>
                <input
                  required
                  value={movForm.reason}
                  onChange={(e) => setMovForm({ ...movForm, reason: e.target.value })}
                  placeholder="e.g., Physical rack count / roll end wastage"
                  className={inputCls}
                />
              </div>
            )}

            <div className="sm:col-span-2">
              <label className={labelCls}>Notes</label>
              <input
                value={movForm.notes}
                onChange={(e) => setMovForm({ ...movForm, notes: e.target.value })}
                placeholder="Optional note"
                className={inputCls}
              />
            </div>
          </div>

          <div className="flex justify-end gap-2 pt-2 border-t border-slate-200 dark:border-slate-700">
            <button
              type="button"
              onClick={() => setMovModalOpen(false)}
              className="px-3 py-1.5 text-xs font-medium border border-slate-300 dark:border-slate-600 rounded-lg"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={savingMov}
              className="px-4 py-1.5 text-xs font-medium text-white bg-indigo-700 rounded-lg hover:bg-indigo-800"
            >
              {savingMov ? 'Saving...' : 'Save Movement'}
            </button>
          </div>
        </form>
      </Modal>

      <ConfirmDialog {...confirmProps} />
    </div>
  );
}
