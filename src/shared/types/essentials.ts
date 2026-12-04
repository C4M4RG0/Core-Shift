/**
 * Tipos do instalador de aplicativos essenciais via WinGet.
 * Catálogo estritamente fechado — apenas IDs autorizados no backend.
 */

export type EssentialAppId =
  | 'steam'
  | 'discord'
  | 'lightshot'
  | '7zip'
  | 'cpuz'
  | 'hydra'
  | 'radmin-vpn'
  | 'vscode';

export type EssentialCatalogStatus = 'installed' | 'available' | 'unavailable' | 'inconclusive';

export type EssentialQueueItemStatus =
  | 'queued'
  | 'installing'
  | 'installed'
  | 'already-installed'
  | 'failed'
  | 'inconclusive'
  | 'not-started';

export interface EssentialCatalogDefinition {
  id: EssentialAppId;
  name: string;
  category: string;
  publisher: string;
  wingetId: string;
  source: 'winget';
  description: string;
}

export interface EssentialCatalogItem extends EssentialCatalogDefinition {
  status: EssentialCatalogStatus;
  statusDetail: string | null;
  installedVersion: string | null;
  availableVersion: string | null;
}

export interface EssentialCatalogReport {
  checkedAt: number;
  wingetAvailable: boolean;
  wingetVersion: string | null;
  wingetInstallUrl: string;
  wingetError: string | null;
  items: EssentialCatalogItem[];
}

export interface EssentialQueueItemState {
  id: EssentialAppId;
  name: string;
  wingetId: string;
  source: 'winget';
  status: EssentialQueueItemStatus;
  progressPct: number | null;
  message: string | null;
  exitCode: number | null;
  startedAt: number | null;
  finishedAt: number | null;
}

export interface EssentialQueueState {
  runId: string | null;
  running: boolean;
  stopAfterCurrent: boolean;
  startedAt: number | null;
  finishedAt: number | null;
  items: EssentialQueueItemState[];
}
