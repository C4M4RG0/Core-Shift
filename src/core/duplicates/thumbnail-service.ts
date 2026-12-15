import { resolve } from 'node:path';

export const MAX_THUMB_CACHE_ITEMS = 120;
export const MAX_THUMB_BYTES = 512 * 1024; // 512 KB por miniatura PNG

export interface ThumbnailResult {
  dataUrl: string | null;
  kind: 'image' | 'icon' | 'none';
}

export type ThumbnailLoader = (
  filePath: string,
  size: number
) => Promise<{ png: Buffer | null; kind: 'image' | 'icon' }>;

/**
 * Serviço seguro de miniaturas para Arquivos duplicados (Etapa 5, v2.1.0):
 * - Nunca libera `file://` no renderer; retorna apenas PNG em `data:image/png;base64,...` por IPC.
 * - Aceita EXCLUSIVAMENTE caminhos presentes no resultado da sessão atual (`isAllowed`).
 * - Mantém cache LRU com limite de itens (`MAX_THUMB_CACHE_ITEMS`) e limite de bytes (`MAX_THUMB_BYTES`).
 */
export class DuplicateThumbnailService {
  private readonly cache = new Map<string, ThumbnailResult>();

  constructor(
    private readonly isAllowed: (sessionId: string, filePath: string) => boolean,
    private readonly loader: ThumbnailLoader,
    private readonly maxCacheItems = MAX_THUMB_CACHE_ITEMS,
    private readonly maxBytes = MAX_THUMB_BYTES
  ) {}

  get cacheSize(): number {
    return this.cache.size;
  }

  clearCache(): void {
    this.cache.clear();
  }

  async getThumbnail(sessionId: string, filePath: string, size = 128): Promise<ThumbnailResult> {
    const resolved = resolve(filePath);
    if (!this.isAllowed(sessionId, resolved)) {
      throw new Error('THUMBNAIL_PATH_NOT_IN_SESSION: Caminho fora do resultado da busca atual.');
    }

    const clampedSize = Math.min(Math.max(Math.trunc(size), 32), 384);
    const cacheKey = `${sessionId}|${resolved.toLowerCase()}|${clampedSize}`;

    const cached = this.cache.get(cacheKey);
    if (cached) {
      // Renova posição LRU
      this.cache.delete(cacheKey);
      this.cache.set(cacheKey, cached);
      return cached;
    }

    let result: ThumbnailResult = { dataUrl: null, kind: 'none' };
    try {
      const loaded = await this.loader(resolved, clampedSize);
      if (loaded.png && loaded.png.length > 0 && loaded.png.length <= this.maxBytes) {
        result = {
          dataUrl: `data:image/png;base64,${loaded.png.toString('base64')}`,
          kind: loaded.kind
        };
      }
    } catch {
      result = { dataUrl: null, kind: 'none' };
    }

    if (this.cache.size >= this.maxCacheItems) {
      const oldestKey = this.cache.keys().next().value;
      if (oldestKey !== undefined) this.cache.delete(oldestKey);
    }
    this.cache.set(cacheKey, result);
    return result;
  }
}
