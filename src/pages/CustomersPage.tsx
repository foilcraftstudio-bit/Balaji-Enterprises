import { useEffect, useState } from 'react';
import { History, Pencil, Plus, Search, Trash2 } from 'lucide-react';
import { CustomerFormModal } from '../components/CustomerFormModal.tsx';
import { ExportButtons } from '../components/ExportButtons.tsx';
import type { Customer, UserRole } from '../types.ts';
import { apiFetch } from '../utils/api.ts';
import { formatINR } from '../utils/format.ts';

export function CustomersPage({
  role,
  onOpenHistory,
  onOpenCustomer360,
  refreshTick = 0,
}: {
  role: UserRole;
  onOpenHistory: (table: string, id: number, label: string) => void;
  onOpenCustomer360: (customerId: number) => void;
  refreshTick?: number;
}) {
  const [rows, setRows] = useState<Customer[]>([]);
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState('all');
  const [modalOpen, setModalOpen] = useState(false);
  const [editCustomer, setEditCustomer] = useState<Customer | null>(null);

  const load = () => apiFetch<Customer[]>('/api/customers').then(setRows);

  useEffect(() => {
    void load();
  }, [refreshTick]);

  const openCreate = () => {
    setEditCustomer(null);
    setModalOpen(true);
  };

  const openEdit = (c: Customer) => {
    setEditCustomer(c);
    setModalOpen(true);
  };

  const handleDelete = async (c: Customer) => {
    if (!confirm(`Soft-delete customer "${c.name}"? Admin can restore it later from Trash.`)) return;
    await apiFetch(`/api/customers/${c.id}`, { method: 'DELETE' });
    await load();
  };

  const filtered = rows.filter((c) => {
    const q = search.toLowerCase();
    const matchesQ =
      !q ||
      c.name.toLowerCase().includes(q) ||
      c.contact_person.toLowerCase().includes(q) ||
      c.phone.toLowerCase().includes(q) ||
      c.gstin.toLowerCase().includes(q);
    const matchesStatus = statusFilter === 'all' || c.status === statusFilter;
    return matchesQ && matchesStatus;
  });

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-2 flex-1">
          <div className="relative flex-1 min-w-[200px] max-w-xs">
            <Search className="w-4 h-4 text-slate-400 absolute left-3 top-2.5" />
            <input
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search customer, phone, GSTIN..."
              className="w-full pl-9 pr-3 py-1.5 text-sm bg-white border border-slate-300 rounded-lg"
            />
          </div>
          <select
            value={statusFilter}
            onChange={(e) => setStatusFilter(e.target.value)}
            className="px-3 py-1.5 text-sm bg-white border border-slate-300 rounded-lg"
          >
            <option value="all">All Statuses</option>
            <option value="Active">Active</option>
            <option value="Lead">Lead</option>
            <option value="Inactive">Inactive</option>
          </select>
        </div>

        <div className="flex items-center gap-2">
          <ExportButtons module="customers" role={role} />
          <button
            type="button"
            onClick={openCreate}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 text-sm font-medium text-white bg-indigo-700 rounded-lg hover:bg-indigo-800"
          >
            <Plus className="w-4 h-4" /> Add Customer
          </button>
        </div>
      </div>

      <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead className="bg-slate-50 border-b border-slate-200 text-slate-600 uppercase">
              <tr>
                <th className="px-4 py-3">Customer</th>
                <th className="px-4 py-3">Contact</th>
                <th className="px-4 py-3">GSTIN</th>
                <th className="px-4 py-3">Credit</th>
                <th className="px-4 py-3">Status</th>
                <th className="px-4 py-3 text-right">Billed</th>
                <th className="px-4 py-3 text-right">Balance Due</th>
                <th className="px-4 py-3 text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {filtered.map((c) => (
                <tr key={c.id} className="hover:bg-slate-50">
                  <td className="px-4 py-3">
                    <button
                      type="button"
                      onClick={() => onOpenCustomer360(c.id)}
                      className="text-left group"
                    >
                      <div className="font-semibold text-indigo-800 group-hover:underline">
                        {c.name}
                      </div>
                      <div className="text-slate-500">{c.address || '-'}</div>
                    </button>
                  </td>
                  <td className="px-4 py-3">
                    <div>{c.contact_person || '-'}</div>
                    <div className="text-slate-500 font-mono">{c.phone || '-'}</div>
                  </td>
                  <td className="px-4 py-3 font-mono">{c.gstin || 'Unregistered'}</td>
                  <td className="px-4 py-3">{c.credit_terms_days} days</td>
                  <td className="px-4 py-3">
                    <span
                      className={`px-2 py-0.5 rounded-full text-[11px] font-medium ${
                        c.status === 'Active'
                          ? 'bg-emerald-100 text-emerald-800'
                          : c.status === 'Lead'
                          ? 'bg-blue-100 text-blue-800'
                          : 'bg-slate-200 text-slate-700'
                      }`}
                    >
                      {c.status}
                    </span>
                  </td>
                  <td className="px-4 py-3 text-right font-mono">{formatINR(c.total_billed)}</td>
                  <td className="px-4 py-3 text-right font-mono font-semibold text-amber-700">
                    {formatINR(c.balance_due)}
                  </td>
                  <td className="px-4 py-3 text-right">
                    <div className="inline-flex items-center gap-1">
                      <button
                        type="button"
                        onClick={() => onOpenHistory('customers', c.id, c.name)}
                        title="Change History"
                        className="p-1.5 text-slate-600 hover:bg-slate-100 rounded"
                      >
                        <History className="w-3.5 h-3.5" />
                      </button>
                      <button
                        type="button"
                        onClick={() => openEdit(c)}
                        title="Edit"
                        className="p-1.5 text-indigo-700 hover:bg-indigo-50 rounded"
                      >
                        <Pencil className="w-3.5 h-3.5" />
                      </button>
                      {role === 'Admin' && (
                        <button
                          type="button"
                          onClick={() => handleDelete(c)}
                          title="Soft Delete"
                          className="p-1.5 text-red-600 hover:bg-red-50 rounded"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      )}
                    </div>
                  </td>
                </tr>
              ))}
              {filtered.length === 0 && (
                <tr>
                  <td colSpan={8} className="px-4 py-8 text-center text-slate-500">
                    No customers match your search.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </div>

      <CustomerFormModal
        open={modalOpen}
        onClose={() => setModalOpen(false)}
        editCustomer={editCustomer}
        onSaved={() => void load()}
      />
    </div>
  );
}
