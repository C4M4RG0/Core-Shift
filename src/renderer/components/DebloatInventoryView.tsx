import { useEffect, useMemo, useRef, useState } from 'react';
import {
  CheckCircle2,
  Info,
  Loader2,
  Package,
  RefreshCw,
  ShieldAlert,
  Sparkles,
  SquareSlash,
  StopCircle,
  Trash2,
  XCircle
} from 'lucide-react';
import type {
  DebloatBatchItemStatus,
  DebloatCategory,
  DebloatInventoryItem,
  DebloatInventoryReport,
  DebloatItemStatus,
  DebloatQueueState,
  DebloatRestorationClass,
  DebloatScope
} from '@shared/types/management';
import { translateAppError } from '@shared/lib/error-translator';
import { pluralPt } from '@shared/lib/plural-pt';
import {
  Button,
  ChangeNote,
  Checkbox,
  EmptyState,
  List,
  ListRow,
  Panel,
  Select,
  TextField,
  Toast
} from '@renderer/components/ui';
import { AppListItemCard, type AppBadgeTone, type AppCardBadge } from './AppListItemCard';
import { textOrUnavailable } from '@renderer/lib/format';

const SCOPE_LABELS: Record<DebloatScope, string> = {
  'appx-user': 'Appx/MSIX (usuário atual)',
  'appx-provisioned': 'Provisionado (novos usuários)',
  win32: 'Win32 (somente inventário)',
  'optional-feature': 'Recurso opcional',
  capability: 'Capability / FOD',
  'visibility-policy': 'Política de visibilidade'
};

const CATEGORY_LABELS: Record<DebloatCategory, string> = {
  'apps-utilities': 'Apps e utilitários',
  'games-media': 'Jogos e mídia',
  'productivity-sync': 'Produtividade e sincronização',
  'optional-features': 'Recursos opcionais',
  'accessibility-tools': 'Acessibilidade e ferramentas',
  'system-protected': 'Sistema e protegidos',
  other: 'Outros instalados'
};

const STATUS_META: Record<DebloatItemStatus, { label: string; tone: AppBadgeTone }> = {
  present: { label: 'Presente', tone: 'safe' },
  protected: { label: 'Protegido', tone: 'accent' },
  absent: { label: 'Ausente', tone: 'neutral' },
  'requires-admin': { label: 'Requer Admin', tone: 'moderate' },
  deprecated: { label: 'Descontinuado', tone: 'neutral' }
};

const QUEUE_STATUS_META: Record<DebloatBatchItemStatus, { label: string; textClass: string }> = {
  queued: { label: 'Na fila', textClass: 'text-[var(--text-secondary)]' },
  removing: { label: 'Removendo…', textClass: 'text-[var(--accent)]' },
  removed: { label: 'Removido', textClass: 'text-[var(--ok)]' },
  'blocked-protected': { label: 'Bloqueado (protegido)', textClass: 'text-[var(--accent)]' },
  failed: { label: 'Falhou', textClass: 'text-[var(--danger)]' },
  'not-started': { label: 'Não iniciado', textClass: 'text-[var(--text-muted)]' }
};

const RESTORATION_CLASS_LABELS: Record<DebloatRestorationClass, string> = {
  local: 'Restauração local (sem internet)',
  internet: 'Reinstalação pela internet',
  manual: 'Sem restauração automática'
};

const INTERNET_RESTORE_WARNING =
  'A restauração pela internet depende de conexão ativa e de o item continuar disponível para o build atual do Windows.';

export function DebloatInventoryView() {
  const [report, setReport] = useState<DebloatInventoryReport | null>(null);
  const [loading, setLoading] = useState(false);
  const [search, setSearch] = useState('');
  const [categoryFilter, setCategoryFilter] = useState<'all' | DebloatCategory>('all');
  const [scopeFilter, setScopeFilter] = useState<'all' | DebloatScope>('all');
  const [statusFilter, setStatusFilter] = useState<'all' | DebloatItemStatus>('present');
  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set());
  const [reviewingBatch, setReviewingBatch] = useState(false);
  const [queue, setQueue] = useState<DebloatQueueState | null>(null);
  const [startingBatch, setStartingBatch] = useState(false);
  const [confirmItem, setConfirmItem] = useState<DebloatInventoryItem | null>(null);
  const [confirmElevated, setConfirmElevated] = useState<DebloatInventoryItem | null>(null);
  const [removingElevated, setRemovingElevated] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const wasRunningRef = useRef(false);

  const load = async () => {
    setLoading(true);
    setError(null);
    try {
      const rep = await window.coreshift.management.getDebloatInventory();
      setReport(rep);
      const validIds = new Set(rep.items.filter((i) => i.removableNow).map((i) => i.id));
      setSelectedIds((prev) => new Set(Array.from(prev).filter((id) => validIds.has(id))));
    } catch {
      setError('Não foi possível consultar o inventário de debloat. Tente atualizar novamente.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void load();
    void window.coreshift.management
      .getDebloatQueueState()
      .then((st) => {
        if (st.items.length > 0 || st.running) setQueue(st);
        wasRunningRef.current = st.running;
      })
      .catch(() => {});

    const unsub = window.coreshift.management.onDebloatQueueChanged((st) => {
      setQueue(st);
      if (wasRunningRef.current && !st.running) {
        setSelectedIds(new Set());
        setReviewingBatch(false);
        void load();
      }
      wasRunningRef.current = st.running;
    });
    return unsub;
  }, []);

  const filtered = useMemo(() => {
    const items = report?.items ?? [];
    const q = search.trim().toLowerCase();
    return items.filter((item) => {
      if (categoryFilter !== 'all' && item.category !== categoryFilter) return false;
      if (scopeFilter !== 'all' && item.scope !== scopeFilter) return false;
      if (statusFilter !== 'all' && item.status !== statusFilter) return false;
      if (
        q &&
        !`${item.displayName} ${item.systemIdentifier} ${item.packageFullName ?? ''} ${item.packageFamilyName ?? ''} ${item.publisher ?? ''} ${item.publisherCertificate ?? ''}`
          .toLowerCase()
          .includes(q)
      ) {
        return false;
      }
      return true;
    });
  }, [report, search, categoryFilter, scopeFilter, statusFilter]);

  const selectedItems = useMemo(() => {
    const items = report?.items ?? [];
    return items.filter((i) => i.removableNow && selectedIds.has(i.id));
  }, [report, selectedIds]);

  const batchRestorationCounts = useMemo(() => {
    const counts: Record<DebloatRestorationClass, number> = { local: 0, internet: 0, manual: 0 };
    for (const item of selectedItems) {
      counts[item.restorationClass] += 1;
    }
    return counts;
  }, [selectedItems]);

  const promotionalCandidates = useMemo(() => {
    const items = report?.items ?? [];
    return items.filter(
      (i) =>
        i.removableNow &&
        !i.requiresIndividualAction &&
        i.presetTags.includes('promotional')
    );
  }, [report]);

  const toggleSelect = (item: DebloatInventoryItem) => {
    if (!item.removableNow || queue?.running) return;
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (next.has(item.id)) next.delete(item.id);
      else next.add(item.id);
      return next;
    });
  };

  const applyPromotionalPreset = () => {
    if (queue?.running) return;
    setError(null);
    if (promotionalCandidates.length === 0) {
      setMessage('Nenhum aplicativo promocional opcional detectado neste computador.');
      return;
    }
    setSelectedIds(new Set(promotionalCandidates.map((i) => i.id)));
    setReviewingBatch(false);
    setMessage(
      `Preset "Apps promocionais" selecionou ${pluralPt(promotionalCandidates.length, 'aplicativo', 'aplicativos')} do usuário atual para revisão. Nenhuma remoção foi iniciada.`
    );
  };

  const clearSelection = () => {
    setSelectedIds(new Set());
    setReviewingBatch(false);
  };

  const handleStartBatch = async () => {
    const targets = selectedItems
      .filter((i) => Boolean(i.packageFullName))
      .map((i) => ({
        name: i.systemIdentifier,
        packageFullName: i.packageFullName!,
        displayName: i.displayName
      }));
    if (targets.length === 0) return;
    setStartingBatch(true);
    setError(null);
    setMessage(null);
    try {
      const st = await window.coreshift.management.startDebloatBatch(targets);
      setQueue(st);
      setReviewingBatch(false);
    } catch {
      setError('Não foi possível iniciar a fila de remoção seletiva. Tente novamente.');
    } finally {
      setStartingBatch(false);
    }
  };

  const handleStopAfterCurrent = async () => {
    try {
      const st = await window.coreshift.management.stopDebloatBatchAfterCurrent();
      setQueue(st);
    } catch {
      setError('Não foi possível solicitar a parada da fila.');
    }
  };

  const handleRemoveSingle = async () => {
    if (!confirmItem || !confirmItem.removableNow || !confirmItem.packageFullName) return;
    setError(null);
    setMessage(null);
    try {
      const res = await window.coreshift.management.removeAppx(
        confirmItem.systemIdentifier,
        confirmItem.packageFullName
      );
      setMessage(
        `Aplicativo "${confirmItem.displayName}" removido do usuário atual.${res.reinstallGuide ? ` ${res.reinstallGuide}` : ''}`
      );
      setConfirmItem(null);
      await load();
    } catch (err) {
      const known = translateAppError(err);
      setError(
        known.code === 'WINDOWS_OP_LOCKED'
          ? known.message
          : 'Não foi possível remover o pacote selecionado. Feche o aplicativo e tente novamente.'
      );
    }
  };

  const handleRemoveElevated = async () => {
    if (!confirmElevated || !confirmElevated.elevatedRemovable) return;
    if (
      confirmElevated.scope !== 'appx-provisioned' &&
      confirmElevated.scope !== 'optional-feature' &&
      confirmElevated.scope !== 'capability'
    ) {
      return;
    }
    const targetId =
      confirmElevated.scope === 'appx-provisioned'
        ? confirmElevated.packageFullName ?? confirmElevated.systemIdentifier
        : confirmElevated.systemIdentifier;
    setRemovingElevated(true);
    setError(null);
    setMessage(null);
    try {
      const res = await window.coreshift.management.removeElevatedDebloatItem(
        confirmElevated.scope,
        confirmElevated.systemIdentifier,
        targetId
      );
      setMessage(
        `${confirmElevated.displayName}: ${res.message}${res.reinstallGuide ? ` Restauração: ${res.reinstallGuide}` : ''}`
      );
      setConfirmElevated(null);
      await load();
    } catch (err) {
      const known = translateAppError(err);
      setError(
        known.code === 'WINDOWS_OP_LOCKED'
          ? known.message
          : 'Não foi possível concluir a remoção elevada. Verifique as permissões de administrador.'
      );
    } finally {
      setRemovingElevated(false);
    }
  };

  const statusOptions = useMemo(
    () => [
      { value: 'all', label: 'Todos os estados' },
      { value: 'present', label: `Presentes (${report?.counts.present ?? 0})` },
      { value: 'protected', label: `Protegidos (${report?.counts.protected ?? 0})` },
      { value: 'absent', label: `Ausentes (${report?.counts.absent ?? 0})` },
      { value: 'requires-admin', label: `Requer Admin (${report?.counts.requiresAdmin ?? 0})` },
      { value: 'deprecated', label: `Descontinuados (${report?.counts.deprecated ?? 0})` }
    ],
    [report]
  );

  const scopeOptions = useMemo(
    () => [
      { value: 'all', label: 'Todos os escopos' },
      { value: 'appx-user', label: `Appx usuário (${report?.counts.byScope['appx-user'] ?? 0})` },
      { value: 'appx-provisioned', label: `Provisionados (${report?.counts.byScope['appx-provisioned'] ?? 0})` },
      { value: 'win32', label: `Win32 rastreados (${report?.counts.byScope.win32 ?? 0})` },
      { value: 'optional-feature', label: `Recursos opcionais (${report?.counts.byScope['optional-feature'] ?? 0})` },
      { value: 'capability', label: `Capabilities (${report?.counts.byScope.capability ?? 0})` }
    ],
    [report]
  );

  const categoryOptions = useMemo(
    () => [
      { value: 'all', label: 'Todas as categorias' },
      ...Object.entries(CATEGORY_LABELS).map(([value, label]) => ({ value, label }))
    ],
    []
  );

  return (
    <div className="flex flex-col gap-[var(--space-panel-gap)]">
      <Panel className="text-[12.5px] space-y-2.5">
        <div className="flex items-center justify-between flex-wrap gap-2">
          <div className="flex items-center gap-2">
            <Info className="w-4 h-4 text-[var(--accent)] shrink-0" aria-hidden="true" />
            <span className="font-semibold text-[var(--text-primary)]">
              Debloat seletivo — Apps opcionais do usuário atual e inventário por escopo
            </span>
          </div>
          {report && (
            <div className="flex items-center gap-2 flex-wrap text-[11px] mono-num text-[var(--text-secondary)]">
              <span>Presentes: {report.counts.present}</span>
              <span>•</span>
              <span>Protegidos: {report.counts.protected}</span>
              <span>•</span>
              <span>Ausentes: {report.counts.absent}</span>
              {report.counts.requiresAdmin > 0 && (
                <>
                  <span>•</span>
                  <span className="text-[var(--warn)]">Requer Admin: {report.counts.requiresAdmin}</span>
                </>
              )}
            </div>
          )}
        </div>

        <div className="flex items-center justify-between flex-wrap gap-2 pt-2 border-t border-[var(--border-subtle)]">
          <div className="flex items-center gap-2 flex-wrap">
            <Button
              size="sm"
              variant="secondary"
              disabled={Boolean(queue?.running) || loading}
              icon={<Sparkles className="w-3.5 h-3.5" />}
              onClick={applyPromotionalPreset}
            >
              Selecionar apps promocionais ({promotionalCandidates.length})
            </Button>

            {selectedItems.length > 0 && (
              <Button
                size="sm"
                variant="secondary"
                disabled={Boolean(queue?.running)}
                icon={<SquareSlash className="w-3.5 h-3.5" />}
                onClick={clearSelection}
              >
                Limpar seleção
              </Button>
            )}
          </div>

          <Button
            size="sm"
            variant={selectedItems.length > 0 ? 'danger' : 'secondary'}
            disabled={selectedItems.length === 0 || Boolean(queue?.running)}
            icon={<Trash2 className="w-3.5 h-3.5" />}
            onClick={() => setReviewingBatch((v) => !v)}
          >
            Revisar remoção ({selectedItems.length})
          </Button>
        </div>

        {report && !report.isAdmin && report.accessNotes.length > 0 && (
          <div className="flex items-start gap-2 px-3 py-2 rounded-[var(--radius-control)] bg-[var(--bg-elevated)] border border-[var(--warn)] text-[11px] text-[var(--text-secondary)]">
            <ShieldAlert className="w-3.5 h-3.5 text-[var(--warn)] shrink-0 mt-0.5" aria-hidden="true" />
            <span>
              Executando como usuário comum: pacotes Appx do usuário atual foram lidos normalmente. Para consultar
              pacotes provisionados, Recursos Opcionais e Capabilities, execute o CoreShift como Administrador.
            </span>
          </div>
        )}
      </Panel>

      {reviewingBatch && selectedItems.length > 0 && (
        <Panel
          title={`Prévia de remoção seletiva (${pluralPt(selectedItems.length, 'pacote', 'pacotes')} do usuário atual)`}
          description="Um snapshot de restauração com verificação SHA-256 é gravado automaticamente antes de iniciar a remoção. Confira abaixo a classe de restauração de cada item."
          actions={
            <div className="flex items-center gap-2">
              <Button
                size="sm"
                variant="danger"
                loading={startingBatch}
                icon={<Trash2 className="w-3.5 h-3.5" />}
                onClick={() => void handleStartBatch()}
              >
                Confirmar remoção ({selectedItems.length})
              </Button>
              <Button size="sm" variant="secondary" onClick={() => setReviewingBatch(false)}>
                Cancelar
              </Button>
            </div>
          }
          className="border-[var(--warn)]"
          padded={false}
        >
          <div className="px-4 py-2.5 border-b border-[var(--border-subtle)] bg-[var(--bg-elevated)] space-y-1.5 text-[11.5px]">
            <div className="flex items-center gap-3 flex-wrap mono-num">
              <span className="font-medium text-[var(--risk-safe)]">
                Restauração local: {batchRestorationCounts.local}
              </span>
              <span className="text-[var(--text-muted)]">•</span>
              <span className="font-medium text-[var(--warn)]">
                Reinstalação pela internet: {batchRestorationCounts.internet}
              </span>
              <span className="text-[var(--text-muted)]">•</span>
              <span className="font-medium text-[var(--risk-experimental)]">
                Sem restauração automática: {batchRestorationCounts.manual}
              </span>
            </div>
            {batchRestorationCounts.internet > 0 && (
              <div className="text-[11px] text-[var(--warn)]">{INTERNET_RESTORE_WARNING}</div>
            )}
          </div>
          <div className="max-h-72 overflow-y-auto">
            <List ariaLabel="Pacotes selecionados para remoção" className="border-0">
              {selectedItems.map((item) => (
                <ListRow key={item.id} className="flex-col items-stretch gap-1 py-2.5 px-4 text-[12.5px]">
                  <div className="flex items-center justify-between gap-2 flex-wrap">
                    <span className="font-semibold text-[var(--text-primary)]">{item.displayName}</span>
                    <span className="text-[11px] mono-num text-[var(--text-muted)]">{item.systemIdentifier}</span>
                  </div>
                  <ChangeNote restorationClass={item.restorationClass} />
                  {item.packageFullName && (
                    <div className="text-[11px] mono-num text-[var(--text-muted)] break-all">
                      Identidade exata: {item.packageFullName}
                    </div>
                  )}
                  {item.dependenciesNote && (
                    <div className="text-[11px] text-[var(--warn)]">Atenção: {item.dependenciesNote}</div>
                  )}
                  <div className="text-[11px] text-[var(--text-secondary)]">
                    {item.restorationRecipe.summary}
                    {item.restorationClass === 'manual' && item.reinstallGuide ? ` ${item.reinstallGuide}` : ''}
                  </div>
                </ListRow>
              ))}
            </List>
          </div>
        </Panel>
      )}

      {queue && queue.items.length > 0 && (
        <Panel
          title={
            queue.running
              ? queue.stopAfterCurrent
                ? 'Parando após o pacote atual…'
                : 'Executando remoção seletiva em sequência…'
              : 'Relatório da última remoção seletiva'
          }
          actions={
            queue.running && !queue.stopAfterCurrent ? (
              <Button
                size="sm"
                variant="secondary"
                icon={<StopCircle className="w-3.5 h-3.5 text-[var(--warn)]" />}
                onClick={() => void handleStopAfterCurrent()}
              >
                Parar após o item atual
              </Button>
            ) : undefined
          }
          padded={false}
        >
          <List ariaLabel="Fila de remoção seletiva" className="border-0">
            {queue.items.map((qi) => {
              const meta = QUEUE_STATUS_META[qi.status];
              return (
                <ListRow key={qi.packageFullName} className="items-start flex-wrap gap-3 py-2.5 px-4">
                  <div className="min-w-0 flex-1 space-y-0.5">
                    <div className="flex items-center gap-2 flex-wrap">
                      {qi.status === 'removed' && (
                        <CheckCircle2 className="w-3.5 h-3.5 text-[var(--ok)] shrink-0" aria-hidden="true" />
                      )}
                      {qi.status === 'failed' && (
                        <XCircle className="w-3.5 h-3.5 text-[var(--danger)] shrink-0" aria-hidden="true" />
                      )}
                      {qi.status === 'removing' && (
                        <Loader2 className="w-3.5 h-3.5 text-[var(--accent)] animate-spin shrink-0" aria-hidden="true" />
                      )}
                      <span className="font-medium text-[12.5px] text-[var(--text-primary)]">{qi.displayName}</span>
                      <span className="text-[11px] mono-num text-[var(--text-muted)]">{qi.name}</span>
                    </div>
                    {qi.message && <div className="text-[11px] text-[var(--text-secondary)]">{qi.message}</div>}
                    {qi.status === 'removed' && qi.reinstallGuide && (
                      <div className="text-[11px] text-[var(--text-muted)]">Reinstalação: {qi.reinstallGuide}</div>
                    )}
                  </div>
                  <span className={`text-[11px] font-medium shrink-0 ${meta.textClass}`}>{meta.label}</span>
                </ListRow>
              );
            })}
          </List>
        </Panel>
      )}

      <Panel>
        <div className="flex items-end justify-between flex-wrap gap-2.5">
          <div className="flex items-end gap-2 flex-wrap">
            <TextField
              label="Buscar"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Nome, pacote, recurso ou publicador…"
              className="w-64"
            />
            <Select
              label="Estado"
              value={statusFilter}
              onChange={(e) => setStatusFilter(e.target.value as 'all' | DebloatItemStatus)}
              options={statusOptions}
            />
            <Select
              label="Escopo"
              value={scopeFilter}
              onChange={(e) => setScopeFilter(e.target.value as 'all' | DebloatScope)}
              options={scopeOptions}
            />
            <Select
              label="Categoria"
              value={categoryFilter}
              onChange={(e) => setCategoryFilter(e.target.value as 'all' | DebloatCategory)}
              options={categoryOptions}
            />
            <span className="text-[12.5px] text-[var(--text-muted)] mono-num pb-1.5">
              {filtered.length} itens
            </span>
          </div>

          <Button
            size="sm"
            variant="secondary"
            loading={loading}
            icon={<RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />}
            onClick={() => void load()}
          >
            Atualizar inventário
          </Button>
        </div>
      </Panel>

      {message && <Toast tone="safe" message={message} onDismiss={() => setMessage(null)} />}
      {error && <Toast tone="danger" message={error} onDismiss={() => setError(null)} />}

      {confirmItem && (
        <Panel className="border-[var(--warn)] space-y-2 text-[12.5px]">
          <div className="font-semibold text-[var(--warn)]">
            Confirmar remoção do pacote (usuário atual): {confirmItem.displayName}
          </div>
          <ChangeNote restorationClass={confirmItem.restorationClass} />
          <div className="text-[11px] text-[var(--text-secondary)] space-y-0.5 mono-num break-all">
            <div>Pacote alvo: {confirmItem.systemIdentifier}</div>
            {confirmItem.packageFullName && <div>Identidade exata: {confirmItem.packageFullName}</div>}
          </div>
          {confirmItem.dependenciesNote && (
            <div className="text-[var(--warn)]">Atenção: {confirmItem.dependenciesNote}</div>
          )}
          <div className="text-[var(--text-secondary)]">
            Um snapshot de restauração é gravado antes da remoção. {confirmItem.restorationRecipe.summary}
          </div>
          {confirmItem.restorationClass === 'internet' && (
            <div className="text-[11.5px] text-[var(--warn)]">{INTERNET_RESTORE_WARNING}</div>
          )}
          {confirmItem.restorationClass === 'manual' && confirmItem.reinstallGuide && (
            <div className="text-[var(--text-secondary)]">Guia manual: {confirmItem.reinstallGuide}</div>
          )}
          <div className="flex items-center gap-2">
            <Button size="sm" variant="danger" onClick={() => void handleRemoveSingle()}>
              Confirmar remoção
            </Button>
            <Button size="sm" variant="secondary" onClick={() => setConfirmItem(null)}>
              Cancelar
            </Button>
          </div>
        </Panel>
      )}

      {confirmElevated && (
        <Panel className="border-[var(--danger)] space-y-2 text-[12.5px]">
          <div className="font-semibold text-[var(--danger)]">
            Confirmar operação elevada (Administrador — DISM): {confirmElevated.displayName}
          </div>
          <ChangeNote restorationClass={confirmElevated.restorationClass} />
          <div className="text-[11px] text-[var(--text-secondary)] space-y-0.5 mono-num break-all">
            <div>Escopo: {SCOPE_LABELS[confirmElevated.scope]}</div>
            <div>Alvo exato: {confirmElevated.packageFullName ?? confirmElevated.systemIdentifier}</div>
          </div>
          {confirmElevated.dependenciesNote && (
            <div className="text-[var(--warn)]">Atenção: {confirmElevated.dependenciesNote}</div>
          )}
          <div className="text-[var(--text-secondary)]">
            Um snapshot de restauração é gravado antes da execução via DISM (pode exigir reinicialização).{' '}
            {confirmElevated.restorationRecipe.summary}
          </div>
          {confirmElevated.restorationClass === 'internet' && (
            <div className="text-[11.5px] text-[var(--warn)]">{INTERNET_RESTORE_WARNING}</div>
          )}
          {confirmElevated.restorationClass === 'manual' && confirmElevated.reinstallGuide && (
            <div className="text-[var(--text-secondary)]">Guia manual: {confirmElevated.reinstallGuide}</div>
          )}
          <div className="flex items-center gap-2">
            <Button
              size="sm"
              variant="danger"
              loading={removingElevated}
              onClick={() => void handleRemoveElevated()}
            >
              Confirmar remoção elevada
            </Button>
            <Button
              size="sm"
              variant="secondary"
              disabled={removingElevated}
              onClick={() => setConfirmElevated(null)}
            >
              Cancelar
            </Button>
          </div>
        </Panel>
      )}

      <Panel padded={false}>
        {filtered.length === 0 ? (
          <div className="p-4">
            <EmptyState
              icon={<Package className="w-5 h-5" />}
              title={loading ? 'Consultando inventário de debloat…' : 'Nenhum item encontrado para os filtros ativos'}
              description="Limpe os filtros para visualizar todos os pacotes e recursos detectados."
              actionLabel={loading ? undefined : 'Limpar filtros'}
              onAction={
                loading
                  ? undefined
                  : () => {
                      setSearch('');
                      setCategoryFilter('all');
                      setScopeFilter('all');
                      setStatusFilter('all');
                    }
              }
            />
          </div>
        ) : (
          <List ariaLabel="Itens de debloat" className="border-0">
            {filtered.slice(0, 250).map((item) => {
              const st = STATUS_META[item.status];
              const isSelected = item.removableNow && selectedIds.has(item.id);
              const badges: AppCardBadge[] = [
                { label: st.label, tone: st.tone },
                { label: CATEGORY_LABELS[item.category], tone: 'neutral' },
                ...(item.requiresIndividualAction && !item.protected
                  ? [{ label: 'Ação individual', tone: 'moderate' as const }]
                  : [])
              ];

              return (
                <AppListItemCard
                  key={item.id}
                  iconAppId={item.iconAppId}
                  hasIconCandidate={item.hasIconCandidate}
                  displayName={item.displayName}
                  packageName={item.systemIdentifier}
                  packageType={SCOPE_LABELS[item.scope]}
                  originLabel={item.installOrigin}
                  codeId={item.packageFamilyName ?? item.packageFullName ?? item.systemIdentifier}
                  versionLabel={textOrUnavailable(item.version)}
                  highlighted={isSelected}
                  muted={item.status === 'absent' || item.status === 'deprecated'}
                  badges={badges}
                  changeNote={
                    !item.protected ? <ChangeNote restorationClass={item.restorationClass} /> : undefined
                  }
                  leading={
                    item.removableNow ? (
                      <Checkbox
                        label=""
                        aria-label={`Selecionar ${item.displayName} para remoção`}
                        disabled={Boolean(queue?.running)}
                        checked={isSelected}
                        onChange={() => toggleSelect(item)}
                      />
                    ) : undefined
                  }
                  details={[
                    { label: 'Escopo', value: SCOPE_LABELS[item.scope] },
                    { label: 'Classe de restauração', value: RESTORATION_CLASS_LABELS[item.restorationClass] },
                    { label: 'Como restaura', value: item.restorationRecipe.summary },
                    {
                      label: 'Comando de restauração',
                      value: item.restorationRecipe.commandPreview,
                      mono: true,
                      copyable: true
                    },
                    { label: 'Publicador', value: item.publisher ?? 'Não identificado' },
                    { label: 'Certificado do publicador', value: item.publisherCertificate, mono: true, copyable: true },
                    { label: 'Identidade completa', value: item.packageFullName, mono: true, copyable: true },
                    { label: 'PackageFamilyName', value: item.packageFamilyName, mono: true, copyable: true },
                    { label: 'Proteção', value: item.protectedReason },
                    { label: 'Dependências / cuidados', value: item.dependenciesNote },
                    { label: 'Alternativa recomendada', value: item.alternativeAction },
                    { label: 'Situação atual', value: item.statusDetail },
                    { label: 'Reinstalação', value: item.reinstallGuide }
                  ]}
                  actions={
                    item.removableNow ? (
                      <Button
                        size="sm"
                        variant="danger"
                        disabled={Boolean(queue?.running)}
                        icon={<Trash2 className="w-3.5 h-3.5" />}
                        onClick={() => setConfirmItem(item)}
                      >
                        Remover pacote
                      </Button>
                    ) : item.elevatedRemovable ? (
                      <Button
                        size="sm"
                        variant="danger"
                        disabled={Boolean(queue?.running) || removingElevated}
                        icon={<Trash2 className="w-3.5 h-3.5" />}
                        onClick={() => setConfirmElevated(item)}
                      >
                        Remover (Admin)
                      </Button>
                    ) : undefined
                  }
                />
              );
            })}
          </List>
        )}
      </Panel>
    </div>
  );
}
