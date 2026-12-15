import { AlertTriangle, CheckCircle2, Copy } from 'lucide-react';
import type { BackupSnapshotSummary, RevertExecutionReport } from '@shared/types/backup';
import { Button } from '@renderer/components/ui';

export interface RowRevertResult {
  report: RevertExecutionReport;
  summaryText: string;
  needsExplorerRestart: boolean;
  restartingExplorer: boolean;
  explorerMsg: string | null;
}

export function SnapshotRowRevertResult({
  rowRes,
  onRestartExplorer
}: {
  rowRes: RowRevertResult;
  onRestartExplorer: () => void;
}) {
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
            onClick={onRestartExplorer}
          >
            {rowRes.restartingExplorer ? 'Reiniciando Explorer…' : 'Reiniciar Windows Explorer'}
          </Button>
        )}
      </div>
      {rowRes.explorerMsg && (
        <div className="text-[11px] text-[var(--text-secondary)]">{rowRes.explorerMsg}</div>
      )}
    </div>
  );
}

export function SnapshotTechDetails({
  snapshot,
  rawLabel,
  hasNormalizedDifference,
  onCopy
}: {
  snapshot: BackupSnapshotSummary;
  rawLabel: string;
  hasNormalizedDifference: boolean;
  onCopy: (text: string, label: string) => void;
}) {
  return (
    <details className="text-[11px] text-[var(--text-muted)] pt-1">
      <summary className="cursor-pointer select-none text-[var(--text-secondary)] hover:text-[var(--text-primary)]">
        Detalhes técnicos do snapshot (ID e SHA-256)
      </summary>
      <div className="mt-1.5 space-y-1.5 pl-2 border-l border-[var(--border-subtle)]">
        <div className="flex items-center gap-2 flex-wrap">
          <span>ID:</span>
          <span className="mono-num selectable text-[var(--text-secondary)]">{snapshot.id}</span>
          <Button
            size="sm"
            variant="ghost"
            className="h-[22px] px-1.5 text-[11px]"
            icon={<Copy className="w-3 h-3" />}
            onClick={() => onCopy(snapshot.id, 'ID do snapshot')}
          >
            Copiar ID
          </Button>
        </div>
        <div className="flex items-center gap-2 flex-wrap">
          <span>SHA-256:</span>
          <span className="mono-num selectable text-[var(--text-secondary)] break-all">
            {snapshot.sha256}
          </span>
          <Button
            size="sm"
            variant="ghost"
            className="h-[22px] px-1.5 text-[11px]"
            icon={<Copy className="w-3 h-3" />}
            onClick={() => onCopy(snapshot.sha256, 'Hash SHA-256')}
          >
            Copiar SHA-256
          </Button>
        </div>
        {hasNormalizedDifference && (
          <div>
            <span>Rótulo gravado: </span>
            <span className="text-[var(--text-secondary)]">{rawLabel}</span>
          </div>
        )}
      </div>
    </details>
  );
}
