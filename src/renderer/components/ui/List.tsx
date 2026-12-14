import type { HTMLAttributes, ReactNode } from 'react';

export interface ListProps extends HTMLAttributes<HTMLDivElement> {
  ariaLabel?: string;
  children?: ReactNode;
}

export function List({ ariaLabel, className = '', children, ...rest }: ListProps) {
  return (
    <div
      role="list"
      aria-label={ariaLabel}
      className={`divide-y divide-[var(--border-subtle)] border-y border-[var(--border-subtle)] ${className}`.trim()}
      {...rest}
    >
      {children}
    </div>
  );
}

export interface ListRowProps extends HTMLAttributes<HTMLDivElement> {
  selected?: boolean;
  children?: ReactNode;
}

export function ListRow({ selected = false, className = '', children, ...rest }: ListRowProps) {
  return (
    <div
      role="listitem"
      className={`py-2.5 px-3 flex items-center justify-between gap-3 transition-colors ${
        selected ? 'bg-[var(--bg-elevated)]' : 'hover:bg-[var(--bg-hover)]'
      } ${className}`.trim()}
      {...rest}
    >
      {children}
    </div>
  );
}
