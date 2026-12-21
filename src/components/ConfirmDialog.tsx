import { useState } from 'react';
import { AlertTriangle, RotateCcw } from 'lucide-react';
import { Modal } from './Modal.tsx';

export interface ConfirmDialogState {
  title: string;
  message: string;
  confirmLabel?: string;
  tone?: 'danger' | 'primary';
  onConfirm: () => Promise<void> | void;
}

export function ConfirmDialog({
  dialog,
  busy = false,
  onClose,
  onConfirm,
}: {
  dialog: ConfirmDialogState | null;
  busy?: boolean;
  onClose: () => void;
  onConfirm: () => void;
}) {
  if (!dialog) return null;
  const isDanger = dialog.tone !== 'primary';

  return (
    <Modal open={Boolean(dialog)} onClose={onClose} title={dialog.title} maxWidth="max-w-md">
      <div className="space-y-4">
        <div className="flex items-start gap-3">
          <div
            className={`w-9 h-9 rounded-full flex items-center justify-center shrink-0 ${
              isDanger
                ? 'bg-red-100 text-red-700 dark:bg-red-950/70 dark:text-red-300'
                : 'bg-indigo-100 text-indigo-700 dark:bg-indigo-950/70 dark:text-indigo-300'
            }`}
          >
            {isDanger ? <AlertTriangle className="w-5 h-5" /> : <RotateCcw className="w-5 h-5" />}
          </div>
          <p className="text-sm text-slate-700 dark:text-slate-200 leading-relaxed pt-1">
            {dialog.message}
          </p>
        </div>

        <div className="flex justify-end gap-2 pt-3 border-t border-slate-200 dark:border-slate-700">
          <button
            type="button"
            disabled={busy}
            onClick={onClose}
            className="px-3.5 py-1.5 text-xs font-medium text-slate-700 dark:text-slate-200 bg-white dark:bg-slate-800 border border-slate-300 dark:border-slate-600 rounded-lg hover:bg-slate-50 dark:hover:bg-slate-700 disabled:opacity-50"
          >
            Cancel
          </button>
          <button
            type="button"
            disabled={busy}
            onClick={onConfirm}
            className={`px-4 py-1.5 text-xs font-semibold text-white rounded-lg disabled:opacity-50 ${
              isDanger ? 'bg-red-600 hover:bg-red-700' : 'bg-indigo-700 hover:bg-indigo-800'
            }`}
          >
            {busy ? 'Please wait...' : dialog.confirmLabel || 'Confirm'}
          </button>
        </div>
      </div>
    </Modal>
  );
}

export function useConfirmDialog() {
  const [dialog, setDialog] = useState<ConfirmDialogState | null>(null);
  const [busy, setBusy] = useState(false);

  const requestConfirm = (next: ConfirmDialogState) => {
    setDialog(next);
  };

  const handleConfirm = async () => {
    if (!dialog) return;
    setBusy(true);
    try {
      await dialog.onConfirm();
      setDialog(null);
    } finally {
      setBusy(false);
    }
  };

  const confirmProps = {
    dialog,
    busy,
    onClose: () => {
      if (!busy) setDialog(null);
    },
    onConfirm: () => void handleConfirm(),
  };

  return { confirmProps, requestConfirm };
}
