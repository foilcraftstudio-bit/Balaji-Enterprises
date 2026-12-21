export type JobStatusKey = 'Quote' | 'In Production' | 'Ready' | 'Delivered' | 'Paid';

export const JOB_STATUS_STYLES: Record<
  JobStatusKey,
  {
    badge: string;
    dot: string;
    shortLabel: string;
    headerBg: string;
    headerText: string;
    dropRing: string;
  }
> = {
  Quote: {
    badge:
      'bg-slate-200 text-slate-800 border-slate-300 dark:bg-slate-700 dark:text-slate-100 dark:border-slate-600',
    dot: 'bg-slate-500 dark:bg-slate-300',
    shortLabel: 'Quote',
    headerBg: 'bg-slate-100 border-slate-200 dark:bg-slate-800 dark:border-slate-700',
    headerText: 'text-slate-800 dark:text-slate-100',
    dropRing: 'ring-2 ring-slate-400 bg-slate-100/70 dark:bg-slate-800/70',
  },
  'In Production': {
    badge:
      'bg-blue-100 text-blue-800 border-blue-200 dark:bg-blue-950/70 dark:text-blue-200 dark:border-blue-800',
    dot: 'bg-blue-600 dark:bg-blue-400',
    shortLabel: 'In Production',
    headerBg: 'bg-blue-50 border-blue-200 dark:bg-blue-950/50 dark:border-blue-900',
    headerText: 'text-blue-900 dark:text-blue-200',
    dropRing: 'ring-2 ring-blue-400 bg-blue-50/70 dark:bg-blue-950/50',
  },
  Ready: {
    badge:
      'bg-amber-100 text-amber-900 border-amber-300 dark:bg-amber-950/70 dark:text-amber-200 dark:border-amber-800',
    dot: 'bg-amber-500 dark:bg-amber-400',
    shortLabel: 'Ready',
    headerBg: 'bg-amber-50 border-amber-200 dark:bg-amber-950/50 dark:border-amber-900',
    headerText: 'text-amber-900 dark:text-amber-200',
    dropRing: 'ring-2 ring-amber-400 bg-amber-50/70 dark:bg-amber-950/50',
  },
  Delivered: {
    badge:
      'bg-emerald-100 text-emerald-800 border-emerald-200 dark:bg-emerald-950/70 dark:text-emerald-200 dark:border-emerald-800',
    dot: 'bg-emerald-600 dark:bg-emerald-400',
    shortLabel: 'Delivered',
    headerBg: 'bg-emerald-50 border-emerald-200 dark:bg-emerald-950/50 dark:border-emerald-900',
    headerText: 'text-emerald-900 dark:text-emerald-200',
    dropRing: 'ring-2 ring-emerald-500 bg-emerald-50/70 dark:bg-emerald-950/50',
  },
  Paid: {
    badge:
      'bg-green-700 text-white border-green-800 dark:bg-green-800 dark:text-green-50 dark:border-green-700',
    dot: 'bg-green-200',
    shortLabel: 'Paid',
    headerBg: 'bg-green-100 border-green-300 dark:bg-green-950/70 dark:border-green-800',
    headerText: 'text-green-950 dark:text-green-100',
    dropRing: 'ring-2 ring-green-700 bg-green-100/70 dark:bg-green-950/60',
  },
};

export function getJobStatusStyle(status: string) {
  return (
    JOB_STATUS_STYLES[status as JobStatusKey] || {
      badge: 'bg-slate-100 text-slate-700 border-slate-200 dark:bg-slate-800 dark:text-slate-200 dark:border-slate-700',
      dot: 'bg-slate-400',
      shortLabel: status,
      headerBg: 'bg-slate-100 border-slate-200 dark:bg-slate-800 dark:border-slate-700',
      headerText: 'text-slate-800 dark:text-slate-100',
      dropRing: 'ring-2 ring-slate-400',
    }
  );
}
