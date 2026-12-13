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
  /** Quantidade máxima de backups mantidos automaticamente por dispositivo. */
  maxPerDevice: 3,
  /** Idade máxima em dias para limpeza automática (nunca apaga o único ponto de recuperação). */
  maxAgeDays: 90
} as const;

interface BackupMetaFile {
  backupId: string;
  runId: string;
  deviceId: string;
  instanceId: string;
  deviceName: string;
  infName: string;
  createdAt: number;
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
      isOnlyRecoveryPoint: true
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

            // Garante backup-meta.json para backups legados migrados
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
                createdAt: Math.round(st.mtimeMs) || Date.now()
              };
              fs.writeFileSync(metaPath, JSON.stringify(meta, null, 2), 'utf8');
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
   * Lista todos os backups persistentes disponíveis, sinalizando quando um backup é o
   * único ponto de recuperação de um dispositivo.
   */
  listBackups(): DriverBackupRecord[] {
    if (!fs.existsSync(this.baseDir)) return [];

    const raw: Array<Omit<DriverBackupRecord, 'isOnlyRecoveryPoint'>> = [];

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
          sizeBytes: computeDirSizeSync(devDir)
        });
      }
    }

    const countByDevice = new Map<string, number>();
    for (const r of raw) {
      const key = (r.instanceId || r.deviceId).toLowerCase();
      countByDevice.set(key, (countByDevice.get(key) ?? 0) + 1);
    }

    return raw
      .map((r) => ({
        ...r,
        isOnlyRecoveryPoint: (countByDevice.get((r.instanceId || r.deviceId).toLowerCase()) ?? 0) <= 1
      }))
      .sort((a, b) => b.createdAt - a.createdAt);
  }

  getBackupById(backupId: string): DriverBackupRecord | null {
    return this.listBackups().find((b) => b.backupId === backupId) ?? null;
  }

  /**
   * Aplica política explícita de retenção (por quantidade e por idade), mas
   * NUNCA apaga automaticamente um backup enquanto ele for o único ponto de recuperação do dispositivo.
   */
  enforceRetention(opts?: { maxPerDevice?: number; maxAgeDays?: number; nowMs?: number }): number {
    const maxPerDevice = Math.max(1, opts?.maxPerDevice ?? DEFAULT_BACKUP_RETENTION.maxPerDevice);
    const maxAgeMs = Math.max(1, opts?.maxAgeDays ?? DEFAULT_BACKUP_RETENTION.maxAgeDays) * 24 * 60 * 60 * 1000;
    const now = opts?.nowMs ?? Date.now();

    const byDevice = new Map<string, DriverBackupRecord[]>();
    for (const rec of this.listBackups()) {
      const key = (rec.instanceId || rec.deviceId).toLowerCase();
      const arr = byDevice.get(key) ?? [];
      arr.push(rec);
      byDevice.set(key, arr);
    }

    let pruned = 0;
    for (const list of byDevice.values()) {
      // Ordenado do mais recente para o mais antigo
      list.sort((a, b) => b.createdAt - a.createdAt);
      if (list.length <= 1) continue; // Único ponto de recuperação: nunca apagar automaticamente

      for (let i = 1; i < list.length; i += 1) {
        const rec = list[i]!;
        const exceedsCount = i >= maxPerDevice;
        const exceedsAge = now - rec.createdAt > maxAgeMs;
        if (exceedsCount || exceedsAge) {
          if (this.deleteDirSafe(rec.backupPath)) {
            pruned += 1;
          }
        }
      }
    }

    if (pruned > 0) {
      this.logger?.info('drivers-backup', `Retenção de backups aplicada: ${pruned} backup(s) antigo(s) removido(s).`);
    }
    return pruned;
  }

  /**
   * Remove um backup específico mediante confirmação explícita do usuário.
   */
  removeBackup(
    backupId: string,
    confirmed: true
  ): { removed: boolean; record: DriverBackupRecord | null; message: string } {
    if (confirmed !== true) {
      throw new Error('CONFIRMATION_REQUIRED: Confirmação explícita obrigatória para remover backup de driver.');
    }

    const record = this.getBackupById(backupId);
    if (!record) {
      return { removed: false, record: null, message: 'Backup não encontrado.' };
    }

    this.assertInsideBase(record.backupPath);
    const ok = this.deleteDirSafe(record.backupPath);
    return {
      removed: ok,
      record,
      message: ok
        ? `Backup de ${record.deviceName} (${record.infName}) removido.`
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
