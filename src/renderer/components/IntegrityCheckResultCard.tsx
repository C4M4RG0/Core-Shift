import { AlertTriangle, CheckCircle2, HelpCircle, RotateCcw, ShieldAlert, XCircle, type LucideIcon } from 'lucide-react';
import type { IntegrityCheckResult, IntegrityCheckStatus } from '@shared/types/v050';
import { Button } from '@renderer/components/ui';
import { formatDurationSec } from '@renderer/lib/format';

const WARN = { border: 'border-[var(--warn)]', text: 'text-[var(--warn)]' };
const DANGER = { border: 'border-[var(--danger)]', text: 'text-[var(--danger)]' };

const STATUS_META: Record<IntegrityCheckStatus, { label: string; border: string; text: string; Icon: LucideIcon }> = {
  healthy: { label: 'Saudável', border: 'border-[var(--ok)]', text: 'text-[var(--ok)]', Icon: CheckCircle2 },
  'issues-found': { label: 'Problema encontrado', ...WARN, Icon: AlertTriangle },
  unrepairable: { label: 'Problema grave', ...DANGER, Icon: AlertTriangle },
  'reboot-required': { label: 'Reinicialização pendente', ...WARN, Icon: RotateCcw },
  'requires-admin': { label: 'Exige Administrador', ...WARN, Icon: ShieldAlert },
  failed: { label: 'Verificação falhou', ...DANGER, Icon: XCircle },
  inconclusive: { label: 'Inconclusivo', border: 'border-[var(--info)]', text: 'text-[var(--info)]', Icon: HelpCircle }
};

export interface IntegrityCheckResultCardProps {
  result: IntegrityCheckResult;
  /** Apenas abre a aba de Manutenção; nunca inicia um reparo. */
  onOpenMaintenance: () => void;
}

export function IntegrityCheckResultCard({ result, onOpenMaintenance }: IntegrityCheckResultCardProps) {
  const { label, border, text, Icon } = STATUS_META[result.status];
  return (
    <div className="space-y-2">
      <div
        role="status"
        className={`p-3 rounded-[var(--radius-control)] border bg-[var(--bg-elevated)] text-[12.5px] flex items-start gap-2 ${border}`}
      >
        <Icon className={`w-4 h-4 shrink-0 mt-0.5 ${text}`} aria-hidden="true" />
        <div className="min-w-0 space-y-1">
          <div className={`font-semibold ${text}`}>{label}</div>
          <div className="text-[var(--text-primary)]">{result.summary}</div>
          <div className="text-[11px] text-[var(--text-muted)] tabular-nums">
            Código: <span className="mono-num">{result.exitCode}</span> • Duração:{' '}
            {formatDurationSec(result.durationMs, 1)}
          </div>
          {result.recommendMaintenance && (
            <Button size="sm" variant="secondary" onClick={onOpenMaintenance}>
              Abrir Manutenção do sistema
            </Button>
          )}
        </div>
      </div>
      {result.output && (
        <pre className="p-3 rounded-[var(--radius-control)] bg-[var(--bg-elevated)] border border-[var(--border-subtle)] text-[11px] text-[var(--text-secondary)] overflow-x-auto max-h-56 mono-num whitespace-pre-wrap">
          {result.output}
        </pre>
      )}
    </div>
  );
}
