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
  Square,
  SquareSlash,
  XCircle
} from 'lucide-react';
import type {
  AppUpgradeCandidate,
  AppUpgradeQueueItemStatus,
  AppUpgradeQueueState,
  AppUpgradesScanReport
} from '@shared/types/app-updates';

interface AppsUpdaterTabProps {
  onQueueFinished?: () => void;
}

const QUEUE_STATUS_META: Record<
  AppUpgradeQueueItemStatus,
  { label: string; color: string }
> = {
  queued: { label: 'Na fila', color: 'var(--text-secondary)' },
  updating: { label: 'Atualizando', color: 'var(--accent)' },
  updated: { label: 'Atualizado', color: 'var(--ok)' },
  'already-up-to-date': { label: 'Já atualizado', color: 'var(--ok)' },
  failed: { label: 'Falhou', color: 'var(--danger)' },
  inconclusive: { label: 'Resultado inconclusivo', color: 'var(--warn)' },
  'reboot-required': { label: 'Reinicialização necessária', color: 'var(--warn)' },
  'not-started': { label: 'Não iniciado', color: 'var(--text-muted)' },
  'needs-review': { label: 'Nova revisão necessária', color: 'var(--warn)' }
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
      // Todos os itens começam desmarcados por padrão após nova busca
      setSelectedTokens(new Set());
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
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
      const state = await window.coreshift.appUpdates.start(
        selectedCandidates.map((c) => c.offerToken)
      );
      setQueue(state);
      wasRunningRef.current = state.running;
      setReviewing(false);
      setSelectedTokens(new Set());
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setStarting(false);
    }
  };

  const handleStopAfterCurrent = async () => {
    setError(null);
    try {
      const state = await window.coreshift.appUpdates.stopAfterCurrent();
      setQueue(state);
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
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
      {/* Cabeçalho e ações principais */}
      <div className="card p-4 flex items-center justify-between flex-wrap gap-3 text-xs">
        <div className="space-y-0.5">
          <div className="flex items-center gap-2 font-semibold text-sm">
            <ArrowUpCircle className="w-4 h-4 text-[var(--accent)]" />
            <span>Atualizar aplicativos (WinGet)</span>
          </div>
          <p className="text-[var(--text-secondary)]">
            Consulte atualizações disponíveis e escolha exatamente quais aplicativos deseja atualizar, um por vez, com validação de ID e fonte.
          </p>
        </div>

        <div className="flex items-center gap-2 flex-wrap">
          <button
            type="button"
            disabled={scanning || isRunning}
            onClick={() => void scan()}
            className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg font-medium cursor-pointer disabled:opacity-50"
            style={{ backgroundColor: 'var(--accent)', color: '#fff' }}
          >
            <RefreshCw className={`w-3.5 h-3.5 ${scanning ? 'animate-spin' : ''}`} />
            {scanning ? 'Buscando atualizações...' : 'Buscar atualizações'}
          </button>

          {eligibleItems.length > 0 && !isRunning && (
            <>
              <button
                type="button"
                onClick={selectAllEligible}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-elevated)] hover:border-[var(--accent)] cursor-pointer"
              >
                <CheckSquare className="w-3.5 h-3.5" />
                Selecionar todas as elegíveis ({eligibleItems.length})
              </button>
              {selectedTokens.size > 0 && (
                <button
                  type="button"
                  onClick={clearSelection}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-elevated)] cursor-pointer"
                >
                  <SquareSlash className="w-3.5 h-3.5" />
                  Limpar seleção
                </button>
              )}
            </>
          )}
        </div>
      </div>

      {error && (
        <div className="card p-3 text-xs text-[var(--danger)] border-[var(--danger)] flex items-start gap-2">
          <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
          <span>{error}</span>
        </div>
      )}

      {/* Estado da fila ativa / recente */}
      {queue && queue.items.length > 0 && (
        <div className="card p-4 space-y-3 text-xs">
          <div className="flex items-center justify-between flex-wrap gap-2">
            <div className="flex items-center gap-2 font-semibold">
              {isRunning ? (
                <Loader2 className="w-4 h-4 animate-spin text-[var(--accent)]" />
              ) : (
                <CheckCircle2 className="w-4 h-4 text-[var(--ok)]" />
              )}
              <span>
                {isRunning
                  ? 'Fila de atualização em andamento'
                  : 'Última fila de atualização concluída'}
              </span>
              {queue.stopAfterCurrent && isRunning && (
                <span className="px-2 py-0.5 rounded bg-[var(--bg-elevated)] text-[var(--warn)] text-[10px]">
                  Parada solicitada após o aplicativo atual
                </span>
              )}
            </div>

            <div className="flex items-center gap-2">
              {isRunning && !queue.stopAfterCurrent && (
                <button
                  type="button"
                  onClick={() => void handleStopAfterCurrent()}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-[var(--warn)] text-[var(--warn)] bg-[var(--bg-elevated)] cursor-pointer"
                >
                  Parar após o aplicativo atual
                </button>
              )}
              {!isRunning && retryableCandidates.length > 0 && (
                <button
                  type="button"
                  onClick={handleSelectFailedForRetry}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-elevated)] hover:border-[var(--accent)] cursor-pointer"
                >
                  <RotateCcw className="w-3.5 h-3.5" />
                  Revisar falhas para tentar novamente ({retryableCandidates.length})
                </button>
              )}
            </div>
          </div>

          <div className="space-y-1.5">
            {queue.items.map((item) => {
              const meta = QUEUE_STATUS_META[item.status];
              return (
                <div
                  key={`${item.wingetId}-${item.source ?? 'default'}`}
                  className="p-2.5 rounded-lg bg-[var(--bg-elevated)] border border-[var(--border-subtle)] flex items-start justify-between gap-3 flex-wrap"
                >
                  <div className="min-w-0 flex-1 space-y-0.5">
                    <div className="flex items-center gap-2 flex-wrap">
                      {item.status === 'updating' && <Loader2 className="w-3.5 h-3.5 animate-spin text-[var(--accent)]" />}
                      {(item.status === 'updated' || item.status === 'already-up-to-date') && (
                        <CheckCircle2 className="w-3.5 h-3.5 text-[var(--ok)]" />
                      )}
                      {item.status === 'failed' && <XCircle className="w-3.5 h-3.5 text-[var(--danger)]" />}
                      {(item.status === 'inconclusive' || item.status === 'reboot-required' || item.status === 'needs-review') && (
                        <HelpCircle className="w-3.5 h-3.5 text-[var(--warn)]" />
                      )}
                      <span className="font-semibold">{item.name}</span>
                      <span className="text-[11px] text-[var(--text-muted)] mono-num">
                        {item.wingetId} ({item.source ?? 'sem fonte'})
                      </span>
                      <span className="text-[11px] mono-num text-[var(--text-secondary)]">
                        {item.previousVersion} → {item.actualVersionAfter ?? item.targetVersion}
                      </span>
                    </div>
                    {item.message && (
                      <div className="text-[11px] text-[var(--text-secondary)]">{item.message}</div>
                    )}
                  </div>
                  <span className="font-medium shrink-0" style={{ color: meta.color }}>
                    {meta.label}
                  </span>
                </div>
              );
            })}
          </div>
        </div>
      )}

      {/* Estado da busca */}
      {!report && !scanning && (
        <div className="card p-6 text-center space-y-2 text-xs text-[var(--text-secondary)]">
          <p className="font-medium text-[var(--text-primary)]">Nenhuma consulta executada ainda.</p>
          <p>
            Clique em <strong>Buscar atualizações</strong> para listar pacotes com atualização disponível via WinGet. Nenhum aplicativo é atualizado automaticamente sem sua confirmação.
          </p>
        </div>
      )}

      {report?.status === 'winget-unavailable' && (
        <div className="card p-4 border-[var(--warn)] space-y-2 text-xs">
          <div className="flex items-center gap-2 font-semibold text-[var(--warn)]">
            <AlertTriangle className="w-4 h-4" />
            <span>WinGet indisponível</span>
          </div>
          <p className="text-[var(--text-secondary)]">{report.message}</p>
          <button
            type="button"
            onClick={() => void window.coreshift.app.openExternal(report.wingetInstallUrl)}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-elevated)] hover:border-[var(--accent)] cursor-pointer"
          >
            <ExternalLink className="w-3.5 h-3.5" />
            Abrir página oficial do Instalador de Aplicativo (Microsoft)
          </button>
        </div>
      )}

      {report?.status === 'inconclusive' && (
        <div className="card p-4 border-[var(--warn)] space-y-1 text-xs">
          <div className="flex items-center gap-2 font-semibold text-[var(--warn)]">
            <HelpCircle className="w-4 h-4" />
            <span>Consulta inconclusiva</span>
          </div>
          <p className="text-[var(--text-secondary)]">{report.message}</p>
        </div>
      )}

      {report?.status === 'none' && (
        <div className="card p-4 border-[var(--ok)] flex items-center gap-2 text-xs">
          <CheckCircle2 className="w-4 h-4 text-[var(--ok)] shrink-0" />
          <div>
            <div className="font-semibold">Nenhuma atualização encontrada</div>
            <div className="text-[var(--text-secondary)]">{report.message}</div>
          </div>
        </div>
      )}

      {/* Lista de pacotes com atualização disponível */}
      {report?.status === 'ok' && report.items.length > 0 && (
        <div className="card p-4 space-y-3 text-xs">
          <div className="flex items-center justify-between flex-wrap gap-2">
            <div>
              <span className="font-semibold">
                {report.items.length} pacote(s) listado(s) • {eligibleItems.length} elegível(is) • {selectedTokens.size} selecionado(s)
              </span>
              {report.wingetVersion && (
                <span className="ml-2 text-[11px] text-[var(--text-muted)] mono-num">
                  WinGet {report.wingetVersion}
                </span>
              )}
            </div>

            {selectedTokens.size > 0 && !isRunning && !reviewing && (
              <button
                type="button"
                onClick={() => setReviewing(true)}
                className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg font-medium cursor-pointer"
                style={{ backgroundColor: 'var(--accent)', color: '#fff' }}
              >
                Revisar e atualizar ({selectedTokens.size})
              </button>
            )}
          </div>

          {/* Painel de revisão antes de iniciar */}
          {reviewing && selectedCandidates.length > 0 && (
            <div className="p-3.5 rounded-xl border border-[var(--accent)] bg-[var(--bg-elevated)] space-y-2.5">
              <div className="font-semibold text-[var(--text-primary)]">
                Revisão antes de iniciar ({selectedCandidates.length} aplicativo(s))
              </div>
              <p className="text-[11px] text-[var(--text-secondary)]">
                Cada pacote será revalidado por ID exato e fonte antes da execução. Se a versão ou identidade mudar, o item será pausado para nova revisão. Termos de licença e prompts do instalador podem exigir sua interação.
              </p>
              <ul className="space-y-1 text-[11px] mono-num">
                {selectedCandidates.map((c) => (
                  <li key={c.offerToken} className="flex items-center justify-between gap-2">
                    <span className="truncate">
                      <strong>{c.name}</strong> — {c.wingetId} ({c.source ?? 'sem fonte'})
                    </span>
                    <span className="shrink-0 text-[var(--accent-text)]">
                      {c.installedVersion} → {c.availableVersion}
                    </span>
                  </li>
                ))}
              </ul>
              <div className="flex items-center gap-2 pt-1">
                <button
                  type="button"
                  disabled={starting || isRunning}
                  onClick={() => void handleConfirmStart()}
                  className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg font-medium cursor-pointer disabled:opacity-50"
                  style={{ backgroundColor: 'var(--accent)', color: '#fff' }}
                >
                  {starting ? 'Iniciando...' : 'Confirmar e iniciar atualizações'}
                </button>
                <button
                  type="button"
                  onClick={() => setReviewing(false)}
                  className="px-3 py-1.5 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)] cursor-pointer"
                >
                  Voltar
                </button>
              </div>
            </div>
          )}

          {/* Tabela de candidatos */}
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-[var(--border-subtle)] text-[11px] text-[var(--text-muted)]">
                  <th className="py-2 pr-2 w-8">Sel.</th>
                  <th className="py-2 pr-3">Aplicativo</th>
                  <th className="py-2 pr-3">ID exato</th>
                  <th className="py-2 pr-3">Fonte</th>
                  <th className="py-2 pr-3">Instalada</th>
                  <th className="py-2 pr-3">Disponível</th>
                  <th className="py-2">Situação</th>
                </tr>
              </thead>
              <tbody>
                {report.items.map((item) => {
                  const checked = selectedTokens.has(item.offerToken);
                  return (
                    <tr
                      key={item.offerToken}
                      onClick={() => toggleItem(item)}
                      className={`border-b border-[var(--border-subtle)]/60 transition-colors ${
                        item.eligible && !isRunning
                          ? 'hover:bg-[var(--bg-elevated)] cursor-pointer'
                          : 'opacity-65'
                      }`}
                    >
                      <td className="py-2 pr-2">
                        {item.eligible ? (
                          checked ? (
                            <CheckSquare className="w-4 h-4 text-[var(--accent)]" />
                          ) : (
                            <Square className="w-4 h-4 text-[var(--text-muted)]" />
                          )
                        ) : (
                          <Lock className="w-3.5 h-3.5 text-[var(--text-muted)]" />
                        )}
                      </td>
                      <td className="py-2 pr-3 font-medium">{item.name}</td>
                      <td className="py-2 pr-3 mono-num text-[11px] text-[var(--text-secondary)]">
                        {item.wingetId}
                      </td>
                      <td className="py-2 pr-3 mono-num text-[11px]">{item.source ?? '—'}</td>
                      <td className="py-2 pr-3 mono-num text-[11px] text-[var(--text-secondary)]">
                        {item.installedVersion}
                      </td>
                      <td className="py-2 pr-3 mono-num text-[11px] font-semibold text-[var(--ok)]">
                        {item.availableVersion}
                      </td>
                      <td className="py-2 text-[11px]">
                        {item.eligible ? (
                          <span className="text-[var(--text-secondary)]">Elegível</span>
                        ) : (
                          <span className="text-[var(--warn)]" title={item.ineligibleReason ?? undefined}>
                            {item.pinned
                              ? 'Fixado (pin)'
                              : item.idTruncated
                                ? 'ID truncado'
                                : item.ineligibleReason ?? 'Indisponível'}
                          </span>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </div>
  );
}
