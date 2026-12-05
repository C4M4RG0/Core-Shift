import { createHash, randomUUID } from 'node:crypto';
import { createReadStream } from 'node:fs';
import { open } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import type { AppLogger } from '@core/storage/logger';
import type {
  StorageAnalysisReport,
  StorageAnalyzedFile,
  StorageDirSummary,
  StorageDistributionEntry,
  StorageDuplicateGroup,
  StorageFileCategory
} from '@shared/types/deep-clean';
import { defaultEnumeratorFs, type EnumeratorFsAdapter } from './enumerator';
import { stripExtendedPrefix, toExtendedWindowsPath } from './path-expander';

const PREHASH_CHUNK_BYTES = 4096;
const MIN_DUPLICATE_BYTES = 1024; // ignora arquivos < 1 KB para duplicados
const MAX_LARGEST_FILES = 100;
const MAX_ARCHIVES_LIST = 100;
const MAX_EMPTY_DIRS = 200;
const MAX_DUPLICATE_GROUPS = 150;
const YIELD_EVERY = 64;
const PROGRESS_THROTTLE_MS = 250;

const EXT_CATEGORY_MAP: Record<string, StorageFileCategory> = {
  // Vídeos
  '.mp4': 'videos',
  '.mkv': 'videos',
  '.avi': 'videos',
  '.mov': 'videos',
  '.wmv': 'videos',
  '.webm': 'videos',
  // Imagens
  '.png': 'images',
  '.jpg': 'images',
  '.jpeg': 'images',
  '.webp': 'images',
  '.gif': 'images',
  '.bmp': 'images',
  '.svg': 'images',
  '.raw': 'images',
  '.psd': 'images',
  // Áudio
  '.mp3': 'audio',
  '.wav': 'audio',
  '.flac': 'audio',
  '.ogg': 'audio',
  '.m4a': 'audio',
  '.aac': 'audio',
  // Documentos
  '.pdf': 'documents',
  '.doc': 'documents',
  '.docx': 'documents',
  '.xls': 'documents',
  '.xlsx': 'documents',
  '.ppt': 'documents',
  '.pptx': 'documents',
  '.txt': 'documents',
  '.md': 'documents',
  // Compactados e instaladores
  '.zip': 'archives-installers',
  '.rar': 'archives-installers',
  '.7z': 'archives-installers',
  '.tar': 'archives-installers',
  '.gz': 'archives-installers',
  '.iso': 'archives-installers',
  '.exe': 'archives-installers',
  '.msi': 'archives-installers',
  '.msix': 'archives-installers',
  '.cab': 'archives-installers',
  // Temporários e logs
  '.tmp': 'temp-logs',
  '.temp': 'temp-logs',
  '.log': 'temp-logs',
  '.bak': 'temp-logs',
  '.old': 'temp-logs',
  '.dmp': 'temp-logs',
  // Código e dados
  '.ts': 'code-data',
  '.tsx': 'code-data',
  '.js': 'code-data',
  '.json': 'code-data',
  '.py': 'code-data',
  '.cs': 'code-data',
  '.cpp': 'code-data',
  '.rs': 'code-data',
  '.sql': 'code-data',
  '.sqlite': 'code-data',
  '.db': 'code-data',
  '.csv': 'code-data'
};

export function classifyExtension(ext: string): StorageFileCategory {
  return EXT_CATEGORY_MAP[ext.toLowerCase()] ?? 'other';
}

async function computePartialHash(filePath: string, sizeBytes: number): Promise<string> {
  const fh = await open(toExtendedWindowsPath(filePath), 'r');
  try {
    const hash = createHash('sha256');
    const headLen = Math.min(PREHASH_CHUNK_BYTES, sizeBytes);
    const headBuf = Buffer.alloc(headLen);
    const { bytesRead } = await fh.read(headBuf, 0, headLen, 0);
    hash.update(headBuf.subarray(0, bytesRead));

    if (sizeBytes > PREHASH_CHUNK_BYTES * 2) {
      const tailBuf = Buffer.alloc(PREHASH_CHUNK_BYTES);
      const tailRes = await fh.read(tailBuf, 0, PREHASH_CHUNK_BYTES, sizeBytes - PREHASH_CHUNK_BYTES);
      hash.update(tailBuf.subarray(0, tailRes.bytesRead));
    }
    return hash.digest('hex');
  } finally {
    await fh.close();
  }
}

function computeFullHash(filePath: string, signal: AbortSignal): Promise<string> {
  return new Promise((resolve, reject) => {
    const hash = createHash('sha256');
    const stream = createReadStream(toExtendedWindowsPath(filePath), { highWaterMark: 128 * 1024 });

    const onAbort = () => {
      stream.destroy(new Error('ABORTED'));
    };
    if (signal.aborted) {
      stream.destroy(new Error('ABORTED'));
      reject(new Error('ABORTED'));
      return;
    }
    signal.addEventListener('abort', onAbort, { once: true });

    stream.on('data', (chunk) => hash.update(chunk));
    stream.on('error', (err) => {
      signal.removeEventListener('abort', onAbort);
      reject(err);
    });
    stream.on('end', () => {
      signal.removeEventListener('abort', onAbort);
      resolve(hash.digest('hex'));
    });
  });
}

export interface StorageAnalysisOptions {
  rootPath: string;
  olderThanDays?: number;
  maxDepth?: number;
  includeDuplicates?: boolean;
  minDuplicateBytes?: number;
}

interface StoredAnalysis {
  report: StorageAnalysisReport;
  abortController: AbortController;
}

/**
 * Analisador de Armazenamento somente leitura (Etapa 5).
 *
 * - Pipeline de duplicados em 3 estágios: tamanho -> pré-hash 4 KB (início/fim) -> hash SHA-256 completo.
 * - Ignora hard links (mesmo dev:ino) para nunca contabilizar cópias ligadas como duplicados independentes.
 * - Ignora reparse points / symlinks e suporta cancelamento cooperativo.
 */
export class StorageAnalyzerService {
  private readonly analyses = new Map<string, StoredAnalysis>();
  private readonly listeners = new Set<(report: StorageAnalysisReport) => void>();

  constructor(
    private readonly logger?: AppLogger,
    private readonly fsAdapter: EnumeratorFsAdapter = defaultEnumeratorFs
  ) {}

  subscribeProgress(listener: (report: StorageAnalysisReport) => void): () => void {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  }

  private emit(report: StorageAnalysisReport): void {
    const snap = cloneReport(report);
    for (const fn of this.listeners) {
      try {
        fn(snap);
      } catch {
        // ignora
      }
    }
  }

  startAnalysis(opts: StorageAnalysisOptions): StorageAnalysisReport {
    const stored = this.createStored(opts.rootPath);
    this.emit(stored.report);
    void this.runLoop(stored, opts);
    return cloneReport(stored.report);
  }

  async runAnalysisToCompletion(opts: StorageAnalysisOptions): Promise<StorageAnalysisReport> {
    const stored = this.createStored(opts.rootPath);
    await this.runLoop(stored, opts);
    return cloneReport(stored.report);
  }

  cancelAnalysis(analysisId: string): StorageAnalysisReport | null {
    const stored = this.analyses.get(analysisId);
    if (!stored) return null;
    if (stored.report.status === 'running') {
      stored.abortController.abort();
    }
    return cloneReport(stored.report);
  }

  getStatus(analysisId: string): StorageAnalysisReport | null {
    const stored = this.analyses.get(analysisId);
    return stored ? cloneReport(stored.report) : null;
  }

  formatSanitizedExport(analysisId: string): { json: string } {
    const stored = this.analyses.get(analysisId);
    if (!stored) throw new Error(`Análise não encontrada: ${analysisId}`);

    const userProfile = process.env.USERPROFILE || '';
    const userName = os.userInfo().username || '';
    const hostName = os.hostname() || '';

    const sanitize = (raw: string): string => {
      let out = raw;
      if (userProfile) out = out.replace(new RegExp(escapeRegex(userProfile), 'gi'), '%USERPROFILE%');
      if (userName && userName.length >= 3) {
        out = out.replace(new RegExp(`\\\\Users\\\\${escapeRegex(userName)}(?=\\\\|$)`, 'gi'), '\\Users\\<USER>');
      }
      if (hostName && hostName.length >= 3) {
        out = out.replace(new RegExp(escapeRegex(hostName), 'gi'), '<HOST>');
      }
      return out;
    };

    const rep = stored.report;
    const payload = {
      format: 'coreshift-storage-analysis-v1',
      exportedAt: new Date().toISOString(),
      sanitized: true,
      summary: {
        analysisId: rep.analysisId,
        rootPath: sanitize(rep.rootPath),
        status: rep.status,
        durationMs: rep.durationMs,
        scannedFiles: rep.scannedFiles,
        scannedDirs: rep.scannedDirs,
        totalBytes: rep.totalBytes,
        inaccessibleCount: rep.inaccessibleCount,
        reparseSkippedCount: rep.reparseSkippedCount,
        hardLinkIgnoredCount: rep.hardLinkIgnoredCount,
        duplicateGroupsCount: rep.duplicateGroups.length,
        duplicateWastedBytes: rep.duplicateWastedBytes
      },
      byCategory: rep.byCategory,
      byExtension: rep.byExtension,
      heaviestDirs: rep.heaviestDirs.map((d) => ({ ...d, path: sanitize(d.path) })),
      largestFiles: rep.largestFiles.map((f) => ({ ...f, path: sanitize(f.path) })),
      duplicateGroups: rep.duplicateGroups.map((g) => ({
        ...g,
        files: g.files.map((f) => ({ ...f, path: sanitize(f.path) }))
      }))
    };

    return { json: JSON.stringify(payload, null, 2) };
  }

  private createStored(rootPath: string): StoredAnalysis {
    while (this.analyses.size >= 4) {
      const oldest = this.analyses.keys().next().value;
      if (!oldest) break;
      const prev = this.analyses.get(oldest);
      if (prev?.report.status === 'running') prev.abortController.abort();
      this.analyses.delete(oldest);
    }

    const analysisId = `sa-${randomUUID()}`;
    const cleanRoot = stripExtendedPrefix(path.resolve(rootPath));
    const report: StorageAnalysisReport = {
      analysisId,
      rootPath: cleanRoot,
      status: 'running',
      phase: 'enumerating',
      startedAt: Date.now(),
      finishedAt: null,
      durationMs: 0,
      scannedFiles: 0,
      scannedDirs: 0,
      totalBytes: 0,
      inaccessibleCount: 0,
      reparseSkippedCount: 0,
      hardLinkIgnoredCount: 0,
      largestFiles: [],
      archivesAndInstallers: [],
      emptyDirs: [],
      duplicateGroups: [],
      duplicateWastedBytes: 0,
      heaviestDirs: [],
      byExtension: [],
      byCategory: [],
      warnings: []
    };

    const stored: StoredAnalysis = { report, abortController: new AbortController() };
    this.analyses.set(analysisId, stored);
    return stored;
  }

  private async runLoop(stored: StoredAnalysis, opts: StorageAnalysisOptions): Promise<void> {
    const { report, abortController } = stored;
    const { signal } = abortController;
    const maxDepth = opts.maxDepth ?? 16;
    const includeDuplicates = opts.includeDuplicates ?? true;
    const minDupBytes = opts.minDuplicateBytes ?? MIN_DUPLICATE_BYTES;
    const cutoffMs = opts.olderThanDays && opts.olderThanDays > 0 ? Date.now() - opts.olderThanDays * 86400 * 1000 : null;

    const extMap = new Map<string, { fileCount: number; totalBytes: number }>();
    const catMap = new Map<StorageFileCategory, { fileCount: number; totalBytes: number }>();
    const topDirMap = new Map<string, { path: string; relativePath: string; fileCount: number; totalBytes: number }>();
    const bySizeForDup = new Map<number, StorageAnalyzedFile[]>();
    const seenInodes = new Set<string>();
    const allLargest: StorageAnalyzedFile[] = [];
    const archivesList: StorageAnalyzedFile[] = [];

    let ops = 0;
    let lastEmit = Date.now();

    try {
      const rootStat = await this.fsAdapter.lstat(toExtendedWindowsPath(report.rootPath));
      if (rootStat.isSymbolicLink() || !rootStat.isDirectory()) {
        throw new Error('O caminho selecionado não é um diretório válido.');
      }

      const stack: Array<{ dir: string; depth: number }> = [{ dir: report.rootPath, depth: 0 }];

      while (stack.length > 0 && !signal.aborted) {
        const cur = stack.pop()!;
        report.scannedDirs += 1;

        let dirHandle;
        try {
          dirHandle = await this.fsAdapter.opendir(toExtendedWindowsPath(cur.dir));
        } catch {
          report.inaccessibleCount += 1;
          continue;
        }

        let entryCountInDir = 0;

        try {
          for await (const dirent of dirHandle) {
            if (signal.aborted) break;
            entryCountInDir += 1;
            ops += 1;
            if (ops >= YIELD_EVERY) {
              ops = 0;
              await new Promise((r) => setImmediate(r));
              const now = Date.now();
              if (now - lastEmit >= PROGRESS_THROTTLE_MS) {
                lastEmit = now;
                report.durationMs = now - report.startedAt;
                this.emit(report);
              }
            }

            if (dirent.isSymbolicLink()) {
              report.reparseSkippedCount += 1;
              continue;
            }

            const childAbs = path.join(cur.dir, dirent.name);
            let lst;
            try {
              lst = await this.fsAdapter.lstat(toExtendedWindowsPath(childAbs));
            } catch {
              report.inaccessibleCount += 1;
              continue;
            }

            if (lst.isSymbolicLink()) {
              report.reparseSkippedCount += 1;
              continue;
            }

            if (lst.isDirectory()) {
              if (cur.depth < maxDepth) {
                stack.push({ dir: childAbs, depth: cur.depth + 1 });
              }
              continue;
            }

            if (!lst.isFile()) continue;

            const mtimeMs = Number(lst.mtimeMs);
            if (cutoffMs !== null && mtimeMs > cutoffMs) {
              continue;
            }

            // Proteção contra hard links: evita contar cópias ligadas como duplicados ou espaço duplo
            let isHardLinkDup = false;
            if (lst.nlink > 1n && lst.ino > 0n) {
              const inodeKey = `${lst.dev.toString()}:${lst.ino.toString()}`;
              if (seenInodes.has(inodeKey)) {
                isHardLinkDup = true;
                report.hardLinkIgnoredCount += 1;
              } else {
                seenInodes.add(inodeKey);
              }
            }

            const sizeBytes = Number(lst.size);
            const ext = path.extname(dirent.name).toLowerCase() || '(sem extensão)';
            const category = classifyExtension(ext);
            const relPosix = path.relative(report.rootPath, childAbs).replace(/\\/g, '/');

            const item: StorageAnalyzedFile = {
              path: childAbs,
              relativePath: relPosix,
              name: dirent.name,
              extension: ext,
              category,
              sizeBytes,
              mtimeMs
            };

            report.scannedFiles += 1;
            if (!isHardLinkDup) {
              report.totalBytes += sizeBytes;
            }

            // Distribuição por extensão e categoria
            const extAcc = extMap.get(ext) ?? { fileCount: 0, totalBytes: 0 };
            extAcc.fileCount += 1;
            if (!isHardLinkDup) extAcc.totalBytes += sizeBytes;
            extMap.set(ext, extAcc);

            const catAcc = catMap.get(category) ?? { fileCount: 0, totalBytes: 0 };
            catAcc.fileCount += 1;
            if (!isHardLinkDup) catAcc.totalBytes += sizeBytes;
            catMap.set(category, catAcc);

            // Diretórios mais pesados (agrupados pelo 1º nível sob rootPath)
            const firstSeg = relPosix.includes('/') ? relPosix.split('/')[0]! : '(raiz)';
            const dirKey = firstSeg.toLowerCase();
            const dirAcc = topDirMap.get(dirKey) ?? {
              path: firstSeg === '(raiz)' ? report.rootPath : path.join(report.rootPath, firstSeg),
              relativePath: firstSeg,
              fileCount: 0,
              totalBytes: 0
            };
            dirAcc.fileCount += 1;
            if (!isHardLinkDup) dirAcc.totalBytes += sizeBytes;
            topDirMap.set(dirKey, dirAcc);

            // Top arquivos grandes
            allLargest.push(item);

            // Compactados e instaladores
            if (category === 'archives-installers' && archivesList.length < MAX_ARCHIVES_LIST * 2) {
              archivesList.push(item);
            }

            // Candidato a duplicado (somente se não for hard link do mesmo inode!)
            if (includeDuplicates && !isHardLinkDup && sizeBytes >= minDupBytes) {
              const list = bySizeForDup.get(sizeBytes);
              if (list) list.push(item);
              else bySizeForDup.set(sizeBytes, [item]);
            }
          }
        } catch {
          report.inaccessibleCount += 1;
        }

        if (entryCountInDir === 0 && cur.dir !== report.rootPath && report.emptyDirs.length < MAX_EMPTY_DIRS) {
          report.emptyDirs.push(path.relative(report.rootPath, cur.dir).replace(/\\/g, '/'));
        }
      }

      // Estágios 2 e 3 do pipeline de duplicados (pré-hash 4 KB -> hash SHA-256 completo)
      if (includeDuplicates && !signal.aborted) {
        report.phase = 'hashing-duplicates';
        this.emit(report);

        const groups: StorageDuplicateGroup[] = [];
        for (const [sizeBytes, sameSizeFiles] of bySizeForDup.entries()) {
          if (signal.aborted || groups.length >= MAX_DUPLICATE_GROUPS) break;
          if (sameSizeFiles.length < 2) continue;

          // Estágio 2: pré-hash parcial (4 KB início + 4 KB fim)
          const byPreHash = new Map<string, StorageAnalyzedFile[]>();
          for (const f of sameSizeFiles) {
            if (signal.aborted) break;
            try {
              const pre = await computePartialHash(f.path, sizeBytes);
              const list = byPreHash.get(pre);
              if (list) list.push(f);
              else byPreHash.set(pre, [f]);
            } catch {
              report.inaccessibleCount += 1;
            }
          }

          // Estágio 3: hash completo SHA-256 apenas para sobreviventes do pré-hash
          for (const preSurvivors of byPreHash.values()) {
            if (signal.aborted || preSurvivors.length < 2) continue;
            const byFullHash = new Map<string, StorageAnalyzedFile[]>();
            for (const f of preSurvivors) {
              if (signal.aborted) break;
              try {
                const full = await computeFullHash(f.path, signal);
                const list = byFullHash.get(full);
                if (list) list.push(f);
                else byFullHash.set(full, [f]);
              } catch {
                if (!signal.aborted) report.inaccessibleCount += 1;
              }
            }

            for (const [hash, dupFiles] of byFullHash.entries()) {
              if (dupFiles.length < 2) continue;
              const wastedBytes = sizeBytes * (dupFiles.length - 1);
              groups.push({ hash, sizeBytes, wastedBytes, files: dupFiles });
              report.duplicateWastedBytes += wastedBytes;
            }
          }
        }

        groups.sort((a, b) => b.wastedBytes - a.wastedBytes);
        report.duplicateGroups = groups.slice(0, MAX_DUPLICATE_GROUPS);
      }

      allLargest.sort((a, b) => b.sizeBytes - a.sizeBytes);
      report.largestFiles = allLargest.slice(0, MAX_LARGEST_FILES);

      archivesList.sort((a, b) => b.sizeBytes - a.sizeBytes);
      report.archivesAndInstallers = archivesList.slice(0, MAX_ARCHIVES_LIST);

      report.heaviestDirs = Array.from(topDirMap.values())
        .sort((a, b) => b.totalBytes - a.totalBytes)
        .slice(0, 20);

      report.byExtension = Array.from(extMap.entries())
        .map(([key, v]): StorageDistributionEntry => ({ key, fileCount: v.fileCount, totalBytes: v.totalBytes }))
        .sort((a, b) => b.totalBytes - a.totalBytes)
        .slice(0, 20);

      report.byCategory = Array.from(catMap.entries())
        .map(([key, v]): StorageDistributionEntry => ({ key, fileCount: v.fileCount, totalBytes: v.totalBytes }))
        .sort((a, b) => b.totalBytes - a.totalBytes);

      report.phase = 'done';
      report.finishedAt = Date.now();
      report.durationMs = report.finishedAt - report.startedAt;
      report.status = signal.aborted
        ? 'cancelled'
        : report.inaccessibleCount > 0
          ? 'partial'
          : 'completed';

      this.logger?.info(
        'deep-clean',
        `Análise de armazenamento ${report.status}: ${report.scannedFiles} arquivos, ${report.duplicateGroups.length} grupos duplicados em ${report.durationMs}ms`
      );
    } catch (err) {
      report.status = 'failed';
      report.phase = 'done';
      report.finishedAt = Date.now();
      report.durationMs = report.finishedAt - report.startedAt;
      report.warnings.push(err instanceof Error ? err.message : String(err));
    } finally {
      this.emit(report);
    }
  }
}

function cloneReport(r: StorageAnalysisReport): StorageAnalysisReport {
  return {
    ...r,
    largestFiles: [...r.largestFiles],
    archivesAndInstallers: [...r.archivesAndInstallers],
    emptyDirs: [...r.emptyDirs],
    duplicateGroups: r.duplicateGroups.map((g) => ({ ...g, files: [...g.files] })),
    heaviestDirs: [...r.heaviestDirs],
    byExtension: [...r.byExtension],
    byCategory: [...r.byCategory],
    warnings: [...r.warnings]
  };
}

function escapeRegex(s: string): string {
  return s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}
