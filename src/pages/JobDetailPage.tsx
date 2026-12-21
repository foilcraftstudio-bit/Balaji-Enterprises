import { useEffect, useState } from 'react';
import {
  AlertTriangle,
  ArrowLeft,
  FileText,
  History,
  Lock,
  Pencil,
  Printer,
  Trash2,
  User,
} from 'lucide-react';
import { ConfirmDialog, useConfirmDialog } from '../components/ConfirmDialog.tsx';
import { JobFormModal } from '../components/JobFormModal.tsx';
import { derivePlaceOfSupply, PrintableJobDocuments } from '../components/PrintableJobDocuments.tsx';
import { DetailSkeleton } from '../components/Skeleton.tsx';
import { StatusBadge } from '../components/StatusBadge.tsx';
import { useToast } from '../components/ToastProvider.tsx';
import type {
  AuditLogEntry,
  BusinessSettings,
  Customer,
  CustomerReceipt,
  JobOrder,
  UserRole,
} from '../types.ts';
import { apiFetch } from '../utils/api.ts';
import {
  formatDDMMYYYY,
  formatINR,
  formatTimestampIST,
  getStateName,
  INDIAN_STATES,
  isValidIndianStateCode,
} from '../utils/format.ts';

const JOB_STATUSES = ['Quote', 'In Production', 'Ready', 'Delivered', 'Paid'] as const;

export function JobDetailPage({
  jobId,
  role,
  refreshTick = 0,
  onBack,
  onOpenCustomer360,
  onDataChanged,
  onDeleted,
}: {
  jobId: number;
  role: UserRole;
  refreshTick?: number;
  onBack: () => void;
  onOpenCustomer360: (customerId: number) => void;
  onDataChanged: () => void;
  onDeleted: () => void;
}) {
  const [job, setJob] = useState<JobOrder | null>(null);
  const [customer, setCustomer] = useState<Customer | null>(null);
  const [allCustomers, setAllCustomers] = useState<Customer[]>([]);
  const [receipts, setReceipts] = useState<CustomerReceipt[]>([]);
  const [history, setHistory] = useState<AuditLogEntry[]>([]);
  const [settings, setSettings] = useState<BusinessSettings | null>(null);
  const [loading, setLoading] = useState(true);
  const [notFound, setNotFound] = useState(false);

  const [editOpen, setEditOpen] = useState(false);
  const [printMode, setPrintMode] = useState<'ticket' | 'invoice'>('invoice');
  const [busyAction, setBusyAction] = useState(false);
  const [statusError, setStatusError] = useState('');
  const { showSuccess, showError } = useToast();
  const { confirmProps, requestConfirm } = useConfirmDialog();

  const loadAll = async () => {
    setLoading(true);
    setNotFound(false);
    setStatusError('');
    try {
      const [allJobs, customersList, allReceipts, histRows, settingsRow] = await Promise.all([
        apiFetch<JobOrder[]>('/api/jobs'),
        apiFetch<Customer[]>('/api/customers'),
        apiFetch<CustomerReceipt[]>('/api/receipts'),
        apiFetch<AuditLogEntry[]>(`/api/history/job_orders/${jobId}`),
        apiFetch<BusinessSettings>('/api/settings'),
      ]);

      const foundJob = allJobs.find((j) => j.id === jobId) || null;
      if (!foundJob) {
        setJob(null);
        setNotFound(true);
        return;
      }

      setJob(foundJob);
      setAllCustomers(customersList);
      setCustomer(customersList.find((c) => c.id === foundJob.customer_id) || null);
      setReceipts(allReceipts.filter((r) => r.job_id === jobId));
      setHistory(histRows);
      setSettings(settingsRow);
    } catch {
      setNotFound(true);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void loadAll();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [jobId, refreshTick]);

  const triggerPrint = (mode: 'ticket' | 'invoice') => {
    setPrintMode(mode);
    requestAnimationFrame(() => {
      setTimeout(() => {
        window.print();
      }, 60);
    });
  };

  const handleStatusChange = async (newStatus: string) => {
    if (!job || newStatus === job.status) return;
    setBusyAction(true);
    setStatusError('');
    try {
      await apiFetch(`/api/jobs/${job.id}`, {
        method: 'PUT',
        body: JSON.stringify({ status: newStatus }),
      });
      setJob((prev) => (prev ? { ...prev, status: newStatus as JobOrder['status'] } : prev));
      onDataChanged();
      const histRows = await apiFetch<AuditLogEntry[]>(`/api/history/job_orders/${jobId}`);
      setHistory(histRows);
      showSuccess(`${job.job_no} moved to ${newStatus}`);
    } catch (err: any) {
      const msg = err?.message || 'Failed to update job status';
      setStatusError(msg);
      showError(`Failed to save: ${msg}`);
    } finally {
      setBusyAction(false);
    }
  };

  const handlePlaceOfSupplyChange = async (newCode: string) => {
    if (!job) return;
    setBusyAction(true);
    setStatusError('');
    try {
      await apiFetch(`/api/jobs/${job.id}`, {
        method: 'PUT',
        body: JSON.stringify({ place_of_supply: newCode }),
      });
      setJob((prev) => (prev ? { ...prev, place_of_supply: newCode } : prev));
      onDataChanged();
      const histRows = await apiFetch<AuditLogEntry[]>(`/api/history/job_orders/${jobId}`);
      setHistory(histRows);
      showSuccess(`Place of supply set to ${getStateName(newCode)}`);
    } catch (err: any) {
      const msg = err?.message || 'Failed to update place of supply';
      setStatusError(msg);
      showError(`Failed to save: ${msg}`);
    } finally {
      setBusyAction(false);
    }
  };

  const handlePrintTicket = () => {
    showSuccess('Opening Job Ticket print view');
    triggerPrint('ticket');
  };

  const handlePrintInvoice = async () => {
    if (!job) return;
    setBusyAction(true);
    setStatusError('');
    try {
      let invNo = job.invoice_no;
      if (!invNo) {
        const res = await apiFetch<{ assigned: boolean; invoice_no: string }>(
          `/api/jobs/${job.id}/assign-invoice`,
          { method: 'POST' },
        );
        invNo = res.invoice_no;
        setJob((prev) => (prev ? { ...prev, invoice_no: res.invoice_no } : prev));
        onDataChanged();
        const histRows = await apiFetch<AuditLogEntry[]>(`/api/history/job_orders/${jobId}`);
        setHistory(histRows);
        showSuccess(`Assigned & printing invoice ${res.invoice_no}`);
      } else {
        showSuccess(`Opening print view for ${invNo}`);
      }
      triggerPrint('invoice');
    } catch (err: any) {
      const msg = err?.message || 'Could not assign invoice number';
      setStatusError(msg);
      showError(`Failed to print invoice: ${msg}`);
    } finally {
      setBusyAction(false);
    }
  };

  const handleDelete = () => {
    if (!job || role !== 'Admin') return;
    requestConfirm({
      title: 'Delete Job Order?',
      message: `Are you sure you want to move job "${job.job_no}" to Trash? Admin can restore it later.`,
      confirmLabel: 'Move to Trash',
      tone: 'danger',
      onConfirm: async () => {
        setBusyAction(true);
        try {
          await apiFetch(`/api/jobs/${job.id}`, { method: 'DELETE' });
          showSuccess(`Job ${job.job_no} moved to Trash`);
          onDeleted();
        } catch (err: any) {
          const msg = err?.message || 'Failed to delete job';
          setStatusError(msg);
          showError(`Failed to delete: ${msg}`);
          setBusyAction(false);
        }
      },
    });
  };

  if (loading) {
    return <DetailSkeleton />;
  }

  if (notFound || !job) {
    return (
      <div className="space-y-4">
        <button
          type="button"
          onClick={onBack}
          className="inline-flex items-center gap-1.5 text-xs font-medium text-indigo-700 dark:text-indigo-400 hover:underline"
        >
          <ArrowLeft className="w-3.5 h-3.5" /> Back to Job Orders
        </button>
        <div className="bg-white dark:bg-slate-900 rounded-xl border border-slate-200 dark:border-slate-800 p-8 text-center">
          <div className="text-sm font-semibold text-slate-800 dark:text-slate-100">Job not found</div>
          <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
            This job does not exist or has been moved to Trash.
          </p>
        </div>
      </div>
    );
  }

  const receivedAmount = receipts.reduce((s, r) => s + Number(r.amount || 0), 0);
  const balanceDue = Math.max(0, Number(job.total || 0) - receivedAmount);

  const ownStateCode = isValidIndianStateCode(settings?.state_code) ? settings!.state_code.trim() : '';
  const placeOfSupply = derivePlaceOfSupply(job, customer);
  const isIntraState = ownStateCode ? placeOfSupply === ownStateCode : true;

  const businessGstin = settings?.gstin?.trim() || '';
  const businessAddress = settings?.address?.trim() || '';
  const effectiveHsnSac = (job.hsn_sac || settings?.default_hsn_sac || '').trim();
  const bankDetails = settings?.bank_details?.trim() || '';
  const customerGstin = (customer?.gstin || job.customer_gstin || '').trim();

  const missingSettingsFields: string[] = [];
  if (!businessGstin) missingSettingsFields.push('GSTIN');
  if (!businessAddress) missingSettingsFields.push('Business Address');
  if (!ownStateCode) missingSettingsFields.push('State Code');
  if (!bankDetails) missingSettingsFields.push('Bank Details');

  return (
    <div className="space-y-4">
      {/* Screen UI (hidden when printing) */}
      <div className="no-print space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <button
            type="button"
            onClick={onBack}
            className="inline-flex items-center gap-1.5 text-xs font-medium text-indigo-700 dark:text-indigo-400 hover:underline"
          >
            <ArrowLeft className="w-3.5 h-3.5" /> Back to Job Orders
          </button>
        </div>

        {statusError && (
          <div className="p-3 rounded-lg bg-red-50 dark:bg-red-950/60 border border-red-200 dark:border-red-800 text-xs text-red-700 dark:text-red-200">
            {statusError}
          </div>
        )}

        {!ownStateCode && (
          <div className="p-3 rounded-lg bg-amber-50 dark:bg-amber-950/60 border border-amber-300 dark:border-amber-800 text-xs text-amber-900 dark:text-amber-200 flex items-start gap-2">
            <AlertTriangle className="w-4 h-4 text-amber-600 dark:text-amber-400 shrink-0 mt-0.5" />
            <div>
              <strong>Your business State Code is missing in Settings.</strong> Please ask Admin to set
              your State Code under <em>Backups &amp; Users → Business &amp; GST Invoice Settings</em> so
              CGST+SGST vs IGST is determined accurately. Defaulting to intra-state GST until set.
            </div>
          </div>
        )}

        {missingSettingsFields.length > 0 && ownStateCode && (
          <div className="p-3 rounded-lg bg-amber-50 dark:bg-amber-950/60 border border-amber-200 dark:border-amber-800 text-xs text-amber-900 dark:text-amber-200 flex items-start gap-2">
            <AlertTriangle className="w-4 h-4 text-amber-600 dark:text-amber-400 shrink-0 mt-0.5" />
            <div>
              Invoice settings placeholders active for: <strong>{missingSettingsFields.join(', ')}</strong>.{' '}
              {role === 'Admin'
                ? 'Fill these in under Backups & Users → Business & GST Invoice Settings before sending GST invoices.'
                : 'Ask your Admin to fill these in under Backups & Users → Business & GST Invoice Settings.'}
            </div>
          </div>
        )}

        {/* Header & Action Buttons */}
        <div className="bg-white dark:bg-slate-900 rounded-xl border border-slate-200 dark:border-slate-800 p-4 sm:p-5 space-y-4">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div>
              <div className="flex flex-wrap items-center gap-2">
                <h2 className="text-lg font-bold text-slate-900 dark:text-slate-100">{job.job_no}</h2>
                <StatusBadge status={job.status} />
                {job.invoice_no ? (
                  <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[11px] font-semibold bg-indigo-50 dark:bg-indigo-950/60 text-indigo-800 dark:text-indigo-200 border border-indigo-200 dark:border-indigo-800">
                    <Lock className="w-3 h-3" /> {job.invoice_no}
                  </span>
                ) : (
                  <span className="px-2 py-0.5 rounded-full text-[11px] bg-slate-100 dark:bg-slate-800 text-slate-500 dark:text-slate-400">
                    Invoice No: Not assigned yet
                  </span>
                )}
              </div>
              <div className="text-xs text-slate-500 dark:text-slate-400 mt-1 flex flex-wrap items-center gap-x-3 gap-y-1">
                <span>Job Date: {formatDDMMYYYY(job.job_date)}</span>
                <span>Delivery: {formatDDMMYYYY(job.delivery_date)}</span>
                <span>
                  Customer:{' '}
                  <button
                    type="button"
                    onClick={() => onOpenCustomer360(job.customer_id)}
                    className="font-semibold text-indigo-700 dark:text-indigo-300 hover:underline inline-flex items-center gap-1"
                  >
                    <User className="w-3 h-3" />
                    {job.customer_name || customer?.name || `Customer #${job.customer_id}`}
                  </button>
                </span>
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <div className="flex items-center gap-1.5">
                <label className="text-[11px] font-medium text-slate-500 dark:text-slate-400">Status:</label>
                <select
                  value={job.status}
                  disabled={busyAction}
                  onChange={(e) => void handleStatusChange(e.target.value)}
                  className="px-2.5 py-1.5 text-xs font-medium border border-slate-300 dark:border-slate-700 rounded-lg bg-white dark:bg-slate-800 text-slate-900 dark:text-slate-100"
                >
                  {JOB_STATUSES.map((s) => (
                    <option key={s} value={s}>
                      {s}
                    </option>
                  ))}
                </select>
              </div>

              <button
                type="button"
                onClick={() => setEditOpen(true)}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium border border-slate-300 dark:border-slate-700 rounded-lg hover:bg-slate-50 dark:hover:bg-slate-800"
              >
                <Pencil className="w-3.5 h-3.5" /> Edit Job
              </button>

              <button
                type="button"
                disabled={busyAction}
                onClick={handlePrintTicket}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold bg-slate-800 text-white rounded-lg hover:bg-slate-900"
              >
                <Printer className="w-3.5 h-3.5" /> Print Job Ticket
              </button>

              <button
                type="button"
                disabled={busyAction}
                onClick={() => void handlePrintInvoice()}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold bg-indigo-600 text-white rounded-lg hover:bg-indigo-700"
              >
                <FileText className="w-3.5 h-3.5" /> Print Invoice
              </button>

              {role === 'Admin' && (
                <button
                  type="button"
                  disabled={busyAction}
                  onClick={handleDelete}
                  className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium text-red-700 dark:text-red-300 border border-red-200 dark:border-red-800 rounded-lg hover:bg-red-50 dark:hover:bg-red-950"
                >
                  <Trash2 className="w-3.5 h-3.5" /> Delete
                </button>
              )}
            </div>
          </div>

          {/* Job Specification Grid */}
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 pt-3 border-t border-slate-100 dark:border-slate-800 text-xs">
            <div className="sm:col-span-2">
              <div className="text-[11px] font-medium text-slate-400 uppercase">Job Description</div>
              <div className="text-slate-900 dark:text-slate-100 font-medium mt-0.5">{job.description || '-'}</div>
            </div>
            <div>
              <div className="text-[11px] font-medium text-slate-400 uppercase">Product Type</div>
              <div className="text-slate-800 dark:text-slate-200 mt-0.5">{job.product_type}</div>
            </div>
            <div>
              <div className="text-[11px] font-medium text-slate-400 uppercase">Size / Material</div>
              <div className="text-slate-800 dark:text-slate-200 mt-0.5">
                {job.size || '-'} · {job.material || '-'}
              </div>
            </div>
            <div>
              <div className="text-[11px] font-medium text-slate-400 uppercase">HSN / SAC Code</div>
              <div className="text-slate-800 dark:text-slate-200 mt-0.5 font-mono">{effectiveHsnSac || '-'}</div>
              <div className="text-[10px] text-slate-500 dark:text-slate-400">
                Confirm HSN/SAC code and GST rate with your CA.
              </div>
            </div>
            <div>
              <div className="text-[11px] font-medium text-slate-400 uppercase">Quantity &amp; Rate</div>
              <div className="text-slate-800 dark:text-slate-200 mt-0.5">
                {job.quantity.toLocaleString('en-IN')} × {formatINR(job.rate)}
              </div>
            </div>
            <div>
              <div className="text-[11px] font-medium text-slate-400 uppercase">
                Taxable &amp; GST ({job.gst_percent}%)
              </div>
              <div className="text-slate-800 dark:text-slate-200 mt-0.5">
                {formatINR(job.amount)} + {formatINR(job.gst_amount)}
              </div>
            </div>
            <div>
              <div className="text-[11px] font-medium text-slate-400 uppercase">
                Place of Supply (State)
              </div>
              <select
                value={placeOfSupply}
                disabled={busyAction}
                onChange={(e) => void handlePlaceOfSupplyChange(e.target.value)}
                aria-label="Place of supply (state)"
                className="mt-0.5 w-full px-2 py-1 text-xs border border-slate-300 dark:border-slate-700 rounded-md bg-white dark:bg-slate-800 text-slate-900 dark:text-slate-100"
              >
                {INDIAN_STATES.map((s) => (
                  <option key={s.code} value={s.code}>
                    {s.code} - {s.name}
                  </option>
                ))}
              </select>
              <div className="text-[10px] text-slate-500 dark:text-slate-400 mt-0.5">
                {isIntraState
                  ? 'Intra-state: CGST + SGST applies'
                  : 'Inter-state: IGST applies'}
                {!customerGstin ? ' · Unregistered customer' : ` · Customer GSTIN: ${customerGstin}`}
              </div>
            </div>
          </div>

          {job.notes && (
            <div className="pt-2 border-t border-slate-100 dark:border-slate-800 text-xs">
              <span className="font-medium text-slate-500 dark:text-slate-400">Notes: </span>
              <span className="text-slate-700 dark:text-slate-300">{job.notes}</span>
            </div>
          )}
        </div>

        {/* Money Section & Receipts */}
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
          <div className="bg-white dark:bg-slate-900 rounded-xl border border-slate-200 dark:border-slate-800 p-4 space-y-3">
            <h3 className="text-sm font-semibold text-slate-800 dark:text-slate-100">Money Summary</h3>
            <div className="space-y-2 text-xs">
              <div className="flex justify-between py-1 border-b border-slate-100 dark:border-slate-800">
                <span className="text-slate-500 dark:text-slate-400">Job Total (incl. GST)</span>
                <span className="font-semibold text-slate-900 dark:text-slate-100">{formatINR(job.total)}</span>
              </div>
              <div className="flex justify-between py-1 border-b border-slate-100 dark:border-slate-800">
                <span className="text-slate-500 dark:text-slate-400">Receipts Received</span>
                <span className="font-semibold text-emerald-700 dark:text-emerald-400">{formatINR(receivedAmount)}</span>
              </div>
              <div className="flex justify-between py-1">
                <span className="text-slate-600 dark:text-slate-300 font-medium">Balance Due</span>
                <span
                  className={`font-bold ${balanceDue > 0 ? 'text-amber-700 dark:text-amber-400' : 'text-emerald-700 dark:text-emerald-400'}`}
                >
                  {formatINR(balanceDue)}
                </span>
              </div>
            </div>
          </div>

          <div className="lg:col-span-2 bg-white dark:bg-slate-900 rounded-xl border border-slate-200 dark:border-slate-800 overflow-hidden">
            <div className="px-4 py-3 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between">
              <h3 className="text-sm font-semibold text-slate-800 dark:text-slate-100">
                Receipts Against This Job ({receipts.length})
              </h3>
            </div>
            {receipts.length === 0 ? (
              <div className="p-6 text-center text-xs text-slate-400">
                No receipts recorded against this job yet.
              </div>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-xs">
                  <thead className="bg-slate-50 dark:bg-slate-800/80 text-slate-600 dark:text-slate-300">
                    <tr>
                      <th className="text-left px-3 py-2">Receipt No</th>
                      <th className="text-left px-3 py-2">Date</th>
                      <th className="text-left px-3 py-2">Mode</th>
                      <th className="text-left px-3 py-2">Ref No</th>
                      <th className="text-right px-3 py-2">Amount</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                    {receipts.map((r) => (
                      <tr key={r.id}>
                        <td className="px-3 py-2 font-medium text-slate-800 dark:text-slate-200">{r.receipt_no}</td>
                        <td className="px-3 py-2 text-slate-600 dark:text-slate-300">{formatDDMMYYYY(r.receipt_date)}</td>
                        <td className="px-3 py-2 text-slate-700 dark:text-slate-300">{r.mode}</td>
                        <td className="px-3 py-2 text-slate-500 dark:text-slate-400">{r.reference_no || '-'}</td>
                        <td className="px-3 py-2 text-right font-semibold text-emerald-700 dark:text-emerald-400">
                          {formatINR(r.amount)}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        </div>

        {/* Printable Document Preview Switcher */}
        <div className="bg-white dark:bg-slate-900 rounded-xl border border-slate-200 dark:border-slate-800 p-4 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h3 className="text-sm font-semibold text-slate-800 dark:text-slate-100">A4 Print Preview</h3>
              <p className="text-[11px] text-slate-500 dark:text-slate-400">
                Switch below to preview the Job Ticket (no prices) or GST Invoice, or click the Print
                buttons above. Always prints black text on white background.
              </p>
            </div>
            <div className="inline-flex rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 p-0.5 text-xs">
              <button
                type="button"
                onClick={() => setPrintMode('ticket')}
                className={`px-3 py-1 rounded-md font-medium ${
                  printMode === 'ticket'
                    ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 shadow-xs'
                    : 'text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white'
                }`}
              >
                Job Ticket (No Prices)
              </button>
              <button
                type="button"
                onClick={() => setPrintMode('invoice')}
                className={`px-3 py-1 rounded-md font-medium ${
                  printMode === 'invoice'
                    ? 'bg-white dark:bg-slate-900 text-indigo-700 dark:text-indigo-300 shadow-xs'
                    : 'text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white'
                }`}
              >
                GST Tax Invoice
              </button>
            </div>
          </div>
        </div>
      </div>

      {/* Printable Area — always white background and dark text in both light & dark mode */}
      <div className="overflow-x-auto pb-2 print:overflow-visible print:pb-0">
        <PrintableJobDocuments
          mode={printMode}
          job={job}
          customer={customer}
          settings={settings}
        />
      </div>

      {/* Change History Timeline (hidden when printing) */}
      <div className="no-print bg-white dark:bg-slate-900 rounded-xl border border-slate-200 dark:border-slate-800 overflow-hidden">
        <div className="px-4 py-3 border-b border-slate-200 dark:border-slate-800 flex items-center gap-2">
          <History className="w-4 h-4 text-slate-500 dark:text-slate-400" />
          <h3 className="text-sm font-semibold text-slate-800 dark:text-slate-100">
            Change History Timeline ({history.length})
          </h3>
        </div>
        {history.length === 0 ? (
          <div className="p-6 text-center text-xs text-slate-400">No audit history entries yet.</div>
        ) : (
          <div className="divide-y divide-slate-100 dark:divide-slate-800">
            {history.map((h) => (
              <div
                key={h.id}
                className="px-4 py-2.5 flex flex-wrap items-center justify-between gap-2 text-xs"
              >
                <div>
                  <span className="font-semibold text-slate-800 dark:text-slate-200">{h.username}</span>{' '}
                  <span className="text-slate-500 dark:text-slate-400">{h.action}</span>{' '}
                  <span className="font-mono text-[11px] text-indigo-700 dark:text-indigo-300">{h.field_name}</span>:{' '}
                  <span className="text-slate-600 dark:text-slate-300">{h.summary}</span>
                  {(h.old_value !== null || h.new_value !== null) && (
                    <div className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5">
                      Old:{' '}
                      <span className="line-through text-red-600 dark:text-red-400">{h.old_value ?? '∅'}</span> → New:{' '}
                      <span className="text-emerald-700 dark:text-emerald-400 font-medium">{h.new_value ?? '∅'}</span>
                    </div>
                  )}
                </div>
                <div className="text-[11px] text-slate-400">{formatTimestampIST(h.timestamp)}</div>
              </div>
            ))}
          </div>
        )}
      </div>

      <JobFormModal
        open={editOpen}
        onClose={() => setEditOpen(false)}
        editJob={job}
        userRole={role}
        customers={allCustomers}
        onSaved={() => {
          showSuccess(`Job ${job.job_no} updated`);
          onDataChanged();
          void loadAll();
        }}
      />

      <ConfirmDialog {...confirmProps} />
    </div>
  );
}
