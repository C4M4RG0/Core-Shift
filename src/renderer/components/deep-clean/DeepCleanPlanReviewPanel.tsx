import { AlertTriangle, ChevronDown, ChevronRight, ShieldCheck } from 'lucide-react';
import type { DeepCleanExecutionPlan } from '@shared/types/deep-clean';
import { formatBytes } from '@renderer/lib/format';
import { CATEGORY_LABELS, RISK_META } from './deep-clean-ui-constants';

interface DeepCleanPlanReviewPanelProps {
  plan: DeepCleanExecutionPlan;
  confirmedElevatedPlanDigest: string | null;
  expandedRiskGroups: ReadonlySet<'safe' | 'moderate' | 'advanced'>;
  useQuarantine: boolean;
  confirmedIrreversible: boolean;
  onToggleRiskGroupFiles: (risk: 'safe' | 'moderate' | 'advanced') => void;
  onBackFromElevatedRisk: () => void;
  onConfirmElevatedRisk: (digest: string) => void;
  onChangeUseQuarantine: (useQ: boolean) => void;
  onChangeConfirmedIrreversible: (checked: boolean) => void;
  onExecutePlan: () => void;
  onCancelPlan: () => void;
}

export function DeepCleanPlanReviewPanel({
  plan,
  confirmedElevatedPlanDigest,
  expandedRiskGroups,
  useQuarantine,
  confirmedIrreversible,
  onToggleRiskGroupFiles,
  onBackFromElevatedRisk,
  onConfirmElevatedRisk,
  onChangeUseQuarantine,
  onChangeConfirmedIrreversible,
  onExecutePlan,
  onCancelPlan
}: DeepCleanPlanReviewPanelProps) {
  if (plan.requiresElevatedRiskConfirmation && confirmedElevatedPlanDigest !== plan.planDigest) {
    return (
      <div
        role="alertdialog"
        aria-labelledby="dc-elevated-risk-title"
        className="card p-4 border-[var(--danger)]/60 space-y-3 text-xs"
      >
        <div className="space-y-1">
          <div
            id="dc-elevated-risk-title"
            className="font-semibold text-sm text-[var(--danger)] flex items-center gap-2"
          >
            <AlertTriangle className="w-4 h-4 shrink-0" />
            Deseja realmente prosseguir?
          </div>
          <p className="text-[11px] text-[var(--text-secondary)]">
            Sua seleção inclui itens classificados como <strong>Moderado</strong> ou <strong>Avançado</strong>. Revise
            os grupos de risco, efeitos esperados e possibilidade de recuperação antes de decidir. Caso clique em{' '}
            <strong>Voltar</strong>, sua seleção continuará editável.
          </p>
        </div>

        <div className="space-y-2.5">
          {plan.riskGroups.map((group) => {
            const rMeta = RISK_META[group.risk];
            const isExpanded = expandedRiskGroups.has(group.risk);
            return (
              <div
                key={group.risk}
                className="p-3 rounded-lg bg-[var(--bg-elevated)] border border-[var(--border-subtle)] space-y-2"
              >
                <div className="flex items-center justify-between gap-2 flex-wrap">
                  <div className="flex items-center gap-2">
                    <span
                      className="px-2 py-0.5 rounded-full text-[11px] font-semibold bg-[var(--bg-surface)]"
                      style={{ color: rMeta.color }}
                    >
                      Risco {rMeta.label}
                    </span>
                    <span className="font-medium text-[var(--text-primary)] mono-num">
                      {group.itemCount} arquivo(s) • {formatBytes(group.totalEstimatedReclaimableBytes)}
                    </span>
                  </div>
                  <button
                    type="button"
                    onClick={() => onToggleRiskGroupFiles(group.risk)}
                    className="cs-focus-ring inline-flex items-center gap-1 text-[11px] text-[var(--accent)] hover:underline cursor-pointer"
                  >
                    {isExpanded ? <ChevronDown className="w-3.5 h-3.5" /> : <ChevronRight className="w-3.5 h-3.5" />}
                    {isExpanded ? 'Ocultar arquivos' : `Verificar arquivos (${group.items.length})`}
                  </button>
                </div>

                <div className="space-y-1.5">
                  {group.rules.map((r) => (
                    <div
                      key={r.ruleId}
                      className="p-2 rounded bg-[var(--bg-surface)] border border-[var(--border-subtle)] space-y-0.5 text-[11px]"
                    >
                      <div className="font-medium text-[var(--text-primary)]">
                        {r.ruleName}{' '}
                        <span className="text-[10px] mono-num text-[var(--text-muted)]">
                          ({r.ruleId} • {r.itemCount} item(ns))
                        </span>
                      </div>
                      <div className="text-[var(--text-secondary)]">
                        <strong>Efeitos esperados:</strong> {r.sideEffects}
                      </div>
                      <div className="text-[var(--text-muted)]">
                        <strong>Recuperação:</strong> {r.recoveryNote}
                      </div>
                    </div>
                  ))}
                </div>

                {isExpanded && (
                  <div className="max-h-44 overflow-y-auto space-y-1 rounded bg-[var(--bg-surface)] border border-[var(--border-subtle)] p-2">
                    {group.items.map((item) => (
                      <div
                        key={item.candidateId}
                        className="flex items-center justify-between gap-2 text-[11px] py-0.5"
                      >
                        <div className="min-w-0 flex-1">
                          <span className="font-medium text-[var(--text-primary)]">{item.fileName}</span>{' '}
                          <span className="text-[10px] mono-num text-[var(--text-muted)] break-all">
                            ({item.relativePath})
                          </span>
                        </div>
                        <span className="mono-num shrink-0 text-[var(--text-secondary)]">
                          {formatBytes(item.estimatedReclaimableBytes)}
                        </span>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            );
          })}
        </div>

        <div className="flex items-center gap-2 flex-wrap pt-1">
          <button
            type="button"
            onClick={onBackFromElevatedRisk}
            className="cs-focus-ring px-3.5 py-1.5 rounded-lg font-medium border border-[var(--accent)] bg-[var(--accent-soft)] text-[var(--accent-text)] cursor-pointer"
          >
            Voltar
          </button>
          <button
            type="button"
            onClick={() => onConfirmElevatedRisk(plan.planDigest)}
            className="cs-focus-ring px-3.5 py-1.5 rounded-lg font-medium bg-[var(--danger)] text-white cursor-pointer"
          >
            Sim, prosseguir com os itens selecionados
          </button>
        </div>
      </div>
    );
  }

  return (
    <div className="card p-4 border-[var(--warn)]/60 space-y-3 text-xs">
      <div className="flex items-center justify-between flex-wrap gap-2">
        <div>
          <div className="font-semibold text-sm text-[var(--warn)] flex items-center gap-2">
            <ShieldCheck className="w-4 h-4" />
            Plano imutável pronto ({plan.itemCount} arquivo(s) • {formatBytes(plan.totalEstimatedReclaimableBytes)})
          </div>
          <p className="text-[11px] text-[var(--text-secondary)] mt-0.5">
            Cada arquivo será revalidado (cadeia sem symlinks + identidade dev/ino/tamanho/mtime) imediatamente
            antes de agir. Itens alterados ou em uso serão ignorados com segurança.
          </p>
        </div>
      </div>

      <div className="flex items-center gap-4 flex-wrap">
        <label className="inline-flex items-center gap-2 cursor-pointer">
          <input
            type="radio"
            name="dc-exec-mode"
            checked={useQuarantine}
            onChange={() => {
              onChangeUseQuarantine(true);
              onChangeConfirmedIrreversible(false);
            }}
          />
          <span>
            <strong>Mover para Quarentena</strong> (recuperável por 14 dias; espaço ocupado até expurgar)
          </span>
        </label>

        <label className="inline-flex items-center gap-2 cursor-pointer">
          <input
            type="radio"
            name="dc-exec-mode"
            checked={!useQuarantine}
            onChange={() => onChangeUseQuarantine(false)}
          />
          <span className="text-[var(--danger)]">
            <strong>Exclusão permanente</strong> (libera espaço imediato; irreversível)
          </span>
        </label>
      </div>

      {!useQuarantine && (
        <label className="flex items-center gap-2 p-2.5 rounded-lg bg-[var(--bg-elevated)] border border-[var(--danger)]/40 text-[var(--danger)] cursor-pointer">
          <input
            type="checkbox"
            checked={confirmedIrreversible}
            onChange={(e) => onChangeConfirmedIrreversible(e.target.checked)}
          />
          <span>Confirmo separadamente que a exclusão permanente dos {plan.itemCount} arquivo(s) é irreversível.</span>
        </label>
      )}

      <div className="space-y-1.5">
        <div className="text-[11px] font-medium text-[var(--text-secondary)]">
          Todos os {plan.items.length} item(ns) incluídos na revisão final:
        </div>
        <div className="max-h-52 overflow-y-auto space-y-1 pr-1 rounded-lg bg-[var(--bg-elevated)] border border-[var(--border-subtle)] p-2">
          {plan.items.map((item) => {
            const rMeta = RISK_META[item.risk];
            return (
              <div
                key={item.candidateId}
                className="flex items-center justify-between gap-2 py-1 px-1.5 rounded hover:bg-[var(--bg-surface)] text-[11px]"
              >
                <div className="min-w-0 flex-1">
                  <div className="flex items-center gap-1.5 flex-wrap">
                    <span className="font-medium text-[var(--text-primary)] break-all">{item.fileName}</span>
                    <span
                      className="text-[10px] px-1.5 py-0.2 rounded bg-[var(--bg-surface)]"
                      style={{ color: rMeta.color }}
                    >
                      {rMeta.label}
                    </span>
                    <span className="text-[10px] text-[var(--text-muted)]">
                      {CATEGORY_LABELS[item.category]}
                    </span>
                  </div>
                  <div className="text-[10px] mono-num text-[var(--text-muted)] truncate" title={item.relativePath}>
                    {item.relativePath}
                  </div>
                </div>
                <span className="mono-num shrink-0 text-[var(--text-secondary)]">
                  {formatBytes(item.estimatedReclaimableBytes)}
                </span>
              </div>
            );
          })}
        </div>
      </div>

      <div className="flex items-center gap-2">
        <button
          type="button"
          disabled={!useQuarantine && !confirmedIrreversible}
          onClick={onExecutePlan}
          className="cs-focus-ring inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg font-medium text-white cursor-pointer disabled:opacity-40"
          style={{ backgroundColor: useQuarantine ? 'var(--accent)' : 'var(--danger)', color: useQuarantine ? '#061210' : '#fff' }}
        >
          {useQuarantine ? 'Executar com Quarentena' : 'Confirmar exclusão permanente'}
        </button>
        <button
          type="button"
          onClick={onCancelPlan}
          className="cs-focus-ring px-3 py-1.5 rounded-lg border border-[var(--border-subtle)] cursor-pointer"
        >
          Cancelar plano
        </button>
      </div>
    </div>
  );
}
