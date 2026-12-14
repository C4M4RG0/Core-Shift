import { useEffect, useMemo, useState } from 'react';
import {
  Activity,
  HardDrive,
  Network,
  ShieldCheck,
  Sliders,
  Thermometer
} from 'lucide-react';
import { MONITOR_INTERVALS_MS } from '@shared/constants/app';
import { TelemetryChart } from '@renderer/components/TelemetryChart';
import {
  Button,
  EmptyState,
  List,
  ListRow,
  Panel,
  RiskMeter,
  StateBadge,
  Toast
} from '@renderer/components/ui';
import {
  formatBytes,
  formatBytesPerSec,
  formatDecimal,
  formatFreqMHz,
  formatTempC,
  formatTimeShort,
  formatUptime,
  textOrUnavailable,
  UNAVAILABLE
} from '@renderer/lib/format';
import { useAppStore } from '@renderer/stores/useAppStore';

function splitValueUnit(formatted: string): { value: string; unit: string } {
  const trimmed = formatted.trim();
  if (!trimmed || trimmed === UNAVAILABLE || trimmed === '…') {
    return { value: trimmed === UNAVAILABLE ? '—' : trimmed || '—', unit: '' };
  }
  const match = /^([0-9.,]+)\s*(.*)$/.exec(trimmed);
  if (!match) return { value: trimmed, unit: '' };
  return { value: match[1] ?? trimmed, unit: match[2] ?? '' };
}

function formatNumberOrDash(val: number | null | undefined, digits = 1): string {
  if (val === null || val === undefined || !Number.isFinite(val)) return '—';
  return formatDecimal(val, digits);
}

interface TelemetrySparklineProps {
  values: Array<number | null | undefined>;
  maxHint?: number;
  ariaLabel: string;
}

function TelemetrySparkline({ values, maxHint, ariaLabel }: TelemetrySparklineProps) {
  const points = useMemo(() => {
    const clean = values.map((v) => (typeof v === 'number' && Number.isFinite(v) ? Math.max(0, v) : null));
    const valid = clean.filter((v): v is number => v !== null);
    if (valid.length < 2) return null;

    const max = maxHint ?? Math.max(...valid, 1);
    const min = 0;
    const span = Math.max(max - min, 1e-6);
    const width = 160;
    const height = 18;
    const padY = 2;

    const coords: string[] = [];
    const total = clean.length;
    for (let i = 0; i < total; i++) {
      const val = clean[i];
      if (val === null || val === undefined) continue;
      const x = total > 1 ? (i / (total - 1)) * width : width;
      const norm = Math.min(1, Math.max(0, (val - min) / span));
      const y = height - padY - norm * (height - padY * 2);
      coords.push(`${x.toFixed(1)},${y.toFixed(1)}`);
    }
    return coords.length >= 2 ? coords.join(' ') : null;
  }, [values, maxHint]);

  return (
    <div className="h-[18px] w-full flex items-center" role="img" aria-label={ariaLabel}>
      {points ? (
        <svg
          viewBox="0 0 160 18"
          preserveAspectRatio="none"
          className="w-full h-[18px] overflow-visible"
          aria-hidden="true"
        >
          <polyline
            points={points}
            fill="none"
            stroke="var(--text-primary)"
            strokeWidth="1.5"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
        </svg>
      ) : (
        <div className="w-full h-px bg-[var(--border-subtle)]" aria-hidden="true" />
      )}
    </div>
  );
}

interface TelemetryColumnProps {
  label: string;
  value: string;
  unit: string;
  detail: string;
  sparkValues: Array<number | null | undefined>;
  sparkMax?: number;
}

function TelemetryColumn({
  label,
  value,
  unit,
  detail,
  sparkValues,
  sparkMax
}: TelemetryColumnProps) {
  const isUnavailable = value === UNAVAILABLE || value === '—';
  const displayValue = value === UNAVAILABLE ? '—' : value;
  const displayDetail = value === UNAVAILABLE ? UNAVAILABLE : detail;

  return (
    <div className="px-4 py-3.5 flex flex-col gap-2 min-w-0">
      <div className="text-[11.5px] font-medium text-[var(--text-secondary)] truncate">{label}</div>

      <div className="flex items-baseline gap-1 min-w-0">
        <span className="cs-display text-[30px] leading-none font-semibold tracking-tight text-[var(--text-primary)]">
          {displayValue}
        </span>
        {unit && !isUnavailable && (
          <span className="text-[12.5px] font-medium text-[var(--text-secondary)] tabular-nums">
            {unit}
          </span>
        )}
      </div>

      <TelemetrySparkline
        values={sparkValues}
        maxHint={sparkMax}
        ariaLabel={`Tendência recente de ${label}`}
      />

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

export function OverviewPage() {
  const systemInfo = useAppStore((s) => s.systemInfo);
  const loadingSystem = useAppStore((s) => s.loadingSystem);
  const systemError = useAppStore((s) => s.systemError);
  const samples = useAppStore((s) => s.samples);
  const settings = useAppStore((s) => s.settings);
  const optimizations = useAppStore((s) => s.optimizations);
  const detections = useAppStore((s) => s.detections);
  const detecting = useAppStore((s) => s.detecting);
  const updateSettings = useAppStore((s) => s.updateSettings);
  const detectOptimizations = useAppStore((s) => s.detectOptimizations);
  const setRoute = useAppStore((s) => s.setRoute);

  const [creatingRestorePoint, setCreatingRestorePoint] = useState(false);
  const [toast, setToast] = useState<{
    tone: 'neutral' | 'safe' | 'moderate' | 'danger';
    message: string;
  } | null>(null);

  useEffect(() => {
    if (optimizations.length > 0 && Object.keys(detections).length === 0 && !detecting) {
      void detectOptimizations();
    }
  }, [optimizations.length, detections, detecting, detectOptimizations]);

  const latest = samples[samples.length - 1] ?? null;
  const memPct =
    latest && latest.memory.totalBytes > 0
      ? (latest.memory.usedBytes / latest.memory.totalBytes) * 100
      : null;

  const cpuSpark = useMemo(() => samples.map((s) => s.cpu.usagePct), [samples]);
  const ramSpark = useMemo(
    () =>
      samples.map((s) =>
        s.memory.totalBytes > 0 ? (s.memory.usedBytes / s.memory.totalBytes) * 100 : null
      ),
    [samples]
  );
  const gpuSpark = useMemo(() => samples.map((s) => s.gpu.usagePct), [samples]);
  const netSpark = useMemo(() => samples.map((s) => s.net.downBps), [samples]);

  const cpuRamSeries = useMemo(
    () =>
      samples.map((s) => ({
        label: formatTimeShort(s.t),
        cpu: s.cpu.usagePct,
        ram:
          s.memory.totalBytes > 0
            ? Math.round((s.memory.usedBytes / s.memory.totalBytes) * 1000) / 10
            : 0,
        gpu: s.gpu.usagePct
      })),
    [samples]
  );

  const ioSeries = useMemo(
    () =>
      samples.map((s) => ({
        label: formatTimeShort(s.t),
        diskRead:
          s.disk.readBps !== null ? Math.round((s.disk.readBps / (1024 * 1024)) * 100) / 100 : null,
        diskWrite:
          s.disk.writeBps !== null
            ? Math.round((s.disk.writeBps / (1024 * 1024)) * 100) / 100
            : null,
        netDown:
          s.net.downBps !== null ? Math.round((s.net.downBps / (1024 * 1024)) * 100) / 100 : null,
        netUp:
          s.net.upBps !== null ? Math.round((s.net.upBps / (1024 * 1024)) * 100) / 100 : null
      })),
    [samples]
  );

  const ramSpeedLabel = useMemo(() => {
    const speeds = (systemInfo?.memory.modules ?? [])
      .map((m) => m.configuredSpeedMTs ?? m.speedMTs)
      .filter((v): v is number => typeof v === 'number' && v > 0);
    if (speeds.length === 0) return UNAVAILABLE;
    const min = Math.min(...speeds);
    const max = Math.max(...speeds);
    return min === max ? `${max} MT/s` : `${min}–${max} MT/s`;
  }, [systemInfo]);

  const appliedOptimizations = useMemo(() => {
    return optimizations
      .map((opt) => ({ opt, detection: detections[opt.id] }))
      .filter(
        (entry): entry is { opt: (typeof optimizations)[number]; detection: NonNullable<typeof entry.detection> } =>
          Boolean(entry.detection && (entry.detection.state === 'applied' || entry.detection.state === 'partial'))
      );
  }, [optimizations, detections]);

  const primaryGpu = systemInfo?.gpus[0] ?? null;
  const netDownParts = latest ? splitValueUnit(formatBytesPerSec(latest.net.downBps)) : { value: '—', unit: '' };

  const handleCreateRestorePoint = async () => {
    setCreatingRestorePoint(true);
    setToast(null);
    try {
      if (window.coreshift.inventory?.capture) {
        await window.coreshift.inventory.capture('Ponto de restauração manual');
        setToast({
          tone: 'safe',
          message: 'Ponto de restauração registrado no inventário local.'
        });
      } else {
        setRoute('history');
      }
    } catch {
      setToast({
        tone: 'danger',
        message: 'Não foi possível criar o ponto de restauração. Tente novamente em Restauração.'
      });
    } finally {
      setCreatingRestorePoint(false);
    }
  };

  return (
    <div className="flex flex-col gap-[var(--space-panel-gap)]">
      {systemError && (
        <Panel className="border-[var(--danger)] text-[12.5px] text-[var(--danger)]">
          Não foi possível coletar todas as informações do sistema. Atualize o inventário no rodapé do menu para tentar novamente.
        </Panel>
      )}

      {toast && (
        <Toast
          tone={toast.tone}
          message={toast.message}
          onDismiss={() => setToast(null)}
        />
      )}

      {/* Cabeçalho de controles de telemetria */}
      <div className="flex items-center justify-between flex-wrap gap-3">
        <div>
          <h2 className="text-[17px] font-semibold text-[var(--text-primary)]">
            Monitoramento em tempo real
          </h2>
          <p className="text-[12.5px] text-[var(--text-secondary)]">
            Métricas reais coletadas localmente. Campos sem sensor acessível exibem &ldquo;{UNAVAILABLE}&rdquo;.
          </p>
        </div>

        <div className="flex items-center gap-2 text-[12.5px]">
          <span className="text-[var(--text-secondary)]">Intervalo</span>
          <div
            role="group"
            aria-label="Intervalo de amostragem"
            className="flex items-center gap-0.5 rounded-[var(--radius-control)] bg-[var(--bg-base)] border border-[var(--border-subtle)] p-0.5"
          >
            {MONITOR_INTERVALS_MS.map((ms) => {
              const active = settings.monitorIntervalMs === ms;
              return (
                <Button
                  key={ms}
                  size="sm"
                  variant={active ? 'secondary' : 'ghost'}
                  aria-pressed={active}
                  onClick={() => void updateSettings({ monitorIntervalMs: ms })}
                  className="tabular-nums h-7 px-2.5"
                >
                  {ms < 1000 ? `${ms}ms` : `${ms / 1000}s`}
                </Button>
              );
            })}
          </div>
        </div>
      </div>

      {/* Faixa única de telemetria em 4 colunas */}
      <Panel padded={false} className="overflow-hidden">
        <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 divide-y sm:divide-y-0 sm:divide-x divide-[var(--border-subtle)]">
          <TelemetryColumn
            label="Processador"
            value={latest ? formatNumberOrDash(latest.cpu.usagePct) : '—'}
            unit={latest && latest.cpu.usagePct !== null ? '%' : ''}
            detail={
              latest
                ? `Frequência: ${formatFreqMHz(latest.cpu.freqMHz)}`
                : 'Aguardando amostra…'
            }
            sparkValues={cpuSpark}
            sparkMax={100}
          />

          <TelemetryColumn
            label="Memória"
            value={formatNumberOrDash(memPct)}
            unit={memPct !== null ? '%' : ''}
            detail={
              latest
                ? `${formatBytes(latest.memory.usedBytes)} / ${formatBytes(latest.memory.totalBytes)}`
                : 'Aguardando amostra…'
            }
            sparkValues={ramSpark}
            sparkMax={100}
          />

          <TelemetryColumn
            label="Placa de vídeo"
            value={latest ? formatNumberOrDash(latest.gpu.usagePct) : '—'}
            unit={latest && latest.gpu.usagePct !== null ? '%' : ''}
            detail={
              latest
                ? `VRAM: ${formatBytes(latest.gpu.dedicatedUsedBytes)}${
                    primaryGpu?.vramBytes ? ` / ${formatBytes(primaryGpu.vramBytes)}` : ''
                  }`
                : 'Aguardando amostra…'
            }
            sparkValues={gpuSpark}
            sparkMax={100}
          />

          <TelemetryColumn
            label="Rede"
            value={netDownParts.value}
            unit={netDownParts.unit}
            detail={
              latest
                ? `Envio: ${formatBytesPerSec(latest.net.upBps)} • Disco: ${formatNumberOrDash(latest.disk.activePct)}%`
                : 'Aguardando amostra…'
            }
            sparkValues={netSpark}
          />
        </div>
      </Panel>

      {/* Linha secundária de indicadores */}
      <Panel padded={false} className="overflow-hidden">
        <div className="grid grid-cols-2 md:grid-cols-4 divide-y md:divide-y-0 md:divide-x divide-[var(--border-subtle)]">
          <MiniStat
            icon={<HardDrive className="w-3.5 h-3.5" aria-hidden="true" />}
            label="Leitura / escrita de disco"
            value={
              latest
                ? `${formatBytesPerSec(latest.disk.readBps)} / ${formatBytesPerSec(latest.disk.writeBps)}`
                : UNAVAILABLE
            }
          />
          <MiniStat
            icon={<Network className="w-3.5 h-3.5" aria-hidden="true" />}
            label="Processos / threads"
            value={
              latest && typeof latest.processes === 'number'
                ? `${latest.processes} / ${latest.threads ?? UNAVAILABLE}`
                : UNAVAILABLE
            }
          />
          <MiniStat
            icon={<Thermometer className="w-3.5 h-3.5" aria-hidden="true" />}
            label="Zona térmica ACPI"
            value={
              latest &&
              latest.thermalZoneC !== null &&
              latest.thermalZoneC >= 20 &&
              latest.thermalZoneC <= 110
                ? formatTempC(latest.thermalZoneC)
                : UNAVAILABLE
            }
            detail="Sensor da placa-mãe, não é a temperatura do processador"
          />
          <MiniStat
            icon={<Activity className="w-3.5 h-3.5" aria-hidden="true" />}
            label="Tempo de atividade"
            value={latest ? formatUptime(latest.uptimeSec) : UNAVAILABLE}
          />
        </div>
      </Panel>

      {/* Gráficos históricos em tempo real */}
      <div className="grid grid-cols-1 xl:grid-cols-2 gap-4">
        <TelemetryChart
          title="CPU, Memória RAM e GPU"
          subtitle={`Histórico recente (${samples.length} de ${settings.historyPoints} amostras)`}
          data={cpuRamSeries}
          series={[
            { key: 'cpu', label: 'CPU', color: 'var(--accent)' },
            { key: 'ram', label: 'RAM', color: 'var(--chart-1)' },
            { key: 'gpu', label: 'GPU', color: 'var(--chart-2)' }
          ]}
          yDomain={[0, 100]}
          unit="%"
        />

        <TelemetryChart
          title="Atividade de disco e rede"
          subtitle="Taxa instantânea em MB/s"
          data={ioSeries}
          series={[
            { key: 'diskRead', label: 'Disco leitura', color: 'var(--chart-1)' },
            { key: 'diskWrite', label: 'Disco escrita', color: 'var(--chart-4)' },
            { key: 'netDown', label: 'Download', color: 'var(--accent)' },
            { key: 'netUp', label: 'Upload', color: 'var(--chart-2)' }
          ]}
          yDomain={['auto', 'auto']}
          unit=" MB/s"
        />
      </div>

      {/* Otimizações aplicadas e ponto de restauração */}
      <Panel
        title="Otimizações aplicadas"
        description={
          appliedOptimizations.length > 0
            ? `${appliedOptimizations.length} ajuste(s) ativo(s) ou parcial(is) detectado(s) no sistema.`
            : 'Consulte o estado atual das otimizações e registre um ponto de restauração antes de alterar o sistema.'
        }
        actions={
          <div className="flex items-center gap-2 flex-wrap">
            <Button
              variant="secondary"
              size="sm"
              icon={<Sliders className="w-3.5 h-3.5" />}
              onClick={() => setRoute('optimizations')}
            >
              Abrir otimizações
            </Button>
            <Button
              variant="primary"
              size="sm"
              loading={creatingRestorePoint}
              icon={<ShieldCheck className="w-3.5 h-3.5" />}
              onClick={() => void handleCreateRestorePoint()}
            >
              Criar ponto de restauração
            </Button>
          </div>
        }
        padded={false}
      >
        {appliedOptimizations.length > 0 ? (
          <List className="border-0">
            {appliedOptimizations.slice(0, 8).map(({ opt, detection }) => (
              <ListRow key={opt.id}>
                <div className="min-w-0">
                  <div className="text-[12.5px] font-medium text-[var(--text-primary)] truncate">
                    {opt.name}
                  </div>
                  <div className="text-[11px] text-[var(--text-secondary)] truncate">
                    {opt.description}
                  </div>
                </div>
                <div className="flex items-center gap-3 flex-wrap justify-end shrink-0">
                  <RiskMeter level={opt.risk} />
                  <StateBadge state={detection.state} />
                </div>
              </ListRow>
            ))}
          </List>
        ) : (
          <div className="p-4">
            <EmptyState
              icon={<Sliders className="w-5 h-5" />}
              title="Nenhuma otimização aplicada no momento"
              description="Abra a tela de otimizações para simular alterações seguras com backup automático."
              actionLabel="Explorar otimizações"
              onAction={() => setRoute('optimizations')}
            />
          </div>
        )}
      </Panel>

      {/* Informações reais do sistema */}
      <div className="grid grid-cols-1 xl:grid-cols-3 gap-4">
        <Panel
          title="Especificações do computador"
          actions={
            loadingSystem ? (
              <span className="text-[12.5px] text-[var(--text-muted)]">Atualizando…</span>
            ) : undefined
          }
          className="xl:col-span-2"
        >
          <div className="grid grid-cols-1 md:grid-cols-2 gap-x-6 gap-y-2.5 text-[12.5px]">
            <SpecRow label="Computador" value={textOrUnavailable(systemInfo?.os.computerName)} />
            <SpecRow
              label="Sistema operacional"
              value={
                systemInfo?.os.caption
                  ? `${systemInfo.os.caption}${systemInfo.os.isLtsc ? ' (LTSC)' : ''}`
                  : UNAVAILABLE
              }
            />
            <SpecRow
              label="Edição / Build"
              value={
                systemInfo?.os.build
                  ? `${systemInfo.os.editionId ?? '—'} • ${systemInfo.os.displayVersion ?? '—'} • Build ${
                      systemInfo.os.build
                    }${systemInfo.os.ubr !== null ? `.${systemInfo.os.ubr}` : ''}`
                  : UNAVAILABLE
              }
            />
            <SpecRow label="Processador" value={textOrUnavailable(systemInfo?.cpu.name)} />
            <SpecRow
              label="Núcleos / Threads"
              value={
                systemInfo?.cpu.cores && systemInfo?.cpu.threads
                  ? `${systemInfo.cpu.cores} núcleos / ${systemInfo.cpu.threads} threads`
                  : UNAVAILABLE
              }
            />
            <SpecRow
              label="Placa de vídeo"
              value={
                systemInfo && systemInfo.gpus.length > 0
                  ? systemInfo.gpus.map((g) => g.name).join(' • ')
                  : UNAVAILABLE
              }
            />
            <SpecRow
              label="Placa-mãe"
              value={
                systemInfo?.board.boardManufacturer || systemInfo?.board.boardProduct
                  ? [systemInfo.board.boardManufacturer, systemInfo.board.boardProduct].filter(Boolean).join(' ')
                  : UNAVAILABLE
              }
            />
            <SpecRow
              label="BIOS / Firmware"
              value={
                systemInfo?.board.biosVersion
                  ? `${systemInfo.board.biosVersion}${
                      systemInfo.board.firmwareType ? ` (${systemInfo.board.firmwareType})` : ''
                    }`
                  : UNAVAILABLE
              }
            />
            <SpecRow
              label="Memória RAM"
              value={
                systemInfo
                  ? `${formatBytes(systemInfo.memory.totalBytes)} (${ramSpeedLabel})`
                  : UNAVAILABLE
              }
            />
            <SpecRow
              label="Tipo de dispositivo"
              value={
                systemInfo
                  ? `${systemInfo.board.chassis}${systemInfo.board.hasBattery ? ' (com bateria)' : ''}`
                  : UNAVAILABLE
              }
            />
          </div>
        </Panel>

        {/* Monitores e Armazenamento resumido */}
        <div className="space-y-4">
          <Panel title="Monitores" padded={false}>
            {systemInfo && systemInfo.displays.length > 0 ? (
              <List className="border-0">
                {systemInfo.displays.map((d) => (
                  <ListRow key={d.id}>
                    <div className="min-w-0">
                      <div className="text-[12.5px] font-medium text-[var(--text-primary)] truncate">
                        {d.label}{' '}
                        {d.primary && <span className="text-[var(--accent)]">(Principal)</span>}
                      </div>
                      <div className="text-[11px] text-[var(--text-secondary)] tabular-nums">
                        {d.widthPx}×{d.heightPx} • Escala {Math.round(d.scaleFactor * 100)}%
                      </div>
                    </div>
                    <span className="tabular-nums text-[12.5px] text-[var(--text-primary)] shrink-0">
                      {d.refreshHz ? `${d.refreshHz} Hz` : UNAVAILABLE}
                    </span>
                  </ListRow>
                ))}
              </List>
            ) : (
              <div className="p-4 text-[12.5px] text-[var(--text-muted)]">{UNAVAILABLE}</div>
            )}
          </Panel>

          <Panel title="Volumes de armazenamento">
            {systemInfo && systemInfo.volumes.length > 0 ? (
              <div className="space-y-3">
                {systemInfo.volumes.map((v) => {
                  const used =
                    v.sizeBytes !== null && v.freeBytes !== null
                      ? Math.max(0, v.sizeBytes - v.freeBytes)
                      : null;
                  const pct = used !== null && v.sizeBytes ? (used / v.sizeBytes) * 100 : 0;
                  return (
                    <div key={v.letter} className="space-y-1 text-[12.5px]">
                      <div className="flex items-center justify-between gap-2">
                        <span className="font-medium text-[var(--text-primary)]">
                          {v.letter} {v.label ? `(${v.label})` : ''}
                        </span>
                        <span className="tabular-nums text-[var(--text-secondary)]">
                          {formatBytes(v.freeBytes)} livre de {formatBytes(v.sizeBytes)}
                        </span>
                      </div>
                      <div className="h-1.5 rounded-full bg-[var(--bg-elevated)] overflow-hidden">
                        <div
                          className={`h-full rounded-full ${
                            pct > 90 ? 'bg-[var(--danger)]' : 'bg-[var(--accent)]'
                          }`}
                          style={{ width: `${Math.min(100, pct)}%` }}
                        />
                      </div>
                    </div>
                  );
                })}
              </div>
            ) : (
              <div className="text-[12.5px] text-[var(--text-muted)]">{UNAVAILABLE}</div>
            )}
          </Panel>
        </div>
      </div>
    </div>
  );
}

function MiniStat({
  icon,
  label,
  value,
  detail
}: {
  icon: React.ReactNode;
  label: string;
  value: string;
  detail?: string;
}) {
  return (
    <div className="px-4 py-2.5 flex items-center gap-3 min-w-0">
      <div className="text-[var(--text-muted)] shrink-0">{icon}</div>
      <div className="min-w-0">
        <div className="text-[11px] text-[var(--text-secondary)] truncate">{label}</div>
        <div
          className={`text-[12.5px] font-medium tabular-nums truncate ${
            value === UNAVAILABLE ? 'text-[var(--text-muted)]' : 'text-[var(--text-primary)]'
          }`}
        >
          {value}
        </div>
        {detail && (
          <div className="text-[11px] text-[var(--text-muted)] truncate" title={detail}>
            {detail}
          </div>
        )}
      </div>
    </div>
  );
}

function SpecRow({ label, value }: { label: string; value: string }) {
  return (
    <div className="flex flex-col border-b border-[var(--border-subtle)] pb-2">
      <span className="text-[11px] text-[var(--text-muted)]">{label}</span>
      <span className="text-[12.5px] text-[var(--text-primary)] font-medium selectable break-words">
        {value}
      </span>
    </div>
  );
}
