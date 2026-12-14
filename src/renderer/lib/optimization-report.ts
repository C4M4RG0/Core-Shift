import { formatApplySummaryPt } from '@shared/lib/plural-pt';
import type { ApplyExecutionReport, ApplyItemResult } from '@shared/types/backup';
import type {
  DetectionResult,
  OptimizationDescriptor,
  OptimizationState,
  PlannedOptimization
} from '@shared/types/optimization';

export type ApplyPanelTone = 'success' | 'warning' | 'danger';

/**
 * Escolhe o tom semântico do painel de resultado da aplicação:
 * - 'success' (verde): apenas quando tudo foi aplicado sem reversões nem erros.
 * - 'warning' (--risk-moderate): quando houve sucesso parcial com reversão/erro, ou apenas itens ignorados.
 * - 'danger' (--danger): quando houve reversão/erro e nenhum item foi aplicado.
 */
export function resolveApplyPanelTone(summary: ApplyExecutionReport['summary']): ApplyPanelTone {
  const hasProblems = summary.rolledBack > 0 || summary.failed > 0;
  if (!hasProblems && summary.applied > 0) return 'success';
  if (hasProblems && summary.applied === 0) return 'danger';
  return 'warning';
}

export function formatApplyPanelHeading(summary: ApplyExecutionReport['summary']): string {
  const tone = resolveApplyPanelTone(summary);
  const counts = formatApplySummaryPt(summary);
  if (tone === 'success') return `Execução concluída: ${counts}`;
  if (tone === 'danger') return `Falha na execução: ${counts}`;
  if (summary.applied === 0) return `Nenhuma alteração aplicada: ${counts}`;
  return `Execução concluída com avisos: ${counts}`;
}

/**
 * Formata falhas/reversões de item em português claro, sem expor códigos internos ("rolled-back" / "failed").
 */
export function formatApplyItemProblemPt(item: ApplyItemResult): {
  headline: string;
  guidance: string;
} {
  if (item.status === 'rolled-back') {
    const isVerifyMismatch = Boolean(item.reason && /valor lido difere do esperado|verifica[çc][ãa]o/i.test(item.reason));
    return {
      headline: `${item.optimizationName}: desfeita automaticamente.`,
      guidance: isVerifyMismatch
        ? 'A conferência depois de gravar não encontrou o valor esperado.'
        : 'A alteração foi revertida automaticamente para manter o sistema consistente.'
    };
  }
  return {
    headline: `${item.optimizationName}: não foi possível aplicar.`,
    guidance: 'Verifique se o CoreShift tem permissão suficiente ou consulte os detalhes técnicos.'
  };
}

/**
 * Resolve o estado exibido no selo da "Revisão da simulação":
 * reflete o estado lido do sistema (nunca o valor pretendido).
 * Se a leitura estiver indisponível ou falhou, retorna 'unknown' ("Não detectada").
 */
export function resolveSimulationItemBadgeState(
  item: Pick<PlannedOptimization, 'currentState' | 'blockedBy'>,
  detected?: Pick<DetectionResult, 'state'>
): OptimizationState {
  if (item.blockedBy.includes('DETECTION_FAILED')) return 'unknown';
  return item.currentState ?? detected?.state ?? 'unknown';
}

/**
 * O botão "Reiniciar Windows Explorer" só aparece quando pelo menos um item
 * efetivamente aplicado (status === 'applied') exige reinício do Explorer.
 */
export function shouldShowRestartExplorerButton(
  report: ApplyExecutionReport,
  optimizations: readonly Pick<OptimizationDescriptor, 'id' | 'restart'>[]
): boolean {
  return report.items.some((item) => {
    if (item.status !== 'applied') return false;
    const def = optimizations.find((o) => o.id === item.optimizationId);
    return def?.restart === 'explorer';
  });
}
