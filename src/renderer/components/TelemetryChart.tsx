import {
  Area,
  AreaChart,
  CartesianGrid,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis
} from 'recharts';
import { formatDecimal } from '@renderer/lib/format';
import { Panel } from '@renderer/components/ui';

export interface ChartSeries {
  key: string;
  label: string;
  color: string;
}

interface TelemetryChartProps {
  title: string;
  subtitle?: string;
  data: Array<Record<string, number | string | null>>;
  series: readonly ChartSeries[];
  yDomain?: [number, number] | ['auto', 'auto'];
  unit?: string;
  height?: number;
}

export function TelemetryChart({
  title,
  subtitle,
  data,
  series,
  yDomain = [0, 100],
  unit = '%',
  height = 190
}: TelemetryChartProps) {
  return (
    <Panel className="flex flex-col gap-3">
      <div className="flex items-center justify-between gap-3 flex-wrap">
        <div>
          <h3 className="text-[14px] font-semibold text-[var(--text-primary)]">{title}</h3>
          {subtitle && <p className="text-[12.5px] text-[var(--text-secondary)]">{subtitle}</p>}
        </div>
        <div className="flex items-center gap-3 flex-wrap">
          {series.map((s) => (
            <div key={s.key} className="flex items-center gap-1.5 text-[12.5px] text-[var(--text-secondary)]">
              <svg width="10" height="10" viewBox="0 0 10 10" aria-hidden="true" className="shrink-0">
                <circle cx="5" cy="5" r="4" fill={s.color} />
              </svg>
              <span>{s.label}</span>
            </div>
          ))}
        </div>
      </div>

      <div style={{ width: '100%', height }}>
        {data.length < 2 ? (
          <div className="h-full flex items-center justify-center text-[12.5px] text-[var(--text-muted)]">
            Coletando amostras em tempo real…
          </div>
        ) : (
          <ResponsiveContainer width="100%" height="100%">
            <AreaChart data={data} margin={{ top: 6, right: 8, left: -14, bottom: 0 }}>
              <defs>
                {series.map((s) => (
                  <linearGradient key={s.key} id={`grad-${s.key}`} x1="0" y1="0" x2="0" y2="1">
                    <stop offset="5%" stopColor={s.color} stopOpacity={0.22} />
                    <stop offset="95%" stopColor={s.color} stopOpacity={0.0} />
                  </linearGradient>
                ))}
              </defs>
              <CartesianGrid stroke="var(--border-subtle)" strokeDasharray="3 3" vertical={false} />
              <XAxis
                dataKey="label"
                tick={{ fontSize: 11, fill: 'var(--text-muted)' }}
                tickLine={false}
                axisLine={false}
                minTickGap={36}
              />
              <YAxis
                domain={yDomain}
                tick={{ fontSize: 11, fill: 'var(--text-muted)' }}
                tickLine={false}
                axisLine={false}
                tickFormatter={(v) => `${v}${unit}`}
              />
              <Tooltip
                contentStyle={{
                  backgroundColor: 'var(--bg-elevated)',
                  border: '1px solid var(--border-strong)',
                  borderRadius: 6,
                  fontSize: 12,
                  color: 'var(--text-primary)'
                }}
                formatter={(val) =>
                  typeof val === 'number' ? `${formatDecimal(val, 1)} ${unit}`.trim() : 'Não disponível'
                }
              />
              {series.map((s) => (
                <Area
                  key={s.key}
                  type="monotone"
                  dataKey={s.key}
                  name={s.label}
                  stroke={s.color}
                  strokeWidth={1.75}
                  fill={`url(#grad-${s.key})`}
                  isAnimationActive={false}
                  connectNulls
                />
              ))}
            </AreaChart>
          </ResponsiveContainer>
        )}
      </div>
    </Panel>
  );
}
