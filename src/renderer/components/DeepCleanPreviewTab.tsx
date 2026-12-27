import { useEffect, useMemo, useState } from 'react';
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
  DeepCleanSortDirection,
  DeepCleanSortField,
  ExternalCatalogStatus,
  WindowsOfficialActionId,
  WindowsOfficialDiagnostics
} from '@shared/types/deep-clean';
import { formatBytes } from '@renderer/lib/format';
import { quarantinePurgeMessages } from '@renderer/lib/quarantine-messages';
import { CATEGORY_LABELS, PAGE_SIZE } from './deep-clean/deep-clean-ui-constants';
import { useDeepCleanVolumes } from './deep-clean/useDeepCleanVolumes';
import { ConfirmDialog, Toast } from '@renderer/components/ui';
import { DeepCleanControlsPanel } from './deep-clean/DeepCleanControlsPanel';
import {
  DeepCleanExecReportPanel,
  DeepCleanQuarantinePanel,
  DeepCleanScanSummaryPanel,
  DeepCleanWindowsOfficialPanel
} from './deep-clean/DeepCleanSecondaryPanels';
import { DeepCleanPlanReviewPanel } from './deep-clean/DeepCleanPlanReviewPanel';
import { DeepCleanCandidatesPanel } from './deep-clean/DeepCleanCandidatesPanel';

export function DeepCleanPreviewTab() {
  const [catalogVersion, setCatalogVersion] = useState<string>('');
  const [rules, setRules] = useState<DeepCleanRule[]>([]);
  const [mode, setMode] = useState<DeepCleanScanMode>('quick');
  const [session, setSession] = useState<DeepCleanScanSession | null>(null);
  const [page, setPage] = useState<DeepCleanScanPageResult | null>(null);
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

  const {
    volumes,
    loadingVolumes,
    selectedVolumeIds,
    volumesChangedSinceScan,
    refreshVolumes,
    toggleVolumeSelection
  } = useDeepCleanVolumes(session, () => {
    setPlan(null);
    setConfirmedElevatedPlanDigest(null);
  });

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

  const [quarantinePage, setQuarantinePage] = useState(1);
  const [pendingPurgeId, setPendingPurgeId] = useState<string | null>(null);
  const [confirmPurgeAll, setConfirmPurgeAll] = useState(false);
  const [pendingOverwriteRestore, setPendingOverwriteRestore] = useState<{ id: string; message: string } | null>(null);

  const handleRestore = async (id: string, overwrite = false) => {
    setError(null);
    setInfoMsg(null);
    try {
      const res = await window.coreshift.deepClean.restoreQuarantineItem(id, overwrite);
      if (res.conflict && !overwrite) {
        setPendingOverwriteRestore({ id, message: res.message });
      } else if (res.restored) {
        setPendingOverwriteRestore(null);
        setInfoMsg(res.message);
        await refreshQuarantinePage(quarantinePage);
      } else {
        setError(res.message);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    }
  };

  const refreshQuarantinePage = async (targetPage = quarantinePage) => {
    try {
      const q = await window.coreshift.deepClean.listQuarantine({ page: targetPage, pageSize: 50 });
      setQuarantine(q);
      setQuarantinePage(q.page ?? targetPage);
    } catch {
      // ignora
    }
  };

  const executePurge = async (id: string) => {
    setError(null);
    setInfoMsg(null);
    try {
      const res = await window.coreshift.deepClean.purgeQuarantineItem(id);
      setPendingPurgeId(null);
      if (res.purged) {
        setInfoMsg(`Item expurgado da quarentena (${formatBytes(res.freedBytes)} liberados).`);
        await refreshQuarantinePage(quarantinePage);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    }
  };

  const executePurgeAll = async () => {
    setError(null);
    setInfoMsg(null);
    try {
      const res = await window.coreshift.deepClean.purgeAllQuarantineItems();
      setConfirmPurgeAll(false);
      const { info, error: failure } = quarantinePurgeMessages(res);
      setInfoMsg(info);
      setError(failure);
      await refreshQuarantinePage(1);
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


  return (
    <div className="space-y-4">
      <DeepCleanControlsPanel
        catalogVersion={catalogVersion}
        rulesCount={rules.length}
        mode={mode}
        session={session}
        execReport={execReport}
        quarantine={quarantine}
        volumes={volumes}
        loadingVolumes={loadingVolumes}
        selectedVolumeIds={selectedVolumeIds}
        volumesChangedSinceScan={volumesChangedSinceScan}
        customCategories={customCategories}
        extCatalog={extCatalog}
        onChangeMode={setMode}
        onStartScan={() => void handleStartScan()}
        onCancelScan={() => void handleCancelScan()}
        onToggleQuarantine={() => setShowQuarantine((v) => !v)}
        onToggleOfficial={() => setShowOfficial((v) => !v)}
        onExportPreview={() => void handleExport()}
        onRefreshVolumes={() => void refreshVolumes(true)}
        onToggleVolume={toggleVolumeSelection}
        onToggleCustomCategory={(cat) =>
          setCustomCategories((prev) => {
            const next = new Set(prev);
            if (next.has(cat)) next.delete(cat);
            else next.add(cat);
            return next;
          })
        }
        onImportExternalCatalog={async () => {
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
        onToggleExternalCatalog={async (enabled) => {
          try {
            const st = await window.coreshift.deepClean.toggleExternalCatalog(enabled);
            setExtCatalog(st);
            const cat = await window.coreshift.deepClean.getCatalog();
            setRules(cat.rules);
          } catch (err) {
            setError(err instanceof Error ? err.message : String(err));
          }
        }}
      />

      {error && <Toast tone="danger" message={error} onDismiss={() => setError(null)} />}
      {infoMsg && <Toast tone="safe" message={infoMsg} onDismiss={() => setInfoMsg(null)} />}

      {showOfficial && winOfficial && (
        <DeepCleanWindowsOfficialPanel
          winOfficial={winOfficial}
          confirmOfficialId={confirmOfficialId}
          runningOfficial={runningOfficial}
          onSelectConfirm={setConfirmOfficialId}
          onRunOfficial={(id) => void handleRunOfficial(id)}
        />
      )}

      {showQuarantine && quarantine && (
        <DeepCleanQuarantinePanel
          quarantine={quarantine}
          onRestore={(id) => void handleRestore(id, false)}
          onPurge={(id) => setPendingPurgeId(id)}
          onPurgeAll={() => setConfirmPurgeAll(true)}
          onPageChange={(nextPage) => void refreshQuarantinePage(nextPage)}
        />
      )}

      <ConfirmDialog
        open={pendingPurgeId !== null}
        title="Confirmar expurgo definitivo"
        description="Este arquivo será apagado permanentemente da quarentena e não poderá mais ser restaurado pelo CoreShift."
        confirmLabel="Expurgar definitivamente"
        onCancel={() => setPendingPurgeId(null)}
        onConfirm={() => {
          if (pendingPurgeId) void executePurge(pendingPurgeId);
        }}
      />

      <ConfirmDialog
        open={confirmPurgeAll}
        title="Esvaziar toda a quarentena"
        description={
          quarantine
            ? `Todos os ${quarantine.activeCount} item(ns) na quarentena (${formatBytes(quarantine.occupiedBytes)}) serão apagados definitivamente. Esta ação não pode ser desfeita.`
            : undefined
        }
        confirmLabel="Esvaziar quarentena"
        onCancel={() => setConfirmPurgeAll(false)}
        onConfirm={() => void executePurgeAll()}
      />

      <ConfirmDialog
        open={pendingOverwriteRestore !== null}
        title="Arquivo já existe no destino"
        description={
          pendingOverwriteRestore
            ? `${pendingOverwriteRestore.message} Deseja substituir o arquivo existente? A cópia restaurada é validada via SHA-256 antes da substituição.`
            : undefined
        }
        confirmLabel="Substituir arquivo existente"
        onCancel={() => setPendingOverwriteRestore(null)}
        onConfirm={() => {
          if (pendingOverwriteRestore) void handleRestore(pendingOverwriteRestore.id, true);
        }}
      />

      {plan && (
        <DeepCleanPlanReviewPanel
          plan={plan}
          confirmedElevatedPlanDigest={confirmedElevatedPlanDigest}
          expandedRiskGroups={expandedRiskGroups}
          useQuarantine={useQuarantine}
          confirmedIrreversible={confirmedIrreversible}
          onToggleRiskGroupFiles={toggleRiskGroupFiles}
          onBackFromElevatedRisk={() => {
            setPlan(null);
            setConfirmedElevatedPlanDigest(null);
          }}
          onConfirmElevatedRisk={setConfirmedElevatedPlanDigest}
          onChangeUseQuarantine={setUseQuarantine}
          onChangeConfirmedIrreversible={setConfirmedIrreversible}
          onExecutePlan={() => void handleExecutePlan()}
          onCancelPlan={() => setPlan(null)}
        />
      )}

      {execReport && (
        <DeepCleanExecReportPanel
          execReport={execReport}
          onStopPlan={() => void handleStopPlan()}
        />
      )}

      {session && <DeepCleanScanSummaryPanel session={session} />}

      {session && session.status !== 'running' && (
        <DeepCleanCandidatesPanel
          session={session}
          page={page}
          execReport={execReport}
          search={search}
          selectedCategories={selectedCategories}
          showCategoriesMenu={showCategoriesMenu}
          riskFilter={riskFilter}
          sortBy={sortBy}
          sortDirection={sortDirection}
          groupByCategory={groupByCategory}
          collapsedGroups={collapsedGroups}
          groupedPageItems={groupedPageItems}
          offset={offset}
          selectedCandidateIds={selectedCandidateIds}
          selectionSummary={selectionSummary}
          selectingBulk={selectingBulk}
          volumesChangedSinceScan={volumesChangedSinceScan}
          onChangeSearch={(value) => {
            setSearch(value);
            setOffset(0);
          }}
          onToggleCategoriesMenu={() => setShowCategoriesMenu((v) => !v)}
          onCloseCategoriesMenu={() => setShowCategoriesMenu(false)}
          onResetCategories={() => {
            setSelectedCategories(new Set());
            setOffset(0);
          }}
          onToggleCategoryFilter={toggleCategoryFilter}
          onSelectCategorySafe={(cat) => void handleSelectCategorySafe(cat)}
          onChangeRiskFilter={(risk) => {
            setRiskFilter(risk);
            setOffset(0);
          }}
          onChangeSortBy={(field) => {
            setSortBy(field);
            setOffset(0);
          }}
          onToggleSortDirection={() => {
            setSortDirection((d) => (d === 'asc' ? 'desc' : 'asc'));
            setOffset(0);
          }}
          onToggleGroupByCategory={() => setGroupByCategory((v) => !v)}
          onToggleGroupCollapse={toggleGroupCollapse}
          onSelectAllEligibleSafe={() => void handleSelectAllEligibleSafe()}
          onClearSelection={handleClearSelection}
          onCreatePlan={() => void handleCreatePlan()}
          onChangeOffset={setOffset}
          onResetAllFilters={() => {
            setSelectedCategories(new Set());
            setRiskFilter('all');
            setSearch('');
            setOffset(0);
          }}
          onToggleCandidate={toggleCandidate}
        />
      )}
    </div>
  );
}
