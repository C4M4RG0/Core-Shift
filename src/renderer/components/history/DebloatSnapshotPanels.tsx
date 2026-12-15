import { CheckCircle2, Loader2, RotateCcw, StopCircle, XCircle } from 'lucide-react';
import type {
  DebloatCompareItemStatus,
  DebloatRestoreItemStatus,
  DebloatRestoreQueueState,
  DebloatSnapshotComparisonReport,
  DebloatSnapshotItem,
  DebloatSnapshotRecord
} from '@shared/types/debloat-backup';
import type { DebloatScope } from '@shared/types/management';
import { Button, ChangeNote, Checkbox, List, ListRow, Panel } from '@renderer/components/ui';
import { formatDateTime } from '@renderer/lib/format';

const SCOPE_LABELS: Record<DebloatScope, string> = {
  'appx-user': 'Appx/MSIX (usuário atual)',
  'appx-provisioned': 'Provisionado (novos usuários)',
  win32: 'Win32',
  'optional-feature': 'Recurso opcional',
  capability: 'Capacidade / FOD',
  'visibility-policy': 'Política de visibilidade'
};

const COMPARE_STATUS_META: Record<DebloatCompareItemStatus, { label: string; badgeClass: string }> = {
  removed: { label: 'Removido', badgeClass: 'bg-[var(--risk-moderate-bg)] text-[var(--warn)]' },
  'present-again': { label: 'Presente de novo', badgeClass: 'bg-[var(--risk-safe-bg)] text-[var(--risk-safe)]' },
  restored: { label: 'Restaurado', badgeClass: 'bg-[var(--risk-safe-bg)] text-[var(--risk-safe)]' },
  unknown: { label: 'Não verificado', badgeClass: 'bg-[var(--bg-elevated)] text-[var(--text-secondary)]' }
};

const QUEUE_STATUS_META: Record<DebloatRestoreItemStatus, { label: string; textClass: string }> = {
  queued: { label: 'Na fila', textClass: 'text-[var(--text-secondary)]' },
  restoring: { label: 'Restaurando…', textClass: 'text-[var(--accent)]' },
  restored: { label: 'Restaurado', textClass: 'text-[var(--ok)]' },
  'restored-reboot-required': { label: 'Restaurado (reinício pendente)', textClass: 'text-[var(--warn)]' },
  'already-present': { label: 'Já presente', textClass: 'text-[var(--ok)]' },
  'manual-only': { label: 'Reinstalação manual', textClass: 'text-[var(--risk-experimental)]' },
  failed: { label: 'Falhou', textClass: 'text-[var(--danger)]' },
  'not-started': { label: 'Não iniciado', textClass: 'text-[var(--text-muted)]' }
};

export function DebloatSnapshotItemsView({
  record,
  queueRunning,
  onRestoreItem
}: {
  record: DebloatSnapshotRecord;
  queueRunning: boolean;
  onRestoreItem: (item: DebloatSnapshotItem) => void;
}) {
  return (
    <div className="space-y-2">
      <List ariaLabel="Itens do snapshot de Debloat" className="border-0">
        {record.payload.items.map((item) => {
          const isRestorable = item.restorationClass !== 'manual';
          return (
            <ListRow key={item.id} className="items-start justify-between gap-3 py-2.5 px-3 text-[12px]">
              <div className="min-w-0 flex-1 space-y-1">
                <div className="flex items-center gap-2 flex-wrap">
                  <span className="font-semibold text-[var(--text-primary)]">{item.displayName}</span>
                  <span className="px-2 py-0.5 rounded-[var(--radius-control)] text-[11px] bg-[var(--bg-elevated)] text-[var(--text-secondary)]">
                    {SCOPE_LABELS[item.scope]}
                  </span>
                  {item.restoredAt !== null && (
                    <span className="px-2 py-0.5 rounded-[var(--radius-control)] text-[11px] bg-[var(--risk-safe-bg)] text-[var(--risk-safe)]">
                      Restaurado em {formatDateTime(item.restoredAt)}
                    </span>
                  )}
                </div>
                <ChangeNote restorationClass={item.restorationClass} />
                <div className="text-[11px] text-[var(--text-secondary)]">{item.restorationRecipe.summary}</div>
                {item.restorationClass === 'manual' && item.restorationRecipe.manualGuide && (
                  <div className="text-[11px] text-[var(--text-muted)]">
                    Guia manual: {item.restorationRecipe.manualGuide}
                  </div>
                )}
              </div>
              {isRestorable && record.integrityOk && (
                <Button
                  size="sm"
                  variant="secondary"
                  disabled={queueRunning}
                  icon={<RotateCcw className="w-3 h-3" />}
                  onClick={() => onRestoreItem(item)}
                >
                  Restaurar item
                </Button>
              )}
            </ListRow>
          );
        })}
      </List>
    </div>
  );
}

export function DebloatSnapshotCompareView({
  report,
  queueRunning,
  onRestoreItemById
}: {
  report: DebloatSnapshotComparisonReport;
  queueRunning: boolean;
  onRestoreItemById: (itemId: string) => void;
}) {
  return (
    <div className="space-y-2">
      <List ariaLabel="Comparação do snapshot de Debloat" className="border-0">
        {report.items.map((item) => {
          const meta = COMPARE_STATUS_META[item.currentState];
          const label =
            item.currentState === 'restored' && item.restoredAt !== null
              ? `Restaurado em ${formatDateTime(item.restoredAt)}`
              : meta.label;
          const canRestore =
            report.integrityOk && item.restorationClass !== 'manual' && item.currentState === 'removed';

          return (
            <ListRow key={item.itemId} className="items-start justify-between gap-3 py-2.5 px-3 text-[12px]">
              <div className="min-w-0 flex-1 space-y-1">
                <div className="flex items-center gap-2 flex-wrap">
                  <span className="font-semibold text-[var(--text-primary)]">{item.displayName}</span>
                  <span className="px-2 py-0.5 rounded-[var(--radius-control)] text-[11px] bg-[var(--bg-elevated)] text-[var(--text-secondary)]">
                    {SCOPE_LABELS[item.scope]}
                  </span>
                  <span className={`px-2 py-0.5 rounded-[var(--radius-control)] text-[11px] font-medium ${meta.badgeClass}`}>
                    {label}
                  </span>
                </div>
                <ChangeNote restorationClass={item.restorationClass} />
                <div className="text-[11px] text-[var(--text-secondary)]">{item.currentDetail}</div>
              </div>
              {canRestore && (
                <Button
                  size="sm"
                  variant="secondary"
                  disabled={queueRunning}
                  icon={<RotateCcw className="w-3 h-3" />}
                  onClick={() => onRestoreItemById(item.itemId)}
                >
                  Restaurar item
                </Button>
              )}
            </ListRow>
          );
        })}
      </List>
    </div>
  );
}

export function DebloatRestoreConfirmBody({
  items,
  needsMsStoreTerms,
  msStoreTermsChecked,
  onToggleMsStoreTerms
}: {
  items: DebloatSnapshotItem[];
  needsMsStoreTerms: boolean;
  msStoreTermsChecked: boolean;
  onToggleMsStoreTerms: (checked: boolean) => void;
}) {
  const localItems = items.filter((i) => i.restorationClass === 'local');
  const internetItems = items.filter((i) => i.restorationClass === 'internet');
  const manualItems = items.filter((i) => i.restorationClass === 'manual');
  const requiresAdmin = items.some((i) => i.restorationRecipe.requiresAdmin && i.restorationClass !== 'manual');
  const mayRequireReboot = items.some(
    (i) => i.restorationRecipe.kind === 'dism-enable-feature' || i.restorationRecipe.kind === 'dism-add-capability'
  );

  return (
    <div className="space-y-3 text-[12.5px]">
      {localItems.length > 0 && (
        <div className="space-y-1">
          <div className="font-semibold text-[var(--risk-safe)]">
            Restauração local (sem internet) — {localItems.length}
          </div>
          <ul className="list-disc pl-5 space-y-0.5 text-[12px] text-[var(--text-secondary)]">
            {localItems.map((i) => (
              <li key={i.id}>
                <span className="font-medium text-[var(--text-primary)]">{i.displayName}</span> — {i.restorationRecipe.summary}
              </li>
            ))}
          </ul>
        </div>
      )}

      {internetItems.length > 0 && (
        <div className="space-y-1">
          <div className="font-semibold text-[var(--warn)]">
            Reinstalação pela internet — {internetItems.length}
          </div>
          <ul className="list-disc pl-5 space-y-0.5 text-[12px] text-[var(--text-secondary)]">
            {internetItems.map((i) => (
              <li key={i.id}>
                <span className="font-medium text-[var(--text-primary)]">{i.displayName}</span> — {i.restorationRecipe.summary}
              </li>
            ))}
          </ul>
          <p className="text-[11.5px] text-[var(--warn)]">
            Depende de conexão com a internet e de o item continuar disponível para o build atual do Windows.
          </p>
        </div>
      )}

      {manualItems.length > 0 && (
        <div className="space-y-1">
          <div className="font-semibold text-[var(--risk-experimental)]">
            Sem restauração automática (manual) — {manualItems.length}
          </div>
          <ul className="list-disc pl-5 space-y-0.5 text-[12px] text-[var(--text-secondary)]">
            {manualItems.map((i) => (
              <li key={i.id}>
                <span className="font-medium text-[var(--text-primary)]">{i.displayName}</span>:{' '}
                {i.restorationRecipe.manualGuide ?? i.restorationRecipe.summary}
              </li>
            ))}
          </ul>
        </div>
      )}

      {(requiresAdmin || mayRequireReboot) && (
        <div className="px-3 py-2 rounded-[var(--radius-control)] bg-[var(--bg-elevated)] border border-[var(--border-subtle)] text-[11.5px] text-[var(--text-secondary)] space-y-0.5">
          {requiresAdmin && <div>• Requer executar o CoreShift como Administrador (DISM).</div>}
          {mayRequireReboot && <div>• Pode exigir reinicialização do PC após concluir (código DISM 3010).</div>}
        </div>
      )}

      {needsMsStoreTerms && (
        <div className="p-3 rounded-[var(--radius-control)] border border-[var(--warn)] bg-[var(--bg-elevated)] space-y-2">
          <div className="text-[12px] font-medium text-[var(--warn)]">
            Termos de uso da origem msstore (winget)
          </div>
          <p className="text-[11.5px] text-[var(--text-secondary)]">
            Para reinstalar aplicativos pela Microsoft Store via winget, é necessário aceitar explicitamente os termos
            de uso da origem <span className="mono-num">msstore</span>. O CoreShift nunca aceita esses termos em silêncio.
          </p>
          <Checkbox
            label="Li e aceito os termos de uso da origem msstore do winget para esta restauração"
            checked={msStoreTermsChecked}
            onChange={(e) => onToggleMsStoreTerms(e.target.checked)}
          />
        </div>
      )}
    </div>
  );
}

export function DebloatRestoreQueuePanel({
  queue,
  onStopAfterCurrent
}: {
  queue: DebloatRestoreQueueState;
  onStopAfterCurrent: () => void;
}) {
  if (queue.items.length === 0) return null;
  const anyReboot = queue.items.some((i) => i.rebootRequired);

  return (
    <Panel
      title={
        queue.running
          ? queue.stopAfterCurrent
            ? 'Parando restauração do Debloat após o item atual…'
            : 'Restaurando itens do Debloat em sequência…'
          : 'Resultado da restauração do Debloat'
      }
      actions={
        queue.running && !queue.stopAfterCurrent ? (
          <Button
            size="sm"
            variant="secondary"
            icon={<StopCircle className="w-3.5 h-3.5 text-[var(--warn)]" />}
            onClick={onStopAfterCurrent}
          >
            Parar depois do atual
          </Button>
        ) : undefined
      }
      padded={false}
    >
      {anyReboot && !queue.running && (
        <div className="px-4 py-2 text-[11.5px] bg-[var(--risk-moderate-bg)] text-[var(--warn)] border-b border-[var(--border-subtle)]">
          Um ou mais itens foram restaurados com reinicialização pendente (DISM 3010). Reinicie o computador para concluir.
        </div>
      )}

      <List ariaLabel="Fila de restauração do Debloat" className="border-0">
        {queue.items.map((qi) => {
          const meta = QUEUE_STATUS_META[qi.status];
          return (
            <ListRow key={qi.itemId} className="items-start justify-between gap-3 py-2.5 px-4">
              <div className="min-w-0 flex-1 space-y-0.5">
                <div className="flex items-center gap-2 flex-wrap">
                  {(qi.status === 'restored' || qi.status === 'already-present' || qi.status === 'restored-reboot-required') && (
                    <CheckCircle2 className="w-3.5 h-3.5 text-[var(--ok)] shrink-0" aria-hidden="true" />
                  )}
                  {qi.status === 'failed' && (
                    <XCircle className="w-3.5 h-3.5 text-[var(--danger)] shrink-0" aria-hidden="true" />
                  )}
                  {qi.status === 'restoring' && (
                    <Loader2 className="w-3.5 h-3.5 text-[var(--accent)] animate-spin shrink-0" aria-hidden="true" />
                  )}
                  <span className="font-medium text-[12.5px] text-[var(--text-primary)]">{qi.displayName}</span>
                </div>
                {qi.message && <div className="text-[11px] text-[var(--text-secondary)]">{qi.message}</div>}
                {qi.status === 'manual-only' && qi.manualGuide && (
                  <div className="text-[11px] text-[var(--text-muted)]">Guia manual: {qi.manualGuide}</div>
                )}
              </div>
              <span className={`text-[11px] font-medium shrink-0 ${meta.textClass}`}>{meta.label}</span>
            </ListRow>
          );
        })}
      </List>
    </Panel>
  );
}
