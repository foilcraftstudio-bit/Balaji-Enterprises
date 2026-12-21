import { useEffect, useState } from 'react';
import { History, IndianRupee, Pencil, Plus, Trash2 } from 'lucide-react';
import { ConfirmDialog, useConfirmDialog } from '../components/ConfirmDialog.tsx';
import { EmptyState } from '../components/EmptyState.tsx';
import { ExportButtons } from '../components/ExportButtons.tsx';
import { Modal } from '../components/Modal.tsx';
import { TableSkeleton } from '../components/Skeleton.tsx';
import { useToast } from '../components/ToastProvider.tsx';
import type { CustomerReceipt, JobOrder, UserRole } from '../types.ts';
import { apiFetch } from '../utils/api.ts';
import { formatDDMMYYYY, formatINR, todayISO } from '../utils/format.ts';

const MODES = ['Cash', 'UPI', 'Bank', 'Cheque'] as const;

export function ReceiptsPage({
  role,
  onOpenHistory,
}: {
  role: UserRole;
  onOpenHistory: (table: string, id: number, label: string) => void;
}) {
  const [rows, setRows] = useState<CustomerReceipt[]>([]);
  const [jobs, setJobs] = useState<JobOrder[]>([]);
  const [loading, setLoading] = useState(true);
  const [modalOpen, setModalOpen] = useState(false);
  const [editId, setEditId] = useState<number | null>(null);
  const [error, setError] = useState('');
  const [saving, setSaving] = useState(false);
  const { showSuccess, showError } = useToast();
  const { confirmProps, requestConfirm } = useConfirmDialog();

  const [form, setForm] = useState({
    job_id: '',
    amount: '',
    receipt_date: todayISO(),
    mode: 'UPI',
    reference_no: '',
    notes: '',
  });

  const load = async () => {
    if (rows.length === 0) setLoading(true);
    try {
      const [r, j] = await Promise.all([
        apiFetch<CustomerReceipt[]>('/api/receipts'),
        apiFetch<JobOrder[]>('/api/jobs'),
      ]);
      setRows(r);
      setJobs(j);
    } catch (err: any) {
      showError(`Failed to load receipts: ${err?.message || 'Error'}`);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const selectedJob = jobs.find((j) => String(j.id) === form.job_id);

  const openCreate = () => {
    setEditId(null);
    const firstPending = jobs.find((j) => (j.balance_due || 0) > 0) || jobs[0];
    setForm({
      job_id: firstPending ? String(firstPending.id) : '',
      amount: firstPending ? String(firstPending.balance_due ?? firstPending.total) : '',
      receipt_date: todayISO(),
      mode: 'UPI',
      reference_no: '',
      notes: '',
    });
    setError('');
    setModalOpen(true);
  };

  const openEdit = (r: CustomerReceipt) => {
    setEditId(r.id);
    setForm({
      job_id: String(r.job_id),
      amount: String(r.amount),
      receipt_date: r.receipt_date,
      mode: r.mode,
      reference_no: r.reference_no,
      notes: r.notes,
    });
    setError('');
    setModalOpen(true);
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    setError('');
    try {
      const payload = { ...form, job_id: Number(form.job_id), amount: Number(form.amount) };
      if (editId) {
        await apiFetch(`/api/receipts/${editId}`, { method: 'PUT', body: JSON.stringify(payload) });
        showSuccess('Receipt updated');
      } else {
        const res = await apiFetch<{ receipt_no?: string }>('/api/receipts', {
          method: 'POST',
          body: JSON.stringify(payload),
        });
        showSuccess(res?.receipt_no ? `Receipt ${res.receipt_no} saved` : 'Receipt saved');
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

  const handleDelete = (r: CustomerReceipt) => {
    requestConfirm({
      title: 'Delete Receipt?',
      message: `Are you sure you want to move receipt "${r.receipt_no}" (${formatINR(r.amount)}) to Trash? Admin can restore it later.`,
      confirmLabel: 'Move to Trash',
      tone: 'danger',
      onConfirm: async () => {
        try {
          await apiFetch(`/api/receipts/${r.id}`, { method: 'DELETE' });
          showSuccess(`Receipt ${r.receipt_no} moved to Trash`);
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
          Total Receipts: <strong className="text-slate-900 dark:text-slate-100">{rows.length}</strong> · Collected:{' '}
          <strong className="text-emerald-700 dark:text-emerald-400 font-mono">
            {formatINR(rows.reduce((s, r) => s + r.amount, 0))}
          </strong>
        </div>
        <div className="flex items-center gap-2">
          <ExportButtons module="customer_receipts" role={role} />
          <button
            type="button"
            onClick={openCreate}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 text-sm font-medium text-white bg-indigo-700 rounded-lg hover:bg-indigo-800"
          >
            <Plus className="w-4 h-4" /> Record Receipt
          </button>
        </div>
      </div>

      {loading ? (
        <TableSkeleton rows={6} cols={5} />
      ) : rows.length === 0 ? (
        <div className="border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden">
          <EmptyState
            icon={<IndianRupee className="w-5 h-5" />}
            title="No customer receipts recorded yet"
            description="Record customer payments against job orders to keep balance due up to date."
            actionLabel="+ Record Receipt"
            onAction={openCreate}
          />
        </div>
      ) : (
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="bg-slate-50 dark:bg-slate-800/80 border-b border-slate-200 dark:border-slate-800 text-slate-600 dark:text-slate-300 uppercase">
                <tr>
                  <th className="px-4 py-3">Receipt No / Date</th>
                  <th className="px-4 py-3">Customer &amp; Job</th>
                  <th className="px-4 py-3">Mode &amp; Ref</th>
                  <th className="px-4 py-3 text-right">Amount</th>
                  <th className="px-4 py-3 text-right">Job Balance Due</th>
                  <th className="px-4 py-3 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                {rows.map((r) => (
                  <tr key={r.id} className="hover:bg-slate-50 dark:hover:bg-slate-800/60">
                    <td className="px-4 py-3">
                      <div className="font-mono font-semibold text-indigo-800 dark:text-indigo-300">{r.receipt_no}</div>
                      <div className="font-mono text-slate-500 dark:text-slate-400">{formatDDMMYYYY(r.receipt_date)}</div>
                    </td>
                    <td className="px-4 py-3">
                      <div className="font-semibold text-slate-900 dark:text-slate-100">{r.customer_name}</div>
                      <div className="text-slate-600 dark:text-slate-300">
                        <span className="font-mono">{r.job_no}</span> · {r.job_description}
                      </div>
                    </td>
                    <td className="px-4 py-3">
                      <div className="font-medium text-slate-800 dark:text-slate-200">{r.mode}</div>
                      <div className="font-mono text-slate-500 dark:text-slate-400">{r.reference_no || '-'}</div>
                    </td>
                    <td className="px-4 py-3 text-right font-mono font-semibold text-emerald-700 dark:text-emerald-400">
                      {formatINR(r.amount)}
                    </td>
                    <td className="px-4 py-3 text-right font-mono font-semibold text-amber-700 dark:text-amber-400">
                      {formatINR(r.balance_due)}
                    </td>
                    <td className="px-4 py-3 text-right">
                      <div className="inline-flex items-center gap-1">
                        <button type="button" onClick={() => onOpenHistory('customer_receipts', r.id, r.receipt_no)} className="p-1.5 text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 rounded" title="Change History">
                          <History className="w-3.5 h-3.5" />
                        </button>
                        <button type="button" onClick={() => openEdit(r)} className="p-1.5 text-indigo-700 dark:text-indigo-300 hover:bg-indigo-50 dark:hover:bg-indigo-950 rounded" title="Edit">
                          <Pencil className="w-3.5 h-3.5" />
                        </button>
                        {role === 'Admin' && (
                          <button type="button" onClick={() => handleDelete(r)} className="p-1.5 text-red-600 dark:text-red-400 hover:bg-red-50 dark:hover:bg-red-950 rounded" title="Soft Delete">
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

      <Modal open={modalOpen} onClose={() => setModalOpen(false)} title={editId ? 'Edit Receipt' : 'Record Customer Receipt'}>
        {error && <div className="mb-3 p-2.5 bg-red-50 dark:bg-red-950/60 border border-red-200 dark:border-red-800 text-xs text-red-700 dark:text-red-200 rounded-lg">{error}</div>}
        <form onSubmit={handleSave} className="space-y-3 text-sm">
          <div>
            <label className={labelCls}>Job / Invoice *</label>
            <select
              required
              disabled={Boolean(editId)}
              value={form.job_id}
              onChange={(e) => {
                const j = jobs.find((x) => String(x.id) === e.target.value);
                setForm({
                  ...form,
                  job_id: e.target.value,
                  amount: j ? String(j.balance_due ?? j.total) : form.amount,
                });
              }}
              className={`${inputCls} disabled:bg-slate-100 dark:disabled:bg-slate-800/50`}
            >
              <option value="">Select job...</option>
              {jobs.map((j) => (
                <option key={j.id} value={j.id}>
                  {j.job_no} — {j.customer_name} (Bal: {formatINR(j.balance_due)})
                </option>
              ))}
            </select>
          </div>

          {selectedJob && !editId && (
            <div className="p-2.5 bg-slate-50 dark:bg-slate-800/70 border border-slate-200 dark:border-slate-700 rounded-lg text-xs flex justify-between">
              <span>Job Total: <strong className="font-mono">{formatINR(selectedJob.total)}</strong></span>
              <span>Current Balance Due: <strong className="font-mono text-amber-700 dark:text-amber-400">{formatINR(selectedJob.balance_due)}</strong></span>
            </div>
          )}

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className={labelCls}>Amount (₹) *</label>
              <input type="number" step="any" min="0.01" required value={form.amount} onChange={(e) => setForm({ ...form, amount: e.target.value })} className={`${inputCls} font-mono`} />
            </div>
            <div>
              <label className={labelCls}>Receipt Date *</label>
              <input type="date" required value={form.receipt_date} onChange={(e) => setForm({ ...form, receipt_date: e.target.value })} className={inputCls} />
            </div>
            <div>
              <label className={labelCls}>Payment Mode</label>
              <select value={form.mode} onChange={(e) => setForm({ ...form, mode: e.target.value })} className={inputCls}>
                {MODES.map((m) => (
                  <option key={m} value={m}>{m}</option>
                ))}
              </select>
            </div>
            <div>
              <label className={labelCls}>Reference No.</label>
              <input value={form.reference_no} onChange={(e) => setForm({ ...form, reference_no: e.target.value })} placeholder="UPI / NEFT / Cheque no." className={inputCls} />
            </div>
            <div className="sm:col-span-2">
              <label className={labelCls}>Notes</label>
              <input value={form.notes} onChange={(e) => setForm({ ...form, notes: e.target.value })} className={inputCls} />
            </div>
          </div>

          <div className="flex justify-end gap-2 pt-2 border-t border-slate-200 dark:border-slate-700">
            <button type="button" onClick={() => setModalOpen(false)} className="px-3 py-1.5 text-xs font-medium border border-slate-300 dark:border-slate-600 rounded-lg">Cancel</button>
            <button type="submit" disabled={saving} className="px-4 py-1.5 text-xs font-medium text-white bg-indigo-700 rounded-lg hover:bg-indigo-800">
              {saving ? 'Saving...' : 'Save Receipt'}
            </button>
          </div>
        </form>
      </Modal>

      <ConfirmDialog {...confirmProps} />
    </div>
  );
}
