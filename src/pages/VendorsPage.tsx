import { useEffect, useState } from 'react';
import { ArrowLeft, History, Pencil, Plus, Search, Store, Trash2 } from 'lucide-react';
import { ExportButtons } from '../components/ExportButtons.tsx';
import { Modal } from '../components/Modal.tsx';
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
    setLoading(true);
    try {
      const [v, p, vp] = await Promise.all([
        apiFetch<Vendor[]>('/api/vendors'),
        apiFetch<Purchase[]>('/api/purchases'),
        apiFetch<VendorPayment[]>('/api/vendor-payments'),
      ]);
      setRows(v);
      setPurchases(p);
      setPayments(vp);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void load();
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
      } else {
        await apiFetch('/api/vendors', { method: 'POST', body: JSON.stringify(payload) });
      }
      setModalOpen(false);
      await load();
    } catch (err: any) {
      setError(err.message);
    } finally {
      setSaving(false);
    }
  };

  const handleDelete = async (v: Vendor) => {
    if (!confirm(`Soft-delete vendor "${v.name}"?`)) return;
    await apiFetch(`/api/vendors/${v.id}`, { method: 'DELETE' });
    if (selectedVendorId === v.id && onSelectVendor) {
      onSelectVendor(null);
    }
    await load();
  };

  const selectedVendor = selectedVendorId ? rows.find((v) => v.id === selectedVendorId) || null : null;

  const filtered = rows.filter((v) => {
    const q = search.toLowerCase();
    return !q || v.name.toLowerCase().includes(q) || v.category.toLowerCase().includes(q) || v.gstin.toLowerCase().includes(q);
  });

  const vendorModal = (
    <Modal open={modalOpen} onClose={() => setModalOpen(false)} title={editId ? 'Edit Vendor' : 'Add Vendor'}>
      {error && <div className="mb-3 p-2.5 bg-red-50 border border-red-200 text-xs text-red-700 rounded-lg">{error}</div>}
      <form onSubmit={handleSave} className="space-y-3 text-sm">
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <div className="sm:col-span-2">
            <label className="block text-xs font-medium text-slate-700 mb-1">Vendor Name *</label>
            <input required value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} className="w-full px-3 py-1.5 border border-slate-300 rounded-lg" />
          </div>
          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1">Contact Person</label>
            <input value={form.contact} onChange={(e) => setForm({ ...form, contact: e.target.value })} className="w-full px-3 py-1.5 border border-slate-300 rounded-lg" />
          </div>
          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1">Phone</label>
            <input value={form.phone} onChange={(e) => setForm({ ...form, phone: e.target.value })} className="w-full px-3 py-1.5 border border-slate-300 rounded-lg" />
          </div>
          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1">Category</label>
            <select value={form.category} onChange={(e) => setForm({ ...form, category: e.target.value })} className="w-full px-3 py-1.5 border border-slate-300 rounded-lg bg-white">
              {CATEGORIES.map((c) => <option key={c} value={c}>{c}</option>)}
            </select>
          </div>
          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1">GSTIN (optional)</label>
            <input value={form.gstin} onChange={(e) => setForm({ ...form, gstin: e.target.value.toUpperCase() })} className="w-full px-3 py-1.5 border border-slate-300 rounded-lg font-mono" />
          </div>
          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1">Opening Payable (₹)</label>
            <input type="number" step="any" min="0" value={form.opening_payable} onChange={(e) => setForm({ ...form, opening_payable: e.target.value })} className="w-full px-3 py-1.5 border border-slate-300 rounded-lg font-mono" />
          </div>
          <div className="sm:col-span-2">
            <label className="block text-xs font-medium text-slate-700 mb-1">Notes</label>
            <input value={form.notes} onChange={(e) => setForm({ ...form, notes: e.target.value })} className="w-full px-3 py-1.5 border border-slate-300 rounded-lg" />
          </div>
        </div>
        <div className="flex justify-end gap-2 pt-2 border-t border-slate-200">
          <button type="button" onClick={() => setModalOpen(false)} className="px-3 py-1.5 text-xs font-medium border border-slate-300 rounded-lg">Cancel</button>
          <button type="submit" disabled={saving} className="px-4 py-1.5 text-xs font-medium text-white bg-indigo-700 rounded-lg hover:bg-indigo-800">
            {saving ? 'Saving...' : 'Save Vendor'}
          </button>
        </div>
      </form>
    </Modal>
  );

  if (selectedVendorId) {
    if (loading && !selectedVendor) {
      return (
        <div className="space-y-4">
          <button
            type="button"
            onClick={() => onSelectVendor?.(null)}
            className="inline-flex items-center gap-1.5 text-xs font-medium text-indigo-700 hover:underline"
          >
            <ArrowLeft className="w-3.5 h-3.5" /> Back to Vendors
          </button>
          <div className="bg-white border border-slate-200 rounded-xl p-8 text-center text-sm text-slate-500">
            Loading vendor details...
          </div>
        </div>
      );
    }

    if (!selectedVendor) {
      return (
        <div className="space-y-4">
          <button
            type="button"
            onClick={() => onSelectVendor?.(null)}
            className="inline-flex items-center gap-1.5 text-xs font-medium text-indigo-700 hover:underline"
          >
            <ArrowLeft className="w-3.5 h-3.5" /> Back to Vendors
          </button>
          <div className="bg-white border border-slate-200 rounded-xl p-8 text-center">
            <div className="text-sm font-semibold text-slate-800">Vendor not found</div>
            <p className="text-xs text-slate-500 mt-1">This vendor does not exist or has been moved to Trash.</p>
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
          className="inline-flex items-center gap-1.5 text-xs font-medium text-indigo-700 hover:underline"
        >
          <ArrowLeft className="w-3.5 h-3.5" /> Back to Vendors
        </button>

        <div className="bg-white border border-slate-200 rounded-xl p-4 sm:p-5 space-y-4">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div className="flex items-start gap-3">
              <div className="w-10 h-10 rounded-lg bg-indigo-50 text-indigo-700 flex items-center justify-center shrink-0">
                <Store className="w-5 h-5" />
              </div>
              <div>
                <div className="flex flex-wrap items-center gap-2">
                  <h2 className="text-lg font-bold text-slate-900">{selectedVendor.name}</h2>
                  <span className="px-2 py-0.5 rounded-full text-[11px] font-medium bg-slate-100 text-slate-700">
                    {selectedVendor.category}
                  </span>
                </div>
                <div className="text-xs text-slate-600 mt-1 flex flex-wrap gap-x-4 gap-y-1">
                  <span>Contact: {selectedVendor.contact || '-'}</span>
                  <span>Phone: <span className="font-mono">{selectedVendor.phone || '-'}</span></span>
                  <span>GSTIN: <span className="font-mono">{selectedVendor.gstin || 'Unregistered'}</span></span>
                </div>
                {selectedVendor.notes && (
                  <p className="text-xs text-slate-500 mt-1">{selectedVendor.notes}</p>
                )}
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={() => onOpenHistory('vendors', selectedVendor.id, selectedVendor.name)}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium border border-slate-300 rounded-lg hover:bg-slate-50"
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
                  className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium text-red-700 border border-red-200 rounded-lg hover:bg-red-50"
                >
                  <Trash2 className="w-3.5 h-3.5" /> Delete
                </button>
              )}
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-4 gap-3 pt-3 border-t border-slate-100">
            <div className="p-3 rounded-lg bg-slate-50 border border-slate-200">
              <div className="text-[11px] text-slate-500">Opening Payable</div>
              <div className="text-sm font-bold font-mono text-slate-900 mt-0.5">{formatINR(selectedVendor.opening_payable)}</div>
            </div>
            <div className="p-3 rounded-lg bg-slate-50 border border-slate-200">
              <div className="text-[11px] text-slate-500">Total Purchases</div>
              <div className="text-sm font-bold font-mono text-slate-900 mt-0.5">{formatINR(selectedVendor.total_purchases)}</div>
            </div>
            <div className="p-3 rounded-lg bg-slate-50 border border-slate-200">
              <div className="text-[11px] text-slate-500">Total Paid</div>
              <div className="text-sm font-bold font-mono text-emerald-700 mt-0.5">{formatINR(selectedVendor.total_paid)}</div>
            </div>
            <div className="p-3 rounded-lg bg-slate-50 border border-slate-200">
              <div className="text-[11px] text-slate-500">Outstanding Payable</div>
              <div className="text-sm font-bold font-mono text-rose-700 mt-0.5">{formatINR(selectedVendor.outstanding_payable)}</div>
            </div>
          </div>
        </div>

        <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
          <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
            <div className="px-4 py-3 border-b border-slate-200 text-sm font-semibold text-slate-800">
              Purchase Bills ({vendorPurchases.length})
            </div>
            {vendorPurchases.length === 0 ? (
              <div className="p-6 text-center text-xs text-slate-500">No purchase bills for this vendor.</div>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-left text-xs">
                  <thead className="bg-slate-50 border-b border-slate-200 text-slate-600">
                    <tr>
                      <th className="px-3 py-2">Date / Bill</th>
                      <th className="px-3 py-2">Item</th>
                      <th className="px-3 py-2 text-right">Total</th>
                      <th className="px-3 py-2 text-right">Paid</th>
                      <th className="px-3 py-2">Status</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {vendorPurchases.map((p) => (
                      <tr key={p.id}>
                        <td className="px-3 py-2">
                          <div className="font-mono font-semibold text-slate-900">{p.bill_no || `#${p.id}`}</div>
                          <div className="font-mono text-slate-500">{formatDDMMYYYY(p.purchase_date)}</div>
                        </td>
                        <td className="px-3 py-2 text-slate-700">{p.item}</td>
                        <td className="px-3 py-2 text-right font-mono">{formatINR(p.total)}</td>
                        <td className="px-3 py-2 text-right font-mono text-emerald-700">{formatINR(p.paid_against_bill || 0)}</td>
                        <td className="px-3 py-2">
                          <span className={`px-2 py-0.5 rounded-full text-[11px] font-medium ${p.payment_status === 'Paid' ? 'bg-emerald-100 text-emerald-800' : 'bg-amber-100 text-amber-800'}`}>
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

          <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
            <div className="px-4 py-3 border-b border-slate-200 text-sm font-semibold text-slate-800">
              Vendor Payments ({vendorPayments.length})
            </div>
            {vendorPayments.length === 0 ? (
              <div className="p-6 text-center text-xs text-slate-500">No payments recorded for this vendor.</div>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-left text-xs">
                  <thead className="bg-slate-50 border-b border-slate-200 text-slate-600">
                    <tr>
                      <th className="px-3 py-2">Date</th>
                      <th className="px-3 py-2">Bill Ref</th>
                      <th className="px-3 py-2">Mode / Ref</th>
                      <th className="px-3 py-2 text-right">Amount</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {vendorPayments.map((vp) => (
                      <tr key={vp.id}>
                        <td className="px-3 py-2 font-mono">{formatDDMMYYYY(vp.payment_date)}</td>
                        <td className="px-3 py-2 text-slate-700">{vp.purchase_bill_no || 'On Account'}</td>
                        <td className="px-3 py-2 text-slate-600">{vp.mode}{vp.reference_no ? ` · ${vp.reference_no}` : ''}</td>
                        <td className="px-3 py-2 text-right font-mono font-semibold text-emerald-700">{formatINR(vp.amount)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        </div>

        {vendorModal}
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
            className="w-full pl-9 pr-3 py-1.5 text-sm bg-white border border-slate-300 rounded-lg"
          />
        </div>
        <div className="flex items-center gap-2">
          <ExportButtons module="vendors" role={role} />
          <button type="button" onClick={openCreate} className="inline-flex items-center gap-1.5 px-3 py-1.5 text-sm font-medium text-white bg-indigo-700 rounded-lg hover:bg-indigo-800">
            <Plus className="w-4 h-4" /> Add Vendor
          </button>
        </div>
      </div>

      <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead className="bg-slate-50 border-b border-slate-200 text-slate-600 uppercase">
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
            <tbody className="divide-y divide-slate-100">
              {filtered.map((v) => (
                <tr key={v.id} className="hover:bg-slate-50">
                  <td className="px-4 py-3 font-semibold">
                    {onSelectVendor ? (
                      <button
                        type="button"
                        onClick={() => onSelectVendor(v.id)}
                        className="text-indigo-700 hover:underline text-left"
                      >
                        {v.name}
                      </button>
                    ) : (
                      <span className="text-slate-900">{v.name}</span>
                    )}
                  </td>
                  <td className="px-4 py-3">
                    <div>{v.contact || '-'}</div>
                    <div className="font-mono text-slate-500">{v.phone || '-'}</div>
                  </td>
                  <td className="px-4 py-3">{v.category}</td>
                  <td className="px-4 py-3 font-mono">{v.gstin || 'Unregistered'}</td>
                  <td className="px-4 py-3 text-right font-mono">{formatINR(v.total_purchases)}</td>
                  <td className="px-4 py-3 text-right font-mono font-semibold text-rose-700">{formatINR(v.outstanding_payable)}</td>
                  <td className="px-4 py-3 text-right">
                    <div className="inline-flex items-center gap-1">
                      <button type="button" onClick={() => onOpenHistory('vendors', v.id, v.name)} className="p-1.5 text-slate-600 hover:bg-slate-100 rounded" title="Change History">
                        <History className="w-3.5 h-3.5" />
                      </button>
                      <button type="button" onClick={() => openEdit(v)} className="p-1.5 text-indigo-700 hover:bg-indigo-50 rounded" title="Edit">
                        <Pencil className="w-3.5 h-3.5" />
                      </button>
                      {role === 'Admin' && (
                        <button type="button" onClick={() => handleDelete(v)} className="p-1.5 text-red-600 hover:bg-red-50 rounded" title="Soft Delete">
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

      {vendorModal}
    </div>
  );
}
