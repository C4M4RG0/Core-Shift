import { lstat, opendir } from 'node:fs/promises';
import path from 'node:path';
import type { DeepCleanRule } from '@shared/types/deep-clean';
import {
  isPathInsideRoot,
  matchesAnyGlob,
  stripExtendedPrefix,
  toExtendedWindowsPath
} from './path-expander';

export interface EnumeratorStatLike {
  isSymbolicLink(): boolean;
  isDirectory(): boolean;
  isFile(): boolean;
  size: bigint;
  mtimeMs: bigint;
  dev: bigint;
  ino: bigint;
  nlink: bigint;
}

export interface EnumeratorDirentLike {
  name: string;
  isSymbolicLink(): boolean;
}

export interface EnumeratorFsAdapter {
  lstat(p: string): Promise<EnumeratorStatLike>;
  opendir(p: string): Promise<AsyncIterable<EnumeratorDirentLike>>;
}

export const defaultEnumeratorFs: EnumeratorFsAdapter = {
  lstat: (p) => lstat(p, { bigint: true }),
  opendir: (p) => opendir(p)
};

export interface EnumeratedFile {
  fullPath: string;
  relativePath: string;
  fileName: string;
  logicalBytes: number;
  mtimeMs: number;
  dev: bigint;
  ino: bigint;
  nlink: bigint;
}

export interface EnumerateRootResult {
  files: EnumeratedFile[];
  scannedFiles: number;
  inaccessibleCount: number;
  reparseSkippedCount: number;
  rootInaccessible: boolean;
  cancelled: boolean;
}

const YIELD_BATCH_SIZE = 64;

function yieldEventLoop(): Promise<void> {
  return new Promise((resolve) => setImmediate(resolve));
}

/**
 * Enumerador somente leitura com controle cooperativo de CPU/I/O, cancelamento,
 * suporte a caminhos longos (>260 chars), rejeição de reparse points/symlinks e
 * contagem de arquivos inacessíveis sem falhar a varredura.
 */
export async function enumerateRuleRoot(
  rootAbs: string,
  rule: DeepCleanRule,
  signal: AbortSignal,
  onProgress?: (deltaScanned: number) => void,
  fsAdapter: EnumeratorFsAdapter = defaultEnumeratorFs
): Promise<EnumerateRootResult> {
  const files: EnumeratedFile[] = [];
  let scannedFiles = 0;
  let inaccessibleCount = 0;
  let reparseSkippedCount = 0;
  let opsSinceYield = 0;

  const cleanRoot = stripExtendedPrefix(path.resolve(rootAbs));
  const maxDepth = rule.maxDepth ?? 10;
  const nowMs = Date.now();
  const minAgeMs = (rule.minAgeHours ?? 0) * 3600 * 1000;

  // Valida que a raiz existe e não é symlink/junção
  try {
    const rootStat = await fsAdapter.lstat(toExtendedWindowsPath(cleanRoot));
    if (rootStat.isSymbolicLink()) {
      return {
        files,
        scannedFiles,
        inaccessibleCount,
        reparseSkippedCount: 1,
        rootInaccessible: false,
        cancelled: false
      };
    }
    if (!rootStat.isDirectory()) {
      return {
        files,
        scannedFiles,
        inaccessibleCount: 0,
        reparseSkippedCount: 0,
        rootInaccessible: false,
        cancelled: false
      };
    }
  } catch (err) {
    const code = (err as NodeJS.ErrnoException)?.code;
    // ENOENT = pasta não existe neste computador (não é erro de permissão)
    const isPermissionError = code === 'EACCES' || code === 'EPERM' || code === 'EBUSY';
    return {
      files,
      scannedFiles: 0,
      inaccessibleCount: isPermissionError ? 1 : 0,
      reparseSkippedCount: 0,
      rootInaccessible: isPermissionError,
      cancelled: false
    };
  }

  const stack: Array<{ dir: string; depth: number }> = [{ dir: cleanRoot, depth: 0 }];

  while (stack.length > 0) {
    if (signal.aborted) {
      return {
        files,
        scannedFiles,
        inaccessibleCount,
        reparseSkippedCount,
        rootInaccessible: false,
        cancelled: true
      };
    }

    const current = stack.pop()!;
    let dirHandle;
    try {
      dirHandle = await fsAdapter.opendir(toExtendedWindowsPath(current.dir));
    } catch {
      inaccessibleCount += 1;
      continue;
    }

    try {
      for await (const dirent of dirHandle) {
        if (signal.aborted) {
          return {
            files,
            scannedFiles,
            inaccessibleCount,
            reparseSkippedCount,
            rootInaccessible: false,
            cancelled: true
          };
        }

        opsSinceYield += 1;
        if (opsSinceYield >= YIELD_BATCH_SIZE) {
          opsSinceYield = 0;
          onProgress?.(YIELD_BATCH_SIZE);
          await yieldEventLoop();
        }

        const childAbs = path.join(current.dir, dirent.name);
        if (!isPathInsideRoot(cleanRoot, childAbs)) {
          reparseSkippedCount += 1;
          continue;
        }

        // Primeiro filtro rápido via dirent + confirmação obrigatória via lstat (nunca segue symlink/junção)
        if (dirent.isSymbolicLink()) {
          reparseSkippedCount += 1;
          continue;
        }

        let lst;
        try {
          lst = await fsAdapter.lstat(toExtendedWindowsPath(childAbs));
        } catch {
          inaccessibleCount += 1;
          continue;
        }

        if (lst.isSymbolicLink()) {
          reparseSkippedCount += 1;
          continue;
        }

        const relPosix = path.relative(cleanRoot, childAbs).replace(/\\/g, '/');

        // Aplica exclusões declaradas na regra tanto em pastas quanto em arquivos
        if (rule.excludePatterns.length > 0 && matchesAnyGlob(relPosix, dirent.name, rule.excludePatterns)) {
          continue;
        }

        if (lst.isDirectory()) {
          if (current.depth < maxDepth) {
            stack.push({ dir: childAbs, depth: current.depth + 1 });
          }
          continue;
        }

        if (!lst.isFile()) continue;

        scannedFiles += 1;

        if (!matchesAnyGlob(relPosix, dirent.name, rule.includePatterns)) {
          continue;
        }

        const mtimeMs = Number(lst.mtimeMs);
        if (minAgeMs > 0 && nowMs - mtimeMs < minAgeMs) {
          continue;
        }

        files.push({
          fullPath: childAbs,
          relativePath: relPosix,
          fileName: dirent.name,
          logicalBytes: Number(lst.size),
          mtimeMs,
          dev: lst.dev,
          ino: lst.ino,
          nlink: lst.nlink
        });
      }
    } catch {
      inaccessibleCount += 1;
    }
  }

  return {
    files,
    scannedFiles,
    inaccessibleCount,
    reparseSkippedCount,
    rootInaccessible: false,
    cancelled: signal.aborted
  };
}
