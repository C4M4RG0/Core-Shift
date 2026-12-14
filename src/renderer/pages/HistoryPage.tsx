import { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  Copy,
  Download,
  FolderOpen,
  GitCompare,
  Loader2,
  MoreHorizontal,
  RefreshCw,
  RotateCcw,
  ShieldCheck,
  Upload
} from 'lucide-react';
import type { LogEntry, LogLevel, OperationRecord } from '@shared/types/app';
import type {
  BackupSnapshotRecord,
  BackupSnapshotSummary,
  RevertExecutionReport,
  SnapshotComparisonReport,
  SnapshotDriftItem
} from '@shared/types/backup';
import type { RestartRequirement } from '@shared/types/optimization';
import {
  Button,
  Checkbox,
  ConfirmDialog,
  EmptyState,
  List,
  ListRow,
  Panel,
  SegmentedControl,
  Select,
  Toast,
  type SegmentedOption
} from '@renderer/components/ui';
import { formatRevertSummaryPt, pluralPt } from '@shared/lib/plural-pt';
import { formatDateTime } from '@renderer/lib/format';
import {
  filterAndPaginateSnapshots,
  formatRevertedCountPhrase,
  formatSnapshotDisplayTitle
} from '@renderer/lib/snapshot-list';
import { SnapshotCompareView, SnapshotItemsView } from '@renderer/components/SnapshotDetailPanels';
import { useAppStore } from '@renderer/stores/useAppStore';

type SnapshotDetailView = 'items' | 'compare';

const SNAPSHOT_VIEW_OPTIONS: readonly SegmentedOption<SnapshotDetailView>[] = [
  { value: 'items', label: 'Itens' },
  { value: 'compare', label: 'Comparação com o estado atual' }
];

const LOG_LEVEL_OPTIONS = [
  { value: 'all', label: 'Todos os níveis' },
  { value: 'info', label: 'Info' },
  { value: 'warn', label: 'Aviso' },
  { value: 'error', label: 'Erro' },
  { value: 'debug', label: 'Debug' }
];

interface PendingRevertState {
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

interface RowRevertResult {
  report: RevertExecutionReport;
  summaryText: string;
  needsExplorerRestart: boolean;
  restartingExplorer: boolean;
  explorerMsg: string | null;
}

const SNAPSHOTS_PAGE_SIZE = 10;

interface SnapshotActionsMenuProps {
  snapshot: BackupSnapshotSummary;
  onCompare: () => void;
  onExport: () => void;
  onCopy: (text: string, label: string) => void;
}

function SnapshotActionsMenu({ snapshot, onCompare, onExport, onCopy }: SnapshotActionsMenuProps) {
  const [open, setOpen] = useState(false);
  const containerRef = useRef<HTMLDivElement | null>(null);
  const itemRefs = useRef<Array<HTMLButtonElement | null>>([]);

  useEffect(() => {
    if (!open) return;
    const onDocMouseDown = (e: MouseEvent) => {
      if (containerRef.current && !containerRef.current.contains(e.target as Node)) {
        setOpen(false);
      }
    };
    const onDocKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        setOpen(false);
      }
    };
    document.addEventListener('mousedown', onDocMouseDown);
    document.addEventListener('keydown', onDocKeyDown);
    setTimeout(() => itemRefs.current[0]?.focus(), 0);
    return () => {
      document.removeEventListener('mousedown', onDocMouseDown);
      document.removeEventListener('keydown', onDocKeyDown);
    };
  }, [open]);

  const menuItems = [
    { label: 'Comparar atual', icon: <GitCompare className="w-3.5 h-3.5" />, action: onCompare },
    { label: 'Exportar (.json)', icon: <Download className="w-3.5 h-3.5" />, action: onExport },
    {
      label: 'Copiar ID',
      icon: <Copy className="w-3.5 h-3.5" />,
      action: () => onCopy(snapshot.id, 'ID do snapshot')
    },
    {
      label: 'Copiar SHA-256',
      icon: <Copy className="w-3.5 h-3.5" />,
      action: () => onCopy(snapshot.sha256, 'Hash SHA-256')
    }
  ];

  const handleItemKeyDown = (idx: number) => (e: React.KeyboardEvent<HTMLButtonElement>) => {
    if (e.key === 'ArrowDown') {
      e.preventDefault();
      itemRefs.current[(idx + 1) % menuItems.length]?.focus();
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      itemRefs.current[(idx - 1 + menuItems.length) % menuItems.length]?.focus();
    } else if (e.key === 'Home') {
      e.preventDefault();
      itemRefs.current[0]?.focus();
    } else if (e.key === 'End') {
      e.preventDefault();
      itemRefs.current[menuItems.length - 1]?.focus();
    }
  };

  return (
    <div ref={containerRef} className="relative">
      <Button
        size="sm"
        variant="secondary"
        aria-haspopup="menu"
        aria-expanded={open}
        icon={<MoreHorizontal className="w-3.5 h-3.5" />}
        onClick={() => setOpen((v) => !v)}
      >
        Mais ações
      </Button>
      {open && (
        <div
          role="menu"
          aria-label={`Mais ações para ${snapshot.id}`}
          className="absolute right-0 mt-1 z-30 min-w-[180px] rounded-[var(--radius-control)] border border-[var(--border-strong)] bg-[var(--bg-surface)] py-1 shadow-lg"
        >
          {menuItems.map((mi, idx) => (
            <Button
              key={mi.label}
              ref={(el) => {
                itemRefs.current[idx] = el;
              }}
              size="sm"
              variant="ghost"
              role="menuitem"
              icon={mi.icon}
              onKeyDown={handleItemKeyDown(idx)}
              onClick={() => {
                setOpen(false);
                mi.action();
              }}
              className="w-full justify-start rounded-none px-3 text-[12px]"
            >
              {mi.label}
            </Button>
          ))}
        </div>
      )}
    </div>
  );
}

export function HistoryPage() {
  const reducedMotionSetting = useAppStore((s) => s.settings?.reducedMotion ?? false);
  const optimizations = useAppStore((s) => s.optimizations);
  const optById = useMemo(
    () => new Map(optimizations.map((o) => [o.id, o])),
    [optimizations]
  );
  const [snapshots, setSnapshots] = useState<BackupSnapshotSummary[]>([]);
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
  const [level, setLevel] = useState<LogLevel | 'all'>('all');
  const [loading, setLoading] = useState(false);
  const [onlyActive, setOnlyActive] = useState(false);
  const [visibleCount, setVisibleCount] = useState(SNAPSHOTS_PAGE_SIZE);
  const [copiedFeedback, setCopiedFeedback] = useState<string | null>(null);

  const handleCopyText = async (text: string, label: string) => {
    try {
      await navigator.clipboard?.writeText(text);
      setCopiedFeedback(`${label} copiado.`);
      setTimeout(() => setCopiedFeedback(null), 2000);
    } catch {
      // Clipboard indisponível
    }
  };

  const paginated = useMemo(
    () => filterAndPaginateSnapshots(snapshots, { onlyActive, visibleCount }),
    [snapshots, onlyActive, visibleCount]
  );

  const activeSnapshotRef = useRef<string | null>(null);
  const requestSeqRef = useRef(0);
  const confirmSeqRef = useRef(0);
  const rowRefs = useRef<Record<string, HTMLDivElement | null>>({});

  const load = async () => {
    setLoading(true);
    try {
      const [snaps, l, o] = await Promise.all([
        window.coreshift.backup.list(),
        window.coreshift.logs.list({ limit: 200, level: level === 'all' ? undefined : level }),
        window.coreshift.logs.operations(50)
      ]);
      setSnapshots(snaps);
      setLogs(l);
      setOperations(o);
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
    const isOpeningDifferent = openSnapshotId !== id;
    if (isOpeningDifferent) {
      // Rola a linha para a área visível assim que abrir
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
    setPendingRevert({
      snapshotId,
      snapshotLabel: snapSummary?.label ?? snapshotId,
      optimizationId,
      mode: optimizationId ? 'item' : 'batch',
      preparing: true,
      prepareError: null,
      toRevert: [],
      alreadyReverted: [],
      externallyModified: []
    });

    try {
      const [record, cmp] = await Promise.all([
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

      const relevantEntries = optimizationId
        ? record.payload.entries.filter((e) => e.optimizationId === optimizationId)
        : record.payload.entries;

      const toRevert = relevantEntries
        .filter((e) => e.revertedAt === null || Boolean(optimizationId))
        .map((e) => ({
          id: e.optimizationId,
          name: e.optimizationName,
          restart: (optById.get(e.optimizationId)?.restart ?? 'none') as RestartRequirement
        }));

      const alreadyReverted = optimizationId
        ? []
        : relevantEntries
            .filter((e) => e.revertedAt !== null)
            .map((e) => ({ id: e.optimizationId, name: e.optimizationName }));

      const targetIds = new Set(toRevert.map((i) => i.id));
      const externallyModified = (cmp?.items ?? []).filter(
        (i) => i.status === 'externally-modified' && targetIds.has(i.optimizationId)
      );

      setPendingRevert({
        snapshotId,
        snapshotLabel: record.label,
        optimizationId,
        mode: optimizationId ? 'item' : 'batch',
        preparing: false,
        prepareError: null,
        toRevert,
        alreadyReverted,
        externallyModified
      });
    } catch (err) {
      if (confirmSeqRef.current !== seq) return;
      setPendingRevert((prev) =>
        prev
          ? {
              ...prev,
              preparing: false,
              prepareError: err instanceof Error ? err.message : String(err)
            }
          : null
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
      // Recarrega a área aberta (itens e comparação) se o snapshot revertido estiver aberto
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
      if (!curr) return prev;
      return { ...prev, [snapshotId]: { ...curr, restartingExplorer: true, explorerMsg: null } };
    });
    try {
      const res = await window.coreshift.tools.restartExplorer();
      setRowRevertResults((prev) => {
        const curr = prev[snapshotId];
        if (!curr) return prev;
        return { ...prev, [snapshotId]: { ...curr, restartingExplorer: false, explorerMsg: res.message } };
      });
    } catch {
      setRowRevertResults((prev) => {
        const curr = prev[snapshotId];
        if (!curr) return prev;
        return {
          ...prev,
          [snapshotId]: {
            ...curr,
            restartingExplorer: false,
            explorerMsg:
              'Não foi possível reiniciar o Windows Explorer. Reinicie manualmente pelo Gerenciador de Tarefas.'
          }
        };
      });
    }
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
        setStatusMessage(`Backup importado com integridade SHA-256 verificada: ${res.snapshot.label}`);
        await load();
      }
    } catch (err) {
      setErrorMessage(err instanceof Error ? err.message : String(err));
    }
  };

  return (
    <div className="flex flex-col gap-[var(--space-panel-gap)]">
      <Panel
        title={`Snapshots de backup e restauração (${snapshots.length})`}
        actions={
          <div className="flex items-center gap-2">
            <Button
              size="sm"
              variant="secondary"
              icon={<Upload className="w-3.5 h-3.5" />}
              onClick={() => void handleImport()}
            >
              Importar backup (.json)
            </Button>
            <Button
              size="sm"
              variant="secondary"
              loading={loading}
              icon={<RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />}
              onClick={() => void load()}
            >
              Atualizar
            </Button>
          </div>
        }
        className="space-y-3"
      >
        {statusMessage && <Toast tone="safe" message={statusMessage} onDismiss={() => setStatusMessage(null)} />}
        {copiedFeedback && <Toast tone="safe" message={copiedFeedback} onDismiss={() => setCopiedFeedback(null)} />}
        {errorMessage && <Toast tone="danger" message={errorMessage} onDismiss={() => setErrorMessage(null)} />}

        {snapshots.length > 0 && (
          <div className="flex items-center justify-between flex-wrap gap-2">
            <Checkbox
              label="Somente com itens ativos"
              checked={onlyActive}
              onChange={(e) => {
                setOnlyActive(e.target.checked);
                setVisibleCount(SNAPSHOTS_PAGE_SIZE);
              }}
            />
            <span className="text-[12px] tabular-nums text-[var(--text-secondary)]">
              Exibindo {paginated.visibleItems.length} de {paginated.totalFiltered}
            </span>
          </div>
        )}

        {snapshots.length === 0 ? (
          <EmptyState
            icon={<ShieldCheck className="w-5 h-5" />}
            title="Nenhum snapshot criado ainda"
            description="Snapshots são gerados automaticamente antes de qualquer aplicação na tela Otimizações."
          />
        ) : paginated.totalFiltered === 0 ? (
          <EmptyState
            icon={<ShieldCheck className="w-5 h-5" />}
            title="Nenhum snapshot com itens ativos"
            description="Todas as otimizações dos snapshots salvos já foram revertidas. Desmarque o filtro para ver o histórico completo."
          />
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

                        {rowRevertResults[s.id] && (() => {
                          const rowRes = rowRevertResults[s.id]!;
                          const hasFail = rowRes.report.summary.failed > 0;
                          return (
                            <div
                              data-testid="snapshot-revert-result"
                              className={`rounded-[var(--radius-control)] border px-3 py-2 text-[12px] space-y-1.5 bg-[var(--bg-surface)] ${
                                hasFail ? 'border-[var(--risk-moderate)]' : 'border-[var(--ok)]'
                              }`}
                            >
                              <div className="flex items-center justify-between flex-wrap gap-2">
                                <div
                                  className={`flex items-center gap-2 font-medium ${
                                    hasFail ? 'text-[var(--risk-moderate)]' : 'text-[var(--ok)]'
                                  }`}
                                >
                                  {hasFail ? (
                                    <AlertTriangle className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                                  ) : (
                                    <CheckCircle2 className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                                  )}
                                  <span>{rowRes.summaryText}</span>
                                </div>
                                {rowRes.needsExplorerRestart && (
                                  <Button
                                    size="sm"
                                    variant="secondary"
                                    loading={rowRes.restartingExplorer}
                                    onClick={() => void handleRestartExplorerForRow(s.id)}
                                  >
                                    {rowRes.restartingExplorer
                                      ? 'Reiniciando Explorer…'
                                      : 'Reiniciar Windows Explorer'}
                                  </Button>
                                )}
                              </div>
                              {rowRes.explorerMsg && (
                                <div className="text-[11px] text-[var(--text-secondary)]">{rowRes.explorerMsg}</div>
                              )}
                            </div>
                          );
                        })()}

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

                            <details className="text-[11px] text-[var(--text-muted)] pt-1">
                              <summary className="cursor-pointer select-none text-[var(--text-secondary)] hover:text-[var(--text-primary)]">
                                Detalhes técnicos do snapshot (ID e SHA-256)
                              </summary>
                              <div className="mt-1.5 space-y-1.5 pl-2 border-l border-[var(--border-subtle)]">
                                <div className="flex items-center gap-2 flex-wrap">
                                  <span>ID:</span>
                                  <span className="mono-num selectable text-[var(--text-secondary)]">{s.id}</span>
                                  <Button
                                    size="sm"
                                    variant="ghost"
                                    className="h-[22px] px-1.5 text-[11px]"
                                    icon={<Copy className="w-3 h-3" />}
                                    onClick={() => void handleCopyText(s.id, 'ID do snapshot')}
                                  >
                                    Copiar ID
                                  </Button>
                                </div>
                                <div className="flex items-center gap-2 flex-wrap">
                                  <span>SHA-256:</span>
                                  <span className="mono-num selectable text-[var(--text-secondary)] break-all">
                                    {s.sha256}
                                  </span>
                                  <Button
                                    size="sm"
                                    variant="ghost"
                                    className="h-[22px] px-1.5 text-[11px]"
                                    icon={<Copy className="w-3 h-3" />}
                                    onClick={() => void handleCopyText(s.sha256, 'Hash SHA-256')}
                                  >
                                    Copiar SHA-256
                                  </Button>
                                </div>
                                {displayTitle.hasNormalizedDifference && (
                                  <div>
                                    <span>Rótulo gravado: </span>
                                    <span className="text-[var(--text-secondary)]">{displayTitle.rawLabel}</span>
                                  </div>
                                )}
                              </div>
                            </details>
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
        )}
      </Panel>

      <Panel title="Operações registradas">
        {operations.length > 0 ? (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-[12.5px] border-collapse">
              <thead>
                <tr className="text-[var(--text-muted)] border-b border-[var(--border-subtle)] text-[11px]">
                  <th className="py-1.5 pr-3 font-medium">Data / Hora</th>
                  <th className="py-1.5 pr-3 font-medium">Tipo</th>
                  <th className="py-1.5 pr-3 font-medium">Resumo</th>
                  <th className="py-1.5 font-medium">IDs</th>
                </tr>
              </thead>
              <tbody>
                {operations.map((op) => (
                  <tr key={op.id} className="border-b border-[var(--border-subtle)] last:border-0">
                    <td className="py-1.5 pr-3 mono-num whitespace-nowrap">{formatDateTime(op.ts)}</td>
                    <td className="py-1.5 pr-3 text-[11px] font-medium">{op.kind}</td>
                    <td className="py-1.5 pr-3">{op.summary}</td>
                    <td className="py-1.5 mono-num text-[11px] text-[var(--text-secondary)]">
                      {pluralPt(op.optimizationIds.length, 'item', 'itens')}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : (
          <div className="text-[12.5px] text-[var(--text-muted)]">Nenhuma operação registrada ainda.</div>
        )}
      </Panel>

      <Panel
        title="Logs locais (SQLite)"
        actions={
          <div className="flex items-end gap-2">
            <Select
              label="Nível"
              value={level}
              onChange={(e) => setLevel(e.target.value as LogLevel | 'all')}
              options={LOG_LEVEL_OPTIONS}
            />
            <Button
              size="sm"
              variant="secondary"
              icon={<FolderOpen className="w-3.5 h-3.5" />}
              onClick={() => void window.coreshift.app.openLogsFolder()}
            >
              Abrir pasta de logs
            </Button>
          </div>
        }
      >
        <div className="max-h-80 overflow-y-auto space-y-1 font-mono text-[11px] selectable">
          {logs.length > 0 ? (
            logs.map((entry) => (
              <div
                key={entry.id}
                className="px-2.5 py-1.5 rounded-[var(--radius-control)] bg-[var(--bg-elevated)] flex items-baseline gap-2.5"
              >
                <span className="text-[var(--text-muted)] shrink-0">{formatDateTime(entry.ts)}</span>
                <span
                  className={`font-semibold shrink-0 w-12 ${
                    entry.level === 'error'
                      ? 'text-[var(--danger)]'
                      : entry.level === 'warn'
                        ? 'text-[var(--warn)]'
                        : 'text-[var(--accent)]'
                  }`}
                >
                  {entry.level}
                </span>
                <span className="text-[var(--text-secondary)] shrink-0">[{entry.scope}]</span>
                <span className="text-[var(--text-primary)] break-all">{entry.message}</span>
              </div>
            ))
          ) : (
            <div className="text-[12.5px] text-[var(--text-muted)] font-sans">Nenhum log encontrado.</div>
          )}
        </div>
      </Panel>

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
        {pendingRevert?.preparing ? (
          <div
            className="flex items-center gap-2 py-3 px-3 rounded-[var(--radius-control)] bg-[var(--bg-elevated)] text-[var(--text-secondary)]"
            role="status"
          >
            <Loader2 className="w-4 h-4 animate-spin text-[var(--accent)]" aria-hidden="true" />
            <span>Verificando o estado atual no Registro…</span>
          </div>
        ) : pendingRevert?.prepareError ? (
          <div className="rounded-[var(--radius-control)] border border-[var(--danger)] bg-[var(--risk-experimental-bg)] px-3 py-2 text-[var(--danger)]">
            {pendingRevert.prepareError}
          </div>
        ) : pendingRevert ? (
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

            {(() => {
              const needsReboot = pendingRevert.toRevert.some(
                (i) => i.restart === 'reboot' || i.restart === 'logoff'
              );
              const needsExplorer = pendingRevert.toRevert.some((i) => i.restart === 'explorer');
              if (!needsReboot && !needsExplorer) return null;
              return (
                <div className="rounded-[var(--radius-control)] border border-[var(--border-subtle)] bg-[var(--bg-elevated)] px-3 py-2 text-[11.5px] text-[var(--text-secondary)]">
                  {needsReboot
                    ? 'Alguma otimização deste conjunto exige reiniciar o PC ou encerrar a sessão para que a reversão tenha efeito completo.'
                    : 'Alguma otimização deste conjunto exige reiniciar o Windows Explorer após a reversão.'}
                </div>
              );
            })()}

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
        ) : null}
      </ConfirmDialog>
    </div>
  );
}
