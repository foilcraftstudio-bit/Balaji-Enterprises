import { useEffect, useState } from 'react';
import { Activity, Radio, Search } from 'lucide-react';
import { EmptyState } from '../components/EmptyState.tsx';
import { ExportButtons } from '../components/ExportButtons.tsx';
import { TableSkeleton } from '../components/Skeleton.tsx';
import type { AuditLogEntry, UserRole } from '../types.ts';
import { apiFetch } from '../utils/api.ts';
import { TABLE_LABELS, formatTimestampIST } from '../utils/format.ts';

export function ActivityPage({
  role,
  onOpenHistory,
}: {
  role: UserRole;
  onOpenHistory: (table: string, id: string, label: string) => void;
}) {
  const [rows, setRows] = useState<AuditLogEntry[]>([]);
  const [users, setUsers] = useState<string[]>([]);
  const [loading, setLoading] = useState(true);
  const [connected, setConnected] = useState(false);

  const [fromDate, setFromDate] = useState('');
  const [toDate, setToDate] = useState('');
  const [username, setUsername] = useState('all');
  const [tableName, setTableName] = useState('all');
  const [action, setAction] = useState('all');
  const [search, setSearch] = useState('');
  console.log(fromDate, toDate, username, tableName, action, search);

  const load = () => {
    setLoading(true);
    const qs = new URLSearchParams({
      fromDate,
      toDate,
      username,
      table_name: tableName,
      action,
      search,
      limit: '250',
    });
    apiFetch<{ rows: AuditLogEntry[]; users: string[] }>(`/api/audit-log?${qs.toString()}`)
      .then((res) => {
        setRows(res.rows);
        setUsers(res.users);
      })
      .finally(() => setLoading(false));
  };

  useEffect(() => {
    load();
  }, [fromDate, toDate, username, tableName, action, search]);

  useEffect(() => {
    const es = new EventSource('/api/activity/stream');
    es.onopen = () => setConnected(true);
    es.onerror = () => setConnected(false);
    es.addEventListener('audit', (evt) => {
      try {
        const entry = JSON.parse((evt as MessageEvent).data) as AuditLogEntry;
        const matchesUser = username === 'all' || entry.username === username;
        const matchesTable = tableName === 'all' || entry.table_name === tableName;
        const matchesAction = action === 'all' || entry.action === action;
        const matchesFrom = !fromDate || entry.timestamp.slice(0, 10) >= fromDate;
        const matchesTo = !toDate || entry.timestamp.slice(0, 10) <= toDate;
        const q = search.toLowerCase();
        const matchesSearch =
          !q ||
          entry.summary.toLowerCase().includes(q) ||
          entry.field_name.toLowerCase().includes(q) ||
          (entry.old_value || '').toLowerCase().includes(q) ||
          (entry.new_value || '').toLowerCase().includes(q);

        if (matchesUser && matchesTable && matchesAction && matchesFrom && matchesTo && matchesSearch) {
          setRows((prev) => (prev.some((r) => r.id === entry.id) ? prev : [entry, ...prev].slice(0, 300)));
        }
      } catch {
        // ignore malformed event
      }
    });
    return () => es.close();
  }, [fromDate, toDate, username, tableName, action, search]);

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2">
          <span
            className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-xs font-medium border ${
              connected
                ? 'bg-emerald-50 dark:bg-emerald-950/60 text-emerald-800 dark:text-emerald-200 border-emerald-200 dark:border-emerald-800'
                : 'bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 border-slate-200 dark:border-slate-700'
            }`}
          >
            <Radio className={`w-3.5 h-3.5 ${connected ? 'animate-pulse text-emerald-600 dark:text-emerald-400' : ''}`} />
            {connected ? 'Live SSE Stream Connected (auto-updates)' : 'Connecting to Live Stream...'}
          </span>
          <span className="text-xs text-slate-500 dark:text-slate-400">{rows.length} log entries shown</span>
        </div>
        <ExportButtons module="audit_log" role={role} />
      </div>

      {/* Filters */}
      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-3 flex flex-wrap items-end gap-3 text-xs">
        <div>
          <label className="block text-[11px] font-medium text-slate-600 dark:text-slate-400 mb-1">From Date</label>
          <input type="date" value={fromDate} onChange={(e) => setFromDate(e.target.value)} className="px-2.5 py-1.5 bg-white dark:bg-slate-800 border border-slate-300 dark:border-slate-700 rounded-lg" />
        </div>
        <div>
          <label className="block text-[11px] font-medium text-slate-600 dark:text-slate-400 mb-1">To Date</label>
          <input type="date" value={toDate} onChange={(e) => setToDate(e.target.value)} className="px-2.5 py-1.5 bg-white dark:bg-slate-800 border border-slate-300 dark:border-slate-700 rounded-lg" />
        </div>
        <div>
          <label className="block text-[11px] font-medium text-slate-600 dark:text-slate-400 mb-1">User</label>
          <select value={username} onChange={(e) => setUsername(e.target.value)} className="px-2.5 py-1.5 border border-slate-300 dark:border-slate-700 rounded-lg bg-white dark:bg-slate-800">
            <option value="all">All Users</option>
            {users.map((u) => <option key={u} value={u}>{u}</option>)}
          </select>
        </div>
        <div>
          <label className="block text-[11px] font-medium text-slate-600 dark:text-slate-400 mb-1">Module</label>
          <select value={tableName} onChange={(e) => setTableName(e.target.value)} className="px-2.5 py-1.5 border border-slate-300 dark:border-slate-700 rounded-lg bg-white dark:bg-slate-800">
            <option value="all">All Modules</option>
            {Object.entries(TABLE_LABELS)
              .filter(([k]) => k !== 'audit_log')
              .map(([k, lbl]) => <option key={k} value={k}>{lbl}</option>)}
          </select>
        </div>
        <div>
          <label className="block text-[11px] font-medium text-slate-600 dark:text-slate-400 mb-1">Action</label>
          <select value={action} onChange={(e) => setAction(e.target.value)} className="px-2.5 py-1.5 border border-slate-300 dark:border-slate-700 rounded-lg bg-white dark:bg-slate-800">
            <option value="all">All Actions</option>
            <option value="create">Create</option>
            <option value="update">Update</option>
            <option value="delete">Delete</option>
            <option value="restore">Restore</option>
            <option value="import">Import</option>
          </select>
        </div>
        <div className="flex-1 min-w-[180px]">
          <label className="block text-[11px] font-medium text-slate-600 dark:text-slate-400 mb-1">Search</label>
          <div className="relative">
            <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-2" />
            <input value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Field, old/new value, summary..." className="w-full pl-8 pr-3 py-1.5 bg-white dark:bg-slate-800 border border-slate-300 dark:border-slate-700 rounded-lg" />
          </div>
        </div>
      </div>

      {loading ? (
        <TableSkeleton rows={6} cols={6} />
      ) : rows.length === 0 ? (
        <div className="border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden">
          <EmptyState
            icon={<Activity className="w-5 h-5" />}
            title="No activity logs match these filters"
            description="Adjust your date range, user, module, or search filter."
            actionLabel="Reset filters"
            onAction={() => {
              setFromDate('');
              setToDate('');
              setUsername('all');
              setTableName('all');
              setAction('all');
              setSearch('');
            }}
          />
        </div>
      ) : (
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="bg-slate-50 dark:bg-slate-800/80 border-b border-slate-200 dark:border-slate-800 text-slate-600 dark:text-slate-300 uppercase">
                <tr>
                  <th className="px-3 py-2.5">Timestamp (IST)</th>
                  <th className="px-3 py-2.5">User</th>
                  <th className="px-3 py-2.5">Module / ID</th>
                  <th className="px-3 py-2.5">Action</th>
                  <th className="px-3 py-2.5">Field</th>
                  <th className="px-3 py-2.5">Old Value</th>
                  <th className="px-3 py-2.5">New Value</th>
                  <th className="px-3 py-2.5">Summary</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                {rows.map((r) => (
                  <tr key={r.id} className="hover:bg-slate-50 dark:hover:bg-slate-800/60">
                    <td className="px-3 py-2.5 font-mono whitespace-nowrap text-slate-600 dark:text-slate-300">
                      {formatTimestampIST(r.timestamp)}
                    </td>
                    <td className="px-3 py-2.5 font-semibold text-slate-900 dark:text-slate-100">{r.username}</td>
                    <td className="px-3 py-2.5">
                      {r.action !== 'import' ? (
                        <button
                          type="button"
                          onClick={() => onOpenHistory(r.table_name, r.record_id, `#${r.record_id}`)}
                          className="text-indigo-700 dark:text-indigo-300 hover:underline font-medium"
                        >
                          {TABLE_LABELS[r.table_name] || r.table_name} #{r.record_id}
                        </button>
                      ) : (
                        <span>{TABLE_LABELS[r.table_name] || r.table_name}</span>
                      )}
                    </td>
                    <td className="px-3 py-2.5">
                      <span
                        className={`px-2 py-0.5 rounded-full text-[11px] font-medium uppercase ${
                          r.action === 'create'
                            ? 'bg-emerald-100 text-emerald-800 dark:bg-emerald-950 dark:text-emerald-200'
                            : r.action === 'update'
                            ? 'bg-amber-100 text-amber-800 dark:bg-amber-950 dark:text-amber-200'
                            : r.action === 'restore'
                            ? 'bg-blue-100 text-blue-800 dark:bg-blue-950 dark:text-blue-200'
                            : r.action === 'import'
                            ? 'bg-purple-100 text-purple-800 dark:bg-purple-950 dark:text-purple-200'
                            : 'bg-red-100 text-red-800 dark:bg-red-950 dark:text-red-200'
                        }`}
                      >
                        {r.action}
                      </span>
                    </td>
                    <td className="px-3 py-2.5 font-mono text-slate-700 dark:text-slate-300">{r.field_name}</td>
                    <td className="px-3 py-2.5 font-mono text-red-700 dark:text-red-300 max-w-[180px] truncate" title={r.old_value || ''}>
                      {r.old_value ?? '-'}
                    </td>
                    <td className="px-3 py-2.5 font-mono text-emerald-700 dark:text-emerald-300 max-w-[180px] truncate" title={r.new_value || ''}>
                      {r.new_value ?? '-'}
                    </td>
                    <td className="px-3 py-2.5 text-slate-700 dark:text-slate-300">{r.summary}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </div>
  );
}
