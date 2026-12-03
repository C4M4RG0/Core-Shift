import type { ReactNode } from 'react';

interface MetricCardProps {
  label: string;
  value: string;
  sublabel?: string;
  icon?: ReactNode;
  percent?: number | null;
  accentColor?: string;
  tooltip?: string;
}

export function MetricCard({
  label,
  value,
  sublabel,
  icon,
  percent,
  accentColor,
  tooltip
}: MetricCardProps) {
  const clamped =
    percent !== undefined && percent !== null && Number.isFinite(percent)
      ? Math.min(100, Math.max(0, percent))
      : null;

  return (
    <div
      className="card p-4 flex flex-col justify-between gap-3 transition-colors"
      title={tooltip}
    >
      <div className="flex items-center justify-between gap-2">
        <span className="text-xs font-medium uppercase tracking-wider text-[var(--text-secondary)]">
          {label}
        </span>
        {icon && <span className="text-[var(--text-muted)]">{icon}</span>}
      </div>

      <div>
        <div className="mono-num text-2xl font-semibold tracking-tight text-[var(--text-primary)]">
          {value}
        </div>
        {sublabel && (
          <div className="text-xs text-[var(--text-secondary)] mt-0.5 truncate" title={sublabel}>
            {sublabel}
          </div>
        )}
      </div>

      {clamped !== null && (
        <div className="h-1.5 w-full rounded-full bg-[var(--bg-elevated)] overflow-hidden">
          <div
            className="h-full rounded-full transition-all duration-300"
            style={{
              width: `${clamped}%`,
              backgroundColor: accentColor ?? 'var(--accent)'
            }}
          />
        </div>
      )}
    </div>
  );
}
