import { useEffect, useState } from 'react';
import { FolderOpen, RefreshCw, ShieldAlert } from 'lucide-react';
import type { LogEntry, LogLevel, OperationRecord } from '@shared/types/app';
import { formatDateTime } from '@renderer/lib/format';

export function HistoryPage() {
  const [logs, setLogs] = useState<LogEntry[]>([]);
  const [operations, setOperations] = useState<OperationRecord[]>([]);
  const [level, setLevel] = useState<LogLevel | 'all'>('all');
  const [loading, setLoading] = useState(false);

  const load = async () => {
    setLoading(true);
    try {
      const [l, o] = await Promise.all([
        window.coreshift.logs.list({ limit: 200, level: level === 'all' ? undefined : level }),
        window.coreshift.logs.operations(50)
      ]);
      setLogs(l);
      setOperations(o);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void load();
  }, [level]);

  return (
    <div className="space-y-5 max-w-[1440px] mx-auto">
      <div className="card p-4 flex items-start gap-3">
        <ShieldAlert className="w-4 h-4 mt-0.5 shrink-0 text-[var(--accent)]" />
        <div className="text-xs space-y-1">
          <div className="font-semibold">Snapshots e restauração do sistema (v0.2.0)</div>
          <p className="text-[var(--text-secondary)]">
            O esquema de banco de dados SQLite já está preparado para armazenar snapshots de backup com hash
            SHA-256. A criação de snapshots, pontos de restauração e reversão individual/em lote será entregue
            na v0.2.0 antes da liberação da aplicação real de otimizações. Abaixo estão o histórico real de
            detecções/simulações e os logs locais do CoreShift.
          </p>
        </div>
      </div>

      {/* Histórico de operações */}
      <div className="card p-4 space-y-3">
        <div className="flex items-center justify-between">
          <h3 className="text-sm font-semibold">Operações registradas</h3>
          <button
            type="button"
            onClick={() => void load()}
            disabled={loading}
            className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg text-xs border border-[var(--border-subtle)] bg-[var(--bg-elevated)] cursor-pointer"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
            Atualizar
          </button>
        </div>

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
