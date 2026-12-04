import { useEffect, useState } from 'react';
import {
  AlertTriangle,
  BatteryCharging,
  Info,
  Moon,
  RefreshCw,
  Zap
} from 'lucide-react';
import type { BatterySleepReport } from '@shared/types/battery-sleep';
import { MetricCard } from '@renderer/components/MetricCard';
import { TelemetryChart } from '@renderer/components/TelemetryChart';
import { formatDateTime, formatPercent, textOrUnavailable, UNAVAILABLE } from '@renderer/lib/format';

export function PowerPage() {
  const [days, setDays] = useState<number>(14);
  const [report, setReport] = useState<BatterySleepReport | null>(null);
  const [loading, setLoading] = useState<boolean>(false);
  const [error, setError] = useState<string | null>(null);

  const load = async (d: number) => {
    setLoading(true);
    setError(null);
    try {
      const data = await window.coreshift.batterySleep.query(d);
      setReport(data);
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void load(days);
  }, [days]);

  const bat = report?.battery;
  const trendData = (report?.trend ?? []).map((p) => ({
    label: new Date(p.ts).toLocaleDateString('pt-BR', { day: '2-digit', month: '2-digit' }),
    health: p.healthPct
  }));

  return (
    <div className="space-y-5 max-w-[1440px] mx-auto">
      {/* Cabeçalho e período */}
      <div className="flex items-center justify-between flex-wrap gap-3">
        <div>
          <h2 className="text-base font-semibold">Energia, bateria e histórico de suspensão</h2>
          <p className="text-xs text-[var(--text-secondary)]">
            Leitura de bateria e histórico de suspensão. A troca de planos de energia com restauração está disponível no módulo Gaming.
          </p>
        </div>

        <div className="flex items-center gap-2 text-xs">
          <div className="flex items-center rounded-lg bg-[var(--bg-surface)] border border-[var(--border-subtle)] p-0.5">
            {[7, 14, 30].map((d) => (
              <button
                key={d}
                type="button"
                onClick={() => setDays(d)}
                className="px-2.5 py-1 rounded-md mono-num cursor-pointer"
                style={{
                  backgroundColor: days === d ? 'var(--accent-soft)' : 'transparent',
                  color: days === d ? 'var(--accent)' : 'var(--text-secondary)'
                }}
              >
                {d}d
              </button>
            ))}
          </div>

          <button
            type="button"
            onClick={() => void load(days)}
            disabled={loading}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)] cursor-pointer disabled:opacity-50"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
            Atualizar
          </button>
        </div>
      </div>

      {error && <div className="card p-3 text-xs text-[var(--danger)] border-[var(--danger)]">{error}</div>}

      {/* Plano de energia ativo + resumo */}
      <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4">
        <MetricCard
          label="Plano de energia ativo"
          value={textOrUnavailable(report?.powerPlan.name)}
          sublabel={report?.powerPlan.guid ? `GUID: ${report.powerPlan.guid}` : 'Via powercfg /getactivescheme'}
          icon={<Zap className="w-4 h-4" />}
        />

        <MetricCard
          label="Capacidade de projeto"
          value={bat?.designCapacityMWh ? `${bat.designCapacityMWh.toLocaleString('pt-BR')} mWh` : UNAVAILABLE}
          sublabel={bat?.name ? `${bat.name}${bat.chemistry ? ` (${bat.chemistry})` : ''}` : 'Bateria ACPI'}
          icon={<BatteryCharging className="w-4 h-4" />}
        />

        <MetricCard
          label="Capacidade máxima atual"
          value={bat?.fullChargeCapacityMWh ? `${bat.fullChargeCapacityMWh.toLocaleString('pt-BR')} mWh` : UNAVAILABLE}
          sublabel={
            bat?.status === 'ok' && bat.healthPct !== null
              ? `Saúde: ${formatPercent(bat.healthPct)} • Desgaste: ${formatPercent(bat.wearPct)}`
              : 'Percentual omitido sem leituras válidas'
          }
          percent={bat?.status === 'ok' ? bat.healthPct : null}
        />

        <MetricCard
          label="Ciclos / Sessões de suspensão"
          value={bat?.cycleCount !== null && bat?.cycleCount !== undefined ? `${bat.cycleCount} ciclos` : UNAVAILABLE}
          sublabel={`${report?.sleepSessions.length ?? 0} sessão(ões) de suspensão em ${days}d`}
          icon={<Moon className="w-4 h-4" />}
        />
      </div>

      {/* Estado transparente da bateria (desktop, zero inválido, dados ausentes, troca de bateria) */}
      {bat && bat.status !== 'ok' && (
        <div
          className="card p-4 flex items-start gap-3 text-xs"
          style={{ borderColor: 'var(--accent-border)', backgroundColor: 'var(--accent-soft)' }}
        >
          <Info className="w-4 h-4 mt-0.5 shrink-0 text-[var(--accent)]" />
          <div className="space-y-1">
            <div className="font-semibold text-[var(--text-primary)]">
              {bat.status === 'desktop-no-battery'
                ? 'Dispositivo desktop — bateria não aplicável'
                : bat.status === 'invalid-zero'
                  ? 'Leitura de capacidade zero/inválida detectada'
                  : bat.status === 'access-denied'
                    ? 'Permissão insuficiente para leitura avançada da bateria'
                    : 'Leituras de desgaste da bateria indisponíveis'}
            </div>
            <p className="text-[var(--text-secondary)]">{bat.statusReason}</p>
          </div>
        </div>
      )}

      {bat?.batteryReplacedDetected && bat.batteryReplacedNote && (
        <div className="card p-4 flex items-start gap-3 text-xs border-[var(--warn)]/40">
          <AlertTriangle className="w-4 h-4 mt-0.5 shrink-0 text-[var(--warn)]" />
          <div>
            <div className="font-semibold text-[var(--warn)]">Possível troca ou recalibração de bateria detectada</div>
            <p className="text-[var(--text-secondary)] mt-0.5">{bat.batteryReplacedNote}</p>
          </div>
        </div>
      )}

      {/* Tendência histórica de saúde da bateria (somente quando >= 2 leituras válidas) */}
      {trendData.length >= 2 && (
        <TelemetryChart
          title="Tendência de saúde da bateria"
          subtitle={`Baseado em ${trendData.length} leitura(s) válidas armazenadas localmente`}
          data={trendData}
          series={[{ key: 'health', label: 'Saúde (%)', color: '#34d399' }]}
          yDomain={[0, 100]}
          unit="%"
          height={170}
        />
      )}

      {/* Sessões de suspensão e retomada */}
      <div className="card p-4 space-y-3">
        <div className="flex items-center justify-between flex-wrap gap-2">
          <div>
            <h3 className="text-sm font-semibold">Sessões de suspensão e fontes de ativação</h3>
            <p className="text-[11px] text-[var(--text-secondary)]">
              Período coberto: {report ? `${formatDateTime(report.windowStart)} até ${formatDateTime(report.windowEnd)}` : '—'} •
              Origem: System Event Log (Kernel-Power / Power-Troubleshooter)
            </p>
          </div>
          <span className="text-[11px] text-[var(--text-muted)]">
            Consumo em suspensão só é exibido quando há medições de carga suficientes
          </span>
        </div>

        {report && report.sleepSessions.length > 0 ? (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs border-collapse">
              <thead>
                <tr className="text-[var(--text-muted)] border-b border-[var(--border-subtle)]">
                  <th className="py-2 pr-3 font-medium">Modo</th>
                  <th className="py-2 pr-3 font-medium">Suspensão</th>
                  <th className="py-2 pr-3 font-medium">Retomada</th>
                  <th className="py-2 pr-3 font-medium">Duração</th>
                  <th className="py-2 pr-3 font-medium">Fonte de ativação</th>
                  <th className="py-2 font-medium">Consumo na suspensão</th>
                </tr>
              </thead>
              <tbody>
                {report.sleepSessions.map((s) => (
                  <tr key={s.id} className="border-b border-[var(--border-subtle)] last:border-0">
                    <td className="py-2 pr-3">
                      <span className="px-2 py-0.5 rounded bg-[var(--bg-elevated)] text-[11px]">
                        {s.mode === 'modern-standby' ? 'Modern Standby' : 'Suspensão (S3)'}
                      </span>
                    </td>
                    <td className="py-2 pr-3 mono-num">{formatDateTime(s.sleepTime)}</td>
                    <td className="py-2 pr-3 mono-num">{formatDateTime(s.resumeTime)}</td>
                    <td className="py-2 pr-3 mono-num">
                      {s.durationMinutes >= 60
                        ? `${Math.floor(s.durationMinutes / 60)}h ${s.durationMinutes % 60}m`
                        : `${s.durationMinutes}m`}
                    </td>
                    <td className="py-2 pr-3 text-[var(--text-secondary)]">
                      {textOrUnavailable(s.wakeSource)}
                    </td>
                    <td className="py-2 text-[var(--text-muted)]">
                      {s.drainNote ?? 'Dados insuficientes'}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : (
          <div className="text-xs text-[var(--text-muted)] py-3">
            {loading
              ? 'Consultando histórico de suspensão e retomada…'
              : `Nenhuma sessão completa de suspensão/retomada encontrada nos últimos ${days} dia(s).`}
          </div>
        )}
      </div>

      {/* Status das fontes consultadas */}
      {report && report.sources.length > 0 && (
        <div className="grid grid-cols-1 md:grid-cols-3 gap-2.5">
          {report.sources.map((s, idx) => (
            <div key={idx} className="card px-3.5 py-2.5 text-xs flex items-center justify-between gap-2">
              <div className="min-w-0">
                <div className="font-medium truncate">{s.name}</div>
                {s.detail && <div className="text-[11px] text-[var(--text-muted)] truncate">{s.detail}</div>}
              </div>
              <span
                className="px-2 py-0.5 rounded-full text-[11px] shrink-0"
                style={{
                  backgroundColor: s.status === 'ok' ? 'rgba(52,211,153,0.14)' : 'rgba(245,165,36,0.16)',
                  color: s.status === 'ok' ? '#34d399' : '#f5a524'
                }}
              >
                {s.status === 'ok' ? 'OK' : s.status === 'access-denied' ? 'Sem permissão' : 'Indisponível'}
              </span>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
