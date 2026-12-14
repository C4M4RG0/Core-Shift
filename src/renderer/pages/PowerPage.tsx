import { useEffect, useState } from 'react';
import {
  AlertTriangle,
  Info,
  Moon,
  RefreshCw
} from 'lucide-react';
import type { BatterySleepReport } from '@shared/types/battery-sleep';
import { TelemetryChart } from '@renderer/components/TelemetryChart';
import {
  Button,
  EmptyState,
  List,
  ListRow,
  Panel,
  Toast
} from '@renderer/components/ui';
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
    } catch {
      setError('Não foi possível consultar o histórico de energia e suspensão. Tente atualizar novamente.');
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
    <div className="flex flex-col gap-[var(--space-panel-gap)]">
      {/* Cabeçalho e período */}
      <div className="flex items-center justify-between flex-wrap gap-3">
        <div>
          <h2 className="text-[17px] font-semibold text-[var(--text-primary)]">
            Energia, bateria e histórico de suspensão
          </h2>
          <p className="text-[12.5px] text-[var(--text-secondary)]">
            Leitura de bateria e histórico de suspensão. A troca de planos de energia com restauração está disponível no módulo Gaming.
          </p>
        </div>

        <div className="flex items-center gap-2 text-[12.5px]">
          <div
            role="group"
            aria-label="Período do histórico"
            className="flex items-center gap-0.5 rounded-[var(--radius-control)] bg-[var(--bg-base)] border border-[var(--border-subtle)] p-0.5"
          >
            {[7, 14, 30].map((d) => (
              <Button
                key={d}
                size="sm"
                variant={days === d ? 'secondary' : 'ghost'}
                aria-pressed={days === d}
                onClick={() => setDays(d)}
                className="mono-num h-7 px-2.5"
              >
                {d}d
              </Button>
            ))}
          </div>

          <Button
            size="sm"
            variant="secondary"
            loading={loading}
            icon={<RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />}
            onClick={() => void load(days)}
          >
            Atualizar leitura
          </Button>
        </div>
      </div>

      {error && <Toast tone="danger" message={error} onDismiss={() => setError(null)} />}

      {/* Plano de energia ativo + resumo em faixa única */}
      <Panel padded={false} className="overflow-hidden">
        <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 divide-y sm:divide-y-0 sm:divide-x divide-[var(--border-subtle)]">
          <SummaryCell
            label="Plano de energia ativo"
            value={textOrUnavailable(report?.powerPlan.name)}
            detail={report?.powerPlan.guid ? `GUID: ${report.powerPlan.guid}` : 'Via powercfg /getactivescheme'}
          />
          <SummaryCell
            label="Capacidade de projeto"
            value={bat?.designCapacityMWh ? `${bat.designCapacityMWh.toLocaleString('pt-BR')} mWh` : UNAVAILABLE}
            detail={bat?.name ? `${bat.name}${bat.chemistry ? ` (${bat.chemistry})` : ''}` : 'Bateria ACPI'}
          />
          <SummaryCell
            label="Capacidade máxima atual"
            value={
              bat?.fullChargeCapacityMWh ? `${bat.fullChargeCapacityMWh.toLocaleString('pt-BR')} mWh` : UNAVAILABLE
            }
            detail={
              bat?.status === 'ok' && bat.healthPct !== null
                ? `Saúde: ${formatPercent(bat.healthPct)} • Desgaste: ${formatPercent(bat.wearPct)}`
                : 'Percentual omitido sem leituras válidas'
            }
          />
          <SummaryCell
            label="Ciclos e sessões de suspensão"
            value={
              bat?.cycleCount !== null && bat?.cycleCount !== undefined ? `${bat.cycleCount} ciclos` : UNAVAILABLE
            }
            detail={`${report?.sleepSessions.length ?? 0} sessão(ões) de suspensão em ${days}d`}
          />
        </div>
      </Panel>

      {/* Estado transparente da bateria */}
      {bat && bat.status !== 'ok' && (
        <Panel className="border-[var(--accent-border)] bg-[var(--accent-soft)]">
          <div className="flex items-start gap-3 text-[12.5px]">
            <Info className="w-4 h-4 mt-0.5 shrink-0 text-[var(--accent)]" aria-hidden="true" />
            <div className="space-y-1">
              <div className="font-semibold text-[var(--text-primary)]">
                {bat.status === 'desktop-no-battery'
                  ? 'Dispositivo desktop — bateria não aplicável'
                  : bat.status === 'invalid-zero'
                    ? 'Leitura de capacidade zero ou inválida detectada'
                    : bat.status === 'access-denied'
                      ? 'Permissão insuficiente para leitura avançada da bateria'
                      : 'Leituras de desgaste da bateria indisponíveis'}
              </div>
              <p className="text-[var(--text-secondary)]">{bat.statusReason}</p>
            </div>
          </div>
        </Panel>
      )}

      {bat?.batteryReplacedDetected && bat.batteryReplacedNote && (
        <Panel className="border-[var(--warn)]">
          <div className="flex items-start gap-3 text-[12.5px]">
            <AlertTriangle className="w-4 h-4 mt-0.5 shrink-0 text-[var(--warn)]" aria-hidden="true" />
            <div>
              <div className="font-semibold text-[var(--warn)]">
                Possível troca ou recalibração de bateria detectada
              </div>
              <p className="text-[var(--text-secondary)] mt-0.5">{bat.batteryReplacedNote}</p>
            </div>
          </div>
        </Panel>
      )}

      {/* Tendência histórica de saúde da bateria */}
      {trendData.length >= 2 && (
        <TelemetryChart
          title="Tendência de saúde da bateria"
          subtitle={`Baseado em ${trendData.length} leitura(s) válida(s) armazenada(s) localmente`}
          data={trendData}
          series={[{ key: 'health', label: 'Saúde (%)', color: 'var(--chart-1)' }]}
          yDomain={[0, 100]}
          unit="%"
          height={170}
        />
      )}

      {/* Sessões de suspensão e retomada */}
      <Panel
        title="Sessões de suspensão e fontes de ativação"
        description={`Período coberto: ${
          report ? `${formatDateTime(report.windowStart)} até ${formatDateTime(report.windowEnd)}` : '—'
        } • Origem: System Event Log (Kernel-Power / Power-Troubleshooter)`}
        actions={
          <span className="text-[11px] text-[var(--text-muted)]">
            Consumo em suspensão só é exibido quando há medições suficientes
          </span>
        }
      >
        {report && report.sleepSessions.length > 0 ? (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-[12.5px] border-collapse">
              <thead>
                <tr className="text-[var(--text-muted)] border-b border-[var(--border-subtle)] text-[11px]">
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
                      <span className="px-2 py-0.5 rounded-[var(--radius-control)] bg-[var(--bg-elevated)] text-[11px]">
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
          <EmptyState
            icon={<Moon className="w-5 h-5" />}
            title={
              loading
                ? 'Consultando histórico de suspensão…'
                : `Nenhuma sessão de suspensão encontrada nos últimos ${days} dia(s)`
            }
            description="Amplie o período ou atualize a leitura para consultar novamente os eventos do sistema."
            actionLabel={loading ? undefined : 'Atualizar leitura'}
            onAction={loading ? undefined : () => void load(days)}
          />
        )}
      </Panel>

      {/* Status das fontes consultadas */}
      {report && report.sources.length > 0 && (
        <Panel title="Fontes consultadas" padded={false}>
          <List ariaLabel="Fontes de telemetria de energia" className="border-0">
            {report.sources.map((s, idx) => (
              <ListRow key={idx}>
                <div className="min-w-0">
                  <div className="text-[12.5px] font-medium text-[var(--text-primary)] truncate">{s.name}</div>
                  {s.detail && <div className="text-[11px] text-[var(--text-muted)] truncate">{s.detail}</div>}
                </div>
                <span
                  className={`px-2 py-0.5 rounded-[var(--radius-control)] text-[11px] font-medium shrink-0 ${
                    s.status === 'ok'
                      ? 'bg-[var(--risk-safe-bg)] text-[var(--risk-safe)]'
                      : 'bg-[var(--risk-moderate-bg)] text-[var(--risk-moderate)]'
                  }`}
                >
                  {s.status === 'ok' ? 'Disponível' : s.status === 'access-denied' ? 'Sem permissão' : 'Indisponível'}
                </span>
              </ListRow>
            ))}
          </List>
        </Panel>
      )}
    </div>
  );
}

function SummaryCell({ label, value, detail }: { label: string; value: string; detail: string }) {
  const isUnavailable = value === UNAVAILABLE;
  const displayValue = isUnavailable ? '—' : value;
  const displayDetail = isUnavailable ? UNAVAILABLE : detail;
  return (
    <div className="px-4 py-3.5 flex flex-col gap-1.5 min-w-0">
      <div className="text-[11.5px] font-medium text-[var(--text-secondary)] truncate">{label}</div>
      <div className="cs-display text-[22px] leading-tight font-semibold text-[var(--text-primary)] truncate">
        {displayValue}
      </div>
      <div
        className={`text-[11.5px] tabular-nums truncate ${
          isUnavailable ? 'text-[var(--text-muted)]' : 'text-[var(--text-secondary)]'
        }`}
        title={displayDetail}
      >
        {displayDetail}
      </div>
    </div>
  );
}
