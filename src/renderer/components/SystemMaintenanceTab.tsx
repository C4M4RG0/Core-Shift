import { useEffect, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  ClipboardCopy,
  Download,
  HardDrive,
  HelpCircle,
  Loader2,
  Play,
  RefreshCw,
  ShieldAlert,
  ShieldCheck,
  Trash2,
  Wifi,
  XCircle
} from 'lucide-react';
import type { CleanupExecutionPlanPreview } from '@shared/types/management';
import type {
  MaintenanceEnvironmentInfo,
  MaintenanceOpId,
  MaintenanceOpStatus,
  MaintenanceQueueState,
  TempScopeId
} from '@shared/types/maintenance';
import { Button, Checkbox, List, ListRow, Panel, Toast } from '@renderer/components/ui';
import { copyTextToClipboard } from '@renderer/lib/clipboard';
import { formatBytes, formatDurationSec } from '@renderer/lib/format';
import { useAppStore } from '@renderer/stores/useAppStore';

function statusTokenToClass(color: string): string {
  if (color.includes('--ok')) return 'text-[var(--ok)]';
  if (color.includes('--danger')) return 'text-[var(--danger)]';
  if (color.includes('--warn')) return 'text-[var(--warn)]';
  if (color.includes('--accent')) return 'text-[var(--accent)]';
  if (color.includes('--text-muted')) return 'text-[var(--text-muted)]';
  return 'text-[var(--text-secondary)]';
}

interface OpCardMeta {
  id: MaintenanceOpId;
  title: string;
  command: string;
  description: string;
  requiresAdmin: boolean;
  altersSystem: boolean;
  mayRequireReboot: boolean;
  effects: string;
}

/** Seleção padrão segura: verificação e reparo sem chkdsk /f nem limpeza de temporários. */
export const DEFAULT_VERIFY_REPAIR_PRESET: readonly MaintenanceOpId[] = [
  'dism-restore',
  'sfc-scan',
  'chkdsk-scan',
  'flush-dns'
];

const OPERATION_CARDS: readonly OpCardMeta[] = [
  {
    id: 'dism-restore',
    title: 'Reparar imagem do Windows',
    command: 'DISM /Online /Cleanup-Image /RestoreHealth',
    description: 'Repara o repositório de componentes do Windows usando arquivos íntegros.',
    requiresAdmin: true,
    altersSystem: true,
    mayRequireReboot: true,
    effects: 'Pode levar vários minutos e requer conexão com o Windows Update ou fonte local de reparação.'
  },
  {
    id: 'sfc-scan',
    title: 'Reparar arquivos do sistema',
    command: 'sfc /scannow',
    description: 'Verifica e repara arquivos protegidos do sistema operacional.',
    requiresAdmin: true,
    altersSystem: true,
    mayRequireReboot: true,
    effects: 'Quando selecionado junto com DISM, executa sempre após o DISM. Se o DISM falhar, aguarda sua decisão.'
  },
  {
    id: 'chkdsk-scan',
    title: 'Verificar integridade do disco',
    command: 'chkdsk <unidade> /scan',
    description: 'Executa verificação online no volume do Windows sem desmontar a unidade.',
    requiresAdmin: true,
    altersSystem: false,
    mayRequireReboot: false,
    effects: 'Somente diagnóstico online (NTFS). Informa se foram encontrados erros ou necessidade de reparação.'
  },
  {
    id: 'chkdsk-fix',
    title: 'Reparar erros do disco',
    command: 'chkdsk <unidade> /f',
    description: 'Corrige erros no sistema de arquivos do volume do Windows ou agenda a verificação no próximo boot.',
    requiresAdmin: true,
    altersSystem: true,
    mayRequireReboot: true,
    effects: 'Exige confirmação específica. No volume do sistema, geralmente agenda para o próximo boot (reinicialização manual).'
  },
  {
    id: 'flush-dns',
    title: 'Limpar cache DNS',
    command: 'NetworkService.flushDns() — ipconfig /flushdns',
    description: 'Limpa o cache local de resolução de nomes (reaproveita a ação nativa de Rede e internet).',
    requiresAdmin: false,
    altersSystem: false,
    mayRequireReboot: false,
    effects: 'Rápido e seguro; renova endereços DNS em cache sem desconectar a rede.'
  },
  {
    id: 'clean-temp',
    title: 'Limpar temporários',
    command: 'CleanupManager (%TEMP% e %SystemRoot%\\Temp)',
    description: 'Remove arquivos temporários confirmados preservando pastas raiz, itens em uso e links simbólicos/junções.',
    requiresAdmin: false,
    altersSystem: true,
    mayRequireReboot: false,
    effects: 'Exige confirmação específica. %SystemRoot%\\Temp requer privilégios de Administrador.'
  }
];

const STATUS_META: Record<MaintenanceOpStatus, { label: string; color: string }> = {
  queued: { label: 'Na fila', color: 'var(--text-secondary)' },
  running: { label: 'Executando', color: 'var(--accent)' },
  success: { label: 'Sucesso', color: 'var(--ok)' },
  failed: { label: 'Falha', color: 'var(--danger)' },
  skipped: { label: 'Ignorado', color: 'var(--text-muted)' },
  'not-needed': { label: 'Não necessário', color: 'var(--text-muted)' },
  inconclusive: { label: 'Inconclusivo', color: 'var(--warn)' },
  'scheduled-reboot': { label: 'Agendado para reinicialização', color: 'var(--warn)' },
  'reboot-required': { label: 'Reinicialização necessária', color: 'var(--warn)' },
  'awaiting-decision': { label: 'Aguardando decisão', color: 'var(--warn)' },
  'not-started': { label: 'Não iniciado', color: 'var(--text-muted)' }
};

export function SystemMaintenanceTab({
  initialQueue,
  initialReviewOps
}: {
  initialQueue?: MaintenanceQueueState;
  initialReviewOps?: MaintenanceOpId[];
}) {
  const setRoute = useAppStore((s) => s.setRoute);
  const [env, setEnv] = useState<MaintenanceEnvironmentInfo | null>(null);
  const [unknownRunsCount, setUnknownRunsCount] = useState(0);
  const [unknownBannerDismissed, setUnknownBannerDismissed] = useState(false);
  const [loadingEnv, setLoadingEnv] = useState(false);
  const [selectedOps, setSelectedOps] = useState<Set<MaintenanceOpId>>(new Set());
  const [tempScopes, setTempScopes] = useState<Set<TempScopeId>>(new Set(['user-temp']));
  const [createRestorePoint, setCreateRestorePoint] = useState(false);

  const [reviewOps, setReviewOps] = useState<MaintenanceOpId[] | null>(initialReviewOps ?? null);
  const [confirmTempCleanup, setConfirmTempCleanup] = useState(false);
  const [confirmChkdskFix, setConfirmChkdskFix] = useState(false);
  const [tempPlan, setTempPlan] = useState<CleanupExecutionPlanPreview | null>(null);
  const [preparingTempPlan, setPreparingTempPlan] = useState(false);

  const [queue, setQueue] = useState<MaintenanceQueueState | null>(initialQueue ?? null);
  const [starting, setStarting] = useState(false);
  const [copiedMsg, setCopiedMsg] = useState<string | null>(null);
  const [exportMsg, setExportMsg] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const loadEnv = async () => {
    setLoadingEnv(true);
    setError(null);
    try {
      const info = await window.coreshift.maintenance.env();
      setEnv(info);
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setLoadingEnv(false);
    }
  };

  useEffect(() => {
    void loadEnv();
    void window.coreshift.maintenance
      .queueState()
      .then((s) => setQueue(s))
      .catch(() => {});
    // Consulta somente leitura do histórico para avisar sobre execuções interrompidas ainda não dispensadas
    if (window.coreshift.maintenance?.unknownCount) {
      void window.coreshift.maintenance
        .unknownCount()
        .then(({ count }) => {
          setUnknownRunsCount(count);
        })
        .catch(() => {});
    } else if (window.coreshift.maintenance?.history) {
      void window.coreshift.maintenance
        .history(50)
        .then((runs) => {
          const unknownCount = runs.filter((r) => r.status === 'unknown-result').length;
          setUnknownRunsCount(unknownCount);
        })
        .catch(() => {});
    }

    const unsub = window.coreshift.maintenance.onQueueChanged((nextState) => {
      setQueue(nextState);
      if (!nextState.running) {
        void loadEnv();
      }
    });
    return () => unsub();
  }, []);

  const isRunning = Boolean(queue?.running);
  const isCreatingRestorePoint = Boolean(queue?.running && queue.restorePoint.status === 'creating');
  const isBusy = isRunning || starting;

  const toggleOp = (id: MaintenanceOpId) => {
    if (isRunning) return;
    setReviewOps(null);
    setSelectedOps((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const prepareTempPlanFor = async (scopes: TempScopeId[]) => {
    if (scopes.length === 0) {
      setTempPlan(null);
      return;
    }
    setPreparingTempPlan(true);
    setError(null);
    try {
      const plan = await window.coreshift.maintenance.prepareTempPlan({
        scanId: env?.tempScanId,
        tempScopes: scopes
      });
      setTempPlan(plan);
    } catch (err) {
      setTempPlan(null);
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setPreparingTempPlan(false);
    }
  };

  const toggleTempScope = (scope: TempScopeId) => {
    if (isRunning) return;
    setConfirmTempCleanup(false);
    setTempPlan(null);
    setTempScopes((prev) => {
      const next = new Set(prev);
      if (next.has(scope)) next.delete(scope);
      else next.add(scope);
      if (reviewOps?.includes('clean-temp')) {
        void prepareTempPlanFor(Array.from(next));
      }
      return next;
    });
  };

  const loadVerifyAndRepairPreset = () => {
    if (isBusy) return;
    const presetOps = [...DEFAULT_VERIFY_REPAIR_PRESET];
    setSelectedOps(new Set(presetOps));
    setCreateRestorePoint(true);
    setConfirmTempCleanup(false);
    setConfirmChkdskFix(false);
    setTempPlan(null);
    setReviewOps(presetOps);
  };

  const openReviewFor = (ops: MaintenanceOpId[]) => {
    if (ops.length === 0 || isRunning) return;
    setConfirmTempCleanup(false);
    setConfirmChkdskFix(false);
    setTempPlan(null);
    setReviewOps(ops);
    if (ops.includes('clean-temp')) {
      void prepareTempPlanFor(Array.from(tempScopes));
    }
  };

  const confirmedDrive = env?.systemDriveValid && env.systemDrive ? env.systemDrive : null;
  const driveLabel = confirmedDrive ?? 'unidade não confirmada';

  const handleCopyManualCommand = async (cmd: string) => {
    const res = await copyTextToClipboard(cmd);
    if (res.ok) {
      setCopiedMsg(`Comando copiado: ${cmd}`);
      setTimeout(() => setCopiedMsg(null), 3000);
    } else {
      setError(res.error ?? 'Não foi possível copiar o comando para a área de transferência.');
    }
  };

  const handleCopyConfig = async () => {
    const opsList = OPERATION_CARDS.filter((c) => selectedOps.has(c.id));
    const lines = [
      'CoreShift — Configuração de Manutenção do Sistema',
      `Unidade do Windows: ${driveLabel}${confirmedDrive && env?.systemDriveFileSystem ? ` (${env.systemDriveFileSystem})` : ''}`,
      `Privilégios atuais: ${env?.userIsAdmin ? 'Administrador' : 'Usuário padrão'}`,
      `Ponto de restauração antes de iniciar: ${createRestorePoint ? 'Sim' : 'Não'}`,
      `Operações selecionadas (${opsList.length} de 6):`,
      ...(opsList.length > 0
        ? opsList.map((o) => `  - ${o.title} [${o.command.replace('<unidade>', driveLabel)}]`)
        : ['  (nenhuma operação selecionada)']),
      ...(selectedOps.has('clean-temp')
        ? [`Escopos de limpeza selecionados: ${Array.from(tempScopes).join(', ') || 'nenhum'}`]
        : [])
    ];
    const res = await copyTextToClipboard(lines.join('\n'));
    if (res.ok) {
      setCopiedMsg('Configuração copiada para a área de transferência.');
      setTimeout(() => setCopiedMsg(null), 3000);
    } else {
      setError(res.error ?? 'Não foi possível copiar para a área de transferência.');
    }
  };

  const handleStart = async (ops: MaintenanceOpId[], continueIfRestorePointFails = false) => {
    if (ops.length === 0 || isRunning) return;
    setStarting(true);
    setError(null);
    setExportMsg(null);
    try {
      const state = await window.coreshift.maintenance.start({
        operations: ops,
        createRestorePoint,
        tempScopes: ops.includes('clean-temp') ? Array.from(tempScopes) : [],
        tempPlanId: ops.includes('clean-temp') ? tempPlan?.planId : undefined,
        expectedSystemVolumeId: env?.systemVolumeId ?? undefined,
        confirmed: true,
        confirmTempCleanup: ops.includes('clean-temp') ? confirmTempCleanup : undefined,
        confirmChkdskFix: ops.includes('chkdsk-fix') ? confirmChkdskFix : undefined,
        continueIfRestorePointFails
      });
      setQueue(state);
      if (state.running || state.restorePoint.status !== 'failed') {
        setReviewOps(null);
        setTempPlan(null);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setStarting(false);
    }
  };

  const handleStopAfterCurrent = async () => {
    try {
      const state = await window.coreshift.maintenance.stopAfterCurrent();
      setQueue(state);
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    }
  };

  const handleExportLog = async () => {
    setError(null);
    setExportMsg(null);
    try {
      const res = await window.coreshift.maintenance.exportLog();
      if (res.saved && res.path) {
        setExportMsg(`Log salvo em: ${res.path}`);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    }
  };

  const reviewNeedsTempConfirm = Boolean(reviewOps?.includes('clean-temp'));
  const reviewNeedsChkdskConfirm = Boolean(reviewOps?.includes('chkdsk-fix'));
  const canConfirmReview =
    Boolean(reviewOps && reviewOps.length > 0) &&
    (!reviewNeedsTempConfirm || (confirmTempCleanup && tempScopes.size > 0 && Boolean(tempPlan) && !preparingTempPlan)) &&
    (!reviewNeedsChkdskConfirm || (confirmChkdskFix && Boolean(confirmedDrive)));

  const restorePointPaused =
    queue &&
    !queue.running &&
    (queue.restorePoint.status === 'failed' || queue.restorePoint.status === 'unavailable') &&
    queue.items.length > 0 &&
    queue.items.every((i) => i.status === 'not-started');

  return (
    <div className="space-y-4">
      {/* Cabeçalho */}
      <Panel
        title="Manutenção do sistema"
        description="Diagnostique, repare e mantenha o Windows saudável."
        actions={
          <div className="flex items-center gap-2 flex-wrap">
            <Button
              size="sm"
              variant="secondary"
              loading={loadingEnv}
              icon={<RefreshCw className={`w-3.5 h-3.5 ${loadingEnv ? 'animate-spin' : ''}`} />}
              onClick={() => void loadEnv()}
            >
              Atualizar prévia
            </Button>
            <Button
              size="sm"
              variant="secondary"
              disabled={isBusy}
              onClick={loadVerifyAndRepairPreset}
            >
              Selecionar verificação e reparo
            </Button>
          </div>
        }
        className="space-y-3"
      >
        <div className="flex items-center gap-3 flex-wrap text-[11px] text-[var(--text-secondary)] pt-2 border-t border-[var(--border-subtle)]">
          <span className="inline-flex items-center gap-1.5">
            <HardDrive className="w-3.5 h-3.5 text-[var(--accent)]" aria-hidden="true" />
            Unidade do Windows:{' '}
            <strong className="mono-num text-[var(--text-primary)]">
              {env?.systemDrive ?? 'Não identificada'}
            </strong>
            {env?.systemDriveFileSystem ? ` (${env.systemDriveFileSystem})` : ''}
            {env && !env.systemDriveValid && env.systemDriveBlockReason ? (
              <span className="text-[var(--danger)]"> — {env.systemDriveBlockReason}</span>
            ) : null}
          </span>
          <span className="inline-flex items-center gap-1.5">
            {env?.userIsAdmin ? (
              <ShieldCheck className="w-3.5 h-3.5 text-[var(--ok)]" aria-hidden="true" />
            ) : (
              <ShieldAlert className="w-3.5 h-3.5 text-[var(--warn)]" aria-hidden="true" />
            )}
            Sessão atual:{' '}
            <strong className="text-[var(--text-primary)]">
              {env?.userIsAdmin ? 'Administrador' : 'Usuário padrão (ações administrativas exigem elevação)'}
            </strong>
          </span>
        </div>
      </Panel>

      {error && <Toast tone="danger" message={error} onDismiss={() => setError(null)} />}
      {copiedMsg && <Toast tone="safe" message={copiedMsg} onDismiss={() => setCopiedMsg(null)} />}
      {exportMsg && <Toast tone="safe" message={exportMsg} onDismiss={() => setExportMsg(null)} />}

      {unknownRunsCount > 0 && !unknownBannerDismissed && (
        <Panel className="border-[var(--warn)] space-y-2 text-[12.5px]">
          <div className="flex items-center justify-between gap-2 flex-wrap">
            <div className="flex items-center gap-2 font-semibold text-[var(--warn)]">
              <AlertTriangle className="w-4 h-4 shrink-0" aria-hidden="true" />
              <span>
                {unknownRunsCount === 1
                  ? '1 operação de manutenção anterior ficou com Resultado desconhecido'
                  : `${unknownRunsCount} operações de manutenção anteriores ficaram com Resultado desconhecido`}
              </span>
            </div>
            <div className="flex items-center gap-2">
              <Button size="sm" variant="secondary" onClick={() => setRoute('history')}>
                Abrir Histórico
              </Button>
              <Button
                size="sm"
                variant="ghost"
                onClick={() => {
                  setUnknownBannerDismissed(true);
                  setUnknownRunsCount(0);
                  if (window.coreshift.maintenance?.acknowledgeUnknown) {
                    void window.coreshift.maintenance.acknowledgeUnknown().catch(() => {});
                  }
                }}
              >
                Dispensar
              </Button>
            </div>
          </div>
          <p className="text-[11.5px] text-[var(--text-secondary)]">
            O CoreShift foi encerrado antes da conclusão dessa execução. Por segurança, nenhuma operação é repetida automaticamente — consulte os detalhes no Histórico antes de decidir se deseja executar novamente.
          </p>
        </Panel>
      )}

      {isCreatingRestorePoint && (
        <Panel className="border-[var(--accent-border)] text-[12.5px]">
          <div className="flex items-center gap-2 font-semibold text-[var(--accent)]">
            <Loader2 className="w-4 h-4 shrink-0 animate-spin" aria-hidden="true" />
            <span>Criando ponto de restauração do Windows…</span>
          </div>
          <p className="mt-1 text-[var(--text-secondary)]">
            Aguarde a conclusão do ponto de restauração. Os botões de execução permanecem desabilitados até o término da fila.
          </p>
        </Panel>
      )}

      {/* Barra de controle da seleção */}
      <Panel className="space-y-2.5 text-[12.5px]">
        <div className="flex items-center justify-between flex-wrap gap-3">
          <div className="flex items-center gap-4 flex-wrap">
            <span className="font-semibold text-[var(--text-primary)]">
              {selectedOps.size} de 6 operações selecionadas
            </span>

            <Checkbox
              label="Criar ponto de restauração antes de iniciar"
              checked={createRestorePoint}
              disabled={isBusy}
              onChange={(e) => setCreateRestorePoint(e.target.checked)}
            />
          </div>

          <div className="flex items-center gap-2 flex-wrap">
            <Button
              size="sm"
              variant="secondary"
              icon={<ClipboardCopy className="w-3.5 h-3.5" />}
              onClick={() => void handleCopyConfig()}
            >
              Copiar configuração selecionada
            </Button>

            <Button
              size="sm"
              variant="primary"
              disabled={selectedOps.size === 0 || isBusy}
              onClick={() => openReviewFor(Array.from(selectedOps))}
            >
              Revisar e executar
            </Button>
          </div>
        </div>

        {createRestorePoint && (
          <div className="text-[11px] text-[var(--text-muted)]">
            Aviso: pontos de restauração protegem configurações e arquivos de sistema do Windows, mas{' '}
            <strong>não recuperam arquivos temporários excluídos</strong>.
          </div>
        )}
      </Panel>

      {/* Painel de revisão antes da execução */}
      {reviewOps && reviewOps.length > 0 && (
        <Panel
          title={`Revisar e confirmar execução (${reviewOps.length} operação(ões))`}
          className="border-[var(--accent-border)] space-y-3 text-[12.5px]"
        >
          <List ariaLabel="Operações de manutenção selecionadas">
            {OPERATION_CARDS.filter((c) => reviewOps.includes(c.id)).map((c) => {
              const targetDrive =
                c.id === 'clean-temp'
                  ? env?.tempScopes
                      .filter((t) => tempScopes.has(t.scope))
                      .map((t) => `${t.drive ?? '?'} (${t.path})`)
                      .join(' · ') || 'TEMP'
                  : env?.systemDrive ?? 'Não identificada';
              return (
                <ListRow key={c.id} className="flex-col items-stretch gap-1 text-[11px] py-2">
                  <div className="flex items-center justify-between gap-2 flex-wrap">
                    <span>
                      <strong className="text-[var(--text-primary)]">{c.title}</strong> —{' '}
                      <span className="mono-num text-[var(--text-secondary)]">
                        {c.command.replace('<unidade>', env?.systemDrive ?? 'Não identificada')}
                      </span>
                    </span>
                    <div className="flex items-center gap-1.5 flex-wrap">
                      <span className="px-2 py-0.5 rounded-[var(--radius-control)] bg-[var(--bg-elevated)] text-[var(--text-secondary)]">
                        {c.altersSystem ? 'Altera o sistema' : 'Somente diagnóstico'}
                      </span>
                      <span className="px-2 py-0.5 rounded-[var(--radius-control)] bg-[var(--bg-elevated)] text-[var(--text-secondary)]">
                        {c.mayRequireReboot ? 'Pode exigir reinicialização' : 'Sem reinicialização'}
                      </span>
                      {c.requiresAdmin && (
                        <span className="px-2 py-0.5 rounded-[var(--radius-control)] bg-[var(--bg-elevated)] text-[var(--warn)]">
                          Requer Admin
                        </span>
                      )}
                    </div>
                  </div>
                  <div className="text-[var(--text-muted)] mono-num">
                    Unidade/alvo: {targetDrive}
                  </div>
                </ListRow>
              );
            })}
          </List>

          {reviewNeedsChkdskConfirm && (
            <div className="p-2.5 rounded-[var(--radius-control)] bg-[var(--bg-elevated)] border border-[var(--warn)] space-y-2">
              <div className="text-[11px] text-[var(--warn)]">
                Aviso: no volume do Windows em uso, o CoreShift não responde automaticamente a perguntas interativas nem altera o registro de inicialização, portanto o aplicativo pode não conseguir agendar o reparo.
              </div>
              <Checkbox
                label={`Confirmação específica (chkdsk ${driveLabel} /f): entendo que a reparação do volume do Windows pode não ser agendada automaticamente e que qualquer reinicialização será feita manualmente por mim.`}
                checked={confirmChkdskFix}
                disabled={!confirmedDrive}
                onChange={(e) => setConfirmChkdskFix(e.target.checked)}
              />
            </div>
          )}

          {reviewNeedsTempConfirm && (
            <div className="p-2.5 rounded-[var(--radius-control)] bg-[var(--bg-elevated)] border border-[var(--warn)]">
              <Checkbox
                label={
                  preparingTempPlan
                    ? 'Confirmação específica (limpeza de temporários): preparando plano imutável de prévia…'
                    : tempPlan
                      ? `Confirmação específica (limpeza de temporários): confirmo a remoção exclusiva dos ${tempPlan.fileCount} arquivo(s) (${formatBytes(tempPlan.totalBytes)}) congelados na prévia dos escopos selecionados (${Array.from(tempScopes).join(', ')}). Arquivos fora da prévia, novos, alterados ou atrás de junções permanecem intactos; pontos de restauração não recuperam arquivos temporários excluídos.`
                      : 'Confirmação específica (limpeza de temporários): selecione ao menos um escopo para gerar a prévia imutável.'
                }
                checked={confirmTempCleanup}
                disabled={preparingTempPlan || !tempPlan}
                onChange={(e) => setConfirmTempCleanup(e.target.checked)}
              />
            </div>
          )}

          <div className="flex items-center gap-2">
            <Button
              size="sm"
              variant="primary"
              loading={starting}
              disabled={!canConfirmReview || isRunning}
              onClick={() => void handleStart(reviewOps, false)}
            >
              {starting ? 'Iniciando…' : 'Confirmar e executar'}
            </Button>
            <Button size="sm" variant="secondary" onClick={() => setReviewOps(null)}>
              Cancelar
            </Button>
          </div>
        </Panel>
      )}

      {/* Aviso quando criação de ponto de restauração falhou/está indisponível */}
      {restorePointPaused && queue && (
        <Panel className="border-[var(--warn)] space-y-2.5 text-[12.5px]">
          <div className="flex items-center gap-2 font-semibold text-[var(--warn)]">
            <AlertTriangle className="w-4 h-4 shrink-0" aria-hidden="true" />
            <span>Ponto de restauração não pôde ser criado — decisão necessária</span>
          </div>
          <p className="text-[var(--text-secondary)]">{queue.restorePoint.message}</p>
          <Button
            size="sm"
            variant="primary"
            loading={starting}
            onClick={() =>
              void handleStart(
                queue.items.map((i) => i.id),
                true
              )
            }
          >
            Continuar mesmo sem ponto de restauração
          </Button>
        </Panel>
      )}

      {/* Lista das 6 operações */}
      <Panel padded={false}>
        <List ariaLabel="Operações de manutenção do sistema" className="border-0">
          {OPERATION_CARDS.map((op) => {
            const checked = selectedOps.has(op.id);
            const chkdskFixBlocked = op.id === 'chkdsk-fix' && Boolean(env && !env.systemDriveValid);
            const displayCommand = op.command.replace('<unidade>', driveLabel);
            return (
              <ListRow key={op.id} selected={checked} className="flex-col items-stretch gap-2.5 py-3.5 px-4 text-[12.5px]">
                <div className="flex items-start justify-between gap-3 flex-wrap">
                  <div className="min-w-0 flex-1 space-y-1">
                    <Checkbox
                      label={op.title}
                      description={displayCommand}
                      checked={checked && !chkdskFixBlocked}
                      disabled={isRunning || chkdskFixBlocked}
                      onChange={() => toggleOp(op.id)}
                    />
                    <p className="pl-6 text-[var(--text-secondary)]">{op.description}</p>
                    <p className="pl-6 text-[11px] text-[var(--text-muted)]">{op.effects}</p>
                    {chkdskFixBlocked && (
                      <p className="pl-6 text-[11px] text-[var(--warn)]">
                        Desabilitado: unidade não confirmada. Confirme o volume do Windows antes de usar chkdsk /f.
                      </p>
                    )}
                  </div>

                  <div className="flex items-center gap-2 shrink-0">
                    <span
                      className={`px-2 py-0.5 rounded-[var(--radius-control)] bg-[var(--bg-elevated)] text-[11px] ${
                        op.requiresAdmin ? 'text-[var(--warn)]' : 'text-[var(--ok)]'
                      }`}
                    >
                      {op.requiresAdmin ? 'Administrador' : 'Usuário padrão'}
                    </span>
                    <Button
                      size="sm"
                      variant="secondary"
                      disabled={isBusy || chkdskFixBlocked}
                      icon={<Play className="w-3 h-3" />}
                      onClick={() => openReviewFor([op.id])}
                    >
                      Executar individualmente
                    </Button>
                  </div>
                </div>

                {op.id === 'clean-temp' && env && (
                  <div className="pl-6 space-y-1.5 pt-1">
                    {env.tempScopes.map((tp) => {
                      const scopeSelected = tempScopes.has(tp.scope);
                      return (
                        <div
                          key={tp.scope}
                          className="p-2 rounded-[var(--radius-control)] bg-[var(--bg-elevated)] border border-[var(--border-subtle)] flex items-center justify-between gap-2 text-[11px]"
                        >
                          <Checkbox
                            label={tp.requiresAdmin ? `${tp.label} (Admin)` : tp.label}
                            description={tp.path}
                            checked={scopeSelected}
                            disabled={isRunning}
                            onChange={() => toggleTempScope(tp.scope)}
                          />
                          <div className="text-right shrink-0 mono-num">
                            <div className="font-semibold text-[var(--text-primary)]">
                              {formatBytes(tp.estimatedBytes)}
                            </div>
                            <div className="text-[11px] text-[var(--text-muted)]">{tp.fileCount} itens</div>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )}
              </ListRow>
            );
          })}
        </List>
      </Panel>

      {/* Progresso e resultados da fila */}
      {queue && queue.items.length > 0 && (
        <Panel
          title={
            isCreatingRestorePoint
              ? 'Criando ponto de restauração…'
              : isRunning
                ? 'Manutenção em andamento'
                : 'Resultados da última execução'
          }
          description={
            queue.restorePoint.status !== 'not-requested'
              ? `Ponto de restauração: ${queue.restorePoint.message}`
              : undefined
          }
          actions={
            <div className="flex items-center gap-2">
              {isRunning && !queue.stopAfterCurrent && (
                <Button size="sm" variant="secondary" onClick={() => void handleStopAfterCurrent()}>
                  Parar após a operação atual
                </Button>
              )}
              {!isRunning && (
                <Button
                  size="sm"
                  variant="secondary"
                  icon={<Download className="w-3.5 h-3.5" />}
                  onClick={() => void handleExportLog()}
                >
                  Exportar log
                </Button>
              )}
            </div>
          }
          padded={false}
        >
          <List ariaLabel="Resultados da fila de manutenção" className="border-0">
            {queue.items.map((item) => {
              const meta = STATUS_META[item.status];
              return (
                <ListRow key={item.id} className="flex-col items-stretch gap-1.5 py-3 px-4">
                  <div className="flex items-center justify-between gap-2 flex-wrap text-[12.5px]">
                    <div className="flex items-center gap-2">
                      {item.status === 'running' && (
                        <Loader2 className="w-3.5 h-3.5 animate-spin text-[var(--accent)]" aria-hidden="true" />
                      )}
                      {item.status === 'success' && (
                        <CheckCircle2 className="w-3.5 h-3.5 text-[var(--ok)]" aria-hidden="true" />
                      )}
                      {item.status === 'failed' && (
                        <XCircle className="w-3.5 h-3.5 text-[var(--danger)]" aria-hidden="true" />
                      )}
                      {(item.status === 'inconclusive' ||
                        item.status === 'scheduled-reboot' ||
                        item.status === 'reboot-required' ||
                        item.status === 'awaiting-decision') && (
                        <HelpCircle className="w-3.5 h-3.5 text-[var(--warn)]" aria-hidden="true" />
                      )}
                      {item.id === 'flush-dns' && item.status === 'queued' && (
                        <Wifi className="w-3.5 h-3.5 text-[var(--text-muted)]" aria-hidden="true" />
                      )}
                      {item.id === 'clean-temp' && item.status === 'queued' && (
                        <Trash2 className="w-3.5 h-3.5 text-[var(--text-muted)]" aria-hidden="true" />
                      )}
                      <span className="font-semibold text-[var(--text-primary)]">{item.title}</span>
                      {item.durationMs !== null && (
                        <span className="text-[11px] text-[var(--text-muted)] tabular-nums">
                          {formatDurationSec(item.durationMs, 1)}
                        </span>
                      )}
                    </div>
                    <span
                      className={`font-medium ${
                        item.status === 'running' && item.slowRunning
                          ? 'text-[var(--warn)]'
                          : statusTokenToClass(meta.color)
                      }`}
                    >
                      {item.status === 'running' && item.slowRunning ? 'Demorando mais que o normal' : meta.label}
                    </span>
                  </div>

                  {item.status === 'running' && (
                    <div className="space-y-1">
                      <div className="flex items-center justify-between gap-2 text-[11px] text-[var(--text-muted)] tabular-nums">
                        <span>
                          Tempo decorrido: {formatDurationSec(item.elapsedMs ?? 0, 0)}
                        </span>
                        <span>
                          Progresso: {item.progressPct !== null ? `${item.progressPct}%` : 'Não disponível'}
                        </span>
                      </div>
                      <div className="w-full h-1.5 rounded-full bg-[var(--bg-elevated)] overflow-hidden">
                        {item.progressPct !== null ? (
                          <div
                            className="h-full bg-[var(--accent)] rounded-full transition-all"
                            style={{ width: `${Math.min(100, Math.max(0, item.progressPct))}%` }}
                          />
                        ) : (
                          <div className="h-full w-1/3 bg-[var(--accent)] animate-pulse rounded-full" />
                        )}
                      </div>
                    </div>
                  )}

                  {item.summary && <div className="text-[11px] text-[var(--text-secondary)]">{item.summary}</div>}

                  {item.cleanupMetrics && (
                    <div className="flex items-center gap-4 flex-wrap text-[11px] mono-num text-[var(--text-secondary)]">
                      <span>Estimado: {formatBytes(item.cleanupMetrics.estimatedBytes)}</span>
                      <span className="text-[var(--ok)]">
                        Efetivamente removido: {formatBytes(item.cleanupMetrics.removedBytes)}
                      </span>
                      <span>Removidos: {item.cleanupMetrics.removedFiles}</span>
                      <span>Ignorados/em uso: {item.cleanupMetrics.skippedFiles}</span>
                    </div>
                  )}

                  {item.status === 'awaiting-decision' && item.id === 'sfc-scan' && !isRunning && (
                    <div className="pt-1">
                      <Button
                        size="sm"
                        variant="secondary"
                        icon={<Play className="w-3 h-3" />}
                        onClick={() => openReviewFor(['sfc-scan'])}
                      >
                        Executar SFC individualmente
                      </Button>
                    </div>
                  )}

                  {item.id === 'chkdsk-fix' && item.scheduleUnconfirmed && item.manualCommand && (
                    <div className="p-2.5 rounded-[var(--radius-control)] bg-[var(--bg-elevated)] border border-[var(--warn)] space-y-2 text-[11px]">
                      <div className="font-semibold text-[var(--warn)]">Agendamento não confirmado</div>
                      <p className="text-[var(--text-secondary)]">
                        Para agendar a reparação do volume do Windows para a próxima reinicialização, copie o comando abaixo e execute-o manualmente em um terminal como Administrador (o CoreShift não executa este comando nem altera BootExecute):
                      </p>
                      <div className="flex items-center justify-between gap-2 flex-wrap">
                        <code className="px-2 py-1 rounded-[var(--radius-control)] bg-[var(--bg-panel)] border border-[var(--border-subtle)] text-[var(--text-primary)] mono-num">
                          {item.manualCommand}
                        </code>
                        <Button
                          size="sm"
                          variant="secondary"
                          icon={<ClipboardCopy className="w-3 h-3" />}
                          onClick={() => void handleCopyManualCommand(item.manualCommand!)}
                        >
                          Copiar comando
                        </Button>
                      </div>
                    </div>
                  )}

                  {item.error && <div className="text-[11px] text-[var(--danger)]">{item.error}</div>}

                  {item.historyWarning && (
                    <div className="text-[11px] text-[var(--warn)]">{item.historyWarning}</div>
                  )}

                  {item.outputExcerpt && (
                    <pre className="p-2 rounded-[var(--radius-control)] bg-[var(--bg-elevated)] border border-[var(--border-subtle)] text-[11px] text-[var(--text-muted)] mono-num whitespace-pre-wrap max-h-36 overflow-y-auto">
                      {item.outputExcerpt}
                    </pre>
                  )}
                </ListRow>
              );
            })}
          </List>
        </Panel>
      )}
    </div>
  );
}
