import { Download } from 'lucide-react';
import type { UserRole } from '../types.ts';

export function ExportButtons({
  module,
  role,
}: {
  module: string;
  role: UserRole;
}) {
  if (role !== 'Admin') return null;
  return (
    <div className="flex items-center gap-1.5">
      <a
        href={`/api/export/${module}?format=csv`}
        className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium text-slate-700 bg-white border border-slate-300 rounded-lg hover:bg-slate-50"
      >
        <Download className="w-3.5 h-3.5" /> CSV
      </a>
      <a
        href={`/api/export/${module}?format=xlsx`}
        className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium text-slate-700 bg-white border border-slate-300 rounded-lg hover:bg-slate-50"
      >
        <Download className="w-3.5 h-3.5" /> Excel
      </a>
    </div>
  );
}
