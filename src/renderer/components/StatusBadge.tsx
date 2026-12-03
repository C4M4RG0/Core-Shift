import type { OptimizationState, RiskLevel } from '@shared/types/optimization';

const RISK_META: Record<RiskLevel, { label: string; bg: string; text: string }> = {
  safe: { label: 'Segura', bg: 'rgba(52, 211, 153, 0.14)', text: '#34d399' },
  moderate: { label: 'Moderada', bg: 'rgba(245, 165, 36, 0.14)', text: '#f5a524' },
  advanced: { label: 'Avançada', bg: 'rgba(249, 115, 22, 0.16)', text: '#fb923c' },
  experimental: { label: 'Experimental', bg: 'rgba(244, 63, 94, 0.16)', text: '#f43f5e' }
};

const STATE_META: Record<OptimizationState, { label: string; bg: string; text: string }> = {
  applied: { label: 'Aplicada', bg: 'rgba(52, 211, 153, 0.14)', text: '#34d399' },
  'not-applied': { label: 'Padrão / Não aplicada', bg: 'rgba(148, 163, 184, 0.14)', text: 'var(--text-secondary)' },
  partial: { label: 'Parcial', bg: 'rgba(245, 165, 36, 0.14)', text: '#f5a524' },
  unknown: { label: 'Não detectada', bg: 'rgba(148, 163, 184, 0.1)', text: 'var(--text-muted)' },
  incompatible: { label: 'Incompatível', bg: 'rgba(244, 63, 94, 0.16)', text: '#f43f5e' }
};

export function RiskBadge({ risk }: { risk: RiskLevel }) {
  const m = RISK_META[risk];
  return (
    <span
      className="inline-flex items-center px-2 py-0.5 rounded-full text-[11px] font-medium"
      style={{ backgroundColor: m.bg, color: m.text }}
    >
      {m.label}
    </span>
  );
}

export function OptimizationStateBadge({ state }: { state?: OptimizationState }) {
  const m = STATE_META[state ?? 'unknown'];
  return (
    <span
      className="inline-flex items-center px-2 py-0.5 rounded-full text-[11px] font-medium"
      style={{ backgroundColor: m.bg, color: m.text }}
    >
      {m.label}
    </span>
  );
}
