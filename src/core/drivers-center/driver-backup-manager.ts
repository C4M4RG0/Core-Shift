import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import type { AppLogger } from '@core/storage/logger';
import type {
  DriverBackupMigrationResult,
  DriverBackupRecord
} from '@shared/types/drivers-center';

const META_FILENAME = 'backup-meta.json';
const WINDOWS_RESERVED_NAMES = /^(con|prn|aux|nul|com[1-9]|lpt[1-9])$/i;

export const DEFAULT_BACKUP_RETENTION = {
  /** Quantidade máxima de backups mantidos automaticamente por dispositivo (sempre preserva primeiro/Original e último). */
  maxPerDevice: 3,
  /** Idade máxima em dias para limpeza automática de backups intermediários (nunca apaga o Original nem o último). */
  maxAgeDays: 90
} as const;

const LEGACY_ORIGINAL_INFERENCE_NOTE =
  'Backup legado migrado sem data confiável; preservado como candidato a Original.';

interface BackupMetaFile {
  backupId: string;
  runId: string;
  deviceId: string;
  instanceId: string;
  deviceName: string;
  infName: string;
  createdAt: number;
  legacyMigrated?: boolean;
  unreliableTimestamp?: boolean;
  originalInferredReason?: string | null;
}

/**
 * Agrupa backups por identidade estável do dispositivo (`instanceId`, com `deviceId` como alternativa).
 */
export function resolveDeviceGroupKey(rec: { instanceId?: string | null; deviceId: string }): string {
  const inst = rec.instanceId?.trim();
  return (inst || rec.deviceId.trim()).toLowerCase();
}

/**
 * Converte qualquer `deviceId`, `instanceId` ou `runId` (mesmo contendo `\`, `&`, `:`, `*`, etc.)
 * em um nome de pasta seguro no Windows NTFS, com sufixo hash determinístico anti-colisão.
 */
export function sanitizeBackupFolderName(raw: string, fallbackPrefix = 'item'): string {
  const input = String(raw ?? '').trim();
  const hash = crypto.createHash('sha1').update(input || fallbackPrefix).digest('hex').slice(0, 8);
  let cleaned = input
    .replace(/[\\/:*?"<>|&\x00-\x1f]+/g, '_')
    .replace(/[^A-Za-z0-9._-]+/g, '_')
    .replace(/_+/g, '_')
    .replace(/^[._-]+|[._-]+$/g, '')
    .slice(0, 48);

  if (!cleaned || WINDOWS_RESERVED_NAMES.test(cleaned)) {
    cleaned = fallbackPrefix;
  }

  return `${cleaned}-${hash}`;
}

/**
 * Resolve o diretório persistente padrão de backups de drivers fora de `%TEMP%`.
 * Em produção (`main.ts`), `app.getPath('userData') + '/drivers-backup'` é injetado explicitamente.
 */
export function resolveFallbackPersistentBackupDir(): string {
  const appData = process.env.APPDATA || process.env.LOCALAPPDATA || os.homedir();
  return path.join(appData, 'CoreShift', 'drivers-backup');
}

export class DriverBackupManager {
  private readonly baseDir: string;
  private readonly legacyTempDir: string;
  private migrationAttempted = false;

  constructor(
    baseDir?: string,
    private readonly logger?: AppLogger,
    legacyTempDir?: string
  ) {
    this.baseDir = path.resolve(baseDir || resolveFallbackPersistentBackupDir());
    this.legacyTempDir = path.resolve(legacyTempDir || path.join(os.tmpdir(), 'coreshift-drivers-backup'));
  }

  getBaseDir(): string {
    return this.baseDir;
  }

  /**
   * Calcula um caminho seguro de backup dentro de `baseDir`, garantindo contenção estrita
   * mesmo quando `runId` ou `deviceId` contêm `\`, `&`, `..` ou caracteres inválidos.
   */
  resolveBackupTargetDir(runId: string, deviceId: string): string {
    const safeRun = sanitizeBackupFolderName(runId, 'run');
    const safeDev = sanitizeBackupFolderName(deviceId, 'dev');
    const target = path.resolve(this.baseDir, safeRun, safeDev);
    this.assertInsideBase(target);
    return target;
  }

  /**
   * Grava os metadados originais do dispositivo/driver no diretório de backup exportado.
   */
  async recordBackupMetadata(
    backupDir: string,
    meta: Omit<BackupMetaFile, 'backupId' | 'createdAt'> & { createdAt?: number }
  ): Promise<DriverBackupRecord> {
    const resolved = path.resolve(backupDir);
    this.assertInsideBase(resolved);
    await fs.promises.mkdir(resolved, { recursive: true });

    const createdAt = meta.createdAt ?? Date.now();
    const backupId = `drv-bkp-${crypto
      .createHash('sha1')
      .update(`${resolved.toLowerCase()}|${createdAt}`)
      .digest('hex')
      .slice(0, 16)}`;

    const payload: BackupMetaFile = {
      backupId,
      runId: meta.runId,
      deviceId: meta.deviceId,
      instanceId: meta.instanceId,
      deviceName: meta.deviceName,
      infName: meta.infName,
      createdAt
    };

    await fs.promises.writeFile(
      path.join(resolved, META_FILENAME),
      JSON.stringify(payload, null, 2),
      'utf8'
    );

    const all = this.listBackups();
    const found = all.find((b) => b.backupId === backupId);
    if (found) return found;

    return {
      ...payload,
      backupPath: resolved,
      sizeBytes: computeDirSizeSync(resolved),
      isOnlyRecoveryPoint: true,
      isOriginal: true,
      isLatest: true,
      isLegacyMigrated: false,
      originalInferred: false,
      originalInferenceNote: null
    };
  }

  /**
   * Migra backups legados de `%TEMP%\coreshift-drivers-backup` para a pasta persistente
   * na primeira execução, sem sobrescrever pastas já existentes.
   */
  migrateLegacyTempBackups(force = false): DriverBackupMigrationResult {
    if (this.migrationAttempted && !force) {
      return { migratedCount: 0, skippedExistingCount: 0, errors: [] };
    }
    this.migrationAttempted = true;

    const result: DriverBackupMigrationResult = {
      migratedCount: 0,
      skippedExistingCount: 0,
      errors: []
    };

    if (!fs.existsSync(this.legacyTempDir)) return result;

    try {
      const runEntries = fs.readdirSync(this.legacyTempDir, { withFileTypes: true });
      for (const runEntry of runEntries) {
        if (!runEntry.isDirectory()) continue;
        const legacyRunDir = path.join(this.legacyTempDir, runEntry.name);
        let devEntries: fs.Dirent[];
        try {
          devEntries = fs.readdirSync(legacyRunDir, { withFileTypes: true });
        } catch (err) {
          result.errors.push(`Leitura de ${runEntry.name}: ${err instanceof Error ? err.message : String(err)}`);
          continue;
        }

        for (const devEntry of devEntries) {
          if (!devEntry.isDirectory()) continue;
          const legacyDevDir = path.join(legacyRunDir, devEntry.name);
          const destDir = this.resolveBackupTargetDir(runEntry.name, devEntry.name);

          if (fs.existsSync(destDir)) {
            result.skippedExistingCount += 1;
            continue;
          }

          try {
            fs.mkdirSync(path.dirname(destDir), { recursive: true });
            fs.cpSync(legacyDevDir, destDir, { recursive: true, errorOnExist: true, force: false });

            // Garante backup-meta.json para backups legados migrados, registrando ausência de data confiável
            const metaPath = path.join(destDir, META_FILENAME);
            if (!fs.existsSync(metaPath)) {
              const st = fs.statSync(destDir);
              const meta: BackupMetaFile = {
                backupId: `drv-bkp-${crypto.createHash('sha1').update(destDir.toLowerCase()).digest('hex').slice(0, 16)}`,
                runId: runEntry.name,
                deviceId: devEntry.name,
                instanceId: devEntry.name,
                deviceName: devEntry.name,
                infName: findFirstInfNameSync(destDir) ?? 'legado.inf',
                createdAt: Math.round(st.mtimeMs) || Date.now(),
                legacyMigrated: true,
                unreliableTimestamp: true,
                originalInferredReason: LEGACY_ORIGINAL_INFERENCE_NOTE
              };
              fs.writeFileSync(metaPath, JSON.stringify(meta, null, 2), 'utf8');
              this.logger?.info(
                'drivers-backup',
                `Backup legado migrado sem data confiável (${runEntry.name}/${devEntry.name}): marcado como candidato a Original.`
              );
            }

            fs.rmSync(legacyDevDir, { recursive: true, force: true });
            result.migratedCount += 1;
          } catch (err) {
            result.errors.push(
              `Migração ${runEntry.name}/${devEntry.name}: ${err instanceof Error ? err.message : String(err)}`
            );
          }
        }

        // Remove pasta <runId> legada se ficou vazia
        try {
          if (fs.readdirSync(legacyRunDir).length === 0) {
            fs.rmdirSync(legacyRunDir);
          }
        } catch {
          // ignore
        }
      }

      // Remove raiz legada se ficou vazia
      try {
        if (fs.readdirSync(this.legacyTempDir).length === 0) {
          fs.rmdirSync(this.legacyTempDir);
        }
      } catch {
        // ignore
      }
    } catch (err) {
      result.errors.push(err instanceof Error ? err.message : String(err));
    }

    if (result.migratedCount > 0 || result.skippedExistingCount > 0 || result.errors.length > 0) {
      this.logger?.info(
        'drivers-backup',
        `Migração de backups legados (%TEMP% → persistente): ${result.migratedCount} migrado(s), ${result.skippedExistingCount} já existente(s), ${result.errors.length} erro(s).`
      );
    }

    return result;
  }

  /**
   * Lista todos os backups persistentes disponíveis, agrupados por identidade estável
   * (`instanceId`, com `deviceId` como alternativa), sinalizando:
   * - `isOriginal`: primeiro backup (ou legado sem data confiável inferido como Original);
   * - `isLatest`: backup mais recente;
   * - `isOnlyRecoveryPoint`: único ponto de recuperação do dispositivo.
   */
  listBackups(): DriverBackupRecord[] {
    if (!fs.existsSync(this.baseDir)) return [];

    interface RawBackupEntry {
      backupId: string;
      runId: string;
      deviceId: string;
      instanceId: string;
      deviceName: string;
      infName: string;
      backupPath: string;
      createdAt: number;
      sizeBytes: number;
      isLegacyMigrated: boolean;
      unreliableTimestamp: boolean;
      originalInferredReason: string | null;
    }

    const raw: RawBackupEntry[] = [];

    for (const runEntry of safeReadDir(this.baseDir)) {
      if (!runEntry.isDirectory()) continue;
      const runDir = path.join(this.baseDir, runEntry.name);
      for (const devEntry of safeReadDir(runDir)) {
        if (!devEntry.isDirectory()) continue;
        const devDir = path.resolve(runDir, devEntry.name);
        if (!this.isInsideBase(devDir)) continue;

        const metaPath = path.join(devDir, META_FILENAME);
        let parsed: Partial<BackupMetaFile> | null = null;
        if (fs.existsSync(metaPath)) {
          try {
            parsed = JSON.parse(fs.readFileSync(metaPath, 'utf8')) as Partial<BackupMetaFile>;
          } catch {
            parsed = null;
          }
        }

        const st = fs.statSync(devDir);
        const hasReliableTimestamp =
          typeof parsed?.createdAt === 'number' &&
          Number.isFinite(parsed.createdAt) &&
          parsed.unreliableTimestamp !== true;
        const isLegacyMigrated = parsed === null || parsed.legacyMigrated === true;
        const unreliableTimestamp = !hasReliableTimestamp;
        const backupId =
          parsed?.backupId ||
          `drv-bkp-${crypto.createHash('sha1').update(devDir.toLowerCase()).digest('hex').slice(0, 16)}`;

        raw.push({
          backupId,
          runId: parsed?.runId || runEntry.name,
          deviceId: parsed?.deviceId || devEntry.name,
          instanceId: parsed?.instanceId || parsed?.deviceId || devEntry.name,
          deviceName: parsed?.deviceName || parsed?.deviceId || devEntry.name,
          infName: parsed?.infName || findFirstInfNameSync(devDir) || 'desconhecido.inf',
          backupPath: devDir,
          createdAt: typeof parsed?.createdAt === 'number' ? parsed.createdAt : Math.round(st.mtimeMs),
          sizeBytes: computeDirSizeSync(devDir),
          isLegacyMigrated,
          unreliableTimestamp,
          originalInferredReason:
            parsed?.originalInferredReason ??
            (unreliableTimestamp ? LEGACY_ORIGINAL_INFERENCE_NOTE : null)
        });
      }
    }

    const grouped = new Map<string, RawBackupEntry[]>();
    for (const entry of raw) {
      const key = resolveDeviceGroupKey(entry);
      const list = grouped.get(key) ?? [];
      list.push(entry);
      grouped.set(key, list);
    }

    const records: DriverBackupRecord[] = [];
    for (const items of grouped.values()) {
      const isOnly = items.length <= 1;

      // Original: backups legados sem data confiável têm prioridade como candidatos a Original;
      // entre backups do mesmo nível, o mais antigo (menor createdAt) é o Original.
      const originalSorted = [...items].sort((a, b) => {
        if (a.unreliableTimestamp !== b.unreliableTimestamp) {
          return a.unreliableTimestamp ? -1 : 1;
        }
        if (a.createdAt !== b.createdAt) return a.createdAt - b.createdAt;
        return a.backupId.localeCompare(b.backupId);
      });
      const originalId = originalSorted[0]!.backupId;

      // Último (mais recente): prefere timestamps confiáveis sobre legados sem data confiável;
      // entre backups do mesmo nível, o mais recente (maior createdAt) vence.
      const latestSorted = [...items].sort((a, b) => {
        if (a.unreliableTimestamp !== b.unreliableTimestamp) {
          return a.unreliableTimestamp ? 1 : -1;
        }
        if (a.createdAt !== b.createdAt) return b.createdAt - a.createdAt;
        return b.backupId.localeCompare(a.backupId);
      });
      const latestId = latestSorted[0]!.backupId;

      for (const item of items) {
        const isOriginal = item.backupId === originalId;
        const isLatest = item.backupId === latestId;
        const originalInferred = isOriginal && item.unreliableTimestamp;
        records.push({
          backupId: item.backupId,
          runId: item.runId,
          deviceId: item.deviceId,
          instanceId: item.instanceId,
          deviceName: item.deviceName,
          infName: item.infName,
          backupPath: item.backupPath,
          createdAt: item.createdAt,
          sizeBytes: item.sizeBytes,
          isOnlyRecoveryPoint: isOnly,
          isOriginal,
          isLatest,
          isLegacyMigrated: item.isLegacyMigrated,
          originalInferred,
          originalInferenceNote: originalInferred
            ? (item.originalInferredReason || LEGACY_ORIGINAL_INFERENCE_NOTE)
            : null
        });
      }
    }

    return records.sort((a, b) => b.createdAt - a.createdAt);
  }

  getBackupById(backupId: string): DriverBackupRecord | null {
    return this.listBackups().find((b) => b.backupId === backupId) ?? null;
  }

  /**
   * Aplica política explícita de retenção (por quantidade e por idade) somente aos
   * backups intermediários: SEMPRE preserva o primeiro (Original) e o último (mais recente)
   * backup de cada dispositivo, além de nunca apagar automaticamente um único ponto de recuperação.
   */
  enforceRetention(opts?: { maxPerDevice?: number; maxAgeDays?: number; nowMs?: number }): number {
    const maxPerDevice = Math.max(1, opts?.maxPerDevice ?? DEFAULT_BACKUP_RETENTION.maxPerDevice);
    const maxAgeMs = Math.max(1, opts?.maxAgeDays ?? DEFAULT_BACKUP_RETENTION.maxAgeDays) * 24 * 60 * 60 * 1000;
    const now = opts?.nowMs ?? Date.now();

    const byDevice = new Map<string, DriverBackupRecord[]>();
    for (const rec of this.listBackups()) {
      const key = resolveDeviceGroupKey(rec);
      const arr = byDevice.get(key) ?? [];
      arr.push(rec);
      byDevice.set(key, arr);
    }

    let pruned = 0;
    for (const list of byDevice.values()) {
      // 1 backup (único ponto de recuperação) ou 2 backups (Original + último): nunca apagar automaticamente
      if (list.length <= 2) continue;

      const protectedIds = new Set<string>();
      for (const rec of list) {
        if (rec.isOriginal || rec.isLatest) {
          protectedIds.add(rec.backupId);
        }
      }

      const intermediates = list
        .filter((rec) => !protectedIds.has(rec.backupId))
        .sort((a, b) => {
          if (a.createdAt !== b.createdAt) return b.createdAt - a.createdAt;
          return b.backupId.localeCompare(a.backupId);
        });

      const maxIntermediates = Math.max(0, maxPerDevice - protectedIds.size);

      for (let i = 0; i < intermediates.length; i += 1) {
        const rec = intermediates[i]!;
        const exceedsCount = i >= maxIntermediates;
        const exceedsAge = now - rec.createdAt > maxAgeMs;
        if (exceedsCount || exceedsAge) {
          if (this.deleteDirSafe(rec.backupPath)) {
            pruned += 1;
          }
        }
      }
    }

    if (pruned > 0) {
      this.logger?.info(
        'drivers-backup',
        `Retenção de backups aplicada: ${pruned} backup(s) intermediário(s) removido(s) (Original e mais recente preservados).`
      );
    }
    return pruned;
  }

  /**
   * Remove um backup específico mediante confirmação explícita do usuário.
   * Quando o alvo é o backup Original do dispositivo, exige `opts.confirmOriginal === true`.
   */
  removeBackup(
    backupId: string,
    confirmed: true,
    opts?: { confirmOriginal?: boolean }
  ): { removed: boolean; record: DriverBackupRecord | null; message: string } {
    if (confirmed !== true) {
      throw new Error('CONFIRMATION_REQUIRED: Confirmação explícita obrigatória para remover backup de driver.');
    }

    const record = this.getBackupById(backupId);
    if (!record) {
      return { removed: false, record: null, message: 'Backup não encontrado.' };
    }

    if (record.isOriginal && opts?.confirmOriginal !== true) {
      throw new Error(
        'ORIGINAL_BACKUP_CONFIRMATION_REQUIRED: Este é o backup Original do dispositivo. Confirme explicitamente a remoção do driver Original.'
      );
    }

    this.assertInsideBase(record.backupPath);
    const ok = this.deleteDirSafe(record.backupPath);
    return {
      removed: ok,
      record,
      message: ok
        ? `Backup${record.isOriginal ? ' Original' : ''} de ${record.deviceName} (${record.infName}) removido.`
        : 'Não foi possível remover a pasta de backup.'
    };
  }

  private deleteDirSafe(targetDir: string): boolean {
    try {
      const resolved = path.resolve(targetDir);
      if (!this.isInsideBase(resolved)) return false;
      fs.rmSync(resolved, { recursive: true, force: true });
      const parentRunDir = path.dirname(resolved);
      if (this.isInsideBase(parentRunDir) && fs.existsSync(parentRunDir)) {
        if (fs.readdirSync(parentRunDir).length === 0) {
          fs.rmdirSync(parentRunDir);
        }
      }
      return true;
    } catch {
      return false;
    }
  }

  isManagedBackupPath(target: string): boolean {
    return this.isInsideBase(target);
  }

  private isInsideBase(target: string): boolean {
    const rel = path.relative(this.baseDir, path.resolve(target));
    return rel !== '' && !rel.startsWith('..') && !path.isAbsolute(rel);
  }

  private assertInsideBase(target: string): void {
    if (!this.isInsideBase(target)) {
      throw new Error('BACKUP_PATH_OUTSIDE_ROOT: Caminho de backup fora do diretório persistente autorizado.');
    }
  }
}

function safeReadDir(dir: string): fs.Dirent[] {
  try {
    return fs.readdirSync(dir, { withFileTypes: true });
  } catch {
    return [];
  }
}

function findFirstInfNameSync(dir: string): string | null {
  for (const e of safeReadDir(dir)) {
    if (e.isFile() && e.name.toLowerCase().endsWith('.inf')) return e.name;
  }
  return null;
}

function computeDirSizeSync(dir: string): number {
  let total = 0;
  for (const e of safeReadDir(dir)) {
    const full = path.join(dir, e.name);
    try {
      const st = fs.lstatSync(full);
      if (st.isSymbolicLink()) continue;
      if (st.isFile()) total += st.size;
      else if (st.isDirectory()) total += computeDirSizeSync(full);
    } catch {
      // ignore
    }
  }
  return total;
}
