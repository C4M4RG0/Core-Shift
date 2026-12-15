import { RotateCcw } from 'lucide-react';
import { formatRegistryKeyPath, formatRegistryValue } from '@shared/lib/registry-format';
import type { BackupSnapshotRecord } from '@shared/types/backup';
import type { OptimizationDescriptor, RiskLevel } from '@shared/types/optimization';
import { Button, RiskMeter } from '@renderer/components/ui';
import {
  CopyTextButton,
  formatRevertedDatePt,
  RegistryValueCell
} from './SnapshotValuePrimitives';

export interface SnapshotItemsViewProps {
  record: BackupSnapshotRecord;
  optById: ReadonlyMap<string, OptimizationDescriptor>;
  onRevertItem: (snapshotId: string, optimizationId: string) => void;
}

export function SnapshotItemsView({ record, optById, onRevertItem }: SnapshotItemsViewProps) {
  return (
    <div className="space-y-2.5" data-testid="snapshot-items-view">
      {record.payload.entries.map((entry) => {
        const optDef = optById.get(entry.optimizationId);
        const isReverted = entry.revertedAt !== null;
        return (
          <div
            key={entry.optimizationId}
            className="rounded-[var(--radius-control)] bg-[var(--bg-surface)] border border-[var(--border-subtle)] p-3 space-y-2.5"
          >
            <div className="flex items-center justify-between flex-wrap gap-2">
              <div className="flex items-center gap-2 flex-wrap min-w-0">
                <span className="font-semibold text-[12.5px] text-[var(--text-primary)]">
                  {entry.optimizationName}
                </span>
                {optDef && <RiskMeter level={optDef.risk as RiskLevel} />}
                <span
                  className="inline-flex items-center px-2 py-0.5 rounded-[var(--radius-control)] text-[11px] font-medium"
                  style={
                    isReverted
                      ? { backgroundColor: 'var(--neutral-bg)', color: 'var(--text-secondary)' }
                      : { backgroundColor: 'var(--risk-safe-bg)', color: 'var(--risk-safe)' }
                  }
                >
                  {isReverted && entry.revertedAt ? formatRevertedDatePt(entry.revertedAt) : 'Ativa'}
                </span>
              </div>

              <div className="flex items-center gap-1.5 shrink-0">
                <CopyTextButton
                  text={entry.optimizationId}
                  label="Copiar ID"
                  ariaLabel={`Copiar ID técnico ${entry.optimizationId}`}
                />
                <Button
                  size="sm"
                  variant="secondary"
                  disabled={isReverted}
                  icon={<RotateCcw className="w-3 h-3" />}
                  onClick={() => onRevertItem(record.id, entry.optimizationId)}
                >
                  Reverter item
                </Button>
              </div>
            </div>

            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse text-[11px]">
                <thead>
                  <tr className="text-[var(--text-muted)] border-b border-[var(--border-subtle)]">
                    <th className="py-1 pr-3 font-medium">Chave</th>
                    <th className="py-1 pr-3 font-medium">Antes</th>
                    <th className="py-1 font-medium">Aplicado</th>
                  </tr>
                </thead>
                <tbody>
                  {entry.changes.map((ch, idx) => {
                    const keyPath = formatRegistryKeyPath(ch.change.hive, ch.change.key, ch.change.name);
                    const beforeText = formatRegistryValue(
                      ch.before.exists,
                      ch.before.value,
                      ch.before.type ?? ch.change.valueType
                    );
                    const appliedText = formatRegistryValue(true, ch.afterExpected, ch.change.valueType);
                    return (
                      <tr key={idx} className="border-b border-[var(--border-subtle)] last:border-0">
                        <td className="py-1.5 pr-3 mono-num text-[var(--text-secondary)] break-all">
                          {keyPath}
                        </td>
                        <td className="py-1.5 pr-3">
                          <RegistryValueCell value={beforeText} />
                        </td>
                        <td className="py-1.5">
                          <RegistryValueCell value={appliedText} accent />
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </div>
        );
      })}
    </div>
  );
}
