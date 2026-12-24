import type { LogEntry, OperationRecord } from '@shared/types/app';
import type { BackupSnapshotSummary } from '@shared/types/backup';
import type { DebloatSnapshotSummary } from '@shared/types/debloat-backup';
import type { DuplicateRemovalBatchSummary } from '@shared/types/duplicates';
import type { MaintenanceRunHistoryRecord } from '@shared/types/maintenance';

export type HistorySectionKey =
  | 'snapshots'
  | 'debloat'
  | 'duplicates'
  | 'maintenance'
  | 'logs'
  | 'operations';

export interface HistoryLoadSources {
  loadSnapshots: () => Promise<BackupSnapshotSummary[]>;
  loadDebloat: () => Promise<DebloatSnapshotSummary[]>;
  loadDuplicates: () => Promise<DuplicateRemovalBatchSummary[]>;
  loadMaintenance: () => Promise<MaintenanceRunHistoryRecord[]>;
  loadLogs: () => Promise<LogEntry[]>;
  loadOperations: () => Promise<OperationRecord[]>;
}

export interface HistoryLoadResult {
  snapshots: BackupSnapshotSummary[] | null;
  debloatSnapshots: DebloatSnapshotSummary[] | null;
  duplicateRemovals: DuplicateRemovalBatchSummary[] | null;
  maintenanceRuns: MaintenanceRunHistoryRecord[] | null;
  logs: LogEntry[] | null;
  operations: OperationRecord[] | null;
  errors: Partial<Record<HistorySectionKey, string>>;
}

/**
 * Carrega todas as 6 fontes do Histórico independentemente com `Promise.allSettled`,
 * garantindo que uma falha isolada nunca deixe o restante da página vazio.
 */
export async function loadHistorySections(sources: HistoryLoadSources): Promise<HistoryLoadResult> {
  const [snapsRes, dSnapsRes, dupRemsRes, mRunsRes, logsRes, opsRes] = await Promise.allSettled([
    sources.loadSnapshots(),
    sources.loadDebloat(),
    sources.loadDuplicates(),
    sources.loadMaintenance(),
    sources.loadLogs(),
    sources.loadOperations()
  ]);

  const errors: Partial<Record<HistorySectionKey, string>> = {};
  if (snapsRes.status === 'rejected') {
    errors.snapshots = 'Não foi possível carregar os backups de otimizações. Tente atualizar novamente.';
  }
  if (dSnapsRes.status === 'rejected') {
    errors.debloat = 'Não foi possível carregar os snapshots do Debloat. Tente atualizar novamente.';
  }
  if (dupRemsRes.status === 'rejected') {
    errors.duplicates = 'Não foi possível carregar o histórico de arquivos duplicados. Tente atualizar novamente.';
  }
  if (mRunsRes.status === 'rejected') {
    errors.maintenance = 'Não foi possível carregar o histórico da manutenção. Tente atualizar novamente.';
  }
  if (logsRes.status === 'rejected') {
    errors.logs = 'Não foi possível carregar os logs locais. Tente atualizar novamente.';
  }
  if (opsRes.status === 'rejected') {
    errors.operations = 'Não foi possível carregar as operações registradas. Tente atualizar novamente.';
  }

  return {
    snapshots: snapsRes.status === 'fulfilled' ? snapsRes.value : null,
    debloatSnapshots: dSnapsRes.status === 'fulfilled' ? dSnapsRes.value : null,
    duplicateRemovals: dupRemsRes.status === 'fulfilled' ? dupRemsRes.value : null,
    maintenanceRuns: mRunsRes.status === 'fulfilled' ? mRunsRes.value : null,
    logs: logsRes.status === 'fulfilled' ? logsRes.value : null,
    operations: opsRes.status === 'fulfilled' ? opsRes.value : null,
    errors
  };
}

/**
 * Filtra execuções de detecção (`kind === 'detection'`) por padrão para que
 * não empurrem alterações reais (`apply`/`revert`) para fora do Histórico.
 */
export function filterHistoryOperations(
  operations: readonly OperationRecord[],
  showDetections: boolean
): { visibleOperations: readonly OperationRecord[]; detectionCount: number } {
  const detectionCount = operations.filter((op) => op.kind === 'detection').length;
  const visibleOperations = showDetections ? operations : operations.filter((op) => op.kind !== 'detection');
  return { visibleOperations, detectionCount };
}
