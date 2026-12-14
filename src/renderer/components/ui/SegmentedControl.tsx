import { useId, useRef, type KeyboardEvent } from 'react';

export interface SegmentedOption<T extends string = string> {
  value: T;
  label: string;
  count?: number;
  disabled?: boolean;
}

export interface SegmentedControlProps<T extends string = string> {
  id?: string;
  label?: string;
  ariaLabel?: string;
  options: readonly SegmentedOption<T>[];
  value: T;
  onChange: (value: T) => void;
  className?: string;
}

/**
 * Resolve o próximo índice habilitado ao navegar por teclado (ArrowLeft/Right/Up/Down/Home/End).
 */
export function resolveNextSegmentIndex<T extends string>(
  options: readonly SegmentedOption<T>[],
  currentIndex: number,
  key: string
): number | null {
  const len = options.length;
  if (len === 0) return null;

  let step = 0;
  let start = currentIndex;
  if (key === 'ArrowRight' || key === 'ArrowDown') {
    step = 1;
    start = (currentIndex + 1) % len;
  } else if (key === 'ArrowLeft' || key === 'ArrowUp') {
    step = -1;
    start = (currentIndex - 1 + len) % len;
  } else if (key === 'Home') {
    step = 1;
    start = 0;
  } else if (key === 'End') {
    step = -1;
    start = len - 1;
  } else {
    return null;
  }

  for (let i = 0; i < len; i += 1) {
    const idx = (start + i * step + len) % len;
    if (!options[idx]?.disabled) return idx;
  }
  return null;
}

export function SegmentedControl<T extends string = string>({
  id,
  label,
  ariaLabel,
  options,
  value,
  onChange,
  className = ''
}: SegmentedControlProps<T>) {
  const autoId = useId();
  const groupId = id ?? autoId;
  const labelId = `${groupId}-label`;
  const btnRefs = useRef<Array<HTMLButtonElement | null>>([]);

  const handleKeyDown = (index: number) => (e: KeyboardEvent<HTMLButtonElement>) => {
    const nextIdx = resolveNextSegmentIndex(options, index, e.key);
    if (nextIdx === null) return;
    e.preventDefault();
    const nextOpt = options[nextIdx];
    if (nextOpt) {
      onChange(nextOpt.value);
      btnRefs.current[nextIdx]?.focus();
    }
  };

  return (
    <div className={`space-y-1 ${className}`.trim()}>
      {label && (
        <span
          id={labelId}
          className="block text-[12.5px] font-medium text-[var(--text-primary)]"
        >
          {label}
        </span>
      )}
      <div
        id={groupId}
        role="radiogroup"
        aria-labelledby={label ? labelId : undefined}
        aria-label={!label ? ariaLabel : undefined}
        className="inline-flex h-[32px] items-center rounded-[var(--radius-control)] border border-[var(--border-subtle)] bg-[var(--bg-elevated)] p-0.5 gap-0.5"
      >
        {options.map((opt, idx) => {
          const checked = opt.value === value;
          return (
            <button
              key={opt.value}
              ref={(el) => {
                btnRefs.current[idx] = el;
              }}
              type="button"
              role="radio"
              aria-checked={checked}
              tabIndex={checked ? 0 : -1}
              disabled={opt.disabled}
              onClick={() => onChange(opt.value)}
              onKeyDown={handleKeyDown(idx)}
              className={`cs-focus-ring inline-flex h-full items-center gap-1.5 rounded-[var(--radius-control)] px-2.5 text-[12.5px] font-medium whitespace-nowrap transition-colors cursor-pointer disabled:opacity-45 disabled:cursor-not-allowed ${
                checked
                  ? 'bg-[var(--bg-surface)] text-[var(--text-primary)] border border-[var(--border-subtle)]'
                  : 'border border-transparent text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
              }`}
            >
              <span>{opt.label}</span>
              {opt.count !== undefined && (
                <span className="text-[12px] font-normal tabular-nums text-[var(--text-secondary)]">
                  {opt.count}
                </span>
              )}
            </button>
          );
        })}
      </div>
    </div>
  );
}
