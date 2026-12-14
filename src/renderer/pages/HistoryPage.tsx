import { useEffect, useState } from 'react';
import {
  Download,
  FolderOpen,
  GitCompare,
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
import { Button, EmptyState, List, ListRow, Panel, Select, Toast } from '@renderer/components/ui';
import { formatRevertSummaryPt, pluralPt } from '@shared/lib/plural-pt';
import { formatDateTime } from '@renderer/lib/format';

const LOG_LEVEL_OPTIONS = [
  { value: 'all', label: 'Todos os níveis' },
  { value: 'info', label: 'Info' },
  { value: 'warn', label: 'Aviso' },
  { value: 'error', label: 'Erro' },
  { value: 'debug', label: 'Debug' }
];

export function HistoryPage() {
  const [snapshots, setSnapshots] = useState<BackupSnapshotSummary[]>([]);
  const [expandedSnap, setExpandedSnap] = useState<BackupSnapshotRecord | null>(null);
  const [comparison, setComparison] = useState<SnapshotComparisonReport | null>(null);
  const [statusMessage, setStatusMessage] = useState<string | null>(null);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  const [logs, setLogs] = useState<LogEntry[]>([]);
  const [operations, setOperations] = useState<OperationRecord[]>([]);
  const [level, setLevel] = useState<LogLevel | 'all'>('all');
  const [loading, setLoading] = useState(false);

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

  const handleInspect = async (id: string) => {
    setErrorMessage(null);
    const full = await window.coreshift.backup.get(id);
    setExpandedSnap(full);
    setComparison(null);
  };

  const handleCompare = async (id: string) => {
    setErrorMessage(null);
    try {
      const cmp = await window.coreshift.backup.compare(id);
      setComparison(cmp);
    } catch (err) {
      setErrorMessage(err instanceof Error ? err.message : String(err));
    }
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
      if (expandedSnap?.id === snapshotId) {
        const refreshed = await window.coreshift.backup.get(snapshotId);
        setExpandedSnap(refreshed);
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
            {snapshots.map((s) => (
              <ListRow key={s.id} className="flex-wrap gap-3 py-3 text-[12.5px]">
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
                  <Button size="sm" variant="secondary" onClick={() => void handleInspect(s.id)}>
                    Ver itens
                  </Button>
                  <Button
                    size="sm"
                    variant="secondary"
                    icon={<GitCompare className="w-3 h-3" />}
                    onClick={() => void handleCompare(s.id)}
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
              </ListRow>
            ))}
          </List>
        )}

        {expandedSnap && (
          <Panel
            title={`Otimizações do snapshot: ${expandedSnap.label}`}
            actions={
              <Button size="sm" variant="ghost" onClick={() => setExpandedSnap(null)}>
                Fechar
              </Button>
            }
            className="border-[var(--accent-border)]"
            padded={false}
          >
            <List ariaLabel="Itens do snapshot" className="border-0">
              {expandedSnap.payload.entries.map((e) => (
                <ListRow key={e.optimizationId} className="py-2.5 px-4 text-[12.5px]">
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
                    onClick={() => void handleRevert(expandedSnap.id, e.optimizationId)}
                  >
                    Reverter item
                  </Button>
                </ListRow>
              ))}
            </List>
          </Panel>
        )}

        {comparison && (
          <Panel
            title={`Comparação com estado atual (${comparison.counts.matchesApplied} aplicada, ${comparison.counts.matchesOriginal} original, ${comparison.counts.externallyModified} alterada externamente)`}
            actions={
              <Button size="sm" variant="ghost" onClick={() => setComparison(null)}>
                Fechar
              </Button>
            }
            className="border-[var(--accent-border)]"
          >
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
                  {comparison.items.map((i, idx) => (
                    <tr key={idx} className="border-b border-[var(--border-subtle)] last:border-0">
                      <td className="py-1.5 pr-3 mono-num">{i.keyPath}</td>
                      <td className="py-1.5 pr-3 mono-num text-[var(--text-secondary)]">{i.beforeValue}</td>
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
          </Panel>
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
