import { pluralPt } from '@shared/lib/plural-pt';
import type { BackupSnapshotSummary } from '@shared/types/backup';

/**
 * Normaliza rótulos legados de snapshots APENAS na exibição, sem alterar o payload gravado
 * (que é protegido pelo hash SHA-256).
 *
 * Exemplos:
 * - "Backup automático antes de aplicar 1 otimização(ões)" -> "Backup automático (1 otimização)"
 * - "Perfil Gaming (1 otimizações)" -> "Perfil Gaming (1 otimização)"
 */
export function formatSnapshotDisplayTitle(
  snap: Pick<BackupSnapshotSummary, 'label' | 'optimizationCount' | 'sourceProfile'>
): { title: string; rawLabel: string; hasNormalizedDifference: boolean } {
  const countText = pluralPt(snap.optimizationCount, 'otimização', 'otimizações');

  if (snap.sourceProfile && snap.sourceProfile.trim().length > 0) {
    const title = `Perfil ${snap.sourceProfile.trim()} (${countText})`;
    return {
      title,
      rawLabel: snap.label,
      hasNormalizedDifference: title !== snap.label
    };
  }

  // Rótulo automático padrão ou legado ("Backup automático antes de aplicar N otimização(ões)")
  if (/^Backup automático/i.test(snap.label.trim())) {
    const title = `Backup automático (${countText})`;
    return {
      title,
      rawLabel: snap.label,
      hasNormalizedDifference: title !== snap.label
    };
  }

  // Rótulo de perfil sem sourceProfile preenchido (ex.: "Perfil Gaming (1 otimizações)")
  const normalized = snap.label
    .replace(/(\d+)\s+otimiza[çc][ãa]o\(ões\)/gi, (_m, n) => pluralPt(Number(n), 'otimização', 'otimizações'))
    .replace(/(\d+)\s+otimiza(?:ções|ção)/gi, (_m, n) => pluralPt(Number(n), 'otimização', 'otimizações'));

  return {
    title: normalized,
    rawLabel: snap.label,
    hasNormalizedDifference: normalized !== snap.label
  };
}

/**
 * Formata a contagem de itens revertidos em frase natural pt-BR (para fonte normal + tabular-nums).
 */
export function formatRevertedCountPhrase(revertedCount: number, optimizationCount: number): string {
  if (optimizationCount <= 0 || revertedCount <= 0) return 'Nenhuma revertida';
  if (revertedCount >= optimizationCount) return 'Todas revertidas';
  return revertedCount === 1
    ? `1 de ${optimizationCount} revertida`
    : `${revertedCount} de ${optimizationCount} revertidas`;
}

function toLocalDayKey(ts: number): string {
  const d = new Date(ts);
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

/**
 * Retorna "Hoje", "Ontem" ou a data DD/MM/AAAA para agrupamento cronológico.
 */
export function formatSnapshotDayLabel(ts: number, nowMs = Date.now()): string {
  const targetKey = toLocalDayKey(ts);
  const todayKey = toLocalDayKey(nowMs);
  if (targetKey === todayKey) return 'Hoje';

  const yesterday = new Date(nowMs);
  yesterday.setDate(yesterday.getDate() - 1);
  if (targetKey === toLocalDayKey(yesterday.getTime())) return 'Ontem';

  return new Date(ts).toLocaleDateString('pt-BR', {
    day: '2-digit',
    month: '2-digit',
    year: 'numeric'
  });
}

export interface SnapshotDayGroup<T> {
  dayKey: string;
  label: string;
  items: T[];
}

export function groupSnapshotsByDay<T extends { createdAt: number }>(
  items: readonly T[],
  nowMs = Date.now()
): SnapshotDayGroup<T>[] {
  const groups: SnapshotDayGroup<T>[] = [];
  const byKey = new Map<string, SnapshotDayGroup<T>>();

  for (const item of items) {
    const dayKey = toLocalDayKey(item.createdAt);
    let group = byKey.get(dayKey);
    if (!group) {
      group = {
        dayKey,
        label: formatSnapshotDayLabel(item.createdAt, nowMs),
        items: []
      };
      byKey.set(dayKey, group);
      groups.push(group);
    }
    group.items.push(item);
  }

  return groups;
}

export function filterAndPaginateSnapshots<
  T extends { createdAt: number; revertedCount: number; optimizationCount: number }
>(
  items: readonly T[],
  opts: { onlyActive: boolean; visibleCount: number; nowMs?: number }
): {
  totalFiltered: number;
  visibleItems: T[];
  remainingCount: number;
  groups: SnapshotDayGroup<T>[];
} {
  const filtered = opts.onlyActive
    ? items.filter((s) => s.revertedCount < s.optimizationCount)
    : [...items];
  const visibleItems = filtered.slice(0, Math.max(1, opts.visibleCount));
  const remainingCount = Math.max(0, filtered.length - visibleItems.length);
  return {
    totalFiltered: filtered.length,
    visibleItems,
    remainingCount,
    groups: groupSnapshotsByDay(visibleItems, opts.nowMs)
  };
}
