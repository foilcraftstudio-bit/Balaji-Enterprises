import { useEffect, useState } from 'react';
import { CheckCircle2, History, Pencil, Plus, Trash2 } from 'lucide-react';
import { ExportButtons } from '../components/ExportButtons.tsx';
import { Modal } from '../components/Modal.tsx';
import type { Customer, FollowUp, JobOrder, UserRole } from '../types.ts';
import { apiFetch } from '../utils/api.ts';
import { formatDDMMYYYY, todayISO } from '../utils/format.ts';

export function FollowUpsPage({
  role,
  onOpenHistory,
}: {
  role: UserRole;
  onOpenHistory: (table: string, id: number, label: string) => void;
}) {
  const [rows, setRows] = useState<FollowUp[]>([]);
  const [customers, setCustomers] = useState<Customer[]>([]);
  const [jobs, setJobs] = useState<JobOrder[]>([]);
  const [modalOpen, setModalOpen] = useState(false);
  const [editId, setEditId] = useState<number | null>(null);
  const [error, setError] = useState('');
  const [saving, setSaving] = useState(false);

  const [form, setForm] = useState({
    title: '',
    customer_id: '',
    job_id: '',
    due_date: todayISO(),
    status: 'Pending' as 'Pending' | 'Done',
    notes: '',
  });

  const load = () =>
    Promise.all([
      apiFetch<FollowUp[]>('/api/follow-ups'),
      apiFetch<Customer[]>('/api/customers'),
      apiFetch<JobOrder[]>('/api/jobs'),
    ]).then(([f, c, j]) => {
      setRows(f);
      setCustomers(c);
      setJobs(j);
    });

  useEffect(() => {
    load();
  }, []);

  const openCreate = () => {
    setEditId(null);
    setForm({ title: '', customer_id: '', job_id: '', due_date: todayISO(), status: 'Pending', notes: '' });
    setError('');
    setModalOpen(true);
  };

  const openEdit = (f: FollowUp) => {
    setEditId(f.id);
    setForm({
      title: f.title,
      customer_id: f.customer_id ? String(f.customer_id) : '',
      job_id: f.job_id ? String(f.job_id) : '',
      due_date: f.due_date,
      status: f.status,
      notes: f.notes,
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
        customer_id: form.customer_id ? Number(form.customer_id) : null,
        job_id: form.job_id ? Number(form.job_id) : null,
      };
      if (editId) {
        await apiFetch(`/api/follow-ups/${editId}`, { method: 'PUT', body: JSON.stringify(payload) });
      } else {
        await apiFetch('/api/follow-ups', { method: 'POST', body: JSON.stringify(payload) });
      }
      setModalOpen(false);
      await load();
    } catch (err: any) {
      setError(err.message);
    } finally {
      setSaving(false);
    }
  };

  const handleToggle = async (id: number) => {
    await apiFetch(`/api/follow-ups/${id}/toggle`, { method: 'PATCH' });
    await load();
  };

  const handleDelete = async (f: FollowUp) => {
    if (!confirm(`Soft-delete task "${f.title}"?`)) return;
    await apiFetch(`/api/follow-ups/${f.id}`, { method: 'DELETE' });
    await load();
  };

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="text-xs text-slate-600">
          Pending: <strong className="text-amber-700">{rows.filter((r) => r.status === 'Pending').length}</strong> · Done:{' '}
          <strong className="text-emerald-700">{rows.filter((r) => r.status === 'Done').length}</strong>
        </div>
        <div className="flex items-center gap-2">
          <ExportButtons module="follow_ups" role={role} />
          <button type="button" onClick={openCreate} className="inline-flex items-center gap-1.5 px-3 py-1.5 text-sm font-medium text-white bg-indigo-700 rounded-lg hover:bg-indigo-800">
            <Plus className="w-4 h-4" /> Add Follow-up
          </button>
        </div>
      </div>

      <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead className="bg-slate-50 border-b border-slate-200 text-slate-600 uppercase">
              <tr>
                <th className="px-4 py-3">Due Date</th>
                <th className="px-4 py-3">Task / Follow-up</th>
                <th className="px-4 py-3">Linked Customer / Job</th>
                <th className="px-4 py-3">Status</th>
                <th className="px-4 py-3 text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {rows.map((f) => (
                <tr key={f.id} className="hover:bg-slate-50">
                  <td className="px-4 py-3 font-mono">{formatDDMMYYYY(f.due_date)}</td>
                  <td className="px-4 py-3">
                    <div className={`font-semibold ${f.status === 'Done' ? 'line-through text-slate-400' : 'text-slate-900'}`}>
                      {f.title}
                    </div>
                    <div className="text-slate-500">{f.notes || ''}</div>
                  </td>
                  <td className="px-4 py-3">
                    <div>{f.customer_name || '-'}</div>
                    <div className="font-mono text-slate-500">{f.job_no || ''}</div>
                  </td>
                  <td className="px-4 py-3">
                    <button
                      type="button"
                      onClick={() => handleToggle(f.id)}
                      className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] font-medium ${
                        f.status === 'Done' ? 'bg-emerald-100 text-emerald-800' : 'bg-amber-100 text-amber-800'
                      }`}
                    >
                      <CheckCircle2 className="w-3 h-3" /> {f.status}
                    </button>
                  </td>
                  <td className="px-4 py-3 text-right">
                    <div className="inline-flex items-center gap-1">
                      <button type="button" onClick={() => onOpenHistory('follow_ups', f.id, f.title)} className="p-1.5 text-slate-600 hover:bg-slate-100 rounded" title="Change History">
                        <History className="w-3.5 h-3.5" />
                      </button>
                      <button type="button" onClick={() => openEdit(f)} className="p-1.5 text-indigo-700 hover:bg-indigo-50 rounded" title="Edit">
                        <Pencil className="w-3.5 h-3.5" />
                      </button>
                      {role === 'Admin' && (
                        <button type="button" onClick={() => handleDelete(f)} className="p-1.5 text-red-600 hover:bg-red-50 rounded" title="Soft Delete">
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

      <Modal open={modalOpen} onClose={() => setModalOpen(false)} title={editId ? 'Edit Follow-up' : 'New Follow-up'}>
        {error && <div className="mb-3 p-2.5 bg-red-50 border border-red-200 text-xs text-red-700 rounded-lg">{error}</div>}
        <form onSubmit={handleSave} className="space-y-3 text-sm">
          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1">Task / Follow-up Title *</label>
            <input required value={form.title} onChange={(e) => setForm({ ...form, title: e.target.value })} placeholder="e.g., Confirm gold foil shade with client" className="w-full px-3 py-1.5 border border-slate-300 rounded-lg" />
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Customer (optional)</label>
              <select value={form.customer_id} onChange={(e) => setForm({ ...form, customer_id: e.target.value })} className="w-full px-3 py-1.5 border border-slate-300 rounded-lg bg-white">
                <option value="">None</option>
                {customers.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
              </select>
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Job Order (optional)</label>
              <select value={form.job_id} onChange={(e) => setForm({ ...form, job_id: e.target.value })} className="w-full px-3 py-1.5 border border-slate-300 rounded-lg bg-white">
                <option value="">None</option>
                {jobs.map((j) => <option key={j.id} value={j.id}>{j.job_no} — {j.customer_name}</option>)}
              </select>
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Due Date *</label>
              <input type="date" required value={form.due_date} onChange={(e) => setForm({ ...form, due_date: e.target.value })} className="w-full px-3 py-1.5 border border-slate-300 rounded-lg" />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Status</label>
              <select value={form.status} onChange={(e) => setForm({ ...form, status: e.target.value as any })} className="w-full px-3 py-1.5 border border-slate-300 rounded-lg bg-white">
                <option value="Pending">Pending</option>
                <option value="Done">Done</option>
              </select>
            </div>
          </div>
          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1">Notes</label>
            <textarea rows={2} value={form.notes} onChange={(e) => setForm({ ...form, notes: e.target.value })} className="w-full px-3 py-1.5 border border-slate-300 rounded-lg" />
          </div>
          <div className="flex justify-end gap-2 pt-2 border-t border-slate-200">
            <button type="button" onClick={() => setModalOpen(false)} className="px-3 py-1.5 text-xs font-medium border border-slate-300 rounded-lg">Cancel</button>
            <button type="submit" disabled={saving} className="px-4 py-1.5 text-xs font-medium text-white bg-indigo-700 rounded-lg hover:bg-indigo-800">
              {saving ? 'Saving...' : 'Save Task'}
            </button>
          </div>
        </form>
      </Modal>
    </div>
  );
}
