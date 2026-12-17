import { useEffect, useState } from 'react';
import { History, Pencil, Plus, Trash2 } from 'lucide-react';
import { ExportButtons } from '../components/ExportButtons.tsx';
import { Modal } from '../components/Modal.tsx';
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
  const [modalOpen, setModalOpen] = useState(false);
  const [editId, setEditId] = useState<number | null>(null);
  const [error, setError] = useState('');
  const [saving, setSaving] = useState(false);

  const [form, setForm] = useState({
    job_id: '',
    amount: '',
    receipt_date: todayISO(),
    mode: 'UPI',
    reference_no: '',
    notes: '',
  });

  const load = () =>
    Promise.all([
      apiFetch<CustomerReceipt[]>('/api/receipts'),
      apiFetch<JobOrder[]>('/api/jobs'),
    ]).then(([r, j]) => {
      setRows(r);
      setJobs(j);
    });

  useEffect(() => {
    load();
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
      } else {
        await apiFetch('/api/receipts', { method: 'POST', body: JSON.stringify(payload) });
      }
      setModalOpen(false);
      await load();
    } catch (err: any) {
      setError(err.message);
    } finally {
      setSaving(false);
    }
  };

  const handleDelete = async (r: CustomerReceipt) => {
    if (!confirm(`Soft-delete receipt "${r.receipt_no}"?`)) return;
    await apiFetch(`/api/receipts/${r.id}`, { method: 'DELETE' });
    await load();
  };

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="text-xs text-slate-600">
          Total Receipts: <strong className="text-slate-900">{rows.length}</strong> · Collected:{' '}
          <strong className="text-emerald-700 font-mono">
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

      <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead className="bg-slate-50 border-b border-slate-200 text-slate-600 uppercase">
              <tr>
                <th className="px-4 py-3">Receipt No / Date</th>
                <th className="px-4 py-3">Customer & Job</th>
                <th className="px-4 py-3">Mode & Ref</th>
                <th className="px-4 py-3 text-right">Amount</th>
                <th className="px-4 py-3 text-right">Job Balance Due</th>
                <th className="px-4 py-3 text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {rows.map((r) => (
                <tr key={r.id} className="hover:bg-slate-50">
                  <td className="px-4 py-3">
                    <div className="font-mono font-semibold text-indigo-800">{r.receipt_no}</div>
                    <div className="font-mono text-slate-500">{formatDDMMYYYY(r.receipt_date)}</div>
                  </td>
                  <td className="px-4 py-3">
                    <div className="font-semibold text-slate-900">{r.customer_name}</div>
                    <div className="text-slate-600">
                      <span className="font-mono">{r.job_no}</span> · {r.job_description}
                    </div>
                  </td>
                  <td className="px-4 py-3">
                    <div className="font-medium text-slate-800">{r.mode}</div>
                    <div className="font-mono text-slate-500">{r.reference_no || '-'}</div>
                  </td>
                  <td className="px-4 py-3 text-right font-mono font-semibold text-emerald-700">
                    {formatINR(r.amount)}
                  </td>
                  <td className="px-4 py-3 text-right font-mono font-semibold text-amber-700">
                    {formatINR(r.balance_due)}
                  </td>
                  <td className="px-4 py-3 text-right">
                    <div className="inline-flex items-center gap-1">
                      <button type="button" onClick={() => onOpenHistory('customer_receipts', r.id, r.receipt_no)} className="p-1.5 text-slate-600 hover:bg-slate-100 rounded" title="Change History">
                        <History className="w-3.5 h-3.5" />
                      </button>
                      <button type="button" onClick={() => openEdit(r)} className="p-1.5 text-indigo-700 hover:bg-indigo-50 rounded" title="Edit">
                        <Pencil className="w-3.5 h-3.5" />
                      </button>
                      {role === 'Admin' && (
                        <button type="button" onClick={() => handleDelete(r)} className="p-1.5 text-red-600 hover:bg-red-50 rounded" title="Soft Delete">
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      )}
                    </div>
                  </td>
                </tr>
              ))}
              {rows.length === 0 && (
                <tr>
                  <td colSpan={6} className="px-4 py-8 text-center text-slate-500">No receipts recorded yet.</td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </div>

      <Modal open={modalOpen} onClose={() => setModalOpen(false)} title={editId ? 'Edit Receipt' : 'Record Customer Receipt'}>
        {error && <div className="mb-3 p-2.5 bg-red-50 border border-red-200 text-xs text-red-700 rounded-lg">{error}</div>}
        <form onSubmit={handleSave} className="space-y-3 text-sm">
          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1">Job / Invoice *</label>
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
              className="w-full px-3 py-1.5 border border-slate-300 rounded-lg bg-white disabled:bg-slate-100"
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
            <div className="p-2.5 bg-slate-50 border border-slate-200 rounded-lg text-xs flex justify-between">
              <span>Job Total: <strong className="font-mono">{formatINR(selectedJob.total)}</strong></span>
              <span>Current Balance Due: <strong className="font-mono text-amber-700">{formatINR(selectedJob.balance_due)}</strong></span>
            </div>
          )}

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Amount (₹) *</label>
              <input type="number" step="any" min="0.01" required value={form.amount} onChange={(e) => setForm({ ...form, amount: e.target.value })} className="w-full px-3 py-1.5 border border-slate-300 rounded-lg font-mono" />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Receipt Date *</label>
              <input type="date" required value={form.receipt_date} onChange={(e) => setForm({ ...form, receipt_date: e.target.value })} className="w-full px-3 py-1.5 border border-slate-300 rounded-lg" />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Payment Mode</label>
              <select value={form.mode} onChange={(e) => setForm({ ...form, mode: e.target.value })} className="w-full px-3 py-1.5 border border-slate-300 rounded-lg bg-white">
                {MODES.map((m) => (
                  <option key={m} value={m}>{m}</option>
                ))}
              </select>
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Reference No.</label>
              <input value={form.reference_no} onChange={(e) => setForm({ ...form, reference_no: e.target.value })} placeholder="UPI / NEFT / Cheque no." className="w-full px-3 py-1.5 border border-slate-300 rounded-lg" />
            </div>
            <div className="sm:col-span-2">
              <label className="block text-xs font-medium text-slate-700 mb-1">Notes</label>
              <input value={form.notes} onChange={(e) => setForm({ ...form, notes: e.target.value })} className="w-full px-3 py-1.5 border border-slate-300 rounded-lg" />
            </div>
          </div>

          <div className="flex justify-end gap-2 pt-2 border-t border-slate-200">
            <button type="button" onClick={() => setModalOpen(false)} className="px-3 py-1.5 text-xs font-medium border border-slate-300 rounded-lg">Cancel</button>
            <button type="submit" disabled={saving} className="px-4 py-1.5 text-xs font-medium text-white bg-indigo-700 rounded-lg hover:bg-indigo-800">
              {saving ? 'Saving...' : 'Save Receipt'}
            </button>
          </div>
        </form>
      </Modal>
    </div>
  );
}
