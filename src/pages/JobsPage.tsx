import { useEffect, useMemo, useState } from 'react';
import {
  Briefcase,
  Columns3,
  Download,
  GripVertical,
  History,
  Pencil,
  Plus,
  RotateCcw,
  Search,
  Table2,
  Trash2,
} from 'lucide-react';
import { ConfirmDialog, useConfirmDialog } from '../components/ConfirmDialog.tsx';
import { EmptyState } from '../components/EmptyState.tsx';
import { JobFormModal } from '../components/JobFormModal.tsx';
import { KanbanSkeleton, TableSkeleton } from '../components/Skeleton.tsx';
import { StatusBadge } from '../components/StatusBadge.tsx';
import { useToast } from '../components/ToastProvider.tsx';
import type { Customer, JobOrder, UserRole } from '../types.ts';
import { apiFetch } from '../utils/api.ts';
import { formatDDMMYYYY, formatINR, todayISO } from '../utils/format.ts';
import {
  computeJobsTotals,
  DATE_PRESETS,
  detectDatePreset,
  filterJobs,
  getDatePresetRange,
  type JobDateField,
} from '../utils/listFilters.ts';
import { JOB_STATUS_STYLES } from '../utils/statusStyles.ts';

const JOB_STATUSES = ['Quote', 'In Production', 'Ready', 'Delivered', 'Paid'] as const;
type JobStatus = (typeof JOB_STATUSES)[number];
type ViewMode = 'kanban' | 'table';

function getCutoffDateISO(daysAgo: number): string {
  const d = new Date(`${todayISO()}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() - daysAgo);
  return d.toISOString().slice(0, 10);
}

export function JobsPage({
  role,
  username,
  onOpenHistory,
  onOpenJobDetail,
  openJobId,
  onOpenedJob,
  refreshTick = 0,
}: {
  role: UserRole;
  username: string;
  onOpenHistory: (table: string, id: number, label: string) => void;
  onOpenJobDetail: (jobId: number) => void;
  openJobId?: number | null;
  onOpenedJob?: () => void;
  refreshTick?: number;
}) {
  const storageKey = `murugan_crm_jobs_view_${username.trim().toLowerCase()}`;

  const [viewMode, setViewMode] = useState<ViewMode>(() => {
    try {
      const saved = localStorage.getItem(storageKey);
      return saved === 'table' || saved === 'kanban' ? saved : 'kanban';
    } catch {
      return 'kanban';
    }
  });

  const [rows, setRows] = useState<JobOrder[]>([]);
  const [customers, setCustomers] = useState<Customer[]>([]);
  const [loading, setLoading] = useState(true);
  const [dataLoaded, setDataLoaded] = useState(false);
  const [search, setSearch] = useState('');
  const [dateField, setDateField] = useState<JobDateField>('job_date');
  const [fromDate, setFromDate] = useState('');
  const [toDate, setToDate] = useState('');
  const [statusFilter, setStatusFilter] = useState('all');
  const [hideQuotes, setHideQuotes] = useState(false);
  const [exporting, setExporting] = useState(false);
  const [showAllCompleted, setShowAllCompleted] = useState(false);
  const [recentlyMovedIds, setRecentlyMovedIds] = useState<number[]>([]);

  const [draggingJobId, setDraggingJobId] = useState<number | null>(null);
  const [dragOverStatus, setDragOverStatus] = useState<JobStatus | null>(null);
  const [isDesktop, setIsDesktop] = useState(() =>
    typeof window !== 'undefined' ? window.matchMedia('(min-width: 768px)').matches : true
  );

  const [modalOpen, setModalOpen] = useState(false);
  const [editJob, setEditJob] = useState<JobOrder | null>(null);
  const { showSuccess, showError } = useToast();
  const { confirmProps, requestConfirm } = useConfirmDialog();

  useEffect(() => {
    try {
      const saved = localStorage.getItem(storageKey);
      setViewMode(saved === 'table' || saved === 'kanban' ? saved : 'kanban');
    } catch {
      setViewMode('kanban');
    }
  }, [storageKey]);

  useEffect(() => {
    const mq = window.matchMedia('(min-width: 768px)');
    const onChange = () => setIsDesktop(mq.matches);
    onChange();
    mq.addEventListener('change', onChange);
    return () => mq.removeEventListener('change', onChange);
  }, []);

  const setAndRememberView = (mode: ViewMode) => {
    setViewMode(mode);
    try {
      localStorage.setItem(storageKey, mode);
    } catch {
      // ignore storage errors
    }
  };

  const load = async () => {
    if (!dataLoaded) setLoading(true);
    try {
      const [j, c] = await Promise.all([
        apiFetch<JobOrder[]>('/api/jobs'),
        apiFetch<Customer[]>('/api/customers'),
      ]);
      setRows(j);
      setCustomers(c);
      setDataLoaded(true);
    } catch (err: any) {
      showError(`Failed to load job orders: ${err?.message || 'Error'}`);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [refreshTick]);

  const openCreate = () => {
    setEditJob(null);
    setModalOpen(true);
  };

  const openEdit = (j: JobOrder) => {
    setEditJob(j);
    setModalOpen(true);
  };

  useEffect(() => {
    if (!openJobId || rows.length === 0) return;
    const match = rows.find((j) => j.id === openJobId);
    if (match) {
      openEdit(match);
      onOpenedJob?.();
    }
  }, [openJobId, rows]);

  const handleDelete = (j: JobOrder) => {
    requestConfirm({
      title: 'Delete Job Order?',
      message: `Are you sure you want to move job "${j.job_no}" (${j.customer_name || 'Customer'}) to Trash? Admin can restore it later.`,
      confirmLabel: 'Move to Trash',
      tone: 'danger',
      onConfirm: async () => {
        try {
          await apiFetch(`/api/jobs/${j.id}`, { method: 'DELETE' });
          showSuccess(`Job ${j.job_no} moved to Trash`);
          await load();
        } catch (err: any) {
          showError(`Failed to delete: ${err?.message || 'Error'}`);
        }
      },
    });
  };

  const handleStatusChange = async (job: JobOrder, nextStatus: JobStatus) => {
    if (job.status === nextStatus) return;
    const prevRows = rows;

    setRows((cur) => cur.map((r) => (r.id === job.id ? { ...r, status: nextStatus } : r)));
    if (nextStatus === 'Delivered' || nextStatus === 'Paid') {
      setRecentlyMovedIds((prev) => (prev.includes(job.id) ? prev : [...prev, job.id]));
    }

    try {
      await apiFetch(`/api/jobs/${job.id}`, {
        method: 'PUT',
        body: JSON.stringify({ status: nextStatus }),
      });
      showSuccess(`${job.job_no} moved to ${nextStatus}`);
      await load();
    } catch (err: any) {
      setRows(prevRows);
      showError(`Failed to save: ${err?.message || 'Could not update job status'}`);
    }
  };

  const today = todayISO();
  const activePreset = useMemo(
    () => detectDatePreset(fromDate, toDate, today),
    [fromDate, toDate, today]
  );

  const hasActiveFilters = Boolean(
    search.trim() ||
      fromDate ||
      toDate ||
      dateField !== 'job_date' ||
      statusFilter !== 'all' ||
      hideQuotes
  );

  const clearFilters = () => {
    setSearch('');
    setDateField('job_date');
    setFromDate('');
    setToDate('');
    setStatusFilter('all');
    setHideQuotes(false);
  };

  const filtered = useMemo(
    () =>
      filterJobs(
        rows,
        {
          search,
          dateField,
          fromDate,
          toDate,
          status: statusFilter,
          hideQuotes,
        },
        dataLoaded ? customers : undefined
      ),
    [rows, search, dateField, fromDate, toDate, statusFilter, hideQuotes, dataLoaded, customers]
  );

  const totals = useMemo(() => computeJobsTotals(filtered), [filtered]);

  const handleExportCsv = async () => {
    setExporting(true);
    try {
      const { exportFilteredJobsCsv } = await import('../utils/listExport.ts');
      exportFilteredJobsCsv(filtered);
      showSuccess('Filtered jobs CSV exported');
    } catch (err: any) {
      showError(`Failed to export CSV: ${err?.message || 'Error'}`);
    } finally {
      setExporting(false);
    }
  };

  const handleExportExcel = async () => {
    setExporting(true);
    try {
      const { exportFilteredJobsExcel } = await import('../utils/listExport.ts');
      await exportFilteredJobsExcel(filtered);
      showSuccess('Filtered jobs Excel exported');
    } catch (err: any) {
      showError(`Failed to export Excel: ${err?.message || 'Error'}`);
    } finally {
      setExporting(false);
    }
  };

  const cutoff60 = useMemo(() => getCutoffDateISO(60), []);
  const apply60DayCutoff =
    !showAllCompleted &&
    !fromDate &&
    !toDate &&
    statusFilter !== 'Delivered' &&
    statusFilter !== 'Paid';

  const hiddenOldCompletedCount = useMemo(() => {
    if (!apply60DayCutoff) return 0;
    return filtered.filter(
      (j) =>
        (j.status === 'Delivered' || j.status === 'Paid') &&
        (j.delivery_date || j.job_date) < cutoff60 &&
        !recentlyMovedIds.includes(j.id)
    ).length;
  }, [filtered, apply60DayCutoff, cutoff60, recentlyMovedIds]);

  return (
    <div className="space-y-4">
      {/* Top Action Bar */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-2 flex-1 min-w-0">
          <div className="relative flex-1 min-w-[200px] max-w-xs">
            <Search className="w-4 h-4 text-slate-400 absolute left-3 top-2.5" />
            <input
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search job no, customer, paper..."
              className="w-full pl-9 pr-3 py-1.5 text-sm bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 border border-slate-300 dark:border-slate-700 rounded-lg"
            />
          </div>

          {/* Kanban / Table View Toggle */}
          <div className="inline-flex rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 p-0.5 shrink-0">
            <button
              type="button"
              onClick={() => setAndRememberView('kanban')}
              className={`inline-flex items-center gap-1.5 px-2.5 py-1 text-xs font-medium rounded-md transition-colors ${
                viewMode === 'kanban'
                  ? 'bg-indigo-700 text-white'
                  : 'text-slate-700 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800'
              }`}
            >
              <Columns3 className="w-3.5 h-3.5" /> Board
            </button>
            <button
              type="button"
              onClick={() => setAndRememberView('table')}
              className={`inline-flex items-center gap-1.5 px-2.5 py-1 text-xs font-medium rounded-md transition-colors ${
                viewMode === 'table'
                  ? 'bg-indigo-700 text-white'
                  : 'text-slate-700 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800'
              }`}
            >
              <Table2 className="w-3.5 h-3.5" /> Table
            </button>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {role === 'Admin' && (
            <div className="flex items-center gap-1.5">
              <button
                type="button"
                disabled={exporting}
                onClick={() => void handleExportCsv()}
                className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium text-slate-700 dark:text-slate-200 bg-white dark:bg-slate-800 border border-slate-300 dark:border-slate-700 rounded-lg hover:bg-slate-50 dark:hover:bg-slate-700 disabled:opacity-50"
              >
                <Download className="w-3.5 h-3.5" /> CSV
              </button>
              <button
                type="button"
                disabled={exporting}
                onClick={() => void handleExportExcel()}
                className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium text-slate-700 dark:text-slate-200 bg-white dark:bg-slate-800 border border-slate-300 dark:border-slate-700 rounded-lg hover:bg-slate-50 dark:hover:bg-slate-700 disabled:opacity-50"
              >
                <Download className="w-3.5 h-3.5" /> Excel
              </button>
            </div>
          )}
          <button
            type="button"
            onClick={openCreate}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 text-sm font-medium text-white bg-indigo-700 rounded-lg hover:bg-indigo-800"
          >
            <Plus className="w-4 h-4" /> New Job Order
          </button>
        </div>
      </div>

      {/* Date, Status & Quote Filters */}
      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-3 sm:p-4 space-y-3 text-xs">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex flex-wrap items-center gap-1.5">
            {DATE_PRESETS.map((p) => {
              const isSelected = activePreset === p.key;
              return (
                <button
                  key={p.key}
                  type="button"
                  onClick={() => {
                    const range = getDatePresetRange(p.key, today);
                    setFromDate(range.fromDate);
                    setToDate(range.toDate);
                  }}
                  className={`px-2.5 py-1 rounded-lg font-medium border transition-colors ${
                    isSelected
                      ? 'bg-indigo-600 text-white border-indigo-600'
                      : 'bg-slate-50 dark:bg-slate-800 text-slate-700 dark:text-slate-200 border-slate-200 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-700'
                  }`}
                >
                  {p.label}
                </button>
              );
            })}
          </div>

          {hasActiveFilters && (
            <button
              type="button"
              onClick={clearFilters}
              className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-medium text-slate-700 dark:text-slate-200 bg-white dark:bg-slate-800 border border-slate-300 dark:border-slate-700 rounded-lg hover:bg-slate-50 dark:hover:bg-slate-700"
            >
              <RotateCcw className="w-3.5 h-3.5" /> Clear filters
            </button>
          )}
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-2.5 items-end">
          <div>
            <label className="block text-[11px] font-medium text-slate-600 dark:text-slate-400 mb-1">Filter By</label>
            <select
              value={dateField}
              onChange={(e) => setDateField(e.target.value as JobDateField)}
              aria-label="Date field"
              className="w-full px-2.5 py-1.5 text-xs bg-white dark:bg-slate-800 text-slate-900 dark:text-slate-100 border border-slate-300 dark:border-slate-700 rounded-lg"
            >
              <option value="job_date">Job Date</option>
              <option value="delivery_date">Delivery Date</option>
            </select>
          </div>

          <div>
            <label className="block text-[11px] font-medium text-slate-600 dark:text-slate-400 mb-1">
              From Date {fromDate ? `(${formatDDMMYYYY(fromDate)})` : ''}
            </label>
            <input
              type="date"
              value={fromDate}
              onChange={(e) => setFromDate(e.target.value)}
              aria-label="From Date"
              className="w-full px-2.5 py-1.5 text-xs bg-white dark:bg-slate-800 text-slate-900 dark:text-slate-100 border border-slate-300 dark:border-slate-700 rounded-lg"
            />
          </div>

          <div>
            <label className="block text-[11px] font-medium text-slate-600 dark:text-slate-400 mb-1">
              To Date {toDate ? `(${formatDDMMYYYY(toDate)})` : ''}
            </label>
            <input
              type="date"
              value={toDate}
              onChange={(e) => setToDate(e.target.value)}
              aria-label="To Date"
              className="w-full px-2.5 py-1.5 text-xs bg-white dark:bg-slate-800 text-slate-900 dark:text-slate-100 border border-slate-300 dark:border-slate-700 rounded-lg"
            />
          </div>

          <div>
            <label className="block text-[11px] font-medium text-slate-600 dark:text-slate-400 mb-1">Status</label>
            <select
              value={statusFilter}
              onChange={(e) => setStatusFilter(e.target.value)}
              aria-label="Status"
              className="w-full px-2.5 py-1.5 text-xs bg-white dark:bg-slate-800 text-slate-900 dark:text-slate-100 border border-slate-300 dark:border-slate-700 rounded-lg"
            >
              <option value="all">All</option>
              {JOB_STATUSES.map((s) => (
                <option key={s} value={s}>{s}</option>
              ))}
            </select>
          </div>

          <div className="flex items-center h-[34px]">
            <label className="inline-flex items-center gap-2 cursor-pointer select-none text-xs font-medium text-slate-700 dark:text-slate-200">
              <input
                type="checkbox"
                checked={hideQuotes}
                onChange={(e) => setHideQuotes(e.target.checked)}
                className="w-4 h-4 rounded border-slate-300 text-indigo-600 focus:ring-indigo-500"
              />
              <span>Hide Quote jobs</span>
            </label>
          </div>
        </div>
      </div>

      {/* Filtered Totals Bar */}
      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-3 grid grid-cols-2 sm:grid-cols-5 gap-3 text-xs">
        <div>
          <div className="text-[11px] text-slate-500 dark:text-slate-400">Filtered Jobs</div>
          <div className="text-sm font-bold font-mono text-slate-900 dark:text-slate-100 mt-0.5">{totals.count}</div>
        </div>
        <div>
          <div className="text-[11px] text-slate-500 dark:text-slate-400">Amount (Before GST)</div>
          <div className="text-sm font-bold font-mono text-slate-900 dark:text-slate-100 mt-0.5">
            {formatINR(totals.amountBeforeGst)}
          </div>
        </div>
        <div>
          <div className="text-[11px] text-slate-500 dark:text-slate-400">Total GST</div>
          <div className="text-sm font-bold font-mono text-slate-900 dark:text-slate-100 mt-0.5">
            {formatINR(totals.gstAmount)}
          </div>
        </div>
        <div>
          <div className="text-[11px] text-slate-500 dark:text-slate-400">Grand Total</div>
          <div className="text-sm font-bold font-mono text-indigo-700 dark:text-indigo-400 mt-0.5">
            {formatINR(totals.grandTotal)}
          </div>
        </div>
        <div className="col-span-2 sm:col-span-1">
          <div className="text-[11px] text-slate-500 dark:text-slate-400">Balance Due</div>
          <div className="text-sm font-bold font-mono text-amber-700 dark:text-amber-400 mt-0.5">
            {formatINR(totals.balanceDue)}
          </div>
        </div>
      </div>

      {/* Kanban 60-day filter bar */}
      {viewMode === 'kanban' && !fromDate && !toDate && statusFilter !== 'Delivered' && statusFilter !== 'Paid' && (
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl px-3.5 py-2 flex flex-wrap items-center justify-between gap-2 text-xs">
          <div className="text-slate-600 dark:text-slate-300">
            <span className="hidden md:inline">Drag cards across columns to update status (auto-logged to Live Activity). </span>
            <span className="md:hidden">Use the status dropdown on any card to move it. </span>
            <span>
              <strong>Delivered</strong> &amp; <strong>Paid</strong> show{' '}
              {showAllCompleted ? 'all dates' : 'last 60 days'}
              {!showAllCompleted && hiddenOldCompletedCount > 0
                ? ` (${hiddenOldCompletedCount} older hidden)`
                : ''}.
            </span>
          </div>
          <button
            type="button"
            onClick={() => setShowAllCompleted((v) => !v)}
            className="px-2.5 py-1 text-xs font-medium text-indigo-700 dark:text-indigo-300 bg-indigo-50 dark:bg-indigo-950/60 border border-indigo-200 dark:border-indigo-800 rounded-lg hover:bg-indigo-100 dark:hover:bg-indigo-900"
          >
            {showAllCompleted
              ? 'Show last 60 days only'
              : `Show all${hiddenOldCompletedCount > 0 ? ` (+${hiddenOldCompletedCount} older)` : ''}`}
          </button>
        </div>
      )}

      {loading ? (
        viewMode === 'kanban' ? <KanbanSkeleton /> : <TableSkeleton rows={6} cols={6} />
      ) : rows.length === 0 ? (
        <div className="border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden">
          <EmptyState
            icon={<Briefcase className="w-5 h-5" />}
            title="No job orders yet"
            description="Create your first job order to track quotes, production, delivery, and GST billing."
            actionLabel="+ New Job Order"
            onAction={openCreate}
          />
        </div>
      ) : viewMode === 'kanban' ? (
        /* KANBAN BOARD VIEW */
        <div className="grid grid-cols-1 md:grid-cols-3 xl:grid-cols-5 gap-3 items-start">
          {JOB_STATUSES.map((status) => {
            const style = JOB_STATUS_STYLES[status];
            const isArchiveCol = status === 'Delivered' || status === 'Paid';
            const allInCol = filtered.filter((j) => j.status === status);
            const colJobs =
              isArchiveCol && apply60DayCutoff
                ? allInCol.filter(
                    (j) =>
                      (j.delivery_date || j.job_date) >= cutoff60 ||
                      recentlyMovedIds.includes(j.id)
                  )
                : allInCol;
            const colTotal = colJobs.reduce((sum, j) => sum + (Number(j.total) || 0), 0);
            const isDropActive = dragOverStatus === status;

            return (
              <div
                key={status}
                onDragOver={(e) => {
                  if (!isDesktop || draggingJobId === null) return;
                  e.preventDefault();
                  if (dragOverStatus !== status) setDragOverStatus(status);
                }}
                onDragLeave={() => {
                  if (dragOverStatus === status) setDragOverStatus(null);
                }}
                onDrop={(e) => {
                  e.preventDefault();
                  setDragOverStatus(null);
                  if (!isDesktop) return;
                  const idStr = e.dataTransfer.getData('text/plain');
                  const idNum = Number(idStr) || draggingJobId;
                  setDraggingJobId(null);
                  const job = rows.find((r) => r.id === idNum);
                  if (job && job.status !== status) {
                    void handleStatusChange(job, status);
                  }
                }}
                className={`bg-slate-50 dark:bg-slate-900/70 border border-slate-200 dark:border-slate-800 rounded-xl flex flex-col min-h-[260px] transition-all ${
                  isDropActive ? style.dropRing : ''
                }`}
              >
                <div className={`px-3 py-2.5 border-b rounded-t-xl ${style.headerBg}`}>
                  <div className="flex items-center justify-between gap-2">
                    <span className={`text-xs font-bold inline-flex items-center gap-1.5 ${style.headerText}`}>
                      <span className={`w-2 h-2 rounded-full ${style.dot}`} aria-hidden="true" />
                      {status}
                    </span>
                    <span className={`px-2 py-0.5 rounded-full text-[11px] font-semibold border ${style.badge}`}>
                      {colJobs.length}
                      {isArchiveCol && apply60DayCutoff && allInCol.length > colJobs.length
                        ? `/${allInCol.length}`
                        : ''}
                    </span>
                  </div>
                  <div className="text-[11px] font-mono text-slate-600 dark:text-slate-300 mt-0.5">
                    {formatINR(colTotal)}
                  </div>
                </div>

                <div className="p-2.5 space-y-2.5 flex-1">
                  {colJobs.map((j) => (
                    <div
                      key={j.id}
                      draggable={isDesktop}
                      onDragStart={(e) => {
                        if (!isDesktop) {
                          e.preventDefault();
                          return;
                        }
                        setDraggingJobId(j.id);
                        e.dataTransfer.setData('text/plain', String(j.id));
                        e.dataTransfer.effectAllowed = 'move';
                      }}
                      onDragEnd={() => {
                        setDraggingJobId(null);
                        setDragOverStatus(null);
                      }}
                      className={`bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-lg p-3 shadow-xs space-y-2 transition-opacity ${
                        isDesktop ? 'cursor-grab active:cursor-grabbing hover:border-indigo-400' : ''
                      } ${draggingJobId === j.id ? 'opacity-50' : ''}`}
                    >
                      <div className="flex items-center justify-between gap-1.5">
                        <div className="flex items-center gap-1 min-w-0">
                          {isDesktop && <GripVertical className="w-3.5 h-3.5 text-slate-300 dark:text-slate-600 shrink-0" />}
                          <button
                            type="button"
                            onClick={() => onOpenJobDetail(j.id)}
                            className="font-mono text-[11px] font-bold text-indigo-800 dark:text-indigo-300 hover:underline truncate text-left"
                          >
                            {j.job_no}
                          </button>
                        </div>
                        <span className="text-[10px] font-mono text-slate-500 dark:text-slate-400 shrink-0">
                          Due {formatDDMMYYYY(j.delivery_date)}
                        </span>
                      </div>

                      <div>
                        <div className="text-xs font-semibold text-slate-900 dark:text-slate-100 truncate">{j.customer_name}</div>
                        <div className="text-xs text-slate-600 dark:text-slate-300 line-clamp-2 mt-0.5">{j.description}</div>
                      </div>

                      <div className="flex flex-wrap items-center gap-1.5 text-[10px]">
                        <span className="px-1.5 py-0.5 rounded bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300 font-medium">
                          {j.product_type}
                        </span>
                        <span className="text-slate-500 dark:text-slate-400 font-mono">
                          Qty {j.quantity.toLocaleString('en-IN')}
                        </span>
                      </div>

                      <div className="flex items-center justify-between pt-1.5 border-t border-slate-100 dark:border-slate-800 text-xs">
                        <div>
                          <div className="font-mono font-bold text-slate-900 dark:text-slate-100">{formatINR(j.total)}</div>
                          {(j.balance_due || 0) > 0 && (
                            <div className="text-[10px] font-mono text-amber-700 dark:text-amber-400">
                              Bal {formatINR(j.balance_due)}
                            </div>
                          )}
                        </div>
                        <div className="inline-flex items-center gap-0.5">
                          <button
                            type="button"
                            onClick={() => onOpenHistory('job_orders', j.id, j.job_no)}
                            title="Change History"
                            className="p-1 text-slate-500 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800 rounded"
                          >
                            <History className="w-3.5 h-3.5" />
                          </button>
                          <button
                            type="button"
                            onClick={() => openEdit(j)}
                            title="Edit"
                            className="p-1 text-indigo-700 dark:text-indigo-300 hover:bg-indigo-50 dark:hover:bg-indigo-950 rounded"
                          >
                            <Pencil className="w-3.5 h-3.5" />
                          </button>
                          {role === 'Admin' && (
                            <button
                              type="button"
                              onClick={() => handleDelete(j)}
                              title="Soft Delete"
                              className="p-1 text-red-600 dark:text-red-400 hover:bg-red-50 dark:hover:bg-red-950 rounded"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          )}
                        </div>
                      </div>

                      {/* Mobile status selector instead of drag-and-drop */}
                      <div className="md:hidden pt-1">
                        <label className="block text-[10px] font-medium text-slate-500 dark:text-slate-400 mb-0.5">
                          Move Status
                        </label>
                        <select
                          value={j.status}
                          onChange={(e) => void handleStatusChange(j, e.target.value as JobStatus)}
                          className="w-full px-2 py-1 text-xs border border-slate-300 dark:border-slate-700 rounded-md bg-white dark:bg-slate-800 text-slate-900 dark:text-slate-100"
                        >
                          {JOB_STATUSES.map((st) => (
                            <option key={st} value={st}>{st}</option>
                          ))}
                        </select>
                      </div>
                    </div>
                  ))}

                  {colJobs.length === 0 && (
                    <div className="py-8 text-center text-[11px] text-slate-400 dark:text-slate-500 border border-dashed border-slate-200 dark:border-slate-700 rounded-lg">
                      No jobs in {status}
                    </div>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      ) : filtered.length === 0 ? (
        <div className="border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden">
          <EmptyState
            icon={<Briefcase className="w-5 h-5" />}
            title="No job orders match these filters"
            description="Try widening your date range, changing the status filter, or clearing active filters."
            actionLabel={hasActiveFilters ? 'Clear filters' : '+ New Job Order'}
            onAction={hasActiveFilters ? clearFilters : openCreate}
          />
        </div>
      ) : (
        /* TABLE VIEW */
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="bg-slate-50 dark:bg-slate-800/80 border-b border-slate-200 dark:border-slate-800 text-slate-600 dark:text-slate-300 uppercase">
                <tr>
                  <th className="px-4 py-3">Job No / Date</th>
                  <th className="px-4 py-3">Customer &amp; Job</th>
                  <th className="px-4 py-3">Specs</th>
                  <th className="px-4 py-3 text-right">Qty × Rate</th>
                  <th className="px-4 py-3 text-right">Total (Incl. GST)</th>
                  <th className="px-4 py-3 text-right">Balance Due</th>
                  <th className="px-4 py-3">Delivery / Status</th>
                  <th className="px-4 py-3 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                {filtered.map((j) => (
                  <tr key={j.id} className="hover:bg-slate-50 dark:hover:bg-slate-800/60">
                    <td className="px-4 py-3">
                      <button
                        type="button"
                        onClick={() => onOpenJobDetail(j.id)}
                        className="font-mono font-semibold text-indigo-800 dark:text-indigo-300 hover:underline text-left"
                      >
                        {j.job_no}
                      </button>
                      <div className="text-slate-500 dark:text-slate-400 font-mono">{formatDDMMYYYY(j.job_date)}</div>
                    </td>
                    <td className="px-4 py-3">
                      <div className="font-semibold text-slate-900 dark:text-slate-100">{j.customer_name}</div>
                      <div className="text-slate-700 dark:text-slate-300">{j.description}</div>
                    </td>
                    <td className="px-4 py-3">
                      <div className="font-medium text-slate-800 dark:text-slate-200">{j.product_type}</div>
                      <div className="text-slate-500 dark:text-slate-400">{[j.size, j.material].filter(Boolean).join(' · ') || '-'}</div>
                    </td>
                    <td className="px-4 py-3 text-right font-mono">
                      <div>{j.quantity.toLocaleString('en-IN')} × {formatINR(j.rate)}</div>
                      <div className="text-slate-500 dark:text-slate-400">GST {j.gst_percent}%</div>
                    </td>
                    <td className="px-4 py-3 text-right font-mono font-semibold text-slate-900 dark:text-slate-100">
                      {formatINR(j.total)}
                    </td>
                    <td className="px-4 py-3 text-right font-mono font-semibold text-amber-700 dark:text-amber-400">
                      {formatINR(j.balance_due)}
                    </td>
                    <td className="px-4 py-3 space-y-1">
                      <div className="font-mono text-slate-600 dark:text-slate-300">{formatDDMMYYYY(j.delivery_date)}</div>
                      <StatusBadge status={j.status} />
                    </td>
                    <td className="px-4 py-3 text-right">
                      <div className="inline-flex items-center gap-1">
                        <button
                          type="button"
                          onClick={() => onOpenHistory('job_orders', j.id, j.job_no)}
                          title="Change History"
                          className="p-1.5 text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 rounded"
                        >
                          <History className="w-3.5 h-3.5" />
                        </button>
                        <button
                          type="button"
                          onClick={() => openEdit(j)}
                          title="Edit"
                          className="p-1.5 text-indigo-700 dark:text-indigo-300 hover:bg-indigo-50 dark:hover:bg-indigo-950 rounded"
                        >
                          <Pencil className="w-3.5 h-3.5" />
                        </button>
                        {role === 'Admin' && (
                          <button
                            type="button"
                            onClick={() => handleDelete(j)}
                            title="Soft Delete"
                            className="p-1.5 text-red-600 dark:text-red-400 hover:bg-red-50 dark:hover:bg-red-950 rounded"
                          >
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
      )}

      {/* Create / Edit Job Modal */}
      <JobFormModal
        open={modalOpen}
        onClose={() => setModalOpen(false)}
        editJob={editJob}
        userRole={role}
        customers={customers}
        onSaved={({ mode, jobNo }) => {
          showSuccess(mode === 'edit' ? `Job ${jobNo || ''} updated`.trim() : `Job ${jobNo || ''} created`.trim());
          void load();
        }}
      />

      <ConfirmDialog {...confirmProps} />
    </div>
  );
}
