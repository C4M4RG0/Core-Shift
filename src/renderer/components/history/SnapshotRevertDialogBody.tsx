import { AlertTriangle, Loader2 } from 'lucide-react';
import { pluralPt } from '@shared/lib/plural-pt';
import type { SnapshotDriftItem } from '@shared/types/backup';
import type { RestartRequirement } from '@shared/types/optimization';

export interface PendingRevertState {
  snapshotId: string;
  snapshotLabel: string;
  optimizationId?: string;
  mode: 'batch' | 'item';
  preparing: boolean;
  prepareError: string | null;
  toRevert: Array<{ id: string; name: string; restart: RestartRequirement }>;
  alreadyReverted: Array<{ id: string; name: string }>;
  externallyModified: SnapshotDriftItem[];
}

export function SnapshotRevertDialogBody({
  pendingRevert
}: {
  pendingRevert: PendingRevertState | null;
}) {
  if (!pendingRevert) return null;

  if (pendingRevert.preparing) {
    return (
      <div
        className="flex items-center gap-2 py-3 px-3 rounded-[var(--radius-control)] bg-[var(--bg-elevated)] text-[var(--text-secondary)]"
        role="status"
      >
        <Loader2 className="w-4 h-4 animate-spin text-[var(--accent)]" aria-hidden="true" />
        <span>Verificando o estado atual no Registro…</span>
      </div>
    );
  }

  if (pendingRevert.prepareError) {
    return (
      <div className="rounded-[var(--radius-control)] border border-[var(--danger)] bg-[var(--risk-experimental-bg)] px-3 py-2 text-[var(--danger)]">
        {pendingRevert.prepareError}
      </div>
    );
  }

  const needsReboot = pendingRevert.toRevert.some(
    (i) => i.restart === 'reboot' || i.restart === 'logoff'
  );
  const needsExplorer = pendingRevert.toRevert.some((i) => i.restart === 'explorer');

  return (
    <>
      {pendingRevert.toRevert.length > 0 && (
        <div className="space-y-1">
          <div className="text-[11px] font-medium text-[var(--text-secondary)]">
            {pendingRevert.mode === 'item'
              ? 'Otimização a reverter:'
              : `Otimizações que serão desfeitas (${pendingRevert.toRevert.length}):`}
          </div>
          <ul className="space-y-1 max-h-40 overflow-y-auto rounded-[var(--radius-control)] border border-[var(--border-subtle)] bg-[var(--bg-elevated)] px-3 py-2">
            {pendingRevert.toRevert.map((item) => (
              <li key={item.id} className="text-[12px] text-[var(--text-primary)]">
                • {item.name}
              </li>
            ))}
          </ul>
        </div>
      )}

      {pendingRevert.alreadyReverted.length > 0 && (
        <div className="space-y-1">
          <div className="text-[11px] font-medium text-[var(--text-muted)]">
            Já revertidas ({pendingRevert.alreadyReverted.length}):
          </div>
          <ul className="space-y-0.5 rounded-[var(--radius-control)] border border-[var(--border-subtle)] px-3 py-2">
            {pendingRevert.alreadyReverted.map((item) => (
              <li key={item.id} className="text-[11.5px] text-[var(--text-muted)]">
                • {item.name}
              </li>
            ))}
          </ul>
        </div>
      )}

      {(needsReboot || needsExplorer) && (
        <div className="rounded-[var(--radius-control)] border border-[var(--border-subtle)] bg-[var(--bg-elevated)] px-3 py-2 text-[11.5px] text-[var(--text-secondary)]">
          {needsReboot
            ? 'Alguma otimização deste conjunto exige reiniciar o PC ou encerrar a sessão para que a reversão tenha efeito completo.'
            : 'Alguma otimização deste conjunto exige reiniciar o Windows Explorer após a reversão.'}
        </div>
      )}

      {pendingRevert.externallyModified.length > 0 && (
        <div
          data-testid="external-overwrite-warning"
          className="rounded-[var(--radius-control)] border border-[var(--risk-moderate)] bg-[var(--risk-moderate-bg)] px-3 py-2.5 space-y-1.5 text-[12px]"
        >
          <div className="font-semibold text-[var(--risk-moderate)] flex items-center gap-1.5">
            <AlertTriangle className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
            <span>Valores alterados por outro programa serão sobrescritos</span>
          </div>
          <p className="text-[var(--text-primary)]">
            {pluralPt(pendingRevert.externallyModified.length, 'entrada foi alterada', 'entradas foram alteradas')}{' '}
            por outro programa depois da aplicação. Confirmar vai sobrescrever esses valores pelo original salvo no
            snapshot:
          </p>
          <ul className="space-y-0.5 text-[11px] mono-num text-[var(--text-secondary)]">
            {pendingRevert.externallyModified.map((d, idx) => (
              <li key={idx} className="break-all">
                • {d.optimizationName} ({d.keyPath})
              </li>
            ))}
          </ul>
        </div>
      )}
    </>
  );
}
