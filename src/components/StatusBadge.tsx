import { getJobStatusStyle } from '../utils/statusStyles.ts';

export function StatusBadge({ status }: { status: string }) {
  const style = getJobStatusStyle(status);
  return (
    <span
      className={`inline-flex items-center gap-1.5 px-2 py-0.5 rounded-full text-[11px] font-medium border whitespace-nowrap ${style.badge}`}
    >
      <span className={`w-1.5 h-1.5 rounded-full shrink-0 ${style.dot}`} aria-hidden="true" />
      <span>{style.shortLabel}</span>
    </span>
  );
}
