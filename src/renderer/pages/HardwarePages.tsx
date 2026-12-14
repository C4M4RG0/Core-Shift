import { useEffect, useState } from 'react';
import type { CpuDetails, MemoryDetails } from '@shared/types/system';
import { List, ListRow, Panel, Tabs, type TabItem } from '@renderer/components/ui';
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

type GpuSubTab = 'overview' | 'drivers';

const GPU_TABS: readonly TabItem<GpuSubTab>[] = [
  { id: 'overview', label: 'Visão geral da GPU' },
  { id: 'drivers', label: 'Drivers de vídeo' }
];

function StatCell({ label, value, detail }: { label: string; value: string; detail?: string }) {
  const isUnavailable = value === UNAVAILABLE;
  const displayValue = isUnavailable ? '—' : value;
  const displayDetail = isUnavailable ? (detail ? `${UNAVAILABLE} • ${detail}` : UNAVAILABLE) : detail;

  return (
    <div className="px-4 py-3.5 flex flex-col gap-1 min-w-0">
      <div className="text-[11.5px] font-medium text-[var(--text-secondary)] truncate">{label}</div>
      <div className="cs-display text-[22px] leading-tight font-semibold text-[var(--text-primary)] truncate">
        {displayValue}
      </div>
      {displayDetail && (
        <div
          className={`text-[11px] tabular-nums truncate ${
            isUnavailable ? 'text-[var(--text-muted)]' : 'text-[var(--text-secondary)]'
          }`}
          title={displayDetail}
        >
          {displayDetail}
        </div>
      )}
    </div>
  );
}

export function formatCoresThreads(cores: number | null | undefined, threads: number | null | undefined): string {
  const hasCores = typeof cores === 'number' && cores > 0;
  const hasThreads = typeof threads === 'number' && threads > 0;
  if (hasCores && hasThreads) {
    return `${cores} ${cores === 1 ? 'núcleo' : 'núcleos'}, ${threads} ${threads === 1 ? 'thread' : 'threads'}`;
  }
  if (hasThreads) {
    return `${threads} ${threads === 1 ? 'thread' : 'threads'}`;
  }
  if (hasCores) {
    return `${cores} ${cores === 1 ? 'núcleo' : 'núcleos'}`;
  }
  return UNAVAILABLE;
}

export function pickCoreGridColumns(count: number): number {
  if (count <= 0) return 4;
  if (count <= 4) return count;
  for (const cols of [8, 6, 5, 4, 3, 2]) {
    if (cols <= count && count % cols === 0) return cols;
  }
  return Math.min(6, count);
}

function coreGridClass(count: number): string {
  const cols = pickCoreGridColumns(count);
  switch (cols) {
    case 2:
      return 'grid-cols-2';
    case 3:
      return 'grid-cols-2 sm:grid-cols-3';
    case 4:
      return 'grid-cols-2 sm:grid-cols-4';
    case 5:
      return 'grid-cols-2 sm:grid-cols-5';
    case 6:
      return 'grid-cols-2 sm:grid-cols-3 lg:grid-cols-6';
    case 8:
      return 'grid-cols-2 sm:grid-cols-4 xl:grid-cols-8';
    default:
      return 'grid-cols-2 sm:grid-cols-3 lg:grid-cols-6';
  }
}

function sanitizeAcpiThermalC(tempC: number | null | undefined): number | null {
  if (tempC === null || tempC === undefined || !Number.isFinite(tempC)) return null;
  if (tempC < 20 || tempC > 110) return null;
  return tempC;
}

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
  const nominalClockMHz = cpu?.maxClockMHz ?? cpu?.baseClockMHz ?? null;
  const observedFreqs = samples
    .map((s) => s.cpu.freqMHz)
    .filter((f): f is number => typeof f === 'number' && Number.isFinite(f) && f > 0);
  const maxObservedMHz = observedFreqs.length > 0 ? Math.max(...observedFreqs) : null;
  const freqDetail = (() => {
    const parts: string[] = [];
    if (nominalClockMHz) parts.push(`Nominal ${formatFreqMHz(nominalClockMHz)}`);
    if (maxObservedMHz) parts.push(`Máxima observada ${formatFreqMHz(maxObservedMHz)}`);
    return parts.length > 0 ? parts.join(', ') : undefined;
  })();
  const validThermalC = sanitizeAcpiThermalC(latest?.thermalZoneC);

  return (
    <div className="flex flex-col gap-[var(--space-panel-gap)]">
      <Panel padded={false} className="overflow-hidden">
        <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 divide-y sm:divide-y-0 sm:divide-x divide-[var(--border-subtle)]">
          <StatCell
            label="Utilização total"
            value={latest ? formatPercent(latest.cpu.usagePct) : '—'}
            detail={textOrUnavailable(cpu?.name)}
          />
          <StatCell
            label="Frequência atual"
            value={latest ? formatFreqMHz(latest.cpu.freqMHz) : UNAVAILABLE}
            detail={freqDetail}
          />
          <StatCell
            label="Núcleos e threads"
            value={formatCoresThreads(cpu?.cores, cpu?.threads)}
            detail={cpu?.socket ? `Soquete ${cpu.socket}` : undefined}
          />
          <StatCell
            label="Plano de energia ativo"
            value={textOrUnavailable(details?.powerPlan.name)}
            detail={details?.powerPlan.guid ? 'Plano de energia do Windows' : undefined}
          />
        </div>
      </Panel>

      <Panel title="Utilização por núcleo lógico">
        {perCore.length > 0 ? (
          <div className={`grid ${coreGridClass(perCore.length)} gap-x-5 gap-y-3`}>
            {perCore.map((pct, i) => (
              <div key={i} className="space-y-1.5 min-w-0">
                <div className="flex items-center justify-between text-[11.5px]">
                  <span className="text-[var(--text-secondary)] tabular-nums">CPU {i}</span>
                  <span className="tabular-nums font-medium text-[var(--text-primary)]">{formatPercent(pct, 0)}</span>
                </div>
                <div className="h-1.5 rounded-full bg-[var(--bg-elevated)] overflow-hidden">
                  <div
                    className={`h-full rounded-full ${pct > 85 ? 'bg-[var(--risk-moderate)]' : 'bg-[var(--accent)]'}`}
                    style={{ width: `${Math.min(100, pct)}%` }}
                  />
                </div>
              </div>
            ))}
          </div>
        ) : (
          <div className="text-[12.5px] text-[var(--text-muted)]">Aguardando amostras…</div>
        )}
      </Panel>

      <Panel title="Detalhes" padded={false}>
        <List ariaLabel="Detalhes do processador" className="border-0">
          <ListRow className="justify-between gap-4 py-2.5 px-4 text-[12.5px]">
            <span className="text-[var(--text-secondary)]">Cache L2</span>
            <span
              className={`tabular-nums font-medium ${
                cpu?.l2CacheKB ? 'text-[var(--text-primary)]' : 'text-[var(--text-muted)]'
              }`}
            >
              {cpu?.l2CacheKB ? formatBytes(cpu.l2CacheKB * 1024, 1) : UNAVAILABLE}
            </span>
          </ListRow>
          <ListRow className="justify-between gap-4 py-2.5 px-4 text-[12.5px]">
            <span className="text-[var(--text-secondary)]">Cache L3</span>
            <span
              className={`tabular-nums font-medium ${
                cpu?.l3CacheKB ? 'text-[var(--text-primary)]' : 'text-[var(--text-muted)]'
              }`}
            >
              {cpu?.l3CacheKB ? formatBytes(cpu.l3CacheKB * 1024, 1) : UNAVAILABLE}
            </span>
          </ListRow>
          <ListRow className="justify-between gap-4 py-2.5 px-4 text-[12.5px]">
            <span className="text-[var(--text-secondary)]">Virtualização no firmware</span>
            <span
              className={`font-medium ${
                cpu?.virtualizationEnabled === null || cpu?.virtualizationEnabled === undefined
                  ? 'text-[var(--text-muted)]'
                  : 'text-[var(--text-primary)]'
              }`}
            >
              {cpu?.virtualizationEnabled === null || cpu?.virtualizationEnabled === undefined
                ? UNAVAILABLE
                : cpu.virtualizationEnabled
                  ? 'Habilitada'
                  : 'Desabilitada'}
            </span>
          </ListRow>
          {validThermalC !== null && (
            <ListRow className="justify-between gap-4 py-2.5 px-4 text-[12.5px]">
              <div className="min-w-0">
                <div className="text-[var(--text-secondary)]">Zona térmica ACPI</div>
                <div className="text-[11px] text-[var(--text-muted)]">
                  Sensor da placa-mãe, não é a temperatura do processador
                </div>
              </div>
              <span className="tabular-nums font-medium text-[var(--text-primary)] shrink-0">
                {formatTempC(validThermalC)}
              </span>
            </ListRow>
          )}
        </List>
      </Panel>
    </div>
  );
}

export function GpuPage() {
  const [tab, setTab] = useState<GpuSubTab>('overview');
  const systemInfo = useAppStore((s) => s.systemInfo);
  const samples = useAppStore((s) => s.samples);
  const latest = samples[samples.length - 1] ?? null;
  const gpus = systemInfo?.gpus ?? [];

  return (
    <div className="flex flex-col gap-[var(--space-panel-gap)]">
      <Tabs ariaLabel="Seções de Placa de vídeo" items={GPU_TABS} activeId={tab} onChange={setTab} />

      {tab === 'drivers' ? (
        <GpuDriversTab />
      ) : (
        <>
          <Panel padded={false} className="overflow-hidden">
            <div className="grid grid-cols-1 sm:grid-cols-3 divide-y sm:divide-y-0 sm:divide-x divide-[var(--border-subtle)]">
              <StatCell
                label="Utilização agregada (WDDM)"
                value={latest ? formatPercent(latest.gpu.usagePct) : UNAVAILABLE}
              />
              <StatCell
                label="VRAM dedicada em uso"
                value={latest ? formatBytes(latest.gpu.dedicatedUsedBytes) : UNAVAILABLE}
              />
              <StatCell label="Adaptadores detectados" value={String(gpus.length)} />
            </div>
          </Panel>

          <div className="space-y-3">
            {gpus.length > 0 ? (
              gpus.map((g, idx) => (
                <Panel
                  key={idx}
                  title={g.name}
                  actions={
                    <span className="text-[11px] px-2 py-0.5 rounded-[var(--radius-control)] bg-[var(--bg-elevated)] text-[var(--text-secondary)]">
                      {g.vendor}
                    </span>
                  }
                >
                  <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 text-[12.5px]">
                    <InfoTile label="VRAM dedicada" value={formatBytes(g.vramBytes)} />
                    <InfoTile label="Versão do driver" value={textOrUnavailable(g.driverVersion)} />
                    <InfoTile label="Estado" value={textOrUnavailable(g.status)} />
                    <InfoTile label="ID PnP" value={textOrUnavailable(g.pnpDeviceId)} mono />
                  </div>
                </Panel>
              ))
            ) : (
              <Panel className="text-[12.5px] text-[var(--text-muted)]">Nenhuma GPU identificada.</Panel>
            )}
          </div>

          <Panel className="text-[12.5px] text-[var(--text-secondary)]">
            Sensores proprietários de temperatura, clock de GPU e Resizable BAR exigem APIs específicas de fabricante
            (NVML/ADL/IGCL) ou agente nativo opcional.
          </Panel>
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

  return (
    <div className="flex flex-col gap-[var(--space-panel-gap)]">
      <Panel padded={false} className="overflow-hidden">
        <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 divide-y sm:divide-y-0 sm:divide-x divide-[var(--border-subtle)]">
          <StatCell
            label="RAM em uso"
            value={latest ? formatBytes(latest.memory.usedBytes) : '—'}
            detail={latest ? `de ${formatBytes(latest.memory.totalBytes)}` : undefined}
          />
          <StatCell
            label="Disponível"
            value={latest ? formatBytes(latest.memory.availableBytes) : UNAVAILABLE}
            detail={latest ? `Cache: ${formatBytes(latest.memory.cachedBytes)}` : undefined}
          />
          <StatCell
            label="Comprometida"
            value={latest ? formatBytes(latest.memory.committedBytes) : UNAVAILABLE}
            detail={latest ? `Limite: ${formatBytes(latest.memory.commitLimitBytes)}` : undefined}
          />
          <StatCell
            label="Módulos físicos"
            value={mem ? `${mem.modules.length}${mem.slotsTotal ? ` / ${mem.slotsTotal} slots` : ''}` : UNAVAILABLE}
            detail={
              details?.automaticPageFile === null || details?.automaticPageFile === undefined
                ? `Paginação: ${UNAVAILABLE}`
                : details.automaticPageFile
                  ? 'Paginação gerenciada pelo Windows'
                  : 'Paginação personalizada'
            }
          />
        </div>
      </Panel>

      <Panel title="Módulos de memória instalados">
        {mem && mem.modules.length > 0 ? (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-[12.5px] border-collapse">
              <thead>
                <tr className="text-[var(--text-muted)] border-b border-[var(--border-subtle)] text-[11px]">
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
                    <td className="py-2 pr-3 tabular-nums">{textOrUnavailable(m.slot)}</td>
                    <td className="py-2 pr-3 tabular-nums">{formatBytes(m.capacityBytes)}</td>
                    <td className="py-2 pr-3">
                      {[m.memoryType, m.formFactor].filter(Boolean).join(' • ') || UNAVAILABLE}
                    </td>
                    <td className="py-2 pr-3 tabular-nums">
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
          <div className="text-[12.5px] text-[var(--text-muted)]">{UNAVAILABLE}</div>
        )}
      </Panel>

      <Panel title="Processos com maior consumo de RAM (Working Set)">
        {details && details.topProcesses.length > 0 ? (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-[12.5px] border-collapse">
              <thead>
                <tr className="text-[var(--text-muted)] border-b border-[var(--border-subtle)] text-[11px]">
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
                    <td className="py-1.5 pr-3 tabular-nums">{formatBytes(p.workingSetBytes)}</td>
                    <td className="py-1.5 tabular-nums text-[var(--text-secondary)]">{formatBytes(p.privateBytes)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : (
          <div className="text-[12.5px] text-[var(--text-muted)]">Carregando lista de processos…</div>
        )}
      </Panel>
    </div>
  );
}

export function StoragePage() {
  const systemInfo = useAppStore((s) => s.systemInfo);
  const samples = useAppStore((s) => s.samples);
  const latest = samples[samples.length - 1] ?? null;

  return (
    <div className="flex flex-col gap-[var(--space-panel-gap)]">
      <Panel padded={false} className="overflow-hidden">
        <div className="grid grid-cols-1 sm:grid-cols-3 divide-y sm:divide-y-0 sm:divide-x divide-[var(--border-subtle)]">
          <StatCell
            label="Atividade total dos discos"
            value={latest ? formatPercent(latest.disk.activePct) : UNAVAILABLE}
          />
          <StatCell
            label="Taxa de leitura"
            value={latest ? formatBytesPerSec(latest.disk.readBps) : UNAVAILABLE}
          />
          <StatCell
            label="Taxa de escrita"
            value={latest ? formatBytesPerSec(latest.disk.writeBps) : UNAVAILABLE}
          />
        </div>
      </Panel>

      <Panel title="Unidades físicas detectadas" padded={false}>
        {systemInfo && systemInfo.disks.length > 0 ? (
          <List ariaLabel="Unidades físicas" className="border-0">
            {systemInfo.disks.map((d) => (
              <ListRow key={d.id} className="flex-wrap gap-3 py-3 px-4 text-[12.5px]">
                <div className="min-w-0 flex-1 space-y-0.5">
                  <div className="font-semibold text-[var(--text-primary)] truncate">
                    {textOrUnavailable(d.model)}
                  </div>
                  <div className="text-[11px] text-[var(--text-secondary)]">
                    Capacidade: {formatBytes(d.sizeBytes)} • Saúde: {textOrUnavailable(d.healthStatus)}
                  </div>
                </div>
                <span className="px-2 py-0.5 rounded-[var(--radius-control)] bg-[var(--bg-elevated)] tabular-nums text-[11px] shrink-0">
                  {d.mediaType}
                  {d.busType ? ` • ${d.busType}` : ''}
                </span>
              </ListRow>
            ))}
          </List>
        ) : (
          <div className="p-4 text-[12.5px] text-[var(--text-muted)]">{UNAVAILABLE}</div>
        )}
      </Panel>

      <Panel title="Partições e espaço disponível" padded={false}>
        {systemInfo && systemInfo.volumes.length > 0 ? (
          <List ariaLabel="Partições e espaço disponível" className="border-0">
            {systemInfo.volumes.map((v) => {
              const used =
                v.sizeBytes !== null && v.freeBytes !== null ? Math.max(0, v.sizeBytes - v.freeBytes) : null;
              const pct = used !== null && v.sizeBytes ? (used / v.sizeBytes) * 100 : 0;
              return (
                <ListRow key={v.letter} className="flex-col items-stretch gap-1.5 py-3 px-4 text-[12.5px]">
                  <div className="flex items-center justify-between gap-2 flex-wrap">
                    <span className="font-semibold text-[var(--text-primary)]">
                      Unidade {v.letter} {v.label ? `— ${v.label}` : ''} ({textOrUnavailable(v.fileSystem)})
                    </span>
                    <span className="tabular-nums text-[11px] text-[var(--text-secondary)]">
                      {formatBytes(used)} usados • {formatBytes(v.freeBytes)} livres • Total {formatBytes(v.sizeBytes)}
                    </span>
                  </div>
                  <div className="h-2 rounded-full bg-[var(--bg-elevated)] overflow-hidden">
                    <div
                      className={`h-full rounded-full ${pct > 90 ? 'bg-[var(--danger)]' : 'bg-[var(--accent)]'}`}
                      style={{ width: `${Math.min(100, pct)}%` }}
                    />
                  </div>
                </ListRow>
              );
            })}
          </List>
        ) : (
          <div className="p-4 text-[12.5px] text-[var(--text-muted)]">{UNAVAILABLE}</div>
        )}
      </Panel>
    </div>
  );
}

function InfoTile({ label, value, mono = false }: { label: string; value: string; mono?: boolean }) {
  return (
    <div className="p-3 rounded-[var(--radius-control)] bg-[var(--bg-elevated)] border border-[var(--border-subtle)]">
      <div className="text-[11px] text-[var(--text-muted)]">{label}</div>
      <div
        className={`font-medium mt-0.5 selectable break-all ${
          mono ? 'mono-num' : 'tabular-nums'
        } ${value === UNAVAILABLE ? 'text-[var(--text-muted)]' : 'text-[var(--text-primary)]'}`}
      >
        {value}
      </div>
    </div>
  );
}
