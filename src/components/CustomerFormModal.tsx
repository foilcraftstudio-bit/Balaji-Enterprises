import { useEffect, useState } from 'react';
import type { Customer } from '../types.ts';
import { apiFetch } from '../utils/api.ts';
import { Modal } from './Modal.tsx';
import { useToast } from './ToastProvider.tsx';

const emptyForm = {
  name: '',
  contact_person: '',
  phone: '',
  email: '',
  address: '',
  gstin: '',
  credit_terms_days: '30',
  status: 'Active' as 'Lead' | 'Active' | 'Inactive',
  notes: '',
};

export function CustomerFormModal({
  open,
  onClose,
  editCustomer,
  onSaved,
}: {
  open: boolean;
  onClose: () => void;
  editCustomer?: Customer | null;
  onSaved: (mode: 'create' | 'edit') => void;
}) {
  const [form, setForm] = useState(emptyForm);
  const [error, setError] = useState('');
  const [saving, setSaving] = useState(false);
  const { showError } = useToast();

  useEffect(() => {
    if (!open) return;
    setError('');
    if (editCustomer) {
      setForm({
        name: editCustomer.name,
        contact_person: editCustomer.contact_person,
        phone: editCustomer.phone,
        email: editCustomer.email,
        address: editCustomer.address,
        gstin: editCustomer.gstin,
        credit_terms_days: String(editCustomer.credit_terms_days),
        status: editCustomer.status,
        notes: editCustomer.notes,
      });
    } else {
      setForm(emptyForm);
    }
  }, [open, editCustomer]);

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    setError('');
    try {
      const payload = { ...form, credit_terms_days: Number(form.credit_terms_days) };
      if (editCustomer) {
        await apiFetch(`/api/customers/${editCustomer.id}`, {
          method: 'PUT',
          body: JSON.stringify(payload),
        });
        onSaved('edit');
      } else {
        await apiFetch('/api/customers', {
          method: 'POST',
          body: JSON.stringify(payload),
        });
        onSaved('create');
      }
      onClose();
    } catch (err: any) {
      const msg = err?.message || 'Unknown error';
      setError(msg);
      showError(`Failed to save: ${msg}`);
    } finally {
      setSaving(false);
    }
  };

  const inputCls =
    'w-full px-3 py-1.5 border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-900 dark:text-slate-100 rounded-lg';
  const labelCls = 'block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1';

  return (
    <Modal open={open} onClose={onClose} title={editCustomer ? 'Edit Customer' : 'Add Customer'}>
      {error && (
        <div className="mb-3 p-2.5 bg-red-50 dark:bg-red-950/60 border border-red-200 dark:border-red-800 text-xs text-red-700 dark:text-red-200 rounded-lg">
          {error}
        </div>
      )}
      <form onSubmit={handleSave} className="space-y-3 text-sm">
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <div className="sm:col-span-2">
            <label className={labelCls}>
              Customer / Business Name *
            </label>
            <input
              required
              value={form.name}
              onChange={(e) => setForm({ ...form, name: e.target.value })}
              className={inputCls}
            />
          </div>
          <div>
            <label className={labelCls}>Contact Person</label>
            <input
              value={form.contact_person}
              onChange={(e) => setForm({ ...form, contact_person: e.target.value })}
              className={inputCls}
            />
          </div>
          <div>
            <label className={labelCls}>Phone</label>
            <input
              value={form.phone}
              onChange={(e) => setForm({ ...form, phone: e.target.value })}
              className={inputCls}
            />
          </div>
          <div>
            <label className={labelCls}>Email</label>
            <input
              type="email"
              value={form.email}
              onChange={(e) => setForm({ ...form, email: e.target.value })}
              className={inputCls}
            />
          </div>
          <div>
            <label className={labelCls}>
              GSTIN (15 chars, optional)
            </label>
            <input
              value={form.gstin}
              onChange={(e) => setForm({ ...form, gstin: e.target.value.toUpperCase() })}
              placeholder="27AAACB1234F1Z5"
              className={`${inputCls} font-mono`}
            />
          </div>
          <div>
            <label className={labelCls}>
              Credit Terms (Days)
            </label>
            <input
              type="number"
              min="0"
              max="365"
              value={form.credit_terms_days}
              onChange={(e) => setForm({ ...form, credit_terms_days: e.target.value })}
              className={inputCls}
            />
          </div>
          <div>
            <label className={labelCls}>Status</label>
            <select
              value={form.status}
              onChange={(e) => setForm({ ...form, status: e.target.value as any })}
              className={inputCls}
            >
              <option value="Lead">Lead</option>
              <option value="Active">Active</option>
              <option value="Inactive">Inactive</option>
            </select>
          </div>
          <div className="sm:col-span-2">
            <label className={labelCls}>Address</label>
            <input
              value={form.address}
              onChange={(e) => setForm({ ...form, address: e.target.value })}
              className={inputCls}
            />
          </div>
          <div className="sm:col-span-2">
            <label className={labelCls}>Notes</label>
            <textarea
              rows={2}
              value={form.notes}
              onChange={(e) => setForm({ ...form, notes: e.target.value })}
              className={inputCls}
            />
          </div>
        </div>
        <div className="flex justify-end gap-2 pt-2 border-t border-slate-200 dark:border-slate-700">
          <button
            type="button"
            onClick={onClose}
            className="px-3 py-1.5 text-xs font-medium border border-slate-300 dark:border-slate-600 rounded-lg hover:bg-slate-50 dark:hover:bg-slate-800"
          >
            Cancel
          </button>
          <button
            type="submit"
            disabled={saving}
            className="px-4 py-1.5 text-xs font-medium text-white bg-indigo-700 rounded-lg hover:bg-indigo-800"
          >
            {saving ? 'Saving...' : 'Save Customer'}
          </button>
        </div>
      </form>
    </Modal>
  );
}
