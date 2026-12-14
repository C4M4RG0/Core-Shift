import type { HTMLAttributes, ReactNode } from 'react';

export interface PanelProps extends HTMLAttributes<HTMLDivElement> {
  title?: string;
  description?: string;
  actions?: ReactNode;
  padded?: boolean;
  children?: ReactNode;
}

export function Panel({
  title,
  description,
  actions,
  padded = true,
  className = '',
  children,
  ...rest
}: PanelProps) {
  return (
    <section
      className={`bg-[var(--bg-surface)] border border-[var(--border-subtle)] rounded-[var(--radius-container)] ${
        padded ? 'p-4' : ''
      } ${className}`.trim()}
      {...rest}
    >
      {(title || description || actions) && (
        <div
          className={`flex items-start justify-between flex-wrap gap-2 ${
            padded ? 'mb-3' : 'p-4 pb-3 border-b border-[var(--border-subtle)]'
          }`}
        >
          <div className="min-w-0 space-y-0.5">
            {title && (
              <h2 className="text-[14px] font-semibold text-[var(--text-primary)]">{title}</h2>
            )}
            {description && (
              <p className="text-[12.5px] text-[var(--text-secondary)]">{description}</p>
            )}
          </div>
          {actions && <div className="flex items-center gap-2 shrink-0">{actions}</div>}
        </div>
      )}
      {children}
    </section>
  );
}
