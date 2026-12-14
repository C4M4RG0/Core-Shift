import { useId, type InputHTMLAttributes } from 'react';

export interface TextFieldProps extends Omit<InputHTMLAttributes<HTMLInputElement>, 'id'> {
  id?: string;
  label: string;
  error?: string | null;
  hint?: string;
}

export function TextField({
  id,
  label,
  error,
  hint,
  className = '',
  ...rest
}: TextFieldProps) {
  const autoId = useId();
  const inputId = id ?? autoId;
  const errorId = `${inputId}-error`;
  const hintId = `${inputId}-hint`;
  const describedBy = error ? errorId : hint ? hintId : undefined;

  return (
    <div className="space-y-1">
      <label
        htmlFor={inputId}
        className="block text-[12.5px] font-medium text-[var(--text-primary)]"
      >
        {label}
      </label>
      <input
        id={inputId}
        aria-invalid={Boolean(error) || undefined}
        aria-describedby={describedBy}
        className={`cs-focus-ring h-[32px] w-full px-3 rounded-[var(--radius-control)] bg-[var(--bg-elevated)] border text-[12.5px] text-[var(--text-primary)] placeholder:text-[var(--text-muted)] outline-none ${
          error ? 'border-[var(--risk-experimental)]' : 'border-[var(--border-subtle)] focus:border-[var(--accent)]'
        } ${className}`.trim()}
        {...rest}
      />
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
