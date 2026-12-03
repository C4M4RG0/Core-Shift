import { useMemo } from 'react';
import {
  Activity,
  Cpu,
  HardDrive,
  MemoryStick,
  Monitor,
  Network,
  Thermometer
} from 'lucide-react';
import { MONITOR_INTERVALS_MS } from '@shared/constants/app';
import { MetricCard } from '@renderer/components/MetricCard';
import { TelemetryChart } from '@renderer/components/TelemetryChart';
import {
  formatBytes,
  formatBytesPerSec,
  formatFreqMHz,
  formatPercent,
  formatTempC,
  formatTimeShort,
  formatUptime,
  textOrUnavailable,
  UNAVAILABLE
} from '@renderer/lib/format';
import { useAppStore } from '@renderer/stores/useAppStore';

export function OverviewPage() {
  const systemInfo = useAppStore((s) => s.systemInfo);
  const loadingSystem = useAppStore((s) => s.loadingSystem);
  const systemError = useAppStore((s) => s.systemError);
  const samples = useAppStore((s) => s.samples);
  const settings = useAppStore((s) => s.settings);
  const updateSettings = useAppStore((s) => s.updateSettings);

  const latest = samples[samples.length - 1] ?? null;
  const memPct =
    latest && latest.memory.totalBytes > 0
      ? (latest.memory.usedBytes / latest.memory.totalBytes) * 100
      : null;

  const cpuRamSeries = useMemo(
    () =>
      samples.map((s) => ({
        label: formatTimeShort(s.t),
        cpu: s.cpu.usagePct,
        ram: s.memory.totalBytes > 0 ? Math.round((s.memory.usedBytes / s.memory.totalBytes) * 1000) / 10 : 0,
        gpu: s.gpu.usagePct
      })),
    [samples]
  );

  const ioSeries = useMemo(
    () =>
      samples.map((s) => ({
        label: formatTimeShort(s.t),
        diskRead: s.disk.readBps !== null ? Math.round((s.disk.readBps / (1024 * 1024)) * 100) / 100 : null,
        diskWrite: s.disk.writeBps !== null ? Math.round((s.disk.writeBps / (1024 * 1024)) * 100) / 100 : null,
        netDown: s.net.downBps !== null ? Math.round((s.net.downBps / (1024 * 1024)) * 100) / 100 : null,
        netUp: s.net.upBps !== null ? Math.round((s.net.upBps / (1024 * 1024)) * 100) / 100 : null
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

  const primaryGpu = systemInfo?.gpus[0] ?? null;

  return (
    <div className="space-y-5 max-w-[1440px] mx-auto">
      {systemError && (
        <div className="card p-3.5 border-[var(--danger)] text-xs text-[var(--danger)]">
          Aviso na coleta do sistema: {systemError}
        </div>
      )}

      {/* Cabeçalho de controles de telemetria */}
      <div className="flex items-center justify-between flex-wrap gap-3">
        <div>
          <h2 className="text-base font-semibold">Monitoramento em tempo real</h2>
          <p className="text-xs text-[var(--text-secondary)]">
            Métricas reais coletadas localmente. Campos sem sensor acessível exibem &ldquo;{UNAVAILABLE}&rdquo;.
          </p>
        </div>

        <div className="flex items-center gap-2 text-xs">
          <span className="text-[var(--text-secondary)]">Intervalo:</span>
          <div className="flex items-center rounded-lg bg-[var(--bg-surface)] border border-[var(--border-subtle)] p-0.5">
            {MONITOR_INTERVALS_MS.map((ms) => {
              const active = settings.monitorIntervalMs === ms;
              return (
                <button
                  key={ms}
                  type="button"
                  onClick={() => void updateSettings({ monitorIntervalMs: ms })}
                  className="px-2.5 py-1 rounded-md mono-num transition-colors cursor-pointer"
                  style={{
                    backgroundColor: active ? 'var(--accent-soft)' : 'transparent',
                    color: active ? 'var(--accent)' : 'var(--text-secondary)'
                  }}
                >
                  {ms < 1000 ? `${ms}ms` : `${ms / 1000}s`}
                </button>
              );
            })}
          </div>
        </div>
      </div>

      {/* Cards de telemetria principal */}
      <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4">
        <MetricCard
          label="Processador (CPU)"
          value={latest ? formatPercent(latest.cpu.usagePct) : '…'}
          sublabel={
            latest
              ? `Freq: ${formatFreqMHz(latest.cpu.freqMHz)} • Temp: ${formatTempC(latest.thermalZoneC)}`
              : 'Aguardando amostra…'
          }
          percent={latest?.cpu.usagePct ?? null}
          icon={<Cpu className="w-4 h-4" />}
          tooltip="Utilização total da CPU via ticks do sistema operacional, frequência real e zona térmica ACPI quando exposta."
        />

        <MetricCard
          label="Memória RAM"
          value={memPct !== null ? formatPercent(memPct) : '…'}
          sublabel={
            latest
              ? `${formatBytes(latest.memory.usedBytes)} / ${formatBytes(latest.memory.totalBytes)}`
              : 'Aguardando amostra…'
          }
          percent={memPct}
          accentColor="#4f8cff"
          icon={<MemoryStick className="w-4 h-4" />}
        />

        <MetricCard
          label="Placa de vídeo (GPU)"
          value={latest ? formatPercent(latest.gpu.usagePct) : '…'}
          sublabel={
            latest
              ? `VRAM: ${formatBytes(latest.gpu.dedicatedUsedBytes)}${
                  primaryGpu?.vramBytes ? ` / ${formatBytes(primaryGpu.vramBytes)}` : ''
                }`
              : 'Aguardando amostra…'
          }
          percent={latest?.gpu.usagePct ?? null}
          accentColor="#8b5cf6"
          icon={<Monitor className="w-4 h-4" />}
          tooltip="Utilização e VRAM dedicada reportadas pelos contadores WDDM do Windows."
        />

        <MetricCard
          label="Discos e Rede"
          value={latest ? formatPercent(latest.disk.activePct) : '…'}
          sublabel={
            latest
              ? `↓ ${formatBytesPerSec(latest.net.downBps)} • ↑ ${formatBytesPerSec(latest.net.upBps)}`
              : 'Aguardando amostra…'
          }
          percent={latest?.disk.activePct ?? null}
          accentColor="#f5a524"
          icon={<Activity className="w-4 h-4" />}
        />
      </div>

      {/* Linha secundária de indicadores */}
      <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
        <MiniStat
          icon={<HardDrive className="w-3.5 h-3.5" />}
          label="Leitura / Escrita disco"
          value={
            latest
              ? `${formatBytesPerSec(latest.disk.readBps)} / ${formatBytesPerSec(latest.disk.writeBps)}`
              : UNAVAILABLE
          }
        />
        <MiniStat
          icon={<Network className="w-3.5 h-3.5" />}
          label="Processos / Threads"
          value={
            latest && latest.processes !== null
              ? `${latest.processes} / ${latest.threads ?? UNAVAILABLE}`
              : UNAVAILABLE
          }
        />
        <MiniStat
          icon={<Thermometer className="w-3.5 h-3.5" />}
          label="Zona térmica ACPI"
          value={latest ? formatTempC(latest.thermalZoneC) : UNAVAILABLE}
        />
        <MiniStat
          icon={<Activity className="w-3.5 h-3.5" />}
          label="Tempo de atividade"
          value={latest ? formatUptime(latest.uptimeSec) : UNAVAILABLE}
        />
      </div>

      {/* Gráficos históricos em tempo real */}
      <div className="grid grid-cols-1 xl:grid-cols-2 gap-4">
        <TelemetryChart
          title="CPU, Memória RAM e GPU"
          subtitle={`Histórico recente (${samples.length} de ${settings.historyPoints} amostras)`}
          data={cpuRamSeries}
          series={[
            { key: 'cpu', label: 'CPU', color: settings.accent },
            { key: 'ram', label: 'RAM', color: '#4f8cff' },
            { key: 'gpu', label: 'GPU', color: '#8b5cf6' }
          ]}
          yDomain={[0, 100]}
          unit="%"
        />

        <TelemetryChart
          title="Atividade de Disco e Rede"
          subtitle="Taxa instantânea em MB/s"
          data={ioSeries}
          series={[
            { key: 'diskRead', label: 'Disco leitura', color: '#34d399' },
            { key: 'diskWrite', label: 'Disco escrita', color: '#f5a524' },
            { key: 'netDown', label: 'Download', color: '#4f8cff' },
            { key: 'netUp', label: 'Upload', color: '#ec4899' }
          ]}
          yDomain={['auto', 'auto']}
          unit=" MB/s"
        />
      </div>

      {/* Informações reais do sistema */}
      <div className="grid grid-cols-1 xl:grid-cols-3 gap-4">
        <div className="card p-4 xl:col-span-2 space-y-3">
          <div className="flex items-center justify-between">
            <h3 className="text-sm font-semibold">Especificações do computador</h3>
            {loadingSystem && <span className="text-xs text-[var(--text-muted)]">Atualizando…</span>}
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-x-6 gap-y-2.5 text-xs">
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
                systemInfo?.cpu.cores && systemInfo.cpu.threads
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
        </div>

        {/* Monitores e Armazenamento resumido */}
        <div className="space-y-4">
          <div className="card p-4 space-y-2.5">
            <h3 className="text-sm font-semibold">Monitores</h3>
            {systemInfo && systemInfo.displays.length > 0 ? (
              <div className="space-y-2">
                {systemInfo.displays.map((d) => (
                  <div
                    key={d.id}
                    className="card-elevated px-3 py-2 flex items-center justify-between text-xs gap-2"
                  >
                    <div className="min-w-0">
                      <div className="font-medium truncate">
                        {d.label} {d.primary && <span className="text-[var(--accent)]">(Principal)</span>}
                      </div>
                      <div className="text-[var(--text-secondary)] mono-num">
                        {d.widthPx}×{d.heightPx} • Escala {Math.round(d.scaleFactor * 100)}%
                      </div>
                    </div>
                    <div className="mono-num text-[var(--text-primary)] shrink-0">
                      {d.refreshHz ? `${d.refreshHz} Hz` : UNAVAILABLE}
                    </div>
                  </div>
                ))}
              </div>
            ) : (
              <div className="text-xs text-[var(--text-muted)]">{UNAVAILABLE}</div>
            )}
          </div>

          <div className="card p-4 space-y-2.5">
            <h3 className="text-sm font-semibold">Volumes de armazenamento</h3>
            {systemInfo && systemInfo.volumes.length > 0 ? (
              <div className="space-y-2.5">
                {systemInfo.volumes.map((v) => {
                  const used =
                    v.sizeBytes !== null && v.freeBytes !== null ? Math.max(0, v.sizeBytes - v.freeBytes) : null;
                  const pct = used !== null && v.sizeBytes ? (used / v.sizeBytes) * 100 : 0;
                  return (
                    <div key={v.letter} className="space-y-1 text-xs">
                      <div className="flex items-center justify-between">
                        <span className="font-medium">
                          {v.letter} {v.label ? `(${v.label})` : ''}
                        </span>
                        <span className="mono-num text-[var(--text-secondary)]">
                          {formatBytes(v.freeBytes)} livre de {formatBytes(v.sizeBytes)}
                        </span>
                      </div>
                      <div className="h-1.5 rounded-full bg-[var(--bg-elevated)] overflow-hidden">
                        <div
                          className="h-full rounded-full"
                          style={{
                            width: `${Math.min(100, pct)}%`,
                            backgroundColor: pct > 90 ? 'var(--danger)' : 'var(--accent)'
                          }}
                        />
                      </div>
                    </div>
                  );
                })}
              </div>
            ) : (
              <div className="text-xs text-[var(--text-muted)]">{UNAVAILABLE}</div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}

function MiniStat({ icon, label, value }: { icon: React.ReactNode; label: string; value: string }) {
  return (
    <div className="card px-3.5 py-2.5 flex items-center gap-3">
      <div className="text-[var(--text-muted)] shrink-0">{icon}</div>
      <div className="min-w-0">
        <div className="text-[11px] text-[var(--text-secondary)] truncate">{label}</div>
        <div className="text-xs font-medium mono-num truncate">{value}</div>
      </div>
    </div>
  );
}

function SpecRow({ label, value }: { label: string; value: string }) {
  return (
    <div className="flex flex-col border-b border-[var(--border-subtle)] pb-2">
      <span className="text-[11px] text-[var(--text-muted)]">{label}</span>
      <span className="text-xs text-[var(--text-primary)] font-medium selectable break-words">{value}</span>
    </div>
  );
}
