import { z } from 'zod';
import { OPTIMIZATION_CATALOG } from '@optimizations/catalog';
import type { BackupSnapshotPayload, SnapshotOptimizationEntry } from '@shared/types/backup';
import type { OptimizationDefinition } from '@shared/types/optimization';

export const MAX_IMPORTED_BACKUP_BYTES = 2 * 1024 * 1024; // 2 MiB

const registryHiveSchema = z.enum(['HKCU', 'HKLM']);
const registryValueTypeSchema = z.enum([
  'REG_DWORD',
  'REG_SZ',
  'REG_EXPAND_SZ',
  'REG_QWORD',
  'REG_BINARY',
  'REG_MULTI_SZ'
]);
const registryDataSchema = z.union([z.number().finite(), z.string().max(4096)]);

const registryChangeSpecSchema = z
  .object({
    kind: z.literal('registry'),
    hive: registryHiveSchema,
    key: z.string().min(1).max(512),
    name: z.string().max(260),
    valueType: z.enum(['REG_DWORD', 'REG_SZ']),
    target: registryDataSchema,
    windowsDefault: registryDataSchema.nullable().optional(),
    deleteKeyOnRevert: z.boolean().optional()
  })
  .strict();

const registryReadResultSchema = z
  .object({
    exists: z.boolean(),
    type: registryValueTypeSchema.nullable(),
    value: registryDataSchema.nullable(),
    error: z.string().max(1024).optional()
  })
  .strict();

const snapshotChangeRecordSchema = z
  .object({
    change: registryChangeSpecSchema,
    before: registryReadResultSchema,
    afterExpected: registryDataSchema,
    revertStrategy: z.enum(['restore-value', 'delete-value'])
  })
  .strict();

const snapshotEntrySchema = z
  .object({
    optimizationId: z.string().min(1).max(120),
    optimizationName: z.string().min(1).max(200),
    changes: z.array(snapshotChangeRecordSchema).min(1).max(100),
    revertedAt: z.number().int().nonnegative().nullable()
  })
  .strict();

export const importedBackupPayloadSchema = z
  .object({
    schemaVersion: z.literal(1),
    createdAt: z.number().int().nonnegative(),
    label: z.string().min(1).max(200),
    sourceProfile: z.string().max(100).nullable(),
    imported: z.boolean().optional(),
    entries: z.array(snapshotEntrySchema).min(1).max(200)
  })
  .strict();

export const importedBackupFileSchema = z
  .object({
    format: z.literal('coreshift-backup-v1'),
    exportedAt: z.string().max(80).optional(),
    id: z.string().max(160).optional(),
    sha256: z.string().regex(/^[0-9a-fA-F]{64}$/),
    payload: importedBackupPayloadSchema
  })
  .strict();

export interface RejectedImportedEntry {
  optimizationId: string;
  optimizationName: string;
  reason: string;
}

/**
 * Identifica snapshots importados (novos ou legados da v2.1.3 já salvos no banco).
 * Snapshots locais criados neste PC (`snap-...`) não são marcados como importados.
 */
export function isImportedSnapshot(id: string, payload?: BackupSnapshotPayload | null): boolean {
  if (id.startsWith('snap-imp-')) return true;
  if (payload?.imported === true) return true;
  if (payload?.label && /\(Importado\)\s*$/i.test(payload.label)) return true;
  return false;
}

/**
 * Valida que uma entrada de snapshot importado corresponde exatamente (hive, chave,
 * nome, tipo e ação) a uma otimização presente no catálogo oficial do CoreShift.
 */
export function validateSnapshotEntryAgainstCatalog(
  entry: SnapshotOptimizationEntry,
  catalog: readonly OptimizationDefinition[] = OPTIMIZATION_CATALOG
): { allowed: boolean; reason?: string } {
  const opt = catalog.find((o) => o.id === entry.optimizationId);
  if (!opt) {
    return {
      allowed: false,
      reason: `Otimização "${entry.optimizationId}" recusada: não existe no catálogo oficial do CoreShift.`
    };
  }
  if (!Array.isArray(entry.changes) || entry.changes.length === 0) {
    return {
      allowed: false,
      reason: `Otimização "${entry.optimizationId}" recusada: lista de alterações ausente ou vazia.`
    };
  }

  for (const ch of entry.changes) {
    const spec = ch.change;
    const matched = opt.changes.some(
      (catCh) =>
        catCh.hive === spec.hive &&
        catCh.key.toLowerCase() === spec.key.toLowerCase() &&
        catCh.name.toLowerCase() === spec.name.toLowerCase() &&
        catCh.valueType === spec.valueType &&
        catCh.target === spec.target &&
        Boolean(catCh.deleteKeyOnRevert) === Boolean(spec.deleteKeyOnRevert)
    );
    if (!matched) {
      return {
        allowed: false,
        reason: `Chave/ação "${spec.hive}\\${spec.key}\\${spec.name}" recusada: não corresponde à otimização "${opt.id}" no catálogo oficial.`
      };
    }
  }

  return { allowed: true };
}

export function validateImportedEntriesAgainstCatalog(
  entries: readonly SnapshotOptimizationEntry[],
  catalog: readonly OptimizationDefinition[] = OPTIMIZATION_CATALOG
): { allowedEntries: SnapshotOptimizationEntry[]; rejectedItems: RejectedImportedEntry[] } {
  const allowedEntries: SnapshotOptimizationEntry[] = [];
  const rejectedItems: RejectedImportedEntry[] = [];

  for (const entry of entries) {
    const check = validateSnapshotEntryAgainstCatalog(entry, catalog);
    if (check.allowed) {
      allowedEntries.push(entry);
    } else {
      rejectedItems.push({
        optimizationId: entry.optimizationId,
        optimizationName: entry.optimizationName,
        reason: check.reason ?? 'Item fora do catálogo oficial.'
      });
    }
  }

  return { allowedEntries, rejectedItems };
}
