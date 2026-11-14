import { AlertTriangle } from 'lucide-react';
import { useEffect, useRef } from 'react';

interface ConfirmDialogProps {
  title: string;
  message: string;
  confirmLabel: string;
  onConfirm: () => void;
  onCancel: () => void;
  destructive?: boolean;
  confirmDisabled?: boolean;
}

export function ConfirmDialog({ title, message, confirmLabel, onConfirm, onCancel, destructive, confirmDisabled }: ConfirmDialogProps) {
  const cancelButtonRef = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    const originalOverflow = document.body.style.overflow;
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') onCancel();
    };

    document.body.style.overflow = 'hidden';
    cancelButtonRef.current?.focus();
    window.addEventListener('keydown', handleKeyDown);
    return () => {
      document.body.style.overflow = originalOverflow;
      window.removeEventListener('keydown', handleKeyDown);
    };
  }, [onCancel]);

  return (
    <div className="fixed inset-0 z-50 flex items-end justify-center bg-black/40 p-4 sm:items-center" onClick={onCancel}>
      <div
        className="w-full max-w-sm animate-slide-up rounded-[16px] bg-white p-5 shadow-xl"
        role="alertdialog"
        aria-modal="true"
        aria-labelledby="confirm-dialog-title"
        aria-describedby="confirm-dialog-message"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-start gap-3">
          <div className={`grid h-10 w-10 shrink-0 place-items-center rounded-[8px] ${destructive ? 'bg-red-100 text-red-600' : 'bg-leaf-100 text-leaf-700'}`}>
            <AlertTriangle aria-hidden className="h-5 w-5" />
          </div>
          <div>
            <h3 id="confirm-dialog-title" className="text-lg font-black text-stone-950">{title}</h3>
            <p id="confirm-dialog-message" className="mt-1 text-sm leading-6 text-stone-600">{message}</p>
          </div>
        </div>
        <div className="mt-5 grid grid-cols-2 gap-3">
          <button ref={cancelButtonRef} type="button" className="secondary-button" onClick={onCancel}>
            Annuler
          </button>
          <button
            type="button"
            className={destructive ? 'danger-button !min-h-14' : 'primary-button'}
            onClick={onConfirm}
            disabled={confirmDisabled}
          >
            {confirmLabel}
          </button>
        </div>
      </div>
    </div>
  );
}
