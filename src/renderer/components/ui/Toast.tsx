import { X } from 'lucide-react';

export type ToastTone = 'neutral' | 'safe' | 'moderate' | 'danger';

export interface ToastProps {
  message: string;
  detail?: string;
  tone?: ToastTone;
  onDismiss?: () => void;
  className?: string;
}

const TONE_BORDER: Record<ToastTone, string> = {
  neutral: 'var(--border-strong)',
  safe: 'var(--risk-safe)',
  moderate: 'var(--risk-moderate)',
  danger: 'var(--risk-experimental)'
};

const TONE_TEXT: Record<ToastTone, string> = {
  neutral: 'var(--text-primary)',
  safe: 'var(--risk-safe)',
  moderate: 'var(--risk-moderate)',
  danger: 'var(--risk-experimental)'
};

export function Toast({
  message,
  detail,
  tone = 'neutral',
  onDismiss,
  className = ''
}: ToastProps) {
  return (
    <div
      role={tone === 'danger' ? 'alert' : 'status'}
      aria-live={tone === 'danger' ? 'assertive' : 'polite'}
      className={`flex items-start justify-between gap-3 px-3.5 py-2.5 rounded-[var(--radius-container)] bg-[var(--bg-elevated)] border text-[12.5px] ${className}`.trim()}
      style={{ borderColor: TONE_BORDER[tone] }}
    >
      <div className="min-w-0 space-y-0.5">
        <div className="font-medium" style={{ color: TONE_TEXT[tone] }}>
          {message}
        </div>
        {detail && <div className="text-[11px] text-[var(--text-secondary)]">{detail}</div>}
      </div>
      {onDismiss && (
        <button
          type="button"
          onClick={onDismiss}
          aria-label="Fechar aviso"
          className="cs-focus-ring p-0.5 rounded-[var(--radius-control)] text-[var(--text-muted)] hover:text-[var(--text-primary)] cursor-pointer shrink-0"
        >
          <X className="w-3.5 h-3.5" aria-hidden="true" />
        </button>
      )}
    </div>
  );
}
