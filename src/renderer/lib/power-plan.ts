/** Só promete a restauração quando o processo principal confirmou que há um plano anterior salvo. */
export function powerPlanChangedMessage(previousGuid: string | null): string {
  return previousGuid
    ? 'Plano de energia ativado. Você pode restaurar o plano anterior a qualquer momento.'
    : 'Plano de energia ativado.';
}
