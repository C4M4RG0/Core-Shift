import { createHash, randomUUID } from 'node:crypto';
import type { HardwareCollector } from '@core/hardware/collector';
import type { CoreDatabase } from '@core/storage/database';
import type { AppLogger } from '@core/storage/logger';
import type { OperationRecord } from '@shared/types/app';
import type {
  InventoryCaptureRecord,
  InventoryCaptureSummary,
  InventoryComparisonReport,
  InventoryDiffItem,
  InventorySectionKey,
  InventorySnapshotData,
  SectionReadHealth
} from '@shared/types/inventory';
import type { CpuDetails, SystemInfo } from '@shared/types/system';
import type { DriverInventoryEntry } from '@shared/types/updates-drivers';

const SECTION_LABELS: Record<InventorySectionKey, string> = {
  os: 'Sistema operacional (Edição e Build)',
  volumes: 'Volumes de armazenamento',
  displays: 'Monitores',
  powerPlan: 'Plano de energia',
  gpus: 'Placas de vídeo e drivers',
  disks: 'Discos físicos'
};

export class InventoryService {
  constructor(
    private readonly db: CoreDatabase,
    private readonly hardware: HardwareCollector,
    private readonly logger?: AppLogger,
    private readonly fetchDrivers?: () => Promise<DriverInventoryEntry[]>
  ) {}

  async captureManual(label?: string): Promise<InventoryCaptureSummary> {
    const [sys, cpuDetails, drivers] = await Promise.all([
      this.hardware.getSystemInfo(true),
      this.hardware.getCpuDetails(),
      this.fetchDrivers ? this.fetchDrivers().catch(() => null) : Promise.resolve([])
    ]);

    const record = buildInventoryCaptureRecord(sys, cpuDetails, label, drivers);
    this.db.insertInventoryCapture(record);
    this.logger?.info('inventory', `Captura manual registrada (${record.id})`, {
      label: record.label,
      partialRead: record.partialRead,
      warnings: record.warningCount
    });

    const { data: _d, sha256: _s, ...summary } = record;
    return summary;
  }

  listCaptures(limit = 50): InventoryCaptureSummary[] {
    return this.db.listInventoryCaptures(limit);
  }

  deleteCapture(id: string): boolean {
    const deleted = this.db.deleteInventoryCapture(id);
    if (deleted) {
      this.logger?.info('inventory', `Captura removida do armazenamento local (${id})`);
    }
    return deleted;
  }

  compare(fromId: string, toId: string): InventoryComparisonReport {
    const fromRec = this.db.getInventoryCapture(fromId);
    const toRec = this.db.getInventoryCapture(toId);
    if (!fromRec || !toRec) {
      throw new Error('Uma ou ambas as capturas selecionadas não foram encontradas.');
    }

    const minTs = Math.min(fromRec.capturedAt, toRec.capturedAt);
    const maxTs = Math.max(fromRec.capturedAt, toRec.capturedAt);
    const ops = this.db.listOperationsInRange(minTs, maxTs);

    return compareInventoryCaptures(fromRec, toRec, ops);
  }
}

export function evaluateSectionHealth(
  sys: SystemInfo,
  cpuDetails: CpuDetails
): Record<InventorySectionKey, SectionReadHealth> {
  const warns = sys.warnings ?? [];
  const findWarning = (rx: RegExp): string | null => warns.find((w) => rx.test(w)) ?? null;

  const osWarn = findWarning(/Win32_OperatingSystem|CurrentVersion|Coleta detalhada indisponível/i);
  const volWarn = findWarning(/Win32_LogicalDisk|Coleta detalhada indisponível/i);
  const gpuWarn = findWarning(/Win32_VideoController|Coleta detalhada indisponível/i);
  const diskWarn = findWarning(/MSFT_PhysicalDisk.*Win32_DiskDrive|Win32_DiskDrive|Coleta detalhada indisponível/i);

  const powerOk = cpuDetails.powerPlan.guid !== null || cpuDetails.powerPlan.name !== null;

  return {
    os: {
      ok: !osWarn && sys.os.build !== null,
      warning: osWarn ?? (sys.os.build === null ? 'Build do Windows não pôde ser lido.' : null)
    },
    volumes: {
      ok: !volWarn,
      warning: volWarn
    },
    displays: {
      ok: true,
      warning: null
    },
    powerPlan: {
      ok: powerOk,
      warning: powerOk ? null : 'Plano de energia ativo indisponível via powercfg.'
    },
    gpus: {
      ok: !gpuWarn,
      warning: gpuWarn
    },
    disks: {
      ok: !diskWarn && (sys.disks.length > 0 || !findWarning(/MSFT_PhysicalDisk/i)),
      warning: diskWarn ?? (sys.disks.length === 0 ? findWarning(/MSFT_PhysicalDisk/i) : null)
    }
  };
}

export function buildInventoryCaptureRecord(
  sys: SystemInfo,
  cpuDetails: CpuDetails,
  customLabel?: string,
  /** `null` = a leitura de drivers falhou. */
  drivers?: DriverInventoryEntry[] | null
): InventoryCaptureRecord {
  const capturedAt = Date.now();
  const sectionHealth = evaluateSectionHealth(sys, cpuDetails);
  const partialRead = Object.values(sectionHealth).some((s) => !s.ok);

  const data: InventorySnapshotData = {
    os: {
      caption: sys.os.caption,
      editionId: sys.os.editionId,
      displayVersion: sys.os.displayVersion,
      build: sys.os.build,
      ubr: sys.os.ubr,
      architecture: sys.os.architecture,
      isLtsc: sys.os.isLtsc,
      computerName: sys.os.computerName
    },
    volumes: sys.volumes,
    displays: sys.displays,
    powerPlan: cpuDetails.powerPlan,
    gpus: sys.gpus.map((g) => ({
      name: g.name,
      vendor: g.vendor,
      driverVersion: g.driverVersion,
      driverDate: g.driverDate,
      vramBytes: g.vramBytes,
      pnpDeviceId: g.pnpDeviceId,
      status: g.status
    })),
    disks: sys.disks,
    drivers: drivers && drivers.length > 0 ? drivers : undefined,
    ...(drivers === null ? { driversReadFailed: true as const } : {}),
    sectionHealth,
    warnings: drivers === null ? [...sys.warnings, 'A lista de drivers não pôde ser lida nesta captura.'] : sys.warnings
  };

  const osLabel = [
    sys.os.caption ?? 'Windows',
    sys.os.displayVersion,
    sys.os.build ? `Build ${sys.os.build}${sys.os.ubr !== null ? `.${sys.os.ubr}` : ''}` : null
  ]
    .filter(Boolean)
    .join(' • ');

  const label =
    customLabel && customLabel.trim().length > 0
      ? customLabel.trim()
      : `Captura manual (${new Date(capturedAt).toLocaleString('pt-BR')})`;

  const sha256 = createHash('sha256').update(JSON.stringify(data), 'utf8').digest('hex');

  return {
    id: `inv-${randomUUID()}`,
    capturedAt,
    label,
    trigger: 'manual',
    osLabel,
    volumeCount: sys.volumes.length,
    displayCount: sys.displays.length,
    gpuCount: sys.gpus.length,
    diskCount: sys.disks.length,
    powerPlanName: cpuDetails.powerPlan.name,
    partialRead,
    warningCount: data.warnings.length,
    data,
    sha256
  };
}

/**
 * Compara duas capturas de inventário (from -> to).
 * Regra crítica: se uma seção falhou na leitura em qualquer uma das capturas,
 * ela é marcada como `unverified` em vez de gerar falsas remoções em massa.
 */
export function compareInventoryCaptures(
  from: InventoryCaptureRecord,
  to: InventoryCaptureRecord,
  operationsInInterval: readonly OperationRecord[] = []
): InventoryComparisonReport {
  const changes: InventoryDiffItem[] = [];
  const unverifiedSections: InventoryComparisonReport['unverifiedSections'] = [];

  // Na v0.1.0 todas as operações registradas são somente leitura (detection/simulation).
  // Só atribuímos ao CoreShift se no futuro existir uma operação de escrita aplicada.
  const hasWriteOp = operationsInInterval.some(
    (op) => (op.kind as string) === 'apply' || (op.kind as string) === 'revert'
  );
  const attribution = hasWriteOp ? 'coreshift-operation' : 'external-or-untracked';
  const attributionNote = hasWriteOp
    ? 'Houve operação de escrita do CoreShift no intervalo entre as capturas (verifique o histórico).'
    : 'Mudança externa ou fora do escopo de escrita do CoreShift (nenhuma alteração foi aplicada pelo CoreShift neste intervalo).';

  const observedAt = to.capturedAt;

  const checkSection = (section: InventorySectionKey): boolean => {
    const hFrom = from.data.sectionHealth?.[section] ?? { ok: true, warning: null };
    const hTo = to.data.sectionHealth?.[section] ?? { ok: true, warning: null };
    if (!hFrom.ok || !hTo.ok) {
      const reason = !hFrom.ok && !hTo.ok
        ? `Leitura parcial em ambas as capturas (${hTo.warning ?? hFrom.warning ?? 'fonte indisponível'}).`
        : !hFrom.ok
          ? `Leitura parcial na captura base (${hFrom.warning ?? 'fonte indisponível'}).`
          : `Leitura parcial na captura atual (${hTo.warning ?? 'fonte indisponível'}).`;
      unverifiedSections.push({ section, sectionLabel: SECTION_LABELS[section], reason });
      changes.push({
        id: `${section}:unverified`,
        section,
        sectionLabel: SECTION_LABELS[section],
        entity: SECTION_LABELS[section],
        field: 'Integridade da leitura',
        kind: 'unverified',
        previousValue: hFrom.ok ? 'Leitura completa' : 'Leitura parcial',
        currentValue: hTo.ok ? 'Leitura completa' : 'Leitura parcial',
        source: 'Diagnóstico de coleta',
        observedAt,
        attribution: 'external-or-untracked',
        attributionNote: `${reason} Itens desta seção não foram marcados como removidos para evitar falsos positivos.`
      });
      return false;
    }
    return true;
  };

  // 1. Sistema operacional (edição, versão, build, UBR)
  if (checkSection('os')) {
    const fields: Array<{ key: keyof InventorySnapshotData['os']; label: string }> = [
      { key: 'caption', label: 'Sistema operacional' },
      { key: 'editionId', label: 'Edição' },
      { key: 'displayVersion', label: 'Versão' },
      { key: 'build', label: 'Build' },
      { key: 'ubr', label: 'Revisão (UBR)' }
    ];
    for (const f of fields) {
      const prev = from.data.os[f.key];
      const curr = to.data.os[f.key];
      if (String(prev ?? '') !== String(curr ?? '')) {
        changes.push({
          id: `os:${String(f.key)}`,
          section: 'os',
          sectionLabel: SECTION_LABELS.os,
          entity: 'Windows',
          field: f.label,
          kind: 'changed',
          previousValue: prev !== null && prev !== undefined ? String(prev) : 'Não disponível',
          currentValue: curr !== null && curr !== undefined ? String(curr) : 'Não disponível',
          source: 'HKLM CurrentVersion / Win32_OperatingSystem',
          observedAt,
          attribution,
          attributionNote
        });
      }
    }
  }

  // 2. Plano de energia
  if (checkSection('powerPlan')) {
    const prevPlan = formatPowerPlan(from.data.powerPlan);
    const currPlan = formatPowerPlan(to.data.powerPlan);
    if (prevPlan !== currPlan) {
      changes.push({
        id: 'powerPlan:active',
        section: 'powerPlan',
        sectionLabel: SECTION_LABELS.powerPlan,
        entity: 'Esquema ativo',
        field: 'Plano de energia',
        kind: 'changed',
        previousValue: prevPlan,
        currentValue: currPlan,
        source: 'powercfg /getactivescheme',
        observedAt,
        attribution,
        attributionNote
      });
    }
  }

  // 3. Volumes
  if (checkSection('volumes')) {
    const prevMap = new Map(from.data.volumes.map((v) => [v.letter.toUpperCase(), v]));
    const currMap = new Map(to.data.volumes.map((v) => [v.letter.toUpperCase(), v]));

    for (const [letter, curr] of currMap) {
      const prev = prevMap.get(letter);
      if (!prev) {
        changes.push({
          id: `volumes:add:${letter}`,
          section: 'volumes',
          sectionLabel: SECTION_LABELS.volumes,
          entity: `Volume ${letter}`,
          field: 'Unidade',
          kind: 'added',
          previousValue: null,
          currentValue: formatVolumeSummary(curr),
          source: 'Win32_LogicalDisk',
          observedAt,
          attribution,
          attributionNote
        });
        continue;
      }
      if ((prev.label ?? '') !== (curr.label ?? '')) {
        changes.push({
          id: `volumes:label:${letter}`,
          section: 'volumes',
          sectionLabel: SECTION_LABELS.volumes,
          entity: `Volume ${letter}`,
          field: 'Rótulo',
          kind: 'changed',
          previousValue: prev.label ?? '(sem rótulo)',
          currentValue: curr.label ?? '(sem rótulo)',
          source: 'Win32_LogicalDisk',
          observedAt,
          attribution,
          attributionNote
        });
      }
      if ((prev.fileSystem ?? '') !== (curr.fileSystem ?? '')) {
        changes.push({
          id: `volumes:fs:${letter}`,
          section: 'volumes',
          sectionLabel: SECTION_LABELS.volumes,
          entity: `Volume ${letter}`,
          field: 'Sistema de arquivos',
          kind: 'changed',
          previousValue: prev.fileSystem ?? 'Não disponível',
          currentValue: curr.fileSystem ?? 'Não disponível',
          source: 'Win32_LogicalDisk',
          observedAt,
          attribution,
          attributionNote
        });
      }
      if (prev.sizeBytes !== curr.sizeBytes) {
        changes.push({
          id: `volumes:size:${letter}`,
          section: 'volumes',
          sectionLabel: SECTION_LABELS.volumes,
          entity: `Volume ${letter}`,
          field: 'Tamanho total',
          kind: 'changed',
          previousValue: formatBytesCompact(prev.sizeBytes),
          currentValue: formatBytesCompact(curr.sizeBytes),
          source: 'Win32_LogicalDisk',
          observedAt,
          attribution,
          attributionNote
        });
      }
    }

    for (const [letter, prev] of prevMap) {
      if (!currMap.has(letter)) {
        changes.push({
          id: `volumes:rem:${letter}`,
          section: 'volumes',
          sectionLabel: SECTION_LABELS.volumes,
          entity: `Volume ${letter}`,
          field: 'Unidade',
          kind: 'removed',
          previousValue: formatVolumeSummary(prev),
          currentValue: null,
          source: 'Win32_LogicalDisk',
          observedAt,
          attribution,
          attributionNote
        });
      }
    }
  }

  // 4. Monitores
  if (checkSection('displays')) {
    const prevMap = new Map(from.data.displays.map((d) => [displayKey(d), d]));
    const currMap = new Map(to.data.displays.map((d) => [displayKey(d), d]));

    for (const [key, curr] of currMap) {
      const prev = prevMap.get(key);
      if (!prev) {
        changes.push({
          id: `displays:add:${key}`,
          section: 'displays',
          sectionLabel: SECTION_LABELS.displays,
          entity: curr.label,
          field: 'Monitor',
          kind: 'added',
          previousValue: null,
          currentValue: formatDisplaySummary(curr),
          source: 'Electron screen API',
          observedAt,
          attribution,
          attributionNote
        });
        continue;
      }
      const prevDesc = formatDisplaySummary(prev);
      const currDesc = formatDisplaySummary(curr);
      if (prevDesc !== currDesc) {
        changes.push({
          id: `displays:chg:${key}`,
          section: 'displays',
          sectionLabel: SECTION_LABELS.displays,
          entity: curr.label,
          field: 'Configuração de vídeo',
          kind: 'changed',
          previousValue: prevDesc,
          currentValue: currDesc,
          source: 'Electron screen API',
          observedAt,
          attribution,
          attributionNote
        });
      }
    }

    for (const [key, prev] of prevMap) {
      if (!currMap.has(key)) {
        changes.push({
          id: `displays:rem:${key}`,
          section: 'displays',
          sectionLabel: SECTION_LABELS.displays,
          entity: prev.label,
          field: 'Monitor',
          kind: 'removed',
          previousValue: formatDisplaySummary(prev),
          currentValue: null,
          source: 'Electron screen API',
          observedAt,
          attribution,
          attributionNote
        });
      }
    }
  }

  // 5. GPUs e versões de drivers
  if (checkSection('gpus')) {
    const prevMap = new Map(from.data.gpus.map((g) => [gpuKey(g), g]));
    const currMap = new Map(to.data.gpus.map((g) => [gpuKey(g), g]));

    for (const [key, curr] of currMap) {
      const prev = prevMap.get(key);
      if (!prev) {
        changes.push({
          id: `gpus:add:${key}`,
          section: 'gpus',
          sectionLabel: SECTION_LABELS.gpus,
          entity: curr.name,
          field: 'Adaptador gráfico',
          kind: 'added',
          previousValue: null,
          currentValue: `${curr.vendor} • Driver ${curr.driverVersion ?? 'Não disponível'}`,
          source: 'Win32_VideoController',
          observedAt,
          attribution,
          attributionNote
        });
        continue;
      }
      if ((prev.driverVersion ?? '') !== (curr.driverVersion ?? '')) {
        changes.push({
          id: `gpus:drv:${key}`,
          section: 'gpus',
          sectionLabel: SECTION_LABELS.gpus,
          entity: curr.name,
          field: 'Versão do driver',
          kind: 'changed',
          previousValue: prev.driverVersion ?? 'Não disponível',
          currentValue: curr.driverVersion ?? 'Não disponível',
          source: 'Win32_VideoController',
          observedAt,
          attribution,
          attributionNote
        });
      }
      if ((prev.status ?? '') !== (curr.status ?? '')) {
        changes.push({
          id: `gpus:status:${key}`,
          section: 'gpus',
          sectionLabel: SECTION_LABELS.gpus,
          entity: curr.name,
          field: 'Estado do dispositivo',
          kind: 'changed',
          previousValue: prev.status ?? 'Não disponível',
          currentValue: curr.status ?? 'Não disponível',
          source: 'Win32_VideoController',
          observedAt,
          attribution,
          attributionNote
        });
      }
    }

    for (const [key, prev] of prevMap) {
      if (!currMap.has(key)) {
        changes.push({
          id: `gpus:rem:${key}`,
          section: 'gpus',
          sectionLabel: SECTION_LABELS.gpus,
          entity: prev.name,
          field: 'Adaptador gráfico',
          kind: 'removed',
          previousValue: `${prev.vendor} • Driver ${prev.driverVersion ?? 'Não disponível'}`,
          currentValue: null,
          source: 'Win32_VideoController',
          observedAt,
          attribution,
          attributionNote
        });
      }
    }
  }

  // 6. Discos físicos
  if (checkSection('disks')) {
    const prevMap = new Map(from.data.disks.map((d) => [diskKey(d), d]));
    const currMap = new Map(to.data.disks.map((d) => [diskKey(d), d]));

    for (const [key, curr] of currMap) {
      const prev = prevMap.get(key);
      if (!prev) {
        changes.push({
          id: `disks:add:${key}`,
          section: 'disks',
          sectionLabel: SECTION_LABELS.disks,
          entity: curr.model ?? `Disco ${curr.id}`,
          field: 'Unidade física',
          kind: 'added',
          previousValue: null,
          currentValue: `${curr.mediaType}${curr.busType ? ` (${curr.busType})` : ''} • ${formatBytesCompact(curr.sizeBytes)}`,
          source: 'MSFT_PhysicalDisk',
          observedAt,
          attribution,
          attributionNote
        });
        continue;
      }
      if ((prev.healthStatus ?? '') !== (curr.healthStatus ?? '')) {
        changes.push({
          id: `disks:health:${key}`,
          section: 'disks',
          sectionLabel: SECTION_LABELS.disks,
          entity: curr.model ?? `Disco ${curr.id}`,
          field: 'Saúde reportada',
          kind: 'changed',
          previousValue: prev.healthStatus ?? 'Não disponível',
          currentValue: curr.healthStatus ?? 'Não disponível',
          source: 'MSFT_PhysicalDisk',
          observedAt,
          attribution,
          attributionNote
        });
      }
    }

    for (const [key, prev] of prevMap) {
      if (!currMap.has(key)) {
        changes.push({
          id: `disks:rem:${key}`,
          section: 'disks',
          sectionLabel: SECTION_LABELS.disks,
          entity: prev.model ?? `Disco ${prev.id}`,
          field: 'Unidade física',
          kind: 'removed',
          previousValue: `${prev.mediaType}${prev.busType ? ` (${prev.busType})` : ''} • ${formatBytesCompact(prev.sizeBytes)}`,
          currentValue: null,
          source: 'MSFT_PhysicalDisk',
          observedAt,
          attribution,
          attributionNote
        });
      }
    }
  }

  const counts = {
    changed: changes.filter((c) => c.kind === 'changed').length,
    added: changes.filter((c) => c.kind === 'added').length,
    removed: changes.filter((c) => c.kind === 'removed').length,
    unverified: changes.filter((c) => c.kind === 'unverified').length
  };

  const { data: _fd, sha256: _fs, ...fromSummary } = from;
  const { data: _td, sha256: _ts, ...toSummary } = to;

  return {
    fromCapture: fromSummary,
    toCapture: toSummary,
    intervalMs: Math.abs(to.capturedAt - from.capturedAt),
    unverifiedSections,
    changes,
    counts
  };
}

function formatPowerPlan(p: InventorySnapshotData['powerPlan']): string {
  if (!p.name && !p.guid) return 'Não disponível';
  if (p.name && p.guid) return `${p.name} (${p.guid})`;
  return p.name ?? p.guid ?? 'Não disponível';
}

function formatVolumeSummary(v: InventorySnapshotData['volumes'][number]): string {
  return `${v.letter}${v.label ? ` (${v.label})` : ''} • ${v.fileSystem ?? '—'} • ${formatBytesCompact(v.sizeBytes)}`;
}

function formatDisplaySummary(d: InventorySnapshotData['displays'][number]): string {
  return `${d.widthPx}×${d.heightPx} • ${d.refreshHz ? `${d.refreshHz} Hz` : 'Hz indisponível'} • ${Math.round(d.scaleFactor * 100)}%${d.primary ? ' (Principal)' : ''}`;
}

function displayKey(d: InventorySnapshotData['displays'][number]): string {
  return String(d.id);
}

function gpuKey(g: InventorySnapshotData['gpus'][number]): string {
  return (g.pnpDeviceId || g.name).toLowerCase();
}

function diskKey(d: InventorySnapshotData['disks'][number]): string {
  return `${d.id}:${(d.model ?? '').toLowerCase()}`;
}

function formatBytesCompact(bytes: number | null | undefined): string {
  if (bytes === null || bytes === undefined || !Number.isFinite(bytes)) return 'Não disponível';
  if (bytes >= 1024 ** 4) return `${(bytes / 1024 ** 4).toFixed(2)} TB`;
  if (bytes >= 1024 ** 3) return `${(bytes / 1024 ** 3).toFixed(1)} GB`;
  if (bytes >= 1024 ** 2) return `${(bytes / 1024 ** 2).toFixed(1)} MB`;
  return `${Math.round(bytes)} B`;
}
