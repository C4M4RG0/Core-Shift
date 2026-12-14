import type { OptimizationState } from '@shared/types/optimization';

interface StateBadgeMeta {
  label: string;
  bg: string;
  color: string;
}

const STATE_BADGE_META: Record<OptimizationState, StateBadgeMeta> = {
  applied: {
    label: 'Aplicada',
    bg: 'var(--risk-safe-bg)',
    color: 'var(--risk-safe)'
  },
  'not-applied': {
    label: 'Não aplicada',
    bg: 'var(--neutral-bg)',
    color: 'var(--text-secondary)'
  },
  partial: {
    label: 'Parcial',
    bg: 'var(--risk-moderate-bg)',
    color: 'var(--risk-moderate)'
  },
  unknown: {
    label: 'Não detectada',
    bg: 'var(--neutral-bg)',
    color: 'var(--text-muted)'
  },
  incompatible: {
    label: 'Incompatível',
    bg: 'var(--risk-experimental-bg)',
    color: 'var(--risk-experimental)'
  }
};

export interface StateBadgeProps {
  state?: OptimizationState;
  className?: string;
}

export function StateBadge({ state = 'unknown', className = '' }: StateBadgeProps) {
  const meta = STATE_BADGE_META[state];
  return (
    <span
      className={`inline-flex items-center px-2 py-0.5 rounded-[var(--radius-control)] text-[11px] font-medium ${className}`.trim()}
      style={{ backgroundColor: meta.bg, color: meta.color }}
    >
      {meta.label}
    </span>
  );
}
