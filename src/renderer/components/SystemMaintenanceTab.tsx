import { useEffect, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  CheckSquare,
  ClipboardCopy,
  Download,
  HardDrive,
  HelpCircle,
  Loader2,
  Play,
  RefreshCw,
  ShieldAlert,
  ShieldCheck,
  Square,
  Trash2,
  Wifi,
  Wrench,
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
import { formatBytes } from '@renderer/lib/format';

interface OpCardMeta {
  id: MaintenanceOpId;
  title: string;
  command: string;
  description: string;
  requiresAdmin: boolean;
  effects: string;
}

const OPERATION_CARDS: readonly OpCardMeta[] = [
  {
    id: 'dism-restore',
    title: 'Reparar imagem do Windows',
    command: 'DISM /Online /Cleanup-Image /RestoreHealth',
    description: 'Repara o repositório de componentes do Windows usando arquivos íntegros.',
    requiresAdmin: true,
    effects: 'Pode levar vários minutos e requer conexão com o Windows Update ou fonte local de reparação.'
  },
  {
    id: 'sfc-scan',
    title: 'Reparar arquivos do sistema',
    command: 'sfc /scannow',
    description: 'Verifica e repara arquivos protegidos do sistema operacional.',
    requiresAdmin: true,
    effects: 'Quando selecionado junto com DISM, executa sempre após o DISM. Se o DISM falhar, aguarda sua decisão.'
  },
  {
    id: 'chkdsk-scan',
    title: 'Verificar integridade do disco',
    command: 'chkdsk <unidade> /scan',
    description: 'Executa verificação online no volume do Windows sem desmontar a unidade.',
    requiresAdmin: true,
    effects: 'Somente diagnóstico online (NTFS). Informa se foram encontrados erros ou necessidade de reparação.'
  },
  {
    id: 'chkdsk-fix',
    title: 'Reparar erros do disco',
    command: 'chkdsk <unidade> /f',
    description: 'Corrige erros no sistema de arquivos do volume do Windows ou agenda a verificação no próximo boot.',
    requiresAdmin: true,
    effects: 'Exige confirmação específica. No volume do sistema, geralmente agenda para o próximo boot (reinicialização manual).'
  },
  {
    id: 'flush-dns',
    title: 'Limpar cache DNS',
    command: 'NetworkService.flushDns() — ipconfig /flushdns',
    description: 'Limpa o cache local de resolução de nomes (reaproveita a ação nativa de Rede e internet).',
    requiresAdmin: false,
    effects: 'Rápido e seguro; renova endereços DNS em cache sem desconectar a rede.'
  },
  {
    id: 'clean-temp',
    title: 'Limpar temporários',
    command: 'CleanupManager (%TEMP% e %SystemRoot%\\Temp)',
    description: 'Remove arquivos temporários confirmados preservando pastas raiz, itens em uso e links simbólicos/junções.',
    requiresAdmin: false,
    effects: 'Exige confirmação específica. %SystemRoot%\\Temp requer privilégios de Administrador.'
  }
];

const STATUS_META: Record<MaintenanceOpStatus, { label: string; color: string }> = {
  queued: { label: 'Na fila', color: 'var(--text-secondary)' },
  running: { label: 'Executando', color: 'var(--accent)' },
  success: { label: 'Sucesso', color: 'var(--ok)' },
  failed: { label: 'Falha', color: 'var(--danger)' },
  skipped: { label: 'Ignorado', color: 'var(--text-muted)' },
  inconclusive: { label: 'Inconclusivo', color: 'var(--warn)' },
  'scheduled-reboot': { label: 'Agendado para reinicialização', color: 'var(--warn)' },
  'reboot-required': { label: 'Reinicialização necessária', color: 'var(--warn)' },
  'awaiting-decision': { label: 'Aguardando decisão', color: 'var(--warn)' },
  'not-started': { label: 'Não iniciado', color: 'var(--text-muted)' }
};

export function SystemMaintenanceTab() {
  const [env, setEnv] = useState<MaintenanceEnvironmentInfo | null>(null);
  const [loadingEnv, setLoadingEnv] = useState(false);
  const [selectedOps, setSelectedOps] = useState<Set<MaintenanceOpId>>(new Set());
  const [tempScopes, setTempScopes] = useState<Set<TempScopeId>>(new Set(['user-temp']));
  const [createRestorePoint, setCreateRestorePoint] = useState(false);

  const [reviewOps, setReviewOps] = useState<MaintenanceOpId[] | null>(null);
  const [confirmTempCleanup, setConfirmTempCleanup] = useState(false);
  const [confirmChkdskFix, setConfirmChkdskFix] = useState(false);
  const [tempPlan, setTempPlan] = useState<CleanupExecutionPlanPreview | null>(null);
  const [preparingTempPlan, setPreparingTempPlan] = useState(false);

  const [queue, setQueue] = useState<MaintenanceQueueState | null>(null);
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

    const unsub = window.coreshift.maintenance.onQueueChanged((nextState) => {
      setQueue(nextState);
      if (!nextState.running) {
        void loadEnv();
      }
    });
    return () => unsub();
  }, []);

  const isRunning = Boolean(queue?.running);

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

  const loadFullMaintenancePreset = () => {
    if (isRunning) return;
    const allScopes: TempScopeId[] = ['user-temp', 'windows-temp'];
    setSelectedOps(new Set(OPERATION_CARDS.map((o) => o.id)));
    setTempScopes(new Set(allScopes));
    setCreateRestorePoint(true);
    setConfirmTempCleanup(false);
    setConfirmChkdskFix(false);
    setTempPlan(null);
    setReviewOps(OPERATION_CARDS.map((o) => o.id));
    void prepareTempPlanFor(allScopes);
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

  const handleCopyConfig = async () => {
    const opsList = OPERATION_CARDS.filter((c) => selectedOps.has(c.id));
    const lines = [
      'CoreShift — Configuração de Manutenção do Sistema',
      `Unidade do Windows: ${env?.systemDrive ?? 'C:'}${env?.systemDriveFileSystem ? ` (${env.systemDriveFileSystem})` : ''}`,
      `Privilégios atuais: ${env?.userIsAdmin ? 'Administrador' : 'Usuário padrão'}`,
      `Ponto de restauração antes de iniciar: ${createRestorePoint ? 'Sim' : 'Não'}`,
      `Operações selecionadas (${opsList.length} de 6):`,
      ...(opsList.length > 0
        ? opsList.map((o) => `  - ${o.title} [${o.command.replace('<unidade>', env?.systemDrive ?? 'C:')}]`)
        : ['  (nenhuma operação selecionada)']),
      ...(selectedOps.has('clean-temp')
        ? [`Escopos de limpeza selecionados: ${Array.from(tempScopes).join(', ') || 'nenhum'}`]
        : [])
    ];
    try {
      await navigator.clipboard.writeText(lines.join('\n'));
      setCopiedMsg('Configuração copiada para a área de transferência.');
      setTimeout(() => setCopiedMsg(null), 3000);
    } catch {
      setError('Não foi possível copiar para a área de transferência.');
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
    (!reviewNeedsChkdskConfirm || confirmChkdskFix);

  const restorePointPaused =
    queue &&
    !queue.running &&
    (queue.restorePoint.status === 'failed' || queue.restorePoint.status === 'unavailable') &&
    queue.items.length > 0 &&
    queue.items.every((i) => i.status === 'not-started');

  return (
    <div className="space-y-4">
      {/* Cabeçalho */}
      <div className="card p-4 space-y-3 text-xs">
        <div className="flex items-start justify-between flex-wrap gap-3">
          <div className="space-y-0.5">
            <h3 className="text-sm font-semibold flex items-center gap-2">
              <Wrench className="w-4 h-4 text-[var(--accent)]" />
              Manutenção do sistema
            </h3>
            <p className="text-[var(--text-secondary)]">
              Diagnostique, repare e mantenha o Windows saudável
            </p>
          </div>

          <div className="flex items-center gap-2 flex-wrap">
            <button
              type="button"
              disabled={loadingEnv}
              onClick={() => void loadEnv()}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-elevated)] cursor-pointer"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${loadingEnv ? 'animate-spin' : ''}`} />
              Atualizar prévia
            </button>
            <button
              type="button"
              disabled={isRunning}
              onClick={loadFullMaintenancePreset}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-[var(--accent)] text-[var(--accent-text)] bg-[var(--accent-soft)] cursor-pointer disabled:opacity-50"
            >
              Manutenção completa
            </button>
          </div>
        </div>

        {/* Informações de ambiente detectadas nativamente */}
        <div className="flex items-center gap-3 flex-wrap text-[11px] text-[var(--text-secondary)] pt-1 border-t border-[var(--border-subtle)]">
          <span className="inline-flex items-center gap-1.5">
            <HardDrive className="w-3.5 h-3.5 text-[var(--accent)]" />
            Unidade do Windows: <strong className="mono-num text-[var(--text-primary)]">{env?.systemDrive ?? 'C:'}</strong>
            {env?.systemDriveFileSystem ? ` (${env.systemDriveFileSystem})` : ''}
          </span>
          <span className="inline-flex items-center gap-1.5">
            {env?.userIsAdmin ? (
              <ShieldCheck className="w-3.5 h-3.5 text-[var(--ok)]" />
            ) : (
              <ShieldAlert className="w-3.5 h-3.5 text-[var(--warn)]" />
            )}
            Sessão atual:{' '}
            <strong className="text-[var(--text-primary)]">
              {env?.userIsAdmin ? 'Administrador' : 'Usuário padrão (ações administrativas exigem elevação)'}
            </strong>
          </span>
        </div>
      </div>

      {error && (
        <div className="card p-3 text-xs text-[var(--danger)] border-[var(--danger)] flex items-start gap-2">
          <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
          <span>{error}</span>
        </div>
      )}

      {copiedMsg && (
        <div className="card p-2.5 text-xs text-[var(--ok)] border-[var(--ok)]">{copiedMsg}</div>
      )}
      {exportMsg && (
        <div className="card p-2.5 text-xs text-[var(--ok)] border-[var(--ok)] selectable">{exportMsg}</div>
      )}

      {/* Barra de controle da seleção */}
      <div className="card p-3.5 flex items-center justify-between flex-wrap gap-3 text-xs">
        <div className="flex items-center gap-4 flex-wrap">
          <span className="font-semibold">
            {selectedOps.size} de 6 operações selecionadas
          </span>

          <label className="inline-flex items-center gap-2 cursor-pointer select-none">
            <input
              type="checkbox"
              checked={createRestorePoint}
              disabled={isRunning}
              onChange={(e) => setCreateRestorePoint(e.target.checked)}
              className="accent-[var(--accent)]"
            />
            <span>Criar ponto de restauração antes de iniciar</span>
          </label>
        </div>

        <div className="flex items-center gap-2 flex-wrap">
          <button
            type="button"
            onClick={() => void handleCopyConfig()}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-elevated)] hover:border-[var(--accent)] cursor-pointer"
          >
            <ClipboardCopy className="w-3.5 h-3.5" />
            Copiar configuração selecionada
          </button>

          <button
            type="button"
            disabled={selectedOps.size === 0 || isRunning}
            onClick={() => openReviewFor(Array.from(selectedOps))}
            className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg font-medium cursor-pointer disabled:opacity-50"
            style={{ backgroundColor: 'var(--accent)', color: '#fff' }}
          >
            Revisar e executar
          </button>
        </div>

        {createRestorePoint && (
          <div className="w-full text-[11px] text-[var(--text-muted)]">
            Aviso: pontos de restauração protegem configurações e arquivos de sistema do Windows, mas <strong>não recuperam arquivos temporários excluídos</strong>.
          </div>
        )}
      </div>

      {/* Painel de revisão antes da execução */}
      {reviewOps && reviewOps.length > 0 && (
        <div className="card p-4 border-[var(--accent)] space-y-3 text-xs">
          <div className="font-semibold text-sm">
            Revisar e confirmar execução ({reviewOps.length} operação(ões))
          </div>
          <ul className="space-y-1 text-[11px] text-[var(--text-secondary)]">
            {OPERATION_CARDS.filter((c) => reviewOps.includes(c.id)).map((c) => (
              <li key={c.id} className="flex items-center justify-between gap-2">
                <span>
                  <strong className="text-[var(--text-primary)]">{c.title}</strong> —{' '}
                  <span className="mono-num">{c.command.replace('<unidade>', env?.systemDrive ?? 'C:')}</span>
                </span>
                {c.requiresAdmin && (
                  <span className="px-2 py-0.5 rounded bg-[var(--bg-elevated)] text-[var(--warn)] text-[10px]">
                    Requer Admin
                  </span>
                )}
              </li>
            ))}
          </ul>

          {reviewNeedsChkdskConfirm && (
            <label className="flex items-start gap-2 p-2.5 rounded-lg bg-[var(--bg-elevated)] border border-[var(--warn)] cursor-pointer">
              <input
                type="checkbox"
                checked={confirmChkdskFix}
                onChange={(e) => setConfirmChkdskFix(e.target.checked)}
                className="mt-0.5 accent-[var(--accent)]"
              />
              <span>
                <strong>Confirmação específica (chkdsk {env?.systemDrive ?? 'C:'} /f):</strong> entendo que a reparação do volume do Windows pode ser agendada para o próximo boot e que qualquer reinicialização será feita manualmente por mim.
              </span>
            </label>
          )}

          {reviewNeedsTempConfirm && (
            <label className="flex items-start gap-2 p-2.5 rounded-lg bg-[var(--bg-elevated)] border border-[var(--warn)] cursor-pointer">
              <input
                type="checkbox"
                checked={confirmTempCleanup}
                disabled={preparingTempPlan || !tempPlan}
                onChange={(e) => setConfirmTempCleanup(e.target.checked)}
                className="mt-0.5 accent-[var(--accent)]"
              />
              <span>
                <strong>Confirmação específica (limpeza de temporários):</strong>{' '}
                {preparingTempPlan
                  ? 'Preparando plano imutável de prévia…'
                  : tempPlan
                    ? `confirmo a remoção exclusiva dos ${tempPlan.fileCount} arquivo(s) (${formatBytes(tempPlan.totalBytes)}) congelados na prévia dos escopos selecionados (${Array.from(tempScopes).join(', ')}). Arquivos fora da prévia, novos, alterados ou atrás de junções permanecem intactos; pontos de restauração não recuperam arquivos temporários excluídos.`
                    : 'selecione ao menos um escopo para gerar a prévia imutável.'}
              </span>
            </label>
          )}

          <div className="flex items-center gap-2">
            <button
              type="button"
              disabled={!canConfirmReview || starting || isRunning}
              onClick={() => void handleStart(reviewOps, false)}
              className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg font-medium cursor-pointer disabled:opacity-50"
              style={{ backgroundColor: 'var(--accent)', color: '#fff' }}
            >
              {starting ? 'Iniciando...' : 'Confirmar e executar'}
            </button>
            <button
              type="button"
              onClick={() => setReviewOps(null)}
              className="px-3 py-1.5 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-elevated)] cursor-pointer"
            >
              Cancelar
            </button>
          </div>
        </div>
      )}

      {/* Aviso quando criação de ponto de restauração falhou/está indisponível */}
      {restorePointPaused && queue && (
        <div className="card p-4 border-[var(--warn)] space-y-2.5 text-xs">
          <div className="flex items-center gap-2 font-semibold text-[var(--warn)]">
            <AlertTriangle className="w-4 h-4" />
            <span>Ponto de restauração não pôde ser criado — decisão necessária</span>
          </div>
          <p className="text-[var(--text-secondary)]">{queue.restorePoint.message}</p>
          <div className="flex items-center gap-2">
            <button
              type="button"
              disabled={starting}
              onClick={() =>
                void handleStart(
                  queue.items.map((i) => i.id),
                  true
                )
              }
              className="px-3.5 py-1.5 rounded-lg font-medium cursor-pointer"
              style={{ backgroundColor: 'var(--accent)', color: '#fff' }}
            >
              Continuar mesmo sem ponto de restauração
            </button>
          </div>
        </div>
      )}

      {/* Cartões das 6 operações */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-3">
        {OPERATION_CARDS.map((card) => {
          const checked = selectedOps.has(card.id);
          const displayCommand = card.command.replace('<unidade>', env?.systemDrive ?? 'C:');
          return (
            <div
              key={card.id}
              className="card p-4 space-y-2.5 text-xs flex flex-col justify-between"
              style={{
                borderColor: checked ? 'var(--accent)' : undefined
              }}
            >
              <div className="space-y-2">
                <div className="flex items-start justify-between gap-2">
                  <button
                    type="button"
                    disabled={isRunning}
                    onClick={() => toggleOp(card.id)}
                    className="flex items-start gap-2 text-left cursor-pointer disabled:opacity-50"
                  >
                    {checked ? (
                      <CheckSquare className="w-4 h-4 text-[var(--accent)] shrink-0 mt-0.5" />
                    ) : (
                      <Square className="w-4 h-4 text-[var(--text-muted)] shrink-0 mt-0.5" />
                    )}
                    <div>
                      <div className="font-semibold text-sm">{card.title}</div>
                      <div className="text-[11px] mono-num text-[var(--text-muted)]">{displayCommand}</div>
                    </div>
                  </button>

                  <span
                    className="px-2 py-0.5 rounded text-[10px] shrink-0"
                    style={{
                      backgroundColor: 'var(--bg-elevated)',
                      color: card.requiresAdmin ? 'var(--warn)' : 'var(--ok)'
                    }}
                  >
                    {card.requiresAdmin ? 'Administrador' : 'Usuário padrão'}
                  </span>
                </div>

                <p className="text-[var(--text-secondary)]">{card.description}</p>
                <p className="text-[11px] text-[var(--text-muted)]">{card.effects}</p>

                {/* Prévia separada dos escopos de temporários */}
                {card.id === 'clean-temp' && env && (
                  <div className="space-y-1.5 pt-1">
                    {env.tempScopes.map((tp) => {
                      const scopeSelected = tempScopes.has(tp.scope);
                      return (
                        <div
                          key={tp.scope}
                          className="p-2 rounded-lg bg-[var(--bg-elevated)] border border-[var(--border-subtle)] flex items-center justify-between gap-2 text-[11px]"
                        >
                          <label className="flex items-start gap-2 cursor-pointer min-w-0">
                            <input
                              type="checkbox"
                              checked={scopeSelected}
                              disabled={isRunning}
                              onChange={() => toggleTempScope(tp.scope)}
                              className="mt-0.5 accent-[var(--accent)]"
                            />
                            <div className="min-w-0">
                              <div className="font-medium flex items-center gap-1.5 flex-wrap">
                                <span>{tp.label}</span>
                                {tp.requiresAdmin && (
                                  <span className="px-1.5 py-0.2 rounded bg-[var(--bg-surface)] text-[var(--warn)] text-[10px]">
                                    Admin
                                  </span>
                                )}
                              </div>
                              <div className="text-[10px] mono-num text-[var(--text-muted)] truncate">
                                {tp.path}
                              </div>
                            </div>
                          </label>
                          <div className="text-right shrink-0 mono-num">
                            <div className="font-semibold">{formatBytes(tp.estimatedBytes)}</div>
                            <div className="text-[10px] text-[var(--text-muted)]">{tp.fileCount} itens</div>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>

              <div className="flex items-center justify-end pt-2 border-t border-[var(--border-subtle)]">
                <button
                  type="button"
                  disabled={isRunning}
                  onClick={() => openReviewFor([card.id])}
                  className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-elevated)] hover:border-[var(--accent)] cursor-pointer disabled:opacity-50"
                >
                  <Play className="w-3 h-3" />
                  Executar individualmente
                </button>
              </div>
            </div>
          );
        })}
      </div>

      {/* Progresso e resultados da fila */}
      {queue && queue.items.length > 0 && (
        <div className="card p-4 space-y-3 text-xs">
          <div className="flex items-center justify-between flex-wrap gap-2">
            <div className="flex items-center gap-2 font-semibold">
              {isRunning ? (
                <Loader2 className="w-4 h-4 animate-spin text-[var(--accent)]" />
              ) : (
                <CheckCircle2 className="w-4 h-4 text-[var(--ok)]" />
              )}
              <span>{isRunning ? 'Manutenção em andamento' : 'Resultados da última execução'}</span>
            </div>

            <div className="flex items-center gap-2">
              {isRunning && !queue.stopAfterCurrent && (
                <button
                  type="button"
                  onClick={() => void handleStopAfterCurrent()}
                  className="px-3 py-1.5 rounded-lg border border-[var(--warn)] text-[var(--warn)] bg-[var(--bg-elevated)] cursor-pointer"
                >
                  Parar após a operação atual
                </button>
              )}
              {!isRunning && (
                <button
                  type="button"
                  onClick={() => void handleExportLog()}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-elevated)] hover:border-[var(--accent)] cursor-pointer"
                >
                  <Download className="w-3.5 h-3.5" />
                  Exportar log
                </button>
              )}
            </div>
          </div>

          {queue.restorePoint.status !== 'not-requested' && (
            <div className="p-2.5 rounded-lg bg-[var(--bg-elevated)] border border-[var(--border-subtle)] text-[11px]">
              <strong>Ponto de restauração:</strong> {queue.restorePoint.message}
            </div>
          )}

          <div className="space-y-2">
            {queue.items.map((item) => {
              const meta = STATUS_META[item.status];
              return (
                <div
                  key={item.id}
                  className="p-3 rounded-lg bg-[var(--bg-elevated)] border border-[var(--border-subtle)] space-y-1.5"
                >
                  <div className="flex items-center justify-between gap-2 flex-wrap">
                    <div className="flex items-center gap-2">
                      {item.status === 'running' && <Loader2 className="w-3.5 h-3.5 animate-spin text-[var(--accent)]" />}
                      {item.status === 'success' && <CheckCircle2 className="w-3.5 h-3.5 text-[var(--ok)]" />}
                      {item.status === 'failed' && <XCircle className="w-3.5 h-3.5 text-[var(--danger)]" />}
                      {(item.status === 'inconclusive' ||
                        item.status === 'scheduled-reboot' ||
                        item.status === 'reboot-required' ||
                        item.status === 'awaiting-decision') && (
                        <HelpCircle className="w-3.5 h-3.5 text-[var(--warn)]" />
                      )}
                      {item.id === 'flush-dns' && item.status === 'queued' && <Wifi className="w-3.5 h-3.5 text-[var(--text-muted)]" />}
                      {item.id === 'clean-temp' && item.status === 'queued' && <Trash2 className="w-3.5 h-3.5 text-[var(--text-muted)]" />}
                      <span className="font-semibold">{item.title}</span>
                      {item.durationMs !== null && (
                        <span className="text-[11px] text-[var(--text-muted)] mono-num">
                          {(item.durationMs / 1000).toFixed(1)}s
                        </span>
                      )}
                    </div>
                    <span className="font-medium" style={{ color: meta.color }}>
                      {meta.label}
                    </span>
                  </div>

                  {item.status === 'running' && (
                    <div className="w-full h-1.5 rounded-full bg-[var(--bg-surface)] overflow-hidden">
                      <div className="h-full w-1/3 bg-[var(--accent)] animate-pulse rounded-full" />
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
                      <button
                        type="button"
                        onClick={() => openReviewFor(['sfc-scan'])}
                        className="inline-flex items-center gap-1.5 px-3 py-1 rounded-lg border border-[var(--warn)] text-[var(--warn)] bg-[var(--bg-surface)] cursor-pointer"
                      >
                        <Play className="w-3 h-3" />
                        Executar SFC individualmente
                      </button>
                    </div>
                  )}

                  {item.error && (
                    <div className="text-[11px] text-[var(--danger)]">{item.error}</div>
                  )}

                  {item.outputExcerpt && (
                    <pre className="p-2 rounded bg-[var(--bg-surface)] border border-[var(--border-subtle)] text-[10px] text-[var(--text-muted)] mono-num whitespace-pre-wrap max-h-36 overflow-y-auto">
                      {item.outputExcerpt}
                    </pre>
                  )}
                </div>
              );
            })}
          </div>
        </div>
      )}
    </div>
  );
}
