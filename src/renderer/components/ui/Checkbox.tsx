import { useId, type InputHTMLAttributes } from 'react';

export interface CheckboxProps extends Omit<InputHTMLAttributes<HTMLInputElement>, 'type' | 'id'> {
  id?: string;
  label: string;
  description?: string;
  error?: string | null;
}

export function Checkbox({
  id,
  label,
  description,
  error,
  className = '',
  ...rest
}: CheckboxProps) {
  const autoId = useId();
  const inputId = id ?? autoId;
  const errorId = `${inputId}-error`;

  return (
    <div className="space-y-1">
      <label
        htmlFor={inputId}
        className="inline-flex items-start gap-2 cursor-pointer select-none text-[12.5px] text-[var(--text-primary)]"
      >
        <input
          id={inputId}
          type="checkbox"
          aria-invalid={Boolean(error) || undefined}
          aria-describedby={error ? errorId : undefined}
          className={`cs-focus-ring mt-0.5 accent-[var(--accent)] rounded-[var(--radius-control)] cursor-pointer ${className}`.trim()}
          {...rest}
        />
        <span className="space-y-0.5">
          <span className="block">{label}</span>
          {description && <span className="block text-[11px] text-[var(--text-muted)]">{description}</span>}
        </span>
      </label>
      {error && (
        <p id={errorId} role="alert" className="text-[11px] text-[var(--risk-experimental)]">
          {error}
        </p>
      )}
    </div>
  );
}
