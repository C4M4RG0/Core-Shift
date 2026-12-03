/**
 * Tipos de informações do sistema compartilhados entre main, preload e renderer.
 * Regra: qualquer valor que não possa ser obtido de forma confiável é `null`
 * e a interface exibe "Não disponível". Nunca inventar valores.
 */

export type GpuVendor = 'NVIDIA' | 'AMD' | 'Intel' | 'Microsoft' | 'Outro';
export type ChassisKind = 'desktop' | 'notebook' | 'outro' | 'desconhecido';
export type DiskMediaType = 'SSD' | 'HDD' | 'SCM' | 'Desconhecido';

export interface OsInfo {
  caption: string | null;
  editionId: string | null;
  displayVersion: string | null;
  build: number | null;
  ubr: number | null;
  architecture: string | null;
  isWindows11: boolean;
  isLtsc: boolean;
  installDate: string | null;
  lastBoot: string | null;
  computerName: string;
  userIsAdmin: boolean;
}

export interface CpuInfo {
  name: string | null;
  manufacturer: string | null;
  cores: number | null;
  threads: number | null;
  baseClockMHz: number | null;
  maxClockMHz: number | null;
  l2CacheKB: number | null;
  l3CacheKB: number | null;
  socket: string | null;
  virtualizationEnabled: boolean | null;
}

export interface GpuInfo {
  name: string;
  vendor: GpuVendor;
  driverVersion: string | null;
  driverDate: string | null;
  vramBytes: number | null;
  pnpDeviceId: string | null;
  status: string | null;
}

export interface BoardInfo {
  systemManufacturer: string | null;
  systemModel: string | null;
  boardManufacturer: string | null;
  boardProduct: string | null;
  biosVendor: string | null;
  biosVersion: string | null;
  biosDate: string | null;
  firmwareType: 'UEFI' | 'BIOS' | null;
  chassis: ChassisKind;
  hasBattery: boolean;
}

export interface MemoryModule {
  slot: string | null;
  capacityBytes: number | null;
  speedMTs: number | null;
  configuredSpeedMTs: number | null;
  manufacturer: string | null;
  partNumber: string | null;
  formFactor: string | null;
  memoryType: string | null;
}

export interface MemoryInfo {
  totalBytes: number;
  modules: MemoryModule[];
  slotsTotal: number | null;
}

export interface PhysicalDiskInfo {
  id: string;
  model: string | null;
  mediaType: DiskMediaType;
  busType: string | null;
  sizeBytes: number | null;
  healthStatus: string | null;
}

export interface VolumeInfo {
  letter: string;
  label: string | null;
  fileSystem: string | null;
  sizeBytes: number | null;
  freeBytes: number | null;
}

export interface DisplayInfo {
  id: number;
  label: string;
  widthPx: number;
  heightPx: number;
  scaleFactor: number;
  refreshHz: number | null;
  primary: boolean;
  internal: boolean;
}

export interface SystemInfo {
  os: OsInfo;
  cpu: CpuInfo;
  gpus: GpuInfo[];
  board: BoardInfo;
  memory: MemoryInfo;
  disks: PhysicalDiskInfo[];
  volumes: VolumeInfo[];
  displays: DisplayInfo[];
  collectedAt: number;
  collectionMs: number;
  warnings: string[];
}

/** Amostra de monitoramento em tempo real. `null` = indisponível. */
export interface MonitorSample {
  t: number;
  cpu: {
    usagePct: number;
    perCorePct: number[];
    freqMHz: number | null;
  };
  memory: {
    totalBytes: number;
    usedBytes: number;
    availableBytes: number;
    committedBytes: number | null;
    commitLimitBytes: number | null;
    cachedBytes: number | null;
  };
  disk: {
    readBps: number | null;
    writeBps: number | null;
    activePct: number | null;
  };
  net: {
    downBps: number | null;
    upBps: number | null;
  };
  gpu: {
    usagePct: number | null;
    dedicatedUsedBytes: number | null;
  };
  processes: number | null;
  threads: number | null;
  thermalZoneC: number | null;
  uptimeSec: number;
}

export interface ProcessMemoryEntry {
  pid: number;
  name: string;
  workingSetBytes: number;
  privateBytes: number | null;
}

export interface PageFileInfo {
  name: string;
  allocatedMB: number | null;
  currentUsageMB: number | null;
  peakUsageMB: number | null;
}

export interface MemoryDetails {
  automaticPageFile: boolean | null;
  pageFiles: PageFileInfo[];
  topProcesses: ProcessMemoryEntry[];
  collectedAt: number;
}

export interface PowerPlanInfo {
  guid: string | null;
  name: string | null;
}

export interface CpuDetails {
  powerPlan: PowerPlanInfo;
  collectedAt: number;
}
