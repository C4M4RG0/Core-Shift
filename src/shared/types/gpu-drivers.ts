/**
 * Tipos da aba Drivers de Vídeo (módulo Placa de vídeo).
 */
import type { GpuVendor } from './system';

export interface PciHardwareIds {
  ven: string | null;
  dev: string | null;
  subsys: string | null;
  rev: string | null;
  raw: string | null;
}

export interface GpuSoftwarePresence {
  installed: boolean;
  name: string | null;
  version: string | null;
  executablePath: string | null;
}

export type GpuDriverBranch =
  | 'recommended'
  | 'optional'
  | 'beta'
  | 'game-ready'
  | 'studio'
  | 'professional'
  | 'legacy'
  | 'oem';

export type GpuCompatibilityDecision =
  | 'amd-adrenalin-supported'
  | 'nvidia-app-supported'
  | 'legacy-driver-only'
  | 'up-to-date'
  | 'oem-or-pro-required'
  | 'ambiguous'
  | 'unsupported-vendor';

export type GpuVersionComparison = 'outdated' | 'up-to-date' | 'inconclusive' | 'unavailable';

export type GpuOfferActionKind =
  | 'install-bundle'
  | 'install-app'
  | 'open-nvidia-app'
  | 'install-driver-only'
  | 'open-official-page';

export interface GpuDriverOffer {
  offerId: string;
  kind: GpuOfferActionKind;
  title: string;
  packageType: 'driver+software' | 'software-only' | 'driver-only' | 'manual-page';
  branch: GpuDriverBranch;
  proposedVersion: string | null;
  releaseDate: string | null;
  sourceLabel: string;
  officialPageUrl: string;
  hasDirectDownload: boolean;
  requiresElevation: boolean;
  notes: string[];
  manualOnlyReason: string | null;
}

export interface GpuAdapterDriverReport {
  gpuId: string;
  name: string;
  vendor: GpuVendor;
  pnpIds: PciHardwareIds;
  isIntegrated: boolean;
  isDiscrete: boolean;
  isProfessionalBranch: boolean;
  isOemSystem: boolean;
  oemManufacturer: string | null;
  installedDriverVersion: string | null;
  installedDriverCommercial: string | null;
  installedDriverDate: string | null;
  software: GpuSoftwarePresence;
  decision: GpuCompatibilityDecision;
  decisionHeadline: string;
  decisionDetail: string;
  versionComparison: GpuVersionComparison;
  offers: GpuDriverOffer[];
  officialSupportUrl: string | null;
}

export type GpuInstallJobStatus =
  | 'idle'
  | 'downloading'
  | 'verifying'
  | 'installer-opened'
  | 'reboot-required'
  | 'confirmed'
  | 'failed'
  | 'inconclusive';

export interface GpuInstallJobState {
  jobId: string | null;
  gpuId: string | null;
  offerId: string | null;
  gpuName: string | null;
  offerTitle: string | null;
  status: GpuInstallJobStatus;
  progressPct: number | null;
  message: string | null;
  startedAt: number | null;
  finishedAt: number | null;
  officialFallbackUrl: string | null;
  /** Hash SHA-256 calculado na verificação e revalidado imediatamente antes da execução. */
  verifiedSha256?: string | null;
}

export interface PendingGpuUpdateRecord {
  id: string;
  gpuId: string;
  gpuName: string;
  vendor: GpuVendor;
  expectedDriverVersion: string | null;
  expectedAppName: string | null;
  previousDriverVersion: string | null;
  createdAt: number;
  status: 'pending-reboot' | 'confirmed' | 'inconclusive';
  resolvedAt: number | null;
}

export interface GpuDriversStatusReport {
  checkedAt: number;
  osSummary: string;
  isHybridSystem: boolean;
  gpus: GpuAdapterDriverReport[];
  pendingUpdates: PendingGpuUpdateRecord[];
}
