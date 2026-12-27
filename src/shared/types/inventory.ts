import type { DisplayInfo, GpuInfo, OsInfo, PhysicalDiskInfo, PowerPlanInfo, VolumeInfo } from './system';
import type { DriverInventoryEntry } from './updates-drivers';

/**
 * Tipos do Inventário do PC e Detecção de Mudanças Externas.
 * Mantido separado dos snapshots de reversão do motor de otimização.
 */

export type InventorySectionKey = 'os' | 'volumes' | 'displays' | 'powerPlan' | 'gpus' | 'disks';

export interface SectionReadHealth {
  ok: boolean;
  warning: string | null;
}

export interface InventorySnapshotData {
  os: Pick<OsInfo, 'caption' | 'editionId' | 'displayVersion' | 'build' | 'ubr' | 'architecture' | 'isLtsc' | 'computerName'>;
  volumes: VolumeInfo[];
  displays: DisplayInfo[];
  powerPlan: PowerPlanInfo;
  gpus: Array<Pick<GpuInfo, 'name' | 'vendor' | 'driverVersion' | 'driverDate' | 'vramBytes' | 'pnpDeviceId' | 'status'>>;
  disks: PhysicalDiskInfo[];
  /** Lista opcional de drivers instalados (presente nas capturas a partir do incremento D). */
  drivers?: DriverInventoryEntry[];
  /** A leitura de drivers falhou nesta captura: ausência da lista não significa que não há drivers. */
  driversReadFailed?: true;
  /** Indica se cada seção foi lida com sucesso — evita confundir falha de leitura com remoção em massa. */
  sectionHealth: Record<InventorySectionKey, SectionReadHealth>;
  warnings: string[];
}

export interface InventoryCaptureSummary {
  id: string;
  capturedAt: number;
  label: string;
  trigger: 'manual';
  osLabel: string;
  volumeCount: number;
  displayCount: number;
  gpuCount: number;
  diskCount: number;
  powerPlanName: string | null;
  partialRead: boolean;
  warningCount: number;
}

export interface InventoryCaptureRecord extends InventoryCaptureSummary {
  data: InventorySnapshotData;
  sha256: string;
}

export type InventoryDiffKind = 'changed' | 'added' | 'removed' | 'unverified';
export type ChangeAttribution = 'external-or-untracked' | 'coreshift-operation';

export interface InventoryDiffItem {
  id: string;
  section: InventorySectionKey;
  sectionLabel: string;
  entity: string;
  field: string;
  kind: InventoryDiffKind;
  previousValue: string | null;
  currentValue: string | null;
  /** Origem técnica do dado (ex.: Win32_LogicalDisk, Electron screen, powercfg). */
  source: string;
  /** Horário da primeira observação do estado atual (captura `to`). */
  observedAt: number;
  attribution: ChangeAttribution;
  attributionNote: string;
}

export interface InventoryComparisonReport {
  fromCapture: InventoryCaptureSummary;
  toCapture: InventoryCaptureSummary;
  intervalMs: number;
  /** Aviso explícito quando houve leitura parcial em uma ou ambas as capturas. */
  unverifiedSections: Array<{
    section: InventorySectionKey;
    sectionLabel: string;
    reason: string;
  }>;
  changes: InventoryDiffItem[];
  counts: {
    changed: number;
    added: number;
    removed: number;
    unverified: number;
  };
}
