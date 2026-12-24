import { existsSync, statSync } from 'node:fs';
import { lstat, readdir } from 'node:fs/promises';
import { basename, dirname, extname, normalize, resolve } from 'node:path';
import type { AppLogger } from '@core/storage/logger';
import type {
  DuplicateContentMatch,
  DuplicateContentSubgroup,
  DuplicateCriteria,
  DuplicateFileEntry,
  DuplicateGroup,
  DuplicatePageRequest,
  DuplicatePageResult,
  DuplicateScanConfig,
  DuplicateScanProgress
} from '@shared/types/duplicates';
import { computeFullHash, findContentDuplicateGroups } from './content-hasher';
import {
  buildMatchSummary,
  buildNameKey,
  classifyFileGroup,
  clusterByDateTolerance,
  FILE_GROUP_EXTENSIONS,
  normalizeExtension
} from './criteria';
import { readJpegExifMetadata } from './exif-reader';

/**
 * Limites documentados de memória da varredura de arquivos duplicados (Etapa 4, v2.1.0):
 * - Até 250.000 arquivos enumerados em memória por sessão (~60 MB estimados no pior caso);
 * - Até 25.000 grupos mantidos por sessão, servidos sob demanda por paginação;
 * - Leitura EXIF limitada aos primeiros 128 KB por JPEG;
 * - Hash completo calculado em streaming com chunks de 128 KB.
 */
export const MAX_SCANNED_FILES = 250_000;
export const MAX_DUPLICATE_GROUPS = 25_000;

const SYSTEM_ROOT_PATTERNS: readonly RegExp[] = [
  /^[A-Za-z]:\\?$/,
  /^[A-Za-z]:\\windows(?:\\|$)/i
];

export function getDefaultExcludedDirs(quarantineDir?: string | null): string[] {
  const sysDrive = (process.env.SystemDrive || 'C:').replace(/[\\/]+$/, '');
  const list = [
    `${sysDrive}\\Windows`,
    `${sysDrive}\\Program Files`,
    `${sysDrive}\\Program Files (x86)`,
    `${sysDrive}\\ProgramData`,
    `${sysDrive}\\$Recycle.Bin`,
    `${sysDrive}\\System Volume Information`
  ];
  if (process.env.LOCALAPPDATA) list.push(dirname(process.env.LOCALAPPDATA)); // %USERPROFILE%\AppData
  if (quarantineDir) list.push(resolve(quarantineDir));
  return Array.from(new Set(list.map((d) => normalize(d))));
}

export function validateDuplicateRoots(
  roots: readonly string[],
  confirmSystemRoot = false
): string[] {
  if (!roots || roots.length === 0) {
    throw new Error('Selecione ao menos uma pasta de origem para buscar duplicados.');
  }

  const normalizedRoots: string[] = [];
  const seen = new Set<string>();

  for (const raw of roots) {
    const trimmed = raw.trim();
    if (!trimmed) continue;
    if (trimmed.startsWith('\\\\')) {
      throw new Error(`Caminho de rede não permitido como origem local: "${trimmed}".`);
    }
    const resolvedPath = resolve(trimmed);
    if (!existsSync(resolvedPath)) {
      throw new Error(`A pasta de origem não existe: "${resolvedPath}".`);
    }
    const st = statSync(resolvedPath);
    if (!st.isDirectory()) {
      throw new Error(`O caminho informado não é uma pasta: "${resolvedPath}".`);
    }

    const isSystemRoot = SYSTEM_ROOT_PATTERNS.some((rx) => rx.test(resolvedPath));
    if (isSystemRoot && !confirmSystemRoot) {
      throw new Error(
        `SYSTEM_ROOT_CONFIRMATION_REQUIRED: A pasta "${resolvedPath}" é a raiz do sistema ou C:\\Windows. Confirme explicitamente antes de continuar.`
      );
    }

    const key = resolvedPath.toLowerCase();
    if (!seen.has(key)) {
      seen.add(key);
      normalizedRoots.push(resolvedPath);
    }
  }

  if (normalizedRoots.length === 0) {
    throw new Error('Nenhuma pasta de origem válida foi informada.');
  }
  return normalizedRoots;
}

function hasActiveCriteria(criteria: DuplicateCriteria): boolean {
  return (
    criteria.nameMode !== 'off' ||
    criteria.typeMode !== 'off' ||
    criteria.dateTolerance !== 'ignore' ||
    criteria.sameSize ||
    criteria.sameContent
  );
}

function isExcludedPath(candidatePath: string, excludedLowerPrefixes: readonly string[]): boolean {
  const lower = normalize(candidatePath).toLowerCase();
  for (const prefix of excludedLowerPrefixes) {
    if (lower === prefix || lower.startsWith(`${prefix}\\`) || lower.startsWith(`${prefix}/`)) {
      return true;
    }
  }
  return false;
}

function isHiddenOrSystemEntryName(name: string): boolean {
  return (
    name.startsWith('.') ||
    name.startsWith('$') ||
    name.toLowerCase() === 'system volume information' ||
    name.toLowerCase() === 'desktop.ini' ||
    name.toLowerCase() === 'thumbs.db'
  );
}

interface ActiveSession {
  progress: DuplicateScanProgress;
  abort: AbortController;
  groups: DuplicateGroup[];
  allowedFilePaths: Set<string>;
}

export type CloudOnlyCheckFn = (filePath: string) => Promise<boolean>;

/**
 * Verificação leve para arquivos OneDrive somente-na-nuvem (placeholder) sem baixar o conteúdo.
 * Só executa consulta de atributos no Windows quando o caminho pertence a um diretório OneDrive.
 */
async function defaultIsCloudOnlyFile(filePath: string): Promise<boolean> {
  if (process.platform !== 'win32') return false;
  if (!/\\onedrive(?:[^\\]*)\\/i.test(filePath)) return false;
  try {
    const { runBinary } = await import('@core/security/exec');
    const res = await runBinary('attrib', [filePath], { timeoutMs: 3000, encoding: 'oem' });
    if (res.exitCode !== 0) return false;
    // Flag 'O' (Offline) ou 'U' (Unpinned / recall on data access) antes do caminho indica arquivo só-na-nuvem
    const prefix = res.stdout.slice(0, 22).toUpperCase();
    return prefix.includes('O') || prefix.includes('U');
  } catch {
    return false;
  }
}

export class DuplicatesService {
  private readonly sessions = new Map<string, ActiveSession>();
  private readonly listeners = new Set<(progress: DuplicateScanProgress) => void>();
  private lastSessionId: string | null = null;

  constructor(
    private readonly logger?: AppLogger,
    private readonly quarantineDir?: string,
    private readonly lstatFn: (p: string, opts: { bigint: true }) => Promise<Awaited<ReturnType<typeof lstat>>> = (
      p,
      opts
    ) => lstat(p, opts),
    private readonly isCloudOnlyFn: CloudOnlyCheckFn = defaultIsCloudOnlyFile
  ) {}

  subscribeProgress(listener: (progress: DuplicateScanProgress) => void): () => void {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  }

  private emit(progress: DuplicateScanProgress): void {
    const snap: DuplicateScanProgress = { ...progress };
    for (const fn of this.listeners) {
      try {
        fn(snap);
      } catch {
        // ignora falha de assinante
      }
    }
  }

  getStatus(sessionId?: string): DuplicateScanProgress | null {
    const id = sessionId ?? this.lastSessionId;
    if (!id) return null;
    const sess = this.sessions.get(id);
    return sess ? { ...sess.progress } : null;
  }

  /**
   * Verifica se um caminho pertence ao resultado da sessão ativa (usado na Etapa 5
   * para restringir o serviço de miniaturas apenas a arquivos encontrados na varredura).
   */
  isPathInSession(sessionId: string, filePath: string): boolean {
    const sess = this.sessions.get(sessionId);
    if (!sess) return false;
    return sess.allowedFilePaths.has(resolve(filePath).toLowerCase());
  }

  getSessionGroups(sessionId: string): DuplicateGroup[] | null {
    const sess = this.sessions.get(sessionId);
    return sess ? sess.groups : null;
  }

  pruneRemovedFilesFromSession(sessionId: string, removedFileIds: ReadonlySet<string>): void {
    const sess = this.sessions.get(sessionId);
    if (!sess || removedFileIds.size === 0) return;
    const nextGroups: DuplicateGroup[] = [];
    for (const g of sess.groups) {
      const remaining = g.files.filter((f) => !removedFileIds.has(f.id));
      if (remaining.length >= 2) {
        const totalBytes = remaining.reduce((acc, f) => acc + f.sizeBytes, 0);
        const latestDateMs = remaining.reduce((max, f) => Math.max(max, f.comparedDateMs), 0);

        // Recalcula subgrupos de conteúdo idêntico a partir dos arquivos remanescentes
        const byHash = new Map<string, DuplicateFileEntry[]>();
        for (const f of remaining) {
          if (!f.sha256) continue;
          const bucket = byHash.get(f.sha256);
          if (bucket) bucket.push(f);
          else byHash.set(f.sha256, [f]);
        }
        const contentSubgroups = Array.from(byHash.entries())
          .filter(([, list]) => list.length >= 2)
          .map(([sha256, list]) => ({
            sha256,
            fileIds: list.map((f) => f.id),
            sizeBytes: list[0]!.sizeBytes
          }));

        let contentMatch = g.contentMatch;
        let reclaimableBytes = 0;
        let autoSelectable = false;
        const allHaveHash = remaining.every((f) => Boolean(f.sha256));
        if (allHaveHash) {
          if (contentSubgroups.length === 1 && contentSubgroups[0]!.fileIds.length === remaining.length) {
            contentMatch = 'identical';
            reclaimableBytes = (remaining.length - 1) * contentSubgroups[0]!.sizeBytes;
            autoSelectable = true;
          } else if (contentSubgroups.length > 0) {
            contentMatch = 'partial';
            reclaimableBytes = contentSubgroups.reduce(
              (acc, sg) => acc + (sg.fileIds.length - 1) * sg.sizeBytes,
              0
            );
            autoSelectable = true;
          } else {
            contentMatch = 'different';
            reclaimableBytes = 0;
            autoSelectable = false;
          }
        } else {
          // Sem hash (critério de conteúdo desligado): mantém estimativa baseada nos remanescentes
          const maxFileSize = remaining.reduce((max, f) => Math.max(max, f.sizeBytes), 0);
          reclaimableBytes = Math.max(0, totalBytes - maxFileSize);
          autoSelectable = false;
        }

        nextGroups.push({
          ...g,
          files: remaining,
          fileCount: remaining.length,
          totalBytes,
          latestDateMs,
          contentSubgroups,
          contentMatch,
          reclaimableBytes,
          autoSelectable
        });
      }
    }
    sess.groups = nextGroups;
    sess.progress.totalGroups = nextGroups.length;
    sess.progress.matchedFiles = nextGroups.reduce((acc, g) => acc + g.fileCount, 0);
    sess.progress.totalReclaimableBytes = nextGroups.reduce((acc, g) => acc + g.reclaimableBytes, 0);
  }

  cancelScan(sessionId?: string): boolean {
    const id = sessionId ?? this.lastSessionId;
    if (!id) return false;
    const sess = this.sessions.get(id);
    if (!sess) return false;
    sess.abort.abort();
    return true;
  }

  startScan(config: DuplicateScanConfig): DuplicateScanProgress {
    const roots = validateDuplicateRoots(config.roots, config.confirmSystemRoot);
    if (!hasActiveCriteria(config.criteria)) {
      throw new Error('Ative ao menos um critério de comparação (nome, tipo, data, tamanho ou conteúdo).');
    }

    const sessionId = `dup-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
    const progress: DuplicateScanProgress = {
      sessionId,
      phase: 'enumerating',
      startedAt: Date.now(),
      finishedAt: null,
      scannedFiles: 0,
      matchedFiles: 0,
      hashedFiles: 0,
      totalGroups: 0,
      totalReclaimableBytes: 0,
      skippedHardLinks: 0,
      skippedReparsePoints: 0,
      skippedCloudOnly: 0,
      inaccessibleCount: 0,
      memoryLimitHit: false,
      error: null
    };

    const session: ActiveSession = {
      progress,
      abort: new AbortController(),
      groups: [],
      allowedFilePaths: new Set()
    };

    // Mantém no máximo 3 sessões em memória para limitar uso de RAM
    if (this.sessions.size >= 3) {
      const oldestKey = this.sessions.keys().next().value;
      if (oldestKey) this.sessions.delete(oldestKey);
    }

    this.sessions.set(sessionId, session);
    this.lastSessionId = sessionId;
    this.emit(progress);

    void this.runScan(session, roots, config);
    return { ...progress };
  }

  /**
   * Executa a varredura e aguarda conclusão (útil em testes e pipelines internos).
   */
  async runScanAndWait(config: DuplicateScanConfig): Promise<{
    progress: DuplicateScanProgress;
    groups: DuplicateGroup[];
  }> {
    const roots = validateDuplicateRoots(config.roots, config.confirmSystemRoot);
    if (!hasActiveCriteria(config.criteria)) {
      throw new Error('Ative ao menos um critério de comparação (nome, tipo, data, tamanho ou conteúdo).');
    }

    const sessionId = `dup-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
    const progress: DuplicateScanProgress = {
      sessionId,
      phase: 'enumerating',
      startedAt: Date.now(),
      finishedAt: null,
      scannedFiles: 0,
      matchedFiles: 0,
      hashedFiles: 0,
      totalGroups: 0,
      totalReclaimableBytes: 0,
      skippedHardLinks: 0,
      skippedReparsePoints: 0,
      skippedCloudOnly: 0,
      inaccessibleCount: 0,
      memoryLimitHit: false,
      error: null
    };

    const session: ActiveSession = {
      progress,
      abort: new AbortController(),
      groups: [],
      allowedFilePaths: new Set()
    };
    this.sessions.set(sessionId, session);
    this.lastSessionId = sessionId;
    await this.runScan(session, roots, config);
    return { progress: { ...session.progress }, groups: session.groups };
  }

  getPage(req: DuplicatePageRequest): DuplicatePageResult {
    const sess = this.sessions.get(req.sessionId);
    if (!sess) {
      throw new Error('Sessão de busca de duplicados não encontrada.');
    }

    let list = sess.groups;

    if (req.contentFilter && req.contentFilter !== 'all') {
      list = list.filter((g) => g.contentMatch === req.contentFilter);
    }
    if (req.extensionGroup && req.extensionGroup !== 'all') {
      list = list.filter((g) => g.extensionGroup === req.extensionGroup);
    }
    if (req.folderFilter && req.folderFilter.trim()) {
      const fLower = req.folderFilter.trim().toLowerCase();
      list = list.filter((g) => g.files.some((f) => f.dir.toLowerCase().includes(fLower)));
    }
    if (req.search && req.search.trim()) {
      const q = req.search.trim().toLowerCase();
      list = list.filter(
        (g) =>
          g.primaryName.toLowerCase().includes(q) ||
          g.files.some((f) => f.name.toLowerCase().includes(q) || f.dir.toLowerCase().includes(q))
      );
    }

    const sortBy = req.sortBy ?? 'reclaimable';
    const sortDir = req.sortDir ?? 'desc';
    const dirMul = sortDir === 'asc' ? 1 : -1;

    const sorted = [...list].sort((a, b) => {
      if (sortBy === 'count') return (a.fileCount - b.fileCount) * dirMul;
      if (sortBy === 'name') return a.primaryName.localeCompare(b.primaryName, 'pt-BR') * dirMul;
      if (sortBy === 'date') return (a.latestDateMs - b.latestDateMs) * dirMul;
      return (a.reclaimableBytes - b.reclaimableBytes) * dirMul;
    });

    const pageSize = Math.min(Math.max(Math.trunc(req.pageSize), 1), 100);
    const totalFilteredGroups = sorted.length;
    const totalPages = Math.max(1, Math.ceil(totalFilteredGroups / pageSize));
    const page = Math.min(Math.max(Math.trunc(req.page), 1), totalPages);
    const start = (page - 1) * pageSize;

    return {
      sessionId: req.sessionId,
      page,
      pageSize,
      totalGroups: sess.groups.length,
      totalFilteredGroups,
      totalPages,
      groups: sorted.slice(start, start + pageSize)
    };
  }

  private async runScan(
    session: ActiveSession,
    roots: string[],
    config: DuplicateScanConfig
  ): Promise<void> {
    const { progress, abort } = session;
    const signal = abort.signal;
    const { criteria, filters } = config;

    const excludedRaw = config.excludedDirs ?? getDefaultExcludedDirs(this.quarantineDir);
    const excludedLower = excludedRaw
      .map((d) => normalize(d).replace(/[\\/]+$/, '').toLowerCase())
      .filter(Boolean);

    // Conjunto de extensões permitidas pelo filtro (se informado)
    let allowedExtensions: Set<string> | null = null;
    if (
      (filters.fileGroups && filters.fileGroups.length > 0) ||
      (filters.customExtensions && filters.customExtensions.length > 0)
    ) {
      allowedExtensions = new Set<string>();
      for (const grp of filters.fileGroups ?? []) {
        for (const ext of FILE_GROUP_EXTENSIONS[grp]) {
          allowedExtensions.add(ext);
        }
      }
      for (const rawExt of filters.customExtensions ?? []) {
        const norm = normalizeExtension(rawExt, false);
        if (norm) allowedExtensions.add(norm);
      }
    }

    const seenInodes = new Set<string>();
    const seenPaths = new Set<string>();
    const seenDirs = new Set<string>();
    const files: DuplicateFileEntry[] = [];
    const stack: string[] = [...roots];
    let lastEmitTs = Date.now();

    try {
      // ==================== Fase 1: Enumeração segura ====================
      while (stack.length > 0 && !signal.aborted) {
        const dirPath = stack.pop()!;
        const dirKey = resolve(dirPath).toLowerCase();
        if (seenDirs.has(dirKey)) continue;
        seenDirs.add(dirKey);
        if (isExcludedPath(dirPath, excludedLower)) continue;

        let entries;
        try {
          entries = await readdir(dirPath, { withFileTypes: true });
        } catch {
          progress.inaccessibleCount += 1;
          continue;
        }

        for (const dirent of entries) {
          if (signal.aborted) break;
          if (files.length >= MAX_SCANNED_FILES) {
            progress.memoryLimitHit = true;
            break;
          }

          const name = dirent.name;
          if (!filters.includeHiddenOrSystem && isHiddenOrSystemEntryName(name)) {
            continue;
          }

          const fullPath = resolve(dirPath, name);
          if (isExcludedPath(fullPath, excludedLower)) continue;

          if (dirent.isSymbolicLink()) {
            progress.skippedReparsePoints += 1;
            continue;
          }

          let st;
          try {
            st = await this.lstatFn(fullPath, { bigint: true });
          } catch {
            progress.inaccessibleCount += 1;
            continue;
          }

          if (st.isSymbolicLink()) {
            progress.skippedReparsePoints += 1;
            continue;
          }

          if (st.isDirectory()) {
            stack.push(fullPath);
            continue;
          }

          if (!st.isFile()) continue;

          // Deduplicação por caminho canônico (protege contra pastas sobrepostas mesmo quando ino === 0n)
          const canonicalPathKey = resolve(fullPath).toLowerCase();
          if (seenPaths.has(canonicalPathKey)) {
            continue;
          }
          seenPaths.add(canonicalPathKey);

          // Pula arquivos OneDrive somente-na-nuvem sem baixar o conteúdo
          if (await this.isCloudOnlyFn(fullPath)) {
            progress.skippedCloudOnly = (progress.skippedCloudOnly ?? 0) + 1;
            continue;
          }

          // Detecção de hard link (mesmo volume + mesmo inode -> não contar como duplicado!)
          if (st.ino !== 0n) {
            const inodeKey = `${st.dev.toString()}:${st.ino.toString()}`;
            if (seenInodes.has(inodeKey)) {
              progress.skippedHardLinks += 1;
              continue;
            }
            seenInodes.add(inodeKey);
          }

          const sizeBytes = Number(st.size);
          progress.scannedFiles += 1;

          if (filters.minSizeBytes !== undefined && sizeBytes < filters.minSizeBytes) continue;
          if (filters.maxSizeBytes !== undefined && sizeBytes > filters.maxSizeBytes) continue;

          const ext = extname(name).toLowerCase();
          if (allowedExtensions && !allowedExtensions.has(ext)) continue;

          const mtimeMs = Number(st.mtimeMs);
          const ctimeMs = Number(st.birthtimeMs || st.ctimeMs);

          let capturedAtMs: number | null = null;
          let captureDateUnavailable = true;
          let cameraMake: string | null = null;
          let cameraModel: string | null = null;
          let imageWidth: number | null = null;
          let imageHeight: number | null = null;

          // Lê EXIF de JPEG quando solicitado por critério de data ou para imagens JPEG
          if (ext === '.jpg' || ext === '.jpeg') {
            const exif = await readJpegExifMetadata(fullPath);
            capturedAtMs = exif.capturedAtMs;
            captureDateUnavailable = exif.captureDateUnavailable;
            cameraMake = exif.cameraMake;
            cameraModel = exif.cameraModel;
            imageWidth = exif.imageWidth;
            imageHeight = exif.imageHeight;
          }

          const comparedDateMs =
            criteria.dateSource === 'exif-captured'
              ? capturedAtMs ?? mtimeMs
              : criteria.dateSource === 'created'
                ? ctimeMs
                : mtimeMs;

          if (filters.dateFromMs !== undefined && comparedDateMs < filters.dateFromMs) continue;
          if (filters.dateToMs !== undefined && comparedDateMs > filters.dateToMs) continue;

          files.push({
            id: `f-${files.length + 1}`,
            path: fullPath,
            name,
            dir: dirname(fullPath),
            extension: ext,
            sizeBytes,
            mtimeMs,
            ctimeMs,
            capturedAtMs,
            captureDateUnavailable,
            comparedDateMs,
            cameraMake,
            cameraModel,
            imageWidth,
            imageHeight,
            sha256: null
          });

          if (Date.now() - lastEmitTs >= 150) {
            this.emit(progress);
            lastEmitTs = Date.now();
          }
        }
      }

      if (signal.aborted) {
        progress.phase = 'cancelled';
        progress.finishedAt = Date.now();
        this.emit(progress);
        return;
      }

      // ==================== Fase 2: Agrupamento por critérios ====================
      progress.phase = 'grouping';
      this.emit(progress);

      const primaryBuckets = new Map<string, DuplicateFileEntry[]>();
      for (const f of files) {
        const keyParts: string[] = [];
        if (criteria.nameMode !== 'off') {
          keyParts.push(
            `n:${buildNameKey(f.name, criteria.nameMode, criteria.ignoreExtension, criteria.useExtensionEquivalences)}`
          );
        }
        if (criteria.typeMode === 'same-extension') {
          keyParts.push(`t:${normalizeExtension(f.extension, criteria.useExtensionEquivalences)}`);
        }
        if (criteria.sameSize || criteria.sameContent) {
          keyParts.push(`s:${f.sizeBytes}`);
        }
        const bucketKey = keyParts.join('|') || 'all';
        const list = primaryBuckets.get(bucketKey);
        if (list) list.push(f);
        else primaryBuckets.set(bucketKey, [f]);
      }

      const candidateClusters: DuplicateFileEntry[][] = [];
      for (const bucket of primaryBuckets.values()) {
        if (signal.aborted) break;
        if (bucket.length < 2) continue;
        const dateClusters = clusterByDateTolerance(
          bucket,
          criteria.dateTolerance,
          criteria.dateToleranceValue
        );
        for (const c of dateClusters) {
          if (c.length >= 2) candidateClusters.push(c);
        }
      }

      if (signal.aborted) {
        progress.phase = 'cancelled';
        progress.finishedAt = Date.now();
        this.emit(progress);
        return;
      }

      // ==================== Fase 3: Verificação de conteúdo (SHA-256) ====================
      progress.phase = 'hashing';
      this.emit(progress);

      const matchSummary = buildMatchSummary(criteria);
      const groups: DuplicateGroup[] = [];

      if (criteria.sameContent) {
        for (const cluster of candidateClusters) {
          if (signal.aborted || groups.length >= MAX_DUPLICATE_GROUPS) break;
          const contentGroups = await findContentDuplicateGroups(cluster, {
            signal,
            maxGroups: MAX_DUPLICATE_GROUPS - groups.length,
            onFileHashed: () => {
              progress.hashedFiles += 1;
            },
            onInaccessible: () => {
              progress.inaccessibleCount += 1;
            }
          });

          for (const cg of contentGroups) {
            for (const f of cg.files) {
              f.sha256 = cg.hash;
              session.allowedFilePaths.add(resolve(f.path).toLowerCase());
            }
            const first = cg.files[0]!;
            const totalBytes = cg.sizeBytes * cg.files.length;
            groups.push({
              id: `grp-${groups.length + 1}`,
              matchSummary,
              contentMatch: 'identical',
              autoSelectable: true,
              reclaimableBytes: cg.wastedBytes,
              totalBytes,
              fileCount: cg.files.length,
              primaryName: basename(first.name),
              latestDateMs: Math.max(...cg.files.map((f) => f.comparedDateMs)),
              extensionGroup: classifyFileGroup(first.extension),
              files: cg.files,
              contentSubgroups: [
                {
                  sha256: cg.hash,
                  fileIds: cg.files.map((f) => f.id),
                  sizeBytes: cg.sizeBytes
                }
              ]
            });
          }
        }
      } else {
        // Sem critério `sameContent`: calcula SHA-256 de todo grupo para classificar
        // como 'identical', 'different' ou 'partial' (com subgrupos)
        for (const cluster of candidateClusters) {
          if (signal.aborted || groups.length >= MAX_DUPLICATE_GROUPS) break;

          const byHash = new Map<string, DuplicateFileEntry[]>();
          for (const f of cluster) {
            if (signal.aborted) break;
            try {
              const hash = await computeFullHash(f.path, signal);
              f.sha256 = hash;
              progress.hashedFiles += 1;
              const list = byHash.get(hash);
              if (list) list.push(f);
              else byHash.set(hash, [f]);
            } catch {
              if (!signal.aborted) progress.inaccessibleCount += 1;
            }
          }

          if (signal.aborted) break;

          const contentSubgroups: DuplicateContentSubgroup[] = [];
          let identicalSubgroupsCount = 0;
          let reclaimableBytes = 0;

          for (const [hash, subFiles] of byHash.entries()) {
            contentSubgroups.push({
              sha256: hash,
              fileIds: subFiles.map((f) => f.id),
              sizeBytes: subFiles[0]?.sizeBytes ?? 0
            });
            if (subFiles.length >= 2) {
              identicalSubgroupsCount += 1;
              reclaimableBytes += (subFiles[0]?.sizeBytes ?? 0) * (subFiles.length - 1);
            }
          }

          let contentMatch: DuplicateContentMatch;
          if (byHash.size === 1 && cluster.every((f) => f.sha256 !== null)) {
            contentMatch = 'identical';
          } else if (identicalSubgroupsCount === 0) {
            contentMatch = 'different';
            reclaimableBytes = 0;
          } else {
            contentMatch = 'partial';
          }

          for (const f of cluster) {
            session.allowedFilePaths.add(resolve(f.path).toLowerCase());
          }

          const first = cluster[0]!;
          const totalBytes = cluster.reduce((sum, f) => sum + f.sizeBytes, 0);
          groups.push({
            id: `grp-${groups.length + 1}`,
            matchSummary,
            contentMatch,
            // Regra de segurança: grupos 'different' nunca recebem seleção automática
            autoSelectable: contentMatch === 'identical',
            reclaimableBytes,
            totalBytes,
            fileCount: cluster.length,
            primaryName: basename(first.name),
            latestDateMs: Math.max(...cluster.map((f) => f.comparedDateMs)),
            extensionGroup: classifyFileGroup(first.extension),
            files: cluster,
            contentSubgroups
          });
        }
      }

      if (signal.aborted) {
        progress.phase = 'cancelled';
        progress.finishedAt = Date.now();
        this.emit(progress);
        return;
      }

      session.groups = groups;
      progress.totalGroups = groups.length;
      progress.matchedFiles = groups.reduce((sum, g) => sum + g.fileCount, 0);
      progress.totalReclaimableBytes = groups.reduce((sum, g) => sum + g.reclaimableBytes, 0);
      progress.phase = 'completed';
      progress.finishedAt = Date.now();
      this.emit(progress);
      this.logger?.info('duplicates', `Varredura concluída (${session.progress.sessionId})`, {
        scannedFiles: progress.scannedFiles,
        totalGroups: progress.totalGroups,
        skippedHardLinks: progress.skippedHardLinks
      });
    } catch (err) {
      progress.phase = 'error';
      progress.error = err instanceof Error ? err.message : String(err);
      progress.finishedAt = Date.now();
      this.emit(progress);
    }
  }
}
