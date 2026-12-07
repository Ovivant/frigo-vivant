import { useEffect, useState } from 'react';
import { Check } from 'lucide-react';

interface ToastProps {
  message: string;
  onDone: () => void;
  durationMs?: number;
}

export function Toast({ message, onDone, durationMs = 2200 }: ToastProps) {
  const [visible, setVisible] = useState(false);

  useEffect(() => {
    requestAnimationFrame(() => setVisible(true));
    const timeout = window.setTimeout(() => {
      setVisible(false);
      window.setTimeout(onDone, 300);
    }, durationMs);
    return () => window.clearTimeout(timeout);
  }, [durationMs, onDone]);

  return (
    <div
      role="status"
      aria-live="polite"
      className={`fixed bottom-24 left-1/2 z-50 flex -translate-x-1/2 items-center gap-2 rounded-[12px] border border-leaf-200 bg-leaf-700 px-5 py-3 text-sm font-bold text-white shadow-lg transition-all duration-300 ${
        visible ? 'translate-y-0 opacity-100' : 'translate-y-4 opacity-0'
      }`}
    >
      <Check aria-hidden className="h-4 w-4 shrink-0" />
      {message}
    </div>
  );
}
