import crypto from 'node:crypto';
import { lstat, readdir } from 'node:fs/promises';
import path, { join, relative, resolve } from 'node:path';
import {
  isForbiddenRootPath,
  isPathInsideRoot,
  stripExtendedPrefix,
  toExtendedWindowsPath
} from '@core/deep-clean/path-expander';
import {
  executeFrozenEmptyDirectory,
  executeFrozenTarget,
  type ExecutionFsOps,
  type FrozenPlanDirectory,
  type FrozenPlanTarget
} from '@core/deep-clean/plan-executor';
import type { AppLogger } from '@core/storage/logger';
import type {
  CleanupCategoryId,
  CleanupCategoryScan,
  CleanupExecuteReport,
  CleanupExecutionPlanPreview,
  CleanupFileSample,
  CleanupScanReport
} from '@shared/types/management';

const PREVIEW_MAX_DEPTH = 2;
const MAX_CACHED_SCANS = 10;
const MAX_CACHED_PLANS = 10;
const DISALLOWED_TEMP_BUS_TYPES = new Set(['USB', 'SD', 'MMC', '1394', 'FILE BACKED VIRTUAL']);

export interface TempVolumeMeta {
  driveType: number | null;
  busType: string | null;
}

export type TempVolumeResolver = (driveLetter: string) => Promise<TempVolumeMeta | null>;

export interface CleanupRootValidationResult {
  allowed: boolean;
  drive: string | null;
  isSecondaryInternalDrive: boolean;
  reason: string | null;
}

/**
 * Valida se uma pasta raiz de limpeza (como %TEMP%) está em um local seguro:
 * - bloqueia caminhos de rede (UNC \\servidor\pasta ou unidade mapeada de rede DriveType=4);
 * - bloqueia raiz de volume (C:\, D:\);
 * - bloqueia discos externos ou removíveis (DriveType=2 ou BusType USB/SD/MMC/1394);
 * - permite outro disco interno fixo, marcando `isSecondaryInternalDrive = true` para destaque na revisão.
 */
export function validateCleanupRootPath(
  rawPath: string,
  volumeInfo: TempVolumeMeta | null,
  systemDrive = (process.env.SystemDrive || 'C:').trim().toUpperCase()
): CleanupRootValidationResult {
  const trimmed = rawPath.trim();
  if (!trimmed) {
    return { allowed: false, drive: null, isSecondaryInternalDrive: false, reason: 'Caminho TEMP vazio.' };
  }
  if (/^(\\\\|\/\/)/.test(trimmed)) {
    return {
      allowed: false,
      drive: null,
      isSecondaryInternalDrive: false,
      reason: 'Pasta TEMP em caminho de rede (UNC) bloqueada por segurança.'
    };
  }
  const driveMatch = trimmed.match(/^([A-Za-z]:)(?:[\\/]|$)/);
  if (!driveMatch?.[1]) {
    return {
      allowed: false,
      drive: null,
      isSecondaryInternalDrive: false,
      reason: 'Caminho TEMP sem letra de unidade local válida.'
    };
  }
  const drive = driveMatch[1].toUpperCase();
  if (/^[A-Za-z]:[\\/]*$/.test(trimmed)) {
    return {
      allowed: false,
      drive,
      isSecondaryInternalDrive: false,
      reason: `Pasta TEMP na raiz do volume ${drive}\\ bloqueada por segurança.`
    };
  }
  if (volumeInfo) {
    if (volumeInfo.driveType !== null && volumeInfo.driveType !== 3) {
      return {
        allowed: false,
        drive,
        isSecondaryInternalDrive: false,
        reason: `Pasta TEMP em volume não-fixo/removível ou de rede (${drive}, DriveType=${volumeInfo.driveType}) bloqueada por segurança.`
      };
    }
    const bus = volumeInfo.busType?.trim().toUpperCase() ?? null;
    if (bus && DISALLOWED_TEMP_BUS_TYPES.has(bus)) {
      return {
        allowed: false,
        drive,
        isSecondaryInternalDrive: false,
        reason: `Pasta TEMP em disco externo/removível (${drive}, barramento ${volumeInfo.busType}) bloqueada por segurança.`
      };
    }
  }
  const normSysDrive = /^[A-Z]:$/.test(systemDrive) ? systemDrive : 'C:';
  return {
    allowed: true,
    drive,
    isSecondaryInternalDrive: drive !== normSysDrive,
    reason: null
  };
}

interface CategorySpec {
  id: CleanupCategoryId;
  name: string;
  description: string;
  risk: string;
  resolveDir: () => string | null;
  fileFilter?: (name: string) => boolean;
}

interface FrozenCategoryScan {
  categoryId: CleanupCategoryId;
  rootPath: string;
  targets: readonly FrozenPlanTarget[];
  directories: readonly FrozenPlanDirectory[];
  sampleFiles: readonly CleanupFileSample[];
}

interface FrozenCleanupScan {
  scanId: string;
  scannedAt: number;
  byCategory: ReadonlyMap<CleanupCategoryId, FrozenCategoryScan>;
}

interface FrozenCleanupPlan {
  planId: string;
  scanId: string;
  createdAt: number;
  categories: readonly CleanupCategoryId[];
  rootsByCategory: ReadonlyMap<CleanupCategoryId, string>;
  targets: readonly FrozenPlanTarget[];
  directories: readonly FrozenPlanDirectory[];
  totalBytes: number;
  sampleFiles: readonly CleanupFileSample[];
  executed: boolean;
}

export class CleanupManager {
  private readonly categories: CategorySpec[];
  private readonly scans = new Map<string, FrozenCleanupScan>();
  private readonly plans = new Map<string, FrozenCleanupPlan>();

  constructor(
    private readonly logger?: AppLogger,
    customDirs?: Partial<Record<CleanupCategoryId, string>>,
    private readonly fsOps?: ExecutionFsOps,
    private readonly volumeResolver?: TempVolumeResolver
  ) {
    const localAppData = process.env.LOCALAPPDATA ?? '';
    const sysRoot = process.env.SystemRoot || process.env.windir || 'C:\\Windows';
    const winTempDir = join(sysRoot, 'Temp');

    this.categories = [
      {
        id: 'user-temp',
        name: 'Arquivos temporários do usuário (%TEMP%)',
        description: 'Arquivos temporários criados por instaladores e aplicativos do usuário atual.',
        risk: 'Baixo. Arquivos atualmente em uso, sem permissão e links simbólicos/junções são ignorados; documentos pessoais nunca são tocados.',
        resolveDir: () => {
          if (customDirs?.['user-temp'] !== undefined) return customDirs['user-temp'];
          const dynamicTemp = process.env.TEMP || (localAppData ? join(localAppData, 'Temp') : '');
          return dynamicTemp || null;
        }
      },
      {
        id: 'windows-temp',
        name: 'Temporários do sistema (%SystemRoot%\\Temp)',
        description: 'Arquivos temporários do Windows e serviços do sistema. Pode exigir execução como Administrador.',
        risk: 'Baixo. Requer permissão elevada para a maioria dos arquivos; pasta raiz preservada e links simbólicos/junções ignorados.',
        resolveDir: () => customDirs?.['windows-temp'] ?? winTempDir
      },
      {
        id: 'wer-reports',
        name: 'Relatórios arquivados de erro (WER)',
        description: 'Relatórios antigos do Windows Error Reporting armazenados no perfil local.',
        risk: 'Baixo. Remove apenas relatórios arquivados antigos de travamentos.',
        resolveDir: () =>
          customDirs?.['wer-reports'] ??
          (localAppData ? join(localAppData, 'Microsoft', 'Windows', 'WER', 'ReportArchive') : null)
      },
      {
        id: 'thumb-cache',
        name: 'Cache de miniaturas do Explorer',
        description: 'Arquivos thumbcache_*.db que serão recriados automaticamente pelo Windows quando necessário.',
        risk: 'Baixo. Miniaturas de imagens/vídeos levarão alguns segundos para serem regeneradas ao abrir pastas.',
        resolveDir: () =>
          customDirs?.['thumb-cache'] ??
          (localAppData ? join(localAppData, 'Microsoft', 'Windows', 'Explorer') : null),
        fileFilter: (name) => /^thumbcache_.*\.db$/i.test(name)
      }
    ];
  }

  async scan(): Promise<CleanupScanReport> {
    const scanId = `clean-scan-${Date.now()}-${crypto.randomBytes(4).toString('hex')}`;
    const scannedAt = Date.now();
    const results: CleanupCategoryScan[] = [];
    const byCategory = new Map<CleanupCategoryId, FrozenCategoryScan>();

    for (const cat of this.categories) {
      const dir = cat.resolveDir();
      if (!dir) {
        results.push({
          id: cat.id,
          name: cat.name,
          location: 'Não disponível',
          description: cat.description,
          risk: cat.risk,
          fileCount: 0,
          reclaimableBytes: 0,
          sampleFiles: [],
          accessible: false,
          error: 'Diretório não definido neste ambiente.'
        });
        continue;
      }

      const rawTrimmed = dir.trim();
      const driveMatch = rawTrimmed.match(/^([A-Za-z]:)(?:[\\/]|$)/);
      const volMeta =
        driveMatch?.[1] && this.volumeResolver
          ? await this.volumeResolver(driveMatch[1].toUpperCase()).catch(() => null)
          : null;
      const rootValidation = validateCleanupRootPath(rawTrimmed, volMeta);
      if (!rootValidation.allowed) {
        results.push({
          id: cat.id,
          name: cat.name,
          location: rawTrimmed,
          description: cat.description,
          risk: cat.risk,
          fileCount: 0,
          reclaimableBytes: 0,
          sampleFiles: [],
          accessible: false,
          error: rootValidation.reason ?? 'Raiz TEMP bloqueada pela política de segurança.'
        });
        continue;
      }

      const rootAbs = stripExtendedPrefix(resolve(rawTrimmed));
      if (isForbiddenRootPath(rootAbs)) {
        results.push({
          id: cat.id,
          name: cat.name,
          location: rootAbs,
          description: cat.description,
          risk: cat.risk,
          fileCount: 0,
          reclaimableBytes: 0,
          sampleFiles: [],
          accessible: false,
          error: 'Raiz bloqueada pela política de segurança.'
        });
        continue;
      }

      try {
        const scanned = await scanDirectoryFrozen(cat.id, rootAbs, cat.fileFilter, PREVIEW_MAX_DEPTH, this.fsOps);
        byCategory.set(cat.id, {
          categoryId: cat.id,
          rootPath: rootAbs,
          targets: Object.freeze([...scanned.targets]),
          directories: Object.freeze([...scanned.directories]),
          sampleFiles: Object.freeze([...scanned.samples])
        });
        results.push({
          id: cat.id,
          name: cat.name,
          location: rootAbs,
          description: cat.description,
          risk: cat.risk,
          fileCount: scanned.targets.length,
          reclaimableBytes: scanned.totalBytes,
          sampleFiles: scanned.samples,
          accessible: true,
          error: null
        });
      } catch (err) {
        results.push({
          id: cat.id,
          name: cat.name,
          location: rootAbs,
          description: cat.description,
          risk: cat.risk,
          fileCount: 0,
          reclaimableBytes: 0,
          sampleFiles: [],
          accessible: false,
          error: err instanceof Error ? err.message : String(err)
        });
      }
    }

    this.scans.set(scanId, { scanId, scannedAt, byCategory });
    this.pruneMap(this.scans, MAX_CACHED_SCANS);

    return {
      scanId,
      scannedAt,
      totalReclaimableBytes: results.reduce((acc, r) => acc + r.reclaimableBytes, 0),
      totalFiles: results.reduce((acc, r) => acc + r.fileCount, 0),
      categories: results
    };
  }

  /**
   * Congela um plano imutável a partir dos itens efetivamente presentes na prévia (`scanId`).
   * Quando `scanId` não é informado, executa uma varredura de prévia primeiro e nunca exclui arquivos.
   */
  async preparePlan(req: {
    scanId?: string;
    categories: readonly CleanupCategoryId[];
  }): Promise<CleanupExecutionPlanPreview> {
    const uniqueCategories = Array.from(new Set(req.categories));
    if (uniqueCategories.length === 0) {
      throw new Error('CLEANUP_EMPTY_SELECTION: Selecione ao menos uma categoria para preparar a prévia.');
    }

    let resolvedScanId = req.scanId;
    if (!resolvedScanId) {
      const freshScan = await this.scan();
      resolvedScanId = freshScan.scanId;
    }

    const scanSnapshot = this.scans.get(resolvedScanId);
    if (!scanSnapshot) {
      throw new Error('CLEANUP_SCAN_NOT_FOUND: Prévia não encontrada ou expirada. Execute uma nova varredura.');
    }

    const targets: FrozenPlanTarget[] = [];
    const directories: FrozenPlanDirectory[] = [];
    const sampleFiles: CleanupFileSample[] = [];
    const seenPaths = new Set<string>();
    const seenDirs = new Set<string>();
    const rootsByCategory = new Map<CleanupCategoryId, string>();

    for (const catId of uniqueCategories) {
      const catSnap = scanSnapshot.byCategory.get(catId);
      if (!catSnap) continue;
      rootsByCategory.set(catId, catSnap.rootPath);
      for (const target of catSnap.targets) {
        const key = target.fullPath.toLowerCase();
        if (seenPaths.has(key)) continue;
        seenPaths.add(key);
        targets.push(Object.freeze({ ...target }));
        if (sampleFiles.length < 30) {
          sampleFiles.push({ name: target.fileName, path: target.fullPath, sizeBytes: target.expectedBytes });
        }
      }
      for (const dir of catSnap.directories) {
        const key = dir.fullPath.toLowerCase();
        if (seenDirs.has(key)) continue;
        seenDirs.add(key);
        directories.push(Object.freeze({ ...dir }));
      }
    }

    // Pastas mais profundas primeiro: só serão removidas se ficarem comprovadamente vazias
    directories.sort((a, b) => b.depth - a.depth);

    const totalBytes = targets.reduce((acc, t) => acc + t.expectedReclaimableBytes, 0);
    const planId = `clean-plan-${Date.now()}-${crypto.randomBytes(4).toString('hex')}`;
    const createdAt = Date.now();

    const frozenPlan: FrozenCleanupPlan = {
      planId,
      scanId: resolvedScanId,
      createdAt,
      categories: Object.freeze([...uniqueCategories]),
      rootsByCategory,
      targets: Object.freeze(targets),
      directories: Object.freeze(directories),
      totalBytes,
      sampleFiles: Object.freeze(sampleFiles),
      executed: false
    };

    this.plans.set(planId, frozenPlan);
    this.pruneMap(this.plans, MAX_CACHED_PLANS);

    return this.toPlanPreview(frozenPlan);
  }

  getPlanPreview(planId: string): CleanupExecutionPlanPreview | null {
    const plan = this.plans.get(planId);
    if (!plan || plan.executed) return null;
    return this.toPlanPreview(plan);
  }

  /**
   * Executa exclusivamente os itens congelados no plano imutável `planId` após confirmação explícita.
   * Reutiliza o executor seguro anti-TOCTOU do Deep Clean e nunca apaga árvores recursivamente.
   */
  async executePlan(planId: string, confirmed: true): Promise<CleanupExecuteReport> {
    if (confirmed !== true) {
      throw new Error('CONFIRMATION_REQUIRED: Confirmação explícita obrigatória para executar o plano.');
    }

    const plan = this.plans.get(planId);
    if (!plan) {
      throw new Error('CLEANUP_PLAN_NOT_FOUND: Plano de limpeza não encontrado ou expirado. Gere uma nova prévia.');
    }
    if (plan.executed) {
      throw new Error('CLEANUP_PLAN_ALREADY_EXECUTED: Este plano de limpeza já foi executado. Gere uma nova prévia.');
    }

    // Revalida todas as raízes do plano imediatamente antes de excluir qualquer arquivo
    for (const [catId, frozenRoot] of plan.rootsByCategory.entries()) {
      const spec = this.categories.find((c) => c.id === catId);
      const currentRaw = spec?.resolveDir()?.trim() ?? null;
      if (!currentRaw) {
        throw new Error(`TEMP_ROOT_CHANGED: A pasta raiz da categoria ${catId} não está mais disponível. Gere uma nova prévia.`);
      }
      const driveMatch = currentRaw.match(/^([A-Za-z]:)(?:[\\/]|$)/);
      const volMeta =
        driveMatch?.[1] && this.volumeResolver
          ? await this.volumeResolver(driveMatch[1].toUpperCase()).catch(() => null)
          : null;
      const recheck = validateCleanupRootPath(currentRaw, volMeta);
      if (!recheck.allowed) {
        throw new Error(`TEMP_ROOT_BLOCKED: ${recheck.reason ?? 'Raiz TEMP bloqueada na conferência pré-exclusão.'}`);
      }
      const currentAbs = stripExtendedPrefix(resolve(currentRaw));
      if (currentAbs.toLowerCase() !== frozenRoot.toLowerCase()) {
        throw new Error(
          `TEMP_ROOT_CHANGED: A pasta TEMP foi alterada depois da revisão (${frozenRoot} -> ${currentAbs}). Nenhum arquivo foi removido; gere uma nova prévia.`
        );
      }
    }

    plan.executed = true;

    let deletedFiles = 0;
    let deletedDirectories = 0;
    let skippedFiles = 0;
    let reclaimedBytes = 0;
    const errors: string[] = [];

    for (const target of plan.targets) {
      const res = await executeFrozenTarget(plan.planId, target, {
        useQuarantine: false,
        fsOps: this.fsOps
      });
      if (res.status === 'deleted') {
        deletedFiles += 1;
        reclaimedBytes += res.reclaimedBytes;
      } else if (res.status === 'failed') {
        skippedFiles += 1;
        errors.push(`${target.relativePath}: ${res.message}`);
      } else {
        skippedFiles += 1;
      }
    }

    for (const dir of plan.directories) {
      const dirRes = await executeFrozenEmptyDirectory(dir, this.fsOps);
      if (dirRes.status === 'deleted') {
        deletedDirectories += 1;
      } else if (dirRes.status === 'failed') {
        errors.push(`${dir.relativePath}: ${dirRes.message}`);
      }
    }

    this.logger?.info(
      'cleanup',
      `Limpeza assistida concluída (plano ${plan.planId}): ${deletedFiles} arquivos e ${deletedDirectories} pasta(s) vazia(s) removidos (${reclaimedBytes} bytes), ${skippedFiles} ignorados.`
    );

    return {
      planId: plan.planId,
      executedAt: Date.now(),
      deletedFiles,
      deletedDirectories,
      skippedFiles,
      reclaimedBytes,
      errors,
      confirmationRequired: false
    };
  }

  /**
   * Ponto de entrada compatível:
   * - Se receber `{ planId, confirmed: true }`, executa o plano congelado.
   * - Se receber apenas categorias (sem plano confirmado), NÃO exclui nada: prepara a prévia
   *   e retorna `confirmationRequired: true` com o `pendingPlan` para confirmação explícita.
   */
  async execute(
    input: { planId: string; confirmed: true } | readonly CleanupCategoryId[]
  ): Promise<CleanupExecuteReport> {
    if (Array.isArray(input)) {
      const pendingPlan = await this.preparePlan({ categories: input });
      return {
        planId: pendingPlan.planId,
        executedAt: Date.now(),
        deletedFiles: 0,
        deletedDirectories: 0,
        skippedFiles: 0,
        reclaimedBytes: 0,
        errors: [],
        confirmationRequired: true,
        pendingPlan
      };
    }

    const planReq = input as { planId: string; confirmed: true };
    return this.executePlan(planReq.planId, planReq.confirmed);
  }

  private toPlanPreview(plan: FrozenCleanupPlan): CleanupExecutionPlanPreview {
    return {
      planId: plan.planId,
      scanId: plan.scanId,
      createdAt: plan.createdAt,
      categories: [...plan.categories],
      fileCount: plan.targets.length,
      directoryCount: plan.directories.length,
      totalBytes: plan.totalBytes,
      sampleFiles: [...plan.sampleFiles],
      requiresConfirmation: true
    };
  }

  private pruneMap<T>(map: Map<string, T>, maxEntries: number): void {
    while (map.size > maxEntries) {
      const oldestKey = map.keys().next().value;
      if (oldestKey !== undefined) {
        map.delete(oldestKey);
      } else {
        break;
      }
    }
  }
}

async function scanDirectoryFrozen(
  categoryId: CleanupCategoryId,
  rootAbs: string,
  fileFilter?: (name: string) => boolean,
  maxDepth = PREVIEW_MAX_DEPTH,
  fsOps?: ExecutionFsOps
): Promise<{
  targets: FrozenPlanTarget[];
  directories: FrozenPlanDirectory[];
  totalBytes: number;
  samples: CleanupFileSample[];
}> {
  const lstatFn = fsOps?.lstat ?? ((p: string) => lstat(p, { bigint: true }));
  const cleanRoot = stripExtendedPrefix(resolve(rootAbs));
  const rootVol = path.parse(cleanRoot).root.toUpperCase();

  const rootStat = await lstatFn(toExtendedWindowsPath(cleanRoot));
  if (rootStat.isSymbolicLink() || !rootStat.isDirectory()) {
    throw new Error('Diretório raiz inválido ou convertido em ponto de reanálise.');
  }
  const rootDev = rootStat.dev;

  const targets: FrozenPlanTarget[] = [];
  const directories: FrozenPlanDirectory[] = [];
  const samples: CleanupFileSample[] = [];
  let totalBytes = 0;

  async function walk(currentDir: string, depth: number): Promise<void> {
    const entries = await readdir(toExtendedWindowsPath(currentDir), { withFileTypes: true });
    for (const entry of entries) {
      if (depth === 0 && fileFilter && !fileFilter(entry.name)) continue;
      // Defesa em profundidade: nunca toca pastas/arquivos temporários do próprio CoreShift
      if (
        depth === 0 &&
        (categoryId === 'user-temp' || categoryId === 'windows-temp') &&
        /^coreshift(?:$|-)/i.test(entry.name)
      ) {
        continue;
      }

      const full = stripExtendedPrefix(resolve(currentDir, entry.name));
      if (isForbiddenRootPath(full) || !isPathInsideRoot(cleanRoot, full)) continue;
      if (path.parse(full).root.toUpperCase() !== rootVol) continue;

      try {
        const lst = await lstatFn(toExtendedWindowsPath(full));
        // Nunca segue links simbólicos, junções ou pontos de reanálise
        if (lst.isSymbolicLink()) continue;
        // Rejeita pontos de montagem entre volumes diferentes
        if (rootDev > 0n && lst.dev > 0n && lst.dev !== rootDev) continue;

        const rel = relative(cleanRoot, full);
        if (lst.isFile()) {
          // Hard links (nlink > 1) não são incluídos como remoção segura
          if (lst.nlink > 1n) continue;

          const sizeBytes = Number(lst.size);
          const candidateId = crypto
            .createHash('sha1')
            .update(`${categoryId}|${full.toLowerCase()}|${lst.dev}|${lst.ino}`)
            .digest('hex')
            .slice(0, 20);

          targets.push({
            candidateId,
            ruleId: `assisted-${categoryId}`,
            category: 'windows-temp',
            risk: 'safe',
            rootAbs: cleanRoot,
            fullPath: full,
            relativePath: rel,
            fileName: entry.name,
            expectedBytes: sizeBytes,
            expectedReclaimableBytes: sizeBytes,
            expectedMtimeMs: Number(lst.mtimeMs),
            expectedDev: lst.dev,
            expectedIno: lst.ino,
            recoveryMode: 'irreversible-confirm-required'
          });
          totalBytes += sizeBytes;

          if (samples.length < 15) {
            samples.push({ name: entry.name, path: full, sizeBytes });
          }
        } else if (lst.isDirectory() && depth < maxDepth) {
          const dirId = crypto
            .createHash('sha1')
            .update(`dir|${categoryId}|${full.toLowerCase()}|${lst.dev}|${lst.ino}`)
            .digest('hex')
            .slice(0, 20);

          directories.push({
            dirId,
            rootAbs: cleanRoot,
            fullPath: full,
            relativePath: rel,
            depth: depth + 1,
            expectedDev: lst.dev,
            expectedIno: lst.ino
          });

          await walk(full, depth + 1);
        }
      } catch {
        // ignora itens sem permissão, em uso ou inacessíveis
      }
    }
  }

  await walk(cleanRoot, 0);
  return { targets, directories, totalBytes, samples };
}
