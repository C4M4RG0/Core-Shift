import { useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  Archive,
  ArrowDown,
  ArrowUp,
  CheckCircle2,
  CheckSquare,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  Download,
  Filter,
  FolderSearch,
  HardDrive,
  Layers,
  Loader2,
  RefreshCw,
  RotateCcw,
  ShieldCheck,
  Square,
  StopCircle,
  Trash2,
  XCircle
} from 'lucide-react';
import type {
  DeepCleanCandidate,
  DeepCleanCategoryId,
  DeepCleanExecutionPlan,
  DeepCleanExecutionReport,
  DeepCleanQuarantineSummary,
  DeepCleanRisk,
  DeepCleanRule,
  DeepCleanScanMode,
  DeepCleanScanPageResult,
  DeepCleanScanSession,
  DeepCleanSelectionSummary,
  DeepCleanSessionStatus,
  DeepCleanSortDirection,
  DeepCleanSortField,
  DeepCleanVolumeInfo,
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
  const [volumes, setVolumes] = useState<DeepCleanVolumeInfo[]>([]);
  const [loadingVolumes, setLoadingVolumes] = useState(false);
  const [selectedVolumeIds, setSelectedVolumeIds] = useState<Set<string>>(new Set());
  const [selectedCategories, setSelectedCategories] = useState<Set<DeepCleanCategoryId>>(new Set());
  const [showCategoriesMenu, setShowCategoriesMenu] = useState(false);
  const [groupByCategory, setGroupByCategory] = useState(false);
  const [collapsedGroups, setCollapsedGroups] = useState<Set<DeepCleanCategoryId>>(new Set());
  const [riskFilter, setRiskFilter] = useState<'all' | DeepCleanRisk>('all');
  const [search, setSearch] = useState('');
  const [sortBy, setSortBy] = useState<DeepCleanSortField>('size');
  const [sortDirection, setSortDirection] = useState<DeepCleanSortDirection>('desc');
  const [offset, setOffset] = useState(0);
  const [selectedCandidateIds, setSelectedCandidateIds] = useState<Set<string>>(new Set());
  const [selectionSummary, setSelectionSummary] = useState<DeepCleanSelectionSummary | null>(null);
  const [selectingBulk, setSelectingBulk] = useState(false);

  // Etapa 3 & 4: plano imutável, confirmação de risco moderado/avançado, execução e quarentena
  const [plan, setPlan] = useState<DeepCleanExecutionPlan | null>(null);
  const [confirmedElevatedPlanDigest, setConfirmedElevatedPlanDigest] = useState<string | null>(null);
  const [expandedRiskGroups, setExpandedRiskGroups] = useState<Set<'safe' | 'moderate' | 'advanced'>>(new Set());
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

  const refreshVolumes = async (preserveSelection = false) => {
    setLoadingVolumes(true);
    try {
      const list = await window.coreshift.deepClean.listVolumes();
      setVolumes(list);
      setSelectedVolumeIds((prev) => {
        if (preserveSelection && prev.size > 0) {
          const available = new Set(list.filter((v) => v.accessible).map((v) => v.volumeId));
          const kept = Array.from(prev).filter((id) => available.has(id));
          if (kept.length > 0) return new Set(kept);
        }
        const defaults = list
          .filter((v) => v.accessible && v.driveType === 'fixed')
          .map((v) => v.volumeId);
        if (defaults.length > 0) return new Set(defaults);
        const firstAccessible = list.find((v) => v.accessible);
        return firstAccessible ? new Set([firstAccessible.volumeId]) : new Set();
      });
    } catch {
      // ignora
    } finally {
      setLoadingVolumes(false);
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

    void refreshVolumes(false);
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

  const activeCategoriesArray = useMemo(
    () => Array.from(selectedCategories),
    [selectedCategories]
  );

  const volumesChangedSinceScan = useMemo(() => {
    if (!session || session.status === 'running') return false;
    const scanned = [...(session.selectedVolumeIds ?? [])].sort();
    const current = Array.from(selectedVolumeIds).sort();
    if (scanned.length === 0) return false;
    if (scanned.length !== current.length) return true;
    return scanned.some((id, idx) => id !== current[idx]);
  }, [session?.sessionId, session?.status, session?.selectedVolumeIds, selectedVolumeIds]);

  const toggleVolumeSelection = (volumeId: string) => {
    setPlan(null);
    setConfirmedElevatedPlanDigest(null);
    setSelectedVolumeIds((prev) => {
      const next = new Set(prev);
      if (next.has(volumeId)) next.delete(volumeId);
      else next.add(volumeId);
      return next;
    });
  };

  useEffect(() => {
    if (!session || session.status === 'running') return;
    void window.coreshift.deepClean
      .getPage({
        sessionId: session.sessionId,
        categories: activeCategoriesArray.length > 0 ? activeCategoriesArray : undefined,
        risk: riskFilter === 'all' ? undefined : riskFilter,
        search: search.trim() || undefined,
        sortBy,
        sortDirection,
        offset,
        limit: PAGE_SIZE
      })
      .then(setPage)
      .catch((err) => setError(err instanceof Error ? err.message : String(err)));
  }, [
    session?.sessionId,
    session?.status,
    activeCategoriesArray,
    riskFilter,
    search,
    sortBy,
    sortDirection,
    offset
  ]);

  useEffect(() => {
    if (!session || session.status === 'running' || selectedCandidateIds.size === 0) {
      setSelectionSummary(null);
      return;
    }
    void window.coreshift.deepClean
      .summarizeSelection({
        sessionId: session.sessionId,
        candidateIds: Array.from(selectedCandidateIds),
        visibleCategories: activeCategoriesArray.length > 0 ? activeCategoriesArray : undefined,
        visibleRisk: riskFilter === 'all' ? undefined : riskFilter,
        visibleSearch: search.trim() || undefined
      })
      .then(setSelectionSummary)
      .catch(() => {});
  }, [
    session?.sessionId,
    session?.status,
    selectedCandidateIds,
    activeCategoriesArray,
    riskFilter,
    search
  ]);

  const handleStartScan = async () => {
    setError(null);
    setInfoMsg(null);
    setPage(null);
    setPlan(null);
    setConfirmedElevatedPlanDigest(null);
    setExpandedRiskGroups(new Set());
    setExecReport(null);
    setOffset(0);
    setSelectedCategories(new Set());
    setShowCategoriesMenu(false);
    setCollapsedGroups(new Set());
    setSelectedCandidateIds(new Set());
    setSelectionSummary(null);
    try {
      const ruleIds =
        mode === 'custom'
          ? rules.filter((r) => customCategories.has(r.category)).map((r) => r.id)
          : undefined;
      const volumeIds = selectedVolumeIds.size > 0 ? Array.from(selectedVolumeIds) : undefined;
      setSession(await window.coreshift.deepClean.startScan({ mode, ruleIds, volumeIds }));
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
    setConfirmedElevatedPlanDigest(null);
    setExpandedRiskGroups(new Set());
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
    if (plan.requiresElevatedRiskConfirmation && confirmedElevatedPlanDigest !== plan.planDigest) {
      return;
    }
    setError(null);
    setInfoMsg(null);
    try {
      const rep = await window.coreshift.deepClean.executePlan(plan.planId, {
        useQuarantine,
        confirmedIrreversible: useQuarantine ? false : confirmedIrreversible,
        confirmedElevatedRisk: plan.requiresElevatedRiskConfirmation ? true : undefined,
        confirmedPlanDigest: plan.requiresElevatedRiskConfirmation ? plan.planDigest : undefined
      });
      setExecReport(rep);
      setPlan(null);
      setConfirmedElevatedPlanDigest(null);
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

  const toggleCandidate = (candidate: DeepCleanCandidate) => {
    if (candidate.risk === 'protected') return;
    setPlan(null);
    setConfirmedElevatedPlanDigest(null);
    setSelectedCandidateIds((prev) => {
      const next = new Set(prev);
      if (next.has(candidate.candidateId)) next.delete(candidate.candidateId);
      else next.add(candidate.candidateId);
      return next;
    });
  };

  const handleSelectAllEligibleSafe = async () => {
    if (!session || session.status === 'running') return;
    setSelectingBulk(true);
    setPlan(null);
    setConfirmedElevatedPlanDigest(null);
    setError(null);
    try {
      const res = await window.coreshift.deepClean.getEligibleSafeIds({
        sessionId: session.sessionId
      });
      setSelectedCandidateIds(new Set(res.candidateIds));
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setSelectingBulk(false);
    }
  };

  const handleSelectCategorySafe = async (category: DeepCleanCategoryId) => {
    if (!session || session.status === 'running') return;
    setSelectingBulk(true);
    setPlan(null);
    setConfirmedElevatedPlanDigest(null);
    setError(null);
    try {
      const res = await window.coreshift.deepClean.getEligibleSafeIds({
        sessionId: session.sessionId,
        categories: [category]
      });
      setSelectedCandidateIds((prev) => {
        const next = new Set(prev);
        for (const id of res.candidateIds) next.add(id);
        return next;
      });
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setSelectingBulk(false);
    }
  };

  const handleClearSelection = () => {
    setPlan(null);
    setConfirmedElevatedPlanDigest(null);
    setSelectedCandidateIds(new Set());
    setSelectionSummary(null);
  };

  const toggleRiskGroupFiles = (risk: 'safe' | 'moderate' | 'advanced') => {
    setExpandedRiskGroups((prev) => {
      const next = new Set(prev);
      if (next.has(risk)) next.delete(risk);
      else next.add(risk);
      return next;
    });
  };

  const toggleCategoryFilter = (cat: DeepCleanCategoryId) => {
    setOffset(0);
    setSelectedCategories((prev) => {
      const next = new Set(prev);
      if (next.has(cat)) next.delete(cat);
      else next.add(cat);
      return next;
    });
  };

  const toggleGroupCollapse = (cat: DeepCleanCategoryId) => {
    setCollapsedGroups((prev) => {
      const next = new Set(prev);
      if (next.has(cat)) next.delete(cat);
      else next.add(cat);
      return next;
    });
  };

  const groupedPageItems = useMemo(() => {
    const items = page?.items ?? [];
    if (!groupByCategory) return null;
    const map = new Map<DeepCleanCategoryId, DeepCleanCandidate[]>();
    for (const item of items) {
      const arr = map.get(item.category) ?? [];
      arr.push(item);
      map.set(item.category, arr);
    }
    return Array.from(map.entries());
  }, [page?.items, groupByCategory]);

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
                disabled={Boolean(execReport?.running) || selectedVolumeIds.size === 0}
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

        {/* Etapa 3: Discos a escanear (identidade estável por volume) */}
        <div className="pt-2.5 border-t border-[var(--border-subtle)] space-y-2">
          <div className="flex items-center justify-between gap-2 flex-wrap">
            <div className="font-medium text-[var(--text-primary)] flex items-center gap-1.5">
              <HardDrive className="w-3.5 h-3.5 text-[var(--accent)]" />
              Discos a escanear ({selectedVolumeIds.size} selecionado(s))
            </div>
            <button
              type="button"
              disabled={loadingVolumes || session?.status === 'running'}
              onClick={() => void refreshVolumes(true)}
              className="cs-focus-ring inline-flex items-center gap-1 px-2 py-0.5 rounded border border-[var(--border-subtle)] bg-[var(--bg-elevated)] text-[11px] text-[var(--text-secondary)] cursor-pointer disabled:opacity-40"
            >
              <RefreshCw className={`w-3 h-3 ${loadingVolumes ? 'animate-spin' : ''}`} />
              Atualizar discos
            </button>
          </div>

          <div className="flex items-center gap-2 flex-wrap">
            {volumes.map((vol) => {
              const checked = selectedVolumeIds.has(vol.volumeId);
              return (
                <button
                  key={vol.volumeId}
                  type="button"
                  disabled={!vol.accessible || session?.status === 'running' || Boolean(execReport?.running)}
                  onClick={() => toggleVolumeSelection(vol.volumeId)}
                  title={vol.statusNote ?? `${vol.letter} ${vol.label ?? ''} (${vol.volumeId})`}
                  className="cs-focus-ring inline-flex items-center gap-2 px-2.5 py-1.5 rounded-lg border text-left cursor-pointer disabled:opacity-45"
                  style={{
                    borderColor: checked ? 'var(--accent)' : 'var(--border-subtle)',
                    backgroundColor: checked ? 'var(--accent-soft)' : 'var(--bg-elevated)'
                  }}
                >
                  {checked ? (
                    <CheckSquare className="w-3.5 h-3.5 text-[var(--accent)] shrink-0" />
                  ) : (
                    <Square className="w-3.5 h-3.5 text-[var(--text-secondary)] shrink-0" />
                  )}
                  <div className="leading-tight">
                    <div className="flex items-center gap-1.5 text-[11px] font-medium text-[var(--text-primary)]">
                      <span className="mono-num">{vol.letter}</span>
                      {vol.label && <span>{vol.label}</span>}
                      {vol.isSystemVolume && (
                        <span className="px-1 py-0.2 rounded bg-[var(--bg-surface)] text-[10px] text-[var(--accent)]">
                          Sistema
                        </span>
                      )}
                      {!vol.accessible && (
                        <span className="px-1 py-0.2 rounded bg-[var(--bg-surface)] text-[10px] text-[var(--danger)]">
                          Indisponível
                        </span>
                      )}
                    </div>
                    <div className="text-[10px] mono-num text-[var(--text-muted)]">
                      {vol.totalBytes !== null
                        ? `${vol.freeBytes !== null ? `${formatBytes(vol.freeBytes)} livre de ` : ''}${formatBytes(vol.totalBytes)}`
                        : vol.statusNote ?? 'Capacidade indisponível'}
                    </div>
                  </div>
                </button>
              );
            })}
          </div>

          <div className="text-[10.5px] text-[var(--text-muted)]">
            O scanner consulta somente as raízes autorizadas pelas regras nos discos marcados (regras de sistema/perfil
            do Windows só rodam quando o volume do sistema está selecionado). Escolher um disco inteiro não torna todos
            os arquivos elegíveis para limpeza — para inspecionar um disco completo, use <strong>Análise de armazenamento</strong>.
          </div>

          {volumesChangedSinceScan && (
            <div className="p-2.5 rounded-lg bg-[var(--bg-elevated)] border border-[var(--warn)]/60 text-[11px] text-[var(--warn)] flex items-center justify-between gap-2 flex-wrap">
              <span className="inline-flex items-center gap-1.5">
                <AlertTriangle className="w-3.5 h-3.5 shrink-0" />
                Os discos selecionados mudaram após a última varredura. O plano anterior foi invalidado — execute uma
                nova varredura para atualizar a prévia.
              </span>
              <button
                type="button"
                disabled={selectedVolumeIds.size === 0 || Boolean(execReport?.running)}
                onClick={() => void handleStartScan()}
                className="cs-focus-ring px-2.5 py-1 rounded-lg font-medium text-[#061210] cursor-pointer disabled:opacity-40"
                style={{ backgroundColor: 'var(--accent)' }}
              >
                Nova varredura
              </button>
            </div>
          )}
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

      {/* Etapa 4: Confirmação dedicada quando a seleção inclui itens Moderados ou Avançados */}
      {plan && plan.requiresElevatedRiskConfirmation && confirmedElevatedPlanDigest !== plan.planDigest && (
        <div
          role="alertdialog"
          aria-labelledby="dc-elevated-risk-title"
          className="card p-4 border-[var(--danger)]/60 space-y-3 text-xs"
        >
          <div className="space-y-1">
            <div
              id="dc-elevated-risk-title"
              className="font-semibold text-sm text-[var(--danger)] flex items-center gap-2"
            >
              <AlertTriangle className="w-4 h-4 shrink-0" />
              Deseja realmente prosseguir?
            </div>
            <p className="text-[11px] text-[var(--text-secondary)]">
              Sua seleção inclui itens classificados como <strong>Moderado</strong> ou <strong>Avançado</strong>. Revise
              os grupos de risco, efeitos esperados e possibilidade de recuperação antes de decidir. Caso clique em{' '}
              <strong>Voltar</strong>, sua seleção continuará editável.
            </p>
          </div>

          <div className="space-y-2.5">
            {plan.riskGroups.map((group) => {
              const rMeta = RISK_META[group.risk];
              const isExpanded = expandedRiskGroups.has(group.risk);
              return (
                <div
                  key={group.risk}
                  className="p-3 rounded-lg bg-[var(--bg-elevated)] border border-[var(--border-subtle)] space-y-2"
                >
                  <div className="flex items-center justify-between gap-2 flex-wrap">
                    <div className="flex items-center gap-2">
                      <span
                        className="px-2 py-0.5 rounded-full text-[11px] font-semibold bg-[var(--bg-surface)]"
                        style={{ color: rMeta.color }}
                      >
                        Risco {rMeta.label}
                      </span>
                      <span className="font-medium text-[var(--text-primary)] mono-num">
                        {group.itemCount} arquivo(s) • {formatBytes(group.totalEstimatedReclaimableBytes)}
                      </span>
                    </div>
                    <button
                      type="button"
                      onClick={() => toggleRiskGroupFiles(group.risk)}
                      className="cs-focus-ring inline-flex items-center gap-1 text-[11px] text-[var(--accent)] hover:underline cursor-pointer"
                    >
                      {isExpanded ? <ChevronDown className="w-3.5 h-3.5" /> : <ChevronRight className="w-3.5 h-3.5" />}
                      {isExpanded ? 'Ocultar arquivos' : `Verificar arquivos (${group.items.length})`}
                    </button>
                  </div>

                  <div className="space-y-1.5">
                    {group.rules.map((r) => (
                      <div
                        key={r.ruleId}
                        className="p-2 rounded bg-[var(--bg-surface)] border border-[var(--border-subtle)] space-y-0.5 text-[11px]"
                      >
                        <div className="font-medium text-[var(--text-primary)]">
                          {r.ruleName}{' '}
                          <span className="text-[10px] mono-num text-[var(--text-muted)]">
                            ({r.ruleId} • {r.itemCount} item(ns))
                          </span>
                        </div>
                        <div className="text-[var(--text-secondary)]">
                          <strong>Efeitos esperados:</strong> {r.sideEffects}
                        </div>
                        <div className="text-[var(--text-muted)]">
                          <strong>Recuperação:</strong> {r.recoveryNote}
                        </div>
                      </div>
                    ))}
                  </div>

                  {isExpanded && (
                    <div className="max-h-44 overflow-y-auto space-y-1 rounded bg-[var(--bg-surface)] border border-[var(--border-subtle)] p-2">
                      {group.items.map((item) => (
                        <div
                          key={item.candidateId}
                          className="flex items-center justify-between gap-2 text-[11px] py-0.5"
                        >
                          <div className="min-w-0 flex-1">
                            <span className="font-medium text-[var(--text-primary)]">{item.fileName}</span>{' '}
                            <span className="text-[10px] mono-num text-[var(--text-muted)] break-all">
                              ({item.relativePath})
                            </span>
                          </div>
                          <span className="mono-num shrink-0 text-[var(--text-secondary)]">
                            {formatBytes(item.estimatedReclaimableBytes)}
                          </span>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              );
            })}
          </div>

          <div className="flex items-center gap-2 flex-wrap pt-1">
            <button
              type="button"
              onClick={() => {
                setPlan(null);
                setConfirmedElevatedPlanDigest(null);
              }}
              className="cs-focus-ring px-3.5 py-1.5 rounded-lg font-medium border border-[var(--accent)] bg-[var(--accent-soft)] text-[var(--accent-text)] cursor-pointer"
            >
              Voltar
            </button>
            <button
              type="button"
              onClick={() => setConfirmedElevatedPlanDigest(plan.planDigest)}
              className="cs-focus-ring px-3.5 py-1.5 rounded-lg font-medium bg-[var(--danger)] text-white cursor-pointer"
            >
              Sim, prosseguir com os itens selecionados
            </button>
          </div>
        </div>
      )}

      {/* Plano imutável pronto para confirmação */}
      {plan && (!plan.requiresElevatedRiskConfirmation || confirmedElevatedPlanDigest === plan.planDigest) && (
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

          {/* Revisão final: exibe TODOS os itens selecionados (inclusive os que estavam ocultos por filtros) */}
          <div className="space-y-1.5">
            <div className="text-[11px] font-medium text-[var(--text-secondary)]">
              Todos os {plan.items.length} item(ns) incluídos na revisão final:
            </div>
            <div className="max-h-52 overflow-y-auto space-y-1 pr-1 rounded-lg bg-[var(--bg-elevated)] border border-[var(--border-subtle)] p-2">
              {plan.items.map((item) => {
                const rMeta = RISK_META[item.risk];
                return (
                  <div
                    key={item.candidateId}
                    className="flex items-center justify-between gap-2 py-1 px-1.5 rounded hover:bg-[var(--bg-surface)] text-[11px]"
                  >
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center gap-1.5 flex-wrap">
                        <span className="font-medium text-[var(--text-primary)] break-all">{item.fileName}</span>
                        <span
                          className="text-[10px] px-1.5 py-0.2 rounded bg-[var(--bg-surface)]"
                          style={{ color: rMeta.color }}
                        >
                          {rMeta.label}
                        </span>
                        <span className="text-[10px] text-[var(--text-muted)]">
                          {CATEGORY_LABELS[item.category]}
                        </span>
                      </div>
                      <div className="text-[10px] mono-num text-[var(--text-muted)] truncate" title={item.relativePath}>
                        {item.relativePath}
                      </div>
                    </div>
                    <span className="mono-num shrink-0 text-[var(--text-secondary)]">
                      {formatBytes(item.estimatedReclaimableBytes)}
                    </span>
                  </div>
                );
              })}
            </div>
          </div>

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
        </div>
      )}

      {/* Prévia paginada por arquivo + controles de seleção e categorias (Etapa 2) */}
      {session && session.status !== 'running' && (
        <div className="card p-4 space-y-3 text-xs">
          {/* Barra superior de filtros e seleção consistente com Otimizações */}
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
                className="px-3 py-1.5 rounded-lg bg-[var(--bg-elevated)] border border-[var(--border-subtle)] outline-none focus:border-[var(--accent)] w-56"
              />

              {/* Botão Categorias (seleção múltipla de filtro + ação separada de seleção segura) */}
              <div className="relative">
                <button
                  type="button"
                  aria-expanded={showCategoriesMenu}
                  onClick={() => setShowCategoriesMenu((v) => !v)}
                  className="cs-focus-ring inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border bg-[var(--bg-elevated)] hover:bg-[var(--bg-hover)] cursor-pointer"
                  style={{
                    borderColor: selectedCategories.size > 0 ? 'var(--accent)' : 'var(--border-subtle)',
                    color: selectedCategories.size > 0 ? 'var(--accent-text)' : 'var(--text-primary)'
                  }}
                >
                  <Filter className="w-3.5 h-3.5" />
                  <span>
                    Categorias
                    {selectedCategories.size === 0
                      ? ' (Todas)'
                      : ` (${selectedCategories.size})`}
                  </span>
                  <ChevronDown className="w-3.5 h-3.5" />
                </button>

                {showCategoriesMenu && (
                  <div className="absolute left-0 mt-1.5 z-30 w-96 max-w-[92vw] rounded-xl bg-[var(--bg-surface)] border border-[var(--border-subtle)] shadow-xl p-3 space-y-2">
                    <div className="flex items-center justify-between gap-2 pb-1.5 border-b border-[var(--border-subtle)]">
                      <button
                        type="button"
                        onClick={() => {
                          setSelectedCategories(new Set());
                          setOffset(0);
                        }}
                        className="cs-focus-ring inline-flex items-center gap-1.5 text-[11px] font-medium cursor-pointer"
                        style={{
                          color: selectedCategories.size === 0 ? 'var(--accent)' : 'var(--text-primary)'
                        }}
                      >
                        {selectedCategories.size === 0 ? (
                          <CheckSquare className="w-3.5 h-3.5 text-[var(--accent)]" />
                        ) : (
                          <Square className="w-3.5 h-3.5 text-[var(--text-secondary)]" />
                        )}
                        Todas ({session.matchedCandidates})
                      </button>
                      <button
                        type="button"
                        onClick={() => setShowCategoriesMenu(false)}
                        className="text-[11px] text-[var(--text-muted)] hover:text-[var(--text-primary)] cursor-pointer"
                      >
                        Fechar
                      </button>
                    </div>

                    <div className="text-[10.5px] text-[var(--text-muted)]">
                      Marcar categorias filtra apenas a visualização. Use &quot;Selecionar seguros&quot; para adicionar
                      itens elegíveis da categoria à seleção.
                    </div>

                    <div className="max-h-64 overflow-y-auto space-y-1 pr-0.5">
                      {session.categories.map((cat) => {
                        const isFiltered = selectedCategories.has(cat.category);
                        return (
                          <div
                            key={cat.category}
                            className="flex items-center justify-between gap-2 p-1.5 rounded-lg hover:bg-[var(--bg-elevated)]"
                          >
                            <button
                              type="button"
                              onClick={() => toggleCategoryFilter(cat.category)}
                              className="cs-focus-ring flex items-center gap-2 min-w-0 flex-1 text-left cursor-pointer"
                            >
                              {isFiltered ? (
                                <CheckSquare className="w-3.5 h-3.5 text-[var(--accent)] shrink-0" />
                              ) : (
                                <Square className="w-3.5 h-3.5 text-[var(--text-secondary)] shrink-0" />
                              )}
                              <div className="min-w-0 flex-1">
                                <div className="font-medium text-[var(--text-primary)] truncate">
                                  {CATEGORY_LABELS[cat.category]}
                                </div>
                                <div className="text-[10.5px] mono-num text-[var(--text-muted)]">
                                  {cat.candidateCount} item(ns) • {formatBytes(cat.estimatedReclaimableBytes)}
                                </div>
                              </div>
                            </button>
                            <button
                              type="button"
                              disabled={selectingBulk || cat.candidateCount === 0}
                              title="Adiciona somente itens seguros e elegíveis desta categoria à seleção"
                              onClick={() => void handleSelectCategorySafe(cat.category)}
                              className="cs-focus-ring shrink-0 px-2 py-1 rounded border border-[var(--border-subtle)] bg-[var(--bg-elevated)] hover:border-[var(--accent)] text-[10.5px] text-[var(--text-secondary)] hover:text-[var(--accent)] cursor-pointer disabled:opacity-40"
                            >
                              Selecionar seguros
                            </button>
                          </div>
                        );
                      })}
                    </div>
                  </div>
                )}
              </div>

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

              {/* Etapa 3: Organizar por (Explorador do Windows) */}
              <div className="inline-flex items-center gap-1">
                <select
                  aria-label="Organizar por"
                  value={sortBy}
                  onChange={(e) => {
                    setSortBy(e.target.value as DeepCleanSortField);
                    setOffset(0);
                  }}
                  className="px-2.5 py-1.5 rounded-lg bg-[var(--bg-elevated)] border border-[var(--border-subtle)]"
                >
                  <option value="size">Organizar: Tamanho</option>
                  <option value="name">Organizar: Nome</option>
                  <option value="mtime">Organizar: Data de modificação</option>
                  <option value="type">Organizar: Tipo</option>
                </select>
                <button
                  type="button"
                  aria-label={sortDirection === 'asc' ? 'Ordem crescente' : 'Ordem decrescente'}
                  title={sortDirection === 'asc' ? 'Crescente (clique para alternar)' : 'Decrescente (clique para alternar)'}
                  onClick={() => {
                    setSortDirection((d) => (d === 'asc' ? 'desc' : 'asc'));
                    setOffset(0);
                  }}
                  className="cs-focus-ring inline-flex items-center gap-1 px-2 py-1.5 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-elevated)] hover:bg-[var(--bg-hover)] cursor-pointer text-[11px]"
                >
                  {sortDirection === 'asc' ? (
                    <>
                      <ArrowUp className="w-3.5 h-3.5 text-[var(--accent)]" />
                      Crescente
                    </>
                  ) : (
                    <>
                      <ArrowDown className="w-3.5 h-3.5 text-[var(--accent)]" />
                      Decrescente
                    </>
                  )}
                </button>
              </div>

              <button
                type="button"
                onClick={() => setGroupByCategory((v) => !v)}
                className="cs-focus-ring inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg border bg-[var(--bg-elevated)] cursor-pointer"
                style={{
                  borderColor: groupByCategory ? 'var(--accent)' : 'var(--border-subtle)',
                  color: groupByCategory ? 'var(--accent-text)' : 'var(--text-secondary)'
                }}
              >
                <Layers className="w-3.5 h-3.5" />
                Agrupar
              </button>

              <span className="text-[var(--text-muted)] mono-num">{page?.total ?? 0} exibido(s)</span>
            </div>

            <div className="flex items-center gap-2 flex-wrap">
              <button
                type="button"
                disabled={selectingBulk || session.matchedCandidates === 0 || Boolean(execReport?.running)}
                title="Seleciona somente itens seguros e elegíveis do resultado atual. Itens moderados e avançados exigem seleção explícita."
                onClick={() => void handleSelectAllEligibleSafe()}
                className="cs-focus-ring px-3 py-1.5 rounded-lg text-xs border border-[var(--border-subtle)] bg-[var(--bg-elevated)] hover:bg-[var(--bg-hover)] disabled:opacity-40 cursor-pointer"
              >
                {selectingBulk ? 'Selecionando…' : 'Selecionar todos elegíveis'}
              </button>

              <button
                type="button"
                disabled={selectedCandidateIds.size === 0 || Boolean(execReport?.running)}
                title="Desmarca todos os itens da sessão, inclusive os ocultos por filtros"
                onClick={handleClearSelection}
                className="cs-focus-ring px-3 py-1.5 rounded-lg text-xs border border-[var(--border-subtle)] bg-[var(--bg-elevated)] hover:bg-[var(--bg-hover)] disabled:opacity-40 cursor-pointer"
              >
                Limpar seleção ({selectedCandidateIds.size})
              </button>

              <button
                type="button"
                disabled={
                  selectedCandidateIds.size === 0 ||
                  Boolean(execReport?.running) ||
                  volumesChangedSinceScan
                }
                onClick={() => void handleCreatePlan()}
                className="cs-focus-ring inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg font-medium cursor-pointer disabled:opacity-40"
                style={{
                  backgroundColor:
                    selectedCandidateIds.size > 0 && !volumesChangedSinceScan
                      ? 'var(--accent)'
                      : 'var(--bg-elevated)',
                  color:
                    selectedCandidateIds.size > 0 && !volumesChangedSinceScan
                      ? '#061210'
                      : 'var(--text-muted)'
                }}
              >
                <ShieldCheck className="w-3.5 h-3.5" />
                Revisar plano ({selectedCandidateIds.size})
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

          {/* Ajuda de escopo + resumo da seleção (incluindo sinalização de selecionados ocultos) */}
          <div className="flex items-center justify-between flex-wrap gap-2 px-3 py-2 rounded-lg bg-[var(--bg-elevated)] border border-[var(--border-subtle)] text-[11px]">
            <div className="text-[var(--text-secondary)]">
              {selectedCandidateIds.size > 0 && selectionSummary ? (
                <span className="mono-num">
                  <strong className="text-[var(--text-primary)]">
                    {selectionSummary.selectedCount} item(ns) selecionado(s)
                  </strong>{' '}
                  • estimativa:{' '}
                  <strong className="text-[var(--accent)]">
                    {formatBytes(selectionSummary.selectedEstimatedReclaimableBytes)}
                  </strong>
                  {selectionSummary.byRisk.moderate > 0 && (
                    <span className="ml-2 text-[var(--warn)]">
                      ({selectionSummary.byRisk.moderate} moderado(s))
                    </span>
                  )}
                  {selectionSummary.byRisk.advanced > 0 && (
                    <span className="ml-2 text-[var(--danger)]">
                      ({selectionSummary.byRisk.advanced} avançado(s))
                    </span>
                  )}
                </span>
              ) : (
                <span>
                  <strong>Selecionar todos elegíveis</strong> marca apenas itens <strong>Seguros</strong> do resultado
                  atual. Itens <strong>Moderados</strong> e <strong>Avançados</strong> ficam disponíveis para seleção
                  manual.
                </span>
              )}
            </div>

            {selectionSummary && selectionSummary.hiddenSelectedCount > 0 && (
              <div className="inline-flex items-center gap-2 text-[var(--warn)] font-medium">
                <AlertTriangle className="w-3.5 h-3.5 shrink-0" />
                <span>
                  {selectionSummary.hiddenSelectedCount} item(ns) selecionado(s) oculto(s) pelos filtros atuais
                </span>
                <button
                  type="button"
                  onClick={() => {
                    setSelectedCategories(new Set());
                    setRiskFilter('all');
                    setSearch('');
                    setOffset(0);
                  }}
                  className="underline cursor-pointer hover:opacity-80"
                >
                  Mostrar todos
                </button>
              </div>
            )}
          </div>

          {page && page.items.length > 0 ? (
            groupByCategory && groupedPageItems ? (
              <div className="space-y-2.5">
                {groupedPageItems.map(([catId, items]) => {
                  const collapsed = collapsedGroups.has(catId);
                  const selectedInGroup = items.filter((i) => selectedCandidateIds.has(i.candidateId)).length;
                  return (
                    <div
                      key={catId}
                      className="rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-elevated)]/40 overflow-hidden"
                    >
                      <button
                        type="button"
                        onClick={() => toggleGroupCollapse(catId)}
                        className="w-full px-3 py-2 flex items-center justify-between gap-2 bg-[var(--bg-elevated)] hover:bg-[var(--bg-hover)] cursor-pointer text-left"
                      >
                        <div className="flex items-center gap-2">
                          {collapsed ? (
                            <ChevronRight className="w-3.5 h-3.5 text-[var(--text-muted)]" />
                          ) : (
                            <ChevronDown className="w-3.5 h-3.5 text-[var(--text-muted)]" />
                          )}
                          <span className="font-semibold text-[var(--text-primary)]">{CATEGORY_LABELS[catId]}</span>
                          <span className="text-[11px] mono-num text-[var(--text-muted)]">
                            ({items.length} na página
                            {selectedInGroup > 0 ? ` • ${selectedInGroup} selecionado(s)` : ''})
                          </span>
                        </div>
                        <span className="text-[11px] mono-num text-[var(--text-secondary)]">
                          {formatBytes(items.reduce((acc, i) => acc + i.estimatedReclaimableBytes, 0))}
                        </span>
                      </button>

                      {!collapsed && (
                        <div className="p-2 space-y-1.5">
                          {items.map((c) => {
                            const isSel = selectedCandidateIds.has(c.candidateId);
                            const rMeta = RISK_META[c.risk];
                            const isProtected = c.risk === 'protected';
                            return (
                              <div
                                key={c.candidateId}
                                className="p-2.5 rounded-lg bg-[var(--bg-elevated)] border border-[var(--border-subtle)] flex items-start justify-between gap-3"
                              >
                                <div className="flex items-start gap-2.5 min-w-0 flex-1">
                                  <button
                                    type="button"
                                    disabled={isProtected}
                                    aria-label={`Selecionar ${c.fileName}`}
                                    onClick={() => toggleCandidate(c)}
                                    className="mt-0.5 cursor-pointer text-[var(--text-secondary)] hover:text-[var(--accent)] disabled:opacity-35 shrink-0"
                                  >
                                    {isSel ? (
                                      <CheckSquare className="w-3.5 h-3.5 text-[var(--accent)]" />
                                    ) : (
                                      <Square className="w-3.5 h-3.5" />
                                    )}
                                  </button>
                                  <div className="min-w-0 flex-1 space-y-0.5">
                                    <div className="flex items-center gap-2 flex-wrap">
                                      <span className="font-medium text-[var(--text-primary)] break-all">
                                        {c.fileName}
                                      </span>
                                      <span
                                        className="text-[10.5px] px-1.5 py-0.5 rounded bg-[var(--bg-surface)]"
                                        style={{ color: rMeta.color }}
                                      >
                                        {rMeta.label}
                                      </span>
                                      <span className="text-[10.5px] mono-num text-[var(--text-muted)]">
                                        {c.ruleId}
                                      </span>
                                      {c.isHardLinkDuplicate && (
                                        <span className="text-[10px] text-[var(--warn)]">
                                          Hard link (0 B adicionais)
                                        </span>
                                      )}
                                    </div>
                                    <div className="text-[11px] mono-num text-[var(--text-muted)] break-all">
                                      {c.relativePath}
                                    </div>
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
                      )}
                    </div>
                  );
                })}
              </div>
            ) : (
              <div className="space-y-1.5">
                {page.items.map((c) => {
                  const isSel = selectedCandidateIds.has(c.candidateId);
                  const rMeta = RISK_META[c.risk];
                  const isProtected = c.risk === 'protected';
                  return (
                    <div
                      key={c.candidateId}
                      className="p-2.5 rounded-lg bg-[var(--bg-elevated)] border border-[var(--border-subtle)] flex items-start justify-between gap-3"
                    >
                      <div className="flex items-start gap-2.5 min-w-0 flex-1">
                        <button
                          type="button"
                          disabled={isProtected}
                          aria-label={`Selecionar ${c.fileName}`}
                          onClick={() => toggleCandidate(c)}
                          className="mt-0.5 cursor-pointer text-[var(--text-secondary)] hover:text-[var(--accent)] disabled:opacity-35 shrink-0"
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
                            <span className="text-[10.5px] text-[var(--text-muted)]">
                              {CATEGORY_LABELS[c.category]}
                            </span>
                            <span className="text-[10.5px] mono-num text-[var(--text-muted)]">{c.ruleId}</span>
                            {c.isHardLinkDuplicate && (
                              <span className="text-[10px] text-[var(--warn)]">Hard link (0 B adicionais)</span>
                            )}
                          </div>
                          <div className="text-[11px] mono-num text-[var(--text-muted)] break-all">
                            {c.relativePath}
                          </div>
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
            )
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
