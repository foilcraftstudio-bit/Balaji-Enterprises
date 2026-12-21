import { useEffect, useState } from 'react';
import { CheckCircle2, Clock, IndianRupee, TrendingUp } from 'lucide-react';
import { CardsSkeleton, TableSkeleton } from '../components/Skeleton.tsx';
import { StatusBadge } from '../components/StatusBadge.tsx';
import { useToast } from '../components/ToastProvider.tsx';
import type { Customer, FollowUp, PageKey, Vendor } from '../types.ts';
import { apiFetch } from '../utils/api.ts';
import { formatDDMMYYYY, formatINR, formatMonthLabel } from '../utils/format.ts';

interface DashboardResponse {
  summary: {
    totalJobs: number;
    totalSales: number;
    salesTaxable: number;
    gstCollected: number;
    totalPurchases: number;
    purchasesTaxable: number;
    gstPaid: number;
    netGstPayable: number;
    netProfitLoss: number;
    periodReceipts: number;
    periodVendorPayments: number;
    pendingReceivables: number;
    pendingPayables: number;
    todaysFollowUpCount: number;
  };
  jobsByStatus: Array<{ status: string; count: number; total: number }>;
  todaysFollowUps: FollowUp[];
  pendingReceivablesList: Array<{ id: number; name: string; pending: number }>;
  pendingPayablesList: Array<{ id: number; name: string; pending: number }>;
  monthlySeries: Array<{
    month: string;
    sales: number;
    purchases: number;
    salesTaxable: number;
    purchasesTaxable: number;
    gstCollected: number;
    gstPaid: number;
    profitLoss: number;
  }>;
  availableMonths: string[];
  availableYears: string[];
}

export function DashboardPage({ onNavigate }: { onNavigate: (p: PageKey) => void }) {
  const [month, setMonth] = useState('all');
  const [year, setYear] = useState('all');
  const [customerId, setCustomerId] = useState('all');
  const [vendorId, setVendorId] = useState('all');

  const [customers, setCustomers] = useState<Customer[]>([]);
  const [vendors, setVendors] = useState<Vendor[]>([]);
  const [data, setData] = useState<DashboardResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const { showSuccess, showError } = useToast();

  const loadDashboard = () => {
    setLoading(true);
    const qs = new URLSearchParams({ month, year, customerId, vendorId });
    apiFetch<DashboardResponse>(`/api/dashboard?${qs.toString()}`)
      .then(setData)
      .catch((err: any) => showError(`Failed to load dashboard: ${err?.message || 'Error'}`))
      .finally(() => setLoading(false));
  };

  useEffect(() => {
    Promise.all([
      apiFetch<Customer[]>('/api/customers'),
      apiFetch<Vendor[]>('/api/vendors'),
    ]).then(([c, v]) => {
      setCustomers(c);
      setVendors(v);
    });
  }, []);

  useEffect(() => {
    loadDashboard();
  }, [month, year, customerId, vendorId]);

  const toggleFollowUp = async (id: number) => {
    try {
      await apiFetch(`/api/follow-ups/${id}/toggle`, { method: 'PATCH' });
      showSuccess('Follow-up marked Done');
      loadDashboard();
    } catch (err: any) {
      showError(`Failed to update follow-up: ${err?.message || 'Error'}`);
    }
  };

  const s = data?.summary;
  const maxBar = Math.max(
    1,
    ...(data?.monthlySeries || []).flatMap((m) => [m.sales, m.purchases])
  );

  return (
    <div className="space-y-5">
      {/* Filters */}
      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-4 flex flex-wrap items-end gap-3">
        <div>
          <label className="block text-[11px] font-medium text-slate-600 dark:text-slate-400 mb-1">Year</label>
          <select
            value={year}
            onChange={(e) => {
              setYear(e.target.value);
              if (e.target.value !== 'all' && month !== 'all' && !month.startsWith(e.target.value)) {
                setMonth('all');
              }
            }}
            className="px-3 py-1.5 text-sm border border-slate-300 dark:border-slate-700 rounded-lg bg-white dark:bg-slate-800 text-slate-900 dark:text-slate-100"
          >
            <option value="all">All Years</option>
            {(data?.availableYears || []).map((y) => (
              <option key={y} value={y}>{y}</option>
            ))}
          </select>
        </div>

        <div>
          <label className="block text-[11px] font-medium text-slate-600 dark:text-slate-400 mb-1">Month</label>
          <select
            value={month}
            onChange={(e) => setMonth(e.target.value)}
            className="px-3 py-1.5 text-sm border border-slate-300 dark:border-slate-700 rounded-lg bg-white dark:bg-slate-800 text-slate-900 dark:text-slate-100"
          >
            <option value="all">All Months</option>
            {(data?.availableMonths || [])
              .filter((m) => year === 'all' || m.startsWith(year))
              .map((m) => (
                <option key={m} value={m}>{formatMonthLabel(m)}</option>
              ))}
          </select>
        </div>

        <div>
          <label className="block text-[11px] font-medium text-slate-600 dark:text-slate-400 mb-1">Customer</label>
          <select
            value={customerId}
            onChange={(e) => setCustomerId(e.target.value)}
            className="px-3 py-1.5 text-sm border border-slate-300 dark:border-slate-700 rounded-lg bg-white dark:bg-slate-800 text-slate-900 dark:text-slate-100 min-w-[180px]"
          >
            <option value="all">All Customers</option>
            {customers.map((c) => (
              <option key={c.id} value={c.id}>{c.name}</option>
            ))}
          </select>
        </div>

        <div>
          <label className="block text-[11px] font-medium text-slate-600 dark:text-slate-400 mb-1">Vendor</label>
          <select
            value={vendorId}
            onChange={(e) => setVendorId(e.target.value)}
            className="px-3 py-1.5 text-sm border border-slate-300 dark:border-slate-700 rounded-lg bg-white dark:bg-slate-800 text-slate-900 dark:text-slate-100 min-w-[180px]"
          >
            <option value="all">All Vendors</option>
            {vendors.map((v) => (
              <option key={v.id} value={v.id}>{v.name}</option>
            ))}
          </select>
        </div>

        {(month !== 'all' || year !== 'all' || customerId !== 'all' || vendorId !== 'all') && (
          <button
            type="button"
            onClick={() => {
              setMonth('all');
              setYear('all');
              setCustomerId('all');
              setVendorId('all');
            }}
            className="px-3 py-1.5 text-xs font-medium text-slate-700 dark:text-slate-200 border border-slate-300 dark:border-slate-700 rounded-lg hover:bg-slate-50 dark:hover:bg-slate-800"
          >
            Reset Filters
          </button>
        )}
      </div>

      {loading || !s ? (
        <div className="space-y-4">
          <CardsSkeleton count={4} />
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
            <TableSkeleton rows={4} cols={3} />
            <TableSkeleton rows={4} cols={3} />
          </div>
        </div>
      ) : (
        <>
          {/* KPI Cards */}
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
            <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-4">
              <div className="text-xs font-medium text-slate-500 dark:text-slate-400">Sales (Incl. GST)</div>
              <div className="text-xl font-bold text-slate-900 dark:text-slate-100 mt-1">{formatINR(s.totalSales)}</div>
              <div className="text-xs text-slate-500 dark:text-slate-400 mt-1">{s.totalJobs} job order(s) · Taxable {formatINR(s.salesTaxable)}</div>
            </div>

            <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-4">
              <div className="text-xs font-medium text-slate-500 dark:text-slate-400">Purchases (Incl. GST)</div>
              <div className="text-xl font-bold text-slate-900 dark:text-slate-100 mt-1">{formatINR(s.totalPurchases)}</div>
              <div className="text-xs text-slate-500 dark:text-slate-400 mt-1">Taxable {formatINR(s.purchasesTaxable)} · Paid {formatINR(s.periodVendorPayments)}</div>
            </div>

            <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-4">
              <div className="text-xs font-medium text-slate-500 dark:text-slate-400">Pending Receivables</div>
              <div className="text-xl font-bold text-amber-700 dark:text-amber-400 mt-1">{formatINR(s.pendingReceivables)}</div>
              <div className="text-xs text-slate-500 dark:text-slate-400 mt-1">Collected in period: {formatINR(s.periodReceipts)}</div>
            </div>

            <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-4">
              <div className="text-xs font-medium text-slate-500 dark:text-slate-400">Pending Payables</div>
              <div className="text-xl font-bold text-rose-700 dark:text-rose-400 mt-1">{formatINR(s.pendingPayables)}</div>
              <div className="text-xs text-slate-500 dark:text-slate-400 mt-1">All-time balance owed to vendors</div>
            </div>
          </div>

          {/* GST & P&L Row */}
          <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
            <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-4">
              <div className="flex items-center justify-between">
                <span className="text-xs font-medium text-slate-500 dark:text-slate-400">GST Collected vs Paid</span>
                <IndianRupee className="w-4 h-4 text-indigo-600 dark:text-indigo-400" />
              </div>
              <div className="mt-2 space-y-1 text-sm">
                <div className="flex justify-between">
                  <span className="text-slate-600 dark:text-slate-400">Output GST (Sales)</span>
                  <span className="font-semibold text-slate-900 dark:text-slate-100">{formatINR(s.gstCollected)}</span>
                </div>
                <div className="flex justify-between">
                  <span className="text-slate-600 dark:text-slate-400">Input GST (Purchases)</span>
                  <span className="font-semibold text-slate-900 dark:text-slate-100">{formatINR(s.gstPaid)}</span>
                </div>
                <div className="pt-1 border-t border-slate-200 dark:border-slate-800 flex justify-between font-bold">
                  <span>Net GST Payable</span>
                  <span className={s.netGstPayable >= 0 ? 'text-indigo-700 dark:text-indigo-400' : 'text-emerald-700 dark:text-emerald-400'}>
                    {formatINR(s.netGstPayable)}
                  </span>
                </div>
              </div>
            </div>

            <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-4">
              <div className="flex items-center justify-between">
                <span className="text-xs font-medium text-slate-500 dark:text-slate-400">Profit & Loss (Taxable Basis)</span>
                <TrendingUp className="w-4 h-4 text-emerald-600 dark:text-emerald-400" />
              </div>
              <div className="mt-2 space-y-1 text-sm">
                <div className="flex justify-between">
                  <span className="text-slate-600 dark:text-slate-400">Taxable Job Revenue</span>
                  <span className="font-semibold text-slate-900 dark:text-slate-100">{formatINR(s.salesTaxable)}</span>
                </div>
                <div className="flex justify-between">
                  <span className="text-slate-600 dark:text-slate-400">Taxable Purchases</span>
                  <span className="font-semibold text-slate-900 dark:text-slate-100">{formatINR(s.purchasesTaxable)}</span>
                </div>
                <div className="pt-1 border-t border-slate-200 dark:border-slate-800 flex justify-between font-bold">
                  <span>Operating Profit / Loss</span>
                  <span className={s.netProfitLoss >= 0 ? 'text-emerald-700 dark:text-emerald-400' : 'text-red-700 dark:text-red-400'}>
                    {formatINR(s.netProfitLoss)}
                  </span>
                </div>
              </div>
            </div>

            <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-4">
              <div className="flex items-center justify-between mb-2">
                <span className="text-xs font-medium text-slate-500 dark:text-slate-400">Jobs by Status</span>
                <button
                  type="button"
                  onClick={() => onNavigate('jobs')}
                  className="text-xs text-indigo-700 dark:text-indigo-400 hover:underline font-medium"
                >
                  View Jobs
                </button>
              </div>
              <div className="space-y-1.5">
                {data.jobsByStatus.map((jb) => (
                  <div key={jb.status} className="flex items-center justify-between text-xs">
                    <StatusBadge status={jb.status} />
                    <span className="text-slate-600 dark:text-slate-300">
                      <strong className="text-slate-900 dark:text-slate-100">{jb.count}</strong> · {formatINR(jb.total)}
                    </span>
                  </div>
                ))}
              </div>
            </div>
          </div>

          {/* Monthly Sales vs Purchases & Today's Follow-ups */}
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
            <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-4">
              <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100 mb-3">Monthly Sales vs Purchases &amp; P&amp;L</h3>
              {data.monthlySeries.length === 0 ? (
                <div className="text-xs text-slate-500 dark:text-slate-400 py-6 text-center">No monthly data for selected filters.</div>
              ) : (
                <div className="space-y-3">
                  {data.monthlySeries.map((m) => (
                    <div key={m.month} className="space-y-1">
                      <div className="flex justify-between text-xs">
                        <span className="font-semibold text-slate-800 dark:text-slate-200">{formatMonthLabel(m.month)}</span>
                        <span className={m.profitLoss >= 0 ? 'text-emerald-700 dark:text-emerald-400 font-medium' : 'text-red-700 dark:text-red-400 font-medium'}>
                          P&amp;L: {formatINR(m.profitLoss)}
                        </span>
                      </div>
                      <div className="space-y-1">
                        <div className="flex items-center gap-2 text-[11px]">
                          <span className="w-16 text-slate-500 dark:text-slate-400">Sales</span>
                          <div className="flex-1 bg-slate-100 dark:bg-slate-800 rounded-full h-2.5 overflow-hidden">
                            <div
                              className="bg-indigo-600 h-2.5 rounded-full"
                              style={{ width: `${Math.min(100, (m.sales / maxBar) * 100)}%` }}
                            />
                          </div>
                          <span className="w-24 text-right font-mono text-slate-800 dark:text-slate-200">{formatINR(m.sales)}</span>
                        </div>
                        <div className="flex items-center gap-2 text-[11px]">
                          <span className="w-16 text-slate-500 dark:text-slate-400">Purchases</span>
                          <div className="flex-1 bg-slate-100 dark:bg-slate-800 rounded-full h-2.5 overflow-hidden">
                            <div
                              className="bg-amber-500 h-2.5 rounded-full"
                              style={{ width: `${Math.min(100, (m.purchases / maxBar) * 100)}%` }}
                            />
                          </div>
                          <span className="w-24 text-right font-mono text-slate-800 dark:text-slate-200">{formatINR(m.purchases)}</span>
                        </div>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>

            <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-4">
              <div className="flex items-center justify-between mb-3">
                <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100 flex items-center gap-2">
                  <Clock className="w-4 h-4 text-amber-600 dark:text-amber-400" />
                  Today&apos;s &amp; Overdue Follow-ups ({data.todaysFollowUps.length})
                </h3>
                <button
                  type="button"
                  onClick={() => onNavigate('follow-ups')}
                  className="text-xs text-indigo-700 dark:text-indigo-400 hover:underline font-medium"
                >
                  All Tasks
                </button>
              </div>
              {data.todaysFollowUps.length === 0 ? (
                <div className="text-xs text-slate-500 dark:text-slate-400 py-6 text-center">No pending follow-ups due today.</div>
              ) : (
                <div className="space-y-2">
                  {data.todaysFollowUps.map((f) => (
                    <div
                      key={f.id}
                      className="flex items-start justify-between gap-2 p-2.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800/70"
                    >
                      <div className="text-xs">
                        <div className="font-semibold text-slate-900 dark:text-slate-100">{f.title}</div>
                        <div className="text-slate-500 dark:text-slate-400 mt-0.5">
                          Due: <span className="font-mono">{formatDDMMYYYY(f.due_date)}</span>
                          {f.customer_name ? ` · ${f.customer_name}` : ''}
                          {f.job_no ? ` · ${f.job_no}` : ''}
                        </div>
                      </div>
                      <button
                        type="button"
                        onClick={() => toggleFollowUp(f.id)}
                        className="inline-flex items-center gap-1 px-2 py-1 text-[11px] font-medium bg-emerald-50 dark:bg-emerald-950/60 text-emerald-800 dark:text-emerald-200 border border-emerald-200 dark:border-emerald-800 rounded hover:bg-emerald-100 dark:hover:bg-emerald-900 shrink-0"
                      >
                        <CheckCircle2 className="w-3.5 h-3.5" /> Mark Done
                      </button>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>

          {/* Pending Receivables & Payables lists */}
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
            <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-4">
              <div className="flex items-center justify-between mb-3">
                <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">Top Pending Receivables</h3>
                <button type="button" onClick={() => onNavigate('receipts')} className="text-xs text-indigo-700 dark:text-indigo-400 hover:underline font-medium">
                  Record Receipt
                </button>
              </div>
              {data.pendingReceivablesList.length === 0 ? (
                <div className="text-xs text-slate-500 dark:text-slate-400 py-4 text-center">All customer accounts settled.</div>
              ) : (
                <div className="divide-y divide-slate-100 dark:divide-slate-800">
                  {data.pendingReceivablesList.map((r) => (
                    <div key={r.id} className="py-2 flex justify-between text-xs">
                      <span className="font-medium text-slate-800 dark:text-slate-200">{r.name}</span>
                      <span className="font-mono font-semibold text-amber-700 dark:text-amber-400">{formatINR(r.pending)}</span>
                    </div>
                  ))}
                </div>
              )}
            </div>

            <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-4">
              <div className="flex items-center justify-between mb-3">
                <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">Top Pending Vendor Payables</h3>
                <button type="button" onClick={() => onNavigate('vendor-payments')} className="text-xs text-indigo-700 dark:text-indigo-400 hover:underline font-medium">
                  Pay Vendor
                </button>
              </div>
              {data.pendingPayablesList.length === 0 ? (
                <div className="text-xs text-slate-500 dark:text-slate-400 py-4 text-center">No pending vendor balances.</div>
              ) : (
                <div className="divide-y divide-slate-100 dark:divide-slate-800">
                  {data.pendingPayablesList.map((v) => (
                    <div key={v.id} className="py-2 flex justify-between text-xs">
                      <span className="font-medium text-slate-800 dark:text-slate-200">{v.name}</span>
                      <span className="font-mono font-semibold text-rose-700 dark:text-rose-400">{formatINR(v.pending)}</span>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        </>
      )}
    </div>
  );
}
