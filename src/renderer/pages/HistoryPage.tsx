import { useEffect, useRef, useState } from 'react';
import {
  AlertTriangle,
  Download,
  FolderOpen,
  GitCompare,
  Loader2,
  RefreshCw,
  RotateCcw,
  ShieldCheck,
  Upload
} from 'lucide-react';
import type { LogEntry, LogLevel, OperationRecord } from '@shared/types/app';
import type {
  BackupSnapshotRecord,
  BackupSnapshotSummary,
  SnapshotComparisonReport
} from '@shared/types/backup';
import {
  Button,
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

export function HistoryPage() {
  const reducedMotionSetting = useAppStore((s) => s.settings?.reducedMotion ?? false);
  const [snapshots, setSnapshots] = useState<BackupSnapshotSummary[]>([]);
  const [openSnapshotId, setOpenSnapshotId] = useState<string | null>(null);
  const [openView, setOpenView] = useState<SnapshotDetailView>('items');
  const [openRecord, setOpenRecord] = useState<BackupSnapshotRecord | null>(null);
  const [openComparison, setOpenComparison] = useState<SnapshotComparisonReport | null>(null);
  const [loadingView, setLoadingView] = useState<SnapshotDetailView | null>(null);
  const [panelError, setPanelError] = useState<string | null>(null);
  const [statusMessage, setStatusMessage] = useState<string | null>(null);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  const [logs, setLogs] = useState<LogEntry[]>([]);
  const [operations, setOperations] = useState<OperationRecord[]>([]);
  const [level, setLevel] = useState<LogLevel | 'all'>('all');
  const [loading, setLoading] = useState(false);

  const activeSnapshotRef = useRef<string | null>(null);
  const requestSeqRef = useRef(0);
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

  const handleRevert = async (snapshotId: string, optimizationId?: string) => {
    setErrorMessage(null);
    setStatusMessage(null);
    try {
      const rep = await window.coreshift.backup.revert({
        snapshotId,
        optimizationId,
        confirmed: true
      });
      setStatusMessage(`Reversão concluída: ${formatRevertSummaryPt(rep.summary)}`);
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
      setErrorMessage(err instanceof Error ? err.message : String(err));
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
        {errorMessage && <Toast tone="danger" message={errorMessage} onDismiss={() => setErrorMessage(null)} />}

        {snapshots.length === 0 ? (
          <EmptyState
            icon={<ShieldCheck className="w-5 h-5" />}
            title="Nenhum snapshot criado ainda"
            description="Snapshots são gerados automaticamente antes de qualquer aplicação na tela Otimizações."
          />
        ) : (
          <List ariaLabel="Snapshots de backup e restauração">
            {snapshots.map((s) => {
              const isOpen = openSnapshotId === s.id;
              const panelId = `snapshot-panel-${s.id}`;
              const isLoadingItems = isOpen && loadingView === 'items';
              const isLoadingCompare = isOpen && loadingView === 'compare';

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
                        <span className="font-semibold text-[var(--text-primary)]">{s.label}</span>
                        <span
                          className={`px-2 py-0.5 rounded-[var(--radius-control)] text-[11px] font-medium ${
                            s.integrityOk
                              ? 'bg-[var(--risk-safe-bg)] text-[var(--risk-safe)]'
                              : 'bg-[var(--risk-experimental-bg)] text-[var(--risk-experimental)]'
                          }`}
                        >
                          {s.integrityOk ? 'SHA-256 OK' : 'Integridade inválida'}
                        </span>
                        <span className="mono-num text-[11px] text-[var(--text-secondary)]">
                          {s.revertedCount}/{s.optimizationCount}{' '}
                          {s.optimizationCount === 1 ? 'revertida' : 'revertidas'}
                        </span>
                      </div>
                      <div className="text-[11px] text-[var(--text-muted)] mono-num">
                        {formatDateTime(s.createdAt)} • ID: {s.id.slice(0, 18)} • SHA-256: {s.sha256.slice(0, 16)}…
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
                      <Button
                        size="sm"
                        variant="secondary"
                        loading={isLoadingCompare}
                        aria-expanded={isOpen && openView === 'compare'}
                        aria-controls={panelId}
                        icon={<GitCompare className="w-3 h-3" />}
                        onClick={() => handleToggleAction(s.id, 'compare')}
                      >
                        Comparar atual
                      </Button>
                      <Button
                        size="sm"
                        variant="secondary"
                        icon={<Download className="w-3 h-3" />}
                        onClick={() => void handleExport(s.id)}
                      >
                        Exportar
                      </Button>
                      <Button
                        size="sm"
                        variant="primary"
                        disabled={!s.integrityOk || s.revertedCount >= s.optimizationCount}
                        icon={<RotateCcw className="w-3 h-3" />}
                        onClick={() => void handleRevert(s.id)}
                      >
                        Restaurar lote
                      </Button>
                    </div>
                  </div>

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
                        <div className="rounded-[var(--radius-control)] bg-[var(--bg-surface)] border border-[var(--border-subtle)] overflow-hidden">
                          <List ariaLabel="Itens do snapshot" className="border-0">
                            {openRecord.payload.entries.map((e) => (
                              <ListRow key={e.optimizationId} className="py-2.5 px-3 text-[12.5px]">
                                <div>
                                  <div className="font-medium text-[var(--text-primary)]">{e.optimizationName}</div>
                                  <div className="text-[11px] text-[var(--text-muted)] mono-num">
                                    {e.optimizationId} • {pluralPt(e.changes.length, 'entrada', 'entradas')} •{' '}
                                    {e.revertedAt ? `Revertida em ${formatDateTime(e.revertedAt)}` : 'Ativa'}
                                  </div>
                                </div>
                                <Button
                                  size="sm"
                                  variant="secondary"
                                  disabled={e.revertedAt !== null}
                                  icon={<RotateCcw className="w-3 h-3" />}
                                  onClick={() => void handleRevert(openRecord.id, e.optimizationId)}
                                >
                                  Reverter item
                                </Button>
                              </ListRow>
                            ))}
                          </List>
                        </div>
                      ) : openView === 'compare' && openComparison?.snapshotId === s.id ? (
                        <div className="rounded-[var(--radius-control)] bg-[var(--bg-surface)] border border-[var(--border-subtle)] p-3 space-y-2.5">
                          <div className="text-[12px] font-medium text-[var(--text-secondary)]">
                            Comparação com estado atual ({openComparison.counts.matchesApplied} aplicada,{' '}
                            {openComparison.counts.matchesOriginal} original,{' '}
                            {openComparison.counts.externallyModified} alterada externamente)
                          </div>
                          <div className="overflow-x-auto">
                            <table className="w-full text-left border-collapse text-[11px]">
                              <thead>
                                <tr className="text-[var(--text-muted)] border-b border-[var(--border-subtle)]">
                                  <th className="py-1 pr-3 font-medium">Chave</th>
                                  <th className="py-1 pr-3 font-medium">Original</th>
                                  <th className="py-1 pr-3 font-medium">Aplicado</th>
                                  <th className="py-1 pr-3 font-medium">Atual</th>
                                  <th className="py-1 font-medium">Estado</th>
                                </tr>
                              </thead>
                              <tbody>
                                {openComparison.items.map((i, idx) => (
                                  <tr key={idx} className="border-b border-[var(--border-subtle)] last:border-0">
                                    <td className="py-1.5 pr-3 mono-num">{i.keyPath}</td>
                                    <td className="py-1.5 pr-3 mono-num text-[var(--text-secondary)]">
                                      {i.beforeValue}
                                    </td>
                                    <td className="py-1.5 pr-3 mono-num text-[var(--accent)]">{i.appliedValue}</td>
                                    <td className="py-1.5 pr-3 mono-num">{i.currentValue}</td>
                                    <td className="py-1.5">
                                      {i.status === 'externally-modified'
                                        ? 'Alterada externamente'
                                        : i.status === 'matches-applied'
                                          ? 'Conforme aplicada'
                                          : i.status === 'matches-original'
                                            ? 'Valor original'
                                            : 'Erro de leitura'}
                                    </td>
                                  </tr>
                                ))}
                              </tbody>
                            </table>
                          </div>
                        </div>
                      ) : null}
                    </div>
                  )}
                </ListRow>
              );
            })}
          </List>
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
    </div>
  );
}
