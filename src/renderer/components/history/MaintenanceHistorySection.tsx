import { AlertTriangle, CheckCircle2, Clock, HelpCircle, Wrench, XCircle } from 'lucide-react';
import type { MaintenanceRunHistoryRecord } from '@shared/types/maintenance';
import { pluralPt } from '@shared/lib/plural-pt';
import { formatDateTime, formatDurationSec } from '@renderer/lib/format';
import { List, ListRow, Panel } from '@renderer/components/ui';

const STATUS_LABELS: Record<string, { label: string; className: string }> = {
  success: { label: 'Concluída', className: 'text-[var(--ok)]' },
  failed: { label: 'Falhou', className: 'text-[var(--danger)]' },
  'unknown-result': { label: 'Resultado desconhecido', className: 'text-[var(--warn)]' },
  started: { label: 'Em execução', className: 'text-[var(--accent)]' },
  running: { label: 'Em execução', className: 'text-[var(--accent)]' },
  'scheduled-reboot': { label: 'Agendada para reinicialização', className: 'text-[var(--warn)]' },
  'reboot-required': { label: 'Reinicialização necessária', className: 'text-[var(--warn)]' },
  inconclusive: { label: 'Inconclusiva', className: 'text-[var(--warn)]' },
  'awaiting-decision': { label: 'Aguardando decisão', className: 'text-[var(--warn)]' },
  'not-needed': { label: 'Não necessária', className: 'text-[var(--ok)]' },
  skipped: { label: 'Ignorada', className: 'text-[var(--text-muted)]' },
  'not-started': { label: 'Não iniciada', className: 'text-[var(--text-muted)]' }
};

const TERMINATION_LABELS: Record<string, string> = {
  completed: 'Concluído',
  'native-exit-code': 'Código nativo',
  timeout: 'Tempo esgotado',
  'requested-termination': 'Encerramento solicitado',
  'output-limit-exceeded': 'Limite de saída excedido',
  'spawn-error': 'Erro ao iniciar processo'
};

export interface GroupedMaintenanceRun {
  runId: string;
  startedAt: number;
  hasUnknownResult: boolean;
  items: MaintenanceRunHistoryRecord[];
}

export function groupMaintenanceRuns(
  runs: readonly MaintenanceRunHistoryRecord[]
): GroupedMaintenanceRun[] {
  const byRun = new Map<string, MaintenanceRunHistoryRecord[]>();
  for (const r of runs) {
    const arr = byRun.get(r.runId) ?? [];
    arr.push(r);
    byRun.set(r.runId, arr);
  }

  const groups: GroupedMaintenanceRun[] = [];
  for (const [runId, items] of byRun.entries()) {
    const ordered = [...items].sort((a, b) => a.startedAt - b.startedAt);
    groups.push({
      runId,
      startedAt: ordered[0]?.startedAt ?? 0,
      hasUnknownResult: ordered.some((i) => i.status === 'unknown-result'),
      items: ordered
    });
  }

  return groups.sort((a, b) => b.startedAt - a.startedAt);
}

export interface MaintenanceHistorySectionProps {
  runs: readonly MaintenanceRunHistoryRecord[];
}

export function MaintenanceHistorySection({ runs }: MaintenanceHistorySectionProps) {
  const groups = groupMaintenanceRuns(runs);

  return (
    <Panel
      title={`Manutenção do sistema (${groups.length})`}
      description="Registro principal de cada execução (início, conclusão e operações interrompidas ao fechar o aplicativo)."
      className="space-y-3"
    >
      {groups.length === 0 ? (
        <div className="flex items-center gap-2.5 py-4 px-3 rounded-[var(--radius-control)] bg-[var(--bg-elevated)] border border-[var(--border-subtle)] text-[12.5px] text-[var(--text-secondary)]">
          <Wrench className="w-4 h-4 shrink-0 text-[var(--text-muted)]" aria-hidden="true" />
          <span>Nenhuma execução de manutenção do sistema registrada ainda.</span>
        </div>
      ) : (
        <div className="space-y-3">
          {groups.map((group) => (
            <div
              key={group.runId}
              className="rounded-[var(--radius-control)] border border-[var(--border-subtle)] overflow-hidden"
            >
              <div className="px-3 py-2 bg-[var(--bg-elevated)] border-b border-[var(--border-subtle)] flex items-center justify-between gap-2 flex-wrap text-[12px]">
                <div className="flex items-center gap-2">
                  <Clock className="w-3.5 h-3.5 text-[var(--text-muted)]" aria-hidden="true" />
                  <span className="font-semibold text-[var(--text-primary)] tabular-nums">
                    {formatDateTime(group.startedAt)}
                  </span>
                  <span className="text-[var(--text-muted)]">
                    · {pluralPt(group.items.length, 'operação', 'operações')}
                  </span>
                </div>
                {group.hasUnknownResult && (
                  <span className="inline-flex items-center gap-1 text-[11px] font-medium text-[var(--warn)]">
                    <AlertTriangle className="w-3.5 h-3.5" aria-hidden="true" />
                    Interrompida — resultado desconhecido
                  </span>
                )}
              </div>

              <List
                ariaLabel={`Operações da execução de manutenção de ${formatDateTime(group.startedAt)}`}
                className="border-0"
              >
                {group.items.map((item) => {
                  const statusMeta = STATUS_LABELS[item.status] ?? {
                    label: item.status,
                    className: 'text-[var(--text-secondary)]'
                  };
                  const terminationLabel = item.terminationReason
                    ? (TERMINATION_LABELS[item.terminationReason] ?? item.terminationReason)
                    : null;

                  return (
                    <ListRow key={item.id} className="flex-col items-stretch gap-1 py-2.5 px-3 text-[12px]">
                      <div className="flex items-center justify-between gap-2 flex-wrap">
                        <div className="flex items-center gap-1.5 min-w-0">
                          {item.status === 'success' || item.status === 'not-needed' ? (
                            <CheckCircle2 className="w-3.5 h-3.5 shrink-0 text-[var(--ok)]" aria-hidden="true" />
                          ) : item.status === 'failed' ? (
                            <XCircle className="w-3.5 h-3.5 shrink-0 text-[var(--danger)]" aria-hidden="true" />
                          ) : (
                            <HelpCircle className="w-3.5 h-3.5 shrink-0 text-[var(--warn)]" aria-hidden="true" />
                          )}
                          <span className="font-medium text-[var(--text-primary)]">{item.title}</span>
                        </div>
                        <span className={`text-[11px] font-medium ${statusMeta.className}`}>
                          {statusMeta.label}
                        </span>
                      </div>

                      <div className="flex items-center gap-3 flex-wrap text-[11px] text-[var(--text-muted)] tabular-nums">
                        <span>Início: {formatDateTime(item.startedAt)}</span>
                        <span>
                          Duração: {item.durationMs !== null ? formatDurationSec(item.durationMs, 1) : '—'}
                        </span>
                        {item.exitCode !== null && <span>Código: {item.exitCode}</span>}
                        {terminationLabel && <span>Motivo: {terminationLabel}</span>}
                        {item.targetDrive && <span>Unidade: {item.targetDrive}</span>}
                      </div>

                      {item.summary && (
                        <div className="text-[11px] text-[var(--text-secondary)]">{item.summary}</div>
                      )}
                      {item.error && item.error !== item.summary && (
                        <div className="text-[11px] text-[var(--danger)]">{item.error}</div>
                      )}
                    </ListRow>
                  );
                })}
              </List>
            </div>
          ))}
        </div>
      )}
    </Panel>
  );
}
