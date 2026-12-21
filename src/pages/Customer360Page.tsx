import { useEffect, useState } from 'react';
import {
  ArrowLeft,
  Briefcase,
  CheckCircle2,
  History,
  Mail,
  MapPin,
  Pencil,
  Phone,
  Plus,
  User,
} from 'lucide-react';
import { CustomerFormModal } from '../components/CustomerFormModal.tsx';
import { JobFormModal } from '../components/JobFormModal.tsx';
import { Modal } from '../components/Modal.tsx';
import { DetailSkeleton } from '../components/Skeleton.tsx';
import { StatusBadge } from '../components/StatusBadge.tsx';
import { useToast } from '../components/ToastProvider.tsx';
import type {
  AuditLogEntry,
  Customer,
  CustomerReceipt,
  FollowUp,
  JobOrder,
} from '../types.ts';
import { apiFetch } from '../utils/api.ts';
import { formatDDMMYYYY, formatINR, formatTimestampIST, todayISO } from '../utils/format.ts';

export function Customer360Page({
  customerId,
  refreshTick = 0,
  onBack,
  onOpenJobDetail,
  onDataChanged,
}: {
  customerId: number;
  refreshTick?: number;
  onBack: () => void;
  onOpenJobDetail: (jobId: number) => void;
  onDataChanged: () => void;
}) {
  const [customer, setCustomer] = useState<Customer | null>(null);
  const [jobs, setJobs] = useState<JobOrder[]>([]);
  const [receipts, setReceipts] = useState<CustomerReceipt[]>([]);
  const [followUps, setFollowUps] = useState<FollowUp[]>([]);
  const [history, setHistory] = useState<AuditLogEntry[]>([]);
  const [loading, setLoading] = useState(true);
  const [notFound, setNotFound] = useState(false);

  const [editOpen, setEditOpen] = useState(false);
  const [newJobOpen, setNewJobOpen] = useState(false);
  const [followUpOpen, setFollowUpOpen] = useState(false);
  const [fuError, setFuError] = useState('');
  const [fuSaving, setFuSaving] = useState(false);
  const { showSuccess, showError } = useToast();
  const [fuForm, setFuForm] = useState({
    title: '',
    job_id: '',
    due_date: todayISO(),
    notes: '',
  });

  const loadAll = async () => {
    setLoading(true);
    setNotFound(false);
    try {
      const [allCustomers, allJobs, allReceipts, allFollowUps, histRows] = await Promise.all([
        apiFetch<Customer[]>('/api/customers'),
        apiFetch<JobOrder[]>('/api/jobs'),
        apiFetch<CustomerReceipt[]>('/api/receipts'),
        apiFetch<FollowUp[]>('/api/follow-ups'),
        apiFetch<AuditLogEntry[]>(`/api/history/customers/${customerId}`),
      ]);

      const found = allCustomers.find((c) => c.id === customerId) || null;
      if (!found) {
        setCustomer(null);
        setNotFound(true);
        return;
      }

      setCustomer(found);
      setJobs(allJobs.filter((j) => j.customer_id === customerId));
      setReceipts(allReceipts.filter((r) => r.customer_id === customerId));
      setFollowUps(allFollowUps.filter((f) => f.customer_id === customerId));
      setHistory(histRows);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void loadAll();
  }, [customerId, refreshTick]);

  const handleCreateFollowUp = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!customer) return;
    setFuSaving(true);
    setFuError('');
    try {
      await apiFetch('/api/follow-ups', {
        method: 'POST',
        body: JSON.stringify({
          customer_id: customer.id,
          job_id: fuForm.job_id ? Number(fuForm.job_id) : null,
          title: fuForm.title,
          due_date: fuForm.due_date,
          status: 'Pending',
          notes: fuForm.notes,
        }),
      });
      setFollowUpOpen(false);
      setFuForm({ title: '', job_id: '', due_date: todayISO(), notes: '' });
      showSuccess('Follow-up saved');
      onDataChanged();
      await loadAll();
    } catch (err: any) {
      const msg = err?.message || 'Error';
      setFuError(msg);
      showError(`Failed to save: ${msg}`);
    } finally {
      setFuSaving(false);
    }
  };

  const toggleFollowUp = async (id: number) => {
    try {
      const res = await apiFetch<{ status: string }>(`/api/follow-ups/${id}/toggle`, { method: 'PATCH' });
      showSuccess(`Follow-up marked ${res.status}`);
      onDataChanged();
      await loadAll();
    } catch (err: any) {
      showError(`Failed to update follow-up: ${err?.message || 'Error'}`);
    }
  };

  if (loading && !customer) {
    return <DetailSkeleton />;
  }

  if (notFound || !customer) {
    return (
      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-8 text-center space-y-3 max-w-lg mx-auto">
        <div className="text-sm font-semibold text-slate-900 dark:text-slate-100">
          Customer not found or has been moved to Trash.
        </div>
        <button
          type="button"
          onClick={onBack}
          className="inline-flex items-center gap-1.5 px-3.5 py-1.5 text-xs font-medium text-white bg-indigo-700 rounded-lg hover:bg-indigo-800"
        >
          <ArrowLeft className="w-3.5 h-3.5" /> Back to Customers
        </button>
      </div>
    );
  }

  return (
    <div className="space-y-5">
      {/* Back + Action Bar */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <button
          type="button"
          onClick={onBack}
          className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-slate-700 dark:text-slate-200 bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 rounded-lg hover:bg-slate-50 dark:hover:bg-slate-800"
        >
          <ArrowLeft className="w-3.5 h-3.5" /> Back to Customers
        </button>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => setEditOpen(true)}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-slate-700 dark:text-slate-200 bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 rounded-lg hover:bg-slate-50 dark:hover:bg-slate-800"
          >
            <Pencil className="w-3.5 h-3.5" /> Edit Customer
          </button>
          <button
            type="button"
            onClick={() => {
              setFuError('');
              setFuForm({ title: '', job_id: '', due_date: todayISO(), notes: '' });
              setFollowUpOpen(true);
            }}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-indigo-700 dark:text-indigo-300 bg-indigo-50 dark:bg-indigo-950/60 border border-indigo-200 dark:border-indigo-800 rounded-lg hover:bg-indigo-100 dark:hover:bg-indigo-900"
          >
            <Plus className="w-3.5 h-3.5" /> Follow-up
          </button>
          <button
            type="button"
            onClick={() => setNewJobOpen(true)}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-white bg-indigo-700 rounded-lg hover:bg-indigo-800"
          >
            <Plus className="w-3.5 h-3.5" /> New Job
          </button>
        </div>
      </div>

      {/* Top Customer Header Card */}
      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-4 sm:p-5 space-y-3">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <div className="flex flex-wrap items-center gap-2">
              <h2 className="text-lg font-bold text-slate-900 dark:text-slate-100">{customer.name}</h2>
              <span
                className={`px-2 py-0.5 rounded-full text-[11px] font-medium ${
                  customer.status === 'Active'
                    ? 'bg-emerald-100 text-emerald-800 dark:bg-emerald-950/70 dark:text-emerald-200'
                    : customer.status === 'Lead'
                    ? 'bg-blue-100 text-blue-800 dark:bg-blue-950/70 dark:text-blue-200'
                    : 'bg-slate-200 text-slate-700 dark:bg-slate-700 dark:text-slate-200'
                }`}
              >
                {customer.status}
              </span>
            </div>
            <div className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
              Credit Terms: <strong className="text-slate-700 dark:text-slate-200">{customer.credit_terms_days} days</strong> · GSTIN:{' '}
              <span className="font-mono text-slate-800 dark:text-slate-200">{customer.gstin || 'Unregistered'}</span>
            </div>
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 pt-2 border-t border-slate-100 dark:border-slate-800 text-xs">
          <div className="flex items-start gap-2 text-slate-700 dark:text-slate-300">
            <User className="w-4 h-4 text-slate-400 shrink-0 mt-0.5" />
            <div>
              <div className="text-[11px] text-slate-400">Contact Person</div>
              <div className="font-medium">{customer.contact_person || '-'}</div>
            </div>
          </div>
          <div className="flex items-start gap-2 text-slate-700 dark:text-slate-300">
            <Phone className="w-4 h-4 text-slate-400 shrink-0 mt-0.5" />
            <div>
              <div className="text-[11px] text-slate-400">Phone</div>
              <div className="font-mono font-medium">{customer.phone || '-'}</div>
            </div>
          </div>
          <div className="flex items-start gap-2 text-slate-700 dark:text-slate-300">
            <Mail className="w-4 h-4 text-slate-400 shrink-0 mt-0.5" />
            <div className="min-w-0">
              <div className="text-[11px] text-slate-400">Email</div>
              <div className="font-medium break-all">{customer.email || '-'}</div>
            </div>
          </div>
          <div className="flex items-start gap-2 text-slate-700 dark:text-slate-300">
            <MapPin className="w-4 h-4 text-slate-400 shrink-0 mt-0.5" />
            <div>
              <div className="text-[11px] text-slate-400">Address</div>
              <div className="font-medium">{customer.address || '-'}</div>
            </div>
          </div>
        </div>

        {customer.notes && (
          <div className="text-xs text-slate-600 dark:text-slate-300 bg-slate-50 dark:bg-slate-800/70 border border-slate-200 dark:border-slate-700 rounded-lg px-3 py-2">
            <strong className="text-slate-700 dark:text-slate-200">Notes:</strong> {customer.notes}
          </div>
        )}
      </div>

      {/* Summary Cards */}
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-4">
          <div className="text-xs font-medium text-slate-500 dark:text-slate-400">Total Billed</div>
          <div className="text-xl font-bold font-mono text-slate-900 dark:text-slate-100 mt-1">
            {formatINR(customer.total_billed)}
          </div>
          <div className="text-xs text-slate-500 dark:text-slate-400 mt-1">{jobs.length} job order(s)</div>
        </div>
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-4">
          <div className="text-xs font-medium text-slate-500 dark:text-slate-400">Total Received</div>
          <div className="text-xl font-bold font-mono text-emerald-700 dark:text-emerald-400 mt-1">
            {formatINR(customer.total_received)}
          </div>
          <div className="text-xs text-slate-500 dark:text-slate-400 mt-1">{receipts.length} receipt(s)</div>
        </div>
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-4">
          <div className="text-xs font-medium text-slate-500 dark:text-slate-400">Balance Due</div>
          <div className="text-xl font-bold font-mono text-amber-700 dark:text-amber-400 mt-1">
            {formatINR(customer.balance_due)}
          </div>
          <div className="text-xs text-slate-500 dark:text-slate-400 mt-1">
            {(customer.balance_due || 0) > 0 ? 'Pending collection' : 'Account settled'}
          </div>
        </div>
      </div>

      {/* Jobs Section */}
      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden">
        <div className="px-4 py-3 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between">
          <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100 flex items-center gap-2">
            <Briefcase className="w-4 h-4 text-indigo-700 dark:text-indigo-400" /> Job Orders ({jobs.length})
          </h3>
          <button
            type="button"
            onClick={() => setNewJobOpen(true)}
            className="text-xs font-medium text-indigo-700 dark:text-indigo-400 hover:underline"
          >
            + New Job
          </button>
        </div>
        {jobs.length === 0 ? (
          <div className="p-8 text-center space-y-2">
            <div className="text-sm font-medium text-slate-700 dark:text-slate-200">No jobs for this customer yet.</div>
            <p className="text-xs text-slate-500 dark:text-slate-400">Create the first job order to start tracking billing and production.</p>
            <button
              type="button"
              onClick={() => setNewJobOpen(true)}
              className="mt-1 inline-flex items-center gap-1 px-3 py-1.5 text-xs font-medium text-white bg-indigo-700 rounded-lg hover:bg-indigo-800"
            >
              <Plus className="w-3.5 h-3.5" /> New Job for {customer.name}
            </button>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="bg-slate-50 dark:bg-slate-800/80 border-b border-slate-200 dark:border-slate-800 text-slate-600 dark:text-slate-300 uppercase">
                <tr>
                  <th className="px-4 py-2.5">Job No</th>
                  <th className="px-4 py-2.5">Date</th>
                  <th className="px-4 py-2.5">Product / Description</th>
                  <th className="px-4 py-2.5 text-right">Amount</th>
                  <th className="px-4 py-2.5">Status</th>
                  <th className="px-4 py-2.5 text-right">Balance</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                {jobs.map((j) => (
                  <tr key={j.id} className="hover:bg-slate-50 dark:hover:bg-slate-800/60">
                    <td className="px-4 py-2.5">
                      <button
                        type="button"
                        onClick={() => onOpenJobDetail(j.id)}
                        className="font-mono font-semibold text-indigo-800 dark:text-indigo-300 hover:underline text-left"
                      >
                        {j.job_no}
                      </button>
                    </td>
                    <td className="px-4 py-2.5 font-mono text-slate-600 dark:text-slate-300">{formatDDMMYYYY(j.job_date)}</td>
                    <td className="px-4 py-2.5">
                      <div className="font-medium text-slate-900 dark:text-slate-100">{j.description}</div>
                      <div className="text-slate-500 dark:text-slate-400">{j.product_type} · Qty {j.quantity.toLocaleString('en-IN')}</div>
                    </td>
                    <td className="px-4 py-2.5 text-right font-mono font-semibold">{formatINR(j.total)}</td>
                    <td className="px-4 py-2.5">
                      <StatusBadge status={j.status} />
                    </td>
                    <td className="px-4 py-2.5 text-right font-mono font-semibold text-amber-700 dark:text-amber-400">
                      {formatINR(j.balance_due)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* Receipts & Follow-ups */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden">
          <div className="px-4 py-3 border-b border-slate-200 dark:border-slate-800">
            <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">Receipts ({receipts.length})</h3>
          </div>
          {receipts.length === 0 ? (
            <div className="p-6 text-center text-xs text-slate-500 dark:text-slate-400">No receipts recorded for this customer.</div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead className="bg-slate-50 dark:bg-slate-800/80 border-b border-slate-200 dark:border-slate-800 text-slate-600 dark:text-slate-300 uppercase">
                  <tr>
                    <th className="px-3 py-2">Receipt</th>
                    <th className="px-3 py-2">Date</th>
                    <th className="px-3 py-2">Job / Mode</th>
                    <th className="px-3 py-2 text-right">Amount</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                  {receipts.map((r) => (
                    <tr key={r.id}>
                      <td className="px-3 py-2 font-mono font-semibold text-indigo-800 dark:text-indigo-300">{r.receipt_no}</td>
                      <td className="px-3 py-2 font-mono text-slate-600 dark:text-slate-300">{formatDDMMYYYY(r.receipt_date)}</td>
                      <td className="px-3 py-2">
                        <div className="font-mono text-slate-800 dark:text-slate-200">{r.job_no}</div>
                        <div className="text-slate-500 dark:text-slate-400">{r.mode}{r.reference_no ? ` · ${r.reference_no}` : ''}</div>
                      </td>
                      <td className="px-3 py-2 text-right font-mono font-semibold text-emerald-700 dark:text-emerald-400">
                        {formatINR(r.amount)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>

        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden">
          <div className="px-4 py-3 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between">
            <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">Follow-ups ({followUps.length})</h3>
            <button
              type="button"
              onClick={() => {
                setFuError('');
                setFuForm({ title: '', job_id: '', due_date: todayISO(), notes: '' });
                setFollowUpOpen(true);
              }}
              className="text-xs font-medium text-indigo-700 dark:text-indigo-400 hover:underline"
            >
              + Follow-up
            </button>
          </div>
          {followUps.length === 0 ? (
            <div className="p-6 text-center text-xs text-slate-500 dark:text-slate-400">No follow-ups scheduled for this customer.</div>
          ) : (
            <div className="divide-y divide-slate-100 dark:divide-slate-800">
              {followUps.map((f) => (
                <div key={f.id} className="px-4 py-2.5 flex items-start justify-between gap-2 text-xs">
                  <div>
                    <div className={`font-medium ${f.status === 'Done' ? 'line-through text-slate-400' : 'text-slate-900 dark:text-slate-100'}`}>
                      {f.title}
                    </div>
                    <div className="text-slate-500 dark:text-slate-400 mt-0.5">
                      Due <span className="font-mono">{formatDDMMYYYY(f.due_date)}</span>
                      {f.job_no ? ` · ${f.job_no}` : ''}
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => void toggleFollowUp(f.id)}
                    className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] font-medium shrink-0 ${
                      f.status === 'Done'
                        ? 'bg-emerald-100 text-emerald-800 dark:bg-emerald-950/70 dark:text-emerald-200'
                        : 'bg-amber-100 text-amber-800 dark:bg-amber-950/70 dark:text-amber-200'
                    }`}
                  >
                    <CheckCircle2 className="w-3 h-3" /> {f.status}
                  </button>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>

      {/* Change History Timeline */}
      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-4 space-y-3">
        <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100 flex items-center gap-2">
          <History className="w-4 h-4 text-indigo-700 dark:text-indigo-400" /> Change History Timeline ({history.length})
        </h3>
        {history.length === 0 ? (
          <div className="text-xs text-slate-500 dark:text-slate-400 py-4 text-center">No changes recorded yet.</div>
        ) : (
          <div className="space-y-2.5">
            {history.map((h) => (
              <div key={h.id} className="border border-slate-200 dark:border-slate-700 rounded-lg p-3 bg-slate-50/70 dark:bg-slate-800/60">
                <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                  <div className="flex items-center gap-2">
                    <span
                      className={`px-2 py-0.5 rounded-full font-medium uppercase text-[10px] ${
                        h.action === 'create'
                          ? 'bg-emerald-100 text-emerald-800 dark:bg-emerald-950 dark:text-emerald-200'
                          : h.action === 'update'
                          ? 'bg-amber-100 text-amber-800 dark:bg-amber-950 dark:text-amber-200'
                          : h.action === 'restore'
                          ? 'bg-blue-100 text-blue-800 dark:bg-blue-950 dark:text-blue-200'
                          : 'bg-red-100 text-red-800 dark:bg-red-950 dark:text-red-200'
                      }`}
                    >
                      {h.action}
                    </span>
                    <span className="font-semibold text-slate-800 dark:text-slate-100">{h.username}</span>
                    {h.field_name && h.field_name !== 'record' && (
                      <span className="font-mono bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 px-1.5 py-0.5 rounded text-slate-700 dark:text-slate-200">
                        {h.field_name}
                      </span>
                    )}
                  </div>
                  <span className="text-slate-500 dark:text-slate-400 font-mono">{formatTimestampIST(h.timestamp)}</span>
                </div>
                <div className="text-xs text-slate-700 dark:text-slate-300 mt-1">{h.summary}</div>
                {(h.old_value !== null || h.new_value !== null) && h.field_name !== 'record' && (
                  <div className="mt-2 grid grid-cols-1 sm:grid-cols-2 gap-2 text-xs">
                    <div className="bg-red-50 dark:bg-red-950/50 border border-red-200 dark:border-red-900 rounded px-2.5 py-1.5">
                      <div className="text-[10px] font-semibold text-red-700 dark:text-red-300 uppercase">Old Value</div>
                      <div className="font-mono text-red-900 dark:text-red-100 break-all">{h.old_value ?? '(empty)'}</div>
                    </div>
                    <div className="bg-emerald-50 dark:bg-emerald-950/50 border border-emerald-200 dark:border-emerald-900 rounded px-2.5 py-1.5">
                      <div className="text-[10px] font-semibold text-emerald-700 dark:text-emerald-300 uppercase">New Value</div>
                      <div className="font-mono text-emerald-900 dark:text-emerald-100 break-all">{h.new_value ?? '(empty)'}</div>
                    </div>
                  </div>
                )}
              </div>
            ))}
          </div>
        )}
      </div>

      {/* Edit Customer Modal */}
      <CustomerFormModal
        open={editOpen}
        onClose={() => setEditOpen(false)}
        editCustomer={customer}
        onSaved={() => {
          showSuccess('Customer updated');
          onDataChanged();
          void loadAll();
        }}
      />

      {/* + New Job Modal (pre-selected customer) */}
      <JobFormModal
        open={newJobOpen}
        onClose={() => setNewJobOpen(false)}
        defaultCustomerId={customer.id}
        customers={[customer]}
        onSaved={({ jobNo }) => {
          showSuccess(jobNo ? `Job ${jobNo} created` : 'Job saved');
          onDataChanged();
          void loadAll();
        }}
      />

      {/* + Follow-up Modal (pre-selected customer) */}
      <Modal
        open={followUpOpen}
        onClose={() => setFollowUpOpen(false)}
        title={`New Follow-up — ${customer.name}`}
      >
        {fuError && (
          <div className="mb-3 p-2.5 bg-red-50 dark:bg-red-950/60 border border-red-200 dark:border-red-800 text-xs text-red-700 dark:text-red-200 rounded-lg">
            {fuError}
          </div>
        )}
        <form onSubmit={handleCreateFollowUp} className="space-y-3 text-sm">
          <div>
            <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
              Task / Follow-up Title *
            </label>
            <input
              required
              value={fuForm.title}
              onChange={(e) => setFuForm({ ...fuForm, title: e.target.value })}
              placeholder="e.g., Follow up on sample approval"
              className="w-full px-3 py-1.5 bg-white dark:bg-slate-800 border border-slate-300 dark:border-slate-700 rounded-lg"
            />
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                Linked Job (optional)
              </label>
              <select
                value={fuForm.job_id}
                onChange={(e) => setFuForm({ ...fuForm, job_id: e.target.value })}
                className="w-full px-3 py-1.5 border border-slate-300 dark:border-slate-700 rounded-lg bg-white dark:bg-slate-800"
              >
                <option value="">General (no specific job)</option>
                {jobs.map((j) => (
                  <option key={j.id} value={j.id}>
                    {j.job_no} — {j.description}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">Due Date *</label>
              <input
                type="date"
                required
                value={fuForm.due_date}
                onChange={(e) => setFuForm({ ...fuForm, due_date: e.target.value })}
                className="w-full px-3 py-1.5 bg-white dark:bg-slate-800 border border-slate-300 dark:border-slate-700 rounded-lg"
              />
            </div>
          </div>
          <div>
            <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">Notes</label>
            <textarea
              rows={2}
              value={fuForm.notes}
              onChange={(e) => setFuForm({ ...fuForm, notes: e.target.value })}
              className="w-full px-3 py-1.5 bg-white dark:bg-slate-800 border border-slate-300 dark:border-slate-700 rounded-lg"
            />
          </div>
          <div className="flex justify-end gap-2 pt-2 border-t border-slate-200 dark:border-slate-700">
            <button
              type="button"
              onClick={() => setFollowUpOpen(false)}
              className="px-3 py-1.5 text-xs font-medium border border-slate-300 dark:border-slate-600 rounded-lg"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={fuSaving}
              className="px-4 py-1.5 text-xs font-medium text-white bg-indigo-700 rounded-lg hover:bg-indigo-800"
            >
              {fuSaving ? 'Saving...' : 'Save Follow-up'}
            </button>
          </div>
        </form>
      </Modal>
    </div>
  );
}
