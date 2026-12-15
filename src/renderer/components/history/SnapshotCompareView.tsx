import { RotateCcw } from 'lucide-react';
import { formatComparisonSummaryPt } from '@shared/lib/registry-format';
import type { SnapshotComparisonReport, SnapshotDriftItem } from '@shared/types/backup';
import type { OptimizationDescriptor, RiskLevel } from '@shared/types/optimization';
import { Button, RiskMeter } from '@renderer/components/ui';
import { DriftStatusBadge, RegistryValueCell } from './SnapshotValuePrimitives';

export interface SnapshotCompareViewProps {
  comparison: SnapshotComparisonReport;
  optById: ReadonlyMap<string, OptimizationDescriptor>;
  onRestoreOriginal: (snapshotId: string, optimizationId: string) => void;
}

export function SnapshotCompareView({
  comparison,
  optById,
  onRestoreOriginal
}: SnapshotCompareViewProps) {
  const groups: Array<{
    optimizationId: string;
    optimizationName: string;
    items: SnapshotDriftItem[];
  }> = [];
  const byId = new Map<string, (typeof groups)[number]>();
  for (const item of comparison.items) {
    let group = byId.get(item.optimizationId);
    if (!group) {
      group = {
        optimizationId: item.optimizationId,
        optimizationName: item.optimizationName,
        items: []
      };
      byId.set(item.optimizationId, group);
      groups.push(group);
    }
    group.items.push(item);
  }

  const summaryText = formatComparisonSummaryPt(comparison.counts);

  return (
    <div className="space-y-2.5" data-testid="snapshot-compare-view">
      <div className="text-[12px] font-medium text-[var(--text-primary)] px-1">
        Resumo da comparação: <span className="text-[var(--text-secondary)] font-normal">{summaryText}</span>
      </div>

      {groups.map((group) => {
        const optDef = optById.get(group.optimizationId);
        const hasDifference = group.items.some(
          (i) => i.status === 'externally-modified' || i.status === 'reverted-reapplied'
        );

        return (
          <div
            key={group.optimizationId}
            className="rounded-[var(--radius-control)] bg-[var(--bg-surface)] border border-[var(--border-subtle)] p-3 space-y-2.5"
          >
            <div className="flex items-center justify-between flex-wrap gap-2">
              <div className="flex items-center gap-2 flex-wrap min-w-0">
                <span className="font-semibold text-[12.5px] text-[var(--text-primary)]">
                  {group.optimizationName}
                </span>
                {optDef && <RiskMeter level={optDef.risk as RiskLevel} />}
              </div>

              {hasDifference && (
                <Button
                  size="sm"
                  variant="secondary"
                  icon={<RotateCcw className="w-3 h-3" />}
                  onClick={() => onRestoreOriginal(comparison.snapshotId, group.optimizationId)}
                >
                  Restaurar original
                </Button>
              )}
            </div>

            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse text-[11px]">
                <thead>
                  <tr className="text-[var(--text-muted)] border-b border-[var(--border-subtle)]">
                    <th className="py-1 pr-3 font-medium">Chave</th>
                    <th className="py-1 pr-3 font-medium">Antes</th>
                    <th className="py-1 pr-3 font-medium">Aplicado</th>
                    <th className="py-1 pr-3 font-medium">Agora</th>
                    <th className="py-1 font-medium">Estado</th>
                  </tr>
                </thead>
                <tbody>
                  {group.items.map((item, idx) => (
                    <tr key={idx} className="border-b border-[var(--border-subtle)] last:border-0 align-top">
                      <td className="py-1.5 pr-3 mono-num text-[var(--text-secondary)] break-all">
                        {item.keyPath}
                      </td>
                      <td className="py-1.5 pr-3">
                        <RegistryValueCell value={item.beforeValue} />
                      </td>
                      <td className="py-1.5 pr-3">
                        <RegistryValueCell value={item.appliedValue} accent />
                      </td>
                      <td className="py-1.5 pr-3">
                        <RegistryValueCell value={item.currentValue} />
                      </td>
                      <td className="py-1.5 space-y-1">
                        <DriftStatusBadge status={item.status} />
                        {item.status === 'read-error' && item.readErrorDetail && (
                          <div className="text-[11px] text-[var(--danger)]">{item.readErrorDetail}</div>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        );
      })}
    </div>
  );
}
