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
import { formatDateTime } from '@renderer/lib/format';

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
      setStatusMessage(
        `Reversão concluída: ${rep.summary.reverted} revertida(s), ${rep.summary.skipped} já revertida(s), ${rep.summary.failed} falha(s).`
      );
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
    <div className="space-y-5 max-w-[1440px] mx-auto">
      {/* Snapshots de Backup e Restauração */}
      <div className="card p-4 space-y-3">
        <div className="flex items-center justify-between flex-wrap gap-2">
          <div className="flex items-center gap-2">
            <ShieldCheck className="w-4 h-4 text-[var(--accent)]" />
            <h3 className="text-sm font-semibold">Snapshots de backup e restauração ({snapshots.length})</h3>
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => void handleImport()}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs border border-[var(--border-subtle)] bg-[var(--bg-elevated)] cursor-pointer"
            >
              <Upload className="w-3.5 h-3.5" />
              Importar backup (.json)
            </button>
            <button
              type="button"
              onClick={() => void load()}
              disabled={loading}
              className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-xs border border-[var(--border-subtle)] bg-[var(--bg-elevated)] cursor-pointer"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
              Atualizar
            </button>
          </div>
        </div>

        {statusMessage && <div className="text-xs text-[var(--ok)] selectable">{statusMessage}</div>}
        {errorMessage && <div className="text-xs text-[var(--danger)]">{errorMessage}</div>}

        {snapshots.length === 0 ? (
          <div className="text-xs text-[var(--text-muted)] py-2">
            Nenhum snapshot criado ainda. Snapshots são gerados automaticamente antes de qualquer aplicação na tela{' '}
            <strong>Otimizações</strong>.
          </div>
        ) : (
          <div className="space-y-2">
            {snapshots.map((s) => (
              <div
                key={s.id}
                className="card-elevated p-3 flex items-center justify-between gap-3 flex-wrap text-xs"
              >
                <div className="min-w-0 space-y-0.5">
                  <div className="flex items-center gap-2 flex-wrap">
                    <span className="font-semibold">{s.label}</span>
                    <span
                      className="px-2 py-0.5 rounded-full text-[10px]"
                      style={{
                        backgroundColor: s.integrityOk ? 'rgba(52,211,153,0.14)' : 'rgba(244,63,94,0.16)',
                        color: s.integrityOk ? '#34d399' : '#f43f5e'
                      }}
                    >
                      {s.integrityOk ? 'SHA-256 OK' : 'Integridade inválida'}
                    </span>
                    <span className="mono-num text-[11px] text-[var(--text-secondary)]">
                      {s.revertedCount}/{s.optimizationCount} revertida(s)
                    </span>
                  </div>
                  <div className="text-[11px] text-[var(--text-muted)] mono-num">
                    {formatDateTime(s.createdAt)} • ID: {s.id.slice(0, 18)} • SHA-256: {s.sha256.slice(0, 16)}…
                  </div>
                </div>

                <div className="flex items-center gap-1.5 flex-wrap">
                  <button
                    type="button"
                    onClick={() => void handleInspect(s.id)}
                    className="px-2.5 py-1 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)] cursor-pointer"
                  >
                    Itens
                  </button>
                  <button
                    type="button"
                    onClick={() => void handleCompare(s.id)}
                    className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)] cursor-pointer"
                  >
                    <GitCompare className="w-3 h-3" />
                    Comparar atual
                  </button>
                  <button
                    type="button"
                    onClick={() => void handleExport(s.id)}
                    className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)] cursor-pointer"
                  >
                    <Download className="w-3 h-3" />
                    Exportar
                  </button>
                  <button
                    type="button"
                    disabled={!s.integrityOk || s.revertedCount >= s.optimizationCount}
                    onClick={() => void handleRevert(s.id)}
                    className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg text-[#061210] font-medium cursor-pointer disabled:opacity-40"
                    style={{ backgroundColor: 'var(--accent)' }}
                  >
                    <RotateCcw className="w-3 h-3" />
                    Restaurar lote
                  </button>
                </div>
              </div>
            ))}
          </div>
        )}

        {/* Detalhe individual de um snapshot */}
        {expandedSnap && (
          <div className="card p-3.5 space-y-2 border-[var(--accent-border)] text-xs">
            <div className="flex items-center justify-between">
              <span className="font-semibold">Otimizações do snapshot: {expandedSnap.label}</span>
              <button
                type="button"
                onClick={() => setExpandedSnap(null)}
                className="text-[var(--text-muted)] hover:text-[var(--text-primary)] cursor-pointer"
              >
                Fechar
              </button>
            </div>
            {expandedSnap.payload.entries.map((e) => (
              <div key={e.optimizationId} className="card-elevated p-2.5 flex items-center justify-between gap-2">
                <div>
                  <div className="font-medium">{e.optimizationName}</div>
                  <div className="text-[11px] text-[var(--text-muted)] mono-num">
                    {e.optimizationId} • {e.changes.length} entrada(s) •{' '}
                    {e.revertedAt ? `Revertida em ${formatDateTime(e.revertedAt)}` : 'Ativa'}
                  </div>
                </div>
                <button
                  type="button"
                  disabled={e.revertedAt !== null}
                  onClick={() => void handleRevert(expandedSnap.id, e.optimizationId)}
                  className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)] cursor-pointer disabled:opacity-40"
                >
                  <RotateCcw className="w-3 h-3" />
                  Reverter item
                </button>
              </div>
            ))}
          </div>
        )}

        {/* Comparação antes/depois + detecção de alteração externa */}
        {comparison && (
          <div className="card p-3.5 space-y-2 border-[var(--accent-border)] text-xs">
            <div className="flex items-center justify-between flex-wrap gap-2">
              <span className="font-semibold">
                Comparação com estado atual ({comparison.counts.matchesApplied} aplicada,{' '}
                {comparison.counts.matchesOriginal} original, {comparison.counts.externallyModified} alterada externamente)
              </span>
              <button
                type="button"
                onClick={() => setComparison(null)}
                className="text-[var(--text-muted)] hover:text-[var(--text-primary)] cursor-pointer"
              >
                Fechar
              </button>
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
          </div>
        )}
      </div>

      {/* Histórico de operações */}
      <div className="card p-4 space-y-3">
        <h3 className="text-sm font-semibold">Operações registradas</h3>
        {operations.length > 0 ? (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs border-collapse">
              <thead>
                <tr className="text-[var(--text-muted)] border-b border-[var(--border-subtle)]">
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
                    <td className="py-1.5 pr-3 uppercase text-[11px]">{op.kind}</td>
                    <td className="py-1.5 pr-3">{op.summary}</td>
                    <td className="py-1.5 mono-num text-[11px] text-[var(--text-secondary)]">
                      {op.optimizationIds.length} item(ns)
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : (
          <div className="text-xs text-[var(--text-muted)]">Nenhuma operação registrada ainda.</div>
        )}
      </div>

      {/* Logs do aplicativo */}
      <div className="card p-4 space-y-3">
        <div className="flex items-center justify-between flex-wrap gap-2">
          <h3 className="text-sm font-semibold">Logs locais (SQLite)</h3>
          <div className="flex items-center gap-2">
            <select
              value={level}
              onChange={(e) => setLevel(e.target.value as LogLevel | 'all')}
              className="px-2.5 py-1 rounded-lg text-xs bg-[var(--bg-elevated)] border border-[var(--border-subtle)]"
            >
              <option value="all">Todos os níveis</option>
              <option value="info">Info</option>
              <option value="warn">Aviso</option>
              <option value="error">Erro</option>
              <option value="debug">Debug</option>
            </select>
            <button
              type="button"
              onClick={() => void window.coreshift.app.openLogsFolder()}
              className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg text-xs border border-[var(--border-subtle)] bg-[var(--bg-elevated)] cursor-pointer"
            >
              <FolderOpen className="w-3.5 h-3.5" />
              Abrir pasta de logs
            </button>
          </div>
        </div>

        <div className="max-h-80 overflow-y-auto space-y-1 font-mono text-[11px] selectable">
          {logs.length > 0 ? (
            logs.map((entry) => (
              <div
                key={entry.id}
                className="px-2.5 py-1.5 rounded bg-[var(--bg-elevated)] flex items-baseline gap-2.5"
              >
                <span className="text-[var(--text-muted)] shrink-0">{formatDateTime(entry.ts)}</span>
                <span
                  className="uppercase font-semibold shrink-0 w-12"
                  style={{
                    color:
                      entry.level === 'error'
                        ? 'var(--danger)'
                        : entry.level === 'warn'
                          ? 'var(--warn)'
                          : 'var(--accent)'
                  }}
                >
                  {entry.level}
                </span>
                <span className="text-[var(--text-secondary)] shrink-0">[{entry.scope}]</span>
                <span className="text-[var(--text-primary)] break-all">{entry.message}</span>
              </div>
            ))
          ) : (
            <div className="text-xs text-[var(--text-muted)] font-sans">Nenhum log encontrado.</div>
          )}
        </div>
      </div>
    </div>
  );
}
