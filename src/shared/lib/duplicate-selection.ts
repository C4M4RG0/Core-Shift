import type { DuplicateFileEntry, DuplicateGroup, DuplicateScanConfig } from '@shared/types/duplicates';

export type DuplicateSelectionRule =
  | 'keep-newest'
  | 'keep-oldest'
  | 'keep-shortest-path'
  | 'keep-in-folder'
  | 'keep-highest-resolution';

function fileResolution(f: DuplicateFileEntry): number {
  if (!f.imageWidth || !f.imageHeight) return -1;
  return f.imageWidth * f.imageHeight;
}

/**
 * Aplica uma regra de seleção automática a um único grupo.
 *
 * Regras de segurança:
 * - Grupos com `contentMatch === 'different'` NUNCA recebem seleção automática (retorna []).
 * - Sempre mantém pelo menos 1 arquivo no grupo.
 */
export function applySelectionRuleToGroup(
  group: DuplicateGroup,
  rule: DuplicateSelectionRule,
  preferredFolder?: string
): string[] {
  if (group.files.length < 2) return [];
  if (group.contentMatch === 'different' || !group.autoSelectable) return [];

  const files = group.files;
  let keptIds = new Set<string>();

  if (rule === 'keep-in-folder' && preferredFolder?.trim()) {
    const normFolder = preferredFolder.trim().replace(/[\\/]+$/, '').toLowerCase();
    for (const f of files) {
      const dirLower = f.dir.replace(/[\\/]+$/, '').toLowerCase();
      if (dirLower === normFolder || dirLower.startsWith(`${normFolder}\\`) || dirLower.startsWith(`${normFolder}/`)) {
        keptIds.add(f.id);
      }
    }
    // Se nenhum arquivo estiver na pasta preferida, mantém o mais recente para nunca esvaziar o grupo
    if (keptIds.size === 0) {
      const newest = [...files].sort((a, b) => b.comparedDateMs - a.comparedDateMs)[0]!;
      keptIds.add(newest.id);
    }
  } else {
    let winner: DuplicateFileEntry = files[0]!;
    for (let i = 1; i < files.length; i += 1) {
      const cand = files[i]!;
      if (rule === 'keep-newest') {
        if (cand.comparedDateMs > winner.comparedDateMs) winner = cand;
      } else if (rule === 'keep-oldest') {
        if (cand.comparedDateMs < winner.comparedDateMs) winner = cand;
      } else if (rule === 'keep-shortest-path') {
        if (cand.path.length < winner.path.length) winner = cand;
      } else if (rule === 'keep-highest-resolution') {
        const candRes = fileResolution(cand);
        const winRes = fileResolution(winner);
        if (candRes > winRes || (candRes === winRes && cand.sizeBytes > winner.sizeBytes)) {
          winner = cand;
        }
      }
    }
    keptIds.add(winner.id);
  }

  return files.filter((f) => !keptIds.has(f.id)).map((f) => f.id);
}

/**
 * Aplica uma regra de seleção automática a uma lista de grupos.
 * Grupos "Conteúdo diferente" são ignorados e preservados intactos.
 */
export function applySelectionRule(
  groups: readonly DuplicateGroup[],
  rule: DuplicateSelectionRule,
  preferredFolder?: string
): Set<string> {
  const selected = new Set<string>();
  for (const g of groups) {
    for (const id of applySelectionRuleToGroup(g, rule, preferredFolder)) {
      selected.add(id);
    }
  }
  return enforceKeepOnePerGroup(groups, selected).safeSelectedIds;
}

/**
 * Garante que NENHUM grupo fique com todos os seus arquivos marcados para remoção.
 * Usada tanto no renderer quanto no processo principal.
 */
export function enforceKeepOnePerGroup(
  groups: readonly DuplicateGroup[],
  selectedFileIds: ReadonlySet<string>
): { safeSelectedIds: Set<string>; adjustedGroupIds: string[] } {
  const safe = new Set(selectedFileIds);
  const adjustedGroupIds: string[] = [];

  for (const g of groups) {
    if (g.files.length === 0) continue;
    const selectedInGroup = g.files.filter((f) => safe.has(f.id));
    if (selectedInGroup.length >= g.files.length) {
      // Remove da seleção o arquivo mais recente (ou o primeiro) para garantir pelo menos 1 mantido
      const toKeep = [...g.files].sort((a, b) => b.comparedDateMs - a.comparedDateMs)[0]!;
      safe.delete(toKeep.id);
      adjustedGroupIds.push(g.id);
    }
  }

  return { safeSelectedIds: safe, adjustedGroupIds };
}

/**
 * Gera resumo legível em português antes de iniciar a busca de duplicados.
 */
export function buildReadableDuplicateSummary(config: DuplicateScanConfig): string {
  const criteriaParts: string[] = [];
  if (config.criteria.nameMode === 'exact') criteriaParts.push('o mesmo nome exato');
  else if (config.criteria.nameMode === 'case-insensitive') criteriaParts.push('o mesmo nome');
  else if (config.criteria.nameMode === 'ignore-copy-suffix') criteriaParts.push('o mesmo nome (ignorando sufixos de cópia)');

  if (config.criteria.typeMode === 'same-extension') {
    criteriaParts.push(config.criteria.useExtensionEquivalences ? 'o mesmo tipo (com equivalências)' : 'a mesma extensão');
  }
  if (config.criteria.sameSize) criteriaParts.push('o mesmo tamanho');
  if (config.criteria.sameContent) criteriaParts.push('o mesmo conteúdo');

  const critText =
    criteriaParts.length > 1
      ? `${criteriaParts.slice(0, -1).join(', ')} e ${criteriaParts[criteriaParts.length - 1]}`
      : criteriaParts[0] ?? 'critério selecionado';

  let dateText = 'de qualquer data';
  if (config.criteria.dateTolerance === 'exact') dateText = 'com o mesmo instante';
  else if (config.criteria.dateTolerance === 'same-hour') dateText = 'na mesma hora';
  else if (config.criteria.dateTolerance === 'same-day') dateText = 'no mesmo dia';
  else if (config.criteria.dateTolerance === 'within-hours') {
    const n = config.criteria.dateToleranceValue ?? 1;
    dateText = `com até ${n} ${n === 1 ? 'hora' : 'horas'} de diferença`;
  } else if (config.criteria.dateTolerance === 'within-days') {
    const n = config.criteria.dateToleranceValue ?? 1;
    dateText = `com até ${n} ${n === 1 ? 'dia' : 'dias'} de diferença`;
  }

  const rootsText =
    config.roots.length === 0
      ? 'nenhuma pasta selecionada'
      : config.roots.length === 1
        ? config.roots[0]!
        : `${config.roots.slice(0, -1).join(', ')} e ${config.roots[config.roots.length - 1]}`;

  return `Procurar arquivos com ${critText}, ${dateText}, em ${rootsText}.`;
}
