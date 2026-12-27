/**
 * Tipos do Histórico de Atualizações do Windows e Drivers (modo inventário / somente leitura).
 * Download, instalação e rollback de drivers ficam fora desta etapa.
 */

import type { SourceAccessStatus } from './reliability';

export type UpdateInstallResult = 'succeeded' | 'failed' | 'in-progress' | 'aborted' | 'unknown';

export interface WindowsUpdateEntry {
  uid: string;
  kb: string | null;
  title: string;
  description: string | null;
  result: UpdateInstallResult;
  installedAt: string | null;
  ts: number | null;
  source: 'Windows Update Agent' | 'Win32_QuickFixEngineering';
  /** Página oficial de suporte da Microsoft quando há KB válido ou URL oficial reportada. */
  supportUrl: string | null;
}

export interface DriverInventoryEntry {
  id: string;
  deviceName: string;
  deviceClass: string | null;
  manufacturer: string | null;
  driverProvider: string | null;
  driverVersion: string | null;
  driverDate: string | null;
  infName: string | null;
  isSigned: boolean | null;
  pnpDeviceId: string | null;
}

export interface UpdateFailureProximity {
  id: string;
  kind: 'temporal-proximity';
  updateUid: string;
  updateTitle: string;
  updateKb: string | null;
  updateTime: string;
  failureUid: string;
  failureSummary: string;
  failureTime: string;
  deltaHours: number;
  /** Sempre explicita que proximidade temporal não comprova causalidade. */
  note: string;
}

export interface UpdatesDriversSourceStatus {
  name: string;
  status: SourceAccessStatus;
  itemsRead: number;
  detail: string | null;
}

export interface UpdatesDriversReport {
  collectedAt: number;
  updates: WindowsUpdateEntry[];
  drivers: DriverInventoryEntry[];
  proximities: UpdateFailureProximity[];
  sources: UpdatesDriversSourceStatus[];
  counts: {
    updatesTotal: number;
    updatesFailed: number;
    driversTotal: number;
    proximitiesTotal: number;
  };
}

export interface DriverCaptureComparison {
  /** `gpu-only` = ao menos uma captura não tem a lista completa de drivers. */
  coverage: 'full' | 'gpu-only';
  /** O que não pôde ser comparado, em texto para a tela. */
  note: string | null;
  diffs: DriverVersionDiff[];
}

export interface DriverVersionDiff {
  id: string;
  deviceName: string;
  deviceClass: string | null;
  kind: 'changed' | 'added' | 'removed';
  previousVersion: string | null;
  currentVersion: string | null;
  previousDate: string | null;
  currentDate: string | null;
}
