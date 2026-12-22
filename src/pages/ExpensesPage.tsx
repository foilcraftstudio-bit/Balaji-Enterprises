import { useEffect, useMemo, useRef, useState } from 'react';
import {
  CalendarClock,
  Check,
  Download,
  Eye,
  EyeOff,
  FolderCog,
  History,
  Info,
  Pause,
  Pencil,
  Play,
  Plus,
  Receipt,
  Repeat,
  RotateCcw,
  Trash2,
} from 'lucide-react';
import { ConfirmDialog, useConfirmDialog } from '../components/ConfirmDialog.tsx';
import { EmptyState } from '../components/EmptyState.tsx';
import { Modal } from '../components/Modal.tsx';
import { TableSkeleton } from '../components/Skeleton.tsx';
import { useToast } from '../components/ToastProvider.tsx';
import type { Expense, ExpenseCategory, ExpenseTemplate, UserRole } from '../types.ts';
import { apiFetch } from '../utils/api.ts';
import {
  CATEGORY_NOTES,
  computeExpensesTotals,
  EXPENSE_PAYMENT_MODES,
  filterExpenses,
  GENERAL_EXPENSE_NOTE,
  getDueTemplatesForMonth,
  resolveExpenseCategoryName,
} from '../utils/expenses.ts';
import { formatDDMMYYYY, formatINR, formatMonthLabel, todayISO } from '../utils/format.ts';
import {
  detectDatePreset,
  EXPENSE_DATE_PRESETS,
  getDatePresetRange,
} from '../utils/listFilters.ts';

type ExpensesTab = 'expenses' | 'templates' | 'categories';

export function ExpensesPage({
  role,
  refreshTick = 0,
  onOpenHistory,
  onDataChanged,
}: {
  role: UserRole;
  refreshTick?: number;
  onOpenHistory: (table: string, id: number, label: string) => void;
  onDataChanged?: () => void;
}) {
  const [activeTab, setActiveTab] = useState<ExpensesTab>('expenses');
  const [expenses, setExpenses] = useState<Expense[]>([]);
  const [categories, setCategories] = useState<ExpenseCategory[]>([]);
  const [templates, setTemplates] = useState<ExpenseTemplate[]>([]);
  const [loading, setLoading] = useState(true);
  const [dataLoaded, setDataLoaded] = useState(false);

  // Filters
  const [fromDate, setFromDate] = useState('');
  const [toDate, setToDate] = useState('');
  const [categoryFilter, setCategoryFilter] = useState('all');
  const [modeFilter, setModeFilter] = useState('all');
  const [exporting, setExporting] = useState(false);

  // Fast Entry Form (also handles Recording from a recurring template)
  const formRef = useRef<HTMLFormElement>(null);
  const [editId, setEditId] = useState<number | null>(null);
  const [formError, setFormError] = useState('');
  const [saving, setSaving] = useState(false);
  const [prefilledTemplateName, setPrefilledTemplateName] = useState('');
  const [form, setForm] = useState({
    expense_date: todayISO(),
    category_id: '',
    template_id: null as number | null,
    amount: '',
    gst_amount: '',
    payment_mode: 'Cash' as (typeof EXPENSE_PAYMENT_MODES)[number],
    paid_to: '',
    notes: '',
  });

  // Template Modal (Admin)
  const [tplModalOpen, setTplModalOpen] = useState(false);
  const [editTplId, setEditTplId] = useState<number | null>(null);
  const [tplErr, setTplErr] = useState('');
  const [savingTpl, setSavingTpl] = useState(false);
  const [tplForm, setTplForm] = useState({
    name: '',
    category_id: '',
    default_amount: '',
    due_day: '5',
    payment_mode: 'Bank' as (typeof EXPENSE_PAYMENT_MODES)[number],
    paid_to: '',
    notes: '',
  });

  // Category management (Admin)
  const [newCatName, setNewCatName] = useState('');
  const [newCatPnl, setNewCatPnl] = useState(true);
  const [addingCat, setAddingCat] = useState(false);
  const [editingCatId, setEditingCatId] = useState<number | null>(null);
  const [editingCatName, setEditingCatName] = useState('');

  const { showSuccess, showError } = useToast();
  const { confirmProps, requestConfirm } = useConfirmDialog();

  const today = todayISO();

  const load = async () => {
    if (!dataLoaded) setLoading(true);
    try {
      const [expRes, catRes, tplRes] = await Promise.all([
        apiFetch<Expense[]>('/api/expenses'),
        apiFetch<ExpenseCategory[]>('/api/expense-categories'),
        apiFetch<ExpenseTemplate[]>('/api/expense-templates'),
      ]);
      setExpenses(expRes);
      setCategories(catRes);
      setTemplates(tplRes);
      setDataLoaded(true);

      const firstVisible = catRes.find((c) => !c.is_hidden) || catRes[0];
      if (!form.category_id && firstVisible) {
        setForm((prev) => ({ ...prev, category_id: String(firstVisible.id) }));
      }
      if (!tplForm.category_id && firstVisible) {
        setTplForm((prev) => ({ ...prev, category_id: String(firstVisible.id) }));
      }
    } catch (err: any) {
      showError(`Failed to load expenses: ${err?.message || 'Error'}`);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [refreshTick]);

  const categoryMap = useMemo(
    () => new Map<number, ExpenseCategory>(categories.map((c) => [c.id, c])),
    [categories]
  );

  const visibleCategories = useMemo(
    () => categories.filter((c) => !c.is_hidden),
    [categories]
  );

  const formCategoryOptions = useMemo(() => {
    const selectedId = Number(form.category_id);
    return categories.filter((c) => !c.is_hidden || c.id === selectedId);
  }, [categories, form.category_id]);

  const resetEntryForm = (cats = categories) => {
    const defaultCat = cats.find((c) => !c.is_hidden) || cats[0];
    setEditId(null);
    setPrefilledTemplateName('');
    setFormError('');
    setForm({
      expense_date: todayISO(),
      category_id: defaultCat ? String(defaultCat.id) : '',
      template_id: null,
      amount: '',
      gst_amount: '',
      payment_mode: 'Cash',
      paid_to: '',
      notes: '',
    });
  };

  const selectedFormCategoryName = useMemo(() => {
    const id = Number(form.category_id);
    return categoryMap.get(id)?.name || '';
  }, [categoryMap, form.category_id]);

  const selectedCategoryNote = CATEGORY_NOTES[selectedFormCategoryName] || '';

  const dueTemplates = useMemo(
    () => getDueTemplatesForMonth({ templates, expenses, asOfDate: today }),
    [templates, expenses, today]
  );

  const activePreset = useMemo(
    () => detectDatePreset(fromDate, toDate, today, EXPENSE_DATE_PRESETS),
    [fromDate, toDate, today]
  );

  const hasActiveFilters = Boolean(
    fromDate || toDate || categoryFilter !== 'all' || modeFilter !== 'all'
  );

  const clearFilters = () => {
    setFromDate('');
    setToDate('');
    setCategoryFilter('all');
    setModeFilter('all');
  };

  const filtered = useMemo(
    () =>
      filterExpenses(expenses, {
        fromDate,
        toDate,
        categoryId: categoryFilter,
        paymentMode: modeFilter,
      }),
    [expenses, fromDate, toDate, categoryFilter, modeFilter]
  );

  const totals = useMemo(
    () => computeExpensesTotals(filtered, categories),
    [filtered, categories]
  );

  const handleSaveExpense = async (e: React.FormEvent) => {
    e.preventDefault();
    setFormError('');

    const amt = Number(form.amount);
    if (!Number.isFinite(amt) || amt <= 0) {
      const m = 'Expense amount must be greater than 0.';
      setFormError(m);
      showError(m);
      return;
    }

    const gst = form.gst_amount.trim() === '' ? 0 : Number(form.gst_amount);
    if (!Number.isFinite(gst) || gst < 0) {
      const m = 'GST amount cannot be negative.';
      setFormError(m);
      showError(m);
      return;
    }

    setSaving(true);
    try {
      const payload = {
        expense_date: form.expense_date,
        category_id: Number(form.category_id),
        template_id: form.template_id,
        amount: amt,
        gst_amount: gst,
        payment_mode: form.payment_mode,
        paid_to: form.paid_to,
        notes: form.notes,
      };
      if (editId) {
        await apiFetch(`/api/expenses/${editId}`, {
          method: 'PUT',
          body: JSON.stringify(payload),
        });
        showSuccess('Expense updated');
      } else {
        await apiFetch('/api/expenses', {
          method: 'POST',
          body: JSON.stringify(payload),
        });
        showSuccess('Expense saved');
      }
      resetEntryForm();
      await load();
      onDataChanged?.();
    } catch (err: any) {
      const msg = err?.message || 'Failed to save expense';
      setFormError(msg);
      showError(`Failed to save: ${msg}`);
    } finally {
      setSaving(false);
    }
  };

  const handleRecordFromTemplate = (tpl: ExpenseTemplate) => {
    setEditId(null);
    setPrefilledTemplateName(tpl.name);
    setFormError('');
    setForm({
      expense_date: todayISO(),
      category_id: String(tpl.category_id),
      template_id: tpl.id,
      amount: tpl.default_amount > 0 ? String(tpl.default_amount) : '',
      gst_amount: '',
      payment_mode: tpl.payment_mode,
      paid_to: tpl.paid_to || '',
      notes: tpl.notes || '',
    });
    setActiveTab('expenses');
    formRef.current?.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
  };

  const handleEditExpense = (exp: Expense) => {
    setEditId(exp.id);
    setPrefilledTemplateName(exp.template_name || '');
    setFormError('');
    setForm({
      expense_date: exp.expense_date,
      category_id: String(exp.category_id),
      template_id: exp.template_id,
      amount: String(exp.amount),
      gst_amount: exp.gst_amount > 0 ? String(exp.gst_amount) : '',
      payment_mode: exp.payment_mode,
      paid_to: exp.paid_to || '',
      notes: exp.notes || '',
    });
    setActiveTab('expenses');
    formRef.current?.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
  };

  const handleDeleteExpense = (exp: Expense) => {
    const catName = resolveExpenseCategoryName(exp, categoryMap);
    const label = exp.paid_to ? `${catName} — ${exp.paid_to}` : catName;
    requestConfirm({
      title: 'Delete Expense?',
      message: `Are you sure you want to move expense "${label}" (${formatINR(exp.total)} on ${formatDDMMYYYY(exp.expense_date)}) to Trash? Admin can restore it later.`,
      confirmLabel: 'Move to Trash',
      tone: 'danger',
      onConfirm: async () => {
        try {
          await apiFetch(`/api/expenses/${exp.id}`, { method: 'DELETE' });
          showSuccess(`Expense "${label}" moved to Trash`);
          if (editId === exp.id) resetEntryForm();
          await load();
          onDataChanged?.();
        } catch (err: any) {
          showError(`Failed to delete: ${err?.message || 'Error'}`);
        }
      },
    });
  };

  // Templates handlers (Admin)
  const openCreateTemplate = () => {
    const firstCat = visibleCategories[0] || categories[0];
    setEditTplId(null);
    setTplErr('');
    setTplForm({
      name: '',
      category_id: firstCat ? String(firstCat.id) : '',
      default_amount: '',
      due_day: '5',
      payment_mode: 'Bank',
      paid_to: '',
      notes: '',
    });
    setTplModalOpen(true);
  };

  const openEditTemplate = (tpl: ExpenseTemplate) => {
    setEditTplId(tpl.id);
    setTplErr('');
    setTplForm({
      name: tpl.name,
      category_id: String(tpl.category_id),
      default_amount: String(tpl.default_amount),
      due_day: String(tpl.due_day),
      payment_mode: tpl.payment_mode,
      paid_to: tpl.paid_to || '',
      notes: tpl.notes || '',
    });
    setTplModalOpen(true);
  };

  const handleSaveTemplate = async (e: React.FormEvent) => {
    e.preventDefault();
    setTplErr('');
    const amt = tplForm.default_amount.trim() === '' ? 0 : Number(tplForm.default_amount);
    if (!Number.isFinite(amt) || amt < 0) {
      const m = 'Default amount must be 0 or greater.';
      setTplErr(m);
      showError(m);
      return;
    }
    const day = Number(tplForm.due_day);
    if (!Number.isInteger(day) || day < 1 || day > 31) {
      const m = 'Due day must be a whole number between 1 and 31.';
      setTplErr(m);
      showError(m);
      return;
    }

    setSavingTpl(true);
    try {
      const payload = {
        name: tplForm.name,
        category_id: Number(tplForm.category_id),
        default_amount: amt,
        due_day: day,
        payment_mode: tplForm.payment_mode,
        paid_to: tplForm.paid_to,
        notes: tplForm.notes,
      };
      if (editTplId) {
        await apiFetch(`/api/expense-templates/${editTplId}`, {
          method: 'PUT',
          body: JSON.stringify(payload),
        });
        showSuccess('Recurring template updated');
      } else {
        await apiFetch('/api/expense-templates', {
          method: 'POST',
          body: JSON.stringify(payload),
        });
        showSuccess('Recurring template saved');
      }
      setTplModalOpen(false);
      await load();
      onDataChanged?.();
    } catch (err: any) {
      const msg = err?.message || 'Failed to save template';
      setTplErr(msg);
      showError(`Failed to save template: ${msg}`);
    } finally {
      setSavingTpl(false);
    }
  };

  const togglePauseTemplate = async (tpl: ExpenseTemplate) => {
    try {
      const nextPaused = tpl.is_paused ? 0 : 1;
      await apiFetch(`/api/expense-templates/${tpl.id}`, {
        method: 'PUT',
        body: JSON.stringify({ is_paused: nextPaused }),
      });
      showSuccess(nextPaused ? `Template "${tpl.name}" paused` : `Template "${tpl.name}" resumed`);
      await load();
      onDataChanged?.();
    } catch (err: any) {
      showError(`Failed to update template: ${err?.message || 'Error'}`);
    }
  };

  const handleDeleteTemplate = (tpl: ExpenseTemplate) => {
    requestConfirm({
      title: 'Delete Recurring Template?',
      message: `Are you sure you want to move recurring template "${tpl.name}" to Trash? Existing recorded expenses will not be deleted, and Admin can restore the template later.`,
      confirmLabel: 'Move to Trash',
      tone: 'danger',
      onConfirm: async () => {
        try {
          await apiFetch(`/api/expense-templates/${tpl.id}`, { method: 'DELETE' });
          showSuccess(`Template "${tpl.name}" moved to Trash`);
          await load();
          onDataChanged?.();
        } catch (err: any) {
          showError(`Failed to delete template: ${err?.message || 'Error'}`);
        }
      },
    });
  };

  // Categories handlers (Admin)
  const handleAddCategory = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newCatName.trim()) return;
    setAddingCat(true);
    try {
      await apiFetch('/api/expense-categories', {
        method: 'POST',
        body: JSON.stringify({ name: newCatName.trim(), include_in_pnl: newCatPnl }),
      });
      setNewCatName('');
      setNewCatPnl(true);
      showSuccess('Category added');
      await load();
      onDataChanged?.();
    } catch (err: any) {
      showError(`Failed to add category: ${err?.message || 'Error'}`);
    } finally {
      setAddingCat(false);
    }
  };

  const handleRenameCategory = async (cat: ExpenseCategory) => {
    const trimmed = editingCatName.trim();
    if (!trimmed) {
      showError('Category name is required.');
      return;
    }
    try {
      await apiFetch(`/api/expense-categories/${cat.id}`, {
        method: 'PUT',
        body: JSON.stringify({ name: trimmed }),
      });
      setEditingCatId(null);
      showSuccess(`Category renamed to "${trimmed}"`);
      await load();
      onDataChanged?.();
    } catch (err: any) {
      showError(`Failed to rename category: ${err?.message || 'Error'}`);
    }
  };

  const toggleCategoryFlag = async (
    cat: ExpenseCategory,
    field: 'include_in_pnl' | 'is_hidden',
    nextVal: boolean
  ) => {
    try {
      await apiFetch(`/api/expense-categories/${cat.id}`, {
        method: 'PUT',
        body: JSON.stringify({ [field]: nextVal }),
      });
      showSuccess(
        field === 'include_in_pnl'
          ? `${cat.name}: Include in P&L ${nextVal ? 'ON' : 'OFF'}`
          : `${cat.name}: ${nextVal ? 'Hidden from new entries' : 'Visible in dropdowns'}`
      );
      await load();
      onDataChanged?.();
    } catch (err: any) {
      showError(`Failed to update category: ${err?.message || 'Error'}`);
    }
  };

  const handleExportCsv = async () => {
    setExporting(true);
    try {
      const { exportFilteredExpensesCsv } = await import('../utils/listExport.ts');
      exportFilteredExpensesCsv(filtered, categories);
      showSuccess('Filtered expenses CSV exported');
    } catch (err: any) {
      showError(`Failed to export CSV: ${err?.message || 'Error'}`);
    } finally {
      setExporting(false);
    }
  };

  const handleExportExcel = async () => {
    setExporting(true);
    try {
      const { exportFilteredExpensesExcel } = await import('../utils/listExport.ts');
      await exportFilteredExpensesExcel(filtered, categories);
      showSuccess('Filtered expenses Excel exported');
    } catch (err: any) {
      showError(`Failed to export Excel: ${err?.message || 'Error'}`);
    } finally {
      setExporting(false);
    }
  };

  const previewAmount = Math.max(0, Number(form.amount) || 0);
  const previewGst = Math.max(0, Number(form.gst_amount) || 0);
  const previewTotal = previewAmount + previewGst;

  const inputCls =
    'w-full px-3 py-1.5 bg-white dark:bg-slate-800 text-slate-900 dark:text-slate-100 border border-slate-300 dark:border-slate-700 rounded-lg';
  const labelCls = 'block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1';

  return (
    <div className="space-y-4">
      {/* Sub-navigation for Admin + Export */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-1.5">
          <button
            type="button"
            onClick={() => setActiveTab('expenses')}
            className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium border transition-colors ${
              activeTab === 'expenses'
                ? 'bg-indigo-600 text-white border-indigo-600'
                : 'bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-200 border-slate-200 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-800'
            }`}
          >
            <Receipt className="w-3.5 h-3.5" /> Daily Expenses
          </button>
          {role === 'Admin' && (
            <>
              <button
                type="button"
                onClick={() => setActiveTab('templates')}
                className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium border transition-colors ${
                  activeTab === 'templates'
                    ? 'bg-indigo-600 text-white border-indigo-600'
                    : 'bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-200 border-slate-200 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-800'
                }`}
              >
                <Repeat className="w-3.5 h-3.5" /> Recurring Templates ({templates.length})
              </button>
              <button
                type="button"
                onClick={() => setActiveTab('categories')}
                className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium border transition-colors ${
                  activeTab === 'categories'
                    ? 'bg-indigo-600 text-white border-indigo-600'
                    : 'bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-200 border-slate-200 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-800'
                }`}
              >
                <FolderCog className="w-3.5 h-3.5" /> Categories ({categories.length})
              </button>
            </>
          )}
        </div>

        {activeTab === 'expenses' && role === 'Admin' && (
          <div className="flex items-center gap-1.5">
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
          </div>
        )}
      </div>

      {/* General Guidance Note */}
      <div className="bg-amber-50/80 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-800 rounded-xl px-4 py-2.5 text-xs text-amber-900 dark:text-amber-200 flex items-start gap-2">
        <Info className="w-4 h-4 shrink-0 mt-0.5 text-amber-700 dark:text-amber-400" />
        <span>{GENERAL_EXPENSE_NOTE}</span>
      </div>

      {activeTab === 'expenses' && (
        <>
          {/* Due This Month Box */}
          {!loading && dueTemplates.length > 0 && (
            <div className="bg-white dark:bg-slate-900 border border-indigo-200 dark:border-indigo-900 rounded-xl p-4 space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <CalendarClock className="w-4 h-4 text-indigo-700 dark:text-indigo-400 shrink-0" />
                  <div>
                    <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                      Due this month ({formatMonthLabel(today.slice(0, 7))} · {dueTemplates.length} item{dueTemplates.length === 1 ? '' : 's'})
                    </h3>
                    <p className="text-[11px] text-slate-500 dark:text-slate-400">
                      Nothing is created automatically. Click &ldquo;Record now&rdquo; to pre-fill the form below and verify before saving.
                    </p>
                  </div>
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2.5">
                {dueTemplates.map((item) => {
                  const t = item.template;
                  const catName = categoryMap.get(t.category_id)?.name || t.category_name || '';
                  return (
                    <div
                      key={t.id}
                      className="p-3 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800/60 flex flex-col justify-between gap-2"
                    >
                      <div className="space-y-1 text-xs">
                        <div className="flex items-start justify-between gap-2">
                          <span className="font-semibold text-slate-900 dark:text-slate-100">{t.name}</span>
                          <span
                            className={`px-2 py-0.5 rounded-full text-[10px] font-semibold shrink-0 ${
                              item.isOverdueInMonth
                                ? 'bg-red-100 text-red-900 dark:bg-red-950 dark:text-red-200'
                                : item.isDueToday
                                  ? 'bg-amber-100 text-amber-900 dark:bg-amber-950 dark:text-amber-200'
                                  : 'bg-slate-200 text-slate-700 dark:bg-slate-700 dark:text-slate-200'
                            }`}
                          >
                            Due {formatDDMMYYYY(item.effectiveDueDate)}
                          </span>
                        </div>
                        <div className="text-slate-600 dark:text-slate-300">
                          {catName} · <span className="font-mono font-semibold">{formatINR(t.default_amount)}</span> · {t.payment_mode}
                        </div>
                        {t.paid_to && (
                          <div className="text-[11px] text-slate-500 dark:text-slate-400">
                            Paid to: {t.paid_to}
                          </div>
                        )}
                      </div>

                      <button
                        type="button"
                        onClick={() => handleRecordFromTemplate(t)}
                        className="inline-flex items-center justify-center gap-1 px-2.5 py-1.5 text-xs font-medium text-white bg-indigo-700 rounded-lg hover:bg-indigo-800"
                      >
                        Record now
                      </button>
                    </div>
                  );
                })}
              </div>
            </div>
          )}

          {/* Fast Entry Form */}
          <form
            ref={formRef}
            onSubmit={handleSaveExpense}
            className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-4 space-y-3 text-sm"
          >
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                  {editId ? `Edit Expense #${editId}` : 'Fast Entry — Record Expense'}
                </h3>
                {prefilledTemplateName && !editId && (
                  <p className="text-[11px] text-indigo-700 dark:text-indigo-300 mt-0.5">
                    Pre-filled from recurring template: <strong>{prefilledTemplateName}</strong> (check date &amp; amount before saving)
                  </p>
                )}
              </div>
              {(editId || prefilledTemplateName) && (
                <button
                  type="button"
                  onClick={() => resetEntryForm()}
                  className="text-xs text-slate-600 dark:text-slate-300 hover:underline"
                >
                  Cancel edit / Clear pre-fill
                </button>
              )}
            </div>

            {formError && (
              <div className="p-2.5 bg-red-50 dark:bg-red-950/60 border border-red-200 dark:border-red-800 text-xs text-red-700 dark:text-red-200 rounded-lg">
                {formError}
              </div>
            )}

            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
              <div>
                <label className={labelCls}>Date *</label>
                <input
                  type="date"
                  required
                  value={form.expense_date}
                  onChange={(e) => setForm({ ...form, expense_date: e.target.value })}
                  aria-label="Expense Date"
                  className={inputCls}
                />
              </div>

              <div>
                <label className={labelCls}>Category *</label>
                <select
                  required
                  value={form.category_id}
                  onChange={(e) => setForm({ ...form, category_id: e.target.value })}
                  aria-label="Expense Category"
                  className={inputCls}
                >
                  {formCategoryOptions.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.name}{c.is_hidden ? ' (Hidden)' : ''}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label className={labelCls}>Amount (Before GST, ₹) *</label>
                <input
                  type="number"
                  step="any"
                  min="0.01"
                  required
                  placeholder="0.00"
                  value={form.amount}
                  onChange={(e) => setForm({ ...form, amount: e.target.value })}
                  aria-label="Expense Amount"
                  className={`${inputCls} font-mono`}
                />
              </div>

              <div>
                <label className={labelCls}>Payment Mode *</label>
                <select
                  value={form.payment_mode}
                  onChange={(e) =>
                    setForm({
                      ...form,
                      payment_mode: e.target.value as (typeof EXPENSE_PAYMENT_MODES)[number],
                    })
                  }
                  aria-label="Payment Mode"
                  className={inputCls}
                >
                  {EXPENSE_PAYMENT_MODES.map((m) => (
                    <option key={m} value={m}>{m}</option>
                  ))}
                </select>
              </div>

              <div>
                <label className={labelCls}>Paid To</label>
                <input
                  value={form.paid_to}
                  onChange={(e) => setForm({ ...form, paid_to: e.target.value })}
                  placeholder="e.g., Ramesh Tempo / Tea stall"
                  className={inputCls}
                />
              </div>

              <div>
                <label className={labelCls}>GST amount (only if you hold a valid GST bill)</label>
                <input
                  type="number"
                  step="any"
                  min="0"
                  placeholder="Optional (leave empty if none)"
                  value={form.gst_amount}
                  onChange={(e) => setForm({ ...form, gst_amount: e.target.value })}
                  aria-label="Expense GST Amount"
                  className={`${inputCls} font-mono`}
                />
              </div>

              <div className="sm:col-span-2">
                <label className={labelCls}>Notes</label>
                <input
                  value={form.notes}
                  onChange={(e) => setForm({ ...form, notes: e.target.value })}
                  placeholder="Optional description or receipt ref"
                  className={inputCls}
                />
              </div>
            </div>

            {selectedCategoryNote && (
              <div className="p-2.5 rounded-lg bg-blue-50 dark:bg-blue-950/50 border border-blue-200 dark:border-blue-800 text-xs text-blue-900 dark:text-blue-200">
                <strong>{selectedFormCategoryName}:</strong> {selectedCategoryNote}
              </div>
            )}

            <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
              <div className="text-xs text-slate-600 dark:text-slate-300">
                {previewAmount > 0 && (
                  <span>
                    Pre-GST: <strong className="font-mono">{formatINR(previewAmount)}</strong>
                    {previewGst > 0 && (
                      <> · GST: <strong className="font-mono">{formatINR(previewGst)}</strong></>
                    )}
                    {' · '}Total: <strong className="font-mono text-indigo-700 dark:text-indigo-300">{formatINR(previewTotal)}</strong>
                  </span>
                )}
              </div>
              <button
                type="submit"
                disabled={saving}
                className="inline-flex items-center gap-1.5 px-4 py-1.5 text-xs font-medium text-white bg-indigo-700 rounded-lg hover:bg-indigo-800 disabled:opacity-60"
              >
                <Plus className="w-3.5 h-3.5" />
                {saving ? 'Saving...' : editId ? 'Update Expense' : 'Save Expense'}
              </button>
            </div>
          </form>

          {/* Filters */}
          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-3 sm:p-4 space-y-3 text-xs">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex flex-wrap items-center gap-1.5">
                {EXPENSE_DATE_PRESETS.map((p) => {
                  const isSelected = activePreset === p.key;
                  return (
                    <button
                      key={p.key}
                      type="button"
                      onClick={() => {
                        const range = getDatePresetRange(p.key, today);
                        setFromDate(range.fromDate);
                        setToDate(range.toDate);
                      }}
                      className={`px-2.5 py-1 rounded-lg font-medium border transition-colors ${
                        isSelected
                          ? 'bg-indigo-600 text-white border-indigo-600'
                          : 'bg-slate-50 dark:bg-slate-800 text-slate-700 dark:text-slate-200 border-slate-200 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-700'
                      }`}
                    >
                      {p.label}
                    </button>
                  );
                })}
              </div>

              {hasActiveFilters && (
                <button
                  type="button"
                  onClick={clearFilters}
                  className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-medium text-slate-700 dark:text-slate-200 bg-white dark:bg-slate-800 border border-slate-300 dark:border-slate-700 rounded-lg hover:bg-slate-50 dark:hover:bg-slate-700"
                >
                  <RotateCcw className="w-3.5 h-3.5" /> Clear filters
                </button>
              )}
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2.5 items-end">
              <div>
                <label className="block text-[11px] font-medium text-slate-600 dark:text-slate-400 mb-1">
                  From Date {fromDate ? `(${formatDDMMYYYY(fromDate)})` : ''}
                </label>
                <input
                  type="date"
                  value={fromDate}
                  onChange={(e) => setFromDate(e.target.value)}
                  aria-label="Expense From Date"
                  className="w-full px-2.5 py-1.5 text-xs bg-white dark:bg-slate-800 text-slate-900 dark:text-slate-100 border border-slate-300 dark:border-slate-700 rounded-lg"
                />
              </div>
              <div>
                <label className="block text-[11px] font-medium text-slate-600 dark:text-slate-400 mb-1">
                  To Date {toDate ? `(${formatDDMMYYYY(toDate)})` : ''}
                </label>
                <input
                  type="date"
                  value={toDate}
                  onChange={(e) => setToDate(e.target.value)}
                  aria-label="Expense To Date"
                  className="w-full px-2.5 py-1.5 text-xs bg-white dark:bg-slate-800 text-slate-900 dark:text-slate-100 border border-slate-300 dark:border-slate-700 rounded-lg"
                />
              </div>
              <div>
                <label className="block text-[11px] font-medium text-slate-600 dark:text-slate-400 mb-1">Category</label>
                <select
                  value={categoryFilter}
                  onChange={(e) => setCategoryFilter(e.target.value)}
                  aria-label="Filter Expense Category"
                  className="w-full px-2.5 py-1.5 text-xs bg-white dark:bg-slate-800 text-slate-900 dark:text-slate-100 border border-slate-300 dark:border-slate-700 rounded-lg"
                >
                  <option value="all">All Categories</option>
                  {categories.map((c) => (
                    <option key={c.id} value={String(c.id)}>
                      {c.name}{c.is_hidden ? ' (Hidden)' : ''}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block text-[11px] font-medium text-slate-600 dark:text-slate-400 mb-1">Payment Mode</label>
                <select
                  value={modeFilter}
                  onChange={(e) => setModeFilter(e.target.value)}
                  aria-label="Filter Payment Mode"
                  className="w-full px-2.5 py-1.5 text-xs bg-white dark:bg-slate-800 text-slate-900 dark:text-slate-100 border border-slate-300 dark:border-slate-700 rounded-lg"
                >
                  <option value="all">All Modes</option>
                  {EXPENSE_PAYMENT_MODES.map((m) => (
                    <option key={m} value={m}>{m}</option>
                  ))}
                </select>
              </div>
            </div>
          </div>

          {/* Totals Bar */}
          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-3 space-y-2.5 text-xs">
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
              <div>
                <div className="text-[11px] text-slate-500 dark:text-slate-400">Entries</div>
                <div className="text-sm font-bold font-mono text-slate-900 dark:text-slate-100 mt-0.5">{totals.count}</div>
              </div>
              <div>
                <div className="text-[11px] text-slate-500 dark:text-slate-400">Amount (Before GST)</div>
                <div className="text-sm font-bold font-mono text-slate-900 dark:text-slate-100 mt-0.5">{formatINR(totals.amountBeforeGst)}</div>
              </div>
              <div>
                <div className="text-[11px] text-slate-500 dark:text-slate-400">GST on Bills</div>
                <div className="text-sm font-bold font-mono text-slate-900 dark:text-slate-100 mt-0.5">{formatINR(totals.gstAmount)}</div>
              </div>
              <div>
                <div className="text-[11px] text-slate-500 dark:text-slate-400">Total Paid</div>
                <div className="text-sm font-bold font-mono text-indigo-700 dark:text-indigo-400 mt-0.5">{formatINR(totals.grandTotal)}</div>
              </div>
            </div>

            {totals.byCategory.length > 0 && (
              <div className="pt-2 border-t border-slate-100 dark:border-slate-800 flex flex-wrap gap-1.5 items-center">
                <span className="text-[11px] font-medium text-slate-500 dark:text-slate-400 mr-1">
                  By category:
                </span>
                {totals.byCategory.map((c) => (
                  <span
                    key={c.categoryId}
                    className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] bg-slate-100 dark:bg-slate-800 text-slate-800 dark:text-slate-200 border border-slate-200 dark:border-slate-700"
                  >
                    <span>{c.categoryName}:</span>
                    <strong className="font-mono">{formatINR(c.total)}</strong>
                  </span>
                ))}
              </div>
            )}
          </div>

          {/* Expenses Table */}
          {loading ? (
            <TableSkeleton rows={6} cols={5} />
          ) : expenses.length === 0 ? (
            <div className="border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden">
              <EmptyState
                icon={<Receipt className="w-5 h-5" />}
                title="No daily expenses recorded yet"
                description="Use the fast entry form above to record cash or UPI shop expenses."
                actionLabel="Focus Form"
                onAction={() => formRef.current?.scrollIntoView({ behavior: 'smooth' })}
              />
            </div>
          ) : filtered.length === 0 ? (
            <div className="border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden">
              <EmptyState
                icon={<Receipt className="w-5 h-5" />}
                title="No expenses match these filters"
                description="Adjust the date range, category, or payment mode filters."
                actionLabel={hasActiveFilters ? 'Clear filters' : 'Focus Form'}
                onAction={hasActiveFilters ? clearFilters : () => formRef.current?.scrollIntoView({ behavior: 'smooth' })}
              />
            </div>
          ) : (
            <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden">
              <div className="overflow-x-auto">
                <table className="w-full min-w-[660px] text-left text-xs">
                  <thead className="bg-slate-50 dark:bg-slate-800/80 border-b border-slate-200 dark:border-slate-800 text-slate-600 dark:text-slate-300 uppercase">
                    <tr>
                      <th className="px-4 py-3">Date</th>
                      <th className="px-4 py-3">Category &amp; Details</th>
                      <th className="px-4 py-3">Mode</th>
                      <th className="px-4 py-3 text-right">Amount</th>
                      <th className="px-4 py-3 text-right">GST</th>
                      <th className="px-4 py-3 text-right">Total</th>
                      <th className="px-4 py-3 text-right">Actions</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                    {filtered.map((exp) => {
                      const catName = resolveExpenseCategoryName(exp, categoryMap);
                      return (
                        <tr key={exp.id} className="hover:bg-slate-50 dark:hover:bg-slate-800/60">
                          <td className="px-4 py-3 font-mono whitespace-nowrap text-slate-700 dark:text-slate-300">
                            {formatDDMMYYYY(exp.expense_date)}
                          </td>
                          <td className="px-4 py-3">
                            <div className="flex flex-wrap items-center gap-1.5">
                              <span className="font-semibold text-slate-900 dark:text-slate-100">{catName}</span>
                              {exp.template_name && (
                                <span className="px-1.5 py-0.5 rounded text-[10px] font-medium bg-indigo-50 text-indigo-800 dark:bg-indigo-950/60 dark:text-indigo-200">
                                  Recurring
                                </span>
                              )}
                            </div>
                            <div className="text-slate-600 dark:text-slate-300">
                              {exp.paid_to ? `To: ${exp.paid_to}` : ''}
                              {exp.paid_to && exp.notes ? ' · ' : ''}
                              {exp.notes || (!exp.paid_to ? '—' : '')}
                            </div>
                          </td>
                          <td className="px-4 py-3 whitespace-nowrap">{exp.payment_mode}</td>
                          <td className="px-4 py-3 text-right font-mono whitespace-nowrap">{formatINR(exp.amount)}</td>
                          <td className="px-4 py-3 text-right font-mono whitespace-nowrap text-slate-500 dark:text-slate-400">
                            {exp.gst_amount > 0 ? formatINR(exp.gst_amount) : '—'}
                          </td>
                          <td className="px-4 py-3 text-right font-mono font-semibold whitespace-nowrap text-slate-900 dark:text-slate-100">
                            {formatINR(exp.total)}
                          </td>
                          <td className="px-4 py-3 text-right whitespace-nowrap">
                            <div className="inline-flex items-center gap-1">
                              <button
                                type="button"
                                onClick={() => onOpenHistory('expenses', exp.id, `${catName} #${exp.id}`)}
                                className="p-1.5 text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 rounded"
                                title="Change History"
                              >
                                <History className="w-3.5 h-3.5" />
                              </button>
                              <button
                                type="button"
                                onClick={() => handleEditExpense(exp)}
                                className="p-1.5 text-indigo-700 dark:text-indigo-300 hover:bg-indigo-50 dark:hover:bg-indigo-950 rounded"
                                title="Edit"
                              >
                                <Pencil className="w-3.5 h-3.5" />
                              </button>
                              {role === 'Admin' && (
                                <button
                                  type="button"
                                  onClick={() => handleDeleteExpense(exp)}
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

      {/* ADMIN TAB: RECURRING TEMPLATES */}
      {activeTab === 'templates' && role === 'Admin' && (
        <div className="space-y-4">
          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-4 flex flex-wrap items-center justify-between gap-3">
            <div>
              <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                Recurring Monthly Expense Templates
              </h3>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                Unrecorded templates appear in &ldquo;Due this month&rdquo; on Daily Expenses. If due day is 29, 30, or 31, shorter months use the last day of the month.
              </p>
            </div>
            <button
              type="button"
              onClick={openCreateTemplate}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-white bg-indigo-700 rounded-lg hover:bg-indigo-800"
            >
              <Plus className="w-3.5 h-3.5" /> Add Template
            </button>
          </div>

          {loading ? (
            <TableSkeleton rows={4} cols={5} />
          ) : templates.length === 0 ? (
            <div className="border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden">
              <EmptyState
                icon={<Repeat className="w-5 h-5" />}
                title="No recurring expense templates yet"
                description="Create templates for monthly fixed bills like Rent, Electricity, or Telephone & Internet."
                actionLabel="+ Add Template"
                onAction={openCreateTemplate}
              />
            </div>
          ) : (
            <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden">
              <div className="overflow-x-auto">
                <table className="w-full min-w-[640px] text-left text-xs">
                  <thead className="bg-slate-50 dark:bg-slate-800/80 border-b border-slate-200 dark:border-slate-800 text-slate-600 dark:text-slate-300 uppercase">
                    <tr>
                      <th className="px-4 py-3">Template</th>
                      <th className="px-4 py-3">Category</th>
                      <th className="px-4 py-3 text-right">Due Day</th>
                      <th className="px-4 py-3 text-right">Default Amount</th>
                      <th className="px-4 py-3">Status</th>
                      <th className="px-4 py-3 text-right">Actions</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                    {templates.map((t) => (
                      <tr key={t.id} className="hover:bg-slate-50 dark:hover:bg-slate-800/60">
                        <td className="px-4 py-3">
                          <div className="font-semibold text-slate-900 dark:text-slate-100">{t.name}</div>
                          <div className="text-slate-500 dark:text-slate-400">
                            {t.payment_mode}{t.paid_to ? ` · To: ${t.paid_to}` : ''}
                          </div>
                        </td>
                        <td className="px-4 py-3">{categoryMap.get(t.category_id)?.name || t.category_name}</td>
                        <td className="px-4 py-3 text-right font-mono">Day {t.due_day}</td>
                        <td className="px-4 py-3 text-right font-mono font-semibold">{formatINR(t.default_amount)}</td>
                        <td className="px-4 py-3">
                          <span
                            className={`px-2 py-0.5 rounded-full text-[11px] font-medium ${
                              t.is_paused
                                ? 'bg-slate-200 text-slate-700 dark:bg-slate-700 dark:text-slate-200'
                                : 'bg-emerald-100 text-emerald-900 dark:bg-emerald-950/70 dark:text-emerald-200'
                            }`}
                          >
                            {t.is_paused ? 'Paused' : 'Active'}
                          </span>
                        </td>
                        <td className="px-4 py-3 text-right whitespace-nowrap">
                          <div className="inline-flex items-center gap-1">
                            <button
                              type="button"
                              onClick={() => onOpenHistory('expense_templates', t.id, t.name)}
                              className="p-1.5 text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 rounded"
                              title="Change History"
                            >
                              <History className="w-3.5 h-3.5" />
                            </button>
                            <button
                              type="button"
                              onClick={() => void togglePauseTemplate(t)}
                              className="p-1.5 text-amber-700 dark:text-amber-300 hover:bg-amber-50 dark:hover:bg-amber-950 rounded"
                              title={t.is_paused ? 'Resume' : 'Pause'}
                            >
                              {t.is_paused ? <Play className="w-3.5 h-3.5" /> : <Pause className="w-3.5 h-3.5" />}
                            </button>
                            <button
                              type="button"
                              onClick={() => openEditTemplate(t)}
                              className="p-1.5 text-indigo-700 dark:text-indigo-300 hover:bg-indigo-50 dark:hover:bg-indigo-950 rounded"
                              title="Edit"
                            >
                              <Pencil className="w-3.5 h-3.5" />
                            </button>
                            <button
                              type="button"
                              onClick={() => handleDeleteTemplate(t)}
                              className="p-1.5 text-red-600 dark:text-red-400 hover:bg-red-50 dark:hover:bg-red-950 rounded"
                              title="Soft Delete"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          </div>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          )}
        </div>
      )}

      {/* ADMIN TAB: CATEGORIES */}
      {activeTab === 'categories' && role === 'Admin' && (
        <div className="space-y-4">
          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-4 space-y-2">
            <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
              Expense Categories &amp; P&amp;L Inclusion
            </h3>
            <p className="text-xs text-slate-600 dark:text-slate-300 leading-relaxed">
              <strong>About &ldquo;Include in P&amp;L&rdquo;:</strong> Every category with &ldquo;Include in P&amp;L&rdquo; switched <strong>ON</strong> is added to Operating Expenses in the Monthly P&amp;L report. If a category (for example Paper and Materials or Foil Rolls) duplicates bills already entered in Purchases, switch &ldquo;Include in P&amp;L&rdquo; <strong>OFF</strong> so it is not counted twice in Profit &amp; Loss. Categories are never deleted—hiding a category only hides it from new entry dropdowns while keeping old expenses and reports intact.
            </p>
          </div>

          <form
            onSubmit={handleAddCategory}
            className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-4 flex flex-wrap items-end gap-3 text-xs"
          >
            <div className="flex-1 min-w-[200px]">
              <label className="block text-[11px] font-medium text-slate-600 dark:text-slate-400 mb-1">
                New Category Name
              </label>
              <input
                required
                value={newCatName}
                onChange={(e) => setNewCatName(e.target.value)}
                placeholder="e.g., Courier Charges"
                className={inputCls}
              />
            </div>
            <label className="inline-flex items-center gap-1.5 py-2 text-slate-700 dark:text-slate-200 cursor-pointer">
              <input
                type="checkbox"
                checked={newCatPnl}
                onChange={(e) => setNewCatPnl(e.target.checked)}
                className="rounded border-slate-300"
              />
              Include in P&amp;L
            </label>
            <button
              type="submit"
              disabled={addingCat}
              className="inline-flex items-center gap-1 px-3 py-1.5 text-xs font-medium text-white bg-indigo-700 rounded-lg hover:bg-indigo-800"
            >
              <Plus className="w-3.5 h-3.5" /> Add Category
            </button>
          </form>

          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden">
            <div className="overflow-x-auto">
              <table className="w-full min-w-[600px] text-left text-xs">
                <thead className="bg-slate-50 dark:bg-slate-800/80 border-b border-slate-200 dark:border-slate-800 text-slate-600 dark:text-slate-300 uppercase">
                  <tr>
                    <th className="px-4 py-3">Category Name</th>
                    <th className="px-4 py-3">Include in P&amp;L</th>
                    <th className="px-4 py-3">Visibility</th>
                    <th className="px-4 py-3 text-right">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                  {categories.map((cat) => (
                    <tr key={cat.id} className="hover:bg-slate-50 dark:hover:bg-slate-800/60">
                      <td className="px-4 py-2.5">
                        {editingCatId === cat.id ? (
                          <div className="flex items-center gap-1.5">
                            <input
                              value={editingCatName}
                              onChange={(e) => setEditingCatName(e.target.value)}
                              className="px-2 py-1 text-xs border border-slate-300 dark:border-slate-700 rounded bg-white dark:bg-slate-800"
                            />
                            <button
                              type="button"
                              onClick={() => void handleRenameCategory(cat)}
                              className="p-1 text-emerald-700 hover:bg-emerald-50 rounded"
                              title="Save name"
                            >
                              <Check className="w-3.5 h-3.5" />
                            </button>
                          </div>
                        ) : (
                          <span className="font-semibold text-slate-900 dark:text-slate-100">
                            {cat.name}
                          </span>
                        )}
                      </td>
                      <td className="px-4 py-2.5">
                        <button
                          type="button"
                          onClick={() => void toggleCategoryFlag(cat, 'include_in_pnl', !cat.include_in_pnl)}
                          className={`px-2.5 py-0.5 rounded-full text-[11px] font-semibold ${
                            cat.include_in_pnl
                              ? 'bg-emerald-100 text-emerald-900 dark:bg-emerald-950/70 dark:text-emerald-200'
                              : 'bg-slate-200 text-slate-700 dark:bg-slate-700 dark:text-slate-200'
                          }`}
                        >
                          {cat.include_in_pnl ? 'Yes (In P&L)' : 'No (Excluded from P&L)'}
                        </button>
                      </td>
                      <td className="px-4 py-2.5">
                        <button
                          type="button"
                          onClick={() => void toggleCategoryFlag(cat, 'is_hidden', !cat.is_hidden)}
                          className={`inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[11px] font-medium ${
                            cat.is_hidden
                              ? 'bg-amber-100 text-amber-900 dark:bg-amber-950/70 dark:text-amber-200'
                              : 'bg-slate-100 text-slate-700 dark:bg-slate-800 dark:text-slate-200'
                          }`}
                        >
                          {cat.is_hidden ? <EyeOff className="w-3 h-3" /> : <Eye className="w-3 h-3" />}
                          {cat.is_hidden ? 'Hidden' : 'Visible'}
                        </button>
                      </td>
                      <td className="px-4 py-2.5 text-right whitespace-nowrap">
                        <div className="inline-flex items-center gap-1">
                          <button
                            type="button"
                            onClick={() => onOpenHistory('expense_categories', cat.id, cat.name)}
                            className="p-1.5 text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 rounded"
                            title="Change History"
                          >
                            <History className="w-3.5 h-3.5" />
                          </button>
                          <button
                            type="button"
                            onClick={() => {
                              setEditingCatId(cat.id);
                              setEditingCatName(cat.name);
                            }}
                            className="p-1.5 text-indigo-700 dark:text-indigo-300 hover:bg-indigo-50 dark:hover:bg-indigo-950 rounded"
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

      {/* Template Create/Edit Modal */}
      <Modal
        open={tplModalOpen}
        onClose={() => setTplModalOpen(false)}
        title={editTplId ? 'Edit Recurring Template' : 'Add Recurring Expense Template'}
      >
        {tplErr && (
          <div className="mb-3 p-2.5 bg-red-50 dark:bg-red-950/60 border border-red-200 dark:border-red-800 text-xs text-red-700 dark:text-red-200 rounded-lg">
            {tplErr}
          </div>
        )}
        <form onSubmit={handleSaveTemplate} className="space-y-3 text-sm">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div className="sm:col-span-2">
              <label className={labelCls}>Template Name *</label>
              <input
                required
                value={tplForm.name}
                onChange={(e) => setTplForm({ ...tplForm, name: e.target.value })}
                placeholder="e.g., Workshop Monthly Rent / Fibre Internet"
                className={inputCls}
              />
            </div>

            <div>
              <label className={labelCls}>Category *</label>
              <select
                required
                value={tplForm.category_id}
                onChange={(e) => setTplForm({ ...tplForm, category_id: e.target.value })}
                className={inputCls}
              >
                {categories
                  .filter((c) => !c.is_hidden || c.id === Number(tplForm.category_id))
                  .map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.name}{c.is_hidden ? ' (Hidden)' : ''}
                    </option>
                  ))}
              </select>
            </div>

            <div>
              <label className={labelCls}>Day of Month Due (1–31) *</label>
              <input
                type="number"
                min={1}
                max={31}
                step={1}
                required
                value={tplForm.due_day}
                onChange={(e) => setTplForm({ ...tplForm, due_day: e.target.value })}
                className={`${inputCls} font-mono`}
              />
            </div>

            <div>
              <label className={labelCls}>Default Amount (₹)</label>
              <input
                type="number"
                step="any"
                min="0"
                value={tplForm.default_amount}
                onChange={(e) => setTplForm({ ...tplForm, default_amount: e.target.value })}
                placeholder="0.00"
                className={`${inputCls} font-mono`}
              />
            </div>

            <div>
              <label className={labelCls}>Payment Mode *</label>
              <select
                value={tplForm.payment_mode}
                onChange={(e) =>
                  setTplForm({
                    ...tplForm,
                    payment_mode: e.target.value as (typeof EXPENSE_PAYMENT_MODES)[number],
                  })
                }
                className={inputCls}
              >
                {EXPENSE_PAYMENT_MODES.map((m) => (
                  <option key={m} value={m}>{m}</option>
                ))}
              </select>
            </div>

            <div className="sm:col-span-2">
              <label className={labelCls}>Paid To</label>
              <input
                value={tplForm.paid_to}
                onChange={(e) => setTplForm({ ...tplForm, paid_to: e.target.value })}
                placeholder="e.g., Landlord / Airtel"
                className={inputCls}
              />
            </div>

            <div className="sm:col-span-2">
              <label className={labelCls}>Notes</label>
              <input
                value={tplForm.notes}
                onChange={(e) => setTplForm({ ...tplForm, notes: e.target.value })}
                placeholder="Optional note"
                className={inputCls}
              />
            </div>
          </div>

          <div className="flex justify-end gap-2 pt-2 border-t border-slate-200 dark:border-slate-700">
            <button
              type="button"
              onClick={() => setTplModalOpen(false)}
              className="px-3 py-1.5 text-xs font-medium border border-slate-300 dark:border-slate-600 rounded-lg"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={savingTpl}
              className="px-4 py-1.5 text-xs font-medium text-white bg-indigo-700 rounded-lg hover:bg-indigo-800"
            >
              {savingTpl ? 'Saving...' : 'Save Template'}
            </button>
          </div>
        </form>
      </Modal>

      <ConfirmDialog {...confirmProps} />
    </div>
  );
}
