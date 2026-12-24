import { useEffect, useMemo, useRef, useState } from 'react';
import { AlertTriangle, Loader2, RotateCcw } from 'lucide-react';
import type { LogEntry, LogLevel, OperationRecord } from '@shared/types/app';
import type {
  BackupSnapshotRecord,
  BackupSnapshotSummary,
  SnapshotComparisonReport
} from '@shared/types/backup';
import type { DebloatSnapshotSummary } from '@shared/types/debloat-backup';
import type { DuplicateRemovalBatchSummary } from '@shared/types/duplicates';
import type { MaintenanceRunHistoryRecord } from '@shared/types/maintenance';
import {
  Button,
  Checkbox,
  ConfirmDialog,
  List,
  ListRow,
  Panel,
  SegmentedControl,
  Toast,
  type SegmentedOption
} from '@renderer/components/ui';
import { formatRevertSummaryPt, pluralPt } from '@shared/lib/plural-pt';
import { copyTextToClipboard } from '@renderer/lib/clipboard';
import { loadHistorySections, type HistorySectionKey } from '@renderer/lib/history-loader';
import { formatDateTime } from '@renderer/lib/format';
import {
  filterAndPaginateSnapshots,
  formatRevertedCountPhrase,
  formatSnapshotDisplayTitle
} from '@renderer/lib/snapshot-list';
import {
  buildPreparedPendingRevert,
  createInitialPendingRevert,
  DebloatSnapshotListSection,
  DuplicateRemovalsHistorySection,
  HistoryOperationsLogsPanels,
  MaintenanceHistorySection,
  runExplorerRestartSafe,
  SnapshotActionsMenu,
  SnapshotCompareView,
  SnapshotEmptyState,
  SnapshotItemsView,
  SnapshotPanelHeaderActions,
  SnapshotRevertDialogBody,
  SnapshotRowRevertResult,
  SnapshotTechDetails,
  type PendingRevertState,
  type RowRevertResult
} from '@renderer/components/history';
import { useAppStore } from '@renderer/stores/useAppStore';

type SnapshotDetailView = 'items' | 'compare';
type SnapshotOriginFilter = 'all' | 'optimizations' | 'debloat' | 'duplicates';

const SNAPSHOT_VIEW_OPTIONS: readonly SegmentedOption<SnapshotDetailView>[] = [
  { value: 'items', label: 'Itens' },
  { value: 'compare', label: 'Comparação com o estado atual' }
];

const SNAPSHOT_ORIGIN_OPTIONS: readonly SegmentedOption<SnapshotOriginFilter>[] = [
  { value: 'all', label: 'Todos' },
  { value: 'optimizations', label: 'Otimizações' },
  { value: 'debloat', label: 'Debloat' },
  { value: 'duplicates', label: 'Duplicados' }
];

const SNAPSHOTS_PAGE_SIZE = 10;

export function HistoryPage() {
  const reducedMotionSetting = useAppStore((s) => s.settings?.reducedMotion ?? false);
  const optimizations = useAppStore((s) => s.optimizations);
  const optById = useMemo(
    () => new Map(optimizations.map((o) => [o.id, o])),
    [optimizations]
  );
  const [snapshots, setSnapshots] = useState<BackupSnapshotSummary[]>([]);
  const [debloatSnapshots, setDebloatSnapshots] = useState<DebloatSnapshotSummary[]>([]);
  const [duplicateRemovals, setDuplicateRemovals] = useState<DuplicateRemovalBatchSummary[]>([]);
  const [maintenanceRuns, setMaintenanceRuns] = useState<MaintenanceRunHistoryRecord[]>([]);
  const [originFilter, setOriginFilter] = useState<SnapshotOriginFilter>('all');
  const [openSnapshotId, setOpenSnapshotId] = useState<string | null>(null);
  const [openView, setOpenView] = useState<SnapshotDetailView>('items');
  const [openRecord, setOpenRecord] = useState<BackupSnapshotRecord | null>(null);
  const [openComparison, setOpenComparison] = useState<SnapshotComparisonReport | null>(null);
  const [loadingView, setLoadingView] = useState<SnapshotDetailView | null>(null);
  const [panelError, setPanelError] = useState<string | null>(null);
  const [pendingRevert, setPendingRevert] = useState<PendingRevertState | null>(null);
  const [reverting, setReverting] = useState(false);
  const [rowRevertResults, setRowRevertResults] = useState<Record<string, RowRevertResult>>({});
  const [statusMessage, setStatusMessage] = useState<string | null>(null);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  const [logs, setLogs] = useState<LogEntry[]>([]);
  const [operations, setOperations] = useState<OperationRecord[]>([]);
  const [sectionErrors, setSectionErrors] = useState<Partial<Record<HistorySectionKey, string>>>({});
  const [level, setLevel] = useState<LogLevel | 'all'>('all');
  const [loading, setLoading] = useState(false);
  const [onlyActive, setOnlyActive] = useState(false);
  const [visibleCount, setVisibleCount] = useState(SNAPSHOTS_PAGE_SIZE);
  const [copiedFeedback, setCopiedFeedback] = useState<string | null>(null);

  const activeSnapshotRef = useRef<string | null>(null);
  const requestSeqRef = useRef(0);
  const confirmSeqRef = useRef(0);
  const rowRefs = useRef<Record<string, HTMLDivElement | null>>({});

  const handleCopyText = async (text: string, label: string) => {
    const res = await copyTextToClipboard(text);
    if (res.ok) {
      setCopiedFeedback(`${label} copiado.`);
      setTimeout(() => setCopiedFeedback(null), 2000);
    } else {
      setErrorMessage(res.error ?? `Não foi possível copiar ${label.toLowerCase()}.`);
    }
  };

  const paginated = useMemo(
    () => filterAndPaginateSnapshots(snapshots, { onlyActive, visibleCount }),
    [snapshots, onlyActive, visibleCount]
  );

  const load = async () => {
    setLoading(true);
    try {
      const result = await loadHistorySections({
        loadSnapshots: () => window.coreshift.backup.list(),
        loadDebloat: () =>
          window.coreshift.debloatSnapshots?.list ? window.coreshift.debloatSnapshots.list() : Promise.resolve([]),
        loadDuplicates: () =>
          window.coreshift.duplicates?.listRemovals ? window.coreshift.duplicates.listRemovals() : Promise.resolve([]),
        loadMaintenance: () =>
          window.coreshift.maintenance?.history ? window.coreshift.maintenance.history(100) : Promise.resolve([]),
        loadLogs: () => window.coreshift.logs.list({ limit: 200, level: level === 'all' ? undefined : level }),
        loadOperations: () => window.coreshift.logs.operations(50)
      });

      if (result.snapshots) setSnapshots(result.snapshots);
      if (result.debloatSnapshots) setDebloatSnapshots(result.debloatSnapshots);
      if (result.duplicateRemovals) setDuplicateRemovals(result.duplicateRemovals);
      if (result.maintenanceRuns) setMaintenanceRuns(result.maintenanceRuns);
      if (result.logs) setLogs(result.logs);
      if (result.operations) setOperations(result.operations);
      setSectionErrors(result.errors);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void load();
  }, [level]);

  const scrollRowIntoView = (id: string) => {
    const el = rowRefs.current[id];
    if (!el || typeof el.scrollIntoView !== 'function') return;
    const prefersReduced =
      reducedMotionSetting ||
      (typeof window !== 'undefined' &&
        typeof window.matchMedia === 'function' &&
        window.matchMedia('(prefers-reduced-motion: reduce)').matches);
    el.scrollIntoView({
      block: 'nearest',
      behavior: prefersReduced ? 'auto' : 'smooth'
    });
  };

  const closeExpandedPanel = () => {
    activeSnapshotRef.current = null;
    requestSeqRef.current += 1;
    setOpenSnapshotId(null);
    setOpenRecord(null);
    setOpenComparison(null);
    setLoadingView(null);
    setPanelError(null);
  };

  const loadSnapshotView = async (id: string, view: SnapshotDetailView) => {
    const seq = ++requestSeqRef.current;
    const switchedSnapshot = activeSnapshotRef.current !== id;
    activeSnapshotRef.current = id;

    setOpenSnapshotId(id);
    setOpenView(view);
    setPanelError(null);
    setLoadingView(view);
    if (switchedSnapshot) {
      setOpenRecord(null);
      setOpenComparison(null);
    }

    try {
      if (view === 'items') {
        const full = await window.coreshift.backup.get(id);
        if (activeSnapshotRef.current !== id || requestSeqRef.current !== seq) return;
        if (!full) {
          setPanelError('Não foi possível encontrar os detalhes deste snapshot.');
          return;
        }
        setOpenRecord(full);
      } else {
        const cmp = await window.coreshift.backup.compare(id);
        if (activeSnapshotRef.current !== id || requestSeqRef.current !== seq) return;
        setOpenComparison(cmp);
      }
    } catch (err) {
      if (activeSnapshotRef.current !== id || requestSeqRef.current !== seq) return;
      setPanelError(err instanceof Error ? err.message : String(err));
    } finally {
      if (requestSeqRef.current === seq) {
        setLoadingView(null);
      }
    }
  };

  const handleToggleAction = (id: string, view: SnapshotDetailView) => {
    setErrorMessage(null);
    if (openSnapshotId === id && openView === view) {
      closeExpandedPanel();
      return;
    }
    if (openSnapshotId !== id) {
      setTimeout(() => scrollRowIntoView(id), 0);
    }
    void loadSnapshotView(id, view);
  };

  const handleSwitchView = (nextView: SnapshotDetailView) => {
    if (!openSnapshotId) return;
    if (nextView === openView && !panelError) return;
    if (nextView === 'items' && openRecord?.id === openSnapshotId && !panelError) {
      setOpenView('items');
      return;
    }
    if (nextView === 'compare' && openComparison?.snapshotId === openSnapshotId && !panelError) {
      setOpenView('compare');
      return;
    }
    void loadSnapshotView(openSnapshotId, nextView);
  };

  const requestRevertConfirmation = async (snapshotId: string, optimizationId?: string) => {
    const snapSummary = snapshots.find((s) => s.id === snapshotId);
    const seq = ++confirmSeqRef.current;
    setErrorMessage(null);
    setPendingRevert(createInitialPendingRevert(snapshotId, snapSummary?.label ?? snapshotId, optimizationId));

    try {
      const [record, comparison] = await Promise.all([
        openRecord?.id === snapshotId ? Promise.resolve(openRecord) : window.coreshift.backup.get(snapshotId),
        window.coreshift.backup.compare(snapshotId).catch(() => null)
      ]);
      if (confirmSeqRef.current !== seq) return;
      if (!record) {
        setPendingRevert((prev) =>
          prev
            ? { ...prev, preparing: false, prepareError: 'Não foi possível carregar os itens deste snapshot.' }
            : null
        );
        return;
      }
      setPendingRevert(
        buildPreparedPendingRevert({ snapshotId, optimizationId, record, comparison, optById })
      );
    } catch (err) {
      if (confirmSeqRef.current !== seq) return;
      setPendingRevert((prev) =>
        prev ? { ...prev, preparing: false, prepareError: err instanceof Error ? err.message : String(err) } : null
      );
    }
  };

  const cancelRevertConfirmation = () => {
    if (reverting) return;
    confirmSeqRef.current += 1;
    setPendingRevert(null);
  };

  /**
   * Única chamada de `backup.revert` da interface: `confirmed: true` só é enviado
   * após o aceite explícito do usuário no ConfirmDialog.
   */
  const executeConfirmedRevert = async () => {
    if (!pendingRevert || pendingRevert.preparing || pendingRevert.prepareError) return;
    const { snapshotId, optimizationId } = pendingRevert;
    setReverting(true);
    setErrorMessage(null);
    setStatusMessage(null);
    try {
      const rep = await window.coreshift.backup.revert({
        snapshotId,
        optimizationId,
        confirmed: true
      });
      const summaryText = `Reversão concluída: ${formatRevertSummaryPt(rep.summary)}`;
      const needsExplorerRestart = rep.items.some((item) => {
        if (item.status !== 'reverted') return false;
        return optById.get(item.optimizationId)?.restart === 'explorer';
      });
      setStatusMessage(summaryText);
      setRowRevertResults((prev) => ({
        ...prev,
        [snapshotId]: {
          report: rep,
          summaryText,
          needsExplorerRestart,
          restartingExplorer: false,
          explorerMsg: null
        }
      }));
      setPendingRevert(null);
      await load();
      if (activeSnapshotRef.current === snapshotId) {
        const seq = ++requestSeqRef.current;
        const shouldRefreshCompare = openView === 'compare' || openComparison?.snapshotId === snapshotId;
        setLoadingView(openView);
        setPanelError(null);
        try {
          const [refreshedRecord, refreshedCompare] = await Promise.all([
            window.coreshift.backup.get(snapshotId),
            shouldRefreshCompare ? window.coreshift.backup.compare(snapshotId) : Promise.resolve(null)
          ]);
          if (activeSnapshotRef.current !== snapshotId || requestSeqRef.current !== seq) return;
          if (refreshedRecord) setOpenRecord(refreshedRecord);
          if (refreshedCompare) setOpenComparison(refreshedCompare);
        } catch (refreshErr) {
          if (activeSnapshotRef.current !== snapshotId || requestSeqRef.current !== seq) return;
          setPanelError(refreshErr instanceof Error ? refreshErr.message : String(refreshErr));
        } finally {
          if (requestSeqRef.current === seq) {
            setLoadingView(null);
          }
        }
      }
    } catch (err) {
      setPendingRevert(null);
      setErrorMessage(err instanceof Error ? err.message : String(err));
    } finally {
      setReverting(false);
    }
  };

  const handleRestartExplorerForRow = async (snapshotId: string) => {
    setRowRevertResults((prev) => {
      const curr = prev[snapshotId];
      return curr ? { ...prev, [snapshotId]: { ...curr, restartingExplorer: true, explorerMsg: null } } : prev;
    });
    const explorerMsg = await runExplorerRestartSafe();
    setRowRevertResults((prev) => {
      const curr = prev[snapshotId];
      return curr ? { ...prev, [snapshotId]: { ...curr, restartingExplorer: false, explorerMsg } } : prev;
    });
  };

  const handleExport = async (id: string) => {
    setErrorMessage(null);
    try {
      const res = await window.coreshift.backup.exportJson(id);
      if (res.saved && res.path) setStatusMessage(`Backup exportado para: ${res.path}`);
    } catch (err) {
      setErrorMessage(err instanceof Error ? err.message : String(err));
    }
  };

  const handleImport = async () => {
    setErrorMessage(null);
    setStatusMessage(null);
    try {
      const res = await window.coreshift.backup.importJson();
      if (res.imported && res.snapshot) {
        setStatusMessage(
          `Backup importado (checksum SHA-256 sem corrupção detectada — não comprova a origem): ${res.snapshot.label}`
        );
        await load();
      }
    } catch (err) {
      setErrorMessage(err instanceof Error ? err.message : String(err));
    }
  };

  return (
    <div className="flex flex-col gap-[var(--space-panel-gap)]">
      <Panel
        title={`Snapshots de backup e restauração (${snapshots.length + debloatSnapshots.length + duplicateRemovals.length})`}
        actions={
          <SnapshotPanelHeaderActions
            loading={loading}
            onImport={() => void handleImport()}
            onRefresh={() => void load()}
          />
        }
        className="space-y-3"
      >
        {statusMessage && <Toast tone="safe" message={statusMessage} onDismiss={() => setStatusMessage(null)} />}
        {copiedFeedback && <Toast tone="safe" message={copiedFeedback} onDismiss={() => setCopiedFeedback(null)} />}
        {errorMessage && <Toast tone="danger" message={errorMessage} onDismiss={() => setErrorMessage(null)} />}
        {sectionErrors.snapshots && <Toast tone="danger" message={sectionErrors.snapshots} />}
        {sectionErrors.debloat && <Toast tone="danger" message={sectionErrors.debloat} />}
        {sectionErrors.duplicates && <Toast tone="danger" message={sectionErrors.duplicates} />}

        <div className="flex items-center justify-between flex-wrap gap-2">
          <div className="flex items-center gap-3 flex-wrap">
            <SegmentedControl
              ariaLabel="Filtrar snapshots por origem"
              options={SNAPSHOT_ORIGIN_OPTIONS}
              value={originFilter}
              onChange={setOriginFilter}
            />
            {(snapshots.length > 0 || debloatSnapshots.length > 0 || duplicateRemovals.length > 0) && (
              <Checkbox
                label="Somente com itens ativos"
                checked={onlyActive}
                onChange={(e) => {
                  setOnlyActive(e.target.checked);
                  setVisibleCount(SNAPSHOTS_PAGE_SIZE);
                }}
              />
            )}
          </div>
          {(originFilter === 'all' || originFilter === 'optimizations') && snapshots.length > 0 && (
            <span className="text-[12px] tabular-nums text-[var(--text-secondary)]">
              Exibindo {paginated.visibleItems.length} de {paginated.totalFiltered}
            </span>
          )}
        </div>

        {(originFilter === 'debloat' || (originFilter === 'all' && debloatSnapshots.length > 0)) && (
          <div className="space-y-1.5">
            {originFilter === 'all' && (
              <div className="text-[12px] font-semibold text-[var(--text-secondary)] px-1">
                Debloat ({debloatSnapshots.length})
              </div>
            )}
            <DebloatSnapshotListSection
              snapshots={debloatSnapshots}
              onlyActive={onlyActive}
              onReloadAll={load}
              onError={setErrorMessage}
            />
          </div>
        )}

        {(originFilter === 'duplicates' || (originFilter === 'all' && duplicateRemovals.length > 0)) && (
          <div className="space-y-1.5">
            {originFilter === 'all' && (
              <div className="text-[12px] font-semibold text-[var(--text-secondary)] px-1">
                Duplicados ({duplicateRemovals.length})
              </div>
            )}
            <DuplicateRemovalsHistorySection
              batches={duplicateRemovals}
              onlyActive={onlyActive}
              onReloadAll={load}
              onStatus={setStatusMessage}
              onError={setErrorMessage}
            />
          </div>
        )}

        {(originFilter === 'all' || originFilter === 'optimizations') && (snapshots.length === 0 ? (
          originFilter === 'optimizations' || (debloatSnapshots.length === 0 && duplicateRemovals.length === 0) ? (
            <SnapshotEmptyState filteredEmpty={false} />
          ) : null
        ) : paginated.totalFiltered === 0 ? (
          <SnapshotEmptyState filteredEmpty />
        ) : (
          <div className="space-y-4">
            {paginated.groups.map((dayGroup) => (
              <div key={dayGroup.dayKey} className="space-y-1.5" data-snapshot-day-group={dayGroup.label}>
                <div className="text-[12px] font-semibold text-[var(--text-secondary)] px-1">
                  {dayGroup.label}
                </div>
                <List ariaLabel={`Snapshots de ${dayGroup.label}`}>
                  {dayGroup.items.map((s) => {
                    const isOpen = openSnapshotId === s.id;
                    const panelId = `snapshot-panel-${s.id}`;
                    const isLoadingItems = isOpen && loadingView === 'items';
                    const displayTitle = formatSnapshotDisplayTitle({
                      label: s.label,
                      optimizationCount: s.optimizationCount,
                      sourceProfile: s.sourceProfile
                    });
                    const revertedPhrase = formatRevertedCountPhrase(s.revertedCount, s.optimizationCount);
                    const rowRes = rowRevertResults[s.id];

                    return (
                      <ListRow
                        key={s.id}
                        selected={isOpen}
                        className="flex-col items-stretch gap-3 py-3 text-[12.5px]"
                        data-snapshot-id={s.id}
                      >
                        <div
                          ref={(el) => {
                            rowRefs.current[s.id] = el;
                          }}
                          className="flex items-center justify-between flex-wrap gap-3"
                        >
                          <div className="min-w-0 space-y-0.5 flex-1">
                            <div className="flex items-center gap-2 flex-wrap">
                              <span className="font-semibold text-[var(--text-primary)]">{displayTitle.title}</span>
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
                              <span className="tabular-nums text-[12px] text-[var(--text-secondary)]">
                                {revertedPhrase}
                              </span>
                            </div>
                            <div className="text-[12px] tabular-nums text-[var(--text-muted)]">
                              {formatDateTime(s.createdAt)}
                            </div>
                          </div>

                          <div className="flex items-center gap-1.5 flex-wrap shrink-0">
                            <Button
                              size="sm"
                              variant="secondary"
                              loading={isLoadingItems}
                              aria-expanded={isOpen && openView === 'items'}
                              aria-controls={panelId}
                              onClick={() => handleToggleAction(s.id, 'items')}
                            >
                              Ver itens
                            </Button>
                            <SnapshotActionsMenu
                              snapshot={s}
                              label="Mais ações"
                              onCompare={() => handleToggleAction(s.id, 'compare')}
                              onExport={() => void handleExport(s.id)}
                              onCopy={(text, lbl) => void handleCopyText(text, lbl)}
                            />
                            {!s.integrityOk ? (
                              <span className="px-2.5 py-1 rounded-[var(--radius-control)] text-[11px] font-medium bg-[var(--risk-experimental-bg)] text-[var(--risk-experimental)]">
                                Integridade inválida: restauração bloqueada
                              </span>
                            ) : s.revertedCount >= s.optimizationCount ? (
                              <span className="px-2.5 py-1 rounded-[var(--radius-control)] text-[11px] font-medium bg-[var(--neutral-bg)] text-[var(--text-muted)]">
                                Tudo revertido
                              </span>
                            ) : (
                              <Button
                                size="sm"
                                variant={isOpen ? 'primary' : 'secondary'}
                                icon={<RotateCcw className="w-3 h-3" />}
                                onClick={() => void requestRevertConfirmation(s.id)}
                              >
                                Restaurar lote
                              </Button>
                            )}
                          </div>
                        </div>

                        {rowRes && (
                          <SnapshotRowRevertResult
                            rowRes={rowRes}
                            onRestartExplorer={() => void handleRestartExplorerForRow(s.id)}
                          />
                        )}

                        {isOpen && (
                          <div
                            id={panelId}
                            data-testid="snapshot-expanded-panel"
                            className="pt-3 border-t border-[var(--border-subtle)] space-y-3"
                          >
                            <div className="flex items-center justify-between flex-wrap gap-2">
                              <SegmentedControl
                                ariaLabel="Visão do snapshot"
                                options={SNAPSHOT_VIEW_OPTIONS}
                                value={openView}
                                onChange={handleSwitchView}
                              />
                              <Button size="sm" variant="ghost" onClick={closeExpandedPanel}>
                                Fechar
                              </Button>
                            </div>

                            {loadingView !== null ? (
                              <div
                                className="flex items-center gap-2 py-4 px-3 rounded-[var(--radius-control)] bg-[var(--bg-surface)] border border-[var(--border-subtle)] text-[12.5px] text-[var(--text-secondary)]"
                                role="status"
                                aria-live="polite"
                              >
                                <Loader2 className="w-4 h-4 animate-spin text-[var(--accent)]" aria-hidden="true" />
                                <span>Lendo o Registro…</span>
                              </div>
                            ) : panelError ? (
                              <div
                                role="alert"
                                className="flex items-center justify-between flex-wrap gap-2 py-3 px-3 rounded-[var(--radius-control)] bg-[var(--bg-surface)] border border-[var(--danger)] text-[12.5px]"
                              >
                                <div className="flex items-center gap-2 text-[var(--danger)] min-w-0">
                                  <AlertTriangle className="w-4 h-4 shrink-0" aria-hidden="true" />
                                  <span>{panelError}</span>
                                </div>
                                <Button
                                  size="sm"
                                  variant="secondary"
                                  onClick={() => void loadSnapshotView(s.id, openView)}
                                >
                                  Tentar de novo
                                </Button>
                              </div>
                            ) : openView === 'items' && openRecord?.id === s.id ? (
                              <SnapshotItemsView
                                record={openRecord}
                                optById={optById}
                                onRevertItem={(snapId, optId) => void requestRevertConfirmation(snapId, optId)}
                              />
                            ) : openView === 'compare' && openComparison?.snapshotId === s.id ? (
                              <SnapshotCompareView
                                comparison={openComparison}
                                optById={optById}
                                onRestoreOriginal={(snapId, optId) => void requestRevertConfirmation(snapId, optId)}
                              />
                            ) : null}

                            <SnapshotTechDetails
                              snapshot={s}
                              rawLabel={displayTitle.rawLabel}
                              hasNormalizedDifference={displayTitle.hasNormalizedDifference}
                              onCopy={(text, lbl) => void handleCopyText(text, lbl)}
                            />
                          </div>
                        )}
                      </ListRow>
                    );
                  })}
                </List>
              </div>
            ))}

            {paginated.remainingCount > 0 && (
              <div className="flex justify-center pt-1">
                <Button
                  size="sm"
                  variant="secondary"
                  onClick={() => setVisibleCount((c) => c + SNAPSHOTS_PAGE_SIZE)}
                >
                  Mostrar mais ({pluralPt(paginated.remainingCount, 'restante', 'restantes')})
                </Button>
              </div>
            )}
          </div>
        ))}
      </Panel>

      {sectionErrors.maintenance && (
        <Toast tone="danger" message={sectionErrors.maintenance} />
      )}
      <MaintenanceHistorySection runs={maintenanceRuns} />

      <HistoryOperationsLogsPanels
        operations={operations}
        logs={logs}
        level={level}
        operationsError={sectionErrors.operations}
        logsError={sectionErrors.logs}
        onChangeLevel={setLevel}
        onOpenLogsFolder={() => void window.coreshift.app.openLogsFolder()}
      />

      <ConfirmDialog
        open={pendingRevert !== null}
        title={
          pendingRevert?.mode === 'item'
            ? 'Confirmar reversão de item'
            : 'Confirmar restauração do lote'
        }
        description={
          pendingRevert?.mode === 'item'
            ? `Os valores originais de "${pendingRevert.toRevert[0]?.name ?? pendingRevert.optimizationId ?? ''}" serão restaurados no Registro do Windows.`
            : pendingRevert
              ? `As otimizações ativas do snapshot "${pendingRevert.snapshotLabel}" serão desfeitas para o estado original.`
              : undefined
        }
        confirmLabel={
          pendingRevert?.mode === 'item'
            ? 'Reverter item'
            : `Restaurar ${pluralPt(pendingRevert?.toRevert.length ?? 0, 'otimização', 'otimizações')}`
        }
        confirmLoading={reverting}
        confirmDisabled={
          !pendingRevert ||
          pendingRevert.preparing ||
          Boolean(pendingRevert.prepareError) ||
          pendingRevert.toRevert.length === 0
        }
        onCancel={cancelRevertConfirmation}
        onConfirm={() => void executeConfirmedRevert()}
      >
        <SnapshotRevertDialogBody pendingRevert={pendingRevert} />
      </ConfirmDialog>
    </div>
  );
}
