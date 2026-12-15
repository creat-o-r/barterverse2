import { AlertCircle, CheckCircle2, Info, X } from 'lucide-react';

export interface ToastMessage {
  id: string;
  tone: 'success' | 'error' | 'info';
  title: string;
  detail?: string;
}

interface ToastContainerProps {
  toasts: ToastMessage[];
  onDismiss: (id: string) => void;
}

export function ToastContainer({ toasts, onDismiss }: ToastContainerProps) {
  if (toasts.length === 0) return null;

  return (
    <div
      aria-live="polite"
      className="fixed bottom-4 right-4 z-50 flex flex-col gap-2 max-w-sm w-[calc(100vw-2rem)] pointer-events-none"
    >
      {toasts.map((t) => {
        const accent =
          t.tone === 'success'
            ? 'var(--accent-emerald)'
            : t.tone === 'error'
              ? 'var(--accent-rose)'
              : 'var(--brand-primary)';
        const Icon =
          t.tone === 'success' ? CheckCircle2 : t.tone === 'error' ? AlertCircle : Info;

        return (
          <div
            key={t.id}
            className="pointer-events-auto bv-card px-3.5 py-2.5 flex items-start gap-2.5 shadow-lg"
            style={{ borderLeftWidth: '4px', borderLeftColor: accent }}
          >
            <Icon className="w-4 h-4 mt-0.5 shrink-0" style={{ color: accent }} />
            <div className="min-w-0 flex-1">
              <p className="text-sm font-semibold text-[var(--text-primary)]">{t.title}</p>
              {t.detail ? (
                <p className="text-xs text-[var(--text-secondary)] mt-0.5 break-words">{t.detail}</p>
              ) : null}
            </div>
            <button
              type="button"
              onClick={() => onDismiss(t.id)}
              className="bv-btn bv-btn-ghost p-1 rounded"
              aria-label="Dismiss notification"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </div>
        );
      })}
    </div>
  );
}
