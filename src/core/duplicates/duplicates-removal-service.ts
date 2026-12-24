import { createHash, randomUUID } from 'node:crypto';
import { lstat } from 'node:fs/promises';
import { resolve } from 'node:path';
import type { QuarantineManager } from '@core/deep-clean/quarantine-manager';
import type { CoreDatabase } from '@core/storage/database';
import type { AppLogger } from '@core/storage/logger';
import { enforceKeepOnePerGroup } from '@shared/lib/duplicate-selection';
import { pluralPt } from '@shared/lib/plural-pt';
import type {
  DuplicateFileEntry,
  DuplicateGroup,
  DuplicateRemovalBatchPayload,
  DuplicateRemovalBatchRecord,
  DuplicateRemovalBatchSummary,
  DuplicateRemovalExecutionResult,
  DuplicateRemovalItemRecord,
  DuplicateRemovalMode,
  DuplicateRemovalPreview,
  DuplicateRemovalPreviewGroup,
  DuplicateRemovalUnmatchedFile,
  DuplicateRestoreItemResult
} from '@shared/types/duplicates';
import { computeFullHash } from './content-hasher';
import type { DuplicatesService } from './duplicates-service';

export type TrashFileFn = (filePath: string) => Promise<void>;

export function computeDuplicateRemovalHash(payload: DuplicateRemovalBatchPayload): string {
  return createHash('sha256').update(JSON.stringify(payload), 'utf8').digest('hex');
}

/**
 * Regra compartilhada entre a prévia e a execução: verifica se existe cópia idêntica
 * (mesmo SHA-256) **entre os arquivos que ficam** (não selecionados para remoção).
 */
export function hasIdenticalKeptCopy(
  fileToMove: DuplicateFileEntry,
  keptFiles: readonly DuplicateFileEntry[]
): boolean {
  if (!fileToMove.sha256) return false;
  return keptFiles.some((kept) => kept.sha256 === fileToMove.sha256);
}

export class DuplicatesRemovalService {
  private running = false;

  constructor(
    private readonly db: CoreDatabase,
    private readonly duplicates: DuplicatesService,
    private readonly quarantine: QuarantineManager,
    private readonly trashFile: TrashFileFn,
    private readonly logger?: AppLogger
  ) {}

  isRunning(): boolean {
    return this.running;
  }

  /**
   * Calcula no processo principal o resumo completo de TODOS os arquivos selecionados
   * (independente de paginação ou filtros na interface), incluindo grupos parcialmente
   * idênticos e arquivos selecionados sem cópia idêntica entre os arquivos que ficam.
   */
  previewRemoval(sessionId: string, fileIds: readonly string[]): DuplicateRemovalPreview {
    const groups = this.duplicates.getSessionGroups(sessionId);
    if (!groups) {
      throw new Error('Sessão de busca de duplicados não encontrada.');
    }

    const requestedSet = new Set(fileIds);
    const { safeSelectedIds } = enforceKeepOnePerGroup(groups, requestedSet);
    const skippedGuardCount = requestedSet.size - safeSelectedIds.size;

    const affectedGroups: DuplicateRemovalPreviewGroup[] = [];
    const filesWithoutIdenticalKeptCopy: DuplicateRemovalUnmatchedFile[] = [];
    let totalSelectedFiles = 0;
    let totalBytes = 0;

    for (const g of groups) {
      const selectedInGroup = g.files.filter((f) => safeSelectedIds.has(f.id));
      if (selectedInGroup.length === 0) continue;

      const keptInGroup = g.files.filter((f) => !safeSelectedIds.has(f.id));

      affectedGroups.push({
        id: g.id,
        primaryName: g.primaryName,
        contentMatch: g.contentMatch,
        removingCount: selectedInGroup.length,
        remainingCount: keptInGroup.length,
        totalCount: g.files.length
      });

      for (const f of selectedInGroup) {
        totalSelectedFiles += 1;
        totalBytes += f.sizeBytes;
        if (!hasIdenticalKeptCopy(f, keptInGroup)) {
          filesWithoutIdenticalKeptCopy.push({
            id: f.id,
            name: f.name,
            path: f.path,
            groupId: g.id,
            groupPrimaryName: g.primaryName,
            contentMatch: g.contentMatch
          });
        }
      }
    }

    return {
      totalSelectedFiles,
      totalGroups: affectedGroups.length,
      totalBytes,
      skippedGuardCount,
      affectedGroups,
      filesWithoutIdenticalKeptCopy,
      requiresContentConfirmation: filesWithoutIdenticalKeptCopy.length > 0
    };
  }

  private async verifyAtLeastOneKeptCopy(
    group: DuplicateGroup,
    fileToMove: DuplicateFileEntry,
    safeSelectedIds: ReadonlySet<string>,
    keptHashCache: Map<string, { sizeBytes: number; mtimeMs: number; sha256: string }>
  ): Promise<{ ok: true } | { ok: false; reason: string }> {
    const keptCandidates = group.files.filter((f) => !safeSelectedIds.has(f.id));
    const requiresSameHash = hasIdenticalKeptCopy(fileToMove, keptCandidates);
    const missingReason = requiresSameHash
      ? 'A cópia que seria mantida não existe mais ou foi alterada (cópia idêntica mantida sumiu ou mudou).'
      : 'Nenhum arquivo mantido do grupo está íntegro (apagado, alterado ou não é arquivo comum).';

    if (keptCandidates.length === 0) {
      return { ok: false, reason: missingReason };
    }

    const targetPathKey = resolve(fileToMove.path).toLowerCase();
    let targetSt: Awaited<ReturnType<typeof lstat>> | null = null;
    try {
      targetSt = await lstat(fileToMove.path, { bigint: true });
    } catch {
      targetSt = null;
    }

    for (const kept of keptCandidates) {
      if (requiresSameHash && kept.sha256 !== fileToMove.sha256) continue;
      // Recusa considerar como "cópia mantida" o próprio arquivo a ser movido
      if (resolve(kept.path).toLowerCase() === targetPathKey) continue;

      let st;
      try {
        st = await lstat(kept.path, { bigint: true });
      } catch {
        continue;
      }
      if (!st.isFile() || st.isSymbolicLink()) continue;
      if (targetSt && st.ino !== 0n && st.dev === targetSt.dev && st.ino === targetSt.ino) continue;
      if (Number(st.size) !== kept.sizeBytes || Math.abs(Number(st.mtimeMs) - kept.mtimeMs) >= 1000) continue;

      const expectedHash = requiresSameHash ? fileToMove.sha256 : kept.sha256;
      if (expectedHash) {
        const cached = keptHashCache.get(kept.id);
        let currentHash: string;
        if (cached && cached.sizeBytes === Number(st.size) && Math.abs(cached.mtimeMs - Number(st.mtimeMs)) < 1) {
          currentHash = cached.sha256;
        } else {
          try {
            currentHash = await computeFullHash(kept.path);
            keptHashCache.set(kept.id, { sizeBytes: Number(st.size), mtimeMs: Number(st.mtimeMs), sha256: currentHash });
          } catch {
            continue;
          }
        }
        if (currentHash !== expectedHash) continue;
      }

      return { ok: true };
    }

    return { ok: false, reason: missingReason };
  }

  /**
   * Move os duplicados selecionados para a quarentena do CoreShift (padrão) ou para a Lixeira.
   * Nunca realiza exclusão definitiva.
   * Revalida o arquivo a mover e pelo menos uma cópia mantida do grupo antes de cada movimento,
   * exige confirmação específica para arquivos sem cópia idêntica mantida e grava o lote
   * incrementalmente no SQLite a cada arquivo movido.
   */
  async removeSelected(params: {
    sessionId: string;
    fileIds: readonly string[];
    mode: DuplicateRemovalMode;
    confirmed: true;
    confirmDifferentContent?: boolean;
  }): Promise<DuplicateRemovalExecutionResult> {
    this.running = true;
    try {
      return await this.removeSelectedInner(params);
    } finally {
      this.running = false;
    }
  }

  private async removeSelectedInner(params: {
    sessionId: string;
    fileIds: readonly string[];
    mode: DuplicateRemovalMode;
    confirmed: true;
    confirmDifferentContent?: boolean;
  }): Promise<DuplicateRemovalExecutionResult> {
    const groups = this.duplicates.getSessionGroups(params.sessionId);
    if (!groups) {
      throw new Error('Sessão de busca de duplicados não encontrada.');
    }

    const preview = this.previewRemoval(params.sessionId, params.fileIds);
    if (preview.requiresContentConfirmation && params.confirmDifferentContent !== true) {
      throw new Error(
        'DIFFERENT_CONTENT_CONFIRMATION_REQUIRED: Confirmação específica obrigatória para mover arquivos sem cópia idêntica mantida no grupo.'
      );
    }

    const requestedSet = new Set(params.fileIds);
    const { safeSelectedIds, adjustedGroupIds } = enforceKeepOnePerGroup(groups, requestedSet);
    const skippedGuardCount = requestedSet.size - safeSelectedIds.size;

    const fileMap = new Map<string, { group: DuplicateGroup; file: DuplicateFileEntry }>();
    for (const g of groups) {
      for (const f of g.files) {
        if (safeSelectedIds.has(f.id)) {
          fileMap.set(f.id, { group: g, file: f });
        }
      }
    }

    const batchId = `dup-rem-${randomUUID()}`;
    const createdAt = Date.now();
    const modeLabel = params.mode === 'quarantine' ? 'Quarentena' : 'Lixeira';
    const movedItems: DuplicateRemovalItemRecord[] = [];
    const movedFileIds = new Set<string>();
    const skippedChanged: Array<{ path: string; reason: string }> = [];
    const errors: Array<{ path: string; error: string }> = [];
    const keptHashCache = new Map<string, { sizeBytes: number; mtimeMs: number; sha256: string }>();
    let freedBytes = 0;

    // Grava o lote ANTES do primeiro movimento para sobreviver a encerramento no meio da remoção
    const buildPayload = (): DuplicateRemovalBatchPayload => ({
      schemaVersion: 1,
      createdAt,
      label: `Duplicados (${modeLabel} · ${pluralPt(movedItems.length, 'arquivo', 'arquivos')})`,
      mode: params.mode,
      freedBytes,
      items: [...movedItems]
    });

    let batchInserted = false;
    if (fileMap.size > 0) {
      const initialPayload = buildPayload();
      const initialSha = computeDuplicateRemovalHash(initialPayload);
      this.db.insertDuplicateRemovalBatch(
        batchId,
        createdAt,
        initialPayload.label,
        params.mode,
        0,
        initialPayload,
        initialSha
      );
      batchInserted = true;
    }

    for (const { group, file } of fileMap.values()) {
      // 1. Confere que pelo menos uma cópia mantida do grupo existe, é arquivo comum e está íntegra
      const keptCheck = await this.verifyAtLeastOneKeptCopy(group, file, safeSelectedIds, keptHashCache);
      if (!keptCheck.ok) {
        skippedChanged.push({
          path: file.path,
          reason: keptCheck.reason
        });
        continue;
      }

      // 2. Revalidação anti-TOCTOU do arquivo a mover
      let st;
      try {
        st = await lstat(file.path);
      } catch {
        skippedChanged.push({ path: file.path, reason: 'Arquivo não encontrado no disco (removido ou movido).' });
        continue;
      }

      if (!st.isFile() || st.isSymbolicLink()) {
        skippedChanged.push({ path: file.path, reason: 'O caminho não é mais um arquivo comum.' });
        continue;
      }

      if (st.size !== file.sizeBytes || Math.abs(st.mtimeMs - file.mtimeMs) >= 1000) {
        skippedChanged.push({
          path: file.path,
          reason: 'Arquivo alterado após a varredura (tamanho ou data de modificação divergente).'
        });
        continue;
      }

      if (file.sha256) {
        try {
          const currentHash = await computeFullHash(file.path);
          if (currentHash !== file.sha256) {
            skippedChanged.push({
              path: file.path,
              reason: 'Conteúdo do arquivo (SHA-256) mudou após a varredura.'
            });
            continue;
          }
        } catch {
          skippedChanged.push({
            path: file.path,
            reason: 'Não foi possível revalidar o hash SHA-256 antes de mover.'
          });
          continue;
        }
      }

      try {
        let quarantineId: string | null = null;
        if (params.mode === 'quarantine') {
          const qItem = await this.quarantine.quarantineFile({
            planId: batchId,
            ruleId: 'duplicates-module',
            originalPath: file.path,
            fileName: file.name,
            sizeBytes: file.sizeBytes
          });
          quarantineId = qItem.id;
        } else {
          await this.trashFile(file.path);
        }

        movedItems.push({
          id: `dup-item-${movedItems.length + 1}`,
          groupId: group.id,
          originalPath: file.path,
          fileName: file.name,
          sizeBytes: file.sizeBytes,
          sha256: file.sha256,
          mode: params.mode,
          quarantineId,
          restoredAt: null
        });
        movedFileIds.add(file.id);
        freedBytes += file.sizeBytes;

        // Atualiza o lote imediatamente após cada arquivo movido mantendo SHA-256 íntegro
        if (batchInserted) {
          const updatedPayload = buildPayload();
          const updatedSha = computeDuplicateRemovalHash(updatedPayload);
          this.db.updateDuplicateRemovalBatchPayload(batchId, updatedPayload, updatedSha);
        }
      } catch (err) {
        errors.push({
          path: file.path,
          error: err instanceof Error ? err.message : String(err)
        });
      }
    }

    let persistedBatchId: string | null = null;
    if (movedItems.length > 0) {
      persistedBatchId = batchId;
      this.db.recordOperation({
        id: batchId,
        ts: createdAt,
        kind: 'apply',
        optimizationIds: movedItems.map((i) => `duplicates:${i.fileName}`),
        summary: `Arquivos duplicados (${modeLabel}): ${pluralPt(movedItems.length, 'arquivo movido', 'arquivos movidos')}.`
      });

      this.duplicates.pruneRemovedFilesFromSession(params.sessionId, movedFileIds);
      this.logger?.info('duplicates', `Remoção reversível concluída (${batchId})`, {
        mode: params.mode,
        movedCount: movedItems.length,
        freedBytes,
        skippedChanged: skippedChanged.length,
        adjustedGroups: adjustedGroupIds.length
      });
    } else if (batchInserted) {
      this.db.deleteDuplicateRemovalBatch(batchId);
    }

    return {
      batchId: persistedBatchId,
      mode: params.mode,
      movedCount: movedItems.length,
      freedBytes,
      skippedChanged,
      skippedGuardCount,
      errors
    };
  }

  /**
   * Reconcilia o estado de cada item com o registro oficial da Quarentena (fonte única da verdade),
   * para que itens restaurados ou expurgados pela tela do Deep Clean não fiquem pendentes em Duplicados.
   */
  private reconcileItemsWithQuarantine(items: readonly DuplicateRemovalItemRecord[]): DuplicateRemovalItemRecord[] {
    return items.map((item) => {
      if (item.mode !== 'quarantine' || !item.quarantineId) {
        return item;
      }
      const qRow = this.db.getQuarantineItem(item.quarantineId);
      if (!qRow) {
        return {
          ...item,
          quarantineStatus: item.restoredAt !== null ? 'restored' : 'purged'
        };
      }
      if (qRow.restoredAt !== null) {
        return {
          ...item,
          restoredAt: item.restoredAt ?? qRow.restoredAt,
          quarantineStatus: 'restored'
        };
      }
      if (qRow.purgedAt !== null) {
        return {
          ...item,
          quarantineStatus: 'purged'
        };
      }
      return {
        ...item,
        quarantineStatus: 'quarantined'
      };
    });
  }

  listBatches(limit = 100): DuplicateRemovalBatchSummary[] {
    const rows = this.db.listDuplicateRemovalBatchesRaw(limit);
    const out: DuplicateRemovalBatchSummary[] = [];
    for (const row of rows) {
      try {
        const payload = JSON.parse(row.payload_json) as DuplicateRemovalBatchPayload;
        const expected = computeDuplicateRemovalHash(payload);
        const reconciled = this.reconcileItemsWithQuarantine(payload.items);
        out.push({
          id: row.id,
          createdAt: row.created_at,
          label: row.label,
          mode: row.mode,
          itemCount: reconciled.length,
          restoredCount: reconciled.filter((i) => i.restoredAt !== null || i.quarantineStatus === 'restored').length,
          freedBytes: row.freed_bytes,
          sha256: row.sha256,
          integrityOk: expected === row.sha256
        });
      } catch {
        out.push({
          id: row.id,
          createdAt: row.created_at,
          label: row.label,
          mode: row.mode,
          itemCount: 0,
          restoredCount: 0,
          freedBytes: row.freed_bytes,
          sha256: row.sha256,
          integrityOk: false
        });
      }
    }
    return out;
  }

  getBatch(id: string): DuplicateRemovalBatchRecord | null {
    const row = this.db.getDuplicateRemovalBatchRaw(id);
    if (!row) return null;
    try {
      const payload = JSON.parse(row.payload_json) as DuplicateRemovalBatchPayload;
      const expected = computeDuplicateRemovalHash(payload);
      const reconciledItems = this.reconcileItemsWithQuarantine(payload.items);
      return {
        id: row.id,
        createdAt: row.created_at,
        label: row.label,
        mode: row.mode,
        itemCount: reconciledItems.length,
        restoredCount: reconciledItems.filter((i) => i.restoredAt !== null || i.quarantineStatus === 'restored').length,
        freedBytes: row.freed_bytes,
        sha256: row.sha256,
        integrityOk: expected === row.sha256,
        payload: {
          ...payload,
          items: reconciledItems
        }
      };
    } catch {
      return null;
    }
  }

  async restoreItem(batchId: string, itemId: string, overwrite = false): Promise<DuplicateRestoreItemResult> {
    const batch = this.getBatch(batchId);
    if (!batch) {
      return { restored: false, conflict: false, message: 'Registro de remoção não encontrado.', restoredPath: null };
    }
    if (!batch.integrityOk) {
      return {
        restored: false,
        conflict: false,
        message: 'Integridade SHA-256 inválida: restauração bloqueada.',
        restoredPath: null
      };
    }

    const item = batch.payload.items.find((i) => i.id === itemId);
    if (!item) {
      return { restored: false, conflict: false, message: 'Item não encontrado neste registro.', restoredPath: null };
    }
    if (item.restoredAt !== null) {
      return { restored: false, conflict: false, message: 'Este arquivo já foi restaurado.', restoredPath: item.originalPath };
    }
    if (item.mode === 'trash' || !item.quarantineId) {
      return {
        restored: false,
        conflict: false,
        message: `Restaurar pela Lixeira do Windows para o caminho original: ${item.originalPath}`,
        restoredPath: null
      };
    }

    const qRes = await this.quarantine.restoreItem(item.quarantineId, overwrite);
    if (qRes.conflict) {
      return {
        restored: false,
        conflict: true,
        message: qRes.message ?? 'Já existe um arquivo no caminho original. Confirme se deseja sobrescrever.',
        restoredPath: null
      };
    }
    if (!qRes.restored) {
      return {
        restored: false,
        conflict: false,
        message: qRes.message ?? 'Não foi possível restaurar o arquivo da quarentena.',
        restoredPath: null
      };
    }

    const updatedItems = batch.payload.items.map((i) =>
      i.id === itemId ? { ...i, restoredAt: Date.now() } : i
    );
    const updatedPayload: DuplicateRemovalBatchPayload = {
      ...batch.payload,
      items: updatedItems
    };
    const nextSha = computeDuplicateRemovalHash(updatedPayload);
    this.db.updateDuplicateRemovalBatchPayload(batchId, updatedPayload, nextSha);

    this.db.recordOperation({
      id: `dup-rest-${Date.now()}`,
      ts: Date.now(),
      kind: 'revert',
      optimizationIds: [`duplicates:${item.fileName}`],
      summary: `Arquivo duplicado restaurado da quarentena: ${item.fileName}.`
    });

    return {
      restored: true,
      conflict: false,
      message: 'Arquivo restaurado para o caminho original com integridade verificada.',
      restoredPath: item.originalPath
    };
  }
}
