/**
 * Helpers de pluralização e composição de resumos em português (pt-BR),
 * eliminando construções com "(s)", "(ões)", "(is)" e "(ns)" e omitindo
 * contagens zeradas em frases de resumo.
 */

export function pluralPt(count: number, singular: string, plural: string): string {
  const n = Math.trunc(count);
  return `${n} ${Math.abs(n) === 1 ? singular : plural}`;
}

export function joinPtList(parts: readonly string[]): string {
  const filtered = parts.filter((p) => p.trim().length > 0);
  if (filtered.length === 0) return '';
  if (filtered.length === 1) return filtered[0]!;
  if (filtered.length === 2) return `${filtered[0]} e ${filtered[1]}`;
  return `${filtered.slice(0, -1).join(', ')} e ${filtered[filtered.length - 1]}`;
}

export interface CountEntryPt {
  count: number;
  singular: string;
  plural: string;
}

export function formatCountSummaryPt(
  entries: readonly CountEntryPt[],
  emptyFallback = 'Nenhuma alteração executada'
): string {
  const nonZero = entries
    .filter((e) => e.count > 0)
    .map((e) => pluralPt(e.count, e.singular, e.plural));
  if (nonZero.length === 0) return emptyFallback;
  return joinPtList(nonZero);
}

export function formatApplySummaryPt(summary: {
  applied: number;
  skipped: number;
  rolledBack: number;
  failed: number;
}): string {
  const text = formatCountSummaryPt(
    [
      { count: summary.applied, singular: 'aplicada', plural: 'aplicadas' },
      { count: summary.skipped, singular: 'ignorada', plural: 'ignoradas' },
      { count: summary.rolledBack, singular: 'desfeita por falha', plural: 'desfeitas por falha' },
      { count: summary.failed, singular: 'erro', plural: 'erros' }
    ],
    'nenhuma alteração aplicada'
  );
  return `${text}.`;
}

export function formatRevertSummaryPt(summary: {
  reverted: number;
  skipped?: number;
  failed: number;
}): string {
  const text = formatCountSummaryPt(
    [
      { count: summary.reverted, singular: 'revertida', plural: 'revertidas' },
      { count: summary.skipped ?? 0, singular: 'já revertida', plural: 'já revertidas' },
      { count: summary.failed, singular: 'falha', plural: 'falhas' }
    ],
    'nenhuma alteração revertida'
  );
  return `${text}.`;
}

export function formatDeepCleanSummaryPt(counts: {
  quarantined: number;
  deleted: number;
  skipped: number;
  failed: number;
}): string {
  const text = formatCountSummaryPt(
    [
      { count: counts.quarantined, singular: 'em quarentena', plural: 'em quarentena' },
      { count: counts.deleted, singular: 'excluído', plural: 'excluídos' },
      { count: counts.skipped, singular: 'ignorado', plural: 'ignorados' },
      { count: counts.failed, singular: 'falha', plural: 'falhas' }
    ],
    'nenhum item processado'
  );
  return `${text}.`;
}
