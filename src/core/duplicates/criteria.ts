import { extname } from 'node:path';
import type {
  DuplicateCriteria,
  DuplicateDateTolerance,
  DuplicateFileEntry,
  DuplicateFileGroup,
  DuplicateNameMode
} from '@shared/types/duplicates';

const EXTENSION_EQUIVALENCES: Readonly<Record<string, string>> = {
  '.jpeg': '.jpg',
  '.tiff': '.tif',
  '.html': '.htm'
};

export const FILE_GROUP_EXTENSIONS: Readonly<Record<DuplicateFileGroup, ReadonlySet<string>>> = {
  images: new Set(['.jpg', '.jpeg', '.png', '.gif', '.webp', '.bmp', '.tif', '.tiff', '.heic', '.heif', '.raw', '.cr2', '.nef', '.dng', '.avif']),
  videos: new Set(['.mp4', '.mkv', '.avi', '.mov', '.wmv', '.webm', '.m4v', '.flv', '.3gp']),
  audio: new Set(['.mp3', '.wav', '.flac', '.aac', '.ogg', '.m4a', '.wma', '.opus']),
  documents: new Set(['.pdf', '.doc', '.docx', '.xls', '.xlsx', '.ppt', '.pptx', '.txt', '.rtf', '.odt', '.ods', '.csv', '.md', '.htm', '.html']),
  archives: new Set(['.zip', '.rar', '.7z', '.tar', '.gz', '.bz2', '.xz', '.iso', '.cab'])
};

export function normalizeExtension(ext: string, useEquivalences: boolean): string {
  const lower = ext.trim().toLowerCase();
  if (!lower) return '';
  const withDot = lower.startsWith('.') ? lower : `.${lower}`;
  if (!useEquivalences) return withDot;
  return EXTENSION_EQUIVALENCES[withDot] ?? withDot;
}

export function classifyFileGroup(ext: string): DuplicateFileGroup | 'other' {
  const lower = normalizeExtension(ext, false);
  for (const [group, set] of Object.entries(FILE_GROUP_EXTENSIONS) as Array<[DuplicateFileGroup, ReadonlySet<string>]>) {
    if (set.has(lower)) return group;
  }
  return 'other';
}

const COPY_SUFFIX_PATTERNS: readonly RegExp[] = [
  /\s*\(\d+\)\s*$/i,
  /\s*[-–—]\s*c[oó]pia(?:\s*\(\d+\)|\s+\d+)?\s*$/i,
  /\s*[-–—]\s*copy(?:\s*\(\d+\)|\s+\d+)?\s*$/i,
  /[_\s]+c[oó]pia(?:[_\s]+\d+)?\s*$/i,
  /[_\s]+copy(?:[_\s]+\d+)?\s*$/i
];

/**
 * Remove sufixos comuns de cópia do nome-base (sem extensão), como:
 * `arquivo (1)`, `arquivo - Cópia`, `arquivo_copy`, `arquivo copy 2`.
 */
export function stripCopySuffix(stem: string): string {
  let current = stem.trim();
  let changed = true;
  while (changed && current.length > 0) {
    changed = false;
    for (const rx of COPY_SUFFIX_PATTERNS) {
      const next = current.replace(rx, '').trim();
      if (next !== current && next.length > 0) {
        current = next;
        changed = true;
      }
    }
  }
  return current;
}

export function buildNameKey(
  fileName: string,
  mode: DuplicateNameMode,
  ignoreExtension: boolean,
  useExtensionEquivalences: boolean
): string {
  if (mode === 'off') return '';

  const ext = extname(fileName);
  const stem = ext ? fileName.slice(0, -ext.length) : fileName;

  if (mode === 'exact') {
    if (ignoreExtension) return stem;
    const normExt = useExtensionEquivalences ? normalizeExtension(ext, true) : ext;
    return `${stem}${normExt}`;
  }

  if (mode === 'case-insensitive') {
    if (ignoreExtension) return stem.toLowerCase();
    return `${stem.toLowerCase()}${normalizeExtension(ext, useExtensionEquivalences)}`;
  }

  // ignore-copy-suffix (também ignora maiúsculas/minúsculas para robustez no Windows)
  const cleanStem = stripCopySuffix(stem).toLowerCase();
  if (ignoreExtension) return cleanStem;
  return `${cleanStem}${normalizeExtension(ext, useExtensionEquivalences)}`;
}

export function buildMatchSummary(criteria: DuplicateCriteria): string {
  const parts: string[] = [];
  if (criteria.nameMode === 'exact') parts.push('Nome exato');
  else if (criteria.nameMode === 'case-insensitive') parts.push('Nome (sem maiúsculas/minúsculas)');
  else if (criteria.nameMode === 'ignore-copy-suffix') parts.push('Nome (ignorando sufixos de cópia)');

  if (criteria.typeMode === 'same-extension') {
    parts.push(criteria.useExtensionEquivalences ? 'Mesmo tipo (com equivalências)' : 'Mesma extensão');
  }

  if (criteria.dateTolerance !== 'ignore') {
    const srcLabel =
      criteria.dateSource === 'exif-captured'
        ? 'data de captura'
        : criteria.dateSource === 'created'
          ? 'data de criação'
          : 'data de modificação';
    if (criteria.dateTolerance === 'exact') parts.push(`Mesmo instante (${srcLabel})`);
    else if (criteria.dateTolerance === 'same-hour') parts.push(`Mesma hora (${srcLabel})`);
    else if (criteria.dateTolerance === 'same-day') parts.push(`Mesmo dia (${srcLabel})`);
    else if (criteria.dateTolerance === 'within-hours') {
      const n = Math.max(1, Math.trunc(criteria.dateToleranceValue ?? 1));
      parts.push(`Até ${n} h (${srcLabel})`);
    } else if (criteria.dateTolerance === 'within-days') {
      const n = Math.max(1, Math.trunc(criteria.dateToleranceValue ?? 1));
      parts.push(`Até ${n} d (${srcLabel})`);
    }
  }

  if (criteria.sameSize) parts.push('Mesmo tamanho');
  if (criteria.sameContent) parts.push('Mesmo conteúdo');

  return parts.join(' + ') || 'Mesmo conteúdo';
}

/**
 * Agrupa arquivos de um mesmo bucket conforme a tolerância de data escolhida.
 */
export function clusterByDateTolerance(
  files: DuplicateFileEntry[],
  tolerance: DuplicateDateTolerance,
  toleranceValue?: number
): DuplicateFileEntry[][] {
  if (files.length < 2) return [];
  if (tolerance === 'ignore') return [files];

  if (tolerance === 'exact' || tolerance === 'same-hour' || tolerance === 'same-day') {
    const buckets = new Map<string, DuplicateFileEntry[]>();
    for (const f of files) {
      const d = new Date(f.comparedDateMs);
      let key: string;
      if (tolerance === 'exact') {
        key = String(Math.floor(f.comparedDateMs / 1000));
      } else if (tolerance === 'same-hour') {
        key = `${d.getFullYear()}-${d.getMonth()}-${d.getDate()}-${d.getHours()}`;
      } else {
        key = `${d.getFullYear()}-${d.getMonth()}-${d.getDate()}`;
      }
      const list = buckets.get(key);
      if (list) list.push(f);
      else buckets.set(key, [f]);
    }
    return Array.from(buckets.values()).filter((g) => g.length >= 2);
  }

  // within-hours ou within-days: ordena por data e agrupa componentes conectados dentro da janela
  const windowMs =
    tolerance === 'within-hours'
      ? Math.max(1, toleranceValue ?? 1) * 3_600_000
      : Math.max(1, toleranceValue ?? 1) * 86_400_000;

  const sorted = [...files].sort((a, b) => a.comparedDateMs - b.comparedDateMs);
  const clusters: DuplicateFileEntry[][] = [];
  let current: DuplicateFileEntry[] = [sorted[0]!];

  for (let i = 1; i < sorted.length; i += 1) {
    const prev = sorted[i - 1]!;
    const item = sorted[i]!;
    if (item.comparedDateMs - prev.comparedDateMs <= windowMs) {
      current.push(item);
    } else {
      if (current.length >= 2) clusters.push(current);
      current = [item];
    }
  }
  if (current.length >= 2) clusters.push(current);
  return clusters;
}
