import { createHash } from 'node:crypto';
import { createReadStream } from 'node:fs';
import { open } from 'node:fs/promises';

export const PRE_HASH_CHUNK_BYTES = 4096;

/**
 * Estágio 2 do pipeline de conteúdo: lê 4 KB do início e 4 KB do fim do arquivo
 * para descartar rapidamente candidatos diferentes sem ler o arquivo inteiro.
 */
export async function computePartialHash(filePath: string, sizeBytes: number): Promise<string> {
  const fh = await open(filePath, 'r');
  try {
    const hash = createHash('sha256');
    const headLen = Math.min(PRE_HASH_CHUNK_BYTES, sizeBytes);
    if (headLen > 0) {
      const headBuf = Buffer.allocUnsafe(headLen);
      const { bytesRead } = await fh.read(headBuf, 0, headLen, 0);
      hash.update(headBuf.subarray(0, bytesRead));
    }
    if (sizeBytes > PRE_HASH_CHUNK_BYTES) {
      const tailLen = Math.min(PRE_HASH_CHUNK_BYTES, sizeBytes - PRE_HASH_CHUNK_BYTES);
      const tailPos = Math.max(PRE_HASH_CHUNK_BYTES, sizeBytes - tailLen);
      const tailBuf = Buffer.allocUnsafe(tailLen);
      const { bytesRead } = await fh.read(tailBuf, 0, tailLen, tailPos);
      hash.update(tailBuf.subarray(0, bytesRead));
    }
    return hash.digest('hex');
  } finally {
    await fh.close();
  }
}

/**
 * Estágio 3 do pipeline de conteúdo: calcula SHA-256 completo em streaming com cancelamento.
 */
export function computeFullHash(filePath: string, signal?: AbortSignal): Promise<string> {
  return new Promise((resolve, reject) => {
    if (signal?.aborted) {
      reject(new Error('ABORTED'));
      return;
    }
    const hash = createHash('sha256');
    const stream = createReadStream(filePath, { highWaterMark: 128 * 1024 });
    const onAbort = () => {
      stream.destroy(new Error('ABORTED'));
    };
    signal?.addEventListener('abort', onAbort, { once: true });
    stream.on('data', (chunk) => hash.update(chunk));
    stream.on('error', (err) => {
      signal?.removeEventListener('abort', onAbort);
      reject(err);
    });
    stream.on('end', () => {
      signal?.removeEventListener('abort', onAbort);
      resolve(hash.digest('hex'));
    });
  });
}

export interface ContentHashCandidate {
  path: string;
  sizeBytes: number;
}

export interface ContentDuplicateCluster<T extends ContentHashCandidate> {
  hash: string;
  sizeBytes: number;
  wastedBytes: number;
  files: T[];
}

/**
 * Motor compartilhado de duplicados por conteúdo (tamanho -> pré-hash 4 KB -> SHA-256 completo).
 * Reaproveitado pelo módulo `duplicates` e pela Análise de armazenamento (`storage-analyzer.ts`).
 */
export async function findContentDuplicateGroups<T extends ContentHashCandidate>(
  candidates: readonly T[],
  options?: {
    signal?: AbortSignal;
    maxGroups?: number;
    onFileHashed?: () => void;
    onInaccessible?: () => void;
  }
): Promise<ContentDuplicateCluster<T>[]> {
  const signal = options?.signal;
  const maxGroups = options?.maxGroups ?? Number.POSITIVE_INFINITY;

  const bySize = new Map<number, T[]>();
  for (const item of candidates) {
    const list = bySize.get(item.sizeBytes);
    if (list) list.push(item);
    else bySize.set(item.sizeBytes, [item]);
  }

  const groups: ContentDuplicateCluster<T>[] = [];
  for (const [sizeBytes, sameSizeFiles] of bySize.entries()) {
    if (signal?.aborted || groups.length >= maxGroups) break;
    if (sameSizeFiles.length < 2) continue;

    // Estágio 2: pré-hash parcial
    const byPreHash = new Map<string, T[]>();
    for (const f of sameSizeFiles) {
      if (signal?.aborted) break;
      try {
        const pre = await computePartialHash(f.path, sizeBytes);
        const list = byPreHash.get(pre);
        if (list) list.push(f);
        else byPreHash.set(pre, [f]);
      } catch {
        options?.onInaccessible?.();
      }
    }

    // Estágio 3: hash SHA-256 completo apenas para sobreviventes do pré-hash
    for (const preSurvivors of byPreHash.values()) {
      if (signal?.aborted || preSurvivors.length < 2 || groups.length >= maxGroups) continue;
      const byFullHash = new Map<string, T[]>();
      for (const f of preSurvivors) {
        if (signal?.aborted) break;
        try {
          const full = await computeFullHash(f.path, signal);
          options?.onFileHashed?.();
          const list = byFullHash.get(full);
          if (list) list.push(f);
          else byFullHash.set(full, [f]);
        } catch {
          if (!signal?.aborted) options?.onInaccessible?.();
        }
      }

      for (const [hash, dupFiles] of byFullHash.entries()) {
        if (dupFiles.length < 2 || groups.length >= maxGroups) continue;
        const wastedBytes = sizeBytes * (dupFiles.length - 1);
        groups.push({ hash, sizeBytes, wastedBytes, files: dupFiles });
      }
    }
  }

  groups.sort((a, b) => b.wastedBytes - a.wastedBytes);
  return groups;
}
