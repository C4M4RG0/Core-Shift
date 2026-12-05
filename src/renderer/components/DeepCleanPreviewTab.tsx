import { useEffect, useState } from 'react';
import {
  AlertTriangle,
  Archive,
  CheckCircle2,
  CheckSquare,
  ChevronLeft,
  ChevronRight,
  Download,
  FolderSearch,
  Loader2,
  RotateCcw,
  ShieldCheck,
  Square,
  StopCircle,
  Trash2,
  XCircle
} from 'lucide-react';
import type {
  DeepCleanCategoryId,
  DeepCleanExecutionPlan,
  DeepCleanExecutionReport,
  DeepCleanQuarantineSummary,
  DeepCleanRisk,
  DeepCleanRule,
  DeepCleanScanMode,
  DeepCleanScanPageResult,
  DeepCleanScanSession,
  DeepCleanSessionStatus,
  ExternalCatalogStatus,
  WindowsOfficialActionId,
  WindowsOfficialDiagnostics
} from '@shared/types/deep-clean';
import { formatBytes } from '@renderer/lib/format';

const CATEGORY_LABELS: Record<DeepCleanCategoryId, string> = {
  'windows-temp': 'Temporários do Windows',
  'windows-diagnostics': 'Diagnósticos e relatórios',
  'windows-caches': 'Caches do sistema',
  'windows-update': 'Resíduos de atualização',
  browsers: 'Navegadores',
  'gpu-shaders': 'GPU e shaders',
  games: 'Jogos e launchers',
  'apps-dev': 'Apps e desenvolvimento',
  'external-catalog': 'Catálogo externo'
};

const RISK_META: Record<DeepCleanRisk, { label: string; color: string }> = {
  safe: { label: 'Seguro', color: 'var(--ok)' },
  moderate: { label: 'Moderado', color: 'var(--warn)' },
  advanced: { label: 'Avançado', color: 'var(--danger)' },
  protected: { label: 'Protegido', color: 'var(--accent)' }
};

const STATUS_META: Record<DeepCleanSessionStatus, { label: string; color: string; bg: string }> = {
  running: { label: 'Varrendo…', color: 'var(--accent)', bg: 'var(--accent-soft)' },
  completed: { label: 'Varredura completa', color: 'var(--ok)', bg: 'rgba(52,211,153,0.14)' },
  partial: { label: 'Varredura parcial', color: 'var(--warn)', bg: 'rgba(245,165,36,0.14)' },
  cancelled: { label: 'Cancelada', color: 'var(--text-muted)', bg: 'var(--bg-elevated)' },
  failed: { label: 'Falhou', color: 'var(--danger)', bg: 'rgba(244,63,94,0.14)' }
};

const PAGE_SIZE = 50;

export function DeepCleanPreviewTab() {
  const [catalogVersion, setCatalogVersion] = useState<string>('');
  const [rules, setRules] = useState<DeepCleanRule[]>([]);
  const [mode, setMode] = useState<DeepCleanScanMode>('quick');
  const [session, setSession] = useState<DeepCleanScanSession | null>(null);
  const [page, setPage] = useState<DeepCleanScanPageResult | null>(null);
  const [categoryFilter, setCategoryFilter] = useState<'all' | DeepCleanCategoryId>('all');
  const [riskFilter, setRiskFilter] = useState<'all' | DeepCleanRisk>('all');
  const [search, setSearch] = useState('');
  const [offset, setOffset] = useState(0);
  const [selectedCandidateIds, setSelectedCandidateIds] = useState<Set<string>>(new Set());

  // Etapa 3: plano imutável, execução e quarentena
  const [plan, setPlan] = useState<DeepCleanExecutionPlan | null>(null);
  const [useQuarantine, setUseQuarantine] = useState(true);
  const [confirmedIrreversible, setConfirmedIrreversible] = useState(false);
  const [execReport, setExecReport] = useState<DeepCleanExecutionReport | null>(null);
  const [quarantine, setQuarantine] = useState<DeepCleanQuarantineSummary | null>(null);
  const [showQuarantine, setShowQuarantine] = useState(false);
  const [winOfficial, setWinOfficial] = useState<WindowsOfficialDiagnostics | null>(null);
  const [showOfficial, setShowOfficial] = useState(false);
  const [confirmOfficialId, setConfirmOfficialId] = useState<WindowsOfficialActionId | null>(null);
  const [runningOfficial, setRunningOfficial] = useState(false);
  const [extCatalog, setExtCatalog] = useState<ExternalCatalogStatus | null>(null);
  const [customCategories, setCustomCategories] = useState<Set<DeepCleanCategoryId>>(
    new Set(['windows-temp', 'windows-caches', 'browsers'])
  );

  const [infoMsg, setInfoMsg] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const refreshQuarantine = async () => {
    try {
      setQuarantine(await window.coreshift.deepClean.listQuarantine());
    } catch {
      // ignora
    }
  };

  useEffect(() => {
    void window.coreshift.deepClean
      .getCatalog()
      .then((c) => {
        setCatalogVersion(c.version);
        setRules(c.rules);
      })
      .catch((err) => setError(err instanceof Error ? err.message : String(err)));

    void refreshQuarantine();
    void window.coreshift.deepClean
      .getWindowsOfficialStatus()
      .then(setWinOfficial)
      .catch(() => {});
    void window.coreshift.deepClean
      .getExternalCatalogStatus()
      .then(setExtCatalog)
      .catch(() => {});

    const unsubScan = window.coreshift.deepClean.onScanProgress((st) => setSession(st));
    const unsubExec = window.coreshift.deepClean.onExecProgress((rep) => {
      setExecReport(rep);
      if (!rep.running) {
        void refreshQuarantine();
    void window.coreshift.deepClean
      .getWindowsOfficialStatus()
      .then(setWinOfficial)
      .catch(() => {});
    void window.coreshift.deepClean
      .getExternalCatalogStatus()
      .then(setExtCatalog)
      .catch(() => {});
      }
    });
    return () => {
      unsubScan();
      unsubExec();
    };
  }, []);

  useEffect(() => {
    if (!session || session.status === 'running') return;
    void window.coreshift.deepClean
      .getPage({
        sessionId: session.sessionId,
        category: categoryFilter === 'all' ? undefined : categoryFilter,
        risk: riskFilter === 'all' ? undefined : riskFilter,
        search: search.trim() || undefined,
        offset,
        limit: PAGE_SIZE
      })
      .then(setPage)
      .catch((err) => setError(err instanceof Error ? err.message : String(err)));
  }, [session?.sessionId, session?.status, categoryFilter, riskFilter, search, offset]);

  const handleStartScan = async () => {
    setError(null);
    setInfoMsg(null);
    setPage(null);
    setPlan(null);
    setExecReport(null);
    setOffset(0);
    setSelectedCandidateIds(new Set());
    try {
      const ruleIds =
        mode === 'custom'
          ? rules.filter((r) => customCategories.has(r.category)).map((r) => r.id)
          : undefined;
      setSession(await window.coreshift.deepClean.startScan({ mode, ruleIds }));
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    }
  };

  const handleCancelScan = async () => {
    if (!session) return;
    try {
      const st = await window.coreshift.deepClean.cancelScan(session.sessionId);
      if (st) setSession(st);
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    }
  };

  const handleExport = async () => {
    if (!session) return;
    setError(null);
    setInfoMsg(null);
    try {
      const res = await window.coreshift.deepClean.exportPreview(session.sessionId);
      if (res.saved && res.path) {
        setInfoMsg(`Prévia sanitizada salva em ${res.path} (${res.candidateCount} candidatos).`);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    }
  };

  const handleCreatePlan = async () => {
    if (!session || selectedCandidateIds.size === 0) return;
    setError(null);
    setInfoMsg(null);
    setConfirmedIrreversible(false);
    try {
      const created = await window.coreshift.deepClean.createPlan(
        session.sessionId,
        Array.from(selectedCandidateIds)
      );
      setPlan(created);
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    }
  };

  const handleExecutePlan = async () => {
    if (!plan) return;
    setError(null);
    setInfoMsg(null);
    try {
      const rep = await window.coreshift.deepClean.executePlan(plan.planId, {
        useQuarantine,
        confirmedIrreversible: useQuarantine ? false : confirmedIrreversible
      });
      setExecReport(rep);
      setPlan(null);
      setSelectedCandidateIds(new Set());
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    }
  };

  const handleStopPlan = async () => {
    if (!execReport) return;
    try {
      const rep = await window.coreshift.deepClean.stopPlanAfterCurrent(execReport.planId);
      if (rep) setExecReport(rep);
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    }
  };

  const handleRestore = async (id: string) => {
    setError(null);
    setInfoMsg(null);
    try {
      const res = await window.coreshift.deepClean.restoreQuarantineItem(id, false);
      if (res.conflict) {
        setError(res.message);
      } else if (res.restored) {
        setInfoMsg(res.message);
        await refreshQuarantine();
      } else {
        setError(res.message);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    }
  };

  const handlePurge = async (id: string) => {
    setError(null);
    setInfoMsg(null);
    try {
      const res = await window.coreshift.deepClean.purgeQuarantineItem(id);
      if (res.purged) {
        setInfoMsg(`Item expurgado da quarentena (${formatBytes(res.freedBytes)} liberados).`);
        await refreshQuarantine();
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    }
  };

  const handleRunOfficial = async (actionId: WindowsOfficialActionId) => {
    setRunningOfficial(true);
    setError(null);
    setInfoMsg(null);
    try {
      const res = await window.coreshift.deepClean.runWindowsOfficialAction(actionId);
      setConfirmOfficialId(null);
      if (res.ok) setInfoMsg(res.summary);
      else setError(res.summary);
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setRunningOfficial(false);
    }
  };

  const toggleCandidate = (candidateId: string) => {
    setPlan(null);
    setSelectedCandidateIds((prev) => {
      const next = new Set(prev);
      if (next.has(candidateId)) next.delete(candidateId);
      else next.add(candidateId);
      return next;
    });
  };

  const togglePageAll = () => {
    setPlan(null);
    const ids = (page?.items ?? []).map((i) => i.candidateId);
    if (ids.length === 0) return;
    const allSelected = ids.every((id) => selectedCandidateIds.has(id));
    setSelectedCandidateIds((prev) => {
      const next = new Set(prev);
      for (const id of ids) {
        if (allSelected) next.delete(id);
        else next.add(id);
      }
      return next;
    });
  };

  const stMeta = session ? STATUS_META[session.status] : null;
  const divergesSize = session && session.totalLogicalBytes !== session.totalEstimatedReclaimableBytes;

  return (
    <div className="space-y-4">
      {/* Cabeçalho e controles principais */}
      <div className="card p-4 space-y-3 text-xs">
        <div className="flex items-center justify-between flex-wrap gap-3">
          <div className="space-y-0.5">
            <div className="font-semibold text-sm flex items-center gap-2">
              <FolderSearch className="w-4 h-4 text-[var(--accent)]" />
              Deep Clean — Varredura, Plano Imutável e Quarentena (catálogo v{catalogVersion || '1.0.0'})
            </div>
            <p className="text-[var(--text-secondary)]">
              {rules.length} regra(s) declarativas com revalidação anti-TOCTOU, plano imutável por ID e quarentena com
              restauração sem sobrescrever conflitos.
            </p>
          </div>

          <div className="flex items-center gap-2 flex-wrap">
            <select
              aria-label="Modo de varredura"
              value={mode}
              disabled={session?.status === 'running' || Boolean(execReport?.running)}
              onChange={(e) => setMode(e.target.value as DeepCleanScanMode)}
              className="px-2.5 py-1.5 rounded-lg bg-[var(--bg-elevated)] border border-[var(--border-subtle)]"
            >
              <option value="quick">Limpeza rápida (regras seguras)</option>
              <option value="deep">Limpeza profunda (todas as regras)</option>
              <option value="custom">Personalizada (escolher categorias)</option>
            </select>

            {session?.status === 'running' ? (
              <button
                type="button"
                onClick={() => void handleCancelScan()}
                className="cs-focus-ring inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-[var(--warn)] text-[var(--warn)] cursor-pointer"
              >
                <StopCircle className="w-3.5 h-3.5" />
                Cancelar varredura
              </button>
            ) : (
              <button
                type="button"
                disabled={Boolean(execReport?.running)}
                onClick={() => void handleStartScan()}
                className="cs-focus-ring inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg font-medium text-[#061210] cursor-pointer disabled:opacity-40"
                style={{ backgroundColor: 'var(--accent)' }}
              >
                <FolderSearch className="w-3.5 h-3.5" />
                Iniciar varredura
              </button>
            )}

            <button
              type="button"
              onClick={() => setShowQuarantine((v) => !v)}
              className="cs-focus-ring inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-elevated)] cursor-pointer mono-num"
            >
              <Archive className="w-3.5 h-3.5 text-[var(--accent)]" />
              Quarentena ({quarantine?.activeCount ?? 0} • {formatBytes(quarantine?.occupiedBytes ?? 0)})
            </button>

            <button
              type="button"
              onClick={() => setShowOfficial((v) => !v)}
              className="cs-focus-ring inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-elevated)] cursor-pointer"
            >
              <ShieldCheck className="w-3.5 h-3.5 text-[var(--accent)]" />
              Ações oficiais Windows
            </button>

            {session && session.status !== 'running' && (
              <button
                type="button"
                onClick={() => void handleExport()}
                className="cs-focus-ring inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-elevated)] cursor-pointer"
              >
                <Download className="w-3.5 h-3.5" />
                Exportar prévia
              </button>
            )}
          </div>
        </div>

        {/* Seleção de categorias e catálogo externo no modo Personalizada */}
        {mode === 'custom' && (
          <div className="pt-2.5 border-t border-[var(--border-subtle)] space-y-2.5">
            <div className="flex items-center gap-2 flex-wrap">
              {(Object.keys(CATEGORY_LABELS) as DeepCleanCategoryId[]).map((cat) => {
                const active = customCategories.has(cat);
                return (
                  <button
                    key={cat}
                    type="button"
                    onClick={() =>
                      setCustomCategories((prev) => {
                        const next = new Set(prev);
                        if (next.has(cat)) next.delete(cat);
                        else next.add(cat);
                        return next;
                      })
                    }
                    className="cs-focus-ring px-2.5 py-1 rounded-lg border text-[11px] cursor-pointer"
                    style={{
                      borderColor: active ? 'var(--accent)' : 'var(--border-subtle)',
                      backgroundColor: active ? 'var(--accent-soft)' : 'var(--bg-elevated)'
                    }}
                  >
                    {CATEGORY_LABELS[cat]}
                  </button>
                );
              })}
            </div>

            <div className="flex items-center justify-between flex-wrap gap-2 text-[11px] text-[var(--text-secondary)]">
              <span>
                Catálogo externo (Winapp2 .ini):{' '}
                {extCatalog?.installed
                  ? `${extCatalog.sourceLabel} (${extCatalog.acceptedCount} aceitas, ${extCatalog.rejectedCount} rejeitadas) — ${extCatalog.enabled ? 'Ativo' : 'Inativo'}`
                  : 'Nenhum importado'}
              </span>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={async () => {
                    try {
                      const res = await window.coreshift.deepClean.importExternalCatalog();
                      setExtCatalog(res.status);
                      if (res.imported) {
                        setInfoMsg(
                          `Catálogo ${res.status.sourceLabel} importado como inativo (${res.status.acceptedCount} regras aceitas).`
                        );
                      }
                    } catch (err) {
                      setError(err instanceof Error ? err.message : String(err));
                    }
                  }}
                  className="cs-focus-ring px-2.5 py-1 rounded border border-[var(--border-subtle)] bg-[var(--bg-elevated)] cursor-pointer"
                >
                  Importar .ini…
                </button>
                {extCatalog?.installed && (
                  <button
                    type="button"
                    onClick={async () => {
                      try {
                        const st = await window.coreshift.deepClean.toggleExternalCatalog(!extCatalog.enabled);
                        setExtCatalog(st);
                        const cat = await window.coreshift.deepClean.getCatalog();
                        setRules(cat.rules);
                      } catch (err) {
                        setError(err instanceof Error ? err.message : String(err));
                      }
                    }}
                    className="cs-focus-ring px-2.5 py-1 rounded border border-[var(--accent)]/60 bg-[var(--bg-elevated)] text-[var(--accent)] cursor-pointer"
                  >
                    {extCatalog.enabled ? 'Desativar externo' : 'Ativar externo'}
                  </button>
                )}
              </div>
            </div>
          </div>
        )}
      </div>

      {error && <div className="card p-3 text-xs text-[var(--danger)] border-[var(--danger)]">{error}</div>}
      {infoMsg && <div className="card p-3 text-xs text-[var(--ok)] selectable">{infoMsg}</div>}

      {/* Painel de Ações Oficiais do Windows (Rodada 4.1) */}
      {showOfficial && winOfficial && (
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
                        onClick={() => void handleRunOfficial(act.id)}
                        className="cs-focus-ring px-2.5 py-1 rounded-lg bg-[var(--danger)] text-white font-medium cursor-pointer disabled:opacity-50"
                      >
                        {runningOfficial ? 'Executando…' : 'Confirmar ação irreversível'}
                      </button>
                      <button
                        type="button"
                        disabled={runningOfficial}
                        onClick={() => setConfirmOfficialId(null)}
                        className="cs-focus-ring px-2.5 py-1 rounded-lg border border-[var(--border-subtle)] cursor-pointer"
                      >
                        Cancelar
                      </button>
                    </div>
                  ) : (
                    <button
                      type="button"
                      disabled={runningOfficial}
                      onClick={() => setConfirmOfficialId(act.id)}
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
      )}

      {/* Painel de Quarentena e Restauração */}
      {showQuarantine && quarantine && (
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
                      onClick={() => void handleRestore(qi.id)}
                      className="cs-focus-ring inline-flex items-center gap-1 px-2.5 py-1 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)] hover:border-[var(--ok)] text-[var(--ok)] cursor-pointer"
                    >
                      <RotateCcw className="w-3 h-3" />
                      Restaurar
                    </button>
                    <button
                      type="button"
                      onClick={() => void handlePurge(qi.id)}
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
      )}

      {/* Plano imutável pronto para confirmação */}
      {plan && (
        <div className="card p-4 border-[var(--warn)]/60 space-y-3 text-xs">
          <div className="flex items-center justify-between flex-wrap gap-2">
            <div>
              <div className="font-semibold text-sm text-[var(--warn)] flex items-center gap-2">
                <ShieldCheck className="w-4 h-4" />
                Plano imutável pronto ({plan.itemCount} arquivo(s) • {formatBytes(plan.totalEstimatedReclaimableBytes)})
              </div>
              <p className="text-[11px] text-[var(--text-secondary)] mt-0.5">
                Cada arquivo será revalidado (cadeia sem symlinks + identidade dev/ino/tamanho/mtime) imediatamente
                antes de agir. Itens alterados ou em uso serão ignorados com segurança.
              </p>
            </div>
          </div>

          <div className="flex items-center gap-4 flex-wrap">
            <label className="inline-flex items-center gap-2 cursor-pointer">
              <input
                type="radio"
                name="dc-exec-mode"
                checked={useQuarantine}
                onChange={() => {
                  setUseQuarantine(true);
                  setConfirmedIrreversible(false);
                }}
              />
              <span>
                <strong>Mover para Quarentena</strong> (recuperável por 14 dias; espaço ocupado até expurgar)
              </span>
            </label>

            <label className="inline-flex items-center gap-2 cursor-pointer">
              <input
                type="radio"
                name="dc-exec-mode"
                checked={!useQuarantine}
                onChange={() => setUseQuarantine(false)}
              />
              <span className="text-[var(--danger)]">
                <strong>Exclusão permanente</strong> (libera espaço imediato; irreversível)
              </span>
            </label>
          </div>

          {!useQuarantine && (
            <label className="flex items-center gap-2 p-2.5 rounded-lg bg-[var(--bg-elevated)] border border-[var(--danger)]/40 text-[var(--danger)] cursor-pointer">
              <input
                type="checkbox"
                checked={confirmedIrreversible}
                onChange={(e) => setConfirmedIrreversible(e.target.checked)}
              />
              <span>Confirmo separadamente que a exclusão permanente dos {plan.itemCount} arquivo(s) é irreversível.</span>
            </label>
          )}

          <div className="flex items-center gap-2">
            <button
              type="button"
              disabled={!useQuarantine && !confirmedIrreversible}
              onClick={() => void handleExecutePlan()}
              className="cs-focus-ring inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg font-medium text-white cursor-pointer disabled:opacity-40"
              style={{ backgroundColor: useQuarantine ? 'var(--accent)' : 'var(--danger)', color: useQuarantine ? '#061210' : '#fff' }}
            >
              {useQuarantine ? 'Executar com Quarentena' : 'Confirmar exclusão permanente'}
            </button>
            <button
              type="button"
              onClick={() => setPlan(null)}
              className="cs-focus-ring px-3 py-1.5 rounded-lg border border-[var(--border-subtle)] cursor-pointer"
            >
              Cancelar plano
            </button>
          </div>
        </div>
      )}

      {/* Relatório ao vivo de execução */}
      {execReport && (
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
                onClick={() => void handleStopPlan()}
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
      )}

      {/* Resumo da sessão de varredura */}
      {session && stMeta && (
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

          {session.categories.length > 0 && (
            <div className="flex items-center gap-2 flex-wrap pt-1">
              <button
                type="button"
                onClick={() => {
                  setCategoryFilter('all');
                  setOffset(0);
                }}
                className="cs-focus-ring px-2.5 py-1 rounded-lg border text-[11px] cursor-pointer"
                style={{
                  borderColor: categoryFilter === 'all' ? 'var(--accent)' : 'var(--border-subtle)',
                  backgroundColor: categoryFilter === 'all' ? 'var(--accent-soft)' : 'var(--bg-elevated)'
                }}
              >
                Todas ({session.matchedCandidates})
              </button>
              {session.categories.map((cat) => (
                <button
                  key={cat.category}
                  type="button"
                  onClick={() => {
                    setCategoryFilter(cat.category);
                    setOffset(0);
                  }}
                  className="cs-focus-ring px-2.5 py-1 rounded-lg border text-[11px] cursor-pointer mono-num"
                  style={{
                    borderColor: categoryFilter === cat.category ? 'var(--accent)' : 'var(--border-subtle)',
                    backgroundColor: categoryFilter === cat.category ? 'var(--accent-soft)' : 'var(--bg-elevated)'
                  }}
                >
                  {CATEGORY_LABELS[cat.category]} ({cat.candidateCount} • {formatBytes(cat.estimatedReclaimableBytes)})
                </button>
              ))}
            </div>
          )}
        </div>
      )}

      {/* Prévia paginada por arquivo + botão Criar plano imutável */}
      {session && session.status !== 'running' && (
        <div className="card p-4 space-y-3 text-xs">
          <div className="flex items-center justify-between flex-wrap gap-2">
            <div className="flex items-center gap-2 flex-wrap">
              <input
                type="text"
                value={search}
                onChange={(e) => {
                  setSearch(e.target.value);
                  setOffset(0);
                }}
                placeholder="Filtrar arquivo, caminho ou regra…"
                className="px-3 py-1.5 rounded-lg bg-[var(--bg-elevated)] border border-[var(--border-subtle)] outline-none focus:border-[var(--accent)] w-60"
              />
              <select
                aria-label="Filtrar por risco"
                value={riskFilter}
                onChange={(e) => {
                  setRiskFilter(e.target.value as 'all' | DeepCleanRisk);
                  setOffset(0);
                }}
                className="px-2.5 py-1.5 rounded-lg bg-[var(--bg-elevated)] border border-[var(--border-subtle)]"
              >
                <option value="all">Todos os riscos</option>
                <option value="safe">Seguro</option>
                <option value="moderate">Moderado</option>
                <option value="advanced">Avançado</option>
              </select>
              <span className="text-[var(--text-muted)] mono-num">{page?.total ?? 0} candidato(s)</span>
            </div>

            <div className="flex items-center gap-2 flex-wrap">
              <button
                type="button"
                disabled={selectedCandidateIds.size === 0 || Boolean(execReport?.running)}
                onClick={() => void handleCreatePlan()}
                className="cs-focus-ring inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg font-medium cursor-pointer disabled:opacity-40"
                style={{
                  backgroundColor: selectedCandidateIds.size > 0 ? 'var(--accent)' : 'var(--bg-elevated)',
                  color: selectedCandidateIds.size > 0 ? '#061210' : 'var(--text-muted)'
                }}
              >
                <ShieldCheck className="w-3.5 h-3.5" />
                Criar plano imutável ({selectedCandidateIds.size})
              </button>

              {page && page.total > PAGE_SIZE && (
                <div className="flex items-center gap-1.5 mono-num text-[11px]">
                  <button
                    type="button"
                    disabled={offset === 0}
                    onClick={() => setOffset(Math.max(0, offset - PAGE_SIZE))}
                    className="cs-focus-ring p-1 rounded border border-[var(--border-subtle)] disabled:opacity-35 cursor-pointer"
                    aria-label="Página anterior"
                  >
                    <ChevronLeft className="w-3.5 h-3.5" />
                  </button>
                  <span>
                    {offset + 1}–{Math.min(offset + PAGE_SIZE, page.total)} de {page.total}
                  </span>
                  <button
                    type="button"
                    disabled={offset + PAGE_SIZE >= page.total}
                    onClick={() => setOffset(offset + PAGE_SIZE)}
                    className="cs-focus-ring p-1 rounded border border-[var(--border-subtle)] disabled:opacity-35 cursor-pointer"
                    aria-label="Próxima página"
                  >
                    <ChevronRight className="w-3.5 h-3.5" />
                  </button>
                </div>
              )}
            </div>
          </div>

          {page && page.items.length > 0 ? (
            <div className="space-y-1.5">
              <div className="flex items-center gap-2 px-2 py-1 text-[11px] text-[var(--text-muted)]">
                <button
                  type="button"
                  onClick={togglePageAll}
                  className="cs-focus-ring inline-flex items-center gap-1.5 cursor-pointer hover:text-[var(--text-primary)]"
                >
                  {page.items.every((i) => selectedCandidateIds.has(i.candidateId)) ? (
                    <CheckSquare className="w-3.5 h-3.5 text-[var(--accent)]" />
                  ) : (
                    <Square className="w-3.5 h-3.5" />
                  )}
                  Selecionar página atual
                </button>
              </div>

              {page.items.map((c) => {
                const isSel = selectedCandidateIds.has(c.candidateId);
                const rMeta = RISK_META[c.risk];
                return (
                  <div
                    key={c.candidateId}
                    className="p-2.5 rounded-lg bg-[var(--bg-elevated)] border border-[var(--border-subtle)] flex items-start justify-between gap-3"
                  >
                    <div className="flex items-start gap-2.5 min-w-0 flex-1">
                      <button
                        type="button"
                        aria-label={`Selecionar ${c.fileName}`}
                        onClick={() => toggleCandidate(c.candidateId)}
                        className="mt-0.5 cursor-pointer text-[var(--text-secondary)] hover:text-[var(--accent)] shrink-0"
                      >
                        {isSel ? (
                          <CheckSquare className="w-3.5 h-3.5 text-[var(--accent)]" />
                        ) : (
                          <Square className="w-3.5 h-3.5" />
                        )}
                      </button>
                      <div className="min-w-0 flex-1 space-y-0.5">
                        <div className="flex items-center gap-2 flex-wrap">
                          <span className="font-medium text-[var(--text-primary)] break-all">{c.fileName}</span>
                          <span
                            className="text-[10.5px] px-1.5 py-0.5 rounded bg-[var(--bg-surface)]"
                            style={{ color: rMeta.color }}
                          >
                            {rMeta.label}
                          </span>
                          <span className="text-[10.5px] mono-num text-[var(--text-muted)]">{c.ruleId}</span>
                          {c.isHardLinkDuplicate && (
                            <span className="text-[10px] text-[var(--warn)]">Hard link (0 B adicionais)</span>
                          )}
                        </div>
                        <div className="text-[11px] mono-num text-[var(--text-muted)] break-all">{c.relativePath}</div>
                        <div className="text-[11px] text-[var(--text-secondary)]">{c.reason}</div>
                      </div>
                    </div>

                    <div className="text-right shrink-0 mono-num">
                      <div className="font-semibold">{formatBytes(c.estimatedReclaimableBytes)}</div>
                      {c.logicalBytes !== c.estimatedReclaimableBytes && (
                        <div className="text-[10.5px] text-[var(--text-muted)]">
                          lógico: {formatBytes(c.logicalBytes)}
                        </div>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          ) : (
            <div className="py-6 text-center text-[var(--text-muted)]">
              Nenhum candidato correspondente aos filtros atuais.
            </div>
          )}
        </div>
      )}
    </div>
  );
}
