import { useEffect, useState } from 'react';
import { RotateCcw, Trash2 } from 'lucide-react';
import type { TrashItem } from '../types.ts';
import { apiFetch } from '../utils/api.ts';
import { TABLE_LABELS, formatTimestampIST } from '../utils/format.ts';

export function TrashPage() {
  const [items, setItems] = useState<TrashItem[]>([]);
  const [message, setMessage] = useState('');

  const load = () => apiFetch<TrashItem[]>('/api/trash').then(setItems);

  useEffect(() => {
    load();
  }, []);

  const handleRestore = async (item: TrashItem) => {
    await apiFetch(`/api/trash/${item.table_name}/${item.id}/restore`, { method: 'POST' });
    setMessage(`Restored ${TABLE_LABELS[item.table_name] || item.table_name} (${item.label}) and logged to Audit Trail.`);
    await load();
  };

  return (
    <div className="space-y-4 max-w-4xl">
      <div className="bg-white border border-slate-200 rounded-xl p-4 flex items-center gap-3">
        <Trash2 className="w-5 h-5 text-slate-600" />
        <div>
          <h3 className="text-sm font-semibold text-slate-900">Soft-Deleted Records (Admin Restore)</h3>
          <p className="text-xs text-slate-500">
            No record is ever permanently erased from the CRM. Restoring a record brings it back immediately and logs a restore event.
          </p>
        </div>
      </div>

      {message && (
        <div className="p-3 bg-emerald-50 border border-emerald-200 rounded-lg text-xs text-emerald-800">
          {message}
        </div>
      )}

      <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
        <table className="w-full text-left text-xs">
          <thead className="bg-slate-50 border-b border-slate-200 text-slate-600 uppercase">
            <tr>
              <th className="px-4 py-3">Module</th>
              <th className="px-4 py-3">Record</th>
              <th className="px-4 py-3">Deleted By</th>
              <th className="px-4 py-3">Deleted At</th>
              <th className="px-4 py-3 text-right">Action</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100">
            {items.map((it) => (
              <tr key={`${it.table_name}-${it.id}`} className="hover:bg-slate-50">
                <td className="px-4 py-3 font-medium text-slate-800">{TABLE_LABELS[it.table_name] || it.table_name}</td>
                <td className="px-4 py-3">
                  <span className="font-semibold text-slate-900">{it.label}</span>{' '}
                  <span className="font-mono text-slate-400">#{it.id}</span>
                </td>
                <td className="px-4 py-3">{it.deleted_by || '-'}</td>
                <td className="px-4 py-3 font-mono text-slate-600">{formatTimestampIST(it.deleted_at)}</td>
                <td className="px-4 py-3 text-right">
                  <button
                    type="button"
                    onClick={() => handleRestore(it)}
                    className="inline-flex items-center gap-1.5 px-3 py-1 text-xs font-medium text-indigo-700 bg-indigo-50 border border-indigo-200 rounded-lg hover:bg-indigo-100"
                  >
                    <RotateCcw className="w-3.5 h-3.5" /> Restore
                  </button>
                </td>
              </tr>
            ))}
            {items.length === 0 && (
              <tr>
                <td colSpan={5} className="px-4 py-8 text-center text-slate-500">
                  Trash is empty. No deleted records found.
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>
    </div>
  );
}
