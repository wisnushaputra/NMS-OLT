export type ToastTone = 'success' | 'warning' | 'error';

export interface ToastInput {
  tone: ToastTone;
  title: string;
  detail?: string;
}

export interface ToastItem extends ToastInput {
  id: number;
}

const TONE_META: Record<ToastTone, { bg: string; fg: string; border: string }> = {
  success: {
    bg: 'var(--badge-online-bg)',
    fg: 'var(--badge-online-fg)',
    border: 'var(--badge-online-border)'
  },
  warning: {
    bg: 'var(--badge-warn-bg)',
    fg: 'var(--badge-warn-fg)',
    border: 'var(--badge-warn-border)'
  },
  error: {
    bg: 'var(--badge-crit-bg)',
    fg: 'var(--badge-crit-fg)',
    border: 'var(--badge-crit-border)'
  }
};

function ToneIcon({ tone }: { tone: ToastTone }) {
  if (tone === 'success') {
    return (
      <svg width="16" height="16" viewBox="0 0 16 16" fill="none" aria-hidden="true">
        <circle cx="8" cy="8" r="6.5" stroke="currentColor" strokeWidth="1.5" />
        <path
          d="M5 8.2L7 10.2L11.2 6"
          stroke="currentColor"
          strokeWidth="1.6"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
      </svg>
    );
  }

  if (tone === 'warning') {
    return (
      <svg width="16" height="16" viewBox="0 0 16 16" fill="none" aria-hidden="true">
        <path
          d="M8 2.2L14 13H2L8 2.2Z"
          stroke="currentColor"
          strokeWidth="1.5"
          strokeLinejoin="round"
        />
        <line x1="8" y1="6.3" x2="8" y2="9.4" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" />
        <circle cx="8" cy="11.2" r="0.8" fill="currentColor" />
      </svg>
    );
  }

  return (
    <svg width="16" height="16" viewBox="0 0 16 16" fill="none" aria-hidden="true">
      <circle cx="8" cy="8" r="6.5" stroke="currentColor" strokeWidth="1.5" />
      <path
        d="M5.7 5.7L10.3 10.3M10.3 5.7L5.7 10.3"
        stroke="currentColor"
        strokeWidth="1.5"
        strokeLinecap="round"
      />
    </svg>
  );
}

export function ToastViewport({
  toasts,
  onDismiss
}: {
  toasts: ToastItem[];
  onDismiss: (id: number) => void;
}) {
  if (toasts.length === 0) return null;

  return (
    <div
      aria-label="Notifikasi aktivitas"
      className="fixed bottom-20 lg:bottom-4 right-4 z-[60] flex flex-col gap-2 w-[calc(100vw-2rem)] max-w-sm pointer-events-none"
    >
      {toasts.map((toast) => {
        const tone = TONE_META[toast.tone];
        return (
          <div
            key={toast.id}
            role={toast.tone === 'error' ? 'alert' : 'status'}
            aria-live={toast.tone === 'error' ? 'assertive' : 'polite'}
            className="pointer-events-auto rounded-md border px-3.5 py-2.5 flex items-start gap-2.5 shadow-md"
            style={{
              backgroundColor: 'var(--bg-surface)',
              borderColor: tone.border,
              color: 'var(--text-primary)'
            }}
          >
            <span
              className="mt-0.5 shrink-0 inline-flex items-center justify-center w-6 h-6 rounded border"
              style={{
                backgroundColor: tone.bg,
                color: tone.fg,
                borderColor: tone.border
              }}
            >
              <ToneIcon tone={toast.tone} />
            </span>

            <div className="flex-1 min-w-0">
              <p className="text-xs font-semibold leading-snug">{toast.title}</p>
              {toast.detail && (
                <p
                  className="text-xs mt-0.5 leading-snug break-words"
                  style={{ color: 'var(--text-secondary)' }}
                >
                  {toast.detail}
                </p>
              )}
            </div>

            <button
              type="button"
              onClick={() => onDismiss(toast.id)}
              aria-label="Tutup notifikasi"
              className="shrink-0 min-w-[32px] min-h-[32px] -mr-1 -mt-1 inline-flex items-center justify-center rounded border border-transparent hover:border-current"
              style={{ color: 'var(--text-secondary)' }}
            >
              <svg width="14" height="14" viewBox="0 0 14 14" fill="none" aria-hidden="true">
                <path
                  d="M3.5 3.5L10.5 10.5M10.5 3.5L3.5 10.5"
                  stroke="currentColor"
                  strokeWidth="1.5"
                  strokeLinecap="round"
                />
              </svg>
            </button>
          </div>
        );
      })}
    </div>
  );
}
