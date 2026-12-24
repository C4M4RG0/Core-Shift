import { createHash, randomUUID } from 'node:crypto';
import type { CoreDatabase } from '@core/storage/database';
import type { AppLogger } from '@core/storage/logger';
import { valuesMatch, type RegistryReader } from '@core/optimization-engine/registry-reader';
import { formatRegistryKeyPath, formatRegistryValue } from '@shared/lib/registry-format';
import {
  importedBackupFileSchema,
  MAX_IMPORTED_BACKUP_BYTES,
  validateImportedEntriesAgainstCatalog
} from './imported-backup-validator';
import type {
  BackupSnapshotPayload,
  BackupSnapshotRecord,
  BackupSnapshotSummary,
  SnapshotComparisonReport,
  SnapshotDriftItem,
  SnapshotOptimizationEntry
} from '@shared/types/backup';

export function computeSnapshotHash(payload: BackupSnapshotPayload): string {
  return createHash('sha256').update(JSON.stringify(payload), 'utf8').digest('hex');
}

export class BackupService {
  constructor(
    private readonly db: CoreDatabase,
    private readonly logger?: AppLogger
  ) {}

  createSnapshot(
    label: string,
    sourceProfile: string | null,
    entries: SnapshotOptimizationEntry[]
  ): BackupSnapshotRecord {
    const id = `snap-${randomUUID()}`;
    const createdAt = Date.now();
    const payload: BackupSnapshotPayload = {
      schemaVersion: 1,
      createdAt,
      label,
      sourceProfile,
      entries
    };
    const sha256 = computeSnapshotHash(payload);
    this.db.insertSnapshot(id, createdAt, label, payload, sha256);
    this.logger?.info('backup', `Snapshot criado (${id})`, {
      label,
      optimizations: entries.length,
      sha256: sha256.slice(0, 16)
    });
    return {
      id,
      createdAt,
      label,
      sourceProfile,
      optimizationCount: entries.length,
      revertedCount: entries.filter((e) => e.revertedAt !== null).length,
      sha256,
      integrityOk: true,
      payload
    };
  }

  listSnapshots(limit = 100): BackupSnapshotSummary[] {
    const rows = this.db.listSnapshotsRaw(limit);
    const out: BackupSnapshotSummary[] = [];
    for (const row of rows) {
      try {
        const payload = JSON.parse(row.payload_json) as BackupSnapshotPayload;
        const expectedHash = computeSnapshotHash(payload);
        out.push({
          id: row.id,
          createdAt: row.created_at,
          label: row.label,
          sourceProfile: payload.sourceProfile ?? null,
          optimizationCount: payload.entries.length,
          revertedCount: payload.entries.filter((e) => e.revertedAt !== null).length,
          sha256: row.sha256,
          integrityOk: expectedHash === row.sha256
        });
      } catch {
        out.push({
          id: row.id,
          createdAt: row.created_at,
          label: row.label,
          sourceProfile: null,
          optimizationCount: 0,
          revertedCount: 0,
          sha256: row.sha256,
          integrityOk: false
        });
      }
    }
    return out;
  }

  getSnapshot(id: string): BackupSnapshotRecord | null {
    const row = this.db.getSnapshotRaw(id);
    if (!row) return null;
    try {
      const payload = JSON.parse(row.payload_json) as BackupSnapshotPayload;
      const expectedHash = computeSnapshotHash(payload);
      return {
        id: row.id,
        createdAt: row.created_at,
        label: row.label,
        sourceProfile: payload.sourceProfile ?? null,
        optimizationCount: payload.entries.length,
        revertedCount: payload.entries.filter((e) => e.revertedAt !== null).length,
        sha256: row.sha256,
        integrityOk: expectedHash === row.sha256,
        payload
      };
    } catch {
      return null;
    }
  }

  markOptimizationReverted(snapshotId: string, optimizationId: string): void {
    const snap = this.getSnapshot(snapshotId);
    if (!snap) return;
    const entry = snap.payload.entries.find((e) => e.optimizationId === optimizationId);
    if (!entry) return;
    entry.revertedAt = Date.now();
    const newHash = computeSnapshotHash(snap.payload);
    this.db.updateSnapshotPayload(snapshotId, snap.payload, newHash);
  }

  /**
   * Compara o estado salvo no snapshot com o estado real atual do Registro do Windows,
   * identificando alterações externas ocorridas após a aplicação.
   */
  async compareWithCurrent(
    snapshotId: string,
    reader: RegistryReader
  ): Promise<SnapshotComparisonReport> {
    const snap = this.getSnapshot(snapshotId);
    if (!snap) throw new Error(`Snapshot não encontrado: ${snapshotId}`);

    const items: SnapshotDriftItem[] = [];
    for (const entry of snap.payload.entries) {
      const isReverted = entry.revertedAt !== null;
      for (const ch of entry.changes) {
        const current = await reader.read(ch.change.hive, ch.change.key, ch.change.name);
        const keyPath = formatRegistryKeyPath(ch.change.hive, ch.change.key, ch.change.name);
        const beforeStr = formatRegistryValue(
          ch.before.exists,
          ch.before.value,
          ch.before.type ?? ch.change.valueType
        );
        const appliedStr = formatRegistryValue(true, ch.afterExpected, ch.change.valueType);
        const currentStr = current.error
          ? 'Não foi possível ler'
          : formatRegistryValue(current.exists, current.value, current.type ?? ch.change.valueType);

        const matchesOriginal =
          (!ch.before.exists && !current.exists) ||
          (ch.before.exists && ch.before.value !== null && valuesMatch(current, ch.before.value));
        const matchesApplied = valuesMatch(current, ch.afterExpected);

        let status: SnapshotDriftItem['status'];
        if (current.error) {
          status = 'read-error';
        } else if (isReverted) {
          if (matchesOriginal) {
            status = 'reverted-matches-original';
          } else if (matchesApplied) {
            status = 'reverted-reapplied';
          } else {
            status = 'externally-modified';
          }
        } else if (matchesApplied) {
          status = 'matches-applied';
        } else if (matchesOriginal) {
          status = 'matches-original';
        } else {
          status = 'externally-modified';
        }

        items.push({
          optimizationId: entry.optimizationId,
          optimizationName: entry.optimizationName,
          keyPath,
          beforeValue: beforeStr,
          appliedValue: appliedStr,
          currentValue: currentStr,
          status,
          revertedAt: entry.revertedAt,
          readErrorDetail: current.error
        });
      }
    }

    return {
      snapshotId,
      checkedAt: Date.now(),
      items,
      counts: {
        matchesApplied: items.filter((i) => i.status === 'matches-applied').length,
        matchesOriginal: items.filter((i) => i.status === 'matches-original').length,
        revertedMatchesOriginal: items.filter((i) => i.status === 'reverted-matches-original').length,
        revertedReapplied: items.filter((i) => i.status === 'reverted-reapplied').length,
        externallyModified: items.filter((i) => i.status === 'externally-modified').length,
        readError: items.filter((i) => i.status === 'read-error').length
      }
    };
  }

  exportSnapshotJson(snapshotId: string): string {
    const snap = this.getSnapshot(snapshotId);
    if (!snap) throw new Error(`Snapshot não encontrado: ${snapshotId}`);
    if (!snap.integrityOk) {
      throw new Error('Integridade SHA-256 do snapshot falhou; exportação abortada.');
    }
    return JSON.stringify(
      {
        format: 'coreshift-backup-v1',
        exportedAt: new Date().toISOString(),
        id: snap.id,
        sha256: snap.sha256,
        payload: snap.payload
      },
      null,
      2
    );
  }

  /**
   * Importa um backup JSON validando limites de tamanho, esquema Zod completo,
   * checksum SHA-256 (contra corrupção — não comprova origem) e correspondência
   * estrita com o catálogo oficial do CoreShift.
   * Nunca aplica alterações automaticamente ao importar.
   */
  importSnapshotJson(rawJson: string): BackupSnapshotSummary {
    if (typeof rawJson !== 'string' || Buffer.byteLength(rawJson, 'utf8') > MAX_IMPORTED_BACKUP_BYTES) {
      throw new Error('Arquivo de backup excede o tamanho máximo permitido (2 MiB).');
    }

    let parsed: unknown;
    try {
      parsed = JSON.parse(rawJson);
    } catch {
      throw new Error('Arquivo de backup não contém JSON válido.');
    }

    const validated = importedBackupFileSchema.safeParse(parsed);
    if (!validated.success) {
      const detail = validated.error.issues[0]?.message ?? 'Estrutura inválida';
      throw new Error(`Backup inválido ou malformado: ${detail}.`);
    }

    const { sha256, payload } = validated.data;
    // Calcula o SHA-256 sobre o payload original (preservando a ordem exata das chaves do JSON exportado)
    const rawPayload = (parsed as { payload: BackupSnapshotPayload }).payload;
    const computedHash = computeSnapshotHash(rawPayload);
    if (computedHash !== sha256.toLowerCase()) {
      throw new Error('Falha no checksum SHA-256: o arquivo de backup está corrompido ou alterado.');
    }

    const { rejectedItems } = validateImportedEntriesAgainstCatalog(payload.entries);
    if (rejectedItems.length > 0) {
      const details = rejectedItems.map((r) => `${r.optimizationId}: ${r.reason}`).join(' | ');
      throw new Error(
        `BACKUP_CATALOG_REJECTED: Backup importado recusado por conter itens fora do catálogo oficial (${details}).`
      );
    }

    const newId = `snap-imp-${randomUUID()}`;
    const label = payload.label.endsWith('(Importado)') ? payload.label : `${payload.label} (Importado)`;
    const importedPayload: BackupSnapshotPayload = { ...payload, label, imported: true };
    const importedHash = computeSnapshotHash(importedPayload);

    this.db.insertSnapshot(newId, payload.createdAt || Date.now(), label, importedPayload, importedHash);
    this.logger?.info(
      'backup',
      `Backup importado sem corrupção detectada no checksum SHA-256 (origem externa não verificada): ${newId}`
    );

    return {
      id: newId,
      createdAt: payload.createdAt || Date.now(),
      label,
      sourceProfile: payload.sourceProfile ?? null,
      optimizationCount: importedPayload.entries.length,
      revertedCount: importedPayload.entries.filter((e) => e.revertedAt !== null).length,
      sha256: importedHash,
      integrityOk: true
    };
  }
}
