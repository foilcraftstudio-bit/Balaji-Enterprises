import { useEffect, useState } from 'react';
import { RotateCcw, Trash2 } from 'lucide-react';
import { ConfirmDialog, useConfirmDialog } from '../components/ConfirmDialog.tsx';
import { EmptyState } from '../components/EmptyState.tsx';
import { TableSkeleton } from '../components/Skeleton.tsx';
import { useToast } from '../components/ToastProvider.tsx';
import type { TrashItem } from '../types.ts';
import { apiFetch } from '../utils/api.ts';
import { TABLE_LABELS, formatTimestampIST } from '../utils/format.ts';

export function TrashPage() {
  const [items, setItems] = useState<TrashItem[]>([]);
  const [loading, setLoading] = useState(true);
  const { showSuccess, showError } = useToast();
  const { confirmProps, requestConfirm } = useConfirmDialog();

  const load = async () => {
    setLoading(true);
    try {
      const data = await apiFetch<TrashItem[]>('/api/trash');
      setItems(data);
    } catch (err: any) {
      showError(`Failed to load trash: ${err?.message || 'Error'}`);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const handleRestore = (item: TrashItem) => {
    const modLabel = TABLE_LABELS[item.table_name] || item.table_name;
    requestConfirm({
      title: 'Restore Record?',
      message: `Are you sure you want to restore ${modLabel} "${item.label}" (#${item.id})? It will return to active records and log a restore event.`,
      confirmLabel: 'Restore',
      tone: 'primary',
      onConfirm: async () => {
        try {
          await apiFetch(`/api/trash/${item.table_name}/${item.id}/restore`, { method: 'POST' });
          showSuccess(`Restored ${modLabel} (${item.label})`);
          await load();
        } catch (err: any) {
          showError(`Failed to restore: ${err?.message || 'Error'}`);
        }
      },
    });
  };

  return (
    <div className="space-y-4 max-w-4xl">
      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-4 flex items-center gap-3">
        <Trash2 className="w-5 h-5 text-slate-600 dark:text-slate-300 shrink-0" />
        <div>
          <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">Soft-Deleted Records (Admin Restore)</h3>
          <p className="text-xs text-slate-500 dark:text-slate-400">
            No record is ever permanently erased from the CRM. Restoring a record brings it back immediately and logs a restore event.
          </p>
        </div>
      </div>

      {loading ? (
        <TableSkeleton rows={5} cols={4} />
      ) : items.length === 0 ? (
        <div className="border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden">
          <EmptyState
            icon={<Trash2 className="w-5 h-5" />}
            title="Trash is empty"
            description="No soft-deleted records found."
            actionLabel="Refresh Trash"
            onAction={() => void load()}
          />
        </div>
      ) : (
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="bg-slate-50 dark:bg-slate-800/80 border-b border-slate-200 dark:border-slate-800 text-slate-600 dark:text-slate-300 uppercase">
                <tr>
                  <th className="px-4 py-3">Module</th>
                  <th className="px-4 py-3">Record</th>
                  <th className="px-4 py-3">Deleted By</th>
                  <th className="px-4 py-3">Deleted At</th>
                  <th className="px-4 py-3 text-right">Action</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                {items.map((it) => (
                  <tr key={`${it.table_name}-${it.id}`} className="hover:bg-slate-50 dark:hover:bg-slate-800/60">
                    <td className="px-4 py-3 font-medium text-slate-800 dark:text-slate-200">{TABLE_LABELS[it.table_name] || it.table_name}</td>
                    <td className="px-4 py-3">
                      <span className="font-semibold text-slate-900 dark:text-slate-100">{it.label}</span>{' '}
                      <span className="font-mono text-slate-400">#{it.id}</span>
                    </td>
                    <td className="px-4 py-3">{it.deleted_by || '-'}</td>
                    <td className="px-4 py-3 font-mono text-slate-600 dark:text-slate-300">{formatTimestampIST(it.deleted_at)}</td>
                    <td className="px-4 py-3 text-right">
                      <button
                        type="button"
                        onClick={() => handleRestore(it)}
                        className="inline-flex items-center gap-1.5 px-3 py-1 text-xs font-medium text-indigo-700 dark:text-indigo-300 bg-indigo-50 dark:bg-indigo-950/60 border border-indigo-200 dark:border-indigo-800 rounded-lg hover:bg-indigo-100 dark:hover:bg-indigo-900"
                      >
                        <RotateCcw className="w-3.5 h-3.5" /> Restore
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      <ConfirmDialog {...confirmProps} />
    </div>
  );
}
