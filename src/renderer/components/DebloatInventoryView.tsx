import { useEffect, useMemo, useRef, useState } from 'react';
import {
  CheckCircle2,
  CheckSquare,
  Info,
  Loader2,
  RefreshCw,
  ShieldAlert,
  Sparkles,
  Square,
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
  DebloatScope
} from '@shared/types/management';
import { AppListItemCard, type AppCardBadge } from './AppListItemCard';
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

const STATUS_META: Record<DebloatItemStatus, { label: string; color: string; bg?: string }> = {
  present: { label: 'Presente', color: 'var(--ok)', bg: 'rgba(52,211,153,0.14)' },
  protected: { label: 'Protegido', color: 'var(--accent)', bg: 'var(--accent-soft)' },
  absent: { label: 'Ausente', color: 'var(--text-muted)', bg: 'var(--bg-elevated)' },
  'requires-admin': { label: 'Requer Admin', color: 'var(--warn)', bg: 'rgba(245,165,36,0.14)' },
  deprecated: { label: 'Descontinuado', color: 'var(--text-muted)', bg: 'var(--bg-elevated)' }
};

const QUEUE_STATUS_META: Record<DebloatBatchItemStatus, { label: string; color: string }> = {
  queued: { label: 'Na fila', color: 'var(--text-secondary)' },
  removing: { label: 'Removendo…', color: 'var(--accent)' },
  removed: { label: 'Removido', color: 'var(--ok)' },
  'blocked-protected': { label: 'Bloqueado (protegido)', color: 'var(--accent)' },
  failed: { label: 'Falhou', color: 'var(--danger)' },
  'not-started': { label: 'Não iniciado', color: 'var(--text-muted)' }
};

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
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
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
      `Preset "Apps promocionais" selecionou ${promotionalCandidates.length} aplicativo(s) do usuário atual para revisão. Nenhuma remoção foi iniciada.`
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
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setStartingBatch(false);
    }
  };

  const handleStopAfterCurrent = async () => {
    try {
      const st = await window.coreshift.management.stopDebloatBatchAfterCurrent();
      setQueue(st);
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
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
      setError(err instanceof Error ? err.message : String(err));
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
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setRemovingElevated(false);
    }
  };

  return (
    <div className="space-y-4 max-w-[1440px] mx-auto">
      {/* Cabeçalho informativo e presets revisáveis */}
      <div className="card p-3.5 text-xs space-y-2.5">
        <div className="flex items-center justify-between flex-wrap gap-2">
          <div className="flex items-center gap-2">
            <Info className="w-4 h-4 text-[var(--accent)] shrink-0" />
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

        {/* Barra de presets revisáveis e ação em lote */}
        <div className="flex items-center justify-between flex-wrap gap-2 pt-1 border-t border-[var(--border-subtle)]">
          <div className="flex items-center gap-2 flex-wrap">
            <button
              type="button"
              disabled={Boolean(queue?.running) || loading}
              onClick={applyPromotionalPreset}
              className="cs-focus-ring inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-elevated)] hover:border-[var(--accent)] text-[var(--text-primary)] cursor-pointer disabled:opacity-40"
              title="Apenas seleciona apps promocionais opcionais do usuário atual para revisão; não executa automaticamente"
            >
              <Sparkles className="w-3.5 h-3.5 text-[var(--accent)]" />
              Preset: Apps promocionais ({promotionalCandidates.length})
            </button>

            {selectedItems.length > 0 && (
              <button
                type="button"
                disabled={Boolean(queue?.running)}
                onClick={clearSelection}
                className="cs-focus-ring inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-elevated)] text-[var(--text-secondary)] cursor-pointer disabled:opacity-40"
              >
                <SquareSlash className="w-3.5 h-3.5" />
                Limpar seleção
              </button>
            )}
          </div>

          <button
            type="button"
            disabled={selectedItems.length === 0 || Boolean(queue?.running)}
            onClick={() => setReviewingBatch((v) => !v)}
            className="cs-focus-ring inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg font-medium cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed"
            style={{
              backgroundColor: selectedItems.length > 0 ? 'var(--danger)' : 'var(--bg-elevated)',
              color: selectedItems.length > 0 ? '#ffffff' : 'var(--text-muted)'
            }}
          >
            <Trash2 className="w-3.5 h-3.5" />
            Revisar remoção ({selectedItems.length})
          </button>
        </div>

        {report && !report.isAdmin && report.accessNotes.length > 0 && (
          <div className="flex items-start gap-2 px-3 py-2 rounded-lg bg-[var(--bg-elevated)] border border-[var(--warn)]/40 text-[11px] text-[var(--text-secondary)]">
            <ShieldAlert className="w-3.5 h-3.5 text-[var(--warn)] shrink-0 mt-0.5" />
            <span>
              Executando como usuário comum: pacotes Appx do usuário atual foram lidos normalmente. Para consultar
              pacotes provisionados, Recursos Opcionais e Capabilities, execute o CoreShift como Administrador.
            </span>
          </div>
        )}
      </div>

      {/* Prévia obrigatória antes de confirmar remoção seletiva */}
      {reviewingBatch && selectedItems.length > 0 && (
        <div className="card p-4 border-[var(--warn)]/60 space-y-3 text-xs">
          <div className="flex items-center justify-between flex-wrap gap-2">
            <div>
              <div className="font-semibold text-sm text-[var(--warn)]">
                Prévia de remoção seletiva ({selectedItems.length} pacote(s) do usuário atual)
              </div>
              <p className="text-[11px] text-[var(--text-secondary)] mt-0.5">
                Efeito: remove cada pacote Appx/MSIX apenas do usuário atual (sem elevação e sem reinício). Remoções de
                software não são revertidas por snapshot de Registro; confira o método oficial de reinstalação abaixo.
              </p>
            </div>
            <div className="flex items-center gap-2">
              <button
                type="button"
                disabled={startingBatch}
                onClick={() => void handleStartBatch()}
                className="cs-focus-ring inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[var(--danger)] text-white font-medium cursor-pointer disabled:opacity-50"
              >
                {startingBatch ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Trash2 className="w-3.5 h-3.5" />}
                Confirmar remoção ({selectedItems.length})
              </button>
              <button
                type="button"
                onClick={() => setReviewingBatch(false)}
                className="cs-focus-ring px-3 py-1.5 rounded-lg border border-[var(--border-subtle)] cursor-pointer"
              >
                Cancelar
              </button>
            </div>
          </div>

          <div className="space-y-1.5 max-h-72 overflow-y-auto pr-1">
            {selectedItems.map((item) => (
              <div
                key={item.id}
                className="p-2.5 rounded-lg bg-[var(--bg-elevated)] border border-[var(--border-subtle)] space-y-1"
              >
                <div className="flex items-center justify-between gap-2 flex-wrap">
                  <span className="font-semibold text-[var(--text-primary)]">{item.displayName}</span>
                  <span className="text-[10.5px] mono-num text-[var(--text-muted)]">{item.systemIdentifier}</span>
                </div>
                {item.packageFullName && (
                  <div className="text-[10.5px] mono-num text-[var(--text-muted)] break-all">
                    Identidade exata: {item.packageFullName}
                  </div>
                )}
                {item.dependenciesNote && (
                  <div className="text-[11px] text-[var(--warn)]">Atenção: {item.dependenciesNote}</div>
                )}
                <div className="text-[11px] text-[var(--text-secondary)]">
                  Reinstalação: {item.reinstallGuide ?? 'Consulte a Microsoft Store ou o fornecedor oficial.'}
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Relatório ao vivo da fila sequencial */}
      {queue && queue.items.length > 0 && (
        <div className="card p-3.5 space-y-2.5 text-xs">
          <div className="flex items-center justify-between flex-wrap gap-2">
            <div className="flex items-center gap-2 font-semibold">
              {queue.running ? (
                <Loader2 className="w-4 h-4 text-[var(--accent)] animate-spin" />
              ) : (
                <CheckCircle2 className="w-4 h-4 text-[var(--ok)]" />
              )}
              <span>
                {queue.running
                  ? queue.stopAfterCurrent
                    ? 'Parando após o pacote atual…'
                    : 'Executando remoção seletiva em sequência…'
                  : 'Relatório da última remoção seletiva'}
              </span>
            </div>

            {queue.running && !queue.stopAfterCurrent && (
              <button
                type="button"
                onClick={() => void handleStopAfterCurrent()}
                className="cs-focus-ring inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg border border-[var(--warn)] text-[var(--warn)] cursor-pointer"
              >
                <StopCircle className="w-3.5 h-3.5" />
                Parar após o item atual
              </button>
            )}
          </div>

          <div className="space-y-1.5">
            {queue.items.map((qi) => {
              const meta = QUEUE_STATUS_META[qi.status];
              return (
                <div
                  key={qi.packageFullName}
                  className="p-2.5 rounded-lg bg-[var(--bg-elevated)] border border-[var(--border-subtle)] flex items-start justify-between gap-3 flex-wrap"
                >
                  <div className="min-w-0 flex-1 space-y-0.5">
                    <div className="flex items-center gap-2 flex-wrap">
                      {qi.status === 'removed' && <CheckCircle2 className="w-3.5 h-3.5 text-[var(--ok)] shrink-0" />}
                      {qi.status === 'failed' && <XCircle className="w-3.5 h-3.5 text-[var(--danger)] shrink-0" />}
                      {qi.status === 'removing' && (
                        <Loader2 className="w-3.5 h-3.5 text-[var(--accent)] animate-spin shrink-0" />
                      )}
                      <span className="font-medium text-[var(--text-primary)]">{qi.displayName}</span>
                      <span className="text-[10.5px] mono-num text-[var(--text-muted)]">{qi.name}</span>
                    </div>
                    {qi.message && <div className="text-[11px] text-[var(--text-secondary)]">{qi.message}</div>}
                    {qi.status === 'removed' && qi.reinstallGuide && (
                      <div className="text-[11px] text-[var(--text-muted)]">Reinstalação: {qi.reinstallGuide}</div>
                    )}
                  </div>
                  <span className="text-[11px] font-medium shrink-0" style={{ color: meta.color }}>
                    {meta.label}
                  </span>
                </div>
              );
            })}
          </div>
        </div>
      )}

      {/* Filtros */}
      <div className="card p-3.5 flex items-center justify-between flex-wrap gap-2.5 text-xs">
        <div className="flex items-center gap-2 flex-wrap">
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Buscar nome, pacote, recurso ou publicador…"
            className="px-3 py-1.5 rounded-lg bg-[var(--bg-elevated)] border border-[var(--border-subtle)] outline-none focus:border-[var(--accent)] w-64"
          />

          <select
            aria-label="Filtrar por estado"
            value={statusFilter}
            onChange={(e) => setStatusFilter(e.target.value as 'all' | DebloatItemStatus)}
            className="px-2.5 py-1.5 rounded-lg bg-[var(--bg-elevated)] border border-[var(--border-subtle)]"
          >
            <option value="all">Todos os estados</option>
            <option value="present">Presentes ({report?.counts.present ?? 0})</option>
            <option value="protected">Protegidos ({report?.counts.protected ?? 0})</option>
            <option value="absent">Ausentes ({report?.counts.absent ?? 0})</option>
            <option value="requires-admin">Requer Admin ({report?.counts.requiresAdmin ?? 0})</option>
            <option value="deprecated">Descontinuados ({report?.counts.deprecated ?? 0})</option>
          </select>

          <select
            aria-label="Filtrar por escopo"
            value={scopeFilter}
            onChange={(e) => setScopeFilter(e.target.value as 'all' | DebloatScope)}
            className="px-2.5 py-1.5 rounded-lg bg-[var(--bg-elevated)] border border-[var(--border-subtle)]"
          >
            <option value="all">Todos os escopos</option>
            <option value="appx-user">Appx usuário ({report?.counts.byScope['appx-user'] ?? 0})</option>
            <option value="appx-provisioned">Provisionados ({report?.counts.byScope['appx-provisioned'] ?? 0})</option>
            <option value="win32">Win32 rastreados ({report?.counts.byScope.win32 ?? 0})</option>
            <option value="optional-feature">Recursos opcionais ({report?.counts.byScope['optional-feature'] ?? 0})</option>
            <option value="capability">Capabilities ({report?.counts.byScope.capability ?? 0})</option>
          </select>

          <select
            aria-label="Filtrar por categoria"
            value={categoryFilter}
            onChange={(e) => setCategoryFilter(e.target.value as 'all' | DebloatCategory)}
            className="px-2.5 py-1.5 rounded-lg bg-[var(--bg-elevated)] border border-[var(--border-subtle)]"
          >
            <option value="all">Todas as categorias</option>
            <option value="apps-utilities">Apps e utilitários</option>
            <option value="games-media">Jogos e mídia</option>
            <option value="productivity-sync">Produtividade e sincronização</option>
            <option value="optional-features">Recursos opcionais</option>
            <option value="accessibility-tools">Acessibilidade e ferramentas</option>
            <option value="system-protected">Sistema e protegidos</option>
            <option value="other">Outros instalados</option>
          </select>

          <span className="text-[var(--text-muted)] mono-num">{filtered.length} itens</span>
        </div>

        <button
          type="button"
          onClick={() => void load()}
          disabled={loading}
          className="cs-focus-ring inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-elevated)] cursor-pointer"
        >
          <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
          Atualizar
        </button>
      </div>

      {message && <div className="card p-3 text-xs text-[var(--ok)] selectable">{message}</div>}
      {error && <div className="card p-3 text-xs text-[var(--danger)] border-[var(--danger)]">{error}</div>}

      {confirmItem && (
        <div className="card p-3.5 border-[var(--warn)]/60 space-y-2 text-xs">
          <div className="font-semibold text-[var(--warn)]">
            Confirmar remoção do pacote (usuário atual): {confirmItem.displayName}
          </div>
          <div className="text-[11px] text-[var(--text-secondary)] space-y-0.5 mono-num break-all">
            <div>Pacote alvo: {confirmItem.systemIdentifier}</div>
            {confirmItem.packageFullName && <div>Identidade exata: {confirmItem.packageFullName}</div>}
          </div>
          {confirmItem.dependenciesNote && (
            <div className="text-[var(--warn)]">Atenção: {confirmItem.dependenciesNote}</div>
          )}
          {confirmItem.reinstallGuide && (
            <div className="text-[var(--text-secondary)]">Reinstalação: {confirmItem.reinstallGuide}</div>
          )}
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => void handleRemoveSingle()}
              className="cs-focus-ring px-3 py-1 rounded-lg bg-[var(--danger)] text-white font-medium cursor-pointer"
            >
              Confirmar remoção
            </button>
            <button
              type="button"
              onClick={() => setConfirmItem(null)}
              className="cs-focus-ring px-3 py-1 rounded-lg border border-[var(--border-subtle)] cursor-pointer"
            >
              Cancelar
            </button>
          </div>
        </div>
      )}

      {confirmElevated && (
        <div className="card p-3.5 border-[var(--danger)]/60 space-y-2 text-xs">
          <div className="font-semibold text-[var(--danger)]">
            Confirmar operação elevada (Administrador — DISM): {confirmElevated.displayName}
          </div>
          <div className="text-[11px] text-[var(--text-secondary)] space-y-0.5 mono-num break-all">
            <div>Escopo: {SCOPE_LABELS[confirmElevated.scope]}</div>
            <div>Alvo exato: {confirmElevated.packageFullName ?? confirmElevated.systemIdentifier}</div>
          </div>
          {confirmElevated.dependenciesNote && (
            <div className="text-[var(--warn)]">Atenção: {confirmElevated.dependenciesNote}</div>
          )}
          <div className="text-[var(--text-secondary)]">
            Esta ação individual usa DISM com privilégios de Administrador e pode exigir reinicialização do Windows.
            {confirmElevated.reinstallGuide ? ` Restauração: ${confirmElevated.reinstallGuide}` : ''}
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              disabled={removingElevated}
              onClick={() => void handleRemoveElevated()}
              className="cs-focus-ring inline-flex items-center gap-1.5 px-3 py-1 rounded-lg bg-[var(--danger)] text-white font-medium cursor-pointer disabled:opacity-50"
            >
              {removingElevated && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
              Confirmar remoção elevada
            </button>
            <button
              type="button"
              disabled={removingElevated}
              onClick={() => setConfirmElevated(null)}
              className="cs-focus-ring px-3 py-1 rounded-lg border border-[var(--border-subtle)] cursor-pointer"
            >
              Cancelar
            </button>
          </div>
        </div>
      )}

      <div className="space-y-2">
        {filtered.slice(0, 250).map((item) => {
          const st = STATUS_META[item.status];
          const isSelected = item.removableNow && selectedIds.has(item.id);
          const badges: AppCardBadge[] = [
            { label: st.label, color: st.color, bg: st.bg },
            { label: CATEGORY_LABELS[item.category], color: 'var(--text-secondary)' },
            ...(item.requiresIndividualAction && !item.protected
              ? [{ label: 'Ação individual', color: 'var(--warn)' }]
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
              leading={
                item.removableNow ? (
                  <button
                    type="button"
                    disabled={Boolean(queue?.running)}
                    aria-label={`Selecionar ${item.displayName} para remoção`}
                    onClick={() => toggleSelect(item)}
                    className="cs-focus-ring rounded text-[var(--text-secondary)] hover:text-[var(--accent)] cursor-pointer shrink-0 disabled:opacity-40"
                  >
                    {isSelected ? (
                      <CheckSquare className="w-4 h-4 text-[var(--accent)]" />
                    ) : (
                      <Square className="w-4 h-4" />
                    )}
                  </button>
                ) : undefined
              }
              details={[
                { label: 'Escopo', value: SCOPE_LABELS[item.scope] },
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
                  <button
                    type="button"
                    disabled={Boolean(queue?.running)}
                    onClick={() => setConfirmItem(item)}
                    className="cs-focus-ring inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-elevated)] hover:text-[var(--danger)] hover:border-[var(--danger)] cursor-pointer shrink-0 disabled:opacity-40"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                    Remover pacote
                  </button>
                ) : item.elevatedRemovable ? (
                  <button
                    type="button"
                    disabled={Boolean(queue?.running) || removingElevated}
                    onClick={() => setConfirmElevated(item)}
                    className="cs-focus-ring inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-[var(--warn)]/50 bg-[var(--bg-elevated)] text-[var(--warn)] hover:text-[var(--danger)] hover:border-[var(--danger)] cursor-pointer shrink-0 disabled:opacity-40"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                    Remover (Admin)
                  </button>
                ) : undefined
              }
            />
          );
        })}
      </div>
    </div>
  );
}
