import type { BackupSnapshotRecord, SnapshotComparisonReport } from '@shared/types/backup';
import type { OptimizationDescriptor, RestartRequirement } from '@shared/types/optimization';
import type { PendingRevertState } from './SnapshotRevertDialogBody';

/**
 * Monta o estado preparado para o ConfirmDialog de reversão (lote ou item),
 * incluindo itens ativos, já revertidos e entradas alteradas por outro programa.
 */
export function buildPreparedPendingRevert(params: {
  snapshotId: string;
  optimizationId?: string;
  record: BackupSnapshotRecord;
  comparison: SnapshotComparisonReport | null;
  optById: ReadonlyMap<string, OptimizationDescriptor>;
}): PendingRevertState {
  const { snapshotId, optimizationId, record, comparison, optById } = params;
  const relevantEntries = optimizationId
    ? record.payload.entries.filter((e) => e.optimizationId === optimizationId)
    : record.payload.entries;

  const toRevert = relevantEntries
    .filter((e) => e.revertedAt === null || Boolean(optimizationId))
    .map((e) => ({
      id: e.optimizationId,
      name: e.optimizationName,
      restart: (optById.get(e.optimizationId)?.restart ?? 'none') as RestartRequirement
    }));

  const alreadyReverted = optimizationId
    ? []
    : relevantEntries
        .filter((e) => e.revertedAt !== null)
        .map((e) => ({ id: e.optimizationId, name: e.optimizationName }));

  const targetIds = new Set(toRevert.map((i) => i.id));
  const externallyModified = (comparison?.items ?? []).filter(
    (i) => i.status === 'externally-modified' && targetIds.has(i.optimizationId)
  );

  return {
    snapshotId,
    snapshotLabel: record.label,
    optimizationId,
    mode: optimizationId ? 'item' : 'batch',
    preparing: false,
    prepareError: null,
    toRevert,
    alreadyReverted,
    externallyModified
  };
}

export function createInitialPendingRevert(
  snapshotId: string,
  snapshotLabel: string,
  optimizationId?: string
): PendingRevertState {
  return {
    snapshotId,
    snapshotLabel,
    optimizationId,
    mode: optimizationId ? 'item' : 'batch',
    preparing: true,
    prepareError: null,
    toRevert: [],
    alreadyReverted: [],
    externallyModified: []
  };
}

export async function runExplorerRestartSafe(): Promise<string> {
  try {
    const res = await window.coreshift.tools.restartExplorer();
    return res.message;
  } catch {
    return 'Não foi possível reiniciar o Windows Explorer. Reinicie manualmente pelo Gerenciador de Tarefas.';
  }
}
