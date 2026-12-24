import { useEffect, useMemo, useState } from 'react';
import { Archive, Columns2, Copy, Eye, Loader2, Sparkles, Trash2 } from 'lucide-react';
import type {
  DuplicateContentMatch,
  DuplicateFileEntry,
  DuplicateFileGroup,
  DuplicateGroup,
  DuplicatePageResult,
  DuplicateRemovalMode,
  DuplicateRemovalPreview,
  DuplicateScanConfig,
  DuplicateScanProgress,
  DuplicateSortBy
} from '@shared/types/duplicates';
import {
  applySelectionRule,
  enforceKeepOnePerGroup,
  type DuplicateSelectionRule
} from '@shared/lib/duplicate-selection';
import {
  mergeDuplicateExcluded,
  mergeDuplicateRoots,
  normalizeFolderKey
} from '@shared/lib/duplicate-folders';
import { pluralPt } from '@shared/lib/plural-pt';
import {
  Button,
  Checkbox,
  ConfirmDialog,
  EmptyState,
  List,
  ListRow,
  Panel,
  Select,
  TextField,
  Toast
} from '@renderer/components/ui';
import { formatBytes, formatDateTime } from '@renderer/lib/format';
import { useAppStore } from '@renderer/stores/useAppStore';
import { DuplicateConfigPanel } from './DuplicateConfigPanel';
import {
  DuplicateFilePreviewPanel,
  DuplicateSideBySideComparePanel
} from './DuplicatePreviewAndCompare';
import { DuplicateThumbnail } from './DuplicateThumbnail';

const CONFIG_STORAGE_KEY = 'coreshift.duplicates.config.v1';

const DEFAULT_CONFIG: DuplicateScanConfig = {
  roots: [],
  excludedDirs: [],
  criteria: {
    nameMode: 'ignore-copy-suffix',
    ignoreExtension: false,
    typeMode: 'same-extension',
    useExtensionEquivalences: true,
    dateSource: 'exif-captured',
    dateTolerance: 'ignore',
    dateToleranceValue: 1,
    sameSize: false,
    sameContent: false
  },
  filters: {
    includeHiddenOrSystem: false
  }
};

function loadSavedConfig(): DuplicateScanConfig {
  try {
    const raw = localStorage.getItem(CONFIG_STORAGE_KEY);
    if (!raw) return DEFAULT_CONFIG;
    const parsed = JSON.parse(raw) as Partial<DuplicateScanConfig>;
    return {
      ...DEFAULT_CONFIG,
      ...parsed,
      criteria: { ...DEFAULT_CONFIG.criteria, ...(parsed.criteria ?? {}) },
      filters: { ...DEFAULT_CONFIG.filters, ...(parsed.filters ?? {}) }
    };
  } catch {
    return DEFAULT_CONFIG;
  }
}

const CONTENT_BADGE_META: Record<DuplicateContentMatch, { label: string; cls: string }> = {
  identical: { label: 'Conteúdo idêntico', cls: 'bg-[var(--risk-safe-bg)] text-[var(--risk-safe)]' },
  different: { label: 'Conteúdo diferente', cls: 'bg-[var(--risk-experimental-bg)] text-[var(--risk-experimental)]' },
  partial: { label: 'Parcialmente idêntico', cls: 'bg-[var(--risk-moderate-bg)] text-[var(--warn)]' },
  pending: { label: 'Verificando conteúdo…', cls: 'bg-[var(--bg-elevated)] text-[var(--text-secondary)]' }
};

const CONTENT_FILTER_OPTIONS = [
  { value: 'all', label: 'Todos os conteúdos' },
  { value: 'identical', label: 'Conteúdo idêntico' },
  { value: 'partial', label: 'Parcialmente idêntico' },
  { value: 'different', label: 'Conteúdo diferente' }
];

const EXT_GROUP_OPTIONS = [
  { value: 'all', label: 'Todos os tipos' },
  { value: 'images', label: 'Imagens' },
  { value: 'videos', label: 'Vídeos' },
  { value: 'audio', label: 'Áudio' },
  { value: 'documents', label: 'Documentos' },
  { value: 'archives', label: 'Compactados' },
  { value: 'other', label: 'Outros' }
];

const SORT_OPTIONS = [
  { value: 'reclaimable', label: 'Maior espaço recuperável' },
  { value: 'count', label: 'Mais arquivos no grupo' },
  { value: 'name', label: 'Nome do arquivo' },
  { value: 'date', label: 'Data mais recente' }
];

const AUTO_SELECT_OPTIONS = [
  { value: 'keep-newest', label: 'Manter o mais recente' },
  { value: 'keep-oldest', label: 'Manter o mais antigo' },
  { value: 'keep-shortest-path', label: 'Manter o caminho mais curto' },
  { value: 'keep-in-folder', label: 'Manter os da pasta escolhida' },
  { value: 'keep-highest-resolution', label: 'Manter a maior resolução' }
];

export function DuplicatesTab() {
  const consumePendingDuplicatesRoot = useAppStore((s) => s.consumePendingDuplicatesRoot);
  const [config, setConfig] = useState<DuplicateScanConfig>(() => {
    const saved = loadSavedConfig();
    const incoming = consumePendingDuplicatesRoot();
    if (!incoming) return saved;
    const merged = mergeDuplicateRoots(saved.roots, [incoming]);
    return { ...saved, roots: merged.roots };
  });
  const [missingRoots, setMissingRoots] = useState<Set<string>>(new Set());
  const [progress, setProgress] = useState<DuplicateScanProgress | null>(null);
  const [pageData, setPageData] = useState<DuplicatePageResult | null>(null);
  const [page, setPage] = useState(1);
  const [sortBy, setSortBy] = useState<DuplicateSortBy>('reclaimable');
  const [contentFilter, setContentFilter] = useState<'all' | 'identical' | 'different' | 'partial'>('all');
  const [extensionGroup, setExtensionGroup] = useState<'all' | DuplicateFileGroup | 'other'>('all');
  const [folderFilter, setFolderFilter] = useState('');
  const [search, setSearch] = useState('');

  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set());
  const [autoRule, setAutoRule] = useState<DuplicateSelectionRule>('keep-newest');
  const [preferredFolder, setPreferredFolder] = useState('');
  const [previewFile, setPreviewFile] = useState<DuplicateFileEntry | null>(null);
  const [compareFiles, setCompareFiles] = useState<DuplicateFileEntry[] | null>(null);
  const [confirmMode, setConfirmMode] = useState<DuplicateRemovalMode | null>(null);
  const [removalPreview, setRemovalPreview] = useState<DuplicateRemovalPreview | null>(null);
  const [loadingPreview, setLoadingPreview] = useState(false);
  const [confirmDifferentContent, setConfirmDifferentContent] = useState(false);
  const [removing, setRemoving] = useState(false);
  const [quarantineOccupiedBytes, setQuarantineOccupiedBytes] = useState<number | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    const incoming = consumePendingDuplicatesRoot();
    if (incoming) {
      setConfig((prev) => {
        const merged = mergeDuplicateRoots(prev.roots, [incoming]);
        return { ...prev, roots: merged.roots };
      });
    }
  }, [consumePendingDuplicatesRoot]);

  useEffect(() => {
    const api = window.coreshift.duplicates;
    if (!api?.checkFolders || config.roots.length === 0) {
      setMissingRoots(new Set());
      return;
    }
    let cancelled = false;
    void api
      .checkFolders(config.roots)
      .then((res) => {
        if (!cancelled) {
          setMissingRoots(new Set(res.missing.map(normalizeFolderKey)));
        }
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [config.roots]);

  useEffect(() => {
    try {
      localStorage.setItem(CONFIG_STORAGE_KEY, JSON.stringify(config));
    } catch {
      // ignora erro de quota
    }
  }, [config]);

  const fetchPage = async (sessionId: string, targetPage = page) => {
    const api = window.coreshift.duplicates;
    if (!api) return;
    try {
      const res = await api.getPage({
        sessionId,
        page: targetPage,
        pageSize: 20,
        sortBy,
        sortDir: sortBy === 'name' ? 'asc' : 'desc',
        contentFilter,
        extensionGroup,
        folderFilter: folderFilter.trim() || undefined,
        search: search.trim() || undefined
      });
      setPageData(res);
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    }
  };

  useEffect(() => {
    const api = window.coreshift.duplicates;
    if (!api) return;
    void api
      .status()
      .then((st) => {
        if (st) {
          setProgress(st);
          if (st.phase === 'completed') void fetchPage(st.sessionId, 1);
        }
      })
      .catch(() => {});

    const unsub = api.onProgress((st) => {
      setProgress(st);
      if (st.phase === 'completed') {
        setPage(1);
        void fetchPage(st.sessionId, 1);
      } else if (st.phase === 'error' && st.error) {
        setError(st.error);
      }
    });
    return unsub;
  }, []);

  useEffect(() => {
    if (progress?.phase === 'completed') {
      void fetchPage(progress.sessionId, page);
    }
  }, [page, sortBy, contentFilter, extensionGroup, folderFilter, search]);

  const running = Boolean(
    progress && (progress.phase === 'enumerating' || progress.phase === 'grouping' || progress.phase === 'hashing')
  );

  const handleAddRoot = async () => {
    setError(null);
    setNotice(null);
    try {
      const picked = await window.coreshift.duplicates.pickFolder();
      if (!picked.selected || picked.paths.length === 0) return;
      const merged = mergeDuplicateRoots(config.roots, picked.paths);
      if (merged.added.length > 0) {
        setConfig((prev) => ({ ...prev, roots: merged.roots }));
      }
      if (merged.warnings.length > 0) {
        setNotice(merged.warnings.join(' '));
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    }
  };

  const handleAddExcluded = async () => {
    setError(null);
    setNotice(null);
    try {
      const picked = await window.coreshift.duplicates.pickFolder();
      if (!picked.selected || picked.paths.length === 0) return;
      const merged = mergeDuplicateExcluded(config.excludedDirs ?? [], picked.paths);
      if (merged.added.length > 0) {
        setConfig((prev) => ({ ...prev, excludedDirs: merged.excluded }));
      }
      if (merged.warnings.length > 0) {
        setNotice(merged.warnings.join(' '));
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    }
  };

  const handleStart = async () => {
    setError(null);
    setNotice(null);
    const validRoots = config.roots.filter((r) => !missingRoots.has(normalizeFolderKey(r)));
    if (validRoots.length === 0) {
      setError('Adicione pelo menos uma pasta válida antes de iniciar a busca.');
      return;
    }
    setSelectedIds(new Set());
    setPreviewFile(null);
    setCompareFiles(null);
    try {
      const st = await window.coreshift.duplicates.start({ ...config, roots: validRoots });
      setProgress(st);
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    }
  };

  const handleCancel = async () => {
    if (!progress) return;
    await window.coreshift.duplicates.cancel(progress.sessionId);
  };

  const visibleGroups = pageData?.groups ?? [];

  const toggleFileSelection = (group: DuplicateGroup, fileId: string) => {
    setNotice(null);
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (next.has(fileId)) {
        next.delete(fileId);
        return next;
      }
      next.add(fileId);
      const checked = enforceKeepOnePerGroup([group], next);
      if (checked.adjustedGroupIds.length > 0) {
        setNotice('Cada grupo mantém pelo menos um arquivo desmarcado para evitar perda total.');
        return prev;
      }
      return checked.safeSelectedIds;
    });
  };

  const handleApplyAutoRule = () => {
    const next = applySelectionRule(visibleGroups, autoRule, preferredFolder);
    const diffCount = visibleGroups.filter((g) => g.contentMatch === 'different').length;
    setSelectedIds(next);
    setNotice(
      diffCount > 0
        ? `Seleção automática aplicada (${pluralPt(next.size, 'arquivo marcado', 'arquivos marcados')}). ${pluralPt(diffCount, 'grupo com conteúdo diferente foi ignorado', 'grupos com conteúdo diferente foram ignorados')} e exige marcação manual.`
        : `Seleção automática aplicada: ${pluralPt(next.size, 'arquivo marcado', 'arquivos marcados')}, mantendo ao menos um arquivo por grupo.`
    );
  };

  const handleOpenFile = async (filePath: string) => {
    if (!progress) return;
    try {
      await window.coreshift.duplicates.openFile(progress.sessionId, filePath);
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    }
  };

  const handleShowInFolder = async (filePath: string) => {
    if (!progress) return;
    try {
      await window.coreshift.duplicates.showInFolder(progress.sessionId, filePath);
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    }
  };

  const visibleSelectedStats = useMemo(() => {
    let bytes = 0;
    let count = 0;
    for (const g of visibleGroups) {
      for (const f of g.files) {
        if (selectedIds.has(f.id)) {
          bytes += f.sizeBytes;
          count += 1;
        }
      }
    }
    return { bytes, count };
  }, [visibleGroups, selectedIds]);

  const refreshQuarantineUsage = () => {
    void window.coreshift.deepClean
      ?.listQuarantine?.()
      .then((q) => setQuarantineOccupiedBytes(q.occupiedBytes))
      .catch(() => {});
  };

  useEffect(() => {
    refreshQuarantineUsage();
  }, []);

  const openConfirmDialog = async (mode: DuplicateRemovalMode) => {
    if (!progress || selectedIds.size === 0) return;
    setConfirmMode(mode);
    setConfirmDifferentContent(false);
    setRemovalPreview(null);
    setLoadingPreview(true);
    setError(null);
    try {
      const preview = await window.coreshift.duplicates.previewRemoval(
        progress.sessionId,
        Array.from(selectedIds)
      );
      setRemovalPreview(preview);
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
      setConfirmMode(null);
    } finally {
      setLoadingPreview(false);
    }
  };

  const handleConfirmRemoval = async () => {
    if (!progress || !confirmMode || selectedIds.size === 0) return;
    if (removalPreview?.requiresContentConfirmation && !confirmDifferentContent) return;
    setRemoving(true);
    setError(null);
    try {
      const res = await window.coreshift.duplicates.remove({
        sessionId: progress.sessionId,
        fileIds: Array.from(selectedIds),
        mode: confirmMode,
        confirmed: true,
        confirmDifferentContent: removalPreview?.requiresContentConfirmation ? confirmDifferentContent : undefined
      });
      const destLabel = confirmMode === 'quarantine' ? 'a quarentena do CoreShift' : 'a Lixeira do Windows';
      const spaceLabel =
        confirmMode === 'quarantine'
          ? 'Espaço a liberar após esvaziar a quarentena'
          : 'Espaço a liberar após esvaziar a Lixeira';
      const parts: string[] = [
        `${pluralPt(res.movedCount, 'arquivo movido', 'arquivos movidos')} para ${destLabel} (${spaceLabel}: ${formatBytes(res.freedBytes)}).`
      ];
      if (res.skippedChanged.length > 0) {
        parts.push(
          `${pluralPt(res.skippedChanged.length, 'arquivo pulado por ter sido alterado ou removido', 'arquivos pulados por terem sido alterados ou removidos')}.`
        );
      }
      if (res.errors.length > 0) {
        parts.push(`${pluralPt(res.errors.length, 'erro', 'erros')} ao mover.`);
      }
      setNotice(parts.join(' '));
      setSelectedIds(new Set());
      setConfirmMode(null);
      setRemovalPreview(null);
      setConfirmDifferentContent(false);
      refreshQuarantineUsage();
      await fetchPage(progress.sessionId, page);
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setRemoving(false);
    }
  };

  return (
    <div className="flex flex-col gap-[var(--space-panel-gap)]">
      {notice && <Toast tone="safe" message={notice} onDismiss={() => setNotice(null)} />}
      {error && <Toast tone="danger" message={error} onDismiss={() => setError(null)} />}

      <DuplicateConfigPanel
        config={config}
        running={running}
        missingRoots={missingRoots}
        onChange={setConfig}
        onAddRoot={() => void handleAddRoot()}
        onRemoveRoot={(r) => setConfig((prev) => ({ ...prev, roots: prev.roots.filter((x) => x !== r) }))}
        onAddExcluded={() => void handleAddExcluded()}
        onRemoveExcluded={(ex) =>
          setConfig((prev) => ({ ...prev, excludedDirs: (prev.excludedDirs ?? []).filter((x) => x !== ex) }))
        }
        onStart={() => void handleStart()}
        onCancel={() => void handleCancel()}
      />

      {progress && running && (
        <Panel className="flex items-center gap-3 text-[12.5px]">
          <Loader2 className="w-4 h-4 animate-spin text-[var(--accent)] shrink-0" aria-hidden="true" />
          <span className="text-[var(--text-primary)] font-medium">
            {progress.phase === 'enumerating'
              ? 'Enumerando arquivos com segurança…'
              : progress.phase === 'grouping'
                ? 'Agrupando pelos critérios selecionados…'
                : 'Verificando conteúdo (SHA-256) dos grupos…'}
          </span>
          <span className="text-[var(--text-secondary)] mono-num">
            {progress.scannedFiles} analisados · {progress.hashedFiles} verificados
          </span>
        </Panel>
      )}

      {compareFiles && progress && (
        <DuplicateSideBySideComparePanel
          sessionId={progress.sessionId}
          files={compareFiles}
          onClose={() => setCompareFiles(null)}
          onOpenFile={(p) => void handleOpenFile(p)}
          onShowInFolder={(p) => void handleShowInFolder(p)}
        />
      )}

      {previewFile && progress && (
        <DuplicateFilePreviewPanel
          sessionId={progress.sessionId}
          file={previewFile}
          onClose={() => setPreviewFile(null)}
          onOpenFile={(p) => void handleOpenFile(p)}
          onShowInFolder={(p) => void handleShowInFolder(p)}
        />
      )}

      {progress?.phase === 'completed' && pageData && (
        <Panel
          title={`Resultados (${pluralPt(pageData.totalFilteredGroups, 'grupo', 'grupos')} · ${formatBytes(progress.totalReclaimableBytes)} recuperáveis)`}
          className="space-y-3"
        >
          {/* Filtros e ordenação */}
          <div className="flex items-end gap-2.5 flex-wrap">
            <TextField
              label="Buscar"
              value={search}
              onChange={(e) => {
                setSearch(e.target.value);
                setPage(1);
              }}
              placeholder="Nome ou pasta…"
              className="w-52"
            />
            <Select
              label="Conteúdo"
              value={contentFilter}
              onChange={(e) => {
                setContentFilter(e.target.value as 'all' | 'identical' | 'different' | 'partial');
                setPage(1);
              }}
              options={CONTENT_FILTER_OPTIONS}
            />
            <Select
              label="Tipo"
              value={extensionGroup}
              onChange={(e) => {
                setExtensionGroup(e.target.value as 'all' | DuplicateFileGroup | 'other');
                setPage(1);
              }}
              options={EXT_GROUP_OPTIONS}
            />
            <TextField
              label="Pasta"
              value={folderFilter}
              onChange={(e) => {
                setFolderFilter(e.target.value);
                setPage(1);
              }}
              placeholder="Filtrar por pasta…"
              className="w-44"
            />
            <Select
              label="Ordenar por"
              value={sortBy}
              onChange={(e) => setSortBy(e.target.value as DuplicateSortBy)}
              options={SORT_OPTIONS}
            />
          </div>

          {/* Barra de seleção automática */}
          <div className="flex items-end justify-between flex-wrap gap-2.5 pt-2 border-t border-[var(--border-subtle)]">
            <div className="flex items-end gap-2 flex-wrap">
              <Select
                label="Seleção automática"
                value={autoRule}
                onChange={(e) => setAutoRule(e.target.value as DuplicateSelectionRule)}
                options={AUTO_SELECT_OPTIONS}
              />
              {autoRule === 'keep-in-folder' && (
                <TextField
                  label="Pasta a preservar"
                  value={preferredFolder}
                  onChange={(e) => setPreferredFolder(e.target.value)}
                  placeholder="Ex.: D:\\Fotos\\Originais"
                  className="w-52"
                />
              )}
              <Button
                size="sm"
                variant="secondary"
                icon={<Sparkles className="w-3.5 h-3.5" />}
                onClick={handleApplyAutoRule}
              >
                Aplicar regra
              </Button>
              {selectedIds.size > 0 && (
                <Button size="sm" variant="ghost" onClick={() => setSelectedIds(new Set())}>
                  Limpar seleção
                </Button>
              )}
            </div>
            <div className="flex items-center gap-2 flex-wrap">
              <span className="text-[12px] tabular-nums text-[var(--text-secondary)]">
                {pluralPt(selectedIds.size, 'arquivo marcado', 'arquivos marcados')}
                {selectedIds.size === visibleSelectedStats.count
                  ? ` (${formatBytes(visibleSelectedStats.bytes)})`
                  : ''}
              </span>
              {selectedIds.size > 0 && (
                <>
                  <Button
                    size="sm"
                    variant="primary"
                    icon={<Archive className="w-3.5 h-3.5" />}
                    onClick={() => void openConfirmDialog('quarantine')}
                  >
                    Mover para a quarentena
                  </Button>
                  <Button
                    size="sm"
                    variant="secondary"
                    icon={<Trash2 className="w-3.5 h-3.5" />}
                    onClick={() => void openConfirmDialog('trash')}
                  >
                    Mover para a Lixeira
                  </Button>
                </>
              )}
            </div>
          </div>

          {visibleGroups.length === 0 ? (
            <EmptyState
              icon={<Copy className="w-5 h-5" />}
              title="Nenhum grupo encontrado"
              description="Ajuste os critérios ou limpe os filtros acima para visualizar outros resultados."
            />
          ) : (
            <div className="space-y-3">
              {visibleGroups.map((group) => {
                const badge = CONTENT_BADGE_META[group.contentMatch];
                return (
                  <div
                    key={group.id}
                    className="rounded-[var(--radius-control)] border border-[var(--border-subtle)] overflow-hidden"
                  >
                    <div className="flex items-center justify-between flex-wrap gap-2 px-3.5 py-2 bg-[var(--bg-elevated)] border-b border-[var(--border-subtle)] text-[12px]">
                      <div className="flex items-center gap-2 flex-wrap">
                        <span className="font-semibold text-[var(--text-primary)]">{group.primaryName}</span>
                        <span className={`px-2 py-0.5 rounded-[var(--radius-control)] text-[11px] font-medium ${badge.cls}`}>
                          {badge.label}
                        </span>
                        <span className="text-[11px] text-[var(--text-muted)]">{group.matchSummary}</span>
                      </div>
                      <div className="flex items-center gap-2">
                        <span className="text-[11.5px] mono-num text-[var(--text-secondary)]">
                          {pluralPt(group.fileCount, 'arquivo', 'arquivos')} · {formatBytes(group.reclaimableBytes)} recuperáveis
                        </span>
                        {group.files.length >= 2 && (
                          <Button
                            size="sm"
                            variant="secondary"
                            icon={<Columns2 className="w-3.5 h-3.5" />}
                            onClick={() => setCompareFiles(group.files.slice(0, 4))}
                          >
                            Comparar lado a lado
                          </Button>
                        )}
                      </div>
                    </div>

                    {group.contentMatch === 'different' && (
                      <div className="px-3.5 py-1.5 text-[11px] bg-[var(--risk-experimental-bg)] text-[var(--risk-experimental)] border-b border-[var(--border-subtle)]">
                        Estes arquivos têm conteúdo diferente: a seleção automática nunca os marca. Revise e compare antes de selecionar manualmente.
                      </div>
                    )}

                    <List ariaLabel={`Arquivos do grupo ${group.primaryName}`} className="border-0">
                      {group.files.map((f) => {
                        const checked = selectedIds.has(f.id);
                        return (
                          <ListRow key={f.id} selected={checked} className="items-center justify-between gap-3 py-2 px-3.5 text-[12px]">
                            <div className="flex items-center gap-3 min-w-0 flex-1">
                              <Checkbox
                                label=""
                                aria-label={`Selecionar ${f.name}`}
                                checked={checked}
                                onChange={() => toggleFileSelection(group, f.id)}
                              />
                              <DuplicateThumbnail
                                sessionId={progress.sessionId}
                                filePath={f.path}
                                extension={f.extension}
                                size={64}
                                className="w-11 h-11"
                              />
                              <div className="min-w-0 flex-1 space-y-0.5">
                                <div className="font-medium text-[var(--text-primary)] truncate" title={f.path}>
                                  {f.name}
                                </div>
                                <div className="text-[11px] mono-num text-[var(--text-muted)] truncate" title={f.dir}>
                                  {f.dir}
                                </div>
                                <div className="flex items-center gap-2 flex-wrap text-[11px] text-[var(--text-secondary)]">
                                  <span className="mono-num">{formatBytes(f.sizeBytes)}</span>
                                  <span>·</span>
                                  <span className="tabular-nums">{formatDateTime(f.comparedDateMs)}</span>
                                  {f.capturedAtMs !== null ? (
                                    <>
                                      <span>·</span>
                                      <span className="tabular-nums">Captura: {formatDateTime(f.capturedAtMs)}</span>
                                    </>
                                  ) : (
                                    <>
                                      <span>·</span>
                                      <span className="text-[var(--text-muted)]">Data de captura indisponível</span>
                                    </>
                                  )}
                                  {f.imageWidth && f.imageHeight && (
                                    <>
                                      <span>·</span>
                                      <span className="mono-num">
                                        {f.imageWidth}×{f.imageHeight}
                                      </span>
                                    </>
                                  )}
                                </div>
                              </div>
                            </div>

                            <div className="flex items-center gap-1 shrink-0">
                              <Button
                                size="sm"
                                variant="ghost"
                                icon={<Eye className="w-3.5 h-3.5" />}
                                onClick={() => setPreviewFile(f)}
                              >
                                Visualizar
                              </Button>
                            </div>
                          </ListRow>
                        );
                      })}
                    </List>
                  </div>
                );
              })}

              {pageData.totalPages > 1 && (
                <div className="flex items-center justify-between pt-2 text-[12px]">
                  <span className="tabular-nums text-[var(--text-secondary)]">
                    Página {pageData.page} de {pageData.totalPages}
                  </span>
                  <div className="flex items-center gap-2">
                    <Button size="sm" variant="secondary" disabled={page <= 1} onClick={() => setPage((p) => p - 1)}>
                      Anterior
                    </Button>
                    <Button
                      size="sm"
                      variant="secondary"
                      disabled={page >= pageData.totalPages}
                      onClick={() => setPage((p) => p + 1)}
                    >
                      Próxima
                    </Button>
                  </div>
                </div>
              )}
            </div>
          )}
        </Panel>
      )}

      <ConfirmDialog
        open={confirmMode !== null}
        title={
          confirmMode === 'quarantine'
            ? 'Mover duplicados para a quarentena do CoreShift'
            : 'Mover duplicados para a Lixeira do Windows'
        }
        description={
          confirmMode === 'quarantine'
            ? 'Os arquivos serão movidos para a quarentena com verificação SHA-256 e podem ser restaurados pelo Histórico e restauração.'
            : 'Os arquivos serão enviados para a Lixeira do Windows. A restauração posterior deverá ser feita diretamente pela Lixeira.'
        }
        confirmLabel={confirmMode === 'quarantine' ? 'Mover para a quarentena' : 'Mover para a Lixeira'}
        confirmVariant={confirmMode === 'quarantine' ? 'primary' : 'danger'}
        confirmLoading={removing || loadingPreview}
        confirmDisabled={
          loadingPreview ||
          !removalPreview ||
          (removalPreview.requiresContentConfirmation && !confirmDifferentContent)
        }
        onCancel={() => {
          setConfirmMode(null);
          setRemovalPreview(null);
          setConfirmDifferentContent(false);
        }}
        onConfirm={() => void handleConfirmRemoval()}
      >
        <div className="space-y-3 text-[12.5px]">
          {loadingPreview || !removalPreview ? (
            <div className="text-[var(--text-secondary)]">Calculando resumo completo de todos os arquivos selecionados…</div>
          ) : (
            <>
              {(() => {
                const visibleGroupIds = new Set(visibleGroups.map((g) => g.id));
                const offScreenGroups = removalPreview.affectedGroups.filter((g) => !visibleGroupIds.has(g.id));
                const offScreenFiles = offScreenGroups.reduce((acc, g) => acc + g.removingCount, 0);
                return (
                  <>
                    <div className="rounded-[var(--radius-control)] border border-[var(--border-subtle)] bg-[var(--bg-elevated)] p-3 space-y-1">
                      <div>
                        <strong>{pluralPt(removalPreview.totalSelectedFiles, 'arquivo selecionado', 'arquivos selecionados')}</strong> em{' '}
                        <strong>{pluralPt(removalPreview.totalGroups, 'grupo', 'grupos')}</strong>
                      </div>
                      <div className="text-[var(--text-secondary)]">
                        {confirmMode === 'quarantine'
                          ? 'Espaço a liberar após esvaziar a quarentena'
                          : 'Espaço a liberar após esvaziar a Lixeira'}
                        : <strong className="mono-num">{formatBytes(removalPreview.totalBytes)}</strong>
                      </div>
                      {confirmMode === 'quarantine' && quarantineOccupiedBytes !== null && (
                        <div className="flex items-center justify-between gap-2 flex-wrap text-[11.5px] text-[var(--text-muted)] pt-1">
                          <span>
                            Ocupado atualmente pela quarentena:{' '}
                            <strong className="mono-num text-[var(--text-secondary)]">
                              {formatBytes(quarantineOccupiedBytes)}
                            </strong>
                          </span>
                          <Button
                            size="sm"
                            variant="ghost"
                            onClick={() => {
                              setConfirmMode(null);
                              useAppStore.getState().setCleanupTab('deep-preview');
                            }}
                          >
                            Gerenciar quarentena
                          </Button>
                        </div>
                      )}
                      {offScreenFiles > 0 && (
                        <div className="text-[12px] text-[var(--warn)] font-medium">
                          Inclui {pluralPt(offScreenFiles, 'arquivo', 'arquivos')} em{' '}
                          {pluralPt(offScreenGroups.length, 'grupo', 'grupos')} fora da página ou filtro atual.
                        </div>
                      )}
                    </div>

                    {removalPreview.requiresContentConfirmation && (
                      <div className="rounded-[var(--radius-control)] border border-[var(--danger)] bg-[var(--risk-experimental-bg)] p-3 space-y-2 text-[12px]">
                        <div className="text-[var(--risk-experimental)] font-medium">
                          Atenção: {pluralPt(removalPreview.filesWithoutIdenticalKeptCopy.length, 'arquivo selecionado não possui cópia idêntica mantida', 'arquivos selecionados não possuem cópia idêntica mantida')} no grupo (conteúdo diferente ou parcialmente idêntico).
                        </div>
                        <ul className="list-disc pl-5 space-y-0.5 text-[11.5px] text-[var(--text-secondary)] max-h-28 overflow-y-auto mono-num">
                          {removalPreview.filesWithoutIdenticalKeptCopy.map((f) => (
                            <li key={f.id} className="truncate" title={f.path}>
                              {f.name} — {f.path}
                            </li>
                          ))}
                        </ul>
                        <Checkbox
                          label="Confirmo que revisei esses arquivos sem cópia idêntica e desejo movê-los."
                          checked={confirmDifferentContent}
                          onChange={(e) => setConfirmDifferentContent(e.target.checked)}
                        />
                      </div>
                    )}

                    <div className="space-y-1">
                      <div className="text-[12px] font-semibold text-[var(--text-primary)]">
                        Arquivos que permanecem em cada grupo
                      </div>
                      <ul className="list-disc pl-5 space-y-0.5 text-[12px] text-[var(--text-secondary)] max-h-40 overflow-y-auto">
                        {removalPreview.affectedGroups.map((g) => (
                          <li key={g.id}>
                            <span className="font-medium text-[var(--text-primary)]">{g.primaryName}</span>: removendo{' '}
                            {g.removingCount}, permanecem <strong>{g.remainingCount}</strong> de {g.totalCount}
                          </li>
                        ))}
                      </ul>
                    </div>
                  </>
                );
              })()}
            </>
          )}
        </div>
      </ConfirmDialog>
    </div>
  );
}
