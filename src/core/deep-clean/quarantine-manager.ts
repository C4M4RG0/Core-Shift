import { createHash, randomUUID } from 'node:crypto';
import { copyFile, lstat, mkdir, readFile, rename, unlink } from 'node:fs/promises';
import path from 'node:path';
import type { CoreDatabase } from '@core/storage/database';
import type { AppLogger } from '@core/storage/logger';
import type {
  DeepCleanQuarantineItem,
  DeepCleanQuarantineSummary,
  DeepCleanRestoreResult
} from '@shared/types/deep-clean';
import { isForbiddenRootPath, isPathInsideRoot, toExtendedWindowsPath } from './path-expander';

const DEFAULT_RETENTION_DAYS = 14;

export interface QuarantineFsOps {
  mkdir: typeof mkdir;
  rename: typeof rename;
  copyFile: typeof copyFile;
  unlink: typeof unlink;
  readFile: typeof readFile;
  lstat: typeof lstat;
}

const defaultQuarantineFs: QuarantineFsOps = {
  mkdir,
  rename,
  copyFile,
  unlink,
  readFile,
  lstat
};

/**
 * Gerenciador de Quarentena do Deep Clean (Etapa 3).
 *
 * - Move arquivos para diretório dedicado sob retenção (padrão 14 dias) com registro SQLite v9 + SHA-256.
 * - Calcula espaço ainda ocupado pela quarentena separadamente do espaço liberado.
 * - Ao restaurar, NUNCA sobrescreve arquivo existente por padrão (reporta conflito explícito).
 */
export class QuarantineManager {
  constructor(
    private readonly db: CoreDatabase,
    private readonly quarantineRoot: string,
    private readonly logger?: AppLogger,
    private readonly fsOps: QuarantineFsOps = defaultQuarantineFs
  ) {}

  getRootDir(): string {
    return this.quarantineRoot;
  }

  async quarantineFile(params: {
    planId: string;
    ruleId: string;
    originalPath: string;
    fileName: string;
    sizeBytes: number;
    retentionDays?: number;
  }): Promise<DeepCleanQuarantineItem> {
    const id = `q-${randomUUID()}`;
    const planDir = path.join(this.quarantineRoot, params.planId);
    const destPath = path.join(planDir, `${id}.qbin`);
    if (!isPathInsideRoot(this.quarantineRoot, destPath)) {
      throw new Error('Destino de quarentena inválido.');
    }

    // Calcula SHA-256 antes de mover
    const rawBuf = await this.fsOps.readFile(toExtendedWindowsPath(params.originalPath));
    const sha256 = createHash('sha256').update(rawBuf).digest('hex');

    await this.fsOps.mkdir(planDir, { recursive: true });

    // Tenta rename atômico (mesmo volume); fallback para copyFile + unlink (volumes diferentes)
    try {
      await this.fsOps.rename(toExtendedWindowsPath(params.originalPath), destPath);
    } catch (err) {
      const code = (err as NodeJS.ErrnoException)?.code;
      if (code === 'EXDEV') {
        try {
          await this.fsOps.copyFile(toExtendedWindowsPath(params.originalPath), destPath);
          await this.fsOps.unlink(toExtendedWindowsPath(params.originalPath));
        } catch (copyErr) {
          // Garante limpeza de arquivo parcial na quarentena preservando o original
          await this.fsOps.unlink(destPath).catch(() => {});
          throw copyErr;
        }
      } else {
        throw err;
      }
    }

    const now = Date.now();
    const expiresAt = now + (params.retentionDays ?? DEFAULT_RETENTION_DAYS) * 24 * 3600 * 1000;
    const item: DeepCleanQuarantineItem = {
      id,
      planId: params.planId,
      ruleId: params.ruleId,
      originalPath: params.originalPath,
      quarantinePath: destPath,
      fileName: params.fileName,
      sizeBytes: params.sizeBytes,
      sha256,
      createdAt: now,
      expiresAt,
      restoredAt: null,
      purgedAt: null
    };

    this.db.insertQuarantineItem(item);
    return item;
  }

  listSummary(): DeepCleanQuarantineSummary {
    const items = this.db.listActiveQuarantineItems(300);
    const occupiedBytes = items.reduce((acc, i) => acc + i.sizeBytes, 0);
    return {
      activeCount: items.length,
      occupiedBytes,
      items
    };
  }

  /**
   * Restaura um item da quarentena ao local original.
   * Por padrão (`overwrite = false`), trata conflito sem sobrescrever arquivos existentes.
   */
  async restoreItem(id: string, overwrite = false): Promise<DeepCleanRestoreResult> {
    const item = this.db.getQuarantineItem(id);
    if (!item || item.restoredAt !== null || item.purgedAt !== null) {
      return {
        restored: false,
        conflict: false,
        message: 'Item não encontrado ou já restaurado/expurgado.',
        restoredPath: null
      };
    }

    if (isForbiddenRootPath(item.originalPath)) {
      return {
        restored: false,
        conflict: false,
        message: 'Destino original bloqueado pela política de segurança.',
        restoredPath: null
      };
    }

    // Verifica integridade do arquivo na quarentena
    let qBuf: Buffer;
    try {
      qBuf = await this.fsOps.readFile(item.quarantinePath);
    } catch {
      return {
        restored: false,
        conflict: false,
        message: 'Arquivo de quarentena não encontrado em disco.',
        restoredPath: null
      };
    }

    const actualHash = createHash('sha256').update(qBuf).digest('hex');
    if (actualHash !== item.sha256) {
      return {
        restored: false,
        conflict: false,
        message: 'Falha na verificação de integridade SHA-256 do item em quarentena.',
        restoredPath: null
      };
    }

    // Verifica conflito no destino original (nunca sobrescreve por padrão)
    const destExt = toExtendedWindowsPath(item.originalPath);
    let destExists = false;
    try {
      await this.fsOps.lstat(destExt);
      destExists = true;
    } catch {
      destExists = false;
    }

    if (destExists && !overwrite) {
      return {
        restored: false,
        conflict: true,
        message: `Já existe um arquivo em "${item.originalPath}". Restauração pausada para não sobrescrever.`,
        restoredPath: null
      };
    }

    await this.fsOps.mkdir(toExtendedWindowsPath(path.dirname(item.originalPath)), { recursive: true });
    try {
      await this.fsOps.rename(item.quarantinePath, destExt);
    } catch (err) {
      const code = (err as NodeJS.ErrnoException)?.code;
      if (code === 'EXDEV') {
        await this.fsOps.copyFile(item.quarantinePath, destExt);
        await this.fsOps.unlink(item.quarantinePath);
      } else {
        throw err;
      }
    }

    this.db.markQuarantineRestored(id);
    this.logger?.info('deep-clean', `Item restaurado da quarentena: ${item.fileName}`);
    return {
      restored: true,
      conflict: false,
      message: `Arquivo "${item.fileName}" restaurado com integridade verificada.`,
      restoredPath: item.originalPath
    };
  }

  async purgeItem(id: string): Promise<{ purged: boolean; freedBytes: number }> {
    const item = this.db.getQuarantineItem(id);
    if (!item || item.purgedAt !== null || item.restoredAt !== null) {
      return { purged: false, freedBytes: 0 };
    }
    if (!isPathInsideRoot(this.quarantineRoot, item.quarantinePath)) {
      throw new Error('Caminho de quarentena fora da raiz autorizada.');
    }
    try {
      await this.fsOps.unlink(item.quarantinePath);
    } catch (err) {
      const code = (err as NodeJS.ErrnoException)?.code;
      if (code !== 'ENOENT') throw err;
    }
    this.db.markQuarantinePurged(id);
    this.logger?.info('deep-clean', `Item expurgado da quarentena: ${item.fileName} (${item.sizeBytes} bytes)`);
    return { purged: true, freedBytes: item.sizeBytes };
  }
}
