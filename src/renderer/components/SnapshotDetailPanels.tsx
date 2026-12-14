import { useState } from 'react';
import { Check, Copy, RotateCcw } from 'lucide-react';
import {
  formatComparisonSummaryPt,
  formatRegistryKeyPath,
  formatRegistryValue,
  truncateRegistryText
} from '@shared/lib/registry-format';
import type {
  BackupSnapshotRecord,
  SnapshotComparisonReport,
  SnapshotDriftItem,
  SnapshotDriftStatus
} from '@shared/types/backup';
import type { OptimizationDescriptor, RiskLevel } from '@shared/types/optimization';
import { Button, RiskMeter } from '@renderer/components/ui';

function formatRevertedDatePt(ts: number): string {
  const d = new Date(ts);
  const date = d.toLocaleDateString('pt-BR', { day: '2-digit', month: '2-digit', year: 'numeric' });
  const time = d.toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' });
  return `Revertida em ${date} às ${time}`;
}

function CopyTextButton({
  text,
  label = 'Copiar',
  ariaLabel
}: {
  text: string;
  label?: string;
  ariaLabel?: string;
}) {
  const [copied, setCopied] = useState(false);

  const handleCopy = async () => {
    try {
      await navigator.clipboard?.writeText(text);
      setCopied(true);
      setTimeout(() => setCopied(false), 1500);
    } catch {
      // Clipboard pode não estar disponível em ambientes restritos
    }
  };

  return (
    <Button
      size="sm"
      variant="ghost"
      aria-label={ariaLabel ?? label}
      onClick={() => void handleCopy()}
      className="h-[24px] px-1.5 text-[11px]"
      icon={copied ? <Check className="w-3 h-3 text-[var(--ok)]" /> : <Copy className="w-3 h-3" />}
    >
      {copied ? 'Copiado' : label}
    </Button>
  );
}

function RegistryValueCell({ value, accent = false }: { value: string; accent?: boolean }) {
  const { display, truncated, full } = truncateRegistryText(value, 48);
  const isSpecial = value === 'Não existe' || value === '(vazio)';
  return (
    <div className="inline-flex items-center gap-1 max-w-full">
      <span
        title={truncated ? full : undefined}
        className={`mono-num break-all ${
          accent
            ? 'text-[var(--accent)]'
            : isSpecial
              ? 'text-[var(--text-muted)] italic'
              : 'text-[var(--text-primary)]'
        }`}
      >
        {display}
      </span>
      {truncated && <CopyTextButton text={full} ariaLabel="Copiar valor completo" />}
    </div>
  );
}

const DRIFT_BADGE_META: Record<
  SnapshotDriftStatus,
  { label: string; bg: string; color: string }
> = {
  'matches-applied': {
    label: 'Igual ao aplicado',
    bg: 'var(--risk-safe-bg)',
    color: 'var(--risk-safe)'
  },
  'matches-original': {
    label: 'Igual ao original',
    bg: 'var(--neutral-bg)',
    color: 'var(--text-secondary)'
  },
  'reverted-matches-original': {
    label: 'Revertida, valor original',
    bg: 'var(--risk-safe-bg)',
    color: 'var(--risk-safe)'
  },
  'reverted-reapplied': {
    label: 'Reaplicada depois da reversão',
    bg: 'var(--risk-moderate-bg)',
    color: 'var(--risk-moderate)'
  },
  'externally-modified': {
    label: 'Alterado por outro programa',
    bg: 'var(--risk-moderate-bg)',
    color: 'var(--risk-moderate)'
  },
  'read-error': {
    label: 'Não foi possível ler',
    bg: 'var(--risk-experimental-bg)',
    color: 'var(--risk-experimental)'
  }
};

function DriftStatusBadge({ status }: { status: SnapshotDriftStatus }) {
  const meta = DRIFT_BADGE_META[status];
  return (
    <span
      className="inline-flex items-center px-2 py-0.5 rounded-[var(--radius-control)] text-[11px] font-medium whitespace-nowrap"
      style={{ backgroundColor: meta.bg, color: meta.color }}
    >
      {meta.label}
    </span>
  );
}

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
  // Agrupa itens por otimização mantendo a ordem original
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
