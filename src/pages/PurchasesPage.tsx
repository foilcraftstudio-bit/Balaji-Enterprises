import { useEffect, useMemo, useState } from 'react';
import { Download, History, Pencil, Plus, RotateCcw, ShoppingBag, Trash2 } from 'lucide-react';
import { ConfirmDialog, useConfirmDialog } from '../components/ConfirmDialog.tsx';
import { EmptyState } from '../components/EmptyState.tsx';
import { Modal } from '../components/Modal.tsx';
import { TableSkeleton } from '../components/Skeleton.tsx';
import { useToast } from '../components/ToastProvider.tsx';
import type { BusinessSettings, Purchase, UserRole, Vendor } from '../types.ts';
import { apiFetch } from '../utils/api.ts';
import { formatDDMMYYYY, formatINR, todayISO } from '../utils/format.ts';
import {
  computePurchasesTotals,
  DATE_PRESETS,
  detectDatePreset,
  filterPurchases,
  getDatePresetRange,
} from '../utils/listFilters.ts';
import { evaluatePurchaseAlert, type PurchaseAlertFilter } from '../utils/vendorAlerts.ts';

const CATEGORIES = ['Paper', 'Foil', 'Ink', 'Plates', 'Job Work', 'Other'];

export function PurchasesPage({
  role,
  onOpenHistory,
  initialAlertState,
}: {
  role: UserRole;
  onOpenHistory: (table: string, id: number, label: string) => void;
  initialAlertState?: { filter: PurchaseAlertFilter; nonce: number };
}) {
  const [rows, setRows] = useState<Purchase[]>([]);
  const [vendors, setVendors] = useState<Vendor[]>([]);
  const [settings, setSettings] = useState<BusinessSettings | null>(null);
  const [loading, setLoading] = useState(true);
  const [dataLoaded, setDataLoaded] = useState(false);
  const [fromDate, setFromDate] = useState('');
  const [toDate, setToDate] = useState('');
  const [paymentStatusFilter, setPaymentStatusFilter] = useState<'all' | 'Paid' | 'Unpaid'>('all');
  const [alertFilter, setAlertFilter] = useState<PurchaseAlertFilter>(initialAlertState?.filter || 'all');
  const [exporting, setExporting] = useState(false);
  const [modalOpen, setModalOpen] = useState(false);
  const [editId, setEditId] = useState<number | null>(null);
  const [error, setError] = useState('');
  const [saving, setSaving] = useState(false);
  const { showSuccess, showError } = useToast();
  const { confirmProps, requestConfirm } = useConfirmDialog();

  const [form, setForm] = useState({
    purchase_date: todayISO(),
    vendor_id: '',
    item: '',
    category: 'Paper',
    quantity: '1',
    rate: '0',
    gst_percent: '18',
    bill_no: '',
    payment_status: 'Unpaid' as 'Paid' | 'Unpaid',
    notes: '',
  });

  const load = async () => {
    if (!dataLoaded) setLoading(true);
    try {
      const [p, v, s] = await Promise.all([
        apiFetch<Purchase[]>('/api/purchases'),
        apiFetch<Vendor[]>('/api/vendors'),
        apiFetch<BusinessSettings>('/api/settings'),
      ]);
      setRows(p);
      setVendors(v);
      setSettings(s);
      setDataLoaded(true);
    } catch (err: any) {
      showError(`Failed to load purchases: ${err?.message || 'Error'}`);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    if (initialAlertState) {
      setAlertFilter(initialAlertState.filter);
    }
  }, [initialAlertState?.filter, initialAlertState?.nonce]);

  const openCreate = () => {
    setEditId(null);
    setForm({
      purchase_date: todayISO(),
      vendor_id: vendors[0] ? String(vendors[0].id) : '',
      item: '',
      category: 'Paper',
      quantity: '10',
      rate: '1000',
      gst_percent: '18',
      bill_no: '',
      payment_status: 'Unpaid',
      notes: '',
    });
    setError('');
    setModalOpen(true);
  };

  const openEdit = (p: Purchase) => {
    setEditId(p.id);
    setForm({
      purchase_date: p.purchase_date,
      vendor_id: String(p.vendor_id),
      item: p.item,
      category: p.category,
      quantity: String(p.quantity),
      rate: String(p.rate),
      gst_percent: String(p.gst_percent),
      bill_no: p.bill_no,
      payment_status: p.payment_status,
      notes: p.notes,
    });
    setError('');
    setModalOpen(true);
  };

  const previewAmt = Math.max(0, (Number(form.quantity) || 0) * (Number(form.rate) || 0));
  const previewGst = (previewAmt * (Number(form.gst_percent) || 0)) / 100;
  const previewTotal = previewAmt + previewGst;

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    setError('');
    try {
      const payload = {
        ...form,
        vendor_id: Number(form.vendor_id),
        quantity: Number(form.quantity),
        rate: Number(form.rate),
        gst_percent: Number(form.gst_percent),
      };
      if (editId) {
        await apiFetch(`/api/purchases/${editId}`, { method: 'PUT', body: JSON.stringify(payload) });
        showSuccess('Purchase updated');
      } else {
        await apiFetch('/api/purchases', { method: 'POST', body: JSON.stringify(payload) });
        showSuccess('Purchase saved');
      }
      setModalOpen(false);
      await load();
    } catch (err: any) {
      const msg = err?.message || 'Unknown error';
      setError(msg);
      showError(`Failed to save: ${msg}`);
    } finally {
      setSaving(false);
    }
  };

  const handleDelete = (p: Purchase) => {
    const label = p.bill_no || p.item;
    requestConfirm({
      title: 'Delete Purchase Bill?',
      message: `Are you sure you want to move purchase bill "${label}" (${p.vendor_name || 'Vendor'}, ${formatINR(p.total)}) to Trash? Admin can restore it later.`,
      confirmLabel: 'Move to Trash',
      tone: 'danger',
      onConfirm: async () => {
        try {
          await apiFetch(`/api/purchases/${p.id}`, { method: 'DELETE' });
          showSuccess(`Purchase "${label}" moved to Trash`);
          await load();
        } catch (err: any) {
          showError(`Failed to delete: ${err?.message || 'Error'}`);
        }
      },
    });
  };

  const today = todayISO();
  const activePreset = useMemo(
    () => detectDatePreset(fromDate, toDate, today),
    [fromDate, toDate, today]
  );
  const hasActiveFilters = Boolean(fromDate || toDate || paymentStatusFilter !== 'all' || alertFilter !== 'all');

  const clearFilters = () => {
    setFromDate('');
    setToDate('');
    setPaymentStatusFilter('all');
    setAlertFilter('all');
  };

  const filtered = useMemo(
    () =>
      filterPurchases(
        rows,
        {
          fromDate,
          toDate,
          paymentStatus: paymentStatusFilter,
          alertFilter,
          alertSettings: settings,
          asOfDate: today,
        },
        dataLoaded ? vendors : undefined
      ),
    [rows, fromDate, toDate, paymentStatusFilter, alertFilter, settings, today, dataLoaded, vendors]
  );

  const totals = useMemo(() => computePurchasesTotals(filtered), [filtered]);

  const handleExportCsv = async () => {
    setExporting(true);
    try {
      const { exportFilteredPurchasesCsv } = await import('../utils/listExport.ts');
      exportFilteredPurchasesCsv(filtered);
      showSuccess('Filtered purchases CSV exported');
    } catch (err: any) {
      showError(`Failed to export CSV: ${err?.message || 'Error'}`);
    } finally {
      setExporting(false);
    }
  };

  const handleExportExcel = async () => {
    setExporting(true);
    try {
      const { exportFilteredPurchasesExcel } = await import('../utils/listExport.ts');
      await exportFilteredPurchasesExcel(filtered);
      showSuccess('Filtered purchases Excel exported');
    } catch (err: any) {
      showError(`Failed to export Excel: ${err?.message || 'Error'}`);
    } finally {
      setExporting(false);
    }
  };

  const inputCls =
    'w-full px-3 py-1.5 bg-white dark:bg-slate-800 text-slate-900 dark:text-slate-100 border border-slate-300 dark:border-slate-700 rounded-lg';
  const labelCls = 'block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1';

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="text-xs text-slate-600 dark:text-slate-300">
          Showing <strong className="text-slate-900 dark:text-slate-100">{totals.count}</strong> bill(s)
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {role === 'Admin' && (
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
          <button type="button" onClick={openCreate} className="inline-flex items-center gap-1.5 px-3 py-1.5 text-sm font-medium text-white bg-indigo-700 rounded-lg hover:bg-indigo-800">
            <Plus className="w-4 h-4" /> Add Purchase
          </button>
        </div>
      </div>

      {/* Date & Status Filters */}
      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-3 sm:p-4 space-y-3 text-xs">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex flex-wrap items-center gap-1.5">
            {DATE_PRESETS.map((p) => {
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
              aria-label="Purchase From Date"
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
              aria-label="Purchase To Date"
              className="w-full px-2.5 py-1.5 text-xs bg-white dark:bg-slate-800 text-slate-900 dark:text-slate-100 border border-slate-300 dark:border-slate-700 rounded-lg"
            />
          </div>
          <div>
            <label className="block text-[11px] font-medium text-slate-600 dark:text-slate-400 mb-1">Payment Status</label>
            <select
              value={paymentStatusFilter}
              onChange={(e) => setPaymentStatusFilter(e.target.value as 'all' | 'Paid' | 'Unpaid')}
              aria-label="Payment Status Filter"
              className="w-full px-2.5 py-1.5 text-xs bg-white dark:bg-slate-800 text-slate-900 dark:text-slate-100 border border-slate-300 dark:border-slate-700 rounded-lg"
            >
              <option value="all">All</option>
              <option value="Unpaid">Unpaid</option>
              <option value="Paid">Paid</option>
            </select>
          </div>
          <div>
            <label className="block text-[11px] font-medium text-slate-600 dark:text-slate-400 mb-1">Payment Alert</label>
            <select
              value={alertFilter}
              onChange={(e) => setAlertFilter(e.target.value as PurchaseAlertFilter)}
              aria-label="Payment Alert Filter"
              className="w-full px-2.5 py-1.5 text-xs bg-white dark:bg-slate-800 text-slate-900 dark:text-slate-100 border border-slate-300 dark:border-slate-700 rounded-lg"
            >
              <option value="all">All</option>
              <option value="due_soon">Due soon</option>
              <option value="overdue">Overdue</option>
            </select>
          </div>
        </div>
      </div>

      {/* Totals Bar */}
      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-3 grid grid-cols-2 sm:grid-cols-5 gap-3 text-xs">
        <div>
          <div className="text-[11px] text-slate-500 dark:text-slate-400">Filtered Bills</div>
          <div className="text-sm font-bold font-mono text-slate-900 dark:text-slate-100 mt-0.5">{totals.count}</div>
        </div>
        <div>
          <div className="text-[11px] text-slate-500 dark:text-slate-400">Total (Before GST)</div>
          <div className="text-sm font-bold font-mono text-slate-900 dark:text-slate-100 mt-0.5">{formatINR(totals.amountBeforeGst)}</div>
        </div>
        <div>
          <div className="text-[11px] text-slate-500 dark:text-slate-400">Total GST</div>
          <div className="text-sm font-bold font-mono text-slate-900 dark:text-slate-100 mt-0.5">{formatINR(totals.gstAmount)}</div>
        </div>
        <div>
          <div className="text-[11px] text-slate-500 dark:text-slate-400">Grand Total</div>
          <div className="text-sm font-bold font-mono text-indigo-700 dark:text-indigo-400 mt-0.5">{formatINR(totals.grandTotal)}</div>
        </div>
        <div className="col-span-2 sm:col-span-1">
          <div className="text-[11px] text-slate-500 dark:text-slate-400">Unpaid Balance</div>
          <div className="text-sm font-bold font-mono text-rose-700 dark:text-rose-400 mt-0.5">{formatINR(totals.unpaidBalance)}</div>
        </div>
      </div>

      {loading ? (
        <TableSkeleton rows={6} cols={5} />
      ) : rows.length === 0 ? (
        <div className="border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden">
          <EmptyState
            icon={<ShoppingBag className="w-5 h-5" />}
            title="No purchase bills recorded yet"
            description="Record paper, foil, ink, and plate bills from your vendors."
            actionLabel="+ Add Purchase"
            onAction={openCreate}
          />
        </div>
      ) : filtered.length === 0 ? (
        <div className="border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden">
          <EmptyState
            icon={<ShoppingBag className="w-5 h-5" />}
            title="No purchase bills match these filters"
            description="Adjust the date range or payment status filter, or clear all filters."
            actionLabel={hasActiveFilters ? 'Clear filters' : '+ Add Purchase'}
            onAction={hasActiveFilters ? clearFilters : openCreate}
          />
        </div>
      ) : (
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="bg-slate-50 dark:bg-slate-800/80 border-b border-slate-200 dark:border-slate-800 text-slate-600 dark:text-slate-300 uppercase">
                <tr>
                  <th className="px-4 py-3">Date / Bill No</th>
                  <th className="px-4 py-3">Vendor &amp; Item</th>
                  <th className="px-4 py-3 text-right">Qty × Rate</th>
                  <th className="px-4 py-3 text-right">GST</th>
                  <th className="px-4 py-3 text-right">Total</th>
                  <th className="px-4 py-3">Status</th>
                  <th className="px-4 py-3 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                {filtered.map((p) => {
                  const alertInfo = evaluatePurchaseAlert(p, settings, today);
                  const isPartPaid = !alertInfo.isPaidOrDeleted && (Number(p.paid_against_bill) || 0) > 0;
                  return (
                    <tr key={p.id} className="hover:bg-slate-50 dark:hover:bg-slate-800/60">
                      <td className="px-4 py-3">
                        <div className="font-mono font-semibold text-slate-900 dark:text-slate-100">{p.bill_no || `#${p.id}`}</div>
                        <div className="font-mono text-slate-500 dark:text-slate-400">{formatDDMMYYYY(p.purchase_date)}</div>
                      </td>
                      <td className="px-4 py-3">
                        <div className="font-semibold text-slate-900 dark:text-slate-100">{p.vendor_name}</div>
                        <div className="text-slate-700 dark:text-slate-300">{p.item} <span className="text-slate-400">({p.category})</span></div>
                      </td>
                      <td className="px-4 py-3 text-right font-mono">{p.quantity} × {formatINR(p.rate)}</td>
                      <td className="px-4 py-3 text-right font-mono">{formatINR(p.gst_amount)} ({p.gst_percent}%)</td>
                      <td className="px-4 py-3 text-right font-mono">
                        <div className="font-semibold text-slate-900 dark:text-slate-100">{formatINR(p.total)}</div>
                        {isPartPaid && (
                          <div className="text-[11px] text-rose-700 dark:text-rose-400">
                            Bal: {formatINR(alertInfo.unpaidBalance)}
                          </div>
                        )}
                      </td>
                      <td className="px-4 py-3">
                        {alertInfo.isPaidOrDeleted ? (
                          <span className="inline-flex items-center px-2 py-0.5 rounded-full text-[11px] font-medium bg-green-700 text-white">
                            Paid
                          </span>
                        ) : (
                          <div className="flex flex-wrap items-center gap-1.5">
                            <span className="inline-flex items-center px-2 py-0.5 rounded-full text-[11px] font-medium bg-slate-100 text-slate-800 dark:bg-slate-800 dark:text-slate-200 border border-slate-200 dark:border-slate-700">
                              Unpaid · {alertInfo.daysSinceBill} {alertInfo.daysSinceBill === 1 ? 'day' : 'days'}
                            </span>
                            {alertInfo.alertLevel === 'due_soon' && (
                              <span className="inline-flex items-center px-2 py-0.5 rounded-full text-[11px] font-semibold bg-amber-100 text-amber-900 border border-amber-300 dark:bg-amber-950/80 dark:text-amber-200 dark:border-amber-700">
                                Due soon
                              </span>
                            )}
                            {alertInfo.alertLevel === 'overdue' && (
                              <span className="inline-flex items-center px-2 py-0.5 rounded-full text-[11px] font-semibold bg-red-100 text-red-900 border border-red-300 dark:bg-red-950/80 dark:text-red-200 dark:border-red-700">
                                Overdue
                              </span>
                            )}
                            {alertInfo.gstCreditAtRisk && (
                              <span className="inline-flex items-center px-2 py-0.5 rounded-full text-[11px] font-semibold bg-red-700 text-white dark:bg-red-800">
                                GST credit at risk (180-day rule)
                              </span>
                            )}
                          </div>
                        )}
                      </td>
                      <td className="px-4 py-3 text-right">
                        <div className="inline-flex items-center gap-1">
                          <button type="button" onClick={() => onOpenHistory('purchases', p.id, p.bill_no || p.item)} className="p-1.5 text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 rounded" title="Change History">
                            <History className="w-3.5 h-3.5" />
                          </button>
                          <button type="button" onClick={() => openEdit(p)} className="p-1.5 text-indigo-700 dark:text-indigo-300 hover:bg-indigo-50 dark:hover:bg-indigo-950 rounded" title="Edit">
                            <Pencil className="w-3.5 h-3.5" />
                          </button>
                          {role === 'Admin' && (
                            <button type="button" onClick={() => handleDelete(p)} className="p-1.5 text-red-600 dark:text-red-400 hover:bg-red-50 dark:hover:bg-red-950 rounded" title="Soft Delete">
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

      <Modal open={modalOpen} onClose={() => setModalOpen(false)} title={editId ? 'Edit Purchase' : 'Record Purchase'}>
        {error && <div className="mb-3 p-2.5 bg-red-50 dark:bg-red-950/60 border border-red-200 dark:border-red-800 text-xs text-red-700 dark:text-red-200 rounded-lg">{error}</div>}
        <form onSubmit={handleSave} className="space-y-3 text-sm">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className={labelCls}>Vendor *</label>
              <select required value={form.vendor_id} onChange={(e) => setForm({ ...form, vendor_id: e.target.value })} className={inputCls}>
                <option value="">Select vendor...</option>
                {vendors.map((v) => <option key={v.id} value={v.id}>{v.name}</option>)}
              </select>
            </div>
            <div>
              <label className={labelCls}>Purchase Date *</label>
              <input type="date" required value={form.purchase_date} onChange={(e) => setForm({ ...form, purchase_date: e.target.value })} className={inputCls} />
            </div>
            <div className="sm:col-span-2">
              <label className={labelCls}>Item Purchased *</label>
              <input required value={form.item} onChange={(e) => setForm({ ...form, item: e.target.value })} placeholder="e.g., Gold Hot Foil Rolls / 350 GSM Art Card" className={inputCls} />
            </div>
            <div>
              <label className={labelCls}>Category</label>
              <select value={form.category} onChange={(e) => setForm({ ...form, category: e.target.value })} className={inputCls}>
                {CATEGORIES.map((c) => <option key={c} value={c}>{c}</option>)}
              </select>
            </div>
            <div>
              <label className={labelCls}>Bill No.</label>
              <input value={form.bill_no} onChange={(e) => setForm({ ...form, bill_no: e.target.value })} className={`${inputCls} font-mono`} />
            </div>
            <div>
              <label className={labelCls}>Quantity *</label>
              <input type="number" step="any" min="0.01" required value={form.quantity} onChange={(e) => setForm({ ...form, quantity: e.target.value })} className={`${inputCls} font-mono`} />
            </div>
            <div>
              <label className={labelCls}>Rate (₹) *</label>
              <input type="number" step="any" min="0" required value={form.rate} onChange={(e) => setForm({ ...form, rate: e.target.value })} className={`${inputCls} font-mono`} />
            </div>
            <div>
              <label className={labelCls}>GST %</label>
              <select value={form.gst_percent} onChange={(e) => setForm({ ...form, gst_percent: e.target.value })} className={inputCls}>
                <option value="0">0%</option>
                <option value="5">5%</option>
                <option value="12">12%</option>
                <option value="18">18%</option>
                <option value="28">28%</option>
              </select>
            </div>
            <div>
              <label className={labelCls}>Payment Status</label>
              <select value={form.payment_status} onChange={(e) => setForm({ ...form, payment_status: e.target.value as any })} className={inputCls}>
                <option value="Unpaid">Unpaid</option>
                <option value="Paid">Paid</option>
              </select>
            </div>
          </div>

          <div className="p-3 bg-slate-50 dark:bg-slate-800/70 border border-slate-200 dark:border-slate-700 rounded-lg flex flex-wrap justify-between gap-2 text-xs">
            <span>Amount: <strong className="font-mono">{formatINR(previewAmt)}</strong></span>
            <span>GST ({form.gst_percent}%): <strong className="font-mono">{formatINR(previewGst)}</strong></span>
            <span>Total: <strong className="font-mono text-indigo-800 dark:text-indigo-300">{formatINR(previewTotal)}</strong></span>
          </div>

          <div className="flex justify-end gap-2 pt-2 border-t border-slate-200 dark:border-slate-700">
            <button type="button" onClick={() => setModalOpen(false)} className="px-3 py-1.5 text-xs font-medium border border-slate-300 dark:border-slate-600 rounded-lg">Cancel</button>
            <button type="submit" disabled={saving} className="px-4 py-1.5 text-xs font-medium text-white bg-indigo-700 rounded-lg hover:bg-indigo-800">
              {saving ? 'Saving...' : 'Save Purchase'}
            </button>
          </div>
        </form>
      </Modal>

      <ConfirmDialog {...confirmProps} />
    </div>
  );
}
