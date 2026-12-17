import { useEffect, useState } from 'react';
import type { BusinessSettings, Customer, JobOrder, UserRole } from '../types.ts';
import { apiFetch } from '../utils/api.ts';
import { formatINR, todayISO } from '../utils/format.ts';
import { Modal } from './Modal.tsx';

const PRODUCT_TYPES = ['Visiting Card', 'Box', 'Label', 'Foil Stamping', 'Other'] as const;
const JOB_STATUSES = ['Quote', 'In Production', 'Ready', 'Delivered', 'Paid'] as const;

export function JobFormModal({
  open,
  onClose,
  editJob,
  userRole = 'Staff',
  defaultCustomerId,
  customers: initialCustomers,
  onSaved,
}: {
  open: boolean;
  onClose: () => void;
  editJob?: JobOrder | null;
  userRole?: UserRole;
  defaultCustomerId?: number | null;
  customers?: Customer[];
  onSaved: (info: { mode: 'create' | 'edit'; jobNo?: string }) => void;
}) {
  const [customers, setCustomers] = useState<Customer[]>(initialCustomers || []);
  const [defaultHsnSac, setDefaultHsnSac] = useState('');
  const [error, setError] = useState('');
  const [saving, setSaving] = useState(false);

  const [form, setForm] = useState({
    job_date: todayISO(),
    customer_id: '',
    description: '',
    product_type: 'Foil Stamping',
    size: '',
    material: '',
    hsn_sac: '',
    invoice_no: '',
    quantity: '1000',
    rate: '5',
    gst_percent: '18',
    delivery_date: todayISO(),
    status: 'Quote',
    notes: '',
  });

  useEffect(() => {
    if (!open) return;
    setError('');
    apiFetch<BusinessSettings>('/api/settings')
      .then((s) => {
        const dHsn = s?.default_hsn_sac || '';
        setDefaultHsnSac(dHsn);
        if (!editJob && dHsn) {
          setForm((prev) => (prev.hsn_sac ? prev : { ...prev, hsn_sac: dHsn }));
        }
      })
      .catch(() => {
        // ignore if settings unavailable
      });

    if (initialCustomers && initialCustomers.length > 0) {
      setCustomers(initialCustomers);
    } else {
      apiFetch<Customer[]>('/api/customers')
        .then((list) => {
          setCustomers(list);
          if (!editJob && list.length > 0) {
            const fallbackId = defaultCustomerId ? String(defaultCustomerId) : String(list[0].id);
            setForm((prev) => (prev.customer_id ? prev : { ...prev, customer_id: fallbackId }));
          }
        })
        .catch((err) => setError(err.message));
    }
  }, [open, initialCustomers, editJob, defaultCustomerId]);

  useEffect(() => {
    if (!open) return;
    if (editJob) {
      setForm({
        job_date: editJob.job_date,
        customer_id: String(editJob.customer_id),
        description: editJob.description,
        product_type: editJob.product_type,
        size: editJob.size,
        material: editJob.material,
        hsn_sac: editJob.hsn_sac || '',
        invoice_no: editJob.invoice_no || '',
        quantity: String(editJob.quantity),
        rate: String(editJob.rate),
        gst_percent: String(editJob.gst_percent),
        delivery_date: editJob.delivery_date,
        status: editJob.status,
        notes: editJob.notes,
      });
    } else {
      const firstCustId = defaultCustomerId
        ? String(defaultCustomerId)
        : initialCustomers && initialCustomers[0]
        ? String(initialCustomers[0].id)
        : customers[0]
        ? String(customers[0].id)
        : '';
      setForm({
        job_date: todayISO(),
        customer_id: firstCustId,
        description: '',
        product_type: 'Foil Stamping',
        size: '',
        material: '',
        hsn_sac: defaultHsnSac,
        invoice_no: '',
        quantity: '1000',
        rate: '5',
        gst_percent: '18',
        delivery_date: todayISO(),
        status: 'Quote',
        notes: '',
      });
    }
  }, [open, editJob]);

  const previewAmount = Math.max(0, (Number(form.quantity) || 0) * (Number(form.rate) || 0));
  const previewGst = (previewAmount * (Number(form.gst_percent) || 0)) / 100;
  const previewTotal = previewAmount + previewGst;

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    setError('');
    try {
      const payload: Record<string, unknown> = {
        job_date: form.job_date,
        customer_id: Number(form.customer_id),
        description: form.description,
        product_type: form.product_type,
        size: form.size,
        material: form.material,
        hsn_sac: form.hsn_sac,
        quantity: Number(form.quantity),
        rate: Number(form.rate),
        gst_percent: Number(form.gst_percent),
        delivery_date: form.delivery_date,
        status: form.status,
        notes: form.notes,
      };
      if (editJob?.invoice_no && userRole === 'Admin') {
        payload.invoice_no = form.invoice_no;
      }

      if (editJob) {
        await apiFetch(`/api/jobs/${editJob.id}`, { method: 'PUT', body: JSON.stringify(payload) });
        onSaved({ mode: 'edit', jobNo: editJob.job_no });
      } else {
        const res = await apiFetch<{ job_no: string }>('/api/jobs', {
          method: 'POST',
          body: JSON.stringify(payload),
        });
        onSaved({ mode: 'create', jobNo: res.job_no });
      }
      onClose();
    } catch (err: any) {
      setError(err.message);
    } finally {
      setSaving(false);
    }
  };

  return (
    <Modal open={open} onClose={onClose} title={editJob ? `Edit Job Order (${editJob.job_no})` : 'New Job Order'}>
      {error && (
        <div className="mb-3 p-2.5 bg-red-50 border border-red-200 text-xs text-red-700 rounded-lg">
          {error}
        </div>
      )}
      <form onSubmit={handleSave} className="space-y-3 text-sm">
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1">Customer *</label>
            <select
              required
              value={form.customer_id}
              onChange={(e) => setForm({ ...form, customer_id: e.target.value })}
              className="w-full px-3 py-1.5 border border-slate-300 rounded-lg bg-white"
            >
              <option value="">Select customer...</option>
              {customers.map((c) => (
                <option key={c.id} value={c.id}>{c.name}</option>
              ))}
            </select>
          </div>
          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1">Job Date *</label>
            <input
              type="date"
              required
              value={form.job_date}
              onChange={(e) => setForm({ ...form, job_date: e.target.value })}
              className="w-full px-3 py-1.5 border border-slate-300 rounded-lg"
            />
          </div>
          <div className="sm:col-span-2">
            <label className="block text-xs font-medium text-slate-700 mb-1">Job Description *</label>
            <input
              required
              value={form.description}
              onChange={(e) => setForm({ ...form, description: e.target.value })}
              placeholder="e.g., Gold Foil Sweet Box Sleeves"
              className="w-full px-3 py-1.5 border border-slate-300 rounded-lg"
            />
          </div>
          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1">Product Type</label>
            <select
              value={form.product_type}
              onChange={(e) => setForm({ ...form, product_type: e.target.value })}
              className="w-full px-3 py-1.5 border border-slate-300 rounded-lg bg-white"
            >
              {PRODUCT_TYPES.map((t) => (
                <option key={t} value={t}>{t}</option>
              ))}
            </select>
          </div>
          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1">Size</label>
            <input
              value={form.size}
              onChange={(e) => setForm({ ...form, size: e.target.value })}
              placeholder="e.g., 90x54 mm"
              className="w-full px-3 py-1.5 border border-slate-300 rounded-lg"
            />
          </div>
          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1">Paper / Material</label>
            <input
              value={form.material}
              onChange={(e) => setForm({ ...form, material: e.target.value })}
              placeholder="e.g., 350 GSM Cyber XL Board"
              className="w-full px-3 py-1.5 border border-slate-300 rounded-lg"
            />
          </div>
          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1">HSN / SAC Code</label>
            <input
              maxLength={16}
              value={form.hsn_sac}
              onChange={(e) => setForm({ ...form, hsn_sac: e.target.value })}
              placeholder="Enter HSN / SAC"
              className="w-full px-3 py-1.5 border border-slate-300 rounded-lg font-mono"
            />
            <div className="text-[10px] text-slate-500 mt-0.5">
              Confirm HSN/SAC code and GST rate with your CA.
            </div>
          </div>
          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1">Quantity *</label>
            <input
              type="number"
              step="any"
              min="0.01"
              required
              value={form.quantity}
              onChange={(e) => setForm({ ...form, quantity: e.target.value })}
              className="w-full px-3 py-1.5 border border-slate-300 rounded-lg font-mono"
            />
          </div>
          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1">Rate (₹) *</label>
            <input
              type="number"
              step="any"
              min="0"
              required
              value={form.rate}
              onChange={(e) => setForm({ ...form, rate: e.target.value })}
              className="w-full px-3 py-1.5 border border-slate-300 rounded-lg font-mono"
            />
          </div>
          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1">GST %</label>
            <select
              value={form.gst_percent}
              onChange={(e) => setForm({ ...form, gst_percent: e.target.value })}
              className="w-full px-3 py-1.5 border border-slate-300 rounded-lg bg-white"
            >
              <option value="0">0%</option>
              <option value="5">5%</option>
              <option value="12">12%</option>
              <option value="18">18%</option>
              <option value="28">28%</option>
            </select>
          </div>
          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1">Delivery Date *</label>
            <input
              type="date"
              required
              value={form.delivery_date}
              onChange={(e) => setForm({ ...form, delivery_date: e.target.value })}
              className="w-full px-3 py-1.5 border border-slate-300 rounded-lg"
            />
          </div>
          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1">Status</label>
            <select
              value={form.status}
              onChange={(e) => setForm({ ...form, status: e.target.value })}
              className="w-full px-3 py-1.5 border border-slate-300 rounded-lg bg-white"
            >
              {JOB_STATUSES.map((s) => (
                <option key={s} value={s}>{s}</option>
              ))}
            </select>
          </div>
          {editJob?.invoice_no && (
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">
                Invoice No. {userRole === 'Admin' ? '(Admin Editable)' : '(Locked)'}
              </label>
              <input
                maxLength={16}
                disabled={userRole !== 'Admin'}
                value={form.invoice_no}
                onChange={(e) => setForm({ ...form, invoice_no: e.target.value })}
                className="w-full px-3 py-1.5 border border-slate-300 rounded-lg font-mono disabled:bg-slate-100 disabled:text-slate-600"
              />
            </div>
          )}
          <div className={editJob?.invoice_no ? 'sm:col-span-2' : ''}>
            <label className="block text-xs font-medium text-slate-700 mb-1">Notes</label>
            <input
              value={form.notes}
              onChange={(e) => setForm({ ...form, notes: e.target.value })}
              className="w-full px-3 py-1.5 border border-slate-300 rounded-lg"
            />
          </div>
        </div>

        <div className="p-3 bg-slate-50 border border-slate-200 rounded-lg flex flex-wrap justify-between gap-2 text-xs">
          <span>Amount: <strong className="font-mono">{formatINR(previewAmount)}</strong></span>
          <span>GST ({form.gst_percent}%): <strong className="font-mono">{formatINR(previewGst)}</strong></span>
          <span>Total: <strong className="font-mono text-indigo-800">{formatINR(previewTotal)}</strong></span>
        </div>

        <div className="flex justify-end gap-2 pt-2 border-t border-slate-200">
          <button type="button" onClick={onClose} className="px-3 py-1.5 text-xs font-medium border border-slate-300 rounded-lg">
            Cancel
          </button>
          <button type="submit" disabled={saving} className="px-4 py-1.5 text-xs font-medium text-white bg-indigo-700 rounded-lg hover:bg-indigo-800">
            {saving ? 'Saving...' : 'Save Job Order'}
          </button>
        </div>
      </form>
    </Modal>
  );
}
