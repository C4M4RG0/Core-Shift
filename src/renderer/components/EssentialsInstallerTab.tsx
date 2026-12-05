import { useEffect, useRef, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  CheckSquare,
  Download,
  ExternalLink,
  HelpCircle,
  Loader2,
  Package,
  RefreshCw,
  RotateCcw,
  Square,
  SquareSlash,
  XCircle
} from 'lucide-react';
import type {
  EssentialAppId,
  EssentialCatalogItem,
  EssentialCatalogReport,
  EssentialCatalogStatus,
  EssentialQueueItemStatus,
  EssentialQueueState
} from '@shared/types/essentials';
import { AppListItemCard } from '@renderer/components/AppListItemCard';

interface EssentialsInstallerTabProps {
  onQueueFinished?: () => void;
}

const CATALOG_STATUS_META: Record<
  EssentialCatalogStatus,
  { label: string; color: string; bg: string }
> = {
  installed: { label: 'Instalado', color: 'var(--ok)', bg: 'rgba(52,211,153,0.14)' },
  available: { label: 'Disponível', color: 'var(--accent)', bg: 'var(--accent-soft)' },
  unavailable: { label: 'Pacote indisponível', color: 'var(--danger)', bg: 'rgba(244,63,94,0.14)' },
  inconclusive: { label: 'Verificação inconclusiva', color: 'var(--warn)', bg: 'rgba(245,165,36,0.15)' }
};

const QUEUE_STATUS_META: Record<
  EssentialQueueItemStatus,
  { label: string; color: string }
> = {
  queued: { label: 'Na fila', color: 'var(--text-secondary)' },
  installing: { label: 'Instalando', color: 'var(--accent)' },
  installed: { label: 'Instalado', color: 'var(--ok)' },
  'already-installed': { label: 'Já instalado', color: 'var(--ok)' },
  failed: { label: 'Falhou', color: 'var(--danger)' },
  inconclusive: { label: 'Resultado inconclusivo', color: 'var(--warn)' },
  'not-started': { label: 'Não iniciado', color: 'var(--text-muted)' }
};

export function EssentialsInstallerTab({ onQueueFinished }: EssentialsInstallerTabProps) {
  const [catalog, setCatalog] = useState<EssentialCatalogReport | null>(null);
  const [loadingCatalog, setLoadingCatalog] = useState(false);
  const [selected, setSelected] = useState<Set<EssentialAppId>>(new Set());
  const [reviewing, setReviewing] = useState(false);
  const [starting, setStarting] = useState(false);
  const [queue, setQueue] = useState<EssentialQueueState | null>(null);
  const [error, setError] = useState<string | null>(null);

  const wasRunningRef = useRef(false);

  const loadCatalog = async () => {
    setLoadingCatalog(true);
    setError(null);
    try {
      const rep = await window.coreshift.essentials.catalog();
      setCatalog(rep);
      // Remove da seleção itens que passaram a estar instalados ou indisponíveis
      setSelected((prev) => {
        const next = new Set<EssentialAppId>();
        for (const id of prev) {
          const item = rep.items.find((i) => i.id === id);
          if (item && (item.status === 'available' || item.status === 'inconclusive')) {
            next.add(id);
          }
        }
        return next;
      });
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setLoadingCatalog(false);
    }
  };

  useEffect(() => {
    void loadCatalog();
    void window.coreshift.essentials
      .queueState()
      .then((state) => {
        setQueue(state);
        wasRunningRef.current = state.running;
      })
      .catch(() => {});

    const unsub = window.coreshift.essentials.onQueueChanged((nextState) => {
      setQueue(nextState);
      if (wasRunningRef.current && !nextState.running) {
        void loadCatalog();
        onQueueFinished?.();
      }
      wasRunningRef.current = nextState.running;
    });

    return () => unsub();
  }, []);

  const isRunning = Boolean(queue?.running);

  const isItemSelectable = (item: EssentialCatalogItem) =>
    !isRunning && Boolean(catalog?.wingetAvailable) && (item.status === 'available' || item.status === 'inconclusive');

  const toggleItem = (item: EssentialCatalogItem) => {
    if (!isItemSelectable(item)) return;
    setReviewing(false);
    setSelected((prev) => {
      const next = new Set(prev);
      if (next.has(item.id)) next.delete(item.id);
      else next.add(item.id);
      return next;
    });
  };

  const selectAllAvailable = () => {
    if (!catalog || isRunning) return;
    setReviewing(false);
    setSelected(
      new Set(catalog.items.filter((i) => i.status === 'available').map((i) => i.id))
    );
  };

  const clearSelection = () => {
    setReviewing(false);
    setSelected(new Set());
  };

  const selectedItems = (catalog?.items ?? []).filter((i) => selected.has(i.id));

  const handleConfirmStart = async () => {
    if (selectedItems.length === 0 || isRunning) return;
    setStarting(true);
    setError(null);
    try {
      const nextState = await window.coreshift.essentials.start(selectedItems.map((i) => i.id));
      setQueue(nextState);
      wasRunningRef.current = nextState.running;
      setReviewing(false);
      setSelected(new Set());
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setStarting(false);
    }
  };

  const handleStopAfterCurrent = async () => {
    setError(null);
    try {
      const nextState = await window.coreshift.essentials.stopAfterCurrent();
      setQueue(nextState);
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    }
  };

  const failedItems = (queue?.items ?? []).filter((i) => i.status === 'failed');

  const handleSelectFailedForRetry = () => {
    if (isRunning || failedItems.length === 0) return;
    setSelected(new Set(failedItems.map((i) => i.id)));
    setReviewing(true);
  };

  const openOfficialWinGet = () => {
    if (!catalog?.wingetInstallUrl) return;
    void window.coreshift.app.openExternal(catalog.wingetInstallUrl);
  };

  return (
    <div className="space-y-4">
      {/* Cabeçalho e ações */}
      <div className="card p-4 flex items-center justify-between flex-wrap gap-3 text-xs">
        <div className="space-y-0.5">
          <div className="font-semibold text-sm flex items-center gap-2">
            <Package className="w-4 h-4 text-[var(--accent)]" />
            Instalar aplicativos essenciais via WinGet
          </div>
          <p className="text-[var(--text-secondary)]">
            Prepare um PC recém-formatado instalando pacotes verificados da fonte oficial{' '}
            <span className="mono-num">winget</span>. WinRAR, Google Chrome e VLC não aparecem nesta fila pois já são
            instalados pelo autounattend (continuam no inventário normal).
          </p>
        </div>

        <div className="flex items-center gap-2 flex-wrap">
          <button
            type="button"
            onClick={() => void loadCatalog()}
            disabled={loadingCatalog || isRunning}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-elevated)] cursor-pointer disabled:opacity-45"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${loadingCatalog ? 'animate-spin' : ''}`} />
            {loadingCatalog ? 'Verificando…' : 'Verificar status'}
          </button>

          <button
            type="button"
            onClick={selectAllAvailable}
            disabled={!catalog?.wingetAvailable || isRunning}
            className="px-3 py-1.5 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-elevated)] hover:border-[var(--accent)] cursor-pointer disabled:opacity-45"
          >
            Selecionar todos disponíveis
          </button>

          {selected.size > 0 && (
            <button
              type="button"
              onClick={clearSelection}
              disabled={isRunning}
              className="px-2.5 py-1.5 rounded-lg border border-[var(--border-subtle)] text-[var(--text-secondary)] cursor-pointer"
            >
              Limpar ({selected.size})
            </button>
          )}

          <button
            type="button"
            disabled={selected.size === 0 || isRunning || !catalog?.wingetAvailable}
            onClick={() => setReviewing(true)}
            className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg font-medium text-[#061210] cursor-pointer disabled:opacity-40"
            style={{ backgroundColor: 'var(--accent)' }}
          >
            <Download className="w-3.5 h-3.5" />
            Revisar e instalar ({selected.size})
          </button>
        </div>
      </div>

      {error && <div className="card p-3 text-xs text-[var(--danger)] border-[var(--danger)]">{error}</div>}

      {/* Alerta quando WinGet está indisponível */}
      {catalog && !catalog.wingetAvailable && (
        <div className="card p-4 border-[var(--warn)]/60 space-y-2.5 text-xs">
          <div className="font-semibold text-[var(--warn)] flex items-center gap-2">
            <AlertTriangle className="w-4 h-4 shrink-0" />
            Instalador de Aplicativo (WinGet) não encontrado neste computador
          </div>
          <p className="text-[var(--text-secondary)]">
            {catalog.wingetError ?? 'O WinGet não está disponível.'} Para usar a instalação de essenciais, obtenha o{' '}
            <strong>Instalador de Aplicativo</strong> pelo canal oficial da Microsoft Store. O inventário normal de
            aplicativos continua funcionando normalmente na outra aba.
          </p>
          <button
            type="button"
            onClick={openOfficialWinGet}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-[var(--accent-border)] bg-[var(--accent-soft)] text-[var(--accent-text)] font-medium cursor-pointer"
          >
            <ExternalLink className="w-3.5 h-3.5" />
            Obter Instalador de Aplicativo (Microsoft)
          </button>
        </div>
      )}

      {/* Painel de revisão e confirmação explícita */}
      {reviewing && selectedItems.length > 0 && !isRunning && (
        <div className="card p-4 border-[var(--accent-border)] space-y-3 text-xs">
          <div className="font-semibold text-sm">Revisar seleção e confirmar instalação</div>
          <div className="space-y-1.5">
            {selectedItems.map((item) => (
              <div
                key={item.id}
                className="flex items-center justify-between gap-3 p-2.5 rounded-lg bg-[var(--bg-elevated)] border border-[var(--border-subtle)]"
              >
                <div>
                  <span className="font-semibold">{item.name}</span>{' '}
                  <span className="text-[var(--text-muted)]">({item.category})</span>
                  {item.status === 'inconclusive' && (
                    <div className="text-[11px] text-[var(--warn)] mt-0.5">
                      Atenção: verificação anterior inconclusiva; o CoreShift reconfirmará se já está instalado antes de iniciar.
                    </div>
                  )}
                </div>
                <div className="text-[11px] mono-num text-[var(--text-secondary)] text-right">
                  {item.wingetId} • fonte: {item.source}
                </div>
              </div>
            ))}
          </div>

          <div className="p-3 rounded-lg bg-[var(--bg-elevated)] border border-[var(--border-subtle)] text-[var(--text-secondary)] space-y-1">
            <div className="font-medium text-[var(--text-primary)]">Antes de continuar:</div>
            <ul className="list-disc pl-4 space-y-0.5">
              <li>Os pacotes serão instalados um por vez diretamente pela fonte oficial <span className="mono-num">winget</span>, preservando a verificação de integridade (SHA-256).</li>
              <li>Podem aparecer avisos do Windows (Controle de Conta de Usuário / UAC), termos de licença do pacote ou janelas do próprio instalador.</li>
              <li>Você pode solicitar <em>Parar após o aplicativo atual</em> a qualquer momento enquanto a fila estiver rodando.</li>
            </ul>
          </div>

          <div className="flex items-center gap-2">
            <button
              type="button"
              disabled={starting}
              onClick={() => void handleConfirmStart()}
              className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg font-medium text-[#061210] cursor-pointer disabled:opacity-50"
              style={{ backgroundColor: 'var(--accent)' }}
            >
              <Download className="w-3.5 h-3.5" />
              {starting ? 'Iniciando fila…' : `Confirmar e instalar (${selectedItems.length})`}
            </button>
            <button
              type="button"
              onClick={() => setReviewing(false)}
              className="px-3 py-1.5 rounded-lg border border-[var(--border-subtle)] cursor-pointer"
            >
              Cancelar
            </button>
          </div>
        </div>
      )}

      {/* Acompanhamento da fila (em andamento ou última execução) */}
      {queue && queue.items.length > 0 && (
        <div className="card p-4 space-y-3 text-xs">
          <div className="flex items-center justify-between flex-wrap gap-2">
            <div className="flex items-center gap-2">
              {queue.running ? (
                <Loader2 className="w-4 h-4 text-[var(--accent)] animate-spin" />
              ) : (
                <CheckCircle2 className="w-4 h-4 text-[var(--ok)]" />
              )}
              <span className="font-semibold text-sm">
                {queue.running ? 'Fila de instalação em andamento' : 'Resultado da última fila'}
              </span>
              {queue.stopAfterCurrent && queue.running && (
                <span className="px-2 py-0.5 rounded bg-[var(--bg-elevated)] text-[var(--warn)] text-[11px]">
                  Parando após o aplicativo atual
                </span>
              )}
            </div>

            <div className="flex items-center gap-2">
              {queue.running && (
                <button
                  type="button"
                  disabled={queue.stopAfterCurrent}
                  onClick={() => void handleStopAfterCurrent()}
                  className="inline-flex items-center gap-1.5 px-3 py-1 rounded-lg border border-[var(--warn)] text-[var(--warn)] cursor-pointer disabled:opacity-45"
                >
                  <SquareSlash className="w-3.5 h-3.5" />
                  Parar após o aplicativo atual
                </button>
              )}
              {!queue.running && failedItems.length > 0 && (
                <button
                  type="button"
                  onClick={handleSelectFailedForRetry}
                  className="inline-flex items-center gap-1.5 px-3 py-1 rounded-lg border border-[var(--accent-border)] bg-[var(--accent-soft)] text-[var(--accent-text)] cursor-pointer"
                >
                  <RotateCcw className="w-3.5 h-3.5" />
                  Selecionar itens que falharam ({failedItems.length})
                </button>
              )}
            </div>
          </div>

          <div className="space-y-2">
            {queue.items.map((item) => {
              const meta = QUEUE_STATUS_META[item.status];
              return (
                <div
                  key={item.id}
                  className="p-3 rounded-lg bg-[var(--bg-elevated)] border border-[var(--border-subtle)] space-y-1.5"
                >
                  <div className="flex items-center justify-between gap-3 flex-wrap">
                    <div className="flex items-center gap-2">
                      {item.status === 'installing' && (
                        <Loader2 className="w-3.5 h-3.5 text-[var(--accent)] animate-spin shrink-0" />
                      )}
                      {(item.status === 'installed' || item.status === 'already-installed') && (
                        <CheckCircle2 className="w-3.5 h-3.5 text-[var(--ok)] shrink-0" />
                      )}
                      {item.status === 'failed' && (
                        <XCircle className="w-3.5 h-3.5 text-[var(--danger)] shrink-0" />
                      )}
                      {item.status === 'inconclusive' && (
                        <HelpCircle className="w-3.5 h-3.5 text-[var(--warn)] shrink-0" />
                      )}
                      <span className="font-semibold">{item.name}</span>
                      <span className="text-[11px] mono-num text-[var(--text-muted)]">
                        {item.wingetId} ({item.source})
                      </span>
                    </div>

                    <div className="flex items-center gap-2">
                      {item.status === 'installing' && item.progressPct !== null && (
                        <span className="mono-num text-[11px] text-[var(--accent)]">{item.progressPct}%</span>
                      )}
                      <span className="font-medium" style={{ color: meta.color }}>
                        {meta.label}
                      </span>
                    </div>
                  </div>

                  {item.status === 'installing' && item.progressPct !== null && (
                    <div className="h-1.5 rounded-full bg-[var(--bg-surface)] overflow-hidden">
                      <div
                        className="h-full rounded-full transition-all"
                        style={{ width: `${item.progressPct}%`, backgroundColor: 'var(--accent)' }}
                      />
                    </div>
                  )}

                  {item.message && (
                    <div className="text-[11px] text-[var(--text-secondary)] selectable">{item.message}</div>
                  )}
                </div>
              );
            })}
          </div>
        </div>
      )}

      {/* Catálogo de aplicativos essenciais */}
      <div className="space-y-2">
        {(catalog?.items ?? []).map((item) => {
          const badge = CATALOG_STATUS_META[item.status];
          const selectable = isItemSelectable(item);
          const isSel = selectable && selected.has(item.id);
          const versionLabel =
            item.installedVersion && item.availableVersion && item.installedVersion !== item.availableVersion
              ? `${item.installedVersion} → ${item.availableVersion}`
              : item.installedVersion
                ? `v${item.installedVersion}`
                : item.availableVersion
                  ? `v${item.availableVersion}`
                  : 'Versão não informada';

          return (
            <AppListItemCard
              key={item.id}
              displayName={item.name}
              packageName={item.wingetId}
              packageType={item.source === 'msstore' ? 'Catálogo MS Store' : 'Catálogo WinGet'}
              originLabel={
                item.source === 'msstore'
                  ? 'Oferta via Microsoft Store (WinGet)'
                  : 'Oferta via repositório WinGet'
              }
              codeId={item.wingetId}
              versionLabel={versionLabel}
              highlighted={isSel}
              muted={item.status === 'unavailable'}
              badges={[
                { label: item.category, color: 'var(--text-secondary)', bg: 'var(--bg-elevated)' },
                { label: badge.label, color: badge.color, bg: badge.bg }
              ]}
              leading={
                <button
                  type="button"
                  disabled={!selectable}
                  aria-disabled={!selectable}
                  aria-label={`Selecionar ${item.name}`}
                  onClick={() => toggleItem(item)}
                  className="text-[var(--text-secondary)] hover:text-[var(--accent)] cursor-pointer shrink-0 disabled:opacity-35 disabled:cursor-not-allowed cs-focus-ring rounded"
                  title={
                    item.status === 'installed'
                      ? 'Já instalado neste computador'
                      : item.status === 'unavailable'
                        ? 'Pacote indisponível no momento'
                        : `Selecionar ${item.name}`
                  }
                >
                  {isSel ? (
                    <CheckSquare className="w-4 h-4 text-[var(--accent)]" />
                  ) : (
                    <Square className="w-4 h-4" />
                  )}
                </button>
              }
              details={[
                { label: 'Descrição', value: item.description },
                { label: 'Publicador', value: item.publisher },
                { label: 'ID WinGet (confirmado)', value: item.wingetId, mono: true, copyable: true },
                {
                  label: 'Fonte da oferta',
                  value:
                    item.source === 'msstore'
                      ? 'Microsoft Store (catálogo fechado via WinGet)'
                      : 'Repositório WinGet (catálogo fechado)'
                },
                { label: 'Versão instalada', value: item.installedVersion, mono: true },
                { label: 'Versão no catálogo', value: item.availableVersion, mono: true },
                { label: 'Detalhes da verificação', value: item.statusDetail }
              ]}
            />
          );
        })}
      </div>

      {catalog?.wingetAvailable && (
        <div className="text-[11px] text-[var(--text-muted)] mono-num text-right">
          WinGet detectado: {catalog.wingetVersion ?? 'disponível'}
        </div>
      )}
    </div>
  );
}
