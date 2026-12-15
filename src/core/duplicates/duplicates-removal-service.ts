import { createHash, randomUUID } from 'node:crypto';
import { lstat } from 'node:fs/promises';
import type { QuarantineManager } from '@core/deep-clean/quarantine-manager';
import type { CoreDatabase } from '@core/storage/database';
import type { AppLogger } from '@core/storage/logger';
import { enforceKeepOnePerGroup } from '@shared/lib/duplicate-selection';
import { pluralPt } from '@shared/lib/plural-pt';
import type {
  DuplicateFileEntry,
  DuplicateRemovalBatchPayload,
  DuplicateRemovalBatchRecord,
  DuplicateRemovalBatchSummary,
  DuplicateRemovalExecutionResult,
  DuplicateRemovalItemRecord,
  DuplicateRemovalMode,
  DuplicateRestoreItemResult
} from '@shared/types/duplicates';
import { computeFullHash } from './content-hasher';
import type { DuplicatesService } from './duplicates-service';

export type TrashFileFn = (filePath: string) => Promise<void>;

export function computeDuplicateRemovalHash(payload: DuplicateRemovalBatchPayload): string {
  return createHash('sha256').update(JSON.stringify(payload), 'utf8').digest('hex');
}

export class DuplicatesRemovalService {
  constructor(
    private readonly db: CoreDatabase,
    private readonly duplicates: DuplicatesService,
    private readonly quarantine: QuarantineManager,
    private readonly trashFile: TrashFileFn,
    private readonly logger?: AppLogger
  ) {}

  /**
   * Move os duplicados selecionados para a quarentena do CoreShift (padrão) ou para a Lixeira.
   * Nunca realiza exclusão definitiva.
   * Revalida tamanho, data de modificação e SHA-256 (quando calculado) antes de mover,
   * e garante no processo principal que nenhum grupo fica sem arquivo.
   */
  async removeSelected(params: {
    sessionId: string;
    fileIds: readonly string[];
    mode: DuplicateRemovalMode;
    confirmed: true;
  }): Promise<DuplicateRemovalExecutionResult> {
    const groups = this.duplicates.getSessionGroups(params.sessionId);
    if (!groups) {
      throw new Error('Sessão de busca de duplicados não encontrada.');
    }

    const requestedSet = new Set(params.fileIds);
    const { safeSelectedIds, adjustedGroupIds } = enforceKeepOnePerGroup(groups, requestedSet);
    const skippedGuardCount = requestedSet.size - safeSelectedIds.size;

    const fileMap = new Map<string, { groupId: string; file: DuplicateFileEntry }>();
    for (const g of groups) {
      for (const f of g.files) {
        if (safeSelectedIds.has(f.id)) {
          fileMap.set(f.id, { groupId: g.id, file: f });
        }
      }
    }

    const batchId = `dup-rem-${randomUUID()}`;
    const movedItems: DuplicateRemovalItemRecord[] = [];
    const movedFileIds = new Set<string>();
    const skippedChanged: Array<{ path: string; reason: string }> = [];
    const errors: Array<{ path: string; error: string }> = [];
    let freedBytes = 0;

    for (const { groupId, file } of fileMap.values()) {
      // Revalidação anti-TOCTOU antes de mover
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
          groupId,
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
      } catch (err) {
        errors.push({
          path: file.path,
          error: err instanceof Error ? err.message : String(err)
        });
      }
    }

    let persistedBatchId: string | null = null;
    if (movedItems.length > 0) {
      const createdAt = Date.now();
      const modeLabel = params.mode === 'quarantine' ? 'Quarentena' : 'Lixeira';
      const label = `Duplicados (${modeLabel} · ${pluralPt(movedItems.length, 'arquivo', 'arquivos')})`;
      const payload: DuplicateRemovalBatchPayload = {
        schemaVersion: 1,
        createdAt,
        label,
        mode: params.mode,
        freedBytes,
        items: movedItems
      };
      const sha256 = computeDuplicateRemovalHash(payload);
      this.db.insertDuplicateRemovalBatch(batchId, createdAt, label, params.mode, freedBytes, payload, sha256);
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

  listBatches(limit = 100): DuplicateRemovalBatchSummary[] {
    const rows = this.db.listDuplicateRemovalBatchesRaw(limit);
    const out: DuplicateRemovalBatchSummary[] = [];
    for (const row of rows) {
      try {
        const payload = JSON.parse(row.payload_json) as DuplicateRemovalBatchPayload;
        const expected = computeDuplicateRemovalHash(payload);
        out.push({
          id: row.id,
          createdAt: row.created_at,
          label: row.label,
          mode: row.mode,
          itemCount: payload.items.length,
          restoredCount: payload.items.filter((i) => i.restoredAt !== null).length,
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
      return {
        id: row.id,
        createdAt: row.created_at,
        label: row.label,
        mode: row.mode,
        itemCount: payload.items.length,
        restoredCount: payload.items.filter((i) => i.restoredAt !== null).length,
        freedBytes: row.freed_bytes,
        sha256: row.sha256,
        integrityOk: expected === row.sha256,
        payload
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
