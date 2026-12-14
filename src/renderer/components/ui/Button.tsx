import type { ButtonHTMLAttributes, ReactNode, Ref } from 'react';
import { Loader2 } from 'lucide-react';

export type ButtonVariant = 'primary' | 'secondary' | 'ghost' | 'danger';
export type ButtonSize = 'sm' | 'md';

export interface ButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  ref?: Ref<HTMLButtonElement>;
  variant?: ButtonVariant;
  size?: ButtonSize;
  loading?: boolean;
  icon?: ReactNode;
  disabledReason?: string;
}

const SIZE_CLASSES: Record<ButtonSize, string> = {
  sm: 'h-[32px] px-2.5 text-[12.5px] gap-1.5',
  md: 'h-[34px] px-3.5 text-[12.5px] gap-1.5'
};

const VARIANT_CLASSES: Record<ButtonVariant, string> = {
  primary:
    'bg-[var(--fill-primary)] text-[var(--on-primary)] border border-transparent font-medium hover:opacity-90',
  secondary:
    'bg-[var(--bg-elevated)] text-[var(--text-primary)] border border-[var(--border-subtle)] hover:border-[var(--border-strong)]',
  ghost:
    'bg-transparent text-[var(--text-secondary)] border border-transparent hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)]',
  danger:
    'bg-[var(--danger-fill)] text-[var(--on-danger)] border border-transparent font-medium hover:opacity-90'
};

export function Button({
  ref,
  variant = 'secondary',
  size = 'md',
  loading = false,
  icon,
  disabled,
  disabledReason,
  title,
  type = 'button',
  className = '',
  children,
  ...rest
}: ButtonProps) {
  const isDisabled = Boolean(disabled || loading);
  const resolvedTitle = isDisabled && disabledReason ? disabledReason : title;

  return (
    <button
      ref={ref}
      type={type}
      disabled={isDisabled}
      aria-busy={loading || undefined}
      title={resolvedTitle}
      className={`cs-focus-ring inline-flex items-center justify-center rounded-[var(--radius-control)] transition-colors cursor-pointer ${
        loading ? 'opacity-80 cursor-wait' : 'disabled:opacity-45 disabled:cursor-not-allowed'
      } ${SIZE_CLASSES[size]} ${VARIANT_CLASSES[variant]} ${className}`.trim()}
      {...rest}
    >
      {loading ? (
        <Loader2 className="w-3.5 h-3.5 shrink-0 animate-spin" aria-hidden="true" />
      ) : (
        icon && <span className="shrink-0 inline-flex items-center" aria-hidden="true">{icon}</span>
      )}
      {children}
    </button>
  );
}
