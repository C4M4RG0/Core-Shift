import type { ReactNode } from 'react';

export interface PageHeaderProps {
  title: string;
  description?: string;
  actions?: ReactNode;
  className?: string;
}

export function PageHeader({ title, description, actions, className = '' }: PageHeaderProps) {
  return (
    <header
      className={`flex items-start justify-between flex-wrap gap-3 pb-3 border-b border-[var(--border-subtle)] ${className}`.trim()}
    >
      <div className="min-w-0 space-y-0.5">
        <h1 className="cs-display text-[22px] leading-tight font-semibold text-[var(--text-primary)] truncate">
          {title}
        </h1>
        {description && (
          <p className="text-[12.5px] text-[var(--text-secondary)] truncate" title={description}>
            {description}
          </p>
        )}
      </div>
      {actions && <div className="flex items-center gap-2 flex-wrap shrink-0">{actions}</div>}
    </header>
  );
}
