import { randomUUID } from 'node:crypto';
import { copyFile, lstat, mkdir, readdir, readFile, rename, statfs, unlink } from 'node:fs/promises';
import path from 'node:path';
import { computeFullHash } from '@core/duplicates/content-hasher';
import type { CoreDatabase } from '@core/storage/database';
import type { AppLogger } from '@core/storage/logger';
import type {
  DeepCleanPurgeAllResult,
  DeepCleanQuarantineItem,
  DeepCleanQuarantineSummary,
  DeepCleanRestoreResult,
  UnregisteredQuarantineFile
} from '@shared/types/deep-clean';
import { isForbiddenRootPath, isPathInsideRoot, toExtendedWindowsPath } from './path-expander';

const DEFAULT_RETENTION_DAYS = 14;

/** Motivo sem caminho: a mensagem do Node inclui a pasta pessoal do usuário. */
function describePurgeFailure(err: unknown): string {
  const code = (err as NodeJS.ErrnoException)?.code;
  if (code === 'EBUSY' || code === 'EPERM' || code === 'EACCES') return 'Arquivo em uso ou sem permissão de acesso.';
  if (code) return `O Windows recusou a remoção (${code}).`;
  return err instanceof Error ? err.message : String(err);
}

export interface QuarantineFsOps {
  mkdir: typeof mkdir;
  rename: typeof rename;
  copyFile: typeof copyFile;
  unlink: typeof unlink;
  readFile: typeof readFile;
  lstat: typeof lstat;
}

export type QuarantineFreeSpaceFn = (dirPath: string) => Promise<number | null>;

const defaultQuarantineFs: QuarantineFsOps = {
  mkdir,
  rename,
  copyFile,
  unlink,
  readFile,
  lstat
};

async function defaultGetFreeSpace(dirPath: string): Promise<number | null> {
  try {
    const info = await statfs(dirPath);
    return Number(info.bavail) * Number(info.bsize);
  } catch {
    return null;
  }
}

/**
 * Gerenciador de Quarentena do Deep Clean e Duplicados.
 *
 * - Usa SHA-256 em fluxo (`computeFullHash`) nos dois sentidos, suportando arquivos > 2 GiB.
 * - Em movimentos entre discos (`EXDEV`), verifica espaço livre e valida o SHA-256 da cópia
 *   antes de apagar a origem; em falha de banco, devolve o arquivo ao local original.
 * - Calcula totais reais via `COUNT`/`SUM` no SQLite e pagina a listagem.
 * - Ao restaurar, NUNCA sobrescreve arquivo existente por padrão e, mesmo com `overwrite`,
 *   só substitui após a cópia restaurada ter seu SHA-256 conferido.
 */
export class QuarantineManager {
  constructor(
    private readonly db: CoreDatabase,
    private readonly quarantineRoot: string,
    private readonly logger?: AppLogger,
    private readonly fsOps: QuarantineFsOps = defaultQuarantineFs,
    private readonly getFreeSpace: QuarantineFreeSpaceFn = defaultGetFreeSpace
  ) {}

  getRootDir(): string {
    return this.quarantineRoot;
  }

  private async moveFileVerified(
    srcPath: string,
    destPath: string,
    expectedSha256: string,
    requiredBytes: number,
    destLabel: string
  ): Promise<void> {
    try {
      await this.fsOps.rename(srcPath, destPath);
    } catch (err) {
      const code = (err as NodeJS.ErrnoException)?.code;
      if (code !== 'EXDEV') throw err;

      // Movimento entre volumes: verifica espaço livre ANTES de copiar
      const freeBytes = await this.getFreeSpace(path.dirname(destPath));
      if (freeBytes !== null && freeBytes < requiredBytes) {
        throw new Error(
          `Espaço livre insuficiente em ${destLabel} (${freeBytes} bytes livres; necessários ${requiredBytes} bytes). Arquivo original preservado.`
        );
      }

      try {
        await this.fsOps.copyFile(srcPath, destPath);
        const copiedHash = await computeFullHash(destPath);
        if (copiedHash !== expectedSha256) {
          throw new Error(
            'Falha na verificação de integridade SHA-256 da cópia entre volumes (cópia corrompida). Arquivo original preservado.'
          );
        }
        await this.fsOps.unlink(srcPath);
      } catch (copyErr) {
        // Remove apenas a cópia parcial/corrompida preservando a origem intacta
        await this.fsOps.unlink(destPath).catch(() => {});
        throw copyErr;
      }
    }
  }

  async quarantineFile(params: {
    planId: string;
    ruleId: string;
    originalPath: string;
    fileName: string;
    sizeBytes: number;
    retentionDays?: number;
  }): Promise<DeepCleanQuarantineItem> {
    if (!this.db.isAvailable) {
      throw new Error(
        'STORAGE_UNAVAILABLE: Banco de dados indisponível. Nenhum arquivo foi movido para a quarentena.'
      );
    }

    const id = `q-${randomUUID()}`;
    const planDir = path.join(this.quarantineRoot, params.planId);
    const destPath = path.join(planDir, `${id}.qbin`);
    if (!isPathInsideRoot(this.quarantineRoot, destPath)) {
      throw new Error('Destino de quarentena inválido.');
    }

    const srcExt = toExtendedWindowsPath(params.originalPath);
    // Calcula SHA-256 em fluxo (sem carregar o arquivo inteiro em memória; suporta > 2 GiB)
    const sha256 = await computeFullHash(srcExt);

    await this.fsOps.mkdir(planDir, { recursive: true });
    await this.moveFileVerified(srcExt, destPath, sha256, params.sizeBytes, 'volume da quarentena');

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

    try {
      this.db.insertQuarantineItem(item);
    } catch (dbErr) {
      // Falha no banco: devolve o arquivo ao local original para nunca deixar órfão na quarentena
      try {
        await this.moveFileVerified(destPath, srcExt, sha256, params.sizeBytes, 'volume original');
      } catch (rollbackErr) {
        this.logger?.error(
          'deep-clean',
          `Falha ao devolver arquivo ${params.originalPath} após erro de banco: ${rollbackErr instanceof Error ? rollbackErr.message : String(rollbackErr)}`
        );
      }
      throw dbErr;
    }

    return item;
  }

  listSummary(page = 1, pageSize = 50): DeepCleanQuarantineSummary {
    const safePageSize = Math.min(Math.max(Math.trunc(pageSize), 1), 200);
    const totals = this.db.getActiveQuarantineTotals();
    const totalPages = Math.max(1, Math.ceil(totals.activeCount / safePageSize));
    const safePage = Math.min(Math.max(Math.trunc(page), 1), totalPages);
    const offset = (safePage - 1) * safePageSize;
    const items = this.db.listActiveQuarantineItems(safePageSize, offset);

    return {
      activeCount: totals.activeCount,
      occupiedBytes: totals.occupiedBytes,
      page: safePage,
      pageSize: safePageSize,
      totalPages,
      items
    };
  }

  /**
   * Restaura um item da quarentena ao local original.
   * Por padrão (`overwrite = false`), trata conflito sem sobrescrever arquivos existentes.
   * Mesmo com `overwrite = true`, nunca destrói o arquivo existente antes de a cópia restaurada estar verificada.
   */
  async restoreItem(id: string, overwrite = false): Promise<DeepCleanRestoreResult> {
    if (!this.db.isAvailable) {
      throw new Error(
        'STORAGE_UNAVAILABLE: Banco de dados indisponível para restaurar itens da quarentena.'
      );
    }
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

    // Verifica integridade em fluxo do arquivo na quarentena (suporta > 2 GiB)
    let actualHash: string;
    try {
      actualHash = await computeFullHash(item.quarantinePath);
    } catch {
      return {
        restored: false,
        conflict: false,
        message: 'Arquivo de quarentena não encontrado em disco.',
        restoredPath: null
      };
    }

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
    } catch (err) {
      // Só ENOENT prova que o destino está livre; em qualquer outra dúvida, nada é movido
      const code = (err as NodeJS.ErrnoException)?.code;
      if (code !== 'ENOENT') {
        return {
          restored: false,
          conflict: false,
          message: `Não foi possível verificar se já existe um arquivo no destino (${code ?? 'erro desconhecido'}). O item continua na quarentena.`,
          restoredPath: null
        };
      }
    }

    if (destExists && !overwrite) {
      return {
        restored: false,
        conflict: true,
        message: `Já existe um arquivo em "${item.originalPath}". Restauração pausada para não sobrescrever.`,
        restoredPath: null
      };
    }

    const destDir = path.dirname(item.originalPath);
    await this.fsOps.mkdir(toExtendedWindowsPath(destDir), { recursive: true });

    if (destExists && overwrite) {
      // Nunca destrói o arquivo existente antes de a cópia restaurada estar verificada no volume de destino
      const freeBytes = await this.getFreeSpace(destDir);
      if (freeBytes !== null && freeBytes < item.sizeBytes) {
        return {
          restored: false,
          conflict: false,
          message: `Espaço livre insuficiente no volume de destino para restaurar com substituição segura.`,
          restoredPath: null
        };
      }
      const stagedPath = toExtendedWindowsPath(path.join(destDir, `.coreshift-restore-${id}.tmp`));
      try {
        await this.fsOps.copyFile(item.quarantinePath, stagedPath);
        const stagedHash = await computeFullHash(stagedPath);
        if (stagedHash !== item.sha256) {
          throw new Error('Falha na verificação de integridade SHA-256 ao restaurar arquivo.');
        }
        await this.fsOps.rename(stagedPath, destExt);
        await this.fsOps.unlink(item.quarantinePath).catch(() => {});
      } catch (err) {
        await this.fsOps.unlink(stagedPath).catch(() => {});
        throw err;
      }
    } else {
      await this.moveFileVerified(item.quarantinePath, destExt, item.sha256, item.sizeBytes, 'volume de destino');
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
    if (!this.db.isAvailable) {
      throw new Error(
        'STORAGE_UNAVAILABLE: Banco de dados indisponível para expurgar itens da quarentena.'
      );
    }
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

  /** Tenta cada item uma única vez; um arquivo bloqueado não impede a remoção dos demais. */
  async purgeAllItems(): Promise<DeepCleanPurgeAllResult> {
    if (!this.db.isAvailable) {
      throw new Error(
        'STORAGE_UNAVAILABLE: Banco de dados indisponível para esvaziar a quarentena.'
      );
    }
    // Lista fechada antes de remover: os que falham continuam ativos e reapareceriam sem fim na consulta
    const pending: Array<{ id: string; fileName: string }> = [];
    for (let offset = 0; ; offset += 200) {
      const batch = this.db.listActiveQuarantineItems(200, offset);
      pending.push(...batch.map(({ id, fileName }) => ({ id, fileName })));
      if (batch.length < 200) break;
    }

    let purgedCount = 0;
    let freedBytes = 0;
    const failures: DeepCleanPurgeAllResult['failures'] = [];
    for (const { id, fileName } of pending) {
      try {
        const res = await this.purgeItem(id);
        if (res.purged) {
          purgedCount += 1;
          freedBytes += res.freedBytes;
        }
      } catch (err) {
        failures.push({ id, fileName, reason: describePurgeFailure(err) });
      }
    }
    if (failures.length > 0) {
      this.logger?.warn('deep-clean', `Quarentena: ${failures.length} item(ns) não puderam ser expurgados`, {
        reasons: [...new Set(failures.map((f) => f.reason))]
      });
    }
    return { purgedCount, freedBytes, failedCount: failures.length, failures };
  }

  /**
   * Verificação estritamente somente leitura de arquivos `.qbin` sem registro no banco
   * dentro da pasta da quarentena. Nunca apaga nem restaura automaticamente.
   */
  async listUnregisteredQbinFiles(): Promise<UnregisteredQuarantineFile[]> {
    const registered = this.db.isAvailable ? this.db.listAllRegisteredQuarantinePaths() : new Set<string>();
    const reason = this.db.isAvailable
      ? 'Arquivo .qbin sem registro no banco da quarentena'
      : 'Banco de dados indisponível para confirmar registro';
    const found: UnregisteredQuarantineFile[] = [];

    const walk = async (dir: string, depth: number): Promise<void> => {
      if (depth > 4) return;
      let entries;
      try {
        entries = await readdir(dir, { withFileTypes: true });
      } catch {
        return;
      }
      for (const entry of entries) {
        if (entry.isSymbolicLink()) continue;
        const full = path.join(dir, entry.name);
        if (!isPathInsideRoot(this.quarantineRoot, full)) continue;
        if (entry.isDirectory()) {
          await walk(full, depth + 1);
        } else if (entry.isFile() && entry.name.toLowerCase().endsWith('.qbin')) {
          if (!registered.has(full.toLowerCase())) {
            try {
              const st = await this.fsOps.lstat(full);
              if (st.isFile() && !st.isSymbolicLink()) {
                found.push({
                  path: full,
                  fileName: entry.name,
                  sizeBytes: st.size,
                  modifiedAt: Math.round(st.mtimeMs),
                  reason
                });
              }
            } catch {
              // ignora entrada inacessível
            }
          }
        }
      }
    };

    await walk(this.quarantineRoot, 0);
    return found.sort((a, b) => b.modifiedAt - a.modifiedAt);
  }
}
