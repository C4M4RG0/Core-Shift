import path from 'node:path';
import type {
  DeepCleanCandidate,
  DeepCleanSortDirection,
  DeepCleanSortField
} from '@shared/types/deep-clean';

const naturalCollator = new Intl.Collator('pt-BR', {
  numeric: true,
  sensitivity: 'base'
});

export function extractFileTypeKey(fileName: string): string {
  const ext = path.extname(fileName).replace(/^\./, '').trim().toLowerCase();
  return ext;
}

/**
 * Ordenação inspirada no Explorador do Windows:
 * - `name`: comparação natural (ex.: file2 < file10)
 * - `size`: comparação numérica exata por bytes recuperáveis (desempate por bytes lógicos e nome)
 * - `mtime`: comparação numérica pelo timestamp; valores ausentes/inválidos ficam sempre no final
 * - `type`: comparação natural pela extensão; arquivos sem extensão ficam sempre no final
 */
export function sortDeepCleanCandidates(
  items: readonly DeepCleanCandidate[],
  sortBy: DeepCleanSortField = 'size',
  sortDirection: DeepCleanSortDirection = 'desc'
): DeepCleanCandidate[] {
  const dir = sortDirection === 'asc' ? 1 : -1;

  return [...items].sort((a, b) => {
    if (sortBy === 'name') {
      const cmp = naturalCollator.compare(a.fileName, b.fileName);
      if (cmp !== 0) return cmp * dir;
      const pathCmp = naturalCollator.compare(a.relativePath, b.relativePath);
      if (pathCmp !== 0) return pathCmp * dir;
      return a.candidateId.localeCompare(b.candidateId);
    }

    if (sortBy === 'size') {
      const diff = a.estimatedReclaimableBytes - b.estimatedReclaimableBytes;
      if (diff !== 0) return diff * dir;
      const logDiff = a.logicalBytes - b.logicalBytes;
      if (logDiff !== 0) return logDiff * dir;
      const nameCmp = naturalCollator.compare(a.fileName, b.fileName);
      if (nameCmp !== 0) return nameCmp;
      return a.candidateId.localeCompare(b.candidateId);
    }

    if (sortBy === 'mtime') {
      const aValid = Number.isFinite(a.mtimeMs) && a.mtimeMs > 0;
      const bValid = Number.isFinite(b.mtimeMs) && b.mtimeMs > 0;
      if (aValid !== bValid) return aValid ? -1 : 1; // ausentes sempre no final
      if (aValid && bValid) {
        const diff = a.mtimeMs - b.mtimeMs;
        if (diff !== 0) return diff * dir;
      }
      const nameCmp = naturalCollator.compare(a.fileName, b.fileName);
      if (nameCmp !== 0) return nameCmp;
      return a.candidateId.localeCompare(b.candidateId);
    }

    // sortBy === 'type'
    const aType = extractFileTypeKey(a.fileName);
    const bType = extractFileTypeKey(b.fileName);
    const aHas = aType.length > 0;
    const bHas = bType.length > 0;
    if (aHas !== bHas) return aHas ? -1 : 1; // sem extensão sempre no final
    if (aHas && bHas) {
      const cmp = naturalCollator.compare(aType, bType);
      if (cmp !== 0) return cmp * dir;
    }
    const nameCmp = naturalCollator.compare(a.fileName, b.fileName);
    if (nameCmp !== 0) return nameCmp * dir;
    return a.candidateId.localeCompare(b.candidateId);
  });
}
