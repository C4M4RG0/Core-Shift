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
            detail={`Base: ${formatFreqMHz(cpu?.baseClockMHz)} • Máx: ${formatFreqMHz(cpu?.maxClockMHz)}`}
          />
          <StatCell
            label="Núcleos / Threads"
            value={cpu?.cores && cpu.threads ? `${cpu.cores}C / ${cpu.threads}T` : UNAVAILABLE}
            detail={`Soquete: ${textOrUnavailable(cpu?.socket)}`}
          />
          <StatCell
            label="Plano de energia ativo"
            value={textOrUnavailable(details?.powerPlan.name)}
            detail={`Zona térmica: ${latest ? formatTempC(latest.thermalZoneC) : UNAVAILABLE}`}
          />
        </div>
      </Panel>

      <Panel title="Utilização por núcleo lógico">
        {perCore.length > 0 ? (
          <div className="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-6 xl:grid-cols-8 gap-2.5">
            {perCore.map((pct, i) => (
              <div
                key={i}
                className="p-2.5 rounded-[var(--radius-control)] bg-[var(--bg-elevated)] border border-[var(--border-subtle)] space-y-1.5"
              >
                <div className="flex items-center justify-between text-[11px]">
                  <span className="text-[var(--text-muted)] tabular-nums">CPU {i}</span>
                  <span className="tabular-nums font-medium">{formatPercent(pct, 0)}</span>
                </div>
                <div className="h-1.5 rounded-full bg-[var(--bg-base)] overflow-hidden">
                  <div
                    className={`h-full rounded-full ${pct > 85 ? 'bg-[var(--warn)]' : 'bg-[var(--accent)]'}`}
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

      <Panel>
        <div className="grid grid-cols-1 md:grid-cols-3 gap-3 text-[12.5px]">
          <InfoTile label="Cache L2" value={cpu?.l2CacheKB ? formatBytes(cpu.l2CacheKB * 1024, 1) : UNAVAILABLE} />
          <InfoTile label="Cache L3" value={cpu?.l3CacheKB ? formatBytes(cpu.l3CacheKB * 1024, 1) : UNAVAILABLE} />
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
