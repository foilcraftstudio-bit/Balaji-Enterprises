import { useEffect, useState } from 'react';
import { CreditCard, History, Pencil, Plus, Trash2 } from 'lucide-react';
import { ConfirmDialog, useConfirmDialog } from '../components/ConfirmDialog.tsx';
import { EmptyState } from '../components/EmptyState.tsx';
import { ExportButtons } from '../components/ExportButtons.tsx';
import { Modal } from '../components/Modal.tsx';
import { TableSkeleton } from '../components/Skeleton.tsx';
import { useToast } from '../components/ToastProvider.tsx';
import type { Purchase, UserRole, Vendor, VendorPayment } from '../types.ts';
import { apiFetch } from '../utils/api.ts';
import { formatDDMMYYYY, formatINR, todayISO } from '../utils/format.ts';

const MODES = ['Bank', 'UPI', 'Cash', 'Cheque'] as const;

export function VendorPaymentsPage({
  role,
  onOpenHistory,
}: {
  role: UserRole;
  onOpenHistory: (table: string, id: number, label: string) => void;
}) {
  const [rows, setRows] = useState<VendorPayment[]>([]);
  const [vendors, setVendors] = useState<Vendor[]>([]);
  const [purchases, setPurchases] = useState<Purchase[]>([]);
  const [loading, setLoading] = useState(true);
  const [modalOpen, setModalOpen] = useState(false);
  const [editId, setEditId] = useState<number | null>(null);
  const [error, setError] = useState('');
  const [saving, setSaving] = useState(false);
  const { showSuccess, showError } = useToast();
  const { confirmProps, requestConfirm } = useConfirmDialog();

  const [form, setForm] = useState({
    vendor_id: '',
    purchase_id: '',
    amount: '',
    payment_date: todayISO(),
    mode: 'Bank',
    reference_no: '',
    notes: '',
  });

  const load = async () => {
    if (rows.length === 0) setLoading(true);
    try {
      const [vp, v, p] = await Promise.all([
        apiFetch<VendorPayment[]>('/api/vendor-payments'),
        apiFetch<Vendor[]>('/api/vendors'),
        apiFetch<Purchase[]>('/api/purchases'),
      ]);
      setRows(vp);
      setVendors(v);
      setPurchases(p);
    } catch (err: any) {
      showError(`Failed to load vendor payments: ${err?.message || 'Error'}`);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const vendorBills = purchases.filter((p) => String(p.vendor_id) === form.vendor_id);

  const openCreate = () => {
    setEditId(null);
    setForm({
      vendor_id: vendors[0] ? String(vendors[0].id) : '',
      purchase_id: '',
      amount: '',
      payment_date: todayISO(),
      mode: 'Bank',
      reference_no: '',
      notes: '',
    });
    setError('');
    setModalOpen(true);
  };

  const openEdit = (vp: VendorPayment) => {
    setEditId(vp.id);
    setForm({
      vendor_id: String(vp.vendor_id),
      purchase_id: vp.purchase_id ? String(vp.purchase_id) : '',
      amount: String(vp.amount),
      payment_date: vp.payment_date,
      mode: vp.mode,
      reference_no: vp.reference_no,
      notes: vp.notes,
    });
    setError('');
    setModalOpen(true);
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    setError('');
    try {
      const payload = {
        ...form,
        vendor_id: Number(form.vendor_id),
        purchase_id: form.purchase_id ? Number(form.purchase_id) : null,
        amount: Number(form.amount),
      };
      if (editId) {
        await apiFetch(`/api/vendor-payments/${editId}`, { method: 'PUT', body: JSON.stringify(payload) });
        showSuccess('Vendor payment updated');
      } else {
        await apiFetch('/api/vendor-payments', { method: 'POST', body: JSON.stringify(payload) });
        showSuccess('Vendor payment saved');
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

  const handleDelete = (vp: VendorPayment) => {
    const label = vp.reference_no || `#${vp.id}`;
    requestConfirm({
      title: 'Delete Vendor Payment?',
      message: `Are you sure you want to move vendor payment "${label}" (${vp.vendor_name || 'Vendor'}, ${formatINR(vp.amount)}) to Trash? Admin can restore it later.`,
      confirmLabel: 'Move to Trash',
      tone: 'danger',
      onConfirm: async () => {
        try {
          await apiFetch(`/api/vendor-payments/${vp.id}`, { method: 'DELETE' });
          showSuccess(`Vendor payment ${label} moved to Trash`);
          await load();
        } catch (err: any) {
          showError(`Failed to delete: ${err?.message || 'Error'}`);
        }
      },
    });
  };

  const inputCls =
    'w-full px-3 py-1.5 bg-white dark:bg-slate-800 text-slate-900 dark:text-slate-100 border border-slate-300 dark:border-slate-700 rounded-lg';
  const labelCls = 'block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1';

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="text-xs text-slate-600 dark:text-slate-300">
          Payments: <strong className="text-slate-900 dark:text-slate-100">{rows.length}</strong> · Total Paid:{' '}
          <strong className="text-slate-900 dark:text-slate-100 font-mono">{formatINR(rows.reduce((s, r) => s + r.amount, 0))}</strong>
        </div>
        <div className="flex items-center gap-2">
          <ExportButtons module="vendor_payments" role={role} />
          <button type="button" onClick={openCreate} className="inline-flex items-center gap-1.5 px-3 py-1.5 text-sm font-medium text-white bg-indigo-700 rounded-lg hover:bg-indigo-800">
            <Plus className="w-4 h-4" /> Record Payment
          </button>
        </div>
      </div>

      {loading ? (
        <TableSkeleton rows={5} cols={5} />
      ) : rows.length === 0 ? (
        <div className="border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden">
          <EmptyState
            icon={<CreditCard className="w-5 h-5" />}
            title="No vendor payments recorded yet"
            description="Record supplier payments against purchase bills or on account."
            actionLabel="+ Record Payment"
            onAction={openCreate}
          />
        </div>
      ) : (
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="bg-slate-50 dark:bg-slate-800/80 border-b border-slate-200 dark:border-slate-800 text-slate-600 dark:text-slate-300 uppercase">
                <tr>
                  <th className="px-4 py-3">Date</th>
                  <th className="px-4 py-3">Vendor</th>
                  <th className="px-4 py-3">Bill Ref</th>
                  <th className="px-4 py-3">Mode / Ref</th>
                  <th className="px-4 py-3 text-right">Amount</th>
                  <th className="px-4 py-3 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                {rows.map((vp) => (
                  <tr key={vp.id} className="hover:bg-slate-50 dark:hover:bg-slate-800/60">
                    <td className="px-4 py-3 font-mono">{formatDDMMYYYY(vp.payment_date)}</td>
                    <td className="px-4 py-3 font-semibold text-slate-900 dark:text-slate-100">{vp.vendor_name}</td>
                    <td className="px-4 py-3">{vp.purchase_bill_no ? `${vp.purchase_bill_no} (${vp.purchase_item})` : 'On Account'}</td>
                    <td className="px-4 py-3">
                      <div>{vp.mode}</div>
                      <div className="font-mono text-slate-500 dark:text-slate-400">{vp.reference_no || '-'}</div>
                    </td>
                    <td className="px-4 py-3 text-right font-mono font-semibold text-slate-900 dark:text-slate-100">{formatINR(vp.amount)}</td>
                    <td className="px-4 py-3 text-right">
                      <div className="inline-flex items-center gap-1">
                        <button type="button" onClick={() => onOpenHistory('vendor_payments', vp.id, vp.reference_no || `#${vp.id}`)} className="p-1.5 text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 rounded" title="Change History">
                          <History className="w-3.5 h-3.5" />
                        </button>
                        <button type="button" onClick={() => openEdit(vp)} className="p-1.5 text-indigo-700 dark:text-indigo-300 hover:bg-indigo-50 dark:hover:bg-indigo-950 rounded" title="Edit">
                          <Pencil className="w-3.5 h-3.5" />
                        </button>
                        {role === 'Admin' && (
                          <button type="button" onClick={() => handleDelete(vp)} className="p-1.5 text-red-600 dark:text-red-400 hover:bg-red-50 dark:hover:bg-red-950 rounded" title="Soft Delete">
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

      <Modal open={modalOpen} onClose={() => setModalOpen(false)} title={editId ? 'Edit Vendor Payment' : 'Record Vendor Payment'}>
        {error && <div className="mb-3 p-2.5 bg-red-50 dark:bg-red-950/60 border border-red-200 dark:border-red-800 text-xs text-red-700 dark:text-red-200 rounded-lg">{error}</div>}
        <form onSubmit={handleSave} className="space-y-3 text-sm">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className={labelCls}>Vendor *</label>
              <select required disabled={Boolean(editId)} value={form.vendor_id} onChange={(e) => setForm({ ...form, vendor_id: e.target.value, purchase_id: '' })} className={`${inputCls} disabled:bg-slate-100 dark:disabled:bg-slate-800/50`}>
                <option value="">Select vendor...</option>
                {vendors.map((v) => <option key={v.id} value={v.id}>{v.name}</option>)}
              </select>
            </div>
            <div>
              <label className={labelCls}>Linked Bill (optional)</label>
              <select disabled={Boolean(editId)} value={form.purchase_id} onChange={(e) => {
                const p = vendorBills.find((b) => String(b.id) === e.target.value);
                setForm({ ...form, purchase_id: e.target.value, amount: p ? String(p.total) : form.amount });
              }} className={`${inputCls} disabled:bg-slate-100 dark:disabled:bg-slate-800/50`}>
                <option value="">On Account / General</option>
                {vendorBills.map((p) => (
                  <option key={p.id} value={p.id}>{p.bill_no || `#${p.id}`} — {p.item} ({formatINR(p.total)})</option>
                ))}
              </select>
            </div>
            <div>
              <label className={labelCls}>Amount (₹) *</label>
              <input type="number" step="any" min="0.01" required value={form.amount} onChange={(e) => setForm({ ...form, amount: e.target.value })} className={`${inputCls} font-mono`} />
            </div>
            <div>
              <label className={labelCls}>Payment Date *</label>
              <input type="date" required value={form.payment_date} onChange={(e) => setForm({ ...form, payment_date: e.target.value })} className={inputCls} />
            </div>
            <div>
              <label className={labelCls}>Mode</label>
              <select value={form.mode} onChange={(e) => setForm({ ...form, mode: e.target.value })} className={inputCls}>
                {MODES.map((m) => <option key={m} value={m}>{m}</option>)}
              </select>
            </div>
            <div>
              <label className={labelCls}>Reference No.</label>
              <input value={form.reference_no} onChange={(e) => setForm({ ...form, reference_no: e.target.value })} className={`${inputCls} font-mono`} />
            </div>
            <div className="sm:col-span-2">
              <label className={labelCls}>Notes</label>
              <input value={form.notes} onChange={(e) => setForm({ ...form, notes: e.target.value })} className={inputCls} />
            </div>
          </div>
          <div className="flex justify-end gap-2 pt-2 border-t border-slate-200 dark:border-slate-700">
            <button type="button" onClick={() => setModalOpen(false)} className="px-3 py-1.5 text-xs font-medium border border-slate-300 dark:border-slate-600 rounded-lg">Cancel</button>
            <button type="submit" disabled={saving} className="px-4 py-1.5 text-xs font-medium text-white bg-indigo-700 rounded-lg hover:bg-indigo-800">
              {saving ? 'Saving...' : 'Save Payment'}
            </button>
          </div>
        </form>
      </Modal>

      <ConfirmDialog {...confirmProps} />
    </div>
  );
}
