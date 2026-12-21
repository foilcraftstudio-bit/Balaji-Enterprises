import { useEffect, useMemo, useState } from 'react';
import {
  AlertCircle,
  BarChart3,
  Clock,
  Download,
  FileSpreadsheet,
  IndianRupee,
  RefreshCw,
  TrendingUp,
} from 'lucide-react';
import { EmptyState } from '../components/EmptyState.tsx';
import { CardsSkeleton, TableSkeleton } from '../components/Skeleton.tsx';
import { useToast } from '../components/ToastProvider.tsx';
import type { BusinessSettings, Customer, JobOrder, Purchase, UserRole, Vendor } from '../types.ts';
import { apiFetch } from '../utils/api.ts';
import { formatDDMMYYYY, formatINR, formatMonthLabel, getStateName, todayISO } from '../utils/format.ts';
import {
  computeCustomerReceivablesAgeing,
  computeGstSummary,
  computeMonthlyPnL,
  computeVendorPayablesAgeing,
  formatFinancialYearLabel,
  getAvailablePeriods,
  getFinancialYearForDate,
  type PnLPeriodMode,
} from '../utils/reports.ts';

type ReportTab = 'pnl' | 'gst' | 'receivables' | 'payables';

export function ReportsPage({
  role,
  refreshTick = 0,
  onOpenCustomer360,
  onOpenVendor,
}: {
  role: UserRole;
  refreshTick?: number;
  onOpenCustomer360: (customerId: number) => void;
  onOpenVendor: (vendorId: number) => void;
}) {
  const [activeTab, setActiveTab] = useState<ReportTab>('pnl');
  const [jobs, setJobs] = useState<JobOrder[]>([]);
  const [customers, setCustomers] = useState<Customer[]>([]);
  const [purchases, setPurchases] = useState<Purchase[]>([]);
  const [vendors, setVendors] = useState<Vendor[]>([]);
  const [settings, setSettings] = useState<BusinessSettings | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [exporting, setExporting] = useState(false);
  const { showSuccess, showError } = useToast();

  const today = todayISO();
  const [pnlMode, setPnlMode] = useState<PnLPeriodMode>('fy');
  const [selectedFy, setSelectedFy] = useState<string>(() => getFinancialYearForDate(today));
  const [selectedPnlMonth, setSelectedPnlMonth] = useState<string>(() => today.slice(0, 7));
  const [selectedGstMonth, setSelectedGstMonth] = useState<string>(() => today.slice(0, 7));

  const loadData = async () => {
    setLoading(true);
    setError('');
    try {
      const [jobsRes, custRes, purRes, vendRes, settingsRes] = await Promise.all([
        apiFetch<JobOrder[]>('/api/jobs'),
        apiFetch<Customer[]>('/api/customers'),
        apiFetch<Purchase[]>('/api/purchases'),
        apiFetch<Vendor[]>('/api/vendors'),
        apiFetch<BusinessSettings>('/api/settings'),
      ]);
      setJobs(jobsRes);
      setCustomers(custRes);
      setPurchases(purRes);
      setVendors(vendRes);
      setSettings(settingsRes);
    } catch (err: any) {
      const msg = err?.message || 'Failed to load report data.';
      setError(msg);
      showError(`Failed to load reports: ${msg}`);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    if (role === 'Admin') {
      void loadData();
    }
  }, [role, refreshTick]);

  const periods = useMemo(
    () => getAvailablePeriods(jobs, purchases, customers, vendors, today),
    [jobs, purchases, customers, vendors, today]
  );

  const effectiveFy = periods.financialYears.includes(selectedFy)
    ? selectedFy
    : periods.financialYears[0] || getFinancialYearForDate(today);
  const effectivePnlMonth = periods.months.includes(selectedPnlMonth)
    ? selectedPnlMonth
    : periods.months[0] || today.slice(0, 7);
  const effectiveGstMonth = periods.months.includes(selectedGstMonth)
    ? selectedGstMonth
    : periods.months[0] || today.slice(0, 7);

  const pnlReport = useMemo(
    () =>
      computeMonthlyPnL({
        jobs,
        purchases,
        customers,
        vendors,
        mode: pnlMode,
        periodKey: pnlMode === 'fy' ? effectiveFy : effectivePnlMonth,
      }),
    [jobs, purchases, customers, vendors, pnlMode, effectiveFy, effectivePnlMonth]
  );

  const gstReport = useMemo(
    () =>
      computeGstSummary({
        jobs,
        purchases,
        customers,
        vendors,
        settings,
        month: effectiveGstMonth,
      }),
    [jobs, purchases, customers, vendors, settings, effectiveGstMonth]
  );

  const receivablesReport = useMemo(
    () =>
      computeCustomerReceivablesAgeing({
        jobs,
        customers,
        asOfDate: today,
      }),
    [jobs, customers, today]
  );

  const payablesReport = useMemo(
    () =>
      computeVendorPayablesAgeing({
        purchases,
        vendors,
        asOfDate: today,
      }),
    [purchases, vendors, today]
  );

  if (role !== 'Admin') {
    return (
      <div className="bg-white border border-slate-200 rounded-xl p-6 text-center text-sm text-slate-600">
        Reports are available to Admin users only.
      </div>
    );
  }

  const businessName = settings?.business_name?.trim() || 'Balaji Enterprises';

  const handleExport = async (tab: ReportTab) => {
    setExporting(true);
    try {
      const exporter = await import('../utils/reportExport.ts');
      if (tab === 'pnl') {
        await exporter.exportMonthlyPnLExcel(pnlReport, businessName);
        showSuccess('Monthly P&L Excel exported');
      } else if (tab === 'gst') {
        await exporter.exportGstSummaryExcel(gstReport, businessName);
        showSuccess('GST Summary Excel exported');
      } else if (tab === 'receivables') {
        await exporter.exportCustomerAgeingExcel(receivablesReport, businessName);
        showSuccess('Receivables Ageing Excel exported');
      } else {
        await exporter.exportVendorAgeingExcel(payablesReport, businessName);
        showSuccess('Payables Ageing Excel exported');
      }
    } catch (err: any) {
      showError(`Failed to export Excel: ${err?.message || 'Error'}`);
    } finally {
      setExporting(false);
    }
  };

  return (
    <div className="space-y-4">
      {/* Top Bar: Tabs + Refresh */}
      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-3 flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-1.5">
          {(
            [
              { id: 'pnl', label: 'Monthly P&L', icon: TrendingUp },
              { id: 'gst', label: 'GST Summary', icon: IndianRupee },
              { id: 'receivables', label: 'Receivables Ageing', icon: Clock },
              { id: 'payables', label: 'Payables Ageing', icon: BarChart3 },
            ] as const
          ).map((t) => {
            const Icon = t.icon;
            const active = activeTab === t.id;
            return (
              <button
                key={t.id}
                type="button"
                onClick={() => setActiveTab(t.id)}
                className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium transition-colors ${
                  active
                    ? 'bg-indigo-600 text-white'
                    : 'bg-slate-50 dark:bg-slate-800 text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-700 border border-slate-200 dark:border-slate-700'
                }`}
              >
                <Icon className="w-3.5 h-3.5" />
                <span>{t.label}</span>
              </button>
            );
          })}
        </div>

        <div className="flex items-center gap-2 text-xs text-slate-500 dark:text-slate-400">
          <span>
            As on: <strong className="font-mono text-slate-700 dark:text-slate-200">{formatDDMMYYYY(today)}</strong>
          </span>
          <button
            type="button"
            onClick={() => void loadData()}
            disabled={loading}
            className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium text-slate-700 dark:text-slate-200 bg-white dark:bg-slate-800 border border-slate-300 dark:border-slate-700 rounded-lg hover:bg-slate-50 dark:hover:bg-slate-700 disabled:opacity-50"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
            Refresh
          </button>
        </div>
      </div>

      {error && (
        <div className="p-3 bg-red-50 dark:bg-red-950/60 border border-red-200 dark:border-red-800 rounded-xl text-xs text-red-700 dark:text-red-200 flex items-center gap-2">
          <AlertCircle className="w-4 h-4 shrink-0" />
          <span>{error}</span>
        </div>
      )}

      {loading ? (
        <div className="space-y-4">
          <CardsSkeleton count={3} />
          <TableSkeleton rows={6} cols={5} />
        </div>
      ) : (
        <>
          {/* 1. MONTHLY P&L */}
          {activeTab === 'pnl' && (
            <div className="space-y-4">
              <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-4 sm:p-5 space-y-4">
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div className="space-y-1 max-w-2xl">
                    <h3 className="text-base font-bold text-slate-900 dark:text-slate-100">
                      Monthly Profit &amp; Loss (P&amp;L)
                    </h3>
                    <p className="text-xs text-slate-600 dark:text-slate-300 leading-relaxed">
                      <strong>How this is calculated:</strong> Sales (before GST) add up the pre-tax
                      amount of all active jobs in the chosen period, excluding jobs in{' '}
                      <strong>Quote</strong> status. Purchases (before GST) add up the pre-tax
                      amount of all active purchase bills. <strong>Gross Profit</strong> = Sales −
                      Purchases. Soft-deleted records are excluded.
                    </p>
                  </div>

                  <button
                    type="button"
                    disabled={exporting}
                    onClick={() => void handleExport('pnl')}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-slate-700 dark:text-slate-200 bg-white dark:bg-slate-800 border border-slate-300 dark:border-slate-700 rounded-lg hover:bg-slate-50 dark:hover:bg-slate-700 disabled:opacity-50 shrink-0"
                  >
                    <Download className="w-3.5 h-3.5" />
                    <FileSpreadsheet className="w-3.5 h-3.5 text-emerald-700 dark:text-emerald-400" />
                    Export Excel
                  </button>
                </div>

                {/* Period Controls */}
                <div className="flex flex-wrap items-end gap-3 pt-2 border-t border-slate-100 dark:border-slate-800">
                  <div>
                    <label className="block text-[11px] font-medium text-slate-600 dark:text-slate-400 mb-1">
                      Period Type
                    </label>
                    <div className="inline-flex rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 p-0.5 text-xs">
                      <button
                        type="button"
                        onClick={() => setPnlMode('fy')}
                        className={`px-3 py-1 rounded-md font-medium ${
                          pnlMode === 'fy'
                            ? 'bg-white dark:bg-slate-900 text-indigo-700 dark:text-indigo-300 shadow-xs'
                            : 'text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white'
                        }`}
                      >
                        Financial Year (Apr–Mar)
                      </button>
                      <button
                        type="button"
                        onClick={() => setPnlMode('month')}
                        className={`px-3 py-1 rounded-md font-medium ${
                          pnlMode === 'month'
                            ? 'bg-white dark:bg-slate-900 text-indigo-700 dark:text-indigo-300 shadow-xs'
                            : 'text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white'
                        }`}
                      >
                        Single Month
                      </button>
                    </div>
                  </div>

                  {pnlMode === 'fy' ? (
                    <div>
                      <label className="block text-[11px] font-medium text-slate-600 dark:text-slate-400 mb-1">
                        Financial Year
                      </label>
                      <select
                        value={effectiveFy}
                        onChange={(e) => setSelectedFy(e.target.value)}
                        aria-label="Financial Year"
                        className="px-3 py-1.5 text-sm border border-slate-300 dark:border-slate-700 rounded-lg bg-white dark:bg-slate-800 text-slate-900 dark:text-slate-100"
                      >
                        {periods.financialYears.map((fy) => (
                          <option key={fy} value={fy}>
                            {formatFinancialYearLabel(fy)}
                          </option>
                        ))}
                      </select>
                    </div>
                  ) : (
                    <div>
                      <label className="block text-[11px] font-medium text-slate-600 dark:text-slate-400 mb-1">
                        Month
                      </label>
                      <select
                        value={effectivePnlMonth}
                        onChange={(e) => setSelectedPnlMonth(e.target.value)}
                        aria-label="P&L Month"
                        className="px-3 py-1.5 text-sm border border-slate-300 dark:border-slate-700 rounded-lg bg-white dark:bg-slate-800 text-slate-900 dark:text-slate-100"
                      >
                        {periods.months.map((m) => (
                          <option key={m} value={m}>
                            {formatMonthLabel(m)}
                          </option>
                        ))}
                      </select>
                    </div>
                  )}
                </div>

                {!pnlReport.hasData ? (
                  <div className="border border-dashed border-slate-200 dark:border-slate-700 rounded-xl overflow-hidden">
                    <EmptyState
                      icon={<TrendingUp className="w-5 h-5" />}
                      title={`No P&L data for ${pnlReport.periodLabel}`}
                      description="There are no non-Quote jobs or purchase bills recorded in this period."
                      actionLabel={pnlMode === 'month' ? 'View Full Financial Year' : 'Refresh Data'}
                      onAction={() => {
                        if (pnlMode === 'month') setPnlMode('fy');
                        else void loadData();
                      }}
                    />
                  </div>
                ) : (
                  <>
                    {/* Summary Cards */}
                    <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                      <div className="p-3.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800/70">
                        <div className="text-[11px] font-medium text-slate-500 dark:text-slate-400">
                          Sales (Before GST)
                        </div>
                        <div className="text-lg font-bold font-mono text-slate-900 dark:text-slate-100 mt-1">
                          {formatINR(pnlReport.totalSalesBeforeGst)}
                        </div>
                        <div className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5">
                          {pnlReport.totalJobs} non-Quote job(s)
                        </div>
                      </div>

                      <div className="p-3.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800/70">
                        <div className="text-[11px] font-medium text-slate-500 dark:text-slate-400">
                          Purchases (Before GST)
                        </div>
                        <div className="text-lg font-bold font-mono text-slate-900 dark:text-slate-100 mt-1">
                          {formatINR(pnlReport.totalPurchasesBeforeGst)}
                        </div>
                        <div className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5">
                          {pnlReport.totalPurchases} purchase bill(s)
                        </div>
                      </div>

                      <div className="p-3.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800/70">
                        <div className="text-[11px] font-medium text-slate-500 dark:text-slate-400">Gross Profit</div>
                        <div
                          className={`text-lg font-bold font-mono mt-1 ${
                            pnlReport.totalGrossProfit >= 0 ? 'text-emerald-700 dark:text-emerald-400' : 'text-red-700 dark:text-red-400'
                          }`}
                        >
                          {formatINR(pnlReport.totalGrossProfit)}
                        </div>
                        <div className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5">
                          {pnlReport.periodLabel}
                        </div>
                      </div>
                    </div>

                    {/* Month-by-Month Table (horizontal scroll inside table only) */}
                    <div className="border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden">
                      <div className="overflow-x-auto">
                        <table className="w-full min-w-[600px] text-left text-xs">
                          <thead className="bg-slate-50 dark:bg-slate-800/80 border-b border-slate-200 dark:border-slate-800 text-slate-600 dark:text-slate-300 uppercase">
                            <tr>
                              <th className="px-4 py-3 whitespace-nowrap">Month</th>
                              <th className="px-4 py-3 text-right whitespace-nowrap">Jobs</th>
                              <th className="px-4 py-3 text-right whitespace-nowrap">
                                Sales (Before GST)
                              </th>
                              <th className="px-4 py-3 text-right whitespace-nowrap">Bills</th>
                              <th className="px-4 py-3 text-right whitespace-nowrap">
                                Purchases (Before GST)
                              </th>
                              <th className="px-4 py-3 text-right whitespace-nowrap">
                                Gross Profit
                              </th>
                            </tr>
                          </thead>
                          <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                            {pnlReport.rows.map((r) => (
                              <tr key={r.month} className="hover:bg-slate-50 dark:hover:bg-slate-800/60">
                                <td className="px-4 py-2.5 font-medium text-slate-900 dark:text-slate-100 whitespace-nowrap">
                                  {r.label}
                                </td>
                                <td className="px-4 py-2.5 text-right font-mono text-slate-600 dark:text-slate-300">
                                  {r.jobCount}
                                </td>
                                <td className="px-4 py-2.5 text-right font-mono text-slate-900 dark:text-slate-100 whitespace-nowrap">
                                  {formatINR(r.salesBeforeGst)}
                                </td>
                                <td className="px-4 py-2.5 text-right font-mono text-slate-600 dark:text-slate-300">
                                  {r.purchaseCount}
                                </td>
                                <td className="px-4 py-2.5 text-right font-mono text-slate-900 dark:text-slate-100 whitespace-nowrap">
                                  {formatINR(r.purchasesBeforeGst)}
                                </td>
                                <td
                                  className={`px-4 py-2.5 text-right font-mono font-semibold whitespace-nowrap ${
                                    r.grossProfit >= 0 ? 'text-emerald-700 dark:text-emerald-400' : 'text-red-700 dark:text-red-400'
                                  }`}
                                >
                                  {formatINR(r.grossProfit)}
                                </td>
                              </tr>
                            ))}
                          </tbody>
                          <tfoot className="bg-slate-50 dark:bg-slate-800/80 border-t-2 border-slate-300 dark:border-slate-700 font-bold text-slate-900 dark:text-slate-100">
                            <tr>
                              <td className="px-4 py-3 whitespace-nowrap">Total</td>
                              <td className="px-4 py-3 text-right font-mono">
                                {pnlReport.totalJobs}
                              </td>
                              <td className="px-4 py-3 text-right font-mono whitespace-nowrap">
                                {formatINR(pnlReport.totalSalesBeforeGst)}
                              </td>
                              <td className="px-4 py-3 text-right font-mono">
                                {pnlReport.totalPurchases}
                              </td>
                              <td className="px-4 py-3 text-right font-mono whitespace-nowrap">
                                {formatINR(pnlReport.totalPurchasesBeforeGst)}
                              </td>
                              <td
                                className={`px-4 py-3 text-right font-mono whitespace-nowrap ${
                                  pnlReport.totalGrossProfit >= 0
                                    ? 'text-emerald-700 dark:text-emerald-400'
                                    : 'text-red-700 dark:text-red-400'
                                }`}
                              >
                                {formatINR(pnlReport.totalGrossProfit)}
                              </td>
                            </tr>
                          </tfoot>
                        </table>
                      </div>
                    </div>
                  </>
                )}
              </div>
            </div>
          )}

          {/* 2. GST SUMMARY */}
          {activeTab === 'gst' && (
            <div className="space-y-4">
              <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-4 sm:p-5 space-y-4">
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div className="space-y-1.5 max-w-2xl">
                    <div className="flex flex-wrap items-center gap-2">
                      <h3 className="text-base font-bold text-slate-900 dark:text-slate-100">GST Summary</h3>
                      <span className="px-2.5 py-0.5 rounded-full text-[11px] font-semibold bg-amber-100 text-amber-900 border border-amber-300 dark:bg-amber-950/70 dark:text-amber-200 dark:border-amber-800">
                        Summary for reference, not a GST return
                      </span>
                    </div>
                    <p className="text-xs text-slate-600 dark:text-slate-300 leading-relaxed">
                      <strong>How this is calculated:</strong> Adds up GST from active jobs in the
                      selected month (excluding <strong>Quote</strong> jobs). Jobs with Place of
                      Supply matching your business state (
                      {gstReport.ownStateCode
                        ? getStateName(gstReport.ownStateCode)
                        : 'State Code not set — defaulting to intra-state'}
                      ) are split equally into <strong>CGST</strong> and <strong>SGST</strong>;
                      other states are counted as <strong>IGST</strong>. Subtracts GST paid on
                      active purchase bills to show the net difference. Soft-deleted records are
                      excluded.
                    </p>
                  </div>

                  <button
                    type="button"
                    disabled={exporting}
                    onClick={() => void handleExport('gst')}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-slate-700 dark:text-slate-200 bg-white dark:bg-slate-800 border border-slate-300 dark:border-slate-700 rounded-lg hover:bg-slate-50 dark:hover:bg-slate-700 disabled:opacity-50 shrink-0"
                  >
                    <Download className="w-3.5 h-3.5" />
                    <FileSpreadsheet className="w-3.5 h-3.5 text-emerald-700 dark:text-emerald-400" />
                    Export Excel
                  </button>
                </div>

                {/* Month Picker */}
                <div className="flex flex-wrap items-end gap-3 pt-2 border-t border-slate-100 dark:border-slate-800">
                  <div>
                    <label className="block text-[11px] font-medium text-slate-600 dark:text-slate-400 mb-1">
                      Month
                    </label>
                    <select
                      value={effectiveGstMonth}
                      onChange={(e) => setSelectedGstMonth(e.target.value)}
                      aria-label="GST Month"
                      className="px-3 py-1.5 text-sm border border-slate-300 dark:border-slate-700 rounded-lg bg-white dark:bg-slate-800 text-slate-900 dark:text-slate-100"
                    >
                      {periods.months.map((m) => (
                        <option key={m} value={m}>
                          {formatMonthLabel(m)}
                        </option>
                      ))}
                    </select>
                  </div>
                </div>

                {!gstReport.hasData ? (
                  <div className="border border-dashed border-slate-200 dark:border-slate-700 rounded-xl overflow-hidden">
                    <EmptyState
                      icon={<IndianRupee className="w-5 h-5" />}
                      title={`No GST data for ${gstReport.monthLabel}`}
                      description="There are no non-Quote jobs or purchase bills in this month."
                      actionLabel="Refresh Data"
                      onAction={() => void loadData()}
                    />
                  </div>
                ) : (
                  <>
                    <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
                      <div className="p-3.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800/70">
                        <div className="text-[11px] font-medium text-slate-500 dark:text-slate-400">
                          CGST Collected
                        </div>
                        <div className="text-lg font-bold font-mono text-slate-900 dark:text-slate-100 mt-1">
                          {formatINR(gstReport.cgstCollected)}
                        </div>
                      </div>
                      <div className="p-3.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800/70">
                        <div className="text-[11px] font-medium text-slate-500 dark:text-slate-400">
                          SGST Collected
                        </div>
                        <div className="text-lg font-bold font-mono text-slate-900 dark:text-slate-100 mt-1">
                          {formatINR(gstReport.sgstCollected)}
                        </div>
                      </div>
                      <div className="p-3.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800/70">
                        <div className="text-[11px] font-medium text-slate-500 dark:text-slate-400">
                          IGST Collected
                        </div>
                        <div className="text-lg font-bold font-mono text-slate-900 dark:text-slate-100 mt-1">
                          {formatINR(gstReport.igstCollected)}
                        </div>
                      </div>
                      <div className="p-3.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800/70">
                        <div className="text-[11px] font-medium text-slate-500 dark:text-slate-400">
                          Net GST Difference
                        </div>
                        <div
                          className={`text-lg font-bold font-mono mt-1 ${
                            gstReport.netGstDifference >= 0 ? 'text-indigo-700 dark:text-indigo-400' : 'text-emerald-700 dark:text-emerald-400'
                          }`}
                        >
                          {formatINR(gstReport.netGstDifference)}
                        </div>
                        <div className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5">
                          {gstReport.netGstDifference >= 0
                            ? 'Output GST exceeds Input GST'
                            : 'Input GST exceeds Output GST'}
                        </div>
                      </div>
                    </div>

                    <div className="border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden">
                      <div className="overflow-x-auto">
                        <table className="w-full min-w-[540px] text-left text-xs">
                          <thead className="bg-slate-50 dark:bg-slate-800/80 border-b border-slate-200 dark:border-slate-800 text-slate-600 dark:text-slate-300 uppercase">
                            <tr>
                              <th className="px-4 py-3 whitespace-nowrap">Particulars</th>
                              <th className="px-4 py-3 whitespace-nowrap">Details</th>
                              <th className="px-4 py-3 text-right whitespace-nowrap">Amount</th>
                            </tr>
                          </thead>
                          <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                            <tr className="hover:bg-slate-50 dark:hover:bg-slate-800/60">
                              <td className="px-4 py-2.5 font-medium text-slate-900 dark:text-slate-100">
                                Taxable Sales (Before GST)
                              </td>
                              <td className="px-4 py-2.5 text-slate-500 dark:text-slate-400">
                                {gstReport.jobCount} active non-Quote job(s)
                              </td>
                              <td className="px-4 py-2.5 text-right font-mono text-slate-900 dark:text-slate-100 whitespace-nowrap">
                                {formatINR(gstReport.salesBeforeGst)}
                              </td>
                            </tr>
                            <tr className="hover:bg-slate-50 dark:hover:bg-slate-800/60">
                              <td className="px-4 py-2.5 font-medium text-slate-900 dark:text-slate-100">
                                CGST Collected on Sales
                              </td>
                              <td className="px-4 py-2.5 text-slate-500 dark:text-slate-400">Intra-state (50% of GST)</td>
                              <td className="px-4 py-2.5 text-right font-mono text-slate-900 dark:text-slate-100 whitespace-nowrap">
                                {formatINR(gstReport.cgstCollected)}
                              </td>
                            </tr>
                            <tr className="hover:bg-slate-50 dark:hover:bg-slate-800/60">
                              <td className="px-4 py-2.5 font-medium text-slate-900 dark:text-slate-100">
                                SGST Collected on Sales
                              </td>
                              <td className="px-4 py-2.5 text-slate-500 dark:text-slate-400">Intra-state (50% of GST)</td>
                              <td className="px-4 py-2.5 text-right font-mono text-slate-900 dark:text-slate-100 whitespace-nowrap">
                                {formatINR(gstReport.sgstCollected)}
                              </td>
                            </tr>
                            <tr className="hover:bg-slate-50 dark:hover:bg-slate-800/60">
                              <td className="px-4 py-2.5 font-medium text-slate-900 dark:text-slate-100">
                                IGST Collected on Sales
                              </td>
                              <td className="px-4 py-2.5 text-slate-500 dark:text-slate-400">Inter-state supplies</td>
                              <td className="px-4 py-2.5 text-right font-mono text-slate-900 dark:text-slate-100 whitespace-nowrap">
                                {formatINR(gstReport.igstCollected)}
                              </td>
                            </tr>
                            <tr className="bg-slate-50 dark:bg-slate-800/60 font-semibold text-slate-900 dark:text-slate-100">
                              <td className="px-4 py-2.5">Total GST Collected on Sales</td>
                              <td className="px-4 py-2.5 text-slate-500 dark:text-slate-400 font-normal">
                                CGST + SGST + IGST
                              </td>
                              <td className="px-4 py-2.5 text-right font-mono whitespace-nowrap">
                                {formatINR(gstReport.totalGstCollected)}
                              </td>
                            </tr>
                            <tr className="hover:bg-slate-50 dark:hover:bg-slate-800/60">
                              <td className="px-4 py-2.5 font-medium text-slate-900 dark:text-slate-100">
                                Taxable Purchases (Before GST)
                              </td>
                              <td className="px-4 py-2.5 text-slate-500 dark:text-slate-400">
                                {gstReport.purchaseCount} active purchase bill(s)
                              </td>
                              <td className="px-4 py-2.5 text-right font-mono text-slate-900 dark:text-slate-100 whitespace-nowrap">
                                {formatINR(gstReport.purchasesBeforeGst)}
                              </td>
                            </tr>
                            <tr className="hover:bg-slate-50 dark:hover:bg-slate-800/60">
                              <td className="px-4 py-2.5 font-medium text-slate-900 dark:text-slate-100">
                                GST Paid on Purchases
                              </td>
                              <td className="px-4 py-2.5 text-slate-500 dark:text-slate-400">
                                Input GST on active bills
                              </td>
                              <td className="px-4 py-2.5 text-right font-mono text-slate-900 dark:text-slate-100 whitespace-nowrap">
                                {formatINR(gstReport.gstPaidOnPurchases)}
                              </td>
                            </tr>
                          </tbody>
                          <tfoot className="bg-slate-50 dark:bg-slate-800/80 border-t-2 border-slate-300 dark:border-slate-700 font-bold text-slate-900 dark:text-slate-100">
                            <tr>
                              <td className="px-4 py-3">Net Difference (Collected − Paid)</td>
                              <td className="px-4 py-3 font-normal text-amber-800 dark:text-amber-300">
                                Summary for reference, not a GST return
                              </td>
                              <td
                                className={`px-4 py-3 text-right font-mono whitespace-nowrap ${
                                  gstReport.netGstDifference >= 0
                                    ? 'text-indigo-700 dark:text-indigo-400'
                                    : 'text-emerald-700 dark:text-emerald-400'
                                }`}
                              >
                                {formatINR(gstReport.netGstDifference)}
                              </td>
                            </tr>
                          </tfoot>
                        </table>
                      </div>
                    </div>
                  </>
                )}
              </div>
            </div>
          )}

          {/* 3. CUSTOMER RECEIVABLES AGEING */}
          {activeTab === 'receivables' && (
            <div className="space-y-4">
              <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-4 sm:p-5 space-y-4">
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div className="space-y-1 max-w-2xl">
                    <h3 className="text-base font-bold text-slate-900 dark:text-slate-100">
                      Customer Receivables Ageing
                    </h3>
                    <p className="text-xs text-slate-600 dark:text-slate-300 leading-relaxed">
                      <strong>How this is calculated:</strong> Sums unpaid balances (Job Total minus
                      Receipts) for active jobs per customer, excluding <strong>Quote</strong> jobs.
                      Days are counted from each job&apos;s Delivery Date (or Job Date if delivery
                      date is blank) up to today ({formatDDMMYYYY(receivablesReport.asOfDate)}).
                      Soft-deleted records are excluded. Click any customer to open their Customer
                      360 page.
                    </p>
                  </div>

                  <button
                    type="button"
                    disabled={exporting}
                    onClick={() => void handleExport('receivables')}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-slate-700 dark:text-slate-200 bg-white dark:bg-slate-800 border border-slate-300 dark:border-slate-700 rounded-lg hover:bg-slate-50 dark:hover:bg-slate-700 disabled:opacity-50 shrink-0"
                  >
                    <Download className="w-3.5 h-3.5" />
                    <FileSpreadsheet className="w-3.5 h-3.5 text-emerald-700 dark:text-emerald-400" />
                    Export Excel
                  </button>
                </div>

                {receivablesReport.rows.length === 0 ? (
                  <div className="border border-dashed border-slate-200 dark:border-slate-700 rounded-xl overflow-hidden">
                    <EmptyState
                      icon={<Clock className="w-5 h-5" />}
                      title="No pending customer receivables"
                      description={`All active non-Quote jobs are fully paid as on ${formatDDMMYYYY(receivablesReport.asOfDate)}.`}
                      actionLabel="Refresh Data"
                      onAction={() => void loadData()}
                    />
                  </div>
                ) : (
                  <div className="border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden">
                    <div className="overflow-x-auto">
                      <table className="w-full min-w-[680px] text-left text-xs">
                        <thead className="bg-slate-50 dark:bg-slate-800/80 border-b border-slate-200 dark:border-slate-800 text-slate-600 dark:text-slate-300 uppercase">
                          <tr>
                            <th className="px-4 py-3 whitespace-nowrap">Customer</th>
                            <th className="px-4 py-3 text-right whitespace-nowrap">Jobs</th>
                            <th className="px-4 py-3 text-right whitespace-nowrap">0–30 Days</th>
                            <th className="px-4 py-3 text-right whitespace-nowrap">31–60 Days</th>
                            <th className="px-4 py-3 text-right whitespace-nowrap">61–90 Days</th>
                            <th className="px-4 py-3 text-right whitespace-nowrap">90+ Days</th>
                            <th className="px-4 py-3 text-right whitespace-nowrap">Total Due</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                          {receivablesReport.rows.map((r) => (
                            <tr key={r.customerId} className="hover:bg-slate-50 dark:hover:bg-slate-800/60">
                              <td className="px-4 py-2.5 whitespace-nowrap">
                                <button
                                  type="button"
                                  onClick={() => onOpenCustomer360(r.customerId)}
                                  className="font-semibold text-indigo-700 dark:text-indigo-300 hover:underline text-left"
                                >
                                  {r.customerName}
                                </button>
                              </td>
                              <td className="px-4 py-2.5 text-right font-mono text-slate-600 dark:text-slate-300">
                                {r.unpaidJobCount}
                              </td>
                              <td className="px-4 py-2.5 text-right font-mono text-slate-800 dark:text-slate-200 whitespace-nowrap">
                                {formatINR(r.bucket0to30)}
                              </td>
                              <td className="px-4 py-2.5 text-right font-mono text-slate-800 dark:text-slate-200 whitespace-nowrap">
                                {formatINR(r.bucket31to60)}
                              </td>
                              <td className="px-4 py-2.5 text-right font-mono text-amber-700 dark:text-amber-400 whitespace-nowrap">
                                {formatINR(r.bucket61to90)}
                              </td>
                              <td className="px-4 py-2.5 text-right font-mono text-rose-700 dark:text-rose-400 whitespace-nowrap">
                                {formatINR(r.bucket90Plus)}
                              </td>
                              <td className="px-4 py-2.5 text-right font-mono font-bold text-slate-900 dark:text-slate-100 whitespace-nowrap">
                                {formatINR(r.totalDue)}
                              </td>
                            </tr>
                          ))}
                        </tbody>
                        <tfoot className="bg-slate-50 dark:bg-slate-800/80 border-t-2 border-slate-300 dark:border-slate-700 font-bold text-slate-900 dark:text-slate-100">
                          <tr>
                            <td className="px-4 py-3 whitespace-nowrap">Total</td>
                            <td className="px-4 py-3 text-right font-mono">
                              {receivablesReport.rows.reduce((s, r) => s + r.unpaidJobCount, 0)}
                            </td>
                            <td className="px-4 py-3 text-right font-mono whitespace-nowrap">
                              {formatINR(receivablesReport.totals.bucket0to30)}
                            </td>
                            <td className="px-4 py-3 text-right font-mono whitespace-nowrap">
                              {formatINR(receivablesReport.totals.bucket31to60)}
                            </td>
                            <td className="px-4 py-3 text-right font-mono text-amber-700 dark:text-amber-400 whitespace-nowrap">
                              {formatINR(receivablesReport.totals.bucket61to90)}
                            </td>
                            <td className="px-4 py-3 text-right font-mono text-rose-700 dark:text-rose-400 whitespace-nowrap">
                              {formatINR(receivablesReport.totals.bucket90Plus)}
                            </td>
                            <td className="px-4 py-3 text-right font-mono whitespace-nowrap">
                              {formatINR(receivablesReport.totals.totalDue)}
                            </td>
                          </tr>
                        </tfoot>
                      </table>
                    </div>
                  </div>
                )}
              </div>
            </div>
          )}

          {/* 4. VENDOR PAYABLES AGEING */}
          {activeTab === 'payables' && (
            <div className="space-y-4">
              <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-4 sm:p-5 space-y-4">
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div className="space-y-1 max-w-2xl">
                    <h3 className="text-base font-bold text-slate-900 dark:text-slate-100">
                      Vendor Payables Ageing
                    </h3>
                    <p className="text-xs text-slate-600 dark:text-slate-300 leading-relaxed">
                      <strong>How this is calculated:</strong> Sums remaining balances on active
                      purchase bills marked <strong>Unpaid</strong> (Bill Total minus payments
                      linked to that bill). Days are counted from each bill&apos;s date up to today
                      ({formatDDMMYYYY(payablesReport.asOfDate)}). Opening balances and unlinked
                      &ldquo;On Account&rdquo; payments are not aged by bill. Soft-deleted records
                      are excluded. Click any vendor to open their record.
                    </p>
                  </div>

                  <button
                    type="button"
                    disabled={exporting}
                    onClick={() => void handleExport('payables')}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-slate-700 dark:text-slate-200 bg-white dark:bg-slate-800 border border-slate-300 dark:border-slate-700 rounded-lg hover:bg-slate-50 dark:hover:bg-slate-700 disabled:opacity-50 shrink-0"
                  >
                    <Download className="w-3.5 h-3.5" />
                    <FileSpreadsheet className="w-3.5 h-3.5 text-emerald-700 dark:text-emerald-400" />
                    Export Excel
                  </button>
                </div>

                {payablesReport.rows.length === 0 ? (
                  <div className="border border-dashed border-slate-200 dark:border-slate-700 rounded-xl overflow-hidden">
                    <EmptyState
                      icon={<BarChart3 className="w-5 h-5" />}
                      title="No unpaid vendor purchase bills"
                      description={`All active purchase bills are marked Paid as on ${formatDDMMYYYY(payablesReport.asOfDate)}.`}
                      actionLabel="Refresh Data"
                      onAction={() => void loadData()}
                    />
                  </div>
                ) : (
                  <div className="border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden">
                    <div className="overflow-x-auto">
                      <table className="w-full min-w-[680px] text-left text-xs">
                        <thead className="bg-slate-50 dark:bg-slate-800/80 border-b border-slate-200 dark:border-slate-800 text-slate-600 dark:text-slate-300 uppercase">
                          <tr>
                            <th className="px-4 py-3 whitespace-nowrap">Vendor</th>
                            <th className="px-4 py-3 text-right whitespace-nowrap">Bills</th>
                            <th className="px-4 py-3 text-right whitespace-nowrap">0–30 Days</th>
                            <th className="px-4 py-3 text-right whitespace-nowrap">31–60 Days</th>
                            <th className="px-4 py-3 text-right whitespace-nowrap">61–90 Days</th>
                            <th className="px-4 py-3 text-right whitespace-nowrap">90+ Days</th>
                            <th className="px-4 py-3 text-right whitespace-nowrap">Total Due</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                          {payablesReport.rows.map((r) => (
                            <tr key={r.vendorId} className="hover:bg-slate-50 dark:hover:bg-slate-800/60">
                              <td className="px-4 py-2.5 whitespace-nowrap">
                                <button
                                  type="button"
                                  onClick={() => onOpenVendor(r.vendorId)}
                                  className="font-semibold text-indigo-700 dark:text-indigo-300 hover:underline text-left"
                                >
                                  {r.vendorName}
                                </button>
                              </td>
                              <td className="px-4 py-2.5 text-right font-mono text-slate-600 dark:text-slate-300">
                                {r.unpaidBillCount}
                              </td>
                              <td className="px-4 py-2.5 text-right font-mono text-slate-800 dark:text-slate-200 whitespace-nowrap">
                                {formatINR(r.bucket0to30)}
                              </td>
                              <td className="px-4 py-2.5 text-right font-mono text-slate-800 dark:text-slate-200 whitespace-nowrap">
                                {formatINR(r.bucket31to60)}
                              </td>
                              <td className="px-4 py-2.5 text-right font-mono text-amber-700 dark:text-amber-400 whitespace-nowrap">
                                {formatINR(r.bucket61to90)}
                              </td>
                              <td className="px-4 py-2.5 text-right font-mono text-rose-700 dark:text-rose-400 whitespace-nowrap">
                                {formatINR(r.bucket90Plus)}
                              </td>
                              <td className="px-4 py-2.5 text-right font-mono font-bold text-slate-900 dark:text-slate-100 whitespace-nowrap">
                                {formatINR(r.totalDue)}
                              </td>
                            </tr>
                          ))}
                        </tbody>
                        <tfoot className="bg-slate-50 dark:bg-slate-800/80 border-t-2 border-slate-300 dark:border-slate-700 font-bold text-slate-900 dark:text-slate-100">
                          <tr>
                            <td className="px-4 py-3 whitespace-nowrap">Total</td>
                            <td className="px-4 py-3 text-right font-mono">
                              {payablesReport.rows.reduce((s, r) => s + r.unpaidBillCount, 0)}
                            </td>
                            <td className="px-4 py-3 text-right font-mono whitespace-nowrap">
                              {formatINR(payablesReport.totals.bucket0to30)}
                            </td>
                            <td className="px-4 py-3 text-right font-mono whitespace-nowrap">
                              {formatINR(payablesReport.totals.bucket31to60)}
                            </td>
                            <td className="px-4 py-3 text-right font-mono text-amber-700 dark:text-amber-400 whitespace-nowrap">
                              {formatINR(payablesReport.totals.bucket61to90)}
                            </td>
                            <td className="px-4 py-3 text-right font-mono text-rose-700 dark:text-rose-400 whitespace-nowrap">
                              {formatINR(payablesReport.totals.bucket90Plus)}
                            </td>
                            <td className="px-4 py-3 text-right font-mono whitespace-nowrap">
                              {formatINR(payablesReport.totals.totalDue)}
                            </td>
                          </tr>
                        </tfoot>
                      </table>
                    </div>
                  </div>
                )}
              </div>
            </div>
          )}
        </>
      )}
    </div>
  );
}
