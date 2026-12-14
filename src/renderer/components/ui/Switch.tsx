import { useId } from 'react';

export interface SwitchProps {
  id?: string;
  label: string;
  description?: string;
  checked: boolean;
  disabled?: boolean;
  disabledReason?: string;
  error?: string | null;
  onChange: (checked: boolean) => void;
}

export function Switch({
  id,
  label,
  description,
  checked,
  disabled = false,
  disabledReason,
  error,
  onChange
}: SwitchProps) {
  const autoId = useId();
  const switchId = id ?? autoId;
  const labelId = `${switchId}-label`;
  const errorId = `${switchId}-error`;

  return (
    <div className="space-y-1">
      <div className="flex items-center justify-between gap-3">
        <div className="min-w-0">
          <label
            id={labelId}
            htmlFor={switchId}
            className="block text-[12.5px] font-medium text-[var(--text-primary)] cursor-pointer"
          >
            {label}
          </label>
          {description && <p className="text-[11px] text-[var(--text-muted)]">{description}</p>}
        </div>
        <button
          id={switchId}
          type="button"
          role="switch"
          aria-checked={checked}
          aria-labelledby={labelId}
          aria-invalid={Boolean(error) || undefined}
          aria-describedby={error ? errorId : undefined}
          disabled={disabled}
          title={disabled && disabledReason ? disabledReason : undefined}
          onClick={() => onChange(!checked)}
          className={`cs-focus-ring relative inline-flex h-5 w-9 shrink-0 items-center rounded-full border transition-colors cursor-pointer disabled:opacity-45 disabled:cursor-not-allowed ${
            checked
              ? 'bg-[var(--accent)] border-[var(--accent)]'
              : 'bg-[var(--bg-elevated)] border-[var(--border-strong)]'
          }`}
        >
          <span
            aria-hidden="true"
            className={`inline-block h-3.5 w-3.5 rounded-full bg-[var(--bg-surface)] transition-transform ${
              checked ? 'translate-x-4' : 'translate-x-0.5'
            }`}
          />
        </button>
      </div>
      {error && (
        <p id={errorId} role="alert" className="text-[11px] text-[var(--risk-experimental)]">
          {error}
        </p>
      )}
    </div>
  );
}
