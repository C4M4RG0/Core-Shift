import { FolderOpen } from 'lucide-react';
import { pluralPt } from '@shared/lib/plural-pt';
import type { LogEntry, LogLevel, OperationRecord } from '@shared/types/app';
import { Button, Panel, Select } from '@renderer/components/ui';
import { formatDateTime } from '@renderer/lib/format';

const LOG_LEVEL_OPTIONS = [
  { value: 'all', label: 'Todos os níveis' },
  { value: 'info', label: 'Info' },
  { value: 'warn', label: 'Aviso' },
  { value: 'error', label: 'Erro' },
  { value: 'debug', label: 'Debug' }
];

export interface HistoryOperationsLogsPanelsProps {
  operations: readonly OperationRecord[];
  logs: readonly LogEntry[];
  level: LogLevel | 'all';
  onChangeLevel: (level: LogLevel | 'all') => void;
  onOpenLogsFolder: () => void;
}

export function HistoryOperationsLogsPanels({
  operations,
  logs,
  level,
  onChangeLevel,
  onOpenLogsFolder
}: HistoryOperationsLogsPanelsProps) {
  return (
    <>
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
              onChange={(e) => onChangeLevel(e.target.value as LogLevel | 'all')}
              options={LOG_LEVEL_OPTIONS}
            />
            <Button
              size="sm"
              variant="secondary"
              icon={<FolderOpen className="w-3.5 h-3.5" />}
              onClick={onOpenLogsFolder}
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
    </>
  );
}
