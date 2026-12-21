import { useEffect, useState } from 'react';
import { ArrowLeft, History, Pencil, Plus, Search, Store, Trash2 } from 'lucide-react';
import { ConfirmDialog, useConfirmDialog } from '../components/ConfirmDialog.tsx';
import { EmptyState } from '../components/EmptyState.tsx';
import { ExportButtons } from '../components/ExportButtons.tsx';
import { Modal } from '../components/Modal.tsx';
import { DetailSkeleton, TableSkeleton } from '../components/Skeleton.tsx';
import { useToast } from '../components/ToastProvider.tsx';
import type { Purchase, UserRole, Vendor, VendorPayment } from '../types.ts';
import { apiFetch } from '../utils/api.ts';
import { formatDDMMYYYY, formatINR } from '../utils/format.ts';

const CATEGORIES = ['Paper', 'Foil', 'Ink', 'Plates', 'Job Work', 'Transport', 'Other'];

export function VendorsPage({
  role,
  selectedVendorId = null,
  onSelectVendor,
  onOpenHistory,
  refreshTick = 0,
}: {
  role: UserRole;
  selectedVendorId?: number | null;
  onSelectVendor?: (vendorId: number | null) => void;
  onOpenHistory: (table: string, id: number, label: string) => void;
  refreshTick?: number;
}) {
  const [rows, setRows] = useState<Vendor[]>([]);
  const [purchases, setPurchases] = useState<Purchase[]>([]);
  const [payments, setPayments] = useState<VendorPayment[]>([]);
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState('');
  const [modalOpen, setModalOpen] = useState(false);
  const [editId, setEditId] = useState<number | null>(null);
  const [error, setError] = useState('');
  const [saving, setSaving] = useState(false);
  const { showSuccess, showError } = useToast();
  const { confirmProps, requestConfirm } = useConfirmDialog();

  const [form, setForm] = useState({
    name: '',
    contact: '',
    phone: '',
    gstin: '',
    category: 'Paper',
    opening_payable: '0',
    notes: '',
  });

  const load = async () => {
    if (rows.length === 0) setLoading(true);
    try {
      const [v, p, vp] = await Promise.all([
        apiFetch<Vendor[]>('/api/vendors'),
        apiFetch<Purchase[]>('/api/purchases'),
        apiFetch<VendorPayment[]>('/api/vendor-payments'),
      ]);
      setRows(v);
      setPurchases(p);
      setPayments(vp);
    } catch (err: any) {
      showError(`Failed to load vendors: ${err?.message || 'Error'}`);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [refreshTick]);

  const openCreate = () => {
    setEditId(null);
    setForm({ name: '', contact: '', phone: '', gstin: '', category: 'Paper', opening_payable: '0', notes: '' });
    setError('');
    setModalOpen(true);
  };

  const openEdit = (v: Vendor) => {
    setEditId(v.id);
    setForm({
      name: v.name,
      contact: v.contact,
      phone: v.phone,
      gstin: v.gstin,
      category: v.category,
      opening_payable: String(v.opening_payable),
      notes: v.notes,
    });
    setError('');
    setModalOpen(true);
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    setError('');
    try {
      const payload = { ...form, opening_payable: Number(form.opening_payable) || 0 };
      if (editId) {
        await apiFetch(`/api/vendors/${editId}`, { method: 'PUT', body: JSON.stringify(payload) });
        showSuccess('Vendor updated');
      } else {
        await apiFetch('/api/vendors', { method: 'POST', body: JSON.stringify(payload) });
        showSuccess('Vendor saved');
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

  const handleDelete = (v: Vendor) => {
    requestConfirm({
      title: 'Delete Vendor?',
      message: `Are you sure you want to move vendor "${v.name}" to Trash? Admin can restore it later.`,
      confirmLabel: 'Move to Trash',
      tone: 'danger',
      onConfirm: async () => {
        try {
          await apiFetch(`/api/vendors/${v.id}`, { method: 'DELETE' });
          showSuccess(`Vendor "${v.name}" moved to Trash`);
          if (selectedVendorId === v.id && onSelectVendor) {
            onSelectVendor(null);
          }
          await load();
        } catch (err: any) {
          showError(`Failed to delete: ${err?.message || 'Error'}`);
        }
      },
    });
  };

  const selectedVendor = selectedVendorId ? rows.find((v) => v.id === selectedVendorId) || null : null;

  const filtered = rows.filter((v) => {
    const q = search.toLowerCase();
    return !q || v.name.toLowerCase().includes(q) || v.category.toLowerCase().includes(q) || v.gstin.toLowerCase().includes(q);
  });

  const inputCls =
    'w-full px-3 py-1.5 bg-white dark:bg-slate-800 text-slate-900 dark:text-slate-100 border border-slate-300 dark:border-slate-700 rounded-lg';
  const labelCls = 'block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1';

  const vendorModal = (
    <Modal open={modalOpen} onClose={() => setModalOpen(false)} title={editId ? 'Edit Vendor' : 'Add Vendor'}>
      {error && <div className="mb-3 p-2.5 bg-red-50 dark:bg-red-950/60 border border-red-200 dark:border-red-800 text-xs text-red-700 dark:text-red-200 rounded-lg">{error}</div>}
      <form onSubmit={handleSave} className="space-y-3 text-sm">
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <div className="sm:col-span-2">
            <label className={labelCls}>Vendor Name *</label>
            <input required value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} className={inputCls} />
          </div>
          <div>
            <label className={labelCls}>Contact Person</label>
            <input value={form.contact} onChange={(e) => setForm({ ...form, contact: e.target.value })} className={inputCls} />
          </div>
          <div>
            <label className={labelCls}>Phone</label>
            <input value={form.phone} onChange={(e) => setForm({ ...form, phone: e.target.value })} className={inputCls} />
          </div>
          <div>
            <label className={labelCls}>Category</label>
            <select value={form.category} onChange={(e) => setForm({ ...form, category: e.target.value })} className={inputCls}>
              {CATEGORIES.map((c) => <option key={c} value={c}>{c}</option>)}
            </select>
          </div>
          <div>
            <label className={labelCls}>GSTIN (optional)</label>
            <input value={form.gstin} onChange={(e) => setForm({ ...form, gstin: e.target.value.toUpperCase() })} className={`${inputCls} font-mono`} />
          </div>
          <div>
            <label className={labelCls}>Opening Payable (₹)</label>
            <input type="number" step="any" min="0" value={form.opening_payable} onChange={(e) => setForm({ ...form, opening_payable: e.target.value })} className={`${inputCls} font-mono`} />
          </div>
          <div className="sm:col-span-2">
            <label className={labelCls}>Notes</label>
            <input value={form.notes} onChange={(e) => setForm({ ...form, notes: e.target.value })} className={inputCls} />
          </div>
        </div>
        <div className="flex justify-end gap-2 pt-2 border-t border-slate-200 dark:border-slate-700">
          <button type="button" onClick={() => setModalOpen(false)} className="px-3 py-1.5 text-xs font-medium border border-slate-300 dark:border-slate-600 rounded-lg">Cancel</button>
          <button type="submit" disabled={saving} className="px-4 py-1.5 text-xs font-medium text-white bg-indigo-700 rounded-lg hover:bg-indigo-800">
            {saving ? 'Saving...' : 'Save Vendor'}
          </button>
        </div>
      </form>
    </Modal>
  );

  if (selectedVendorId) {
    if (loading && !selectedVendor) {
      return <DetailSkeleton />;
    }

    if (!selectedVendor) {
      return (
        <div className="space-y-4">
          <button
            type="button"
            onClick={() => onSelectVendor?.(null)}
            className="inline-flex items-center gap-1.5 text-xs font-medium text-indigo-700 dark:text-indigo-400 hover:underline"
          >
            <ArrowLeft className="w-3.5 h-3.5" /> Back to Vendors
          </button>
          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-8 text-center">
            <div className="text-sm font-semibold text-slate-800 dark:text-slate-100">Vendor not found</div>
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">This vendor does not exist or has been moved to Trash.</p>
          </div>
        </div>
      );
    }

    const vendorPurchases = purchases.filter((p) => p.vendor_id === selectedVendor.id);
    const vendorPayments = payments.filter((vp) => vp.vendor_id === selectedVendor.id);

    return (
      <div className="space-y-4">
        <button
          type="button"
          onClick={() => onSelectVendor?.(null)}
          className="inline-flex items-center gap-1.5 text-xs font-medium text-indigo-700 dark:text-indigo-400 hover:underline"
        >
          <ArrowLeft className="w-3.5 h-3.5" /> Back to Vendors
        </button>

        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-4 sm:p-5 space-y-4">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div className="flex items-start gap-3">
              <div className="w-10 h-10 rounded-lg bg-indigo-50 dark:bg-indigo-950/60 text-indigo-700 dark:text-indigo-300 flex items-center justify-center shrink-0">
                <Store className="w-5 h-5" />
              </div>
              <div>
                <div className="flex flex-wrap items-center gap-2">
                  <h2 className="text-lg font-bold text-slate-900 dark:text-slate-100">{selectedVendor.name}</h2>
                  <span className="px-2 py-0.5 rounded-full text-[11px] font-medium bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-200">
                    {selectedVendor.category}
                  </span>
                </div>
                <div className="text-xs text-slate-600 dark:text-slate-300 mt-1 flex flex-wrap gap-x-4 gap-y-1">
                  <span>Contact: {selectedVendor.contact || '-'}</span>
                  <span>Phone: <span className="font-mono">{selectedVendor.phone || '-'}</span></span>
                  <span>GSTIN: <span className="font-mono">{selectedVendor.gstin || 'Unregistered'}</span></span>
                </div>
                {selectedVendor.notes && (
                  <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">{selectedVendor.notes}</p>
                )}
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={() => onOpenHistory('vendors', selectedVendor.id, selectedVendor.name)}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium border border-slate-300 dark:border-slate-700 rounded-lg hover:bg-slate-50 dark:hover:bg-slate-800"
              >
                <History className="w-3.5 h-3.5" /> History
              </button>
              <button
                type="button"
                onClick={() => openEdit(selectedVendor)}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-white bg-indigo-700 rounded-lg hover:bg-indigo-800"
              >
                <Pencil className="w-3.5 h-3.5" /> Edit Vendor
              </button>
              {role === 'Admin' && (
                <button
                  type="button"
                  onClick={() => handleDelete(selectedVendor)}
                  className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium text-red-700 dark:text-red-300 border border-red-200 dark:border-red-800 rounded-lg hover:bg-red-50 dark:hover:bg-red-950"
                >
                  <Trash2 className="w-3.5 h-3.5" /> Delete
                </button>
              )}
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-4 gap-3 pt-3 border-t border-slate-100 dark:border-slate-800">
            <div className="p-3 rounded-lg bg-slate-50 dark:bg-slate-800/70 border border-slate-200 dark:border-slate-700">
              <div className="text-[11px] text-slate-500 dark:text-slate-400">Opening Payable</div>
              <div className="text-sm font-bold font-mono text-slate-900 dark:text-slate-100 mt-0.5">{formatINR(selectedVendor.opening_payable)}</div>
            </div>
            <div className="p-3 rounded-lg bg-slate-50 dark:bg-slate-800/70 border border-slate-200 dark:border-slate-700">
              <div className="text-[11px] text-slate-500 dark:text-slate-400">Total Purchases</div>
              <div className="text-sm font-bold font-mono text-slate-900 dark:text-slate-100 mt-0.5">{formatINR(selectedVendor.total_purchases)}</div>
            </div>
            <div className="p-3 rounded-lg bg-slate-50 dark:bg-slate-800/70 border border-slate-200 dark:border-slate-700">
              <div className="text-[11px] text-slate-500 dark:text-slate-400">Total Paid</div>
              <div className="text-sm font-bold font-mono text-emerald-700 dark:text-emerald-400 mt-0.5">{formatINR(selectedVendor.total_paid)}</div>
            </div>
            <div className="p-3 rounded-lg bg-slate-50 dark:bg-slate-800/70 border border-slate-200 dark:border-slate-700">
              <div className="text-[11px] text-slate-500 dark:text-slate-400">Outstanding Payable</div>
              <div className="text-sm font-bold font-mono text-rose-700 dark:text-rose-400 mt-0.5">{formatINR(selectedVendor.outstanding_payable)}</div>
            </div>
          </div>
        </div>

        <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden">
            <div className="px-4 py-3 border-b border-slate-200 dark:border-slate-800 text-sm font-semibold text-slate-800 dark:text-slate-100">
              Purchase Bills ({vendorPurchases.length})
            </div>
            {vendorPurchases.length === 0 ? (
              <div className="p-6 text-center text-xs text-slate-500 dark:text-slate-400">No purchase bills for this vendor.</div>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-left text-xs">
                  <thead className="bg-slate-50 dark:bg-slate-800/80 border-b border-slate-200 dark:border-slate-800 text-slate-600 dark:text-slate-300">
                    <tr>
                      <th className="px-3 py-2">Date / Bill</th>
                      <th className="px-3 py-2">Item</th>
                      <th className="px-3 py-2 text-right">Total</th>
                      <th className="px-3 py-2 text-right">Paid</th>
                      <th className="px-3 py-2">Status</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                    {vendorPurchases.map((p) => (
                      <tr key={p.id}>
                        <td className="px-3 py-2">
                          <div className="font-mono font-semibold text-slate-900 dark:text-slate-100">{p.bill_no || `#${p.id}`}</div>
                          <div className="font-mono text-slate-500 dark:text-slate-400">{formatDDMMYYYY(p.purchase_date)}</div>
                        </td>
                        <td className="px-3 py-2 text-slate-700 dark:text-slate-300">{p.item}</td>
                        <td className="px-3 py-2 text-right font-mono">{formatINR(p.total)}</td>
                        <td className="px-3 py-2 text-right font-mono text-emerald-700 dark:text-emerald-400">{formatINR(p.paid_against_bill || 0)}</td>
                        <td className="px-3 py-2">
                          <span className={`px-2 py-0.5 rounded-full text-[11px] font-medium ${p.payment_status === 'Paid' ? 'bg-green-700 text-white' : 'bg-amber-100 text-amber-900 dark:bg-amber-950/70 dark:text-amber-200'}`}>
                            {p.payment_status}
                          </span>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>

          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden">
            <div className="px-4 py-3 border-b border-slate-200 dark:border-slate-800 text-sm font-semibold text-slate-800 dark:text-slate-100">
              Vendor Payments ({vendorPayments.length})
            </div>
            {vendorPayments.length === 0 ? (
              <div className="p-6 text-center text-xs text-slate-500 dark:text-slate-400">No payments recorded for this vendor.</div>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-left text-xs">
                  <thead className="bg-slate-50 dark:bg-slate-800/80 border-b border-slate-200 dark:border-slate-800 text-slate-600 dark:text-slate-300">
                    <tr>
                      <th className="px-3 py-2">Date</th>
                      <th className="px-3 py-2">Bill Ref</th>
                      <th className="px-3 py-2">Mode / Ref</th>
                      <th className="px-3 py-2 text-right">Amount</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                    {vendorPayments.map((vp) => (
                      <tr key={vp.id}>
                        <td className="px-3 py-2 font-mono">{formatDDMMYYYY(vp.payment_date)}</td>
                        <td className="px-3 py-2 text-slate-700 dark:text-slate-300">{vp.purchase_bill_no || 'On Account'}</td>
                        <td className="px-3 py-2 text-slate-600 dark:text-slate-400">{vp.mode}{vp.reference_no ? ` · ${vp.reference_no}` : ''}</td>
                        <td className="px-3 py-2 text-right font-mono font-semibold text-emerald-700 dark:text-emerald-400">{formatINR(vp.amount)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        </div>

        {vendorModal}
        <ConfirmDialog {...confirmProps} />
      </div>
    );
  }

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="relative flex-1 min-w-[200px] max-w-xs">
          <Search className="w-4 h-4 text-slate-400 absolute left-3 top-2.5" />
          <input
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search vendor, category, GSTIN..."
            className="w-full pl-9 pr-3 py-1.5 text-sm bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 border border-slate-300 dark:border-slate-700 rounded-lg"
          />
        </div>
        <div className="flex items-center gap-2">
          <ExportButtons module="vendors" role={role} />
          <button type="button" onClick={openCreate} className="inline-flex items-center gap-1.5 px-3 py-1.5 text-sm font-medium text-white bg-indigo-700 rounded-lg hover:bg-indigo-800">
            <Plus className="w-4 h-4" /> Add Vendor
          </button>
        </div>
      </div>

      {loading ? (
        <TableSkeleton rows={6} cols={5} />
      ) : rows.length === 0 ? (
        <div className="border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden">
          <EmptyState
            icon={<Store className="w-5 h-5" />}
            title="No vendors added yet"
            description="Add your paper, foil, ink, and plate suppliers to track bills and payables."
            actionLabel="+ Add Vendor"
            onAction={openCreate}
          />
        </div>
      ) : filtered.length === 0 ? (
        <div className="border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden">
          <EmptyState
            icon={<Store className="w-5 h-5" />}
            title="No vendors match your search"
            description="Try a different vendor name, category, or GSTIN."
            actionLabel="Clear search"
            onAction={() => setSearch('')}
          />
        </div>
      ) : (
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="bg-slate-50 dark:bg-slate-800/80 border-b border-slate-200 dark:border-slate-800 text-slate-600 dark:text-slate-300 uppercase">
                <tr>
                  <th className="px-4 py-3">Vendor</th>
                  <th className="px-4 py-3">Contact</th>
                  <th className="px-4 py-3">Category</th>
                  <th className="px-4 py-3">GSTIN</th>
                  <th className="px-4 py-3 text-right">Purchases</th>
                  <th className="px-4 py-3 text-right">Outstanding Payable</th>
                  <th className="px-4 py-3 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                {filtered.map((v) => (
                  <tr key={v.id} className="hover:bg-slate-50 dark:hover:bg-slate-800/60">
                    <td className="px-4 py-3 font-semibold">
                      {onSelectVendor ? (
                        <button
                          type="button"
                          onClick={() => onSelectVendor(v.id)}
                          className="text-indigo-700 dark:text-indigo-300 hover:underline text-left"
                        >
                          {v.name}
                        </button>
                      ) : (
                        <span className="text-slate-900 dark:text-slate-100">{v.name}</span>
                      )}
                    </td>
                    <td className="px-4 py-3">
                      <div>{v.contact || '-'}</div>
                      <div className="font-mono text-slate-500 dark:text-slate-400">{v.phone || '-'}</div>
                    </td>
                    <td className="px-4 py-3">{v.category}</td>
                    <td className="px-4 py-3 font-mono">{v.gstin || 'Unregistered'}</td>
                    <td className="px-4 py-3 text-right font-mono">{formatINR(v.total_purchases)}</td>
                    <td className="px-4 py-3 text-right font-mono font-semibold text-rose-700 dark:text-rose-400">{formatINR(v.outstanding_payable)}</td>
                    <td className="px-4 py-3 text-right">
                      <div className="inline-flex items-center gap-1">
                        <button type="button" onClick={() => onOpenHistory('vendors', v.id, v.name)} className="p-1.5 text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 rounded" title="Change History">
                          <History className="w-3.5 h-3.5" />
                        </button>
                        <button type="button" onClick={() => openEdit(v)} className="p-1.5 text-indigo-700 dark:text-indigo-300 hover:bg-indigo-50 dark:hover:bg-indigo-950 rounded" title="Edit">
                          <Pencil className="w-3.5 h-3.5" />
                        </button>
                        {role === 'Admin' && (
                          <button type="button" onClick={() => handleDelete(v)} className="p-1.5 text-red-600 dark:text-red-400 hover:bg-red-50 dark:hover:bg-red-950 rounded" title="Soft Delete">
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        )}
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {vendorModal}
      <ConfirmDialog {...confirmProps} />
    </div>
  );
}
