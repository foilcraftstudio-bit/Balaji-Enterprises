import { useEffect, useState } from 'react';
import { History, Pencil, Plus, Trash2 } from 'lucide-react';
import { ExportButtons } from '../components/ExportButtons.tsx';
import { Modal } from '../components/Modal.tsx';
import type { Purchase, UserRole, Vendor } from '../types.ts';
import { apiFetch } from '../utils/api.ts';
import { formatDDMMYYYY, formatINR, todayISO } from '../utils/format.ts';

const CATEGORIES = ['Paper', 'Foil', 'Ink', 'Plates', 'Job Work', 'Other'];

export function PurchasesPage({
  role,
  onOpenHistory,
}: {
  role: UserRole;
  onOpenHistory: (table: string, id: number, label: string) => void;
}) {
  const [rows, setRows] = useState<Purchase[]>([]);
  const [vendors, setVendors] = useState<Vendor[]>([]);
  const [modalOpen, setModalOpen] = useState(false);
  const [editId, setEditId] = useState<number | null>(null);
  const [error, setError] = useState('');
  const [saving, setSaving] = useState(false);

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

  const load = () =>
    Promise.all([
      apiFetch<Purchase[]>('/api/purchases'),
      apiFetch<Vendor[]>('/api/vendors'),
    ]).then(([p, v]) => {
      setRows(p);
      setVendors(v);
    });

  useEffect(() => {
    load();
  }, []);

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
      } else {
        await apiFetch('/api/purchases', { method: 'POST', body: JSON.stringify(payload) });
      }
      setModalOpen(false);
      await load();
    } catch (err: any) {
      setError(err.message);
    } finally {
      setSaving(false);
    }
  };

  const handleDelete = async (p: Purchase) => {
    if (!confirm(`Soft-delete purchase bill "${p.bill_no || p.item}"?`)) return;
    await apiFetch(`/api/purchases/${p.id}`, { method: 'DELETE' });
    await load();
  };

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="text-xs text-slate-600">
          Bills: <strong className="text-slate-900">{rows.length}</strong> · Total Purchases:{' '}
          <strong className="text-slate-900 font-mono">{formatINR(rows.reduce((s, r) => s + r.total, 0))}</strong>
        </div>
        <div className="flex items-center gap-2">
          <ExportButtons module="purchases" role={role} />
          <button type="button" onClick={openCreate} className="inline-flex items-center gap-1.5 px-3 py-1.5 text-sm font-medium text-white bg-indigo-700 rounded-lg hover:bg-indigo-800">
            <Plus className="w-4 h-4" /> Add Purchase
          </button>
        </div>
      </div>

      <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead className="bg-slate-50 border-b border-slate-200 text-slate-600 uppercase">
              <tr>
                <th className="px-4 py-3">Date / Bill No</th>
                <th className="px-4 py-3">Vendor & Item</th>
                <th className="px-4 py-3 text-right">Qty × Rate</th>
                <th className="px-4 py-3 text-right">GST</th>
                <th className="px-4 py-3 text-right">Total</th>
                <th className="px-4 py-3">Status</th>
                <th className="px-4 py-3 text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {rows.map((p) => (
                <tr key={p.id} className="hover:bg-slate-50">
                  <td className="px-4 py-3">
                    <div className="font-mono font-semibold text-slate-900">{p.bill_no || `#${p.id}`}</div>
                    <div className="font-mono text-slate-500">{formatDDMMYYYY(p.purchase_date)}</div>
                  </td>
                  <td className="px-4 py-3">
                    <div className="font-semibold text-slate-900">{p.vendor_name}</div>
                    <div className="text-slate-700">{p.item} <span className="text-slate-400">({p.category})</span></div>
                  </td>
                  <td className="px-4 py-3 text-right font-mono">{p.quantity} × {formatINR(p.rate)}</td>
                  <td className="px-4 py-3 text-right font-mono">{formatINR(p.gst_amount)} ({p.gst_percent}%)</td>
                  <td className="px-4 py-3 text-right font-mono font-semibold text-slate-900">{formatINR(p.total)}</td>
                  <td className="px-4 py-3">
                    <span className={`px-2 py-0.5 rounded-full text-[11px] font-medium ${p.payment_status === 'Paid' ? 'bg-emerald-100 text-emerald-800' : 'bg-amber-100 text-amber-800'}`}>
                      {p.payment_status}
                    </span>
                  </td>
                  <td className="px-4 py-3 text-right">
                    <div className="inline-flex items-center gap-1">
                      <button type="button" onClick={() => onOpenHistory('purchases', p.id, p.bill_no || p.item)} className="p-1.5 text-slate-600 hover:bg-slate-100 rounded" title="Change History">
                        <History className="w-3.5 h-3.5" />
                      </button>
                      <button type="button" onClick={() => openEdit(p)} className="p-1.5 text-indigo-700 hover:bg-indigo-50 rounded" title="Edit">
                        <Pencil className="w-3.5 h-3.5" />
                      </button>
                      {role === 'Admin' && (
                        <button type="button" onClick={() => handleDelete(p)} className="p-1.5 text-red-600 hover:bg-red-50 rounded" title="Soft Delete">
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

      <Modal open={modalOpen} onClose={() => setModalOpen(false)} title={editId ? 'Edit Purchase' : 'Record Purchase'}>
        {error && <div className="mb-3 p-2.5 bg-red-50 border border-red-200 text-xs text-red-700 rounded-lg">{error}</div>}
        <form onSubmit={handleSave} className="space-y-3 text-sm">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Vendor *</label>
              <select required value={form.vendor_id} onChange={(e) => setForm({ ...form, vendor_id: e.target.value })} className="w-full px-3 py-1.5 border border-slate-300 rounded-lg bg-white">
                <option value="">Select vendor...</option>
                {vendors.map((v) => <option key={v.id} value={v.id}>{v.name}</option>)}
              </select>
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Purchase Date *</label>
              <input type="date" required value={form.purchase_date} onChange={(e) => setForm({ ...form, purchase_date: e.target.value })} className="w-full px-3 py-1.5 border border-slate-300 rounded-lg" />
            </div>
            <div className="sm:col-span-2">
              <label className="block text-xs font-medium text-slate-700 mb-1">Item Purchased *</label>
              <input required value={form.item} onChange={(e) => setForm({ ...form, item: e.target.value })} placeholder="e.g., Gold Hot Foil Rolls / 350 GSM Art Card" className="w-full px-3 py-1.5 border border-slate-300 rounded-lg" />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Category</label>
              <select value={form.category} onChange={(e) => setForm({ ...form, category: e.target.value })} className="w-full px-3 py-1.5 border border-slate-300 rounded-lg bg-white">
                {CATEGORIES.map((c) => <option key={c} value={c}>{c}</option>)}
              </select>
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Bill No.</label>
              <input value={form.bill_no} onChange={(e) => setForm({ ...form, bill_no: e.target.value })} className="w-full px-3 py-1.5 border border-slate-300 rounded-lg font-mono" />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Quantity *</label>
              <input type="number" step="any" min="0.01" required value={form.quantity} onChange={(e) => setForm({ ...form, quantity: e.target.value })} className="w-full px-3 py-1.5 border border-slate-300 rounded-lg font-mono" />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Rate (₹) *</label>
              <input type="number" step="any" min="0" required value={form.rate} onChange={(e) => setForm({ ...form, rate: e.target.value })} className="w-full px-3 py-1.5 border border-slate-300 rounded-lg font-mono" />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">GST %</label>
              <select value={form.gst_percent} onChange={(e) => setForm({ ...form, gst_percent: e.target.value })} className="w-full px-3 py-1.5 border border-slate-300 rounded-lg bg-white">
                <option value="0">0%</option>
                <option value="5">5%</option>
                <option value="12">12%</option>
                <option value="18">18%</option>
                <option value="28">28%</option>
              </select>
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Payment Status</label>
              <select value={form.payment_status} onChange={(e) => setForm({ ...form, payment_status: e.target.value as any })} className="w-full px-3 py-1.5 border border-slate-300 rounded-lg bg-white">
                <option value="Unpaid">Unpaid</option>
                <option value="Paid">Paid</option>
              </select>
            </div>
          </div>

          <div className="p-3 bg-slate-50 border border-slate-200 rounded-lg flex flex-wrap justify-between gap-2 text-xs">
            <span>Amount: <strong className="font-mono">{formatINR(previewAmt)}</strong></span>
            <span>GST ({form.gst_percent}%): <strong className="font-mono">{formatINR(previewGst)}</strong></span>
            <span>Total: <strong className="font-mono text-indigo-800">{formatINR(previewTotal)}</strong></span>
          </div>

          <div className="flex justify-end gap-2 pt-2 border-t border-slate-200">
            <button type="button" onClick={() => setModalOpen(false)} className="px-3 py-1.5 text-xs font-medium border border-slate-300 rounded-lg">Cancel</button>
            <button type="submit" disabled={saving} className="px-4 py-1.5 text-xs font-medium text-white bg-indigo-700 rounded-lg hover:bg-indigo-800">
              {saving ? 'Saving...' : 'Save Purchase'}
            </button>
          </div>
        </form>
      </Modal>
    </div>
  );
}
