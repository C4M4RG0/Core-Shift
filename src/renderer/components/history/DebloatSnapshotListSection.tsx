import { useEffect, useRef, useState } from 'react';
import { AlertTriangle, Loader2, RotateCcw } from 'lucide-react';
import type {
  DebloatRestoreQueueState,
  DebloatSnapshotComparisonReport,
  DebloatSnapshotItem,
  DebloatSnapshotRecord,
  DebloatSnapshotSummary
} from '@shared/types/debloat-backup';
import {
  Button,
  ConfirmDialog,
  List,
  ListRow,
  SegmentedControl,
  type SegmentedOption
} from '@renderer/components/ui';
import { formatDateTime } from '@renderer/lib/format';
import { pluralPt } from '@shared/lib/plural-pt';
import {
  DebloatRestoreConfirmBody,
  DebloatRestoreQueuePanel,
  DebloatSnapshotCompareView,
  DebloatSnapshotItemsView
} from './DebloatSnapshotPanels';

type DetailView = 'items' | 'compare';

const VIEW_OPTIONS: readonly SegmentedOption<DetailView>[] = [
  { value: 'items', label: 'Itens' },
  { value: 'compare', label: 'Comparação com o estado atual' }
];

interface PendingDebloatRestore {
  snapshotId: string;
  snapshotLabel: string;
  itemId?: string;
  items: DebloatSnapshotItem[];
  msstoreTermsAccepted: boolean;
}

export function DebloatSnapshotListSection({
  snapshots,
  onlyActive,
  onReloadAll,
  onError
}: {
  snapshots: DebloatSnapshotSummary[];
  onlyActive: boolean;
  onReloadAll: () => Promise<void>;
  onError: (msg: string) => void;
}) {
  const [openId, setOpenId] = useState<string | null>(null);
  const [openView, setOpenView] = useState<DetailView>('items');
  const [openRecord, setOpenRecord] = useState<DebloatSnapshotRecord | null>(null);
  const [openCompare, setOpenCompare] = useState<DebloatSnapshotComparisonReport | null>(null);
  const [loadingView, setLoadingView] = useState<DetailView | null>(null);
  const [panelError, setPanelError] = useState<string | null>(null);
  const [pendingRestore, setPendingRestore] = useState<PendingDebloatRestore | null>(null);
  const [msStoreTermsChecked, setMsStoreTermsChecked] = useState(false);
  const [startingRestore, setStartingRestore] = useState(false);
  const [queue, setQueue] = useState<DebloatRestoreQueueState | null>(null);
  const wasRunningRef = useRef(false);

  useEffect(() => {
    const api = window.coreshift.debloatSnapshots;
    if (!api) return;
    void api
      .getRestoreQueueState()
      .then((st) => {
        if (st.items.length > 0 || st.running) setQueue(st);
        wasRunningRef.current = st.running;
      })
      .catch(() => {});

    const unsub = api.onRestoreQueueChanged((st) => {
      setQueue(st);
      if (wasRunningRef.current && !st.running) {
        void onReloadAll();
        if (openId && st.snapshotId === openId) {
          void loadView(openId, openView);
        }
      }
      wasRunningRef.current = st.running;
    });
    return unsub;
  }, [openId, openView]);

  const visibleSnapshots = onlyActive
    ? snapshots.filter((s) => s.restoredCount < s.itemCount)
    : snapshots;

  const loadView = async (id: string, view: DetailView) => {
    const api = window.coreshift.debloatSnapshots;
    if (!api) return;
    setOpenId(id);
    setOpenView(view);
    setPanelError(null);
    setLoadingView(view);
    try {
      if (view === 'items') {
        const rec = await api.get(id);
        if (!rec) {
          setPanelError('Não foi possível carregar os itens deste snapshot de Debloat.');
          return;
        }
        setOpenRecord(rec);
      } else {
        const cmp = await api.compare(id);
        setOpenCompare(cmp);
      }
    } catch (err) {
      setPanelError(err instanceof Error ? err.message : String(err));
    } finally {
      setLoadingView(null);
    }
  };

  const handleToggle = (id: string, view: DetailView) => {
    if (openId === id && openView === view) {
      setOpenId(null);
      setOpenRecord(null);
      setOpenCompare(null);
      return;
    }
    void loadView(id, view);
  };

  const requestRestoreConfirm = async (snap: DebloatSnapshotSummary, itemId?: string) => {
    const api = window.coreshift.debloatSnapshots;
    if (!api) return;
    try {
      const [rec, cmp] = await Promise.all([api.get(snap.id), api.compare(snap.id)]);
      if (!rec) {
        onError('Snapshot de Debloat não encontrado.');
        return;
      }
      const items = itemId ? rec.payload.items.filter((i) => i.id === itemId) : rec.payload.items;
      setMsStoreTermsChecked(false);
      setPendingRestore({
        snapshotId: snap.id,
        snapshotLabel: snap.label,
        itemId,
        items,
        msstoreTermsAccepted: cmp.msstoreTermsAccepted
      });
    } catch (err) {
      onError(err instanceof Error ? err.message : String(err));
    }
  };

  const handleConfirmRestore = async () => {
    const api = window.coreshift.debloatSnapshots;
    if (!api || !pendingRestore) return;
    const needsTerms =
      !pendingRestore.msstoreTermsAccepted &&
      pendingRestore.items.some((i) => i.restorationRecipe.kind === 'winget-msstore');
    if (needsTerms && !msStoreTermsChecked) return;

    setStartingRestore(true);
    try {
      const st = await api.restore({
        snapshotId: pendingRestore.snapshotId,
        itemId: pendingRestore.itemId,
        confirmed: true,
        acceptMsStoreTerms: needsTerms ? true : undefined
      });
      setQueue(st);
      setPendingRestore(null);
    } catch (err) {
      onError(err instanceof Error ? err.message : String(err));
    } finally {
      setStartingRestore(false);
    }
  };

  const handleStopAfterCurrent = async () => {
    try {
      const st = await window.coreshift.debloatSnapshots?.stopRestoreAfterCurrent();
      if (st) setQueue(st);
    } catch (err) {
      onError(err instanceof Error ? err.message : String(err));
    }
  };

  const needsMsStoreTerms = Boolean(
    pendingRestore &&
      !pendingRestore.msstoreTermsAccepted &&
      pendingRestore.items.some((i) => i.restorationRecipe.kind === 'winget-msstore')
  );
  const hasRestorableInDialog = Boolean(
    pendingRestore?.items.some((i) => i.restorationClass !== 'manual')
  );

  return (
    <div className="space-y-3">
      {queue && queue.items.length > 0 && (
        <DebloatRestoreQueuePanel queue={queue} onStopAfterCurrent={() => void handleStopAfterCurrent()} />
      )}

      {visibleSnapshots.length === 0 ? (
        <div className="text-[12.5px] text-[var(--text-muted)] px-1 py-2">
          Nenhum snapshot de Debloat registrado{onlyActive ? ' com itens pendentes' : ''}.
        </div>
      ) : (
        <List ariaLabel="Snapshots de restauração do Debloat">
          {visibleSnapshots.map((s) => {
            const isOpen = openId === s.id;
            const panelId = `debloat-snapshot-panel-${s.id}`;
            const allRestored = s.restoredCount >= s.itemCount && s.itemCount > 0;
            const countPhrase =
              s.restoredCount === 0
                ? `${pluralPt(s.itemCount, 'item', 'itens')} · nenhum restaurado`
                : allRestored
                  ? `Todos restaurados (${s.itemCount})`
                  : `${s.restoredCount} de ${s.itemCount} ${s.restoredCount === 1 ? 'restaurado' : 'restaurados'}`;

            return (
              <ListRow
                key={s.id}
                selected={isOpen}
                className="flex-col items-stretch gap-3 py-3 text-[12.5px]"
                data-debloat-snapshot-id={s.id}
              >
                <div className="flex items-center justify-between flex-wrap gap-3">
                  <div className="min-w-0 space-y-0.5 flex-1">
                    <div className="flex items-center gap-2 flex-wrap">
                      <span className="font-semibold text-[var(--text-primary)]">{s.label}</span>
                      <span className="px-2 py-0.5 rounded-[var(--radius-control)] text-[11px] font-medium bg-[var(--accent-soft)] text-[var(--accent)]">
                        Debloat
                      </span>
                      <span
                        title={`SHA-256: ${s.sha256}`}
                        className={`px-2 py-0.5 rounded-[var(--radius-control)] text-[11px] font-medium ${
                          s.integrityOk
                            ? 'bg-[var(--risk-safe-bg)] text-[var(--risk-safe)]'
                            : 'bg-[var(--risk-experimental-bg)] text-[var(--risk-experimental)]'
                        }`}
                      >
                        {s.integrityOk ? 'Íntegro' : 'Integridade inválida'}
                      </span>
                      <span className="tabular-nums text-[12px] text-[var(--text-secondary)]">{countPhrase}</span>
                    </div>
                    <div className="text-[12px] tabular-nums text-[var(--text-muted)]">
                      {formatDateTime(s.createdAt)}
                    </div>
                  </div>

                  <div className="flex items-center gap-1.5 flex-wrap shrink-0">
                    <Button
                      size="sm"
                      variant="secondary"
                      loading={isOpen && loadingView === 'items'}
                      aria-expanded={isOpen && openView === 'items'}
                      aria-controls={panelId}
                      onClick={() => handleToggle(s.id, 'items')}
                    >
                      Ver itens
                    </Button>
                    <Button
                      size="sm"
                      variant="secondary"
                      loading={isOpen && loadingView === 'compare'}
                      aria-expanded={isOpen && openView === 'compare'}
                      aria-controls={panelId}
                      onClick={() => handleToggle(s.id, 'compare')}
                    >
                      Comparar atual
                    </Button>
                    {!s.integrityOk ? (
                      <span className="px-2.5 py-1 rounded-[var(--radius-control)] text-[11px] font-medium bg-[var(--risk-experimental-bg)] text-[var(--risk-experimental)]">
                        Integridade inválida: restauração bloqueada
                      </span>
                    ) : allRestored ? (
                      <span className="px-2.5 py-1 rounded-[var(--radius-control)] text-[11px] font-medium bg-[var(--neutral-bg)] text-[var(--text-muted)]">
                        Tudo restaurado
                      </span>
                    ) : (
                      <Button
                        size="sm"
                        variant={isOpen ? 'primary' : 'secondary'}
                        disabled={Boolean(queue?.running)}
                        icon={<RotateCcw className="w-3 h-3" />}
                        onClick={() => void requestRestoreConfirm(s)}
                      >
                        Restaurar lote
                      </Button>
                    )}
                  </div>
                </div>

                {isOpen && (
                  <div
                    id={panelId}
                    aria-busy={loadingView !== null}
                    className="rounded-[var(--radius-control)] border border-[var(--border-subtle)] bg-[var(--bg-elevated)] p-3 space-y-3"
                  >
                    <SegmentedControl
                      ariaLabel="Visão do snapshot de Debloat"
                      options={VIEW_OPTIONS}
                      value={openView}
                      onChange={(next) => void loadView(s.id, next)}
                    />

                    {loadingView !== null ? (
                      <div className="flex items-center gap-2 text-[12px] text-[var(--text-secondary)] py-2">
                        <Loader2 className="w-4 h-4 animate-spin text-[var(--accent)]" aria-hidden="true" />
                        <span>
                          {loadingView === 'compare'
                            ? 'Verificando estado atual dos pacotes e recursos…'
                            : 'Carregando itens do snapshot…'}
                        </span>
                      </div>
                    ) : panelError ? (
                      <div className="flex items-center justify-between gap-2 text-[12px] text-[var(--danger)]">
                        <span className="inline-flex items-center gap-1.5">
                          <AlertTriangle className="w-4 h-4 shrink-0" aria-hidden="true" />
                          {panelError}
                        </span>
                        <Button size="sm" variant="secondary" onClick={() => void loadView(s.id, openView)}>
                          Tentar de novo
                        </Button>
                      </div>
                    ) : openView === 'items' && openRecord?.id === s.id ? (
                      <DebloatSnapshotItemsView
                        record={openRecord}
                        queueRunning={Boolean(queue?.running)}
                        onRestoreItem={(item) => void requestRestoreConfirm(s, item.id)}
                      />
                    ) : openView === 'compare' && openCompare?.snapshotId === s.id ? (
                      <DebloatSnapshotCompareView
                        report={openCompare}
                        queueRunning={Boolean(queue?.running)}
                        onRestoreItemById={(itemId) => void requestRestoreConfirm(s, itemId)}
                      />
                    ) : null}
                  </div>
                )}
              </ListRow>
            );
          })}
        </List>
      )}

      <ConfirmDialog
        open={pendingRestore !== null}
        title={
          pendingRestore?.itemId
            ? `Confirmar restauração do item (${pendingRestore.snapshotLabel})`
            : `Confirmar restauração do lote (${pendingRestore?.snapshotLabel ?? ''})`
        }
        description="Confira abaixo como cada item será restaurado antes de confirmar."
        confirmLabel={pendingRestore?.itemId ? 'Restaurar item' : 'Restaurar lote'}
        confirmVariant="primary"
        confirmLoading={startingRestore}
        confirmDisabled={!hasRestorableInDialog || (needsMsStoreTerms && !msStoreTermsChecked)}
        onCancel={() => setPendingRestore(null)}
        onConfirm={() => void handleConfirmRestore()}
      >
        {pendingRestore && (
          <DebloatRestoreConfirmBody
            items={pendingRestore.items}
            needsMsStoreTerms={needsMsStoreTerms}
            msStoreTermsChecked={msStoreTermsChecked}
            onToggleMsStoreTerms={setMsStoreTermsChecked}
          />
        )}
      </ConfirmDialog>
    </div>
  );
}
