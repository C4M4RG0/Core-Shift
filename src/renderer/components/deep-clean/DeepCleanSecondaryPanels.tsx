import { useState } from 'react';
import {
  AlertTriangle,
  Archive,
  CheckCircle2,
  Loader2,
  RotateCcw,
  Search,
  ShieldCheck,
  StopCircle,
  Trash2,
  XCircle
} from 'lucide-react';
import type {
  DeepCleanExecutionReport,
  DeepCleanQuarantineSummary,
  DeepCleanScanSession,
  UnregisteredQuarantineFile,
  WindowsOfficialActionId,
  WindowsOfficialDiagnostics
} from '@shared/types/deep-clean';
import { Button, EmptyState, List, ListRow, Panel } from '@renderer/components/ui';
import { useAppStore } from '@renderer/stores/useAppStore';
import { formatDeepCleanSummaryPt, pluralPt } from '@shared/lib/plural-pt';
import { formatBytes, formatDurationSec } from '@renderer/lib/format';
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
    <Panel
      title="Mecanismos oficiais de limpeza do Windows (DISM, Lixeira e Windows.old)"
      description={winOfficial.compactOsNote}
      className="border-[var(--accent-border)] space-y-3 text-[12.5px]"
    >
      {winOfficial.windowsOldPresent && (
        <div className="p-2.5 rounded-[var(--radius-control)] bg-[var(--bg-elevated)] border border-[var(--warn)] text-[11px] text-[var(--warn)] space-y-1">
          <div className="font-semibold">Instalação anterior detectada: {winOfficial.windowsOldPath}</div>
          <div>{winOfficial.windowsOldRollbackWarning}</div>
        </div>
      )}

      <List ariaLabel="Ações oficiais de limpeza do Windows">
        {winOfficial.actions.map((act) => (
          <ListRow key={act.id} className="items-start flex-wrap gap-3 py-3">
            <div className="min-w-0 flex-1 space-y-0.5">
              <div className="font-semibold text-[var(--text-primary)]">{act.title}</div>
              <div className="text-[11px] text-[var(--text-secondary)]">{act.description}</div>
              <div className="text-[11px] mono-num text-[var(--text-muted)]">Mecanismo: {act.mechanism}</div>
              <div className="text-[11px] text-[var(--warn)]">{act.sideEffectWarning}</div>
            </div>
            {confirmOfficialId === act.id ? (
              <div className="flex items-center gap-1.5 shrink-0">
                <Button
                  size="sm"
                  variant="danger"
                  loading={runningOfficial}
                  onClick={() => onRunOfficial(act.id)}
                >
                  {runningOfficial ? 'Executando…' : 'Confirmar ação irreversível'}
                </Button>
                <Button
                  size="sm"
                  variant="secondary"
                  disabled={runningOfficial}
                  onClick={() => onSelectConfirm(null)}
                >
                  Cancelar
                </Button>
              </div>
            ) : (
              <Button
                size="sm"
                variant="secondary"
                disabled={runningOfficial}
                icon={<ShieldCheck className="w-3.5 h-3.5" />}
                onClick={() => onSelectConfirm(act.id)}
              >
                Executar…
              </Button>
            )}
          </ListRow>
        ))}
      </List>
    </Panel>
  );
}

interface QuarantinePanelProps {
  quarantine: DeepCleanQuarantineSummary;
  onRestore: (id: string) => void;
  onPurge: (id: string) => void;
  onPurgeAll?: () => void;
  onPageChange?: (page: number) => void;
}

export function DeepCleanQuarantinePanel({
  quarantine,
  onRestore,
  onPurge,
  onPurgeAll,
  onPageChange
}: QuarantinePanelProps) {
  const databaseAvailable = useAppStore((s) => s.appInfo?.databaseAvailable ?? true);
  const [checkingOrphans, setCheckingOrphans] = useState(false);
  const [orphans, setOrphans] = useState<UnregisteredQuarantineFile[] | null>(null);
  const [orphanError, setOrphanError] = useState<string | null>(null);

  const handleCheckOrphans = async () => {
    setCheckingOrphans(true);
    setOrphanError(null);
    try {
      const found = window.coreshift.deepClean?.listQuarantineOrphans
        ? await window.coreshift.deepClean.listQuarantineOrphans()
        : [];
      setOrphans(found);
    } catch (err) {
      setOrphanError(err instanceof Error ? err.message : String(err));
    } finally {
      setCheckingOrphans(false);
    }
  };

  const now = Date.now();
  return (
    <Panel
      title={`Quarentena (${pluralPt(quarantine.activeCount, 'item', 'itens')} • ${formatBytes(
        quarantine.occupiedBytes
      )} ainda ocupados em disco)`}
      description="Os itens permanecem na quarentena até você esvaziar manualmente (itens com mais de 14 dias ficam destacados). A restauração valida SHA-256 e nunca sobrescreve arquivos existentes por padrão."
      actions={
        <div className="flex items-center gap-1.5 flex-wrap">
          <Button
            size="sm"
            variant="secondary"
            loading={checkingOrphans}
            icon={<Search className="w-3.5 h-3.5" />}
            onClick={() => void handleCheckOrphans()}
          >
            Verificar .qbin sem registro
          </Button>
          {quarantine.activeCount > 0 && onPurgeAll && (
            <Button
              size="sm"
              variant="danger"
              disabled={!databaseAvailable}
              icon={<Trash2 className="w-3.5 h-3.5" />}
              onClick={onPurgeAll}
            >
              Esvaziar quarentena
            </Button>
          )}
        </div>
      }
      className="border-[var(--accent-border)]"
      padded={false}
    >
      {orphanError && (
        <div className="px-4 py-2 text-[11.5px] text-[var(--danger)] border-b border-[var(--border-subtle)]">
          {orphanError}
        </div>
      )}
      {orphans !== null && (
        <div className="px-4 py-2.5 bg-[var(--bg-elevated)] border-b border-[var(--border-subtle)] space-y-1.5 text-[11.5px]">
          <div className="font-medium text-[var(--text-primary)]">
            Verificação somente leitura de arquivos .qbin sem registro:{' '}
            {orphans.length === 0
              ? 'nenhum arquivo órfão encontrado.'
              : `${pluralPt(orphans.length, 'arquivo encontrado', 'arquivos encontrados')} (nenhum arquivo foi apagado ou restaurado automaticamente).`}
          </div>
          {orphans.length > 0 && (
            <ul className="space-y-1 text-[11px] mono-num text-[var(--text-secondary)]">
              {orphans.map((o) => (
                <li key={o.path} className="break-all">
                  {o.fileName} ({formatBytes(o.sizeBytes)}) — {o.reason}
                </li>
              ))}
            </ul>
          )}
        </div>
      )}
      {quarantine.items.length === 0 ? (
        <div className="p-4">
          <EmptyState
            icon={<Archive className="w-5 h-5" />}
            title="Nenhum item ativo na quarentena"
            description="Quando você executar um plano com Quarentena, os itens recuperáveis aparecerão aqui."
          />
        </div>
      ) : (
        <div className="max-h-60 overflow-y-auto">
          <List ariaLabel="Itens na quarentena" className="border-0">
            {quarantine.items.map((qi) => {
              const past14Days = qi.expiresAt < now;
              return (
                <ListRow key={qi.id} className="flex-wrap gap-3">
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center gap-2 flex-wrap">
                      <span className="text-[12.5px] font-medium text-[var(--text-primary)]">{qi.fileName}</span>
                      {past14Days && (
                        <span className="px-2 py-0.5 rounded-[var(--radius-control)] bg-[var(--risk-moderate-bg)] text-[var(--warn)] text-[11px] font-medium">
                          Mais de 14 dias
                        </span>
                      )}
                    </div>
                    <div className="text-[11px] mono-num text-[var(--text-muted)] break-all">{qi.originalPath}</div>
                    <div className="text-[11px] text-[var(--text-secondary)] mono-num">
                      {formatBytes(qi.sizeBytes)} • regra: {qi.ruleId}
                    </div>
                  </div>
                  <div className="flex items-center gap-1.5 shrink-0">
                    <Button
                      size="sm"
                      variant="secondary"
                      disabled={!databaseAvailable}
                      icon={<RotateCcw className="w-3 h-3" />}
                      onClick={() => onRestore(qi.id)}
                    >
                      Restaurar
                    </Button>
                    <Button
                      size="sm"
                      variant="danger"
                      disabled={!databaseAvailable}
                      icon={<Trash2 className="w-3 h-3" />}
                      onClick={() => onPurge(qi.id)}
                    >
                      Expurgar
                    </Button>
                  </div>
                </ListRow>
              );
            })}
          </List>
        </div>
      )}
      {(quarantine.totalPages ?? 1) > 1 && onPageChange && (
        <div className="px-4 py-2 border-t border-[var(--border-subtle)] flex items-center justify-between gap-2 text-[11.5px] text-[var(--text-secondary)]">
          <span className="tabular-nums">
            Página {quarantine.page ?? 1} de {quarantine.totalPages ?? 1} ({quarantine.activeCount} itens)
          </span>
          <div className="flex items-center gap-1.5">
            <Button
              size="sm"
              variant="secondary"
              disabled={(quarantine.page ?? 1) <= 1}
              onClick={() => onPageChange((quarantine.page ?? 1) - 1)}
            >
              Anterior
            </Button>
            <Button
              size="sm"
              variant="secondary"
              disabled={(quarantine.page ?? 1) >= (quarantine.totalPages ?? 1)}
              onClick={() => onPageChange((quarantine.page ?? 1) + 1)}
            >
              Próxima
            </Button>
          </div>
        </div>
      )}
    </Panel>
  );
}

interface ExecReportPanelProps {
  execReport: DeepCleanExecutionReport;
  onStopPlan: () => void;
}

export function DeepCleanExecReportPanel({ execReport, onStopPlan }: ExecReportPanelProps) {
  return (
    <Panel className="space-y-2.5 text-[12.5px] border-[var(--ok)]">
      <div className="flex items-center justify-between flex-wrap gap-2">
        <div className="flex items-center gap-2 font-semibold text-[var(--text-primary)]">
          {execReport.running ? (
            <Loader2 className="w-4 h-4 text-[var(--accent)] animate-spin" aria-hidden="true" />
          ) : (
            <CheckCircle2 className="w-4 h-4 text-[var(--ok)]" aria-hidden="true" />
          )}
          <span>
            {execReport.running
              ? execReport.stopAfterCurrent
                ? 'Parando após o arquivo atual…'
                : 'Executando plano imutável…'
              : `Execução concluída: ${formatDeepCleanSummaryPt(execReport.counts)}`}
          </span>
        </div>
        {execReport.running && !execReport.stopAfterCurrent && (
          <Button
            size="sm"
            variant="secondary"
            icon={<StopCircle className="w-3.5 h-3.5 text-[var(--warn)]" />}
            onClick={onStopPlan}
          >
            Parar após o item atual
          </Button>
        )}
      </div>
      <div className="text-[11px] mono-num text-[var(--text-secondary)]">
        Liberado em disco: {formatBytes(execReport.reclaimedBytes)} • Movido para quarentena:{' '}
        {formatBytes(execReport.quarantinedBytes)}
      </div>
    </Panel>
  );
}

interface ScanSummaryPanelProps {
  session: DeepCleanScanSession;
}

const STATUS_BADGE_CLASS: Record<DeepCleanScanSession['status'], string> = {
  running: 'bg-[var(--accent-soft)] text-[var(--accent)]',
  completed: 'bg-[var(--risk-safe-bg)] text-[var(--risk-safe)]',
  partial: 'bg-[var(--risk-moderate-bg)] text-[var(--risk-moderate)]',
  cancelled: 'bg-[var(--neutral-bg)] text-[var(--text-secondary)]',
  failed: 'bg-[var(--risk-experimental-bg)] text-[var(--risk-experimental)]'
};

export function DeepCleanScanSummaryPanel({ session }: ScanSummaryPanelProps) {
  const stMeta = STATUS_META[session.status];
  const divergesSize = session.totalLogicalBytes !== session.totalEstimatedReclaimableBytes;

  return (
    <Panel className="space-y-3 text-[12.5px]">
      <div className="flex items-center justify-between flex-wrap gap-2">
        <div className="flex items-center gap-2">
          {session.status === 'running' && (
            <Loader2 className="w-4 h-4 text-[var(--accent)] animate-spin" aria-hidden="true" />
          )}
          {session.status === 'completed' && (
            <CheckCircle2 className="w-4 h-4 text-[var(--ok)]" aria-hidden="true" />
          )}
          {session.status === 'partial' && (
            <AlertTriangle className="w-4 h-4 text-[var(--warn)]" aria-hidden="true" />
          )}
          {session.status === 'failed' && (
            <XCircle className="w-4 h-4 text-[var(--danger)]" aria-hidden="true" />
          )}
          <span
            className={`px-2 py-0.5 rounded-[var(--radius-control)] text-[11px] font-medium ${STATUS_BADGE_CLASS[session.status]}`}
          >
            {stMeta.label}
          </span>
          {session.currentCategory && (
            <span className="text-[var(--text-secondary)]">
              Analisando: {CATEGORY_LABELS[session.currentCategory]}
            </span>
          )}
        </div>

        <div className="text-[11px] tabular-nums text-[var(--text-muted)]">
          Tempo: {formatDurationSec(session.durationMs, 2)} • Analisados: {session.scannedFiles} • Candidatos:{' '}
          {session.matchedCandidates}
        </div>
      </div>

      <div className="grid grid-cols-2 md:grid-cols-4 gap-4 pt-2 border-t border-[var(--border-subtle)]">
        <div>
          <div className="text-[11px] text-[var(--text-muted)]">Estimativa recuperável</div>
          <div className="text-[14px] font-semibold tabular-nums text-[var(--accent)]">
            {formatBytes(session.totalEstimatedReclaimableBytes)}
          </div>
        </div>
        <div>
          <div className="text-[11px] text-[var(--text-muted)]">Tamanho lógico total</div>
          <div className="text-[14px] font-semibold tabular-nums text-[var(--text-primary)]">
            {formatBytes(session.totalLogicalBytes)}
            {divergesSize && <span className="text-[11px] text-[var(--warn)] ml-1">(hard links)</span>}
          </div>
        </div>
        <div>
          <div className="text-[11px] text-[var(--text-muted)]">Inacessíveis / Bloqueados</div>
          <div className="text-[14px] font-semibold tabular-nums text-[var(--text-primary)]">
            {session.inaccessibleCount}
          </div>
        </div>
        <div>
          <div className="text-[11px] text-[var(--text-muted)]">Reparse points ignorados</div>
          <div className="text-[14px] font-semibold tabular-nums text-[var(--text-primary)]">
            {session.reparseSkippedCount}
          </div>
        </div>
      </div>

      {session.warnings.length > 0 && (
        <div className="p-2.5 rounded-[var(--radius-control)] bg-[var(--bg-elevated)] border border-[var(--warn)] text-[11px] text-[var(--warn)] space-y-0.5">
          {session.warnings.map((w, idx) => (
            <div key={idx}>• {w}</div>
          ))}
        </div>
      )}
    </Panel>
  );
}
