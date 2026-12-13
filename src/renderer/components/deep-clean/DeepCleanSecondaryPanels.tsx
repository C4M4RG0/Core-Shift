import {
  AlertTriangle,
  Archive,
  CheckCircle2,
  Loader2,
  RotateCcw,
  ShieldCheck,
  StopCircle,
  Trash2,
  XCircle
} from 'lucide-react';
import type {
  DeepCleanExecutionReport,
  DeepCleanQuarantineSummary,
  DeepCleanScanSession,
  WindowsOfficialActionId,
  WindowsOfficialDiagnostics
} from '@shared/types/deep-clean';
import { formatBytes } from '@renderer/lib/format';
import { CATEGORY_LABELS, STATUS_META } from './deep-clean-ui-constants';

interface WindowsOfficialPanelProps {
  winOfficial: WindowsOfficialDiagnostics;
  confirmOfficialId: WindowsOfficialActionId | null;
  runningOfficial: boolean;
  onSelectConfirm: (id: WindowsOfficialActionId | null) => void;
  onRunOfficial: (id: WindowsOfficialActionId) => void;
}

export function DeepCleanWindowsOfficialPanel({
  winOfficial,
  confirmOfficialId,
  runningOfficial,
  onSelectConfirm,
  onRunOfficial
}: WindowsOfficialPanelProps) {
  return (
    <div className="card p-4 space-y-3 text-xs border-[var(--accent)]/40">
      <div className="font-semibold text-sm flex items-center gap-2">
        <ShieldCheck className="w-4 h-4 text-[var(--accent)]" />
        Mecanismos oficiais de limpeza do Windows (DISM, Lixeira e Windows.old)
      </div>
      <p className="text-[11px] text-[var(--text-secondary)]">{winOfficial.compactOsNote}</p>

      {winOfficial.windowsOldPresent && (
        <div className="p-2.5 rounded-lg bg-[var(--bg-elevated)] border border-[var(--warn)]/50 text-[11px] text-[var(--warn)] space-y-1">
          <div className="font-semibold">Instalação anterior detectada: {winOfficial.windowsOldPath}</div>
          <div>{winOfficial.windowsOldRollbackWarning}</div>
        </div>
      )}

      <div className="space-y-2">
        {winOfficial.actions.map((act) => (
          <div
            key={act.id}
            className="p-3 rounded-lg bg-[var(--bg-elevated)] border border-[var(--border-subtle)] space-y-2"
          >
            <div className="flex items-start justify-between gap-3 flex-wrap">
              <div className="min-w-0 flex-1 space-y-0.5">
                <div className="font-semibold text-[var(--text-primary)]">{act.title}</div>
                <div className="text-[11px] text-[var(--text-secondary)]">{act.description}</div>
                <div className="text-[10.5px] mono-num text-[var(--text-muted)]">Mecanismo: {act.mechanism}</div>
                <div className="text-[11px] text-[var(--warn)]">{act.sideEffectWarning}</div>
              </div>
              {confirmOfficialId === act.id ? (
                <div className="flex items-center gap-1.5 shrink-0">
                  <button
                    type="button"
                    disabled={runningOfficial}
                    onClick={() => onRunOfficial(act.id)}
                    className="cs-focus-ring px-2.5 py-1 rounded-lg bg-[var(--danger)] text-white font-medium cursor-pointer disabled:opacity-50"
                  >
                    {runningOfficial ? 'Executando…' : 'Confirmar ação irreversível'}
                  </button>
                  <button
                    type="button"
                    disabled={runningOfficial}
                    onClick={() => onSelectConfirm(null)}
                    className="cs-focus-ring px-2.5 py-1 rounded-lg border border-[var(--border-subtle)] cursor-pointer"
                  >
                    Cancelar
                  </button>
                </div>
              ) : (
                <button
                  type="button"
                  disabled={runningOfficial}
                  onClick={() => onSelectConfirm(act.id)}
                  className="cs-focus-ring px-3 py-1.5 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)] hover:border-[var(--warn)] cursor-pointer shrink-0"
                >
                  Executar…
                </button>
              )}
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}

interface QuarantinePanelProps {
  quarantine: DeepCleanQuarantineSummary;
  onRestore: (id: string) => void;
  onPurge: (id: string) => void;
}

export function DeepCleanQuarantinePanel({ quarantine, onRestore, onPurge }: QuarantinePanelProps) {
  return (
    <div className="card p-4 space-y-2.5 text-xs border-[var(--accent)]/40">
      <div className="flex items-center justify-between flex-wrap gap-2">
        <div className="font-semibold text-sm flex items-center gap-2">
          <Archive className="w-4 h-4 text-[var(--accent)]" />
          Quarentena ({quarantine.activeCount} item(ns) • {formatBytes(quarantine.occupiedBytes)} ainda ocupados em disco)
        </div>
        <span className="text-[11px] text-[var(--text-muted)]">
          Restauração valida SHA-256 e nunca sobrescreve arquivos existentes por padrão.
        </span>
      </div>
      {quarantine.items.length === 0 ? (
        <div className="text-[var(--text-muted)] py-2">Nenhum item ativo na quarentena.</div>
      ) : (
        <div className="space-y-1.5 max-h-60 overflow-y-auto pr-1">
          {quarantine.items.map((qi) => (
            <div
              key={qi.id}
              className="p-2.5 rounded-lg bg-[var(--bg-elevated)] border border-[var(--border-subtle)] flex items-center justify-between gap-3 flex-wrap"
            >
              <div className="min-w-0 flex-1">
                <div className="font-medium text-[var(--text-primary)]">{qi.fileName}</div>
                <div className="text-[10.5px] mono-num text-[var(--text-muted)] break-all">{qi.originalPath}</div>
                <div className="text-[10.5px] text-[var(--text-secondary)] mono-num">
                  {formatBytes(qi.sizeBytes)} • regra: {qi.ruleId}
                </div>
              </div>
              <div className="flex items-center gap-1.5 shrink-0">
                <button
                  type="button"
                  onClick={() => onRestore(qi.id)}
                  className="cs-focus-ring inline-flex items-center gap-1 px-2.5 py-1 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)] hover:border-[var(--ok)] text-[var(--ok)] cursor-pointer"
                >
                  <RotateCcw className="w-3 h-3" />
                  Restaurar
                </button>
                <button
                  type="button"
                  onClick={() => onPurge(qi.id)}
                  className="cs-focus-ring inline-flex items-center gap-1 px-2.5 py-1 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)] hover:border-[var(--danger)] text-[var(--danger)] cursor-pointer"
                >
                  <Trash2 className="w-3 h-3" />
                  Expurgar
                </button>
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

interface ExecReportPanelProps {
  execReport: DeepCleanExecutionReport;
  onStopPlan: () => void;
}

export function DeepCleanExecReportPanel({ execReport, onStopPlan }: ExecReportPanelProps) {
  return (
    <div className="card p-4 space-y-2.5 text-xs border-[var(--ok)]/40">
      <div className="flex items-center justify-between flex-wrap gap-2">
        <div className="flex items-center gap-2 font-semibold">
          {execReport.running ? (
            <Loader2 className="w-4 h-4 text-[var(--accent)] animate-spin" />
          ) : (
            <CheckCircle2 className="w-4 h-4 text-[var(--ok)]" />
          )}
          <span>
            {execReport.running
              ? execReport.stopAfterCurrent
                ? 'Parando após o arquivo atual…'
                : 'Executando plano imutável…'
              : `Execução concluída: ${execReport.counts.quarantined} em quarentena, ${execReport.counts.deleted} excluído(s), ${execReport.counts.skipped} ignorado(s), ${execReport.counts.failed} falha(s)`}
          </span>
        </div>
        {execReport.running && !execReport.stopAfterCurrent && (
          <button
            type="button"
            onClick={onStopPlan}
            className="cs-focus-ring inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg border border-[var(--warn)] text-[var(--warn)] cursor-pointer"
          >
            <StopCircle className="w-3.5 h-3.5" />
            Parar após o item atual
          </button>
        )}
      </div>
      <div className="text-[11px] mono-num text-[var(--text-secondary)]">
        Liberado em disco: {formatBytes(execReport.reclaimedBytes)} • Movido para quarentena:{' '}
        {formatBytes(execReport.quarantinedBytes)}
      </div>
    </div>
  );
}

interface ScanSummaryPanelProps {
  session: DeepCleanScanSession;
}

export function DeepCleanScanSummaryPanel({ session }: ScanSummaryPanelProps) {
  const stMeta = STATUS_META[session.status];
  const divergesSize = session.totalLogicalBytes !== session.totalEstimatedReclaimableBytes;

  return (
    <div className="card p-4 space-y-3 text-xs">
      <div className="flex items-center justify-between flex-wrap gap-2">
        <div className="flex items-center gap-2">
          {session.status === 'running' && <Loader2 className="w-4 h-4 text-[var(--accent)] animate-spin" />}
          {session.status === 'completed' && <CheckCircle2 className="w-4 h-4 text-[var(--ok)]" />}
          {session.status === 'partial' && <AlertTriangle className="w-4 h-4 text-[var(--warn)]" />}
          {session.status === 'failed' && <XCircle className="w-4 h-4 text-[var(--danger)]" />}
          <span
            className="px-2 py-0.5 rounded-full text-[11px] font-medium"
            style={{ color: stMeta.color, backgroundColor: stMeta.bg }}
          >
            {stMeta.label}
          </span>
          {session.currentCategory && (
            <span className="text-[var(--text-secondary)]">
              Analisando: {CATEGORY_LABELS[session.currentCategory]}
            </span>
          )}
        </div>

        <div className="text-[11px] mono-num text-[var(--text-muted)]">
          Tempo: {(session.durationMs / 1000).toFixed(2)}s • Analisados: {session.scannedFiles} • Candidatos:{' '}
          {session.matchedCandidates}
        </div>
      </div>

      <div className="grid grid-cols-2 md:grid-cols-4 gap-2.5">
        <div className="p-2.5 rounded-lg bg-[var(--bg-elevated)] border border-[var(--border-subtle)]">
          <div className="text-[10.5px] text-[var(--text-muted)]">Estimativa recuperável</div>
          <div className="text-sm font-semibold mono-num text-[var(--accent)]">
            {formatBytes(session.totalEstimatedReclaimableBytes)}
          </div>
        </div>
        <div className="p-2.5 rounded-lg bg-[var(--bg-elevated)] border border-[var(--border-subtle)]">
          <div className="text-[10.5px] text-[var(--text-muted)]">Tamanho lógico total</div>
          <div className="text-sm font-semibold mono-num">
            {formatBytes(session.totalLogicalBytes)}
            {divergesSize && <span className="text-[10px] text-[var(--warn)] ml-1">(hard links)</span>}
          </div>
        </div>
        <div className="p-2.5 rounded-lg bg-[var(--bg-elevated)] border border-[var(--border-subtle)]">
          <div className="text-[10.5px] text-[var(--text-muted)]">Inacessíveis / Bloqueados</div>
          <div className="text-sm font-semibold mono-num">{session.inaccessibleCount}</div>
        </div>
        <div className="p-2.5 rounded-lg bg-[var(--bg-elevated)] border border-[var(--border-subtle)]">
          <div className="text-[10.5px] text-[var(--text-muted)]">Reparse points ignorados</div>
          <div className="text-sm font-semibold mono-num">{session.reparseSkippedCount}</div>
        </div>
      </div>

      {session.warnings.length > 0 && (
        <div className="p-2.5 rounded-lg bg-[var(--bg-elevated)] border border-[var(--warn)]/40 text-[11px] text-[var(--warn)] space-y-0.5">
          {session.warnings.map((w, idx) => (
            <div key={idx}>• {w}</div>
          ))}
        </div>
      )}
    </div>
  );
}
