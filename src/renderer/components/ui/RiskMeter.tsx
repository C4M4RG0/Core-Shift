import type { RiskLevel } from '@shared/types/optimization';

interface RiskMeterMeta {
  bars: 1 | 2 | 3 | 4;
  label: string;
  ariaRisk: string;
  color: string;
}

const RISK_METER_META: Record<RiskLevel, RiskMeterMeta> = {
  safe: {
    bars: 1,
    label: 'Segura',
    ariaRisk: 'seguro',
    color: 'var(--risk-safe)'
  },
  moderate: {
    bars: 2,
    label: 'Moderada',
    ariaRisk: 'moderado',
    color: 'var(--risk-moderate)'
  },
  advanced: {
    bars: 3,
    label: 'Avançada',
    ariaRisk: 'avançado',
    color: 'var(--risk-advanced)'
  },
  experimental: {
    bars: 4,
    label: 'Experimental',
    ariaRisk: 'experimental',
    color: 'var(--risk-experimental)'
  }
};

export interface RiskMeterProps {
  level: RiskLevel;
  className?: string;
}

/**
 * Assinatura visual do CoreShift: quatro barras de 4×12 px com 2 px de espaço,
 * preenchidas até o nível de risco, sempre acompanhadas de rótulo textual e aria-label.
 */
export function RiskMeter({ level, className = '' }: RiskMeterProps) {
  const meta = RISK_METER_META[level];
  const ariaLabel = `Risco ${meta.ariaRisk}, ${meta.bars} de 4`;

  return (
    <span
      role="img"
      aria-label={ariaLabel}
      className={`inline-flex items-center gap-2 ${className}`.trim()}
    >
      <span className="inline-flex items-end gap-[2px]" aria-hidden="true">
        {[1, 2, 3, 4].map((index) => {
          const filled = index <= meta.bars;
          return (
            <span
              key={index}
              className="inline-block w-[4px] h-[12px] rounded-[1px]"
              style={{
                backgroundColor: filled ? meta.color : 'var(--border-subtle)'
              }}
            />
          );
        })}
      </span>
      <span className="text-[11px] font-medium" style={{ color: meta.color }}>
        {meta.label}
      </span>
    </span>
  );
}
