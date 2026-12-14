import { useEffect, useRef, useState } from 'react';
import {
  AlertTriangle,
  ArrowUpCircle,
  CheckCircle2,
  CheckSquare,
  ExternalLink,
  HelpCircle,
  Loader2,
  Lock,
  RefreshCw,
  RotateCcw,
  SquareSlash,
  XCircle
} from 'lucide-react';
import type {
  AppUpgradeCandidate,
  AppUpgradeQueueItemStatus,
  AppUpgradeQueueState,
  AppUpgradesScanReport
} from '@shared/types/app-updates';
import {
  Button,
  Checkbox,
  EmptyState,
  List,
  ListRow,
  Panel,
  Toast
} from '@renderer/components/ui';
import { AppListItemCard } from './AppListItemCard';

interface AppsUpdaterTabProps {
  onQueueFinished?: () => void;
}

const QUEUE_STATUS_META: Record<AppUpgradeQueueItemStatus, { label: string; textClass: string }> = {
  queued: { label: 'Na fila', textClass: 'text-[var(--text-secondary)]' },
  updating: { label: 'Atualizando', textClass: 'text-[var(--accent)]' },
  updated: { label: 'Atualizado', textClass: 'text-[var(--ok)]' },
  'already-up-to-date': { label: 'Já atualizado', textClass: 'text-[var(--ok)]' },
  failed: { label: 'Falhou', textClass: 'text-[var(--danger)]' },
  inconclusive: { label: 'Resultado inconclusivo', textClass: 'text-[var(--warn)]' },
  'reboot-required': { label: 'Reinicialização necessária', textClass: 'text-[var(--warn)]' },
  'not-started': { label: 'Não iniciado', textClass: 'text-[var(--text-muted)]' },
  'needs-review': { label: 'Nova revisão necessária', textClass: 'text-[var(--warn)]' }
};

export function AppsUpdaterTab({ onQueueFinished }: AppsUpdaterTabProps) {
  const [report, setReport] = useState<AppUpgradesScanReport | null>(null);
  const [scanning, setScanning] = useState(false);
  const [selectedTokens, setSelectedTokens] = useState<Set<string>>(new Set());
  const [reviewing, setReviewing] = useState(false);
  const [starting, setStarting] = useState(false);
  const [queue, setQueue] = useState<AppUpgradeQueueState | null>(null);
  const [error, setError] = useState<string | null>(null);

  const wasRunningRef = useRef(false);

  const scan = async () => {
    setScanning(true);
    setError(null);
    setReviewing(false);
    try {
      const rep = await window.coreshift.appUpdates.scan();
      setReport(rep);
      setSelectedTokens(new Set());
    } catch {
      setError('Não foi possível consultar atualizações via WinGet. Tente buscar novamente.');
    } finally {
      setScanning(false);
    }
  };

  useEffect(() => {
    void window.coreshift.appUpdates
      .queueState()
      .then((state) => {
        setQueue(state);
        wasRunningRef.current = state.running;
      })
      .catch(() => {});

    const unsub = window.coreshift.appUpdates.onQueueChanged((nextState) => {
      setQueue(nextState);
      if (wasRunningRef.current && !nextState.running) {
        onQueueFinished?.();
        void scan();
      }
      wasRunningRef.current = nextState.running;
    });

    return () => unsub();
  }, []);

  const isRunning = Boolean(queue?.running);
  const eligibleItems = (report?.items ?? []).filter((i) => i.eligible);

  const toggleItem = (item: AppUpgradeCandidate) => {
    if (!item.eligible || isRunning) return;
    setReviewing(false);
    setSelectedTokens((prev) => {
      const next = new Set(prev);
      if (next.has(item.offerToken)) next.delete(item.offerToken);
      else next.add(item.offerToken);
      return next;
    });
  };

  const selectAllEligible = () => {
    if (isRunning) return;
    setReviewing(false);
    setSelectedTokens(new Set(eligibleItems.map((i) => i.offerToken)));
  };

  const clearSelection = () => {
    if (isRunning) return;
    setReviewing(false);
    setSelectedTokens(new Set());
  };

  const selectedCandidates = (report?.items ?? []).filter((i) => selectedTokens.has(i.offerToken));

  const handleConfirmStart = async () => {
    if (selectedCandidates.length === 0 || isRunning) return;
    setStarting(true);
    setError(null);
    try {
      const state = await window.coreshift.appUpdates.start(selectedCandidates.map((c) => c.offerToken));
      setQueue(state);
      wasRunningRef.current = state.running;
      setReviewing(false);
      setSelectedTokens(new Set());
    } catch {
      setError('Não foi possível iniciar a fila de atualização. Verifique se há outra fila WinGet ativa.');
    } finally {
      setStarting(false);
    }
  };

  const handleStopAfterCurrent = async () => {
    setError(null);
    try {
      const state = await window.coreshift.appUpdates.stopAfterCurrent();
      setQueue(state);
    } catch {
      setError('Não foi possível solicitar a parada da fila.');
    }
  };

  const failedQueueIds = new Set(
    (queue?.items ?? [])
      .filter((i) => i.status === 'failed' || i.status === 'inconclusive' || i.status === 'needs-review')
      .map((i) => i.wingetId.toLowerCase())
  );

  const retryableCandidates = eligibleItems.filter((c) => failedQueueIds.has(c.wingetId.toLowerCase()));

  const handleSelectFailedForRetry = () => {
    if (isRunning || retryableCandidates.length === 0) return;
    setSelectedTokens(new Set(retryableCandidates.map((c) => c.offerToken)));
    setReviewing(true);
  };

  return (
    <div className="space-y-4">
      <Panel
        title="Atualizar aplicativos (WinGet)"
        description="Consulte atualizações disponíveis e escolha exatamente quais aplicativos deseja atualizar, um por vez, com validação de ID e fonte."
        actions={
          <div className="flex items-center gap-2 flex-wrap">
            <Button
              size="sm"
              variant="primary"
              loading={scanning}
              disabled={isRunning}
              icon={<RefreshCw className={`w-3.5 h-3.5 ${scanning ? 'animate-spin' : ''}`} />}
              onClick={() => void scan()}
            >
              {scanning ? 'Buscando atualizações…' : 'Buscar atualizações'}
            </Button>

            {eligibleItems.length > 0 && !isRunning && (
              <>
                <Button
                  size="sm"
                  variant="secondary"
                  icon={<CheckSquare className="w-3.5 h-3.5" />}
                  onClick={selectAllEligible}
                >
                  Selecionar todas as elegíveis ({eligibleItems.length})
                </Button>
                {selectedTokens.size > 0 && (
                  <Button
                    size="sm"
                    variant="secondary"
                    icon={<SquareSlash className="w-3.5 h-3.5" />}
                    onClick={clearSelection}
                  >
                    Limpar seleção
                  </Button>
                )}
              </>
            )}
          </div>
        }
      />

      {error && <Toast tone="danger" message={error} onDismiss={() => setError(null)} />}

      {queue && queue.items.length > 0 && (
        <Panel
          title={isRunning ? 'Fila de atualização em andamento' : 'Última fila de atualização concluída'}
          description={queue.stopAfterCurrent && isRunning ? 'Parada solicitada após o aplicativo atual.' : undefined}
          actions={
            <div className="flex items-center gap-2">
              {isRunning && !queue.stopAfterCurrent && (
                <Button size="sm" variant="secondary" onClick={() => void handleStopAfterCurrent()}>
                  Parar após o aplicativo atual
                </Button>
              )}
              {!isRunning && retryableCandidates.length > 0 && (
                <Button
                  size="sm"
                  variant="secondary"
                  icon={<RotateCcw className="w-3.5 h-3.5" />}
                  onClick={handleSelectFailedForRetry}
                >
                  Revisar falhas para tentar novamente ({retryableCandidates.length})
                </Button>
              )}
            </div>
          }
          padded={false}
        >
          <List ariaLabel="Fila de atualização de aplicativos" className="border-0">
            {queue.items.map((item) => {
              const meta = QUEUE_STATUS_META[item.status];
              return (
                <ListRow
                  key={`${item.wingetId}-${item.source ?? 'default'}`}
                  className="items-start flex-wrap gap-3 py-2.5 px-4"
                >
                  <div className="min-w-0 flex-1 space-y-0.5">
                    <div className="flex items-center gap-2 flex-wrap">
                      {item.status === 'updating' && (
                        <Loader2 className="w-3.5 h-3.5 animate-spin text-[var(--accent)]" aria-hidden="true" />
                      )}
                      {(item.status === 'updated' || item.status === 'already-up-to-date') && (
                        <CheckCircle2 className="w-3.5 h-3.5 text-[var(--ok)]" aria-hidden="true" />
                      )}
                      {item.status === 'failed' && (
                        <XCircle className="w-3.5 h-3.5 text-[var(--danger)]" aria-hidden="true" />
                      )}
                      {(item.status === 'inconclusive' ||
                        item.status === 'reboot-required' ||
                        item.status === 'needs-review') && (
                        <HelpCircle className="w-3.5 h-3.5 text-[var(--warn)]" aria-hidden="true" />
                      )}
                      <span className="font-semibold text-[12.5px]">{item.name}</span>
                      <span className="text-[11px] text-[var(--text-muted)] mono-num">
                        {item.wingetId} ({item.source ?? 'sem fonte'})
                      </span>
                      <span className="text-[11px] mono-num text-[var(--text-secondary)]">
                        {item.previousVersion} → {item.actualVersionAfter ?? item.targetVersion}
                      </span>
                    </div>
                    {item.message && <div className="text-[11px] text-[var(--text-secondary)]">{item.message}</div>}
                  </div>
                  <span className={`font-medium text-[12.5px] shrink-0 ${meta.textClass}`}>{meta.label}</span>
                </ListRow>
              );
            })}
          </List>
        </Panel>
      )}

      {!report && !scanning && (
        <Panel>
          <EmptyState
            icon={<ArrowUpCircle className="w-5 h-5" />}
            title="Nenhuma consulta executada ainda"
            description="Busque atualizações para listar pacotes com atualização disponível via WinGet. Nenhum aplicativo é atualizado sem sua confirmação."
            actionLabel="Buscar atualizações"
            onAction={() => void scan()}
          />
        </Panel>
      )}

      {report?.status === 'winget-unavailable' && (
        <Panel className="border-[var(--warn)] space-y-2 text-[12.5px]">
          <div className="flex items-center gap-2 font-semibold text-[var(--warn)]">
            <AlertTriangle className="w-4 h-4 shrink-0" aria-hidden="true" />
            <span>WinGet indisponível</span>
          </div>
          <p className="text-[var(--text-secondary)]">{report.message}</p>
          <Button
            size="sm"
            variant="secondary"
            icon={<ExternalLink className="w-3.5 h-3.5" />}
            onClick={() => void window.coreshift.app.openExternal(report.wingetInstallUrl)}
          >
            Abrir página oficial do Instalador de Aplicativo (Microsoft)
          </Button>
        </Panel>
      )}

      {report?.status === 'inconclusive' && (
        <Panel className="border-[var(--warn)] space-y-1 text-[12.5px]">
          <div className="flex items-center gap-2 font-semibold text-[var(--warn)]">
            <HelpCircle className="w-4 h-4 shrink-0" aria-hidden="true" />
            <span>Consulta inconclusiva</span>
          </div>
          <p className="text-[var(--text-secondary)]">{report.message}</p>
        </Panel>
      )}

      {report?.status === 'none' && (
        <Panel className="border-[var(--ok)]">
          <div className="flex items-center gap-2 text-[12.5px]">
            <CheckCircle2 className="w-4 h-4 text-[var(--ok)] shrink-0" aria-hidden="true" />
            <div>
              <div className="font-semibold text-[var(--text-primary)]">Nenhuma atualização encontrada</div>
              <div className="text-[var(--text-secondary)]">{report.message}</div>
            </div>
          </div>
        </Panel>
      )}

      {report?.status === 'ok' && report.items.length > 0 && (
        <Panel
          title={`${report.items.length} pacote(s) listado(s) • ${eligibleItems.length} elegível(is) • ${selectedTokens.size} selecionado(s)`}
          description={report.wingetVersion ? `WinGet ${report.wingetVersion}` : undefined}
          actions={
            selectedTokens.size > 0 && !isRunning && !reviewing ? (
              <Button size="sm" variant="primary" onClick={() => setReviewing(true)}>
                Revisar e atualizar ({selectedTokens.size})
              </Button>
            ) : undefined
          }
          className="space-y-3"
        >
          {reviewing && selectedCandidates.length > 0 && (
            <Panel
              title={`Revisão antes de iniciar (${selectedCandidates.length} aplicativo(s))`}
              description="Cada pacote será revalidado por ID exato e fonte antes da execução. Se a versão ou identidade mudar, o item será pausado para nova revisão. Termos de licença e prompts do instalador podem exigir sua interação."
              className="border-[var(--accent-border)] bg-[var(--bg-elevated)] space-y-2.5"
            >
              <List ariaLabel="Aplicativos selecionados para atualização">
                {selectedCandidates.map((c) => (
                  <ListRow key={c.offerToken} className="text-[11px] mono-num py-2">
                    <span className="truncate">
                      <strong>{c.name}</strong> — {c.wingetId} ({c.source ?? 'sem fonte'})
                    </span>
                    <span className="shrink-0 text-[var(--accent)]">
                      {c.installedVersion} → {c.availableVersion}
                    </span>
                  </ListRow>
                ))}
              </List>
              <div className="flex items-center gap-2 pt-1">
                <Button
                  size="sm"
                  variant="primary"
                  loading={starting}
                  disabled={isRunning}
                  onClick={() => void handleConfirmStart()}
                >
                  {starting ? 'Iniciando…' : 'Confirmar e iniciar atualizações'}
                </Button>
                <Button size="sm" variant="secondary" onClick={() => setReviewing(false)}>
                  Voltar
                </Button>
              </div>
            </Panel>
          )}

          <List ariaLabel="Atualizações disponíveis">
            {report.items.map((item) => {
              const checked = selectedTokens.has(item.offerToken);
              const badges = item.eligible
                ? [{ label: 'Atualização disponível', tone: 'safe' as const }]
                : [
                    {
                      label: item.pinned ? 'Fixado (pin)' : item.idTruncated ? 'ID truncado' : 'Inelegível',
                      tone: 'moderate' as const
                    }
                  ];

              return (
                <AppListItemCard
                  key={item.offerToken}
                  displayName={item.name}
                  packageName={item.wingetId}
                  packageType="Pacote WinGet"
                  originLabel={`Oferta: ${item.source ?? 'Não identificada'}`}
                  codeId={item.wingetId}
                  versionLabel={`${item.installedVersion} → ${item.availableVersion}`}
                  badges={badges}
                  highlighted={checked}
                  muted={!item.eligible}
                  onRowClick={item.eligible && !isRunning ? () => toggleItem(item) : undefined}
                  leading={
                    item.eligible ? (
                      <Checkbox
                        label=""
                        aria-label={`Selecionar ${item.name}`}
                        disabled={isRunning}
                        checked={checked}
                        onChange={() => toggleItem(item)}
                      />
                    ) : (
                      <Lock className="w-3.5 h-3.5 text-[var(--text-muted)]" aria-hidden="true" />
                    )
                  }
                  details={[
                    { label: 'ID WinGet', value: item.wingetId, mono: true, copyable: true },
                    { label: 'Fonte da oferta', value: item.source ?? 'Não identificada' },
                    {
                      label: 'Origem da instalação',
                      value: 'Não comprovada apenas pela listagem WinGet (verifique no inventário instalado)'
                    },
                    { label: 'Versão instalada', value: item.installedVersion, mono: true },
                    { label: 'Versão disponível', value: item.availableVersion, mono: true },
                    { label: 'Motivo de inelegibilidade', value: item.ineligibleReason }
                  ]}
                />
              );
            })}
          </List>
        </Panel>
      )}
    </div>
  );
}
