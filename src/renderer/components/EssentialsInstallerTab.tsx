import { useEffect, useRef, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  Download,
  ExternalLink,
  HelpCircle,
  Loader2,
  Package,
  RefreshCw,
  RotateCcw,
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
import {
  Button,
  Checkbox,
  EmptyState,
  List,
  ListRow,
  Panel,
  Toast
} from '@renderer/components/ui';
import { AppListItemCard, type AppBadgeTone } from '@renderer/components/AppListItemCard';

interface EssentialsInstallerTabProps {
  onQueueFinished?: () => void;
}

const CATALOG_STATUS_META: Record<EssentialCatalogStatus, { label: string; tone: AppBadgeTone }> = {
  installed: { label: 'Instalado', tone: 'safe' },
  available: { label: 'Disponível', tone: 'accent' },
  unavailable: { label: 'Pacote indisponível', tone: 'danger' },
  inconclusive: { label: 'Verificação inconclusiva', tone: 'moderate' }
};

const QUEUE_STATUS_META: Record<EssentialQueueItemStatus, { label: string; textClass: string }> = {
  queued: { label: 'Na fila', textClass: 'text-[var(--text-secondary)]' },
  installing: { label: 'Instalando', textClass: 'text-[var(--accent)]' },
  installed: { label: 'Instalado', textClass: 'text-[var(--ok)]' },
  'already-installed': { label: 'Já instalado', textClass: 'text-[var(--ok)]' },
  failed: { label: 'Falhou', textClass: 'text-[var(--danger)]' },
  inconclusive: { label: 'Resultado inconclusivo', textClass: 'text-[var(--warn)]' },
  'not-started': { label: 'Não iniciado', textClass: 'text-[var(--text-muted)]' }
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
    } catch {
      setError('Não foi possível consultar o catálogo de essenciais. Tente verificar novamente.');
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
    setSelected(new Set(catalog.items.filter((i) => i.status === 'available').map((i) => i.id)));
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
    } catch {
      setError('Não foi possível iniciar a fila de instalação. Verifique se há outra operação WinGet ativa.');
    } finally {
      setStarting(false);
    }
  };

  const handleStopAfterCurrent = async () => {
    setError(null);
    try {
      const nextState = await window.coreshift.essentials.stopAfterCurrent();
      setQueue(nextState);
    } catch {
      setError('Não foi possível solicitar a parada da fila.');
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
      <Panel
        title="Instalar aplicativos essenciais via WinGet"
        description="Prepare um PC recém-formatado instalando pacotes verificados da fonte oficial winget. WinRAR, Google Chrome e VLC não aparecem nesta fila pois já são instalados pelo autounattend."
        actions={
          <div className="flex items-center gap-2 flex-wrap">
            <Button
              size="sm"
              variant="secondary"
              loading={loadingCatalog}
              disabled={isRunning}
              icon={<RefreshCw className={`w-3.5 h-3.5 ${loadingCatalog ? 'animate-spin' : ''}`} />}
              onClick={() => void loadCatalog()}
            >
              {loadingCatalog ? 'Verificando…' : 'Verificar status'}
            </Button>

            <Button
              size="sm"
              variant="secondary"
              disabled={!catalog?.wingetAvailable || isRunning}
              onClick={selectAllAvailable}
            >
              Selecionar todos disponíveis
            </Button>

            {selected.size > 0 && (
              <Button size="sm" variant="secondary" disabled={isRunning} onClick={clearSelection}>
                Limpar ({selected.size})
              </Button>
            )}

            <Button
              size="sm"
              variant="primary"
              disabled={selected.size === 0 || isRunning || !catalog?.wingetAvailable}
              icon={<Download className="w-3.5 h-3.5" />}
              onClick={() => setReviewing(true)}
            >
              Revisar e instalar ({selected.size})
            </Button>
          </div>
        }
      />

      {error && <Toast tone="danger" message={error} onDismiss={() => setError(null)} />}

      {catalog && !catalog.wingetAvailable && (
        <Panel className="border-[var(--warn)] space-y-2.5 text-[12.5px]">
          <div className="font-semibold text-[var(--warn)] flex items-center gap-2">
            <AlertTriangle className="w-4 h-4 shrink-0" aria-hidden="true" />
            Instalador de Aplicativo (WinGet) não encontrado neste computador
          </div>
          <p className="text-[var(--text-secondary)]">
            {catalog.wingetError ?? 'O WinGet não está disponível.'} Para usar a instalação de essenciais, obtenha o{' '}
            <strong>Instalador de Aplicativo</strong> pelo canal oficial da Microsoft Store. O inventário normal de
            aplicativos continua funcionando normalmente na outra aba.
          </p>
          <Button
            size="sm"
            variant="secondary"
            icon={<ExternalLink className="w-3.5 h-3.5" />}
            onClick={openOfficialWinGet}
          >
            Obter Instalador de Aplicativo (Microsoft)
          </Button>
        </Panel>
      )}

      {reviewing && selectedItems.length > 0 && !isRunning && (
        <Panel
          title="Revisar seleção e confirmar instalação"
          className="border-[var(--accent-border)] space-y-3 text-[12.5px]"
        >
          <List ariaLabel="Aplicativos essenciais selecionados">
            {selectedItems.map((item) => (
              <ListRow key={item.id} className="flex-wrap gap-3">
                <div>
                  <span className="font-semibold text-[var(--text-primary)]">{item.name}</span>{' '}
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
              </ListRow>
            ))}
          </List>

          <div className="p-3 rounded-[var(--radius-control)] bg-[var(--bg-elevated)] border border-[var(--border-subtle)] text-[var(--text-secondary)] space-y-1">
            <div className="font-medium text-[var(--text-primary)]">Antes de continuar:</div>
            <ul className="list-disc pl-4 space-y-0.5">
              <li>
                Os pacotes serão instalados um por vez diretamente pela fonte oficial{' '}
                <span className="mono-num">winget</span>, preservando a verificação de integridade (SHA-256).
              </li>
              <li>
                Podem aparecer avisos do Windows (Controle de Conta de Usuário / UAC), termos de licença do pacote ou
                janelas do próprio instalador.
              </li>
              <li>
                Você pode solicitar <em>Parar após o aplicativo atual</em> a qualquer momento enquanto a fila estiver
                rodando.
              </li>
            </ul>
          </div>

          <div className="flex items-center gap-2">
            <Button
              size="sm"
              variant="primary"
              loading={starting}
              icon={<Download className="w-3.5 h-3.5" />}
              onClick={() => void handleConfirmStart()}
            >
              {starting ? 'Iniciando fila…' : `Confirmar e instalar (${selectedItems.length})`}
            </Button>
            <Button size="sm" variant="secondary" onClick={() => setReviewing(false)}>
              Cancelar
            </Button>
          </div>
        </Panel>
      )}

      {queue && queue.items.length > 0 && (
        <Panel
          title={queue.running ? 'Fila de instalação em andamento' : 'Resultado da última fila'}
          description={queue.stopAfterCurrent && queue.running ? 'Parando após o aplicativo atual.' : undefined}
          actions={
            <div className="flex items-center gap-2">
              {queue.running && (
                <Button
                  size="sm"
                  variant="secondary"
                  disabled={queue.stopAfterCurrent}
                  icon={<SquareSlash className="w-3.5 h-3.5 text-[var(--warn)]" />}
                  onClick={() => void handleStopAfterCurrent()}
                >
                  Parar após o aplicativo atual
                </Button>
              )}
              {!queue.running && failedItems.length > 0 && (
                <Button
                  size="sm"
                  variant="secondary"
                  icon={<RotateCcw className="w-3.5 h-3.5" />}
                  onClick={handleSelectFailedForRetry}
                >
                  Selecionar itens que falharam ({failedItems.length})
                </Button>
              )}
            </div>
          }
          padded={false}
        >
          <List ariaLabel="Itens da fila de instalação" className="border-0">
            {queue.items.map((item) => {
              const meta = QUEUE_STATUS_META[item.status];
              return (
                <ListRow key={item.id} className="flex-col items-stretch gap-1.5 py-3 px-4">
                  <div className="flex items-center justify-between gap-3 flex-wrap">
                    <div className="flex items-center gap-2">
                      {item.status === 'installing' && (
                        <Loader2 className="w-3.5 h-3.5 text-[var(--accent)] animate-spin shrink-0" aria-hidden="true" />
                      )}
                      {(item.status === 'installed' || item.status === 'already-installed') && (
                        <CheckCircle2 className="w-3.5 h-3.5 text-[var(--ok)] shrink-0" aria-hidden="true" />
                      )}
                      {item.status === 'failed' && (
                        <XCircle className="w-3.5 h-3.5 text-[var(--danger)] shrink-0" aria-hidden="true" />
                      )}
                      {item.status === 'inconclusive' && (
                        <HelpCircle className="w-3.5 h-3.5 text-[var(--warn)] shrink-0" aria-hidden="true" />
                      )}
                      <span className="font-semibold text-[12.5px]">{item.name}</span>
                      <span className="text-[11px] mono-num text-[var(--text-muted)]">
                        {item.wingetId} ({item.source})
                      </span>
                    </div>

                    <div className="flex items-center gap-2 text-[12.5px]">
                      {item.status === 'installing' && item.progressPct !== null && (
                        <span className="mono-num text-[11px] text-[var(--accent)]">{item.progressPct}%</span>
                      )}
                      <span className={`font-medium ${meta.textClass}`}>{meta.label}</span>
                    </div>
                  </div>

                  {item.status === 'installing' && item.progressPct !== null && (
                    <div className="h-1.5 rounded-full bg-[var(--bg-elevated)] overflow-hidden">
                      <div
                        className="h-full rounded-full bg-[var(--accent)]"
                        style={{ width: `${item.progressPct}%` }}
                      />
                    </div>
                  )}

                  {item.message && (
                    <div className="text-[11px] text-[var(--text-secondary)] selectable">{item.message}</div>
                  )}
                </ListRow>
              );
            })}
          </List>
        </Panel>
      )}

      <Panel padded={false}>
        {(catalog?.items ?? []).length === 0 ? (
          <div className="p-4">
            <EmptyState
              icon={<Package className="w-5 h-5" />}
              title={loadingCatalog ? 'Verificando catálogo de essenciais…' : 'Nenhum pacote listado'}
              description="Atualize o status para consultar a disponibilidade dos pacotes essenciais."
              actionLabel={loadingCatalog ? undefined : 'Verificar status'}
              onAction={loadingCatalog ? undefined : () => void loadCatalog()}
            />
          </div>
        ) : (
          <List ariaLabel="Catálogo de aplicativos essenciais" className="border-0">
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
                    { label: item.category, tone: 'neutral' },
                    { label: badge.label, tone: badge.tone }
                  ]}
                  leading={
                    <Checkbox
                      label=""
                      aria-label={`Selecionar ${item.name}`}
                      disabled={!selectable}
                      checked={isSel}
                      onChange={() => toggleItem(item)}
                    />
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
          </List>
        )}
      </Panel>

      {catalog?.wingetAvailable && (
        <div className="text-[11px] text-[var(--text-muted)] mono-num text-right">
          WinGet detectado: {catalog.wingetVersion ?? 'disponível'}
        </div>
      )}
    </div>
  );
}
