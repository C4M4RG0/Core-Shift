import { readdir, rmdir, unlink } from 'node:fs/promises';
import path from 'node:path';
import type {
  DeepCleanCategoryId,
  DeepCleanExecutionItemResult,
  DeepCleanRecoveryMode,
  DeepCleanRisk
} from '@shared/types/deep-clean';
import type { EnumeratorFsAdapter } from './enumerator';
import { isForbiddenRootPath, isPathInsideRoot, stripExtendedPrefix, toExtendedWindowsPath } from './path-expander';
import type { QuarantineManager } from './quarantine-manager';

export interface FrozenPlanTarget {
  candidateId: string;
  ruleId: string;
  category: DeepCleanCategoryId;
  risk: DeepCleanRisk;
  rootAbs: string;
  fullPath: string;
  relativePath: string;
  fileName: string;
  expectedBytes: number;
  expectedReclaimableBytes: number;
  expectedMtimeMs: number;
  expectedDev: bigint;
  expectedIno: bigint;
  expectedVolumeId?: string;
  expectedVolumeLetter?: string;
  recoveryMode: DeepCleanRecoveryMode;
}

export interface FrozenPlanDirectory {
  dirId: string;
  rootAbs: string;
  fullPath: string;
  relativePath: string;
  depth: number;
  expectedDev: bigint;
  expectedIno: bigint;
}

export interface ExecutionFsOps {
  lstat: EnumeratorFsAdapter['lstat'];
  unlink: (p: string) => Promise<void>;
  readdir?: (p: string) => Promise<string[]>;
  rmdir?: (p: string) => Promise<void>;
}

export const defaultExecutionFsOps: ExecutionFsOps = {
  lstat: async (p) => {
    const { lstat } = await import('node:fs/promises');
    return lstat(p, { bigint: true });
  },
  unlink: (p) => unlink(p),
  readdir: (p) => readdir(p),
  rmdir: (p) => rmdir(p)
};

/**
 * Revalida toda a cadeia de diretórios de `rootAbs` até o pai de `targetAbs`
 * garantindo que nenhum segmento foi trocado por symlink, junção ou ponto de reanálise (anti-TOCTOU).
 */
export async function validateDirectoryChainNoReparse(
  rootAbs: string,
  targetAbs: string,
  lstatFn: EnumeratorFsAdapter['lstat']
): Promise<{ ok: boolean; reason?: string }> {
  const cleanRoot = stripExtendedPrefix(path.resolve(rootAbs));
  const cleanTarget = stripExtendedPrefix(path.resolve(targetAbs));

  if (isForbiddenRootPath(cleanRoot) || isForbiddenRootPath(cleanTarget)) {
    return { ok: false, reason: 'Caminho proibido pela política de segurança.' };
  }
  if (!isPathInsideRoot(cleanRoot, cleanTarget)) {
    return { ok: false, reason: 'Arquivo fora da raiz autorizada.' };
  }
  const rootVol = path.parse(cleanRoot).root.toUpperCase();
  const targetVol = path.parse(cleanTarget).root.toUpperCase();
  if (rootVol !== targetVol) {
    return { ok: false, reason: 'Alvo em volume diferente da raiz autorizada.' };
  }

  const rel = path.relative(cleanRoot, path.dirname(cleanTarget));
  const segments = rel ? rel.split(path.sep).filter(Boolean) : [];

  let cursor = cleanRoot;
  let rootDev = 0n;
  // Verifica a própria raiz
  try {
    const stRoot = await lstatFn(toExtendedWindowsPath(cursor));
    if (stRoot.isSymbolicLink() || !stRoot.isDirectory()) {
      return { ok: false, reason: 'Raiz autorizada alterada ou convertida em ponto de reanálise.' };
    }
    rootDev = stRoot.dev;
  } catch {
    return { ok: false, reason: 'Raiz autorizada inacessível no momento da execução.' };
  }

  // Verifica cada subdiretório intermediário
  for (const seg of segments) {
    cursor = path.join(cursor, seg);
    try {
      const st = await lstatFn(toExtendedWindowsPath(cursor));
      if (st.isSymbolicLink() || !st.isDirectory()) {
        return { ok: false, reason: `Subdiretório "${seg}" convertido em ponto de reanálise/symlink.` };
      }
      if (rootDev > 0n && st.dev > 0n && st.dev !== rootDev) {
        return { ok: false, reason: `Subdiretório "${seg}" aponta para volume diferente (ponto de montagem).` };
      }
    } catch {
      return { ok: false, reason: `Subdiretório "${seg}" inacessível ou removido.` };
    }
  }

  return { ok: true };
}

/**
 * Executa a ação confirmada em um único alvo congelado após revalidação anti-TOCTOU completa.
 */
export async function executeFrozenTarget(
  planId: string,
  target: FrozenPlanTarget,
  opts: {
    useQuarantine: boolean;
    quarantine?: QuarantineManager;
    fsOps?: ExecutionFsOps;
  }
): Promise<DeepCleanExecutionItemResult> {
  const fsOps = opts.fsOps ?? defaultExecutionFsOps;
  const base: Omit<DeepCleanExecutionItemResult, 'status' | 'reclaimedBytes' | 'quarantinedBytes' | 'quarantineId' | 'message'> = {
    candidateId: target.candidateId,
    ruleId: target.ruleId,
    fileName: target.fileName,
    relativePath: target.relativePath
  };

  // 1. Revalidação da cadeia de diretórios e contenção na raiz
  const chainCheck = await validateDirectoryChainNoReparse(target.rootAbs, target.fullPath, fsOps.lstat);
  if (!chainCheck.ok) {
    return {
      ...base,
      status: 'skipped-reparse',
      reclaimedBytes: 0,
      quarantinedBytes: 0,
      quarantineId: null,
      message: chainCheck.reason ?? 'Cadeia de diretórios inválida.'
    };
  }

  // 2. Revalidação da identidade do arquivo alvo via lstat
  let currentStat;
  try {
    currentStat = await fsOps.lstat(toExtendedWindowsPath(target.fullPath));
  } catch (err) {
    const code = (err as NodeJS.ErrnoException)?.code;
    if (code === 'ENOENT') {
      return {
        ...base,
        status: 'skipped-not-found',
        reclaimedBytes: 0,
        quarantinedBytes: 0,
        quarantineId: null,
        message: 'Arquivo já não existia no momento da execução.'
      };
    }
    return {
      ...base,
      status: 'skipped-in-use',
      reclaimedBytes: 0,
      quarantinedBytes: 0,
      quarantineId: null,
      message: `Arquivo inacessível no momento da execução (${code ?? 'erro'}).`
    };
  }

  if (currentStat.isSymbolicLink() || !currentStat.isFile()) {
    return {
      ...base,
      status: 'skipped-reparse',
      reclaimedBytes: 0,
      quarantinedBytes: 0,
      quarantineId: null,
      message: 'Alvo convertido em link simbólico ou não é mais um arquivo comum.'
    };
  }

  // 3. Detecta substituição, mudança de volume ou modificação entre prévia e execução
  const sizeChanged = Number(currentStat.size) !== target.expectedBytes;
  const mtimeChanged = Math.abs(Number(currentStat.mtimeMs) - target.expectedMtimeMs) > 2;
  const devChanged = target.expectedDev > 0n && currentStat.dev > 0n && currentStat.dev !== target.expectedDev;
  const inodeChanged =
    target.expectedIno > 0n && currentStat.ino > 0n && currentStat.ino !== target.expectedIno;

  if (sizeChanged || mtimeChanged || devChanged || inodeChanged) {
    return {
      ...base,
      status: 'skipped-changed',
      reclaimedBytes: 0,
      quarantinedBytes: 0,
      quarantineId: null,
      message: devChanged
        ? 'Volume do arquivo alterado após a prévia; ignorado por segurança.'
        : 'Arquivo modificado ou substituído após a prévia; ignorado por segurança.'
    };
  }

  // 4. Quarentena ou exclusão definitiva
  const shouldQuarantine = opts.useQuarantine && Boolean(opts.quarantine);
  try {
    if (shouldQuarantine && opts.quarantine) {
      const qItem = await opts.quarantine.quarantineFile({
        planId,
        ruleId: target.ruleId,
        originalPath: target.fullPath,
        fileName: target.fileName,
        sizeBytes: target.expectedBytes
      });
      return {
        ...base,
        status: 'quarantined',
        reclaimedBytes: 0,
        quarantinedBytes: target.expectedBytes,
        quarantineId: qItem.id,
        message: 'Movido para quarentena com integridade SHA-256.'
      };
    }

    await fsOps.unlink(toExtendedWindowsPath(target.fullPath));
    return {
      ...base,
      status: 'deleted',
      reclaimedBytes: target.expectedReclaimableBytes,
      quarantinedBytes: 0,
      quarantineId: null,
      message: 'Excluído com sucesso.'
    };
  } catch (err) {
    const code = (err as NodeJS.ErrnoException)?.code;
    if (code === 'EBUSY' || code === 'EACCES' || code === 'EPERM') {
      return {
        ...base,
        status: 'skipped-in-use',
        reclaimedBytes: 0,
        quarantinedBytes: 0,
        quarantineId: null,
        message: `Arquivo em uso ou sem permissão (${code}); preservado.`
      };
    }
    if (code === 'ENOSPC') {
      return {
        ...base,
        status: 'failed',
        reclaimedBytes: 0,
        quarantinedBytes: 0,
        quarantineId: null,
        message: 'Espaço em disco insuficiente (ENOSPC) para concluir a operação; arquivo original preservado.'
      };
    }
    return {
      ...base,
      status: 'failed',
      reclaimedBytes: 0,
      quarantinedBytes: 0,
      quarantineId: null,
      message: err instanceof Error ? err.message : String(err)
    };
  }
}

export type EmptyDirRemovalStatus =
  | 'deleted'
  | 'skipped-not-empty'
  | 'skipped-reparse'
  | 'skipped-changed'
  | 'skipped-not-found'
  | 'skipped-in-use'
  | 'failed';

export interface EmptyDirRemovalResult {
  dirId: string;
  relativePath: string;
  status: EmptyDirRemovalStatus;
  message: string;
}

/**
 * Remove uma pasta prevista no plano SOMENTE se:
 * 1. Toda a cadeia até a raiz continuar livre de symlinks/junções/pontos de montagem;
 * 2. A própria pasta continuar sendo um diretório comum com mesmo volume/inode;
 * 3. A pasta estiver comprovadamente vazia (nunca usa remoção recursiva).
 */
export async function executeFrozenEmptyDirectory(
  dir: FrozenPlanDirectory,
  fsOps?: ExecutionFsOps
): Promise<EmptyDirRemovalResult> {
  const ops = fsOps ?? defaultExecutionFsOps;
  const readdirFn = ops.readdir ?? defaultExecutionFsOps.readdir!;
  const rmdirFn = ops.rmdir ?? defaultExecutionFsOps.rmdir!;

  const chainCheck = await validateDirectoryChainNoReparse(dir.rootAbs, dir.fullPath, ops.lstat);
  if (!chainCheck.ok) {
    return {
      dirId: dir.dirId,
      relativePath: dir.relativePath,
      status: 'skipped-reparse',
      message: chainCheck.reason ?? 'Cadeia de diretórios inválida.'
    };
  }

  let st;
  try {
    st = await ops.lstat(toExtendedWindowsPath(dir.fullPath));
  } catch (err) {
    const code = (err as NodeJS.ErrnoException)?.code;
    if (code === 'ENOENT') {
      return {
        dirId: dir.dirId,
        relativePath: dir.relativePath,
        status: 'skipped-not-found',
        message: 'Pasta já não existia no momento da execução.'
      };
    }
    return {
      dirId: dir.dirId,
      relativePath: dir.relativePath,
      status: 'skipped-in-use',
      message: `Pasta inacessível no momento da execução (${code ?? 'erro'}).`
    };
  }

  if (st.isSymbolicLink() || !st.isDirectory()) {
    return {
      dirId: dir.dirId,
      relativePath: dir.relativePath,
      status: 'skipped-reparse',
      message: 'Pasta convertida em link simbólico/junção ou não é mais um diretório comum.'
    };
  }

  const devChanged = dir.expectedDev > 0n && st.dev > 0n && st.dev !== dir.expectedDev;
  const inoChanged = dir.expectedIno > 0n && st.ino > 0n && st.ino !== dir.expectedIno;
  if (devChanged || inoChanged) {
    return {
      dirId: dir.dirId,
      relativePath: dir.relativePath,
      status: 'skipped-changed',
      message: 'Pasta substituída ou volume alterado após a prévia; preservada.'
    };
  }

  try {
    const entries = await readdirFn(toExtendedWindowsPath(dir.fullPath));
    if (entries.length > 0) {
      return {
        dirId: dir.dirId,
        relativePath: dir.relativePath,
        status: 'skipped-not-empty',
        message: 'Pasta contém itens fora da prévia, novos ou preservados; mantida intacta.'
      };
    }
  } catch (err) {
    const code = (err as NodeJS.ErrnoException)?.code;
    return {
      dirId: dir.dirId,
      relativePath: dir.relativePath,
      status: 'skipped-in-use',
      message: `Não foi possível verificar conteúdo da pasta (${code ?? 'erro'}); mantida intacta.`
    };
  }

  try {
    await rmdirFn(toExtendedWindowsPath(dir.fullPath));
    return {
      dirId: dir.dirId,
      relativePath: dir.relativePath,
      status: 'deleted',
      message: 'Pasta vazia prevista removida com sucesso.'
    };
  } catch (err) {
    const code = (err as NodeJS.ErrnoException)?.code;
    if (code === 'ENOTEMPTY' || code === 'EEXIST') {
      return {
        dirId: dir.dirId,
        relativePath: dir.relativePath,
        status: 'skipped-not-empty',
        message: 'Pasta não estava vazia no momento da remoção; mantida intacta.'
      };
    }
    if (code === 'ENOENT') {
      return {
        dirId: dir.dirId,
        relativePath: dir.relativePath,
        status: 'skipped-not-found',
        message: 'Pasta já havia sido removida.'
      };
    }
    if (code === 'EBUSY' || code === 'EACCES' || code === 'EPERM') {
      return {
        dirId: dir.dirId,
        relativePath: dir.relativePath,
        status: 'skipped-in-use',
        message: `Pasta em uso ou sem permissão (${code}); preservada.`
      };
    }
    return {
      dirId: dir.dirId,
      relativePath: dir.relativePath,
      status: 'failed',
      message: err instanceof Error ? err.message : String(err)
    };
  }
}
