import { useEffect, useRef, type KeyboardEvent, type ReactNode } from 'react';

export interface TabItem<T extends string = string> {
  id: T;
  label: string;
  count?: number;
  icon?: ReactNode;
  disabled?: boolean;
}

export interface TabsProps<T extends string = string> {
  ariaLabel: string;
  items: readonly TabItem<T>[];
  activeId: T;
  onChange: (id: T) => void;
  variant?: 'section' | 'inline';
  className?: string;
}

/**
 * Resolve o próximo índice de aba habilitada ao navegar por teclado (ArrowLeft/Right/Home/End).
 */
export function resolveNextTabIndex<T extends string>(
  items: readonly TabItem<T>[],
  currentIndex: number,
  key: string
): number | null {
  const len = items.length;
  if (len === 0) return null;

  let step = 0;
  let start = currentIndex;
  if (key === 'ArrowRight') {
    step = 1;
    start = (currentIndex + 1) % len;
  } else if (key === 'ArrowLeft') {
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
    if (!items[idx]?.disabled) return idx;
  }
  return null;
}

export function Tabs<T extends string = string>({
  ariaLabel,
  items,
  activeId,
  onChange,
  variant = 'section',
  className = ''
}: TabsProps<T>) {
  const btnRefs = useRef<Array<HTMLButtonElement | null>>([]);
  const isFirstRender = useRef(true);

  useEffect(() => {
    if (isFirstRender.current) {
      isFirstRender.current = false;
      return;
    }
    const activeIdx = items.findIndex((item) => item.id === activeId);
    const el = activeIdx >= 0 ? btnRefs.current[activeIdx] : null;
    if (el && typeof el.scrollIntoView === 'function') {
      const reduced =
        typeof document !== 'undefined' &&
        document.documentElement.dataset.reducedMotion === 'true';
      el.scrollIntoView({
        behavior: reduced ? 'auto' : 'smooth',
        block: 'nearest',
        inline: 'nearest'
      });
    }
  }, [activeId, items]);

  const handleKeyDown = (index: number) => (e: KeyboardEvent<HTMLButtonElement>) => {
    const nextIdx = resolveNextTabIndex(items, index, e.key);
    if (nextIdx === null) return;
    e.preventDefault();
    const nextItem = items[nextIdx];
    if (nextItem) {
      onChange(nextItem.id);
      btnRefs.current[nextIdx]?.focus();
    }
  };

  const containerClass =
    variant === 'section'
      ? 'flex w-full items-center gap-1 overflow-x-auto overflow-y-hidden border-b border-[var(--border-subtle)]'
      : 'inline-flex max-w-full items-center gap-1 overflow-x-auto overflow-y-hidden border-b border-[var(--border-subtle)]';

  return (
    <div
      role="tablist"
      aria-label={ariaLabel}
      className={`${containerClass} ${className}`.trim()}
    >
      {items.map((item, idx) => {
        const selected = item.id === activeId;
        return (
          <button
            key={item.id}
            ref={(el) => {
              btnRefs.current[idx] = el;
            }}
            type="button"
            role="tab"
            aria-selected={selected}
            tabIndex={selected ? 0 : -1}
            disabled={item.disabled}
            onClick={() => onChange(item.id)}
            onKeyDown={handleKeyDown(idx)}
            className={`cs-focus-ring relative inline-flex shrink-0 whitespace-nowrap items-center gap-1.5 px-3 py-2 text-[12.5px] font-medium transition-colors cursor-pointer disabled:opacity-45 disabled:cursor-not-allowed ${
              selected
                ? 'text-[var(--text-primary)]'
                : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
            }`}
          >
            {item.icon && <span className="shrink-0 inline-flex" aria-hidden="true">{item.icon}</span>}
            <span>{item.label}</span>
            {item.count !== undefined && (
              <span className="text-[11px] text-[var(--text-muted)] cs-display">({item.count})</span>
            )}
            {selected && (
              <span
                aria-hidden="true"
                className="absolute left-0 right-0 bottom-0 h-[2px] bg-[var(--accent)]"
              />
            )}
          </button>
        );
      })}
    </div>
  );
}
