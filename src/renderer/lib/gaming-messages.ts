import type { GameProfileRemovalResult } from '@shared/types/gaming';

/** Só promete a restauração quando o processo principal confirmou que há um plano anterior salvo. */
export function powerPlanChangedMessage(previousGuid: string | null): string {
  return previousGuid
    ? 'Plano de energia ativado. Você pode restaurar o plano anterior a qualquer momento.'
    : 'Plano de energia ativado.';
}

const REMOVED_DETAIL: Record<GameProfileRemovalResult['gpuState'], string> = {
  restored: 'A preferência de GPU original foi restaurada.',
  shared: 'A preferência de GPU foi mantida porque outro perfil usa o mesmo .exe.',
  none: 'Não havia preferência de GPU a restaurar.'
};

export function profileRemovedMessage(gameName: string, res: GameProfileRemovalResult): string {
  return `Perfil removido para ${gameName}. ${REMOVED_DETAIL[res.gpuState]}`;
}

const SECTION_LABELS: Record<string, string> = {
  steam: 'Steam',
  epic: 'Epic Games',
  xbox: 'Xbox / Store',
  gog: 'GOG Galaxy',
  ea: 'EA App',
  ubisoft: 'Ubisoft Connect',
  battlenet: 'Battle.net',
  'gpu-prefs': 'preferências de GPU',
  'power-plans': 'planos de energia'
};

export function failedSectionsLabel(sections: readonly string[]): string {
  return sections.map((s) => SECTION_LABELS[s] ?? s).join(', ');
}
