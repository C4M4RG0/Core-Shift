import type { ProcessResourceUsage } from './app';

/**
 * Tipos do Perfil de Desempenho do próprio CoreShift.
 * Mede processo principal e auxiliares, duração das coletas, retenção
 * e comparação entre janela visível e oculta/minimizada.
 */

export type WindowVisibilityState = 'visible' | 'hidden';

export interface SelfProfileSample {
  ts: number;
  windowState: WindowVisibilityState;
  monitorIntervalMs: number;
  backgroundAlertsEnabled: boolean;
  visualCollectionSuspended: boolean;
  mainCpuPct: number;
  mainRamKB: number;
  helpersCpuPct: number;
  helpersRamKB: number;
  totalCpuPct: number;
  totalRamKB: number;
  processCount: number;
}

export interface CollectionTimingStat {
  collector: string;
  durationMs: number;
  configuredIntervalMs: number;
  exceeded: boolean;
  ts: number;
}

export interface WindowStateStats {
  samples: number;
  durationSec: number;
  avgCpuPct: number | null;
  avgRamMB: number | null;
  peakRamMB: number | null;
}

export interface SelfProfileReport {
  collectedAt: number;
  retentionLimits: {
    maxProfileSamples: number;
    maxTimingEntries: number;
    maxLogEntries: number;
    maxAlertEvents: number;
  };
  currentConfig: {
    monitorIntervalMs: number;
    effectiveIntervalMs: number | null;
    historyPoints: number;
    backgroundAlertsEnabled: boolean;
  };
  currentWindowState: WindowVisibilityState;
  visualCollectionSuspended: boolean;
  currentProcesses: ProcessResourceUsage[];
  history: SelfProfileSample[];
  timings: CollectionTimingStat[];
  exceededCount: number;
  comparison: {
    visible: WindowStateStats;
    hidden: WindowStateStats;
    note: string;
  };
}
