import { useEffect, useState } from 'react';
import { Cpu, HardDrive, MemoryStick, Monitor } from 'lucide-react';
import type { CpuDetails, MemoryDetails } from '@shared/types/system';
import { MetricCard } from '@renderer/components/MetricCard';
import {
  formatBytes,
  formatBytesPerSec,
  formatFreqMHz,
  formatPercent,
  formatTempC,
  textOrUnavailable,
  UNAVAILABLE
} from '@renderer/lib/format';
import { useAppStore } from '@renderer/stores/useAppStore';
import { GpuDriversTab } from '@renderer/components/GpuDriversTab';

export function CpuPage() {
  const systemInfo = useAppStore((s) => s.systemInfo);
  const samples = useAppStore((s) => s.samples);
  const latest = samples[samples.length - 1] ?? null;
  const [details, setDetails] = useState<CpuDetails | null>(null);

  useEffect(() => {
    void window.coreshift.system.cpuDetails().then(setDetails).catch(() => {});
  }, []);

  const cpu = systemInfo?.cpu;
  const perCore = latest?.cpu.perCorePct ?? [];

  return (
    <div className="space-y-5 max-w-[1440px] mx-auto">
      <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4">
        <MetricCard
          label="Utilização total"
          value={latest ? formatPercent(latest.cpu.usagePct) : '…'}
          sublabel={textOrUnavailable(cpu?.name)}
          percent={latest?.cpu.usagePct ?? null}
          icon={<Cpu className="w-4 h-4" />}
        />
        <MetricCard
          label="Frequência atual"
          value={latest ? formatFreqMHz(latest.cpu.freqMHz) : UNAVAILABLE}
          sublabel={`Base: ${formatFreqMHz(cpu?.baseClockMHz)} • Máx: ${formatFreqMHz(cpu?.maxClockMHz)}`}
        />
        <MetricCard
          label="Núcleos / Threads"
          value={cpu?.cores && cpu.threads ? `${cpu.cores}C / ${cpu.threads}T` : UNAVAILABLE}
          sublabel={`Soquete: ${textOrUnavailable(cpu?.socket)}`}
        />
        <MetricCard
          label="Plano de energia ativo"
          value={textOrUnavailable(details?.powerPlan.name)}
          sublabel={`Zona térmica: ${latest ? formatTempC(latest.thermalZoneC) : UNAVAILABLE}`}
        />
      </div>

      <div className="card p-4 space-y-3">
        <h3 className="text-sm font-semibold">Utilização por núcleo lógico</h3>
        {perCore.length > 0 ? (
          <div className="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-6 xl:grid-cols-8 gap-2.5">
            {perCore.map((pct, i) => (
              <div key={i} className="card-elevated p-2.5 space-y-1.5">
                <div className="flex items-center justify-between text-[11px]">
                  <span className="text-[var(--text-muted)] mono-num">CPU {i}</span>
                  <span className="mono-num font-medium">{pct.toFixed(0)}%</span>
                </div>
                <div className="h-1.5 rounded-full bg-[var(--bg-base)] overflow-hidden">
                  <div
                    className="h-full rounded-full"
                    style={{
                      width: `${Math.min(100, pct)}%`,
                      backgroundColor: pct > 85 ? 'var(--warn)' : 'var(--accent)'
                    }}
                  />
                </div>
              </div>
            ))}
          </div>
        ) : (
          <div className="text-xs text-[var(--text-muted)]">Aguardando amostras…</div>
        )}
      </div>

      <div className="card p-4 grid grid-cols-1 md:grid-cols-3 gap-4 text-xs">
        <InfoTile label="Cache L2" value={cpu?.l2CacheKB ? `${(cpu.l2CacheKB / 1024).toFixed(1)} MB` : UNAVAILABLE} />
        <InfoTile label="Cache L3" value={cpu?.l3CacheKB ? `${(cpu.l3CacheKB / 1024).toFixed(1)} MB` : UNAVAILABLE} />
        <InfoTile
          label="Virtualização (Firmware)"
          value={
            cpu?.virtualizationEnabled === null || cpu?.virtualizationEnabled === undefined
              ? UNAVAILABLE
              : cpu.virtualizationEnabled
                ? 'Habilitada'
                : 'Desabilitada'
          }
        />
      </div>
    </div>
  );
}

export function GpuPage() {
  const [tab, setTab] = useState<'overview' | 'drivers'>('overview');
  const systemInfo = useAppStore((s) => s.systemInfo);
  const samples = useAppStore((s) => s.samples);
  const latest = samples[samples.length - 1] ?? null;
  const gpus = systemInfo?.gpus ?? [];

  return (
    <div className="space-y-5 max-w-[1440px] mx-auto">
      <div
        role="tablist"
        aria-label="Seções de Placa de vídeo"
        className="inline-flex items-center gap-1 p-1 rounded-xl bg-[var(--bg-surface)] border border-[var(--border-subtle)] text-xs"
      >
        <button
          type="button"
          role="tab"
          aria-selected={tab === 'overview'}
          onClick={() => setTab('overview')}
          className="cs-focus-ring px-3.5 py-1.5 rounded-lg font-medium transition-colors cursor-pointer"
          style={{
            backgroundColor: tab === 'overview' ? 'var(--accent-soft)' : 'transparent',
            color: tab === 'overview' ? 'var(--accent-text)' : 'var(--text-secondary)',
            border: tab === 'overview' ? '1px solid var(--accent-border)' : '1px solid transparent'
          }}
        >
          Visão geral da GPU
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={tab === 'drivers'}
          onClick={() => setTab('drivers')}
          className="cs-focus-ring px-3.5 py-1.5 rounded-lg font-medium transition-colors cursor-pointer"
          style={{
            backgroundColor: tab === 'drivers' ? 'var(--accent-soft)' : 'transparent',
            color: tab === 'drivers' ? 'var(--accent-text)' : 'var(--text-secondary)',
            border: tab === 'drivers' ? '1px solid var(--accent-border)' : '1px solid transparent'
          }}
        >
          Drivers de vídeo
        </button>
      </div>

      {tab === 'drivers' ? (
        <GpuDriversTab />
      ) : (
        <>
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
        <MetricCard
          label="Utilização agregada (WDDM)"
          value={latest ? formatPercent(latest.gpu.usagePct) : UNAVAILABLE}
          percent={latest?.gpu.usagePct ?? null}
          accentColor="#8b5cf6"
          icon={<Monitor className="w-4 h-4" />}
        />
        <MetricCard
          label="VRAM dedicada em uso"
          value={latest ? formatBytes(latest.gpu.dedicatedUsedBytes) : UNAVAILABLE}
          accentColor="#8b5cf6"
        />
        <MetricCard label="Adaptadores detectados" value={String(gpus.length)} />
      </div>

      <div className="space-y-3">
        {gpus.length > 0 ? (
          gpus.map((g, idx) => (
            <div key={idx} className="card p-4 space-y-3">
              <div className="flex items-center justify-between flex-wrap gap-2">
                <h3 className="text-sm font-semibold">{g.name}</h3>
                <span className="text-xs px-2 py-0.5 rounded bg-[var(--bg-elevated)] text-[var(--text-secondary)]">
                  {g.vendor}
                </span>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 text-xs">
                <InfoTile label="VRAM dedicada" value={formatBytes(g.vramBytes)} />
                <InfoTile label="Versão do driver" value={textOrUnavailable(g.driverVersion)} />
                <InfoTile label="Estado" value={textOrUnavailable(g.status)} />
                <InfoTile label="ID PnP" value={textOrUnavailable(g.pnpDeviceId)} />
              </div>
            </div>
          ))
        ) : (
          <div className="card p-4 text-xs text-[var(--text-muted)]">Nenhuma GPU identificada.</div>
        )}
      </div>

      <div className="card p-4 text-xs text-[var(--text-secondary)]">
        Sensores proprietários de temperatura, clock de GPU e Resizable BAR exigem APIs específicas de fabricante
        (NVML/ADL/IGCL) ou agente nativo opcional.
      </div>
        </>
      )}
    </div>
  );
}

export function MemoryPage() {
  const systemInfo = useAppStore((s) => s.systemInfo);
  const samples = useAppStore((s) => s.samples);
  const latest = samples[samples.length - 1] ?? null;
  const [details, setDetails] = useState<MemoryDetails | null>(null);

  useEffect(() => {
    void window.coreshift.system.memoryDetails().then(setDetails).catch(() => {});
  }, []);

  const mem = systemInfo?.memory;
  const usedPct =
    latest && latest.memory.totalBytes > 0
      ? (latest.memory.usedBytes / latest.memory.totalBytes) * 100
      : null;

  return (
    <div className="space-y-5 max-w-[1440px] mx-auto">
      <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4">
        <MetricCard
          label="RAM em uso"
          value={latest ? formatBytes(latest.memory.usedBytes) : '…'}
          sublabel={latest ? `de ${formatBytes(latest.memory.totalBytes)}` : undefined}
          percent={usedPct}
          accentColor="#4f8cff"
          icon={<MemoryStick className="w-4 h-4" />}
        />
        <MetricCard
          label="Disponível"
          value={latest ? formatBytes(latest.memory.availableBytes) : UNAVAILABLE}
          sublabel={latest ? `Cache: ${formatBytes(latest.memory.cachedBytes)}` : undefined}
        />
        <MetricCard
          label="Comprometida"
          value={latest ? formatBytes(latest.memory.committedBytes) : UNAVAILABLE}
          sublabel={latest ? `Limite: ${formatBytes(latest.memory.commitLimitBytes)}` : undefined}
        />
        <MetricCard
          label="Módulos físicos"
          value={mem ? `${mem.modules.length}${mem.slotsTotal ? ` / ${mem.slotsTotal} slots` : ''}` : UNAVAILABLE}
          sublabel={
            details?.automaticPageFile === null || details?.automaticPageFile === undefined
              ? `Paginação: ${UNAVAILABLE}`
              : details.automaticPageFile
                ? 'Paginação gerenciada pelo Windows'
                : 'Paginação personalizada'
          }
        />
      </div>

      {/* Módulos instalados */}
      <div className="card p-4 space-y-3">
        <h3 className="text-sm font-semibold">Módulos de memória instalados</h3>
        {mem && mem.modules.length > 0 ? (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs border-collapse">
              <thead>
                <tr className="text-[var(--text-muted)] border-b border-[var(--border-subtle)]">
                  <th className="py-2 pr-3 font-medium">Slot</th>
                  <th className="py-2 pr-3 font-medium">Capacidade</th>
                  <th className="py-2 pr-3 font-medium">Tipo / Formato</th>
                  <th className="py-2 pr-3 font-medium">Frequência</th>
                  <th className="py-2 font-medium">Fabricante / Modelo</th>
                </tr>
              </thead>
              <tbody>
                {mem.modules.map((m, idx) => (
                  <tr key={idx} className="border-b border-[var(--border-subtle)] last:border-0">
                    <td className="py-2 pr-3 mono-num">{textOrUnavailable(m.slot)}</td>
                    <td className="py-2 pr-3 mono-num">{formatBytes(m.capacityBytes)}</td>
                    <td className="py-2 pr-3">
                      {[m.memoryType, m.formFactor].filter(Boolean).join(' • ') || UNAVAILABLE}
                    </td>
                    <td className="py-2 pr-3 mono-num">
                      {m.configuredSpeedMTs ?? m.speedMTs
                        ? `${m.configuredSpeedMTs ?? m.speedMTs} MT/s`
                        : UNAVAILABLE}
                    </td>
                    <td className="py-2 text-[var(--text-secondary)]">
                      {[m.manufacturer, m.partNumber].filter(Boolean).join(' — ') || UNAVAILABLE}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : (
          <div className="text-xs text-[var(--text-muted)]">{UNAVAILABLE}</div>
        )}
      </div>

      {/* Top processos por consumo de RAM */}
      <div className="card p-4 space-y-3">
        <h3 className="text-sm font-semibold">Processos com maior consumo de RAM (Working Set)</h3>
        {details && details.topProcesses.length > 0 ? (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs border-collapse">
              <thead>
                <tr className="text-[var(--text-muted)] border-b border-[var(--border-subtle)]">
                  <th className="py-1.5 pr-3 font-medium">Processo</th>
                  <th className="py-1.5 pr-3 font-medium">PID</th>
                  <th className="py-1.5 pr-3 font-medium">Working Set</th>
                  <th className="py-1.5 font-medium">Memória Privada</th>
                </tr>
              </thead>
              <tbody>
                {details.topProcesses.map((p) => (
                  <tr key={p.pid} className="border-b border-[var(--border-subtle)] last:border-0">
                    <td className="py-1.5 pr-3 font-medium">{p.name}</td>
                    <td className="py-1.5 pr-3 mono-num text-[var(--text-secondary)]">{p.pid}</td>
                    <td className="py-1.5 pr-3 mono-num">{formatBytes(p.workingSetBytes)}</td>
                    <td className="py-1.5 mono-num text-[var(--text-secondary)]">{formatBytes(p.privateBytes)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : (
          <div className="text-xs text-[var(--text-muted)]">Carregando lista de processos…</div>
        )}
      </div>
    </div>
  );
}

export function StoragePage() {
  const systemInfo = useAppStore((s) => s.systemInfo);
  const samples = useAppStore((s) => s.samples);
  const latest = samples[samples.length - 1] ?? null;

  return (
    <div className="space-y-5 max-w-[1440px] mx-auto">
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
        <MetricCard
          label="Atividade total dos discos"
          value={latest ? formatPercent(latest.disk.activePct) : UNAVAILABLE}
          percent={latest?.disk.activePct ?? null}
          accentColor="#f5a524"
          icon={<HardDrive className="w-4 h-4" />}
        />
        <MetricCard
          label="Taxa de leitura"
          value={latest ? formatBytesPerSec(latest.disk.readBps) : UNAVAILABLE}
        />
        <MetricCard
          label="Taxa de escrita"
          value={latest ? formatBytesPerSec(latest.disk.writeBps) : UNAVAILABLE}
        />
      </div>

      <div className="card p-4 space-y-3">
        <h3 className="text-sm font-semibold">Unidades físicas detectadas</h3>
        {systemInfo && systemInfo.disks.length > 0 ? (
          <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
            {systemInfo.disks.map((d) => (
              <div key={d.id} className="card-elevated p-3.5 space-y-2 text-xs">
                <div className="flex items-center justify-between gap-2">
                  <span className="font-semibold truncate">{textOrUnavailable(d.model)}</span>
                  <span className="px-2 py-0.5 rounded bg-[var(--bg-surface)] mono-num text-[11px]">
                    {d.mediaType}
                    {d.busType ? ` • ${d.busType}` : ''}
                  </span>
                </div>
                <div className="flex items-center justify-between text-[var(--text-secondary)]">
                  <span>Capacidade: {formatBytes(d.sizeBytes)}</span>
                  <span>Saúde: {textOrUnavailable(d.healthStatus)}</span>
                </div>
              </div>
            ))}
          </div>
        ) : (
          <div className="text-xs text-[var(--text-muted)]">{UNAVAILABLE}</div>
        )}
      </div>

      <div className="card p-4 space-y-3">
        <h3 className="text-sm font-semibold">Partições e espaço disponível</h3>
        {systemInfo && systemInfo.volumes.length > 0 ? (
          <div className="space-y-3">
            {systemInfo.volumes.map((v) => {
              const used =
                v.sizeBytes !== null && v.freeBytes !== null ? Math.max(0, v.sizeBytes - v.freeBytes) : null;
              const pct = used !== null && v.sizeBytes ? (used / v.sizeBytes) * 100 : 0;
              return (
                <div key={v.letter} className="card-elevated p-3 space-y-1.5 text-xs">
                  <div className="flex items-center justify-between">
                    <span className="font-semibold">
                      Unidade {v.letter} {v.label ? `— ${v.label}` : ''} ({textOrUnavailable(v.fileSystem)})
                    </span>
                    <span className="mono-num text-[var(--text-secondary)]">
                      {formatBytes(used)} usados • {formatBytes(v.freeBytes)} livres • Total {formatBytes(v.sizeBytes)}
                    </span>
                  </div>
                  <div className="h-2 rounded-full bg-[var(--bg-base)] overflow-hidden">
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
  );
}

function InfoTile({ label, value }: { label: string; value: string }) {
  return (
    <div className="card-elevated p-3">
      <div className="text-[11px] text-[var(--text-muted)]">{label}</div>
      <div className="font-medium mt-0.5 mono-num selectable break-all">{value}</div>
    </div>
  );
}
