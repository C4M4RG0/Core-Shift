/**
 * Tipos da guia Atualizar aplicativos (WinGet upgrade seletivo).
 */

export type AppUpgradeScanStatus = 'ok' | 'none' | 'winget-unavailable' | 'inconclusive';

export interface AppUpgradeCandidate {
  /** Token interno gerado pelo backend para referenciar a oferta sem confiar em dados crus do renderer. */
  offerToken: string;
  name: string;
  wingetId: string;
  source: string | null;
  installedVersion: string;
  availableVersion: string;
  /** True quando o ID apareceu truncado (ex.: com "…") e não pôde ser resolvido sem ambiguidade. */
  idTruncated: boolean;
  /** True quando o pacote está fixado (pinned) ou inelegível para atualização automática. */
  pinned: boolean;
  eligible: boolean;
  ineligibleReason: string | null;
}

export interface AppUpgradesScanReport {
  scannedAt: number;
  status: AppUpgradeScanStatus;
  wingetVersion: string | null;
  wingetInstallUrl: string;
  message: string | null;
  items: AppUpgradeCandidate[];
}

export type AppUpgradeQueueItemStatus =
  | 'queued'
  | 'updating'
  | 'updated'
  | 'already-up-to-date'
  | 'failed'
  | 'inconclusive'
  | 'reboot-required'
  | 'needs-review'
  | 'not-started';

export interface AppUpgradeQueueItemState {
  offerToken: string;
  name: string;
  wingetId: string;
  source: string | null;
  previousVersion: string;
  targetVersion: string;
  actualVersionAfter: string | null;
  status: AppUpgradeQueueItemStatus;
  progressPct: number | null;
  message: string | null;
  exitCode: number | null;
  startedAt: number | null;
  finishedAt: number | null;
}

export interface AppUpgradeQueueState {
  runId: string | null;
  running: boolean;
  stopAfterCurrent: boolean;
  startedAt: number | null;
  finishedAt: number | null;
  items: AppUpgradeQueueItemState[];
}
