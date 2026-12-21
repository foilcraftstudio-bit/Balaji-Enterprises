import type { ReactNode } from 'react';
import { Inbox } from 'lucide-react';

export function EmptyState({
  title,
  description,
  actionLabel,
  onAction,
  icon,
}: {
  title: string;
  description?: string;
  actionLabel?: string;
  onAction?: () => void;
  icon?: ReactNode;
}) {
  return (
    <div className="py-10 px-4 text-center flex flex-col items-center justify-center space-y-2.5 bg-white dark:bg-slate-900">
      <div className="w-10 h-10 rounded-full bg-slate-100 dark:bg-slate-800 text-slate-500 dark:text-slate-400 flex items-center justify-center">
        {icon || <Inbox className="w-5 h-5" />}
      </div>
      <div className="text-sm font-semibold text-slate-800 dark:text-slate-100">{title}</div>
      {description && (
        <p className="text-xs text-slate-500 dark:text-slate-400 max-w-sm">{description}</p>
      )}
      {actionLabel && onAction && (
        <button
          type="button"
          onClick={onAction}
          className="mt-1 inline-flex items-center gap-1.5 px-3.5 py-1.5 text-xs font-medium text-white bg-indigo-700 hover:bg-indigo-800 rounded-lg"
        >
          {actionLabel}
        </button>
      )}
    </div>
  );
}
