import { useId, type SelectHTMLAttributes } from 'react';

export interface SelectOption {
  value: string;
  label: string;
  disabled?: boolean;
}

export interface SelectProps extends Omit<SelectHTMLAttributes<HTMLSelectElement>, 'id'> {
  id?: string;
  label: string;
  options: readonly SelectOption[];
  error?: string | null;
  hint?: string;
}

export function Select({
  id,
  label,
  options,
  error,
  hint,
  className = '',
  ...rest
}: SelectProps) {
  const autoId = useId();
  const selectId = id ?? autoId;
  const errorId = `${selectId}-error`;
  const hintId = `${selectId}-hint`;
  const describedBy = error ? errorId : hint ? hintId : undefined;

  return (
    <div className="space-y-1">
      <label
        htmlFor={selectId}
        className="block text-[12.5px] font-medium text-[var(--text-primary)]"
      >
        {label}
      </label>
      <select
        id={selectId}
        aria-invalid={Boolean(error) || undefined}
        aria-describedby={describedBy}
        className={`cs-focus-ring h-[32px] w-full px-2.5 rounded-[var(--radius-control)] bg-[var(--bg-elevated)] border text-[12.5px] text-[var(--text-primary)] outline-none ${
          error ? 'border-[var(--risk-experimental)]' : 'border-[var(--border-subtle)] focus:border-[var(--accent)]'
        } ${className}`.trim()}
        {...rest}
      >
        {options.map((opt) => (
          <option key={opt.value} value={opt.value} disabled={opt.disabled}>
            {opt.label}
          </option>
        ))}
      </select>
      {error ? (
        <p id={errorId} role="alert" className="text-[11px] text-[var(--risk-experimental)]">
          {error}
        </p>
      ) : hint ? (
        <p id={hintId} className="text-[11px] text-[var(--text-muted)]">
          {hint}
        </p>
      ) : null}
    </div>
  );
}
