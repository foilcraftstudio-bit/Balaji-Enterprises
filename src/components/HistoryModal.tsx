import { useEffect, useState } from 'react';
import { History } from 'lucide-react';
import type { AuditLogEntry } from '../types.ts';
import { apiFetch } from '../utils/api.ts';
import { TABLE_LABELS, formatTimestampIST } from '../utils/format.ts';
import { Modal } from './Modal.tsx';

export function HistoryModal({
  target,
  onClose,
}: {
  target: { table: string; id: number | string; label: string } | null;
  onClose: () => void;
}) {
  const [rows, setRows] = useState<AuditLogEntry[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    if (!target) return;
    setLoading(true);
    setError('');
    apiFetch<AuditLogEntry[]>(`/api/history/${target.table}/${target.id}`)
      .then(setRows)
      .catch((err) => setError(err.message))
      .finally(() => setLoading(false));
  }, [target]);

  return (
    <Modal
      open={Boolean(target)}
      onClose={onClose}
      title={target ? `Change History — ${TABLE_LABELS[target.table] || target.table} (${target.label})` : 'Change History'}
      maxWidth="max-w-3xl"
    >
      {loading && (
        <div className="space-y-3 py-2">
          <div className="animate-pulse h-16 rounded-lg bg-slate-200 dark:bg-slate-800" />
          <div className="animate-pulse h-16 rounded-lg bg-slate-200 dark:bg-slate-800" />
        </div>
      )}
      {error && <div className="p-3 bg-red-50 dark:bg-red-950/60 text-red-700 dark:text-red-300 text-sm rounded-lg">{error}</div>}
      {!loading && !error && rows.length === 0 && (
        <div className="py-8 text-center text-sm text-slate-500 dark:text-slate-400">No changes logged for this record yet.</div>
      )}
      {!loading && rows.length > 0 && (
        <div className="space-y-3">
          {rows.map((r) => (
            <div key={r.id} className="border border-slate-200 dark:border-slate-700 rounded-lg p-3 bg-slate-50/70 dark:bg-slate-800/60">
              <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                <div className="flex items-center gap-2">
                  <History className="w-3.5 h-3.5 text-slate-500 dark:text-slate-400" />
                  <span
                    className={`px-2 py-0.5 rounded-full font-medium uppercase tracking-wide text-[11px] ${
                      r.action === 'create'
                        ? 'bg-emerald-100 text-emerald-800 dark:bg-emerald-950 dark:text-emerald-200'
                        : r.action === 'update'
                        ? 'bg-amber-100 text-amber-800 dark:bg-amber-950 dark:text-amber-200'
                        : r.action === 'restore'
                        ? 'bg-blue-100 text-blue-800 dark:bg-blue-950 dark:text-blue-200'
                        : 'bg-red-100 text-red-800 dark:bg-red-950 dark:text-red-200'
                    }`}
                  >
                    {r.action}
                  </span>
                  <span className="font-semibold text-slate-800 dark:text-slate-100">{r.username}</span>
                  {r.field_name && r.field_name !== 'record' && (
                    <span className="font-mono bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 px-1.5 py-0.5 rounded text-slate-700 dark:text-slate-200">
                      {r.field_name}
                    </span>
                  )}
                </div>
                <span className="text-slate-500 dark:text-slate-400 font-mono">{formatTimestampIST(r.timestamp)}</span>
              </div>
              <p className="text-xs text-slate-700 dark:text-slate-300 mt-1.5">{r.summary}</p>
              {(r.old_value !== null || r.new_value !== null) && r.field_name !== 'record' && (
                <div className="mt-2 grid grid-cols-1 sm:grid-cols-2 gap-2 text-xs">
                  <div className="bg-red-50 dark:bg-red-950/50 border border-red-200 dark:border-red-900 rounded px-2.5 py-1.5">
                    <div className="text-[10px] font-semibold text-red-700 dark:text-red-300 uppercase">Old Value</div>
                    <div className="font-mono text-red-900 dark:text-red-100 break-all">{r.old_value ?? '(empty)'}</div>
                  </div>
                  <div className="bg-emerald-50 dark:bg-emerald-950/50 border border-emerald-200 dark:border-emerald-900 rounded px-2.5 py-1.5">
                    <div className="text-[10px] font-semibold text-emerald-700 dark:text-emerald-300 uppercase">New Value</div>
                    <div className="font-mono text-emerald-900 dark:text-emerald-100 break-all">{r.new_value ?? '(empty)'}</div>
                  </div>
                </div>
              )}
            </div>
          ))}
        </div>
      )}
    </Modal>
  );
}
