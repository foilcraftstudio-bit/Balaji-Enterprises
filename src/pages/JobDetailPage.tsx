import { useEffect, useState } from 'react';
import {
  AlertTriangle,
  ArrowLeft,
  CheckCircle2,
  FileText,
  History,
  Lock,
  Pencil,
  Printer,
  Trash2,
  User,
} from 'lucide-react';
import { JobFormModal } from '../components/JobFormModal.tsx';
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
  amountInWordsINR,
  formatDDMMYYYY,
  formatINR,
  formatTimestampIST,
  getStateName,
  INDIAN_STATES,
  isValidIndianStateCode,
  todayISO,
} from '../utils/format.ts';

const JOB_STATUSES = ['Quote', 'In Production', 'Ready', 'Delivered', 'Paid'] as const;

const STATUS_BADGE: Record<string, string> = {
  Quote: 'bg-slate-200 text-slate-800',
  'In Production': 'bg-amber-100 text-amber-800',
  Ready: 'bg-indigo-100 text-indigo-800',
  Delivered: 'bg-teal-100 text-teal-800',
  Paid: 'bg-emerald-100 text-emerald-800',
};

function deriveDefaultPlaceOfSupply(job: JobOrder | null, customer: Customer | null): string {
  if (job?.place_of_supply && isValidIndianStateCode(job.place_of_supply)) {
    return job.place_of_supply.trim();
  }
  const gstin = (customer?.gstin || job?.customer_gstin || '').trim();
  if (gstin.length >= 2) {
    const prefix = gstin.slice(0, 2);
    if (isValidIndianStateCode(prefix)) {
      return prefix;
    }
  }
  return '27';
}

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
  const [toastMsg, setToastMsg] = useState('');

  const showToast = (msg: string) => {
    setToastMsg(msg);
    setTimeout(() => setToastMsg(''), 3200);
  };

  const loadAll = async () => {
    setLoading(true);
    setNotFound(false);
    setStatusError('');
    try {
      const [allJobs, allCustomers, allReceipts, histRows, settingsRow] = await Promise.all([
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
      setAllCustomers(allCustomers);
      setCustomer(allCustomers.find((c) => c.id === foundJob.customer_id) || null);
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
    loadAll();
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
      showToast(`Status updated to ${newStatus}`);
    } catch (err: any) {
      setStatusError(err.message || 'Failed to update job status');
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
      showToast(`Place of supply set to ${getStateName(newCode)}`);
    } catch (err: any) {
      setStatusError(err.message || 'Failed to update place of supply');
    } finally {
      setBusyAction(false);
    }
  };

  const handlePrintInvoice = async () => {
    if (!job) return;
    setBusyAction(true);
    setStatusError('');
    try {
      if (!job.invoice_no) {
        const res = await apiFetch<{ assigned: boolean; invoice_no: string }>(
          `/api/jobs/${job.id}/assign-invoice`,
          { method: 'POST' },
        );
        setJob((prev) => (prev ? { ...prev, invoice_no: res.invoice_no } : prev));
        onDataChanged();
        const histRows = await apiFetch<AuditLogEntry[]>(`/api/history/job_orders/${jobId}`);
        setHistory(histRows);
        showToast(`Assigned invoice number ${res.invoice_no}`);
      }
      triggerPrint('invoice');
    } catch (err: any) {
      setStatusError(err.message || 'Could not assign invoice number');
    } finally {
      setBusyAction(false);
    }
  };

  const handleDelete = async () => {
    if (!job || role !== 'Admin') return;
    if (!window.confirm(`Move job ${job.job_no} to Trash? It can be restored later by Admin.`)) return;
    setBusyAction(true);
    try {
      await apiFetch(`/api/jobs/${job.id}`, { method: 'DELETE' });
      onDeleted();
    } catch (err: any) {
      setStatusError(err.message || 'Failed to delete job');
      setBusyAction(false);
    }
  };

  if (loading) {
    return (
      <div className="space-y-4">
        <button
          type="button"
          onClick={onBack}
          className="inline-flex items-center gap-1.5 text-xs font-medium text-indigo-700 hover:underline"
        >
          <ArrowLeft className="w-3.5 h-3.5" /> Back to Job Orders
        </button>
        <div className="bg-white rounded-xl border border-slate-200 p-8 text-center text-sm text-slate-500">
          Loading job details...
        </div>
      </div>
    );
  }

  if (notFound || !job) {
    return (
      <div className="space-y-4">
        <button
          type="button"
          onClick={onBack}
          className="inline-flex items-center gap-1.5 text-xs font-medium text-indigo-700 hover:underline"
        >
          <ArrowLeft className="w-3.5 h-3.5" /> Back to Job Orders
        </button>
        <div className="bg-white rounded-xl border border-slate-200 p-8 text-center">
          <div className="text-sm font-semibold text-slate-800">Job not found</div>
          <p className="text-xs text-slate-500 mt-1">
            This job does not exist or has been moved to Trash.
          </p>
        </div>
      </div>
    );
  }

  const receivedAmount = receipts.reduce((s, r) => s + Number(r.amount || 0), 0);
  const balanceDue = Math.max(0, Number(job.total || 0) - receivedAmount);

  const ownStateCode = isValidIndianStateCode(settings?.state_code) ? settings!.state_code.trim() : '';
  const placeOfSupply = deriveDefaultPlaceOfSupply(job, customer);
  const isIntraState = ownStateCode ? placeOfSupply === ownStateCode : true;

  const gstAmount = Number(job.gst_amount || 0);
  const cgstAmount = isIntraState ? Math.round((gstAmount / 2) * 100) / 100 : 0;
  const sgstAmount = isIntraState ? Math.round((gstAmount - cgstAmount) * 100) / 100 : 0;
  const igstAmount = isIntraState ? 0 : gstAmount;

  const legalName = settings?.business_name?.trim() || 'Balaji Enterprises';
  const tradeName = settings?.trade_name?.trim() || '';
  const businessGstin = settings?.gstin?.trim() || '';
  const businessAddress = settings?.address?.trim() || '';
  const businessPhone = settings?.phone?.trim() || '';
  const businessEmail = settings?.email?.trim() || '';
  const effectiveHsnSac = (job.hsn_sac || settings?.default_hsn_sac || '').trim();
  const bankDetails = settings?.bank_details?.trim() || '';
  const invoiceTerms = settings?.invoice_terms?.trim() || '';

  const customerGstin = (customer?.gstin || job.customer_gstin || '').trim();
  const customerAddress = (customer?.address || '').trim();
  const customerPhone = (customer?.phone || job.customer_phone || '').trim();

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
            className="inline-flex items-center gap-1.5 text-xs font-medium text-indigo-700 hover:underline"
          >
            <ArrowLeft className="w-3.5 h-3.5" /> Back to Job Orders
          </button>

          {toastMsg && (
            <div className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-emerald-50 border border-emerald-200 text-xs font-medium text-emerald-800">
              <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600" />
              {toastMsg}
            </div>
          )}
        </div>

        {statusError && (
          <div className="p-3 rounded-lg bg-red-50 border border-red-200 text-xs text-red-700">
            {statusError}
          </div>
        )}

        {!ownStateCode && (
          <div className="p-3 rounded-lg bg-amber-50 border border-amber-300 text-xs text-amber-900 flex items-start gap-2">
            <AlertTriangle className="w-4 h-4 text-amber-600 shrink-0 mt-0.5" />
            <div>
              <strong>Your business State Code is missing in Settings.</strong> Please ask Admin to set
              your State Code under <em>Backups &amp; Users → Business &amp; GST Invoice Settings</em> so
              CGST+SGST vs IGST is determined accurately. Defaulting to intra-state GST until set.
            </div>
          </div>
        )}

        {missingSettingsFields.length > 0 && ownStateCode && (
          <div className="p-3 rounded-lg bg-amber-50 border border-amber-200 text-xs text-amber-900 flex items-start gap-2">
            <AlertTriangle className="w-4 h-4 text-amber-600 shrink-0 mt-0.5" />
            <div>
              Invoice settings placeholders active for: <strong>{missingSettingsFields.join(', ')}</strong>.{' '}
              {role === 'Admin'
                ? 'Fill these in under Backups & Users → Business & GST Invoice Settings before sending GST invoices.'
                : 'Ask your Admin to fill these in under Backups & Users → Business & GST Invoice Settings.'}
            </div>
          </div>
        )}

        {/* Header & Action Buttons */}
        <div className="bg-white rounded-xl border border-slate-200 p-4 sm:p-5 space-y-4">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div>
              <div className="flex flex-wrap items-center gap-2">
                <h2 className="text-lg font-bold text-slate-900">{job.job_no}</h2>
                <span
                  className={`px-2.5 py-0.5 rounded-full text-[11px] font-semibold ${
                    STATUS_BADGE[job.status] || 'bg-slate-100 text-slate-700'
                  }`}
                >
                  {job.status}
                </span>
                {job.invoice_no ? (
                  <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[11px] font-semibold bg-indigo-50 text-indigo-800 border border-indigo-200">
                    <Lock className="w-3 h-3" /> {job.invoice_no}
                  </span>
                ) : (
                  <span className="px-2 py-0.5 rounded-full text-[11px] bg-slate-100 text-slate-500">
                    Invoice No: Not assigned yet
                  </span>
                )}
              </div>
              <div className="text-xs text-slate-500 mt-1 flex flex-wrap items-center gap-x-3 gap-y-1">
                <span>Job Date: {formatDDMMYYYY(job.job_date)}</span>
                <span>Delivery: {formatDDMMYYYY(job.delivery_date)}</span>
                <span>
                  Customer:{' '}
                  <button
                    type="button"
                    onClick={() => onOpenCustomer360(job.customer_id)}
                    className="font-semibold text-indigo-700 hover:underline inline-flex items-center gap-1"
                  >
                    <User className="w-3 h-3" />
                    {job.customer_name || customer?.name || `Customer #${job.customer_id}`}
                  </button>
                </span>
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <div className="flex items-center gap-1.5">
                <label className="text-[11px] font-medium text-slate-500">Status:</label>
                <select
                  value={job.status}
                  disabled={busyAction}
                  onChange={(e) => handleStatusChange(e.target.value)}
                  className="px-2.5 py-1.5 text-xs font-medium border border-slate-300 rounded-lg bg-white"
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
                className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium border border-slate-300 rounded-lg hover:bg-slate-50"
              >
                <Pencil className="w-3.5 h-3.5" /> Edit Job
              </button>

              <button
                type="button"
                disabled={busyAction}
                onClick={() => triggerPrint('ticket')}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold bg-slate-800 text-white rounded-lg hover:bg-slate-900"
              >
                <Printer className="w-3.5 h-3.5" /> Print Job Ticket
              </button>

              <button
                type="button"
                disabled={busyAction}
                onClick={handlePrintInvoice}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold bg-indigo-600 text-white rounded-lg hover:bg-indigo-700"
              >
                <FileText className="w-3.5 h-3.5" /> Print Invoice
              </button>

              {role === 'Admin' && (
                <button
                  type="button"
                  disabled={busyAction}
                  onClick={handleDelete}
                  className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium text-red-700 border border-red-200 rounded-lg hover:bg-red-50"
                >
                  <Trash2 className="w-3.5 h-3.5" /> Delete
                </button>
              )}
            </div>
          </div>

          {/* Job Specification Grid */}
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 pt-3 border-t border-slate-100 text-xs">
            <div className="sm:col-span-2">
              <div className="text-[11px] font-medium text-slate-400 uppercase">Job Description</div>
              <div className="text-slate-900 font-medium mt-0.5">{job.description || '-'}</div>
            </div>
            <div>
              <div className="text-[11px] font-medium text-slate-400 uppercase">Product Type</div>
              <div className="text-slate-800 mt-0.5">{job.product_type}</div>
            </div>
            <div>
              <div className="text-[11px] font-medium text-slate-400 uppercase">Size / Material</div>
              <div className="text-slate-800 mt-0.5">
                {job.size || '-'} · {job.material || '-'}
              </div>
            </div>
            <div>
              <div className="text-[11px] font-medium text-slate-400 uppercase">HSN / SAC Code</div>
              <div className="text-slate-800 mt-0.5 font-mono">{effectiveHsnSac || '-'}</div>
              <div className="text-[10px] text-slate-500">
                Confirm HSN/SAC code and GST rate with your CA.
              </div>
            </div>
            <div>
              <div className="text-[11px] font-medium text-slate-400 uppercase">Quantity &amp; Rate</div>
              <div className="text-slate-800 mt-0.5">
                {job.quantity.toLocaleString('en-IN')} × {formatINR(job.rate)}
              </div>
            </div>
            <div>
              <div className="text-[11px] font-medium text-slate-400 uppercase">
                Taxable &amp; GST ({job.gst_percent}%)
              </div>
              <div className="text-slate-800 mt-0.5">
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
                onChange={(e) => handlePlaceOfSupplyChange(e.target.value)}
                aria-label="Place of supply (state)"
                className="mt-0.5 w-full px-2 py-1 text-xs border border-slate-300 rounded-md bg-white"
              >
                {INDIAN_STATES.map((s) => (
                  <option key={s.code} value={s.code}>
                    {s.code} - {s.name}
                  </option>
                ))}
              </select>
              <div className="text-[10px] text-slate-500 mt-0.5">
                {isIntraState
                  ? 'Intra-state: CGST + SGST applies'
                  : 'Inter-state: IGST applies'}
                {!customerGstin ? ' · Unregistered customer' : ` · Customer GSTIN: ${customerGstin}`}
              </div>
            </div>
          </div>

          {job.notes && (
            <div className="pt-2 border-t border-slate-100 text-xs">
              <span className="font-medium text-slate-500">Notes: </span>
              <span className="text-slate-700">{job.notes}</span>
            </div>
          )}
        </div>

        {/* Money Section & Receipts */}
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
          <div className="bg-white rounded-xl border border-slate-200 p-4 space-y-3">
            <h3 className="text-sm font-semibold text-slate-800">Money Summary</h3>
            <div className="space-y-2 text-xs">
              <div className="flex justify-between py-1 border-b border-slate-100">
                <span className="text-slate-500">Job Total (incl. GST)</span>
                <span className="font-semibold text-slate-900">{formatINR(job.total)}</span>
              </div>
              <div className="flex justify-between py-1 border-b border-slate-100">
                <span className="text-slate-500">Receipts Received</span>
                <span className="font-semibold text-emerald-700">{formatINR(receivedAmount)}</span>
              </div>
              <div className="flex justify-between py-1">
                <span className="text-slate-600 font-medium">Balance Due</span>
                <span
                  className={`font-bold ${balanceDue > 0 ? 'text-amber-700' : 'text-emerald-700'}`}
                >
                  {formatINR(balanceDue)}
                </span>
              </div>
            </div>
          </div>

          <div className="lg:col-span-2 bg-white rounded-xl border border-slate-200 overflow-hidden">
            <div className="px-4 py-3 border-b border-slate-200 flex items-center justify-between">
              <h3 className="text-sm font-semibold text-slate-800">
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
                  <thead className="bg-slate-50 text-slate-600">
                    <tr>
                      <th className="text-left px-3 py-2">Receipt No</th>
                      <th className="text-left px-3 py-2">Date</th>
                      <th className="text-left px-3 py-2">Mode</th>
                      <th className="text-left px-3 py-2">Ref No</th>
                      <th className="text-right px-3 py-2">Amount</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {receipts.map((r) => (
                      <tr key={r.id}>
                        <td className="px-3 py-2 font-medium text-slate-800">{r.receipt_no}</td>
                        <td className="px-3 py-2 text-slate-600">{formatDDMMYYYY(r.receipt_date)}</td>
                        <td className="px-3 py-2 text-slate-700">{r.mode}</td>
                        <td className="px-3 py-2 text-slate-500">{r.reference_no || '-'}</td>
                        <td className="px-3 py-2 text-right font-semibold text-emerald-700">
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
        <div className="bg-white rounded-xl border border-slate-200 p-4 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h3 className="text-sm font-semibold text-slate-800">A4 Print Preview</h3>
              <p className="text-[11px] text-slate-500">
                Switch below to preview the Job Ticket (no prices) or GST Invoice, or click the Print
                buttons above.
              </p>
            </div>
            <div className="inline-flex rounded-lg border border-slate-200 bg-slate-50 p-0.5 text-xs">
              <button
                type="button"
                onClick={() => setPrintMode('ticket')}
                className={`px-3 py-1 rounded-md font-medium ${
                  printMode === 'ticket'
                    ? 'bg-white text-slate-900 shadow-xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                Job Ticket (No Prices)
              </button>
              <button
                type="button"
                onClick={() => setPrintMode('invoice')}
                className={`px-3 py-1 rounded-md font-medium ${
                  printMode === 'invoice'
                    ? 'bg-white text-indigo-700 shadow-xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                GST Tax Invoice
              </button>
            </div>
          </div>
        </div>
      </div>

      {/* Printable Area (shown on screen inside scrollable wrapper AND sole printed document in @media print) */}
      <div className="overflow-x-auto pb-2 print:overflow-visible print:pb-0">
        {printMode === 'ticket' ? (
          <div className="print-only-container bg-white border border-slate-300 rounded-xl p-6 sm:p-8 max-w-[210mm] mx-auto text-slate-900 print:border-0 print:rounded-none print:p-0">
            <div className="border-b-2 border-slate-900 pb-3 flex flex-wrap justify-between items-start gap-2">
              <div>
                <div className="text-lg font-bold tracking-tight uppercase">{legalName}</div>
                {tradeName && <div className="text-xs text-slate-600">{tradeName}</div>}
                <div className="text-xs text-slate-600 mt-0.5">
                  Production Job Ticket (No Pricing)
                </div>
              </div>
              <div className="text-right text-xs">
                <div className="text-base font-bold text-slate-900">{job.job_no}</div>
                <div>Job Date: {formatDDMMYYYY(job.job_date)}</div>
                <div className="font-semibold">
                  Delivery Due: {formatDDMMYYYY(job.delivery_date)}
                </div>
              </div>
            </div>

            <div className="grid grid-cols-2 gap-4 py-4 border-b border-slate-300 text-xs">
              <div>
                <div className="text-[10px] font-bold uppercase text-slate-500">Customer</div>
                <div className="text-sm font-bold text-slate-900 mt-0.5">
                  {customer?.name || job.customer_name || `Customer #${job.customer_id}`}
                </div>
                {customer?.contact_person && (
                  <div className="text-slate-700">Attn: {customer.contact_person}</div>
                )}
                {customerPhone && <div className="text-slate-700">Phone: {customerPhone}</div>}
              </div>
              <div>
                <div className="text-[10px] font-bold uppercase text-slate-500">Order Status</div>
                <div className="text-sm font-bold text-slate-900 mt-0.5">{job.status}</div>
                <div className="text-slate-700">Product Type: {job.product_type}</div>
              </div>
            </div>

            <table className="w-full text-xs border border-slate-400 mt-4 border-collapse">
              <tbody>
                <tr className="border-b border-slate-300">
                  <th className="w-40 text-left px-3 py-2 bg-slate-100 font-semibold border-r border-slate-300">
                    Job Description
                  </th>
                  <td className="px-3 py-2 font-medium">{job.description}</td>
                </tr>
                <tr className="border-b border-slate-300">
                  <th className="text-left px-3 py-2 bg-slate-100 font-semibold border-r border-slate-300">
                    Size
                  </th>
                  <td className="px-3 py-2">{job.size || '-'}</td>
                </tr>
                <tr className="border-b border-slate-300">
                  <th className="text-left px-3 py-2 bg-slate-100 font-semibold border-r border-slate-300">
                    Paper / Material
                  </th>
                  <td className="px-3 py-2">{job.material || '-'}</td>
                </tr>
                <tr className="border-b border-slate-300">
                  <th className="text-left px-3 py-2 bg-slate-100 font-semibold border-r border-slate-300">
                    Quantity
                  </th>
                  <td className="px-3 py-2 font-bold text-sm">
                    {job.quantity.toLocaleString('en-IN')}
                  </td>
                </tr>
                <tr>
                  <th className="text-left px-3 py-2 bg-slate-100 font-semibold border-r border-slate-300">
                    Special Notes
                  </th>
                  <td className="px-3 py-2 whitespace-pre-wrap">{job.notes || 'None'}</td>
                </tr>
              </tbody>
            </table>

            <div className="mt-5">
              <div className="text-xs font-bold uppercase text-slate-700 mb-1.5">
                Production Notes / Machine &amp; Foil Details
              </div>
              <div className="border border-slate-400 rounded p-3 space-y-6">
                <div className="border-b border-dashed border-slate-300 h-5" />
                <div className="border-b border-dashed border-slate-300 h-5" />
                <div className="border-b border-dashed border-slate-300 h-5" />
                <div className="border-b border-dashed border-slate-300 h-5" />
              </div>
            </div>

            <div className="grid grid-cols-3 gap-4 mt-10 pt-4 text-xs text-center">
              <div className="border-t border-slate-500 pt-1.5 font-medium">Operator Sign-off</div>
              <div className="border-t border-slate-500 pt-1.5 font-medium">QC Checked By</div>
              <div className="border-t border-slate-500 pt-1.5 font-medium">Dispatch Sign-off</div>
            </div>
          </div>
        ) : (
          <div className="print-only-container bg-white border border-slate-300 rounded-xl p-6 sm:p-8 max-w-[210mm] mx-auto text-slate-900 print:border-0 print:rounded-none print:p-0">
            {/* GST Tax Invoice Header */}
            <div className="border-b-2 border-slate-900 pb-3 flex flex-wrap justify-between items-start gap-3">
              <div className="max-w-md">
                <div className="text-xl font-bold tracking-tight uppercase">{legalName}</div>
                {tradeName && (
                  <div className="text-xs font-medium text-slate-600 mt-0.5">
                    Trade Name: {tradeName}
                  </div>
                )}
                <div className="text-xs text-slate-700 mt-1 whitespace-pre-line">
                  {businessAddress || '[Address — fill in Admin > Settings]'}
                </div>
                <div className="text-xs text-slate-700 mt-1 space-x-3">
                  <span>
                    <strong>GSTIN:</strong>{' '}
                    {businessGstin || '[GSTIN — fill in Admin > Settings]'}
                  </span>
                  <span>
                    <strong>State:</strong>{' '}
                    {ownStateCode ? getStateName(ownStateCode) : '[State Code Missing]'}
                  </span>
                </div>
                <div className="text-xs text-slate-600 mt-0.5 space-x-3">
                  <span>Phone: {businessPhone || '[Phone]'}</span>
                  <span>Email: {businessEmail || '[Email]'}</span>
                </div>
              </div>

              <div className="text-right text-xs">
                <div className="text-sm font-bold uppercase tracking-wide text-slate-900 border border-slate-800 px-2.5 py-1 inline-block mb-2">
                  Tax Invoice
                </div>
                <div>
                  <strong>Invoice No:</strong>{' '}
                  <span className="font-mono">
                    {job.invoice_no || '[Assigned on Print Invoice]'}
                  </span>
                </div>
                <div>
                  <strong>Invoice Date:</strong> {formatDDMMYYYY(todayISO())}
                </div>
                <div>
                  <strong>Job Ref:</strong> {job.job_no} ({formatDDMMYYYY(job.job_date)})
                </div>
                <div>
                  <strong>Place of Supply:</strong> {getStateName(placeOfSupply)}
                </div>
              </div>
            </div>

            {/* Bill To */}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 py-3 border-b border-slate-300 text-xs">
              <div>
                <div className="text-[10px] font-bold uppercase text-slate-500">Billed To</div>
                <div className="text-sm font-bold text-slate-900 mt-0.5">
                  {customer?.name || job.customer_name || `Customer #${job.customer_id}`}
                </div>
                {customerAddress && (
                  <div className="text-slate-700 whitespace-pre-line">{customerAddress}</div>
                )}
                {customerPhone && <div className="text-slate-700">Phone: {customerPhone}</div>}
                <div className="text-slate-800 mt-0.5">
                  <strong>GSTIN:</strong>{' '}
                  {customerGstin || 'Unregistered Customer (No GSTIN)'}
                </div>
              </div>
              <div className="sm:text-right">
                <div className="text-[10px] font-bold uppercase text-slate-500">Job Details</div>
                <div className="text-slate-700 mt-0.5">Product: {job.product_type}</div>
                <div className="text-slate-700">
                  Size / Material: {job.size || '-'} · {job.material || '-'}
                </div>
                <div className="text-slate-700">
                  Delivery Date: {formatDDMMYYYY(job.delivery_date)}
                </div>
              </div>
            </div>

            {/* Item Table */}
            <table className="w-full text-xs border border-slate-400 mt-4 border-collapse">
              <thead className="bg-slate-100">
                <tr className="border-b border-slate-400">
                  <th className="text-left px-2.5 py-2 border-r border-slate-300 w-10">#</th>
                  <th className="text-left px-2.5 py-2 border-r border-slate-300">
                    Description of Goods / Services
                  </th>
                  <th className="text-center px-2.5 py-2 border-r border-slate-300 w-24">
                    HSN / SAC
                  </th>
                  <th className="text-right px-2.5 py-2 border-r border-slate-300 w-20">Qty</th>
                  <th className="text-right px-2.5 py-2 border-r border-slate-300 w-24">Rate</th>
                  <th className="text-right px-2.5 py-2 w-28">Taxable Value</th>
                </tr>
              </thead>
              <tbody>
                <tr className="border-b border-slate-300">
                  <td className="px-2.5 py-2.5 border-r border-slate-300 align-top">1</td>
                  <td className="px-2.5 py-2.5 border-r border-slate-300 align-top">
                    <div className="font-semibold text-slate-900">
                      {job.product_type} — {job.description}
                    </div>
                    <div className="text-[11px] text-slate-600 mt-0.5">
                      Size: {job.size || '-'} | Material: {job.material || '-'}
                    </div>
                  </td>
                  <td className="px-2.5 py-2.5 border-r border-slate-300 text-center font-mono align-top">
                    {effectiveHsnSac || '-'}
                  </td>
                  <td className="px-2.5 py-2.5 border-r border-slate-300 text-right align-top">
                    {job.quantity.toLocaleString('en-IN')}
                  </td>
                  <td className="px-2.5 py-2.5 border-r border-slate-300 text-right align-top">
                    {formatINR(job.rate)}
                  </td>
                  <td className="px-2.5 py-2.5 text-right font-medium align-top">
                    {formatINR(job.amount)}
                  </td>
                </tr>
              </tbody>
            </table>

            {/* Totals & Tax Summary */}
            <div className="grid grid-cols-1 sm:grid-cols-2 border-x border-b border-slate-400 text-xs">
              <div className="p-3 border-b sm:border-b-0 sm:border-r border-slate-300 flex flex-col justify-between">
                <div>
                  <div className="text-[10px] font-bold uppercase text-slate-500">
                    Invoice Total (In Words)
                  </div>
                  <div className="font-semibold text-slate-900 mt-0.5">
                    {amountInWordsINR(job.total)}
                  </div>
                </div>
                <div className="text-[10px] text-slate-500 mt-3">
                  Confirm HSN/SAC code and GST rate with your CA.
                </div>
              </div>

              <div className="p-3 space-y-1.5">
                <div className="flex justify-between">
                  <span className="text-slate-600">Taxable Amount</span>
                  <span className="font-medium">{formatINR(job.amount)}</span>
                </div>
                {isIntraState ? (
                  <>
                    <div className="flex justify-between">
                      <span className="text-slate-600">
                        CGST @ {(Number(job.gst_percent || 0) / 2).toFixed(1).replace(/\.0$/, '')}%
                      </span>
                      <span>{formatINR(cgstAmount)}</span>
                    </div>
                    <div className="flex justify-between">
                      <span className="text-slate-600">
                        SGST @ {(Number(job.gst_percent || 0) / 2).toFixed(1).replace(/\.0$/, '')}%
                      </span>
                      <span>{formatINR(sgstAmount)}</span>
                    </div>
                  </>
                ) : (
                  <div className="flex justify-between">
                    <span className="text-slate-600">IGST @ {job.gst_percent}%</span>
                    <span>{formatINR(igstAmount)}</span>
                  </div>
                )}
                <div className="flex justify-between pt-1.5 border-t border-slate-300 text-sm font-bold text-slate-900">
                  <span>Grand Total</span>
                  <span>{formatINR(job.total)}</span>
                </div>
              </div>
            </div>

            {/* Bank Details, Terms & Signatory */}
            <div className="grid grid-cols-1 sm:grid-cols-3 border-x border-b border-slate-400 text-xs">
              <div className="p-3 border-b sm:border-b-0 sm:border-r border-slate-300">
                <div className="text-[10px] font-bold uppercase text-slate-500 mb-1">
                  Bank Details
                </div>
                <div className="whitespace-pre-line text-slate-700">
                  {bankDetails || '[Bank Name / Account No / IFSC — fill in Admin > Settings]'}
                </div>
              </div>
              <div className="p-3 border-b sm:border-b-0 sm:border-r border-slate-300">
                <div className="text-[10px] font-bold uppercase text-slate-500 mb-1">
                  Terms &amp; Conditions
                </div>
                <div className="whitespace-pre-line text-slate-700">
                  {invoiceTerms || '[Invoice Terms — fill in Admin > Settings]'}
                </div>
              </div>
              <div className="p-3 flex flex-col justify-between text-right min-h-[92px]">
                <div className="font-semibold text-slate-900">For {legalName}</div>
                <div className="pt-8 text-slate-700 font-medium">Authorised Signatory</div>
              </div>
            </div>
          </div>
        )}
      </div>

      {/* Change History Timeline (hidden when printing) */}
      <div className="no-print bg-white rounded-xl border border-slate-200 overflow-hidden">
        <div className="px-4 py-3 border-b border-slate-200 flex items-center gap-2">
          <History className="w-4 h-4 text-slate-500" />
          <h3 className="text-sm font-semibold text-slate-800">
            Change History Timeline ({history.length})
          </h3>
        </div>
        {history.length === 0 ? (
          <div className="p-6 text-center text-xs text-slate-400">No audit history entries yet.</div>
        ) : (
          <div className="divide-y divide-slate-100">
            {history.map((h) => (
              <div
                key={h.id}
                className="px-4 py-2.5 flex flex-wrap items-center justify-between gap-2 text-xs"
              >
                <div>
                  <span className="font-semibold text-slate-800">{h.username}</span>{' '}
                  <span className="text-slate-500">{h.action}</span>{' '}
                  <span className="font-mono text-[11px] text-indigo-700">{h.field_name}</span>:{' '}
                  <span className="text-slate-600">{h.summary}</span>
                  {(h.old_value !== null || h.new_value !== null) && (
                    <div className="text-[11px] text-slate-500 mt-0.5">
                      Old:{' '}
                      <span className="line-through text-red-600">{h.old_value ?? '∅'}</span> → New:{' '}
                      <span className="text-emerald-700 font-medium">{h.new_value ?? '∅'}</span>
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
          onDataChanged();
          loadAll();
        }}
      />
    </div>
  );
}
