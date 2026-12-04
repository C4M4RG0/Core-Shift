import { lstat, readdir, rm, unlink } from 'node:fs/promises';
import { join, relative, resolve } from 'node:path';
import type { AppLogger } from '@core/storage/logger';
import type {
  CleanupCategoryId,
  CleanupCategoryScan,
  CleanupExecuteReport,
  CleanupFileSample,
  CleanupScanReport
} from '@shared/types/management';

interface CategorySpec {
  id: CleanupCategoryId;
  name: string;
  description: string;
  risk: string;
  resolveDir: () => string | null;
  fileFilter?: (name: string) => boolean;
}

export class CleanupManager {
  private readonly categories: CategorySpec[];

  constructor(
    private readonly logger?: AppLogger,
    customDirs?: Partial<Record<CleanupCategoryId, string>>
  ) {
    const localAppData = process.env.LOCALAPPDATA ?? '';
    const tempDir = process.env.TEMP || (localAppData ? join(localAppData, 'Temp') : '');
    const sysRoot = process.env.SystemRoot || process.env.windir || 'C:\\Windows';
    const winTempDir = join(sysRoot, 'Temp');

    this.categories = [
      {
        id: 'user-temp',
        name: 'Arquivos temporários do usuário (%TEMP%)',
        description: 'Arquivos temporários criados por instaladores e aplicativos do usuário atual.',
        risk: 'Baixo. Arquivos atualmente em uso, sem permissão e links simbólicos/junções são ignorados; documentos pessoais nunca são tocados.',
        resolveDir: () => customDirs?.['user-temp'] ?? (tempDir || null)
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
    const results: CleanupCategoryScan[] = [];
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

      try {
        const { fileCount, totalBytes, samples } = await scanDirectorySafe(dir, cat.fileFilter, 0, 2);
        results.push({
          id: cat.id,
          name: cat.name,
          location: dir,
          description: cat.description,
          risk: cat.risk,
          fileCount,
          reclaimableBytes: totalBytes,
          sampleFiles: samples,
          accessible: true,
          error: null
        });
      } catch (err) {
        results.push({
          id: cat.id,
          name: cat.name,
          location: dir,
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

    return {
      scannedAt: Date.now(),
      totalReclaimableBytes: results.reduce((acc, r) => acc + r.reclaimableBytes, 0),
      totalFiles: results.reduce((acc, r) => acc + r.fileCount, 0),
      categories: results
    };
  }

  async execute(categoryIds: readonly CleanupCategoryId[]): Promise<CleanupExecuteReport> {
    let deletedFiles = 0;
    let skippedFiles = 0;
    let reclaimedBytes = 0;
    const errors: string[] = [];

    for (const id of new Set(categoryIds)) {
      const cat = this.categories.find((c) => c.id === id);
      if (!cat) continue;
      const dir = cat.resolveDir();
      if (!dir) continue;
      const rootAbs = resolve(dir);

      try {
        const entries = await readdir(rootAbs, { withFileTypes: true });
        for (const entry of entries) {
          if (cat.fileFilter && !cat.fileFilter(entry.name)) continue;
          const targetAbs = resolve(rootAbs, entry.name);
          // Garantia estrita de contenção dentro do diretório permitido
          const rel = relative(rootAbs, targetAbs);
          if (rel.startsWith('..') || resolve(rootAbs, rel) !== targetAbs) continue;

          try {
            // Revalida via lstat e ignora pontos de reanálise (links simbólicos e junções)
            const lst = await lstat(targetAbs);
            if (lst.isSymbolicLink()) {
              skippedFiles += 1;
              continue;
            }
            if (lst.isDirectory()) {
              const { fileCount, totalBytes } = await scanDirectorySafe(targetAbs, undefined, 0, 2);
              await rm(targetAbs, { recursive: true, force: false });
              deletedFiles += Math.max(1, fileCount);
              reclaimedBytes += totalBytes;
            } else if (lst.isFile()) {
              await unlink(targetAbs);
              deletedFiles += 1;
              reclaimedBytes += lst.size;
            }
          } catch {
            // Arquivos em uso ou sem permissão são ignorados com segurança
            skippedFiles += 1;
          }
        }
      } catch (err) {
        errors.push(`${cat.name}: ${err instanceof Error ? err.message : String(err)}`);
      }
    }

    this.logger?.info('cleanup', `Limpeza assistida concluída: ${deletedFiles} arquivos removidos (${reclaimedBytes} bytes)`);
    return {
      executedAt: Date.now(),
      deletedFiles,
      skippedFiles,
      reclaimedBytes,
      errors
    };
  }
}

async function scanDirectorySafe(
  dir: string,
  filter?: (name: string) => boolean,
  depth = 0,
  maxDepth = 2
): Promise<{ fileCount: number; totalBytes: number; samples: CleanupFileSample[] }> {
  let fileCount = 0;
  let totalBytes = 0;
  const samples: CleanupFileSample[] = [];

  const entries = await readdir(dir, { withFileTypes: true });
  for (const entry of entries) {
    if (depth === 0 && filter && !filter(entry.name)) continue;
    const full = join(dir, entry.name);
    try {
      const lst = await lstat(full);
      // Nunca segue links simbólicos ou junções (pontos de reanálise)
      if (lst.isSymbolicLink()) continue;
      if (lst.isFile()) {
        fileCount += 1;
        totalBytes += lst.size;
        if (samples.length < 15) {
          samples.push({ name: entry.name, path: full, sizeBytes: lst.size });
        }
      } else if (lst.isDirectory() && depth < maxDepth) {
        const sub = await scanDirectorySafe(full, undefined, depth + 1, maxDepth);
        fileCount += sub.fileCount;
        totalBytes += sub.totalBytes;
        for (const s of sub.samples) {
          if (samples.length < 15) samples.push(s);
        }
      }
    } catch {
      // ignora itens sem permissão ou bloqueados
    }
  }

  return { fileCount, totalBytes, samples };
}
