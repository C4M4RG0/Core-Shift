import { AlertTriangle, ChevronDown, ChevronRight, ShieldCheck } from 'lucide-react';
import type { DeepCleanExecutionPlan } from '@shared/types/deep-clean';
import { Button, Checkbox, List, ListRow, Panel, RiskMeter } from '@renderer/components/ui';
import { pluralPt } from '@shared/lib/plural-pt';
import { formatBytes } from '@renderer/lib/format';
import { CATEGORY_LABELS } from './deep-clean-ui-constants';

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
      <Panel
        role="alertdialog"
        aria-labelledby="dc-elevated-risk-title"
        className="border-[var(--danger)] space-y-3 text-[12.5px]"
      >
        <div className="space-y-1">
          <div
            id="dc-elevated-risk-title"
            className="font-semibold text-[14px] text-[var(--danger)] flex items-center gap-2"
          >
            <AlertTriangle className="w-4 h-4 shrink-0" aria-hidden="true" />
            Deseja realmente prosseguir?
          </div>
          <p className="text-[12.5px] text-[var(--text-secondary)]">
            Sua seleção inclui itens classificados como <strong>Moderado</strong> ou <strong>Avançado</strong>. Revise
            os grupos de risco, efeitos esperados e possibilidade de recuperação antes de decidir. Caso clique em{' '}
            <strong>Voltar</strong>, sua seleção continuará editável.
          </p>
        </div>

        <List ariaLabel="Grupos de risco do plano">
          {plan.riskGroups.map((group) => {
            const isExpanded = expandedRiskGroups.has(group.risk);
            return (
              <ListRow key={group.risk} className="flex-col items-stretch gap-2.5 py-3">
                <div className="flex items-center justify-between gap-2 flex-wrap">
                  <div className="flex items-center gap-3 flex-wrap">
                    <RiskMeter level={group.risk} />
                    <span className="font-medium text-[var(--text-primary)] mono-num">
                      {pluralPt(group.itemCount, 'arquivo', 'arquivos')} • {formatBytes(group.totalEstimatedReclaimableBytes)}
                    </span>
                  </div>
                  <Button
                    size="sm"
                    variant="ghost"
                    icon={isExpanded ? <ChevronDown className="w-3.5 h-3.5" /> : <ChevronRight className="w-3.5 h-3.5" />}
                    onClick={() => onToggleRiskGroupFiles(group.risk)}
                  >
                    {isExpanded ? 'Ocultar arquivos' : `Verificar arquivos (${group.items.length})`}
                  </Button>
                </div>

                <div className="space-y-1.5">
                  {group.rules.map((r) => (
                    <div
                      key={r.ruleId}
                      className="p-2.5 rounded-[var(--radius-control)] bg-[var(--bg-elevated)] border border-[var(--border-subtle)] space-y-0.5 text-[11px]"
                    >
                      <div className="font-medium text-[var(--text-primary)]">
                        {r.ruleName}{' '}
                        <span className="text-[11px] mono-num text-[var(--text-muted)]">
                          ({r.ruleId} • {pluralPt(r.itemCount, 'item', 'itens')})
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
                  <div className="max-h-44 overflow-y-auto space-y-1 rounded-[var(--radius-control)] bg-[var(--bg-elevated)] border border-[var(--border-subtle)] p-2">
                    {group.items.map((item) => (
                      <div
                        key={item.candidateId}
                        className="flex items-center justify-between gap-2 text-[11px] py-0.5"
                      >
                        <div className="min-w-0 flex-1">
                          <span className="font-medium text-[var(--text-primary)]">{item.fileName}</span>{' '}
                          <span className="text-[11px] mono-num text-[var(--text-muted)] break-all">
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
              </ListRow>
            );
          })}
        </List>

        <div className="flex items-center gap-2 flex-wrap pt-1">
          <Button size="sm" variant="secondary" onClick={onBackFromElevatedRisk}>
            Voltar
          </Button>
          <Button size="sm" variant="danger" onClick={() => onConfirmElevatedRisk(plan.planDigest)}>
            Sim, prosseguir com os itens selecionados
          </Button>
        </div>
      </Panel>
    );
  }

  return (
    <Panel className="border-[var(--warn)] space-y-3 text-[12.5px]">
      <div className="flex items-center justify-between flex-wrap gap-2">
        <div>
          <div className="font-semibold text-[14px] text-[var(--warn)] flex items-center gap-2">
            <ShieldCheck className="w-4 h-4 shrink-0" aria-hidden="true" />
            Plano imutável pronto ({pluralPt(plan.itemCount, 'arquivo', 'arquivos')} • {formatBytes(plan.totalEstimatedReclaimableBytes)})
          </div>
          <p className="text-[12.5px] text-[var(--text-secondary)] mt-0.5">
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
            <strong>Mover para Quarentena</strong> (mantido até você esvaziar manualmente; itens com mais de 14 dias ficam destacados; espaço ocupado até expurgar)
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
        <div className="p-2.5 rounded-[var(--radius-control)] bg-[var(--bg-elevated)] border border-[var(--danger)]">
          <Checkbox
            label={`Confirmo separadamente que a exclusão permanente ${plan.itemCount === 1 ? 'do' : 'dos'} ${pluralPt(plan.itemCount, 'arquivo', 'arquivos')} é irreversível.`}
            checked={confirmedIrreversible}
            onChange={(e) => onChangeConfirmedIrreversible(e.target.checked)}
          />
        </div>
      )}

      <div className="space-y-1.5">
        <div className="text-[11px] font-medium text-[var(--text-secondary)]">
          {plan.items.length === 1
            ? 'Item incluído na revisão final:'
            : `Todos os ${pluralPt(plan.items.length, 'item', 'itens')} incluídos na revisão final:`}
        </div>
        <div className="max-h-52 overflow-y-auto rounded-[var(--radius-control)] border border-[var(--border-subtle)]">
          <List ariaLabel="Itens incluídos no plano imutável" className="border-0">
            {plan.items.map((item) => (
              <ListRow key={item.candidateId} className="py-1.5 px-2.5 text-[11px]">
                <div className="min-w-0 flex-1">
                  <div className="flex items-center gap-2 flex-wrap">
                    <span className="font-medium text-[var(--text-primary)] break-all">{item.fileName}</span>
                    {item.risk === 'protected' ? (
                      <span className="text-[11px] px-1.5 py-0.5 rounded-[var(--radius-control)] bg-[var(--bg-elevated)] text-[var(--accent)]">
                        Protegido
                      </span>
                    ) : (
                      <RiskMeter level={item.risk} />
                    )}
                    <span className="text-[11px] text-[var(--text-muted)]">
                      {CATEGORY_LABELS[item.category]}
                    </span>
                  </div>
                  <div className="text-[11px] mono-num text-[var(--text-muted)] truncate" title={item.relativePath}>
                    {item.relativePath}
                  </div>
                </div>
                <span className="mono-num shrink-0 text-[var(--text-secondary)]">
                  {formatBytes(item.estimatedReclaimableBytes)}
                </span>
              </ListRow>
            ))}
          </List>
        </div>
      </div>

      <div className="flex items-center gap-2">
        <Button
          size="sm"
          variant={useQuarantine ? 'primary' : 'danger'}
          disabled={!useQuarantine && !confirmedIrreversible}
          onClick={onExecutePlan}
        >
          {useQuarantine ? 'Executar com Quarentena' : 'Confirmar exclusão permanente'}
        </Button>
        <Button size="sm" variant="secondary" onClick={onCancelPlan}>
          Cancelar plano
        </Button>
      </div>
    </Panel>
  );
}
